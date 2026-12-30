import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RadarrClient } from '../../src/radarr/index.js'

const client = new RadarrClient({ baseUrl: 'http://localhost:7878/radarr', apiKey: 'fixture' })
const transport = vi.fn<typeof fetch>()
const next = (body: unknown, status = 200) => transport.mockResolvedValueOnce(Response.json(body, { status }))
const url = (i = 0) => new URL(String(transport.mock.calls[i]![0]))

describe('Radarr 7 uses API v3', () => {
  beforeEach(() => {
    transport.mockReset()
    vi.stubGlobal('fetch', transport)
  })
  afterEach(() => vi.unstubAllGlobals())

  it('reads movie language and optional metadata without requiring newer fields', async () => {
    next({ version: '7.1.2.11103' })
    expect((await client.system.get()).version).toBe('7.1.2.11103')
    expect(url().pathname).toBe('/radarr/api/v3/system/status')
    next([{ id: 4, title: 'Original' }, { id: 5, title: 'New', wikidataId: 'Q1' }])
    const movies = await client.movie.getAll({ languageId: 5, excludeLocalCovers: false })
    expect(movies.map(movie => movie.wikidataId)).toEqual([undefined, 'Q1'])
    expect(url(1).pathname).toBe('/radarr/api/v3/movie')
    expect(url(1).searchParams.get('languageId')).toBe('5')
    expect(url(1).searchParams.get('excludeLocalCovers')).toBe('false')
  })

  it('filters movie history using numeric event types and repeated quality IDs', async () => {
    next([])
    await client.history.getMovie(17, { eventType: 'movieFileDeleted', includeMovie: true })
    expect(url().pathname).toBe('/radarr/api/v3/history/movie')
    expect(Object.fromEntries(url().searchParams)).toEqual({ movieId: '17', eventType: '6', includeMovie: 'true' })
    for (const quality of [[3, 6], 3]) {
      next({ records: [] })
      await client.history.get({ quality, movieIds: [17, 18], eventType: ['grabbed', 'downloadFailed'] })
    }
    expect(url(1).searchParams.getAll('quality')).toEqual(['3', '6'])
    expect(url(2).searchParams.getAll('quality')).toEqual(['3'])
    expect(url(1).searchParams.getAll('eventType')).toEqual(['1', '4'])
    expect(url(1).searchParams.getAll('movieIds')).toEqual(['17', '18'])
  })

  it('preserves Radarr queue spelling, wanted flags and one MoviesSearch request', async () => {
    const movie = { id: 71, movieId: 18, sizeleft: 120, timeleft: '00:04:23', customFormatScore: 5 }
    next({ records: [movie] })
    expect((await client.queue.get({ includeMovie: true, movieIds: [18, 19] })).records).toEqual([movie])
    expect(url().searchParams.getAll('movieIds')).toEqual(['18', '19'])
    expect(url().searchParams.get('includeMovie')).toBe('true')
    for (const method of ['missing', 'cutoff'] as const) {
      next({ page: 1, pageSize: 10, totalRecords: 0, records: [] })
      await client.wanted[method]({ monitored: true })
    }
    next({ id: 7, name: 'MoviesSearch', status: 'queued' }, 201)
    expect((await client.command.moviesSearch([18])).id).toBe(7)
    expect([0, 1, 2, 3].map(i => url(i).pathname)).toEqual([
      '/radarr/api/v3/queue', '/radarr/api/v3/wanted/missing', '/radarr/api/v3/wanted/cutoff', '/radarr/api/v3/command'
    ])
    expect(url(1).searchParams.get('monitored')).toBe('true')
    expect(url(2).searchParams.get('monitored')).toBe('true')
    expect(transport).toHaveBeenCalledTimes(4)
    expect(JSON.parse(String(transport.mock.calls[3]![1]!.body))).toEqual({ name: 'MoviesSearch', movieIds: [18] })
  })
})
