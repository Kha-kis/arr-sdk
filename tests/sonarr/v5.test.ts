import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SonarrClient, SonarrV5Client, NetworkError, NotFoundError } from '../../src/index.js'

const config = { baseUrl: 'http://localhost:8989/base/', apiKey: 'fixture' }
const transport = vi.fn<typeof fetch>()
const next = (body: unknown, status = 200) =>
  transport.mockResolvedValueOnce(Response.json(body, { status }))
const url = (i = 0) => new URL(String(transport.mock.calls[i]![0]))
const request = (i = 0) => transport.mock.calls[i]![1]!
const jsonBody = (i = 0) => new Response(request(i).body).json()
const queueRow = {
  id: 340, seriesId: 44, episodeIds: [12, 14], seasons: [{ seasonNumber: 0, episodeCount: 1 }, { seasonNumber: 1, episodeCount: 1 }], isFullSeason: false,
  episodes: [{ id: 12, seasonNumber: 0 }, { id: 14, seasonNumber: 1 }],
  sizeLeft: 2048, timeLeft: '00:03:00', customFormatScore: 37
}

describe('Sonarr API v5', () => {
  let client: SonarrV5Client
  beforeEach(() => {
    transport.mockReset()
    vi.stubGlobal('fetch', transport)
    client = new SonarrV5Client(config)
  })
  afterEach(() => vi.unstubAllGlobals())

  it('selects the protocol explicitly, even on the same Sonarr 5 server', async () => {
    const old = new SonarrClient(config)
    for (const version of ['5.0.0.3190', '5.0.0.3250']) {
      next({ version })
      next({ version })
      expect((await old.system.get()).version).toBe(version)
      expect((await client.system.get()).version).toBe(version)
    }
    expect([0, 1, 2, 3].map(i => url(i).pathname)).toEqual([
      '/base/api/v3/system/status', '/base/api/v5/system/status',
      '/base/api/v3/system/status', '/base/api/v5/system/status'
    ])
    expect(request().headers).toMatchObject({ 'X-Api-Key': 'fixture' })
  })

  it('keeps one multi-episode row intact and sends repeated v5 filters', async () => {
    next({ page: 1, pageSize: 10, totalRecords: 1, records: [queueRow] })
    const result = await client.queue.get({
      seriesIds: [44, 55], includeUnknownSeriesItems: false, includeSubresources: ['series', 'episodes']
    })
    expect(result.records).toEqual([queueRow])
    expect(url().pathname).toBe('/base/api/v5/queue')
    expect(url().searchParams.getAll('seriesIds')).toEqual(['44', '55'])
    expect(url().searchParams.getAll('includeSubresources')).toEqual(['series', 'episodes'])
    expect(url().searchParams.get('includeUnknownSeriesItems')).toBe('false')
    expect(url().searchParams.has('includeEpisode')).toBe(false)
    next([queueRow])
    expect(await client.queue.getDetails({ episodeIds: [12, 14] })).toEqual([queueRow])
    expect(url(1).pathname).toBe('/base/api/v5/queue/details')
    expect(url(1).searchParams.getAll('episodeIds')).toEqual(['12', '14'])
  })

  it('preserves the filters and follows a smaller server page size', async () => {
    for (const page of [1, 2]) next({ page, pageSize: 1, totalRecords: 2, records: [{ id: page }] })
    const rows = await client.wanted.missingAllArray({
      pageSize: 25, seriesIds: [1, 2], includeSpecials: false, includeSubresources: ['series']
    })
    expect(rows).toEqual([{ id: 1 }, { id: 2 }])
    expect(transport).toHaveBeenCalledTimes(2)
    for (const i of [0, 1]) {
      expect(url(i).pathname).toBe('/base/api/v5/wanted/missing')
      expect(url(i).searchParams.get('page')).toBe(String(i + 1))
      expect(url(i).searchParams.get('includeSpecials')).toBe('false')
      expect(url(i).searchParams.getAll('seriesIds')).toEqual(['1', '2'])
    }
    next({ page: 1, pageSize: 1, totalRecords: 0, records: [] })
    await client.wanted.cutoff({ quality: [2, 7], includeSubresources: ['episodeFile'] })
    expect(url(2).pathname).toBe('/base/api/v5/wanted/cutoff')
    expect(url(2).searchParams.getAll('quality')).toEqual(['2', '7'])
  })

  it.each([
    { page: 2, pageSize: 10, totalRecords: 1, records: [queueRow] },
    { page: 1, pageSize: 0, totalRecords: 1, records: [] },
    { page: 1, pageSize: 4, totalRecords: 8, records: [queueRow] },
    { page: 1, pageSize: 10, totalRecords: 8, records: null },
  ])('refuses an incomplete queue traversal', async page => {
    next(page)
    await expect(client.queue.getAllArray()).rejects.toThrow()
    expect(transport).toHaveBeenCalledTimes(1)
  })

  it('rejects a duplicate queue ID even when the page number advances', async () => {
    for (const page of [1, 2]) next({ page, pageSize: 1, totalRecords: 2, records: [queueRow] })
    await expect(client.queue.getAllArray()).rejects.toThrow('Duplicate')
    expect(transport).toHaveBeenCalledTimes(2)
  })

  it('rejects successive pages with revised totals or page sizes', async () => {
    for (const patch of [{ pageSize: 2 }, { totalRecords: 3 }]) {
      next({ page: 1, pageSize: 1, totalRecords: 2, records: [{ id: 4 }] })
      next({ page: 2, pageSize: 1, totalRecords: 2, records: [{ id: 6 }], ...patch })
      await expect(client.wanted.cutoffAllArray()).rejects.toThrow('Pagination changed')
    }
  })

  it('uses native history filters, including numeric zero and the season route', async () => {
    next({ page: 1, pageSize: 10, totalRecords: 0, records: [] })
    await client.history.get({ eventType: ['unknown', 'episodeFileDeleted', 7], includeSubresources: ['episode'] })
    expect(url().searchParams.getAll('eventType')).toEqual(['0', '5', '7'])
    next([])
    await client.history.getSeason(44, 0, { eventType: 'downloadFolderImported' })
    expect(url(1).pathname).toBe('/base/api/v5/history/season')
    expect(url(1).searchParams.get('seriesId')).toBe('44')
    expect(url(1).searchParams.get('seasonNumber')).toBe('0')
    expect(url(1).searchParams.get('eventType')).toBe('3')
  })

  it('uses explicit removal choices and sends the queue identity once', async () => {
    transport.mockResolvedValueOnce(new Response(null, { status: 204 }))
    const options = { removalMethod: 'ignore', blocklistMethod: 'doNotBlocklist' } as const
    await client.queue.delete(340, options)
    expect(transport).toHaveBeenCalledTimes(1)
    expect(request().method).toBe('DELETE')
    expect(url().pathname).toBe('/base/api/v5/queue/340')
    expect(Object.fromEntries(url().searchParams)).toEqual(options)
    transport.mockResolvedValueOnce(new Response(null, { status: 204 }))
    await client.queue.bulkDelete([340, 450], { ...options, message: 'operator request' })
    expect(url(1).pathname).toBe('/base/api/v5/queue/bulk')
    expect(url(1).searchParams.get('message')).toBe('operator request')
    expect(await jsonBody(1)).toEqual({ ids: [340, 450] })
  })

  it('requires a 204 for every v5 queue action and never retries an unexpected response', async () => {
    const options = { removalMethod: 'ignore', blocklistMethod: 'doNotBlocklist' } as const
    for (const mutate of [
      () => client.queue.delete(340, options), () => client.queue.bulkDelete([340, 400], options),
      () => client.queue.grab(340), () => client.queue.bulkGrab([340, 400])
    ]) {
      next({ ok: true }, 200)
      await expect(mutate()).rejects.toThrow('Unconfirmed')
    }
    expect(transport).toHaveBeenCalledTimes(4)
    expect([0, 1, 2, 3].map(i => url(i).pathname)).toEqual([
      '/base/api/v5/queue/340', '/base/api/v5/queue/bulk',
      '/base/api/v5/queue/grab/340', '/base/api/v5/queue/grab/bulk'
    ])
    expect(await jsonBody(3)).toEqual({ ids: [340, 400] })
  })

  it('rejects legacy flags, missing choices and ambiguous bulk IDs before transport', async () => {
    const options = { removalMethod: 'removeFromClient', blocklistMethod: 'blocklistOnly' } as const
    for (const opts of [undefined, {}, { blocklist: true }, { ...options, blocklist: true },
      { ...options, blocklistMethod: 'invalid' }, { ...options, removalMethod: ['ignore'] }]) {
      await expect(client.queue.delete(340, opts as never)).rejects.toThrow()
    }
    for (const ids of [[], [0], [1, 1], [1, NaN], [2 ** 32], [1.1]]) {
      await expect(client.queue.bulkDelete(ids, options)).rejects.toThrow()
    }
    expect(transport).not.toHaveBeenCalled()
  })

  it('submits the native search body once and returns its receipt', async () => {
    next({ id: 113, name: 'EpisodeSearch', status: 'queued', body: { name: 'EpisodeSearch', episodeIds: [12, 14] } }, 201)
    expect((await client.command.episodeSearch([12, 14])).id).toBe(113)
    expect(url().pathname).toBe('/base/api/v5/command')
    expect(request().method).toBe('POST')
    expect(await jsonBody()).toEqual({ name: 'EpisodeSearch', episodeIds: [12, 14] })
    expect(transport).toHaveBeenCalledTimes(1)
  })

  it.each([
    [200, { name: 'SeriesSearch', seriesId: 44 }],
    [202, { name: 'SeriesSearch', seriesId: 44 }],
    [201, { name: 'SeriesSearch', seriesId: 45 }],
    [201, { name: 'SeasonSearch', seriesId: 44 }],
    [201, undefined]
  ] as const)('does not mistake HTTP %i with an unverified target for acknowledgement', async (status, body) => {
    next({ id: 111, name: 'SeriesSearch', status: 'queued', body }, status)
    await expect(client.command.seriesSearch(44)).rejects.toThrow('Unconfirmed')
    expect(transport).toHaveBeenCalledTimes(1)
  })

  it('keeps scoped episode and file reads narrow, including season zero', async () => {
    for (let i = 0; i < 5; i++) next([])
    await client.episode.getBySeries(3, { seasonNumber: 0 })
    await client.episode.getAll({ episodeIds: [9, 10] })
    await client.episode.getAll({ episodeFileId: 6 })
    await client.episodeFile.getAll({ episodeFileIds: [7, 8] })
    await client.queue.getDetails()
    expect([0, 1, 2, 3, 4].map(i => url(i).pathname + url(i).search)).toEqual([
      '/base/api/v5/episode?seasonNumber=0&seriesId=3',
      '/base/api/v5/episode?episodeIds=9&episodeIds=10',
      '/base/api/v5/episode?episodeFileId=6',
      '/base/api/v5/episodefile?episodeFileIds=7&episodeFileIds=8',
      '/base/api/v5/queue/details'
    ])
  })

  it('refuses selectors that the provider would ignore, broaden or reject', async () => {
    for (const opts of [{}, { seasonNumber: 0 }, { seriesId: 1, episodeIds: [2] },
      { episodeFileId: 4, episodeIds: [2] }, { seriesId: 3, seasonNumber: -1 },
      { episodeIds: [] }, { episodeIds: [1], seasonNumber: 1 }]) {
      await expect(client.episode.getAll(opts as never)).rejects.toThrow()
    }
    for (const opts of [{}, { seriesId: 1, episodeFileIds: [2] }, { episodeFileIds: [] }]) {
      await expect(client.episodeFile.getAll(opts as never)).rejects.toThrow()
    }
    for (const opts of [{ episodeIds: [] }, { seriesId: 1, episodeIds: [3] }, { episodeId: 7 }]) {
      await expect(client.queue.getDetails(opts as never)).rejects.toThrow()
    }
    for (const opts of [{}, { downloadId: 'A' }, { downloadIds: [] }, { downloadIds: [' '] },
      { folder: '/media', downloadIds: ['A'] }, { seriesId: 2, seasonNumber: 1, downloadIds: ['A'] }]) {
      await expect(client.manualImport.get(opts as never)).rejects.toThrow()
    }
    expect(transport).not.toHaveBeenCalled()
  })

  it('reads grouped manual imports and quality definitions without changing profiles', async () => {
    next([{ id: 89, downloadId: 'one' }])
    next([{ id: 3, title: 'HDTV', weight: 4 }])
    next({ id: 3, title: 'HDTV', weight: 4 })
    expect(await client.manualImport.get({ downloadIds: ['one', 'two'] })).toMatchObject([{ id: 89 }])
    expect(url().pathname).toBe('/base/api/v5/manualimport')
    expect(url().searchParams.getAll('downloadIds')).toEqual(['one', 'two'])
    expect(await client.qualityDefinition.getAll()).toMatchObject([{ id: 3 }])
    expect(await client.qualityDefinition.getById(3)).toMatchObject({ id: 3 })
    expect([url(1).pathname, url(2).pathname]).toEqual(['/base/api/v5/qualitydefinition', '/base/api/v5/qualitydefinition/3'])
    expect([0, 1, 2].map(i => request(i).method)).toEqual(['GET', 'GET', 'GET'])
  })

  it('does not resubmit commands or fall back after a lost or unsupported response', async () => {
    transport.mockRejectedValueOnce(new TypeError('disconnected'))
    await expect(client.command.episodeSearch([12])).rejects.toBeInstanceOf(NetworkError)
    next({ message: 'unknown route' }, 404)
    await expect(client.command.episodeSearch([12])).rejects.toBeInstanceOf(NotFoundError)
    expect(transport).toHaveBeenCalledTimes(2)
    expect([0, 1].map(i => url(i).pathname)).toEqual(['/base/api/v5/command', '/base/api/v5/command'])
    expect(request().redirect).toBe('error')
  })
})
