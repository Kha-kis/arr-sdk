import { createServer, type Server, type ServerResponse } from 'node:http'
import { once } from 'node:events'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { BaseClient, LidarrClient, NetworkError, RadarrClient, ReadarrClient, SonarrClient, SonarrV5Client, UnauthorizedError } from '../src/index.js'
import { readSearchReceipt, search } from '../src/protocol/index.js'

interface Observed {
  path: string
  method: string | undefined
  body: string
  key: string | string[] | undefined
}

function send(response: ServerResponse, status: number, body: unknown) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
  response.end(JSON.stringify(body))
}

// A real fetch to a disposable loopback listener. No installed provider,
// account credentials, redirects to the internet or external requests.
describe('provider HTTP boundaries', () => {
  let server: Server
  let config: { baseUrl: string; apiKey: string }
  let events: Observed[]
  let contentTypes: Array<string | undefined>
  let reply: (entry: Observed, res: ServerResponse) => void

  beforeEach(async () => {
    events = []
    contentTypes = []
    server = createServer(async (request, response) => {
      let body = ''
      for await (const chunk of request) body += chunk
      const entry = { path: request.url!, method: request.method, key: request.headers['x-api-key'], body }
      events.push(entry)
      contentTypes.push(request.headers['content-type'])
      reply(entry, response)
    })
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('No HTTP listener')
    config = { baseUrl: 'http://127.0.0.1:' + address.port + '/media/', apiKey: 'synthetic' }
  })
  afterEach(async () => {
    const closed = once(server, 'close')
    server.close()
    server.closeAllConnections()
    await closed
  })

  it.each([
    ['Lidarr', LidarrClient],
    ['Readarr', ReadarrClient]
  ] as const)('keeps both %s status methods on the configured API root', async (_, Client) => {
    const { system } = new Client(config)
    const status = { appName: 'test', version: '1.0.0' }
    reply = (_entry, res) => send(res, 200, status)
    await expect(system.getStatus()).resolves.toEqual(status)
    await expect(system.get()).resolves.toEqual(status)
    reply = (_entry, res) => send(res, 401, { message: 'Denied' })
    await expect(system.get()).rejects.toBeInstanceOf(UnauthorizedError)
    expect(events).toEqual(Array(3).fill({
      method: 'GET', path: '/media/api/v1/system/status', body: '', key: config.apiKey
    }))
  })

  it.each([
    ['Sonarr v3', SonarrClient, 'v3'],
    ['Sonarr v5', SonarrV5Client, 'v5'],
    ['Radarr v3', RadarrClient, 'v3']
  ] as const)('reads one unambiguous %s queue ID from the supported list', async (_, Client, version) => {
    const client = new Client(config)
    const path = '/media/api/' + version + '/queue/details'
    const wanted = { id: 19, downloadId: 'second' }
    const rows: unknown[] = [
      [{ id: 7 }, wanted], [], [{ id: 8 }], [wanted, wanted], [wanted, { id: '19' }], [null], { records: [wanted] }
    ]
    reply = (entry, res) => {
      if (entry.path !== path || entry.method !== 'GET') return send(res, 405, {})
      send(res, 200, rows[events.length - 1])
    }
    await expect(client.queue.getById(19)).resolves.toEqual(wanted)
    for (let i = 1; i < rows.length; i++) await expect(client.queue.getById(19)).rejects.toThrow()
    await expect(client.queue.getById(-1)).rejects.toThrow()
    expect(events.map(item => item.path)).toEqual(rows.map(() => path))
  })

  it.each([SonarrClient, RadarrClient])('allows a v3 caller to prevent replay on 421 and redirects', async Client => {
    const observed: number[] = []
    reply = (_, res) => {
      if (events.length === 1) return send(res, 421, {})
      if (events.length === 2) {
        res.writeHead(307, { Location: '/fallback' })
        return res.end()
      }
      res.writeHead(204)
      res.end()
    }
    const client = new Client({ ...config, strictTransport: true, onResponse: res => { observed.push(res.status) } })
    await expect(client.queue.delete(17, { removeFromClient: false })).rejects.toThrow()
    await expect(client.queue.delete(23, { removeFromClient: false })).rejects.toBeInstanceOf(NetworkError)
    expect(events.map(e => e.path)).toEqual([
      '/media/api/v3/queue/17?removeFromClient=false',
      '/media/api/v3/queue/23?removeFromClient=false'
    ])
    expect(observed).toEqual([421])
    expect(() => new Client({ ...config, strictTransport: true, baseUrl: config.baseUrl + '?foo' })).toThrow()
  })

  it('keeps native v5 strict even when given legacy options and preserves multipart bodies', async () => {
    const client = new SonarrV5Client({ ...config, strictTransport: false })
    reply = (_, res) => send(res, 421, {})
    const form = new FormData()
    form.append('field', 'test-value')
    await expect(client.postForm('/form', form)).rejects.toThrow()
    expect(events).toHaveLength(1)
    expect(events[0]?.body).toContain('name="field"')
    expect(events[0]?.body).toContain('test-value')
    const boundary = contentTypes[0]?.match(/^multipart\/form-data; boundary=(.+)$/)?.[1]
    expect(boundary).toBeTruthy()
    expect(events[0]?.body).toContain('--' + boundary + '--')
  })

  it('retains transparent proxy support on existing clients, including guarded requests', async () => {
    reply = (_, res) => send(res, 200, { ok: true })
    for (const strictTransport of [undefined, true]) {
      const client = new Proxy(new SonarrClient({ ...config, strictTransport }), {})
      expect(await client.get('/status')).toEqual({ ok: true })
      expect(await client.postForm('/form', new FormData())).toEqual({ ok: true })
      expect(await client.getText('/text')).toBe('{"ok":true}')
    }
    expect(events).toHaveLength(6)
  })

  it('preserves the inherited API when legacy subclasses have their own fields', async () => {
    class Extension extends BaseClient {
      private redirect = 'upstream-link'
      private requestWithStatus = () => 'internal'
      custom() { return this.redirect + ':' + this.requestWithStatus() }
    }
    reply = (_, res) => send(res, 200, { ok: true })
    const client = new Extension(config)
    expect(client.custom()).toBe('upstream-link:internal')
    expect(await client.get('/status')).toEqual({ ok: true })
    expect(events).toHaveLength(1)
  })

  it.each(['form', 'binary', 'text', 'JSON'])('preserves hooks and rejects %s redirects', async action => {
    const hooks: string[] = []
    const client = new SonarrV5Client({
      ...config,
      onRequest: req => {
        hooks.push('request')
        req.headers['X-Api-Key'] = 'hook-value'
      },
      onResponse: () => { hooks.push('response') },
      onError: error => { hooks.push(error.name) }
    })
    reply = (_, res) => {
      if (events.length > 1) return send(res, 200, {})
      res.writeHead(307, { Location: '/wrong-target' })
      res.end()
    }
    const result = action === 'form' ? client.postForm('/test', new FormData())
      : action === 'binary' ? client.getBuffer('/test')
      : action === 'text' ? client.getText('/test')
      : client.put('/test', { id: 99 })
    await expect(result).rejects.toBeInstanceOf(NetworkError)
    expect(events.map(e => [e.path, e.key])).toEqual([['/media/test', 'hook-value']])
    expect(hooks).toEqual(['request', 'NetworkError'])
  })

  it('rejects ambiguous v5 base URLs before requests can target an unintended route', () => {
    for (const suffix of ['?', '#', 'api/v3/queue/41#section', 'actions?id=42']) {
      expect(() => new SonarrV5Client({ ...config, baseUrl: config.baseUrl + suffix })).toThrow()
    }
    for (const baseUrl of ['ftp://127.0.0.1', 'http://user@localhost/', 'relative/path', 'https:///sonarr',
      'https:// example', 'http://host\\wrong', 'http://ho\tst/']) {
      expect(() => new SonarrV5Client({ ...config, baseUrl })).toThrow()
    }
    expect(events).toHaveLength(0)
  })

  it('keeps compatible clients on v3 and native Sonarr on v5 under the configured URL base', async () => {
    reply = ({ body }, res) => {
      const command = JSON.parse(body)
      send(res, 201, { id: events.length, name: command.name, status: 'queued', body: command })
    }
    const v3 = new SonarrClient(config)
    const v5 = new SonarrV5Client(config)
    const radarr = new RadarrClient(config)
    const first = await v3.command.episodeSearch([101, 102])
    const second = await v5.command.seasonSearch(4, 0)
    const third = await radarr.command.moviesSearch([7])
    expect(events.map(event => event.path)).toEqual([
      '/media/api/v3/command', '/media/api/v5/command', '/media/api/v3/command'
    ])
    expect(events.every(event => event.key === 'synthetic' && event.method === 'POST')).toBe(true)
    const commands = [search.episodes([101, 102]), search.season(4, 0), search.movies([7])]
    expect(events.map(event => JSON.parse(event.body))).toEqual(commands)
    for (const [i, resource] of [first, second, third].entries()) {
      expect(readSearchReceipt(201, resource, commands[i]!)).toMatchObject({ kind: 'acknowledged', commandId: i + 1 })
    }
  })

  it('preserves every grouped episode and repeated parameter for a queue row', async () => {
    const row = { id: 8, episodeIds: [9, 21], episodes: [{ id: 9 }, { id: 21 }] }
    reply = (_, res) => send(res, 200, { page: 1, pageSize: 10, totalRecords: 1, records: [row] })
    const rows = await new SonarrV5Client(config).queue.getAllArray({ includeSubresources: ['series', 'episodes'] })
    expect(rows).toEqual([row])
    const url = new URL(events[0]!.path, config.baseUrl)
    expect(url.pathname).toBe('/media/api/v5/queue')
    expect(url.searchParams.getAll('includeSubresources')).toEqual(['series', 'episodes'])
    expect(events).toHaveLength(1)
  })

  it('does not replay after a complete search reaches the listener but its reply is lost', async () => {
    reply = (_, res) => res.destroy()
    await expect(new SonarrV5Client(config).command.seriesSearch(4)).rejects.toBeInstanceOf(NetworkError)
    expect(events).toEqual([{
      path: '/media/api/v5/command', method: 'POST', key: 'synthetic', body: JSON.stringify(search.series(4))
    }])
  })

  it('sends one DELETE if the provider loses the reply after reading the request', async () => {
    reply = (_, res) => res.destroy()
    const options = { removalMethod: 'changeCategory', blocklistMethod: 'blocklistOnly' } as const
    await expect(new SonarrV5Client(config).queue.delete(41, options)).rejects.toBeInstanceOf(NetworkError)
    expect(events).toEqual([{
      path: '/media/api/v5/queue/41?removalMethod=changeCategory&blocklistMethod=blocklistOnly',
      method: 'DELETE', key: 'synthetic', body: ''
    }])
  })

  it('uses the v5 grab routes once and leaves a partial bulk failure to the caller', async () => {
    reply = (_, res) => {
      res.writeHead(events.length === 3 ? 404 : 204)
      res.end()
    }
    const client = new SonarrV5Client(config)
    await client.queue.grab(11)
    await client.queue.bulkGrab([12, 14])
    await expect(client.queue.bulkGrab([27, 29])).rejects.toThrow()
    expect(events.map(({ method, path, body }) => [method, path, body])).toEqual([
      ['POST', '/media/api/v5/queue/grab/11', ''],
      ['POST', '/media/api/v5/queue/grab/bulk', '{"ids":[12,14]}'],
      ['POST', '/media/api/v5/queue/grab/bulk', '{"ids":[27,29]}']
    ])
  })

  it.each(['search', 'remove', 'bulk remove', 'grab', 'bulk grab'])('never replays a %s after an HTTP 421', async action => {
    reply = ({ body }, res) => {
      if (events.length === 1) return send(res, 421, { error: 'wrong instance' })
      if (action === 'search') return send(res, 201, { id: 1, name: 'SeriesSearch', body: JSON.parse(body), status: 'queued' })
      res.writeHead(204)
      res.end()
    }
    const observed: number[] = []
    const client = new SonarrV5Client({ ...config, onResponse: response => { observed.push(response.status) } })
    const options = { removalMethod: 'ignore', blocklistMethod: 'doNotBlocklist' } as const
    const result = action === 'search' ? client.command.seriesSearch(9)
      : action === 'remove' ? client.queue.delete(9, options)
      : action === 'bulk remove' ? client.queue.bulkDelete([9, 11], options)
      : action === 'grab' ? client.queue.grab(9)
      : client.queue.bulkGrab([9, 11])
    await expect(result).rejects.toThrow()
    expect(events).toHaveLength(1)
    expect(observed).toEqual([421])
  })

  it.each([307, 308])('refuses a %i redirect without repeating a queue mutation', async code => {
    reply = ({ path }, res) => {
      if (path.includes('fallback')) return send(res, 200, {})
      res.writeHead(code, { Location: '/fallback' })
      res.end()
    }
    const options = { removalMethod: 'ignore', blocklistMethod: 'doNotBlocklist' } as const
    await expect(new SonarrV5Client(config).queue.bulkDelete([8, 42], options)).rejects.toBeInstanceOf(NetworkError)
    expect(events).toEqual([{
      path: '/media/api/v5/queue/bulk?removalMethod=ignore&blocklistMethod=doNotBlocklist',
      method: 'DELETE', key: 'synthetic', body: '{"ids":[8,42]}'
    }])
  })
})
