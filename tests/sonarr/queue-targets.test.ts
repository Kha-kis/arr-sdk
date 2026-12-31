import { describe, expect, it } from 'vitest'
import {
  radarrV3, readRadarrQueueMovie, readRadarrQueueTarget, readSonarrQueueEpisodes,
  readSonarrQueueTarget
} from '../../src/protocol/index.js'

const first = { seriesId: 7, id: 12, seasonNumber: 0 }
const second = { seriesId: 7, id: 13, seasonNumber: 1 }
const single = { id: 71, seriesId: 7, episodeId: 12, seasonNumber: 0, episode: first }
const grouped = {
  id: 72, seriesId: 7, episodeIds: [12, 13], episodes: [second, first],
  seasons: [{ seasonNumber: 0, episodeCount: 1 }, { seasonNumber: 1, episodeCount: 1 }]
}
const movie = { id: 73, movieId: 17, movie: { id: 17 } }
const member = { id: 12, seasonNumber: 0 }
const rows = [
  { api: 'Sonarr v3', row: single,
    read: (row: unknown) => readSonarrQueueTarget('v3', row),
    tracked: (row: unknown) => readSonarrQueueEpisodes('v3', row),
    subject: { api: 'v3', seriesId: 7, episodes: [member] } },
  { api: 'Sonarr v5', row: grouped,
    read: (row: unknown) => readSonarrQueueTarget('v5', row),
    tracked: (row: unknown) => readSonarrQueueEpisodes('v5', row),
    subject: { api: 'v5', seriesId: 7, episodes: [member, { id: 13, seasonNumber: 1 }] } },
  { api: 'Radarr v3', row: movie, read: readRadarrQueueTarget, tracked: readRadarrQueueMovie,
    subject: { api: 'v3', movieId: 17 } }
]

describe.each(rows)('$api queue target', ({ row, read, tracked, subject }) => {
  it.each(['delay', 'downloadClientUnavailable'])(
    'can identify a %s release with no tracked download', status => {
      for (const patch of [{}, { downloadId: null, trackedDownloadStatus: null, trackedDownloadState: null }]) {
        const item = Object.freeze({ ...row, ...patch, status })
        const result = read(item)
        expect(result).toEqual({ ...subject, kind: 'pending', queueId: row.id, reason: status })
        expect(result).not.toHaveProperty('downloadId')
        expect(tracked(item)).toEqual({ kind: 'unknown' })
      }
    })

  it('retains verified tracked identity and never treats arbitrary missing IDs as pending', () => {
    const item = { ...row, status: 'downloading', downloadId: 'sample' }
    for (const status of ['queued', 'downloading', 'paused', 'completed', 'failed', 'warning']) {
      const current = { ...item, status }
      expect(read(current)).toEqual({ ...subject, kind: 'matched', queueId: row.id, downloadId: 'sample' })
      expect(tracked(current)).toEqual(read(current))
    }
    for (const patch of [
      { downloadId: undefined }, { downloadId: null }, { downloadId: '' },
      { status: 'unexpected' }, { status: 'delay' }, { status: 'fallback' }, { status: 'downloadClientUnavailable' },
      { id: 0 }, { id: 2147483648 }, { id: '4' }
    ]) {
      expect(read({ ...item, ...patch })).toEqual({ kind: 'unknown' })
    }
  })

  it('withholds provider-excluded fallback rows', () => {
    expect(read({ ...row, status: 'fallback' })).toEqual({ kind: 'unknown' })
  })

  it('withholds unresolved media errors even when other fields agree', () => {
    expect(read({ ...row, status: 'delay', errorMessage: 'Unable to find matching movie(s)' })).toEqual({ kind: 'unknown' })
    expect(read({ ...row, status: 'downloadClientUnavailable', errorMessage: 'Unable to find matching episode(s)' }))
      .toEqual({ kind: 'unknown' })
  })

  it('withholds malformed, contradictory and unfamiliar pending rows', () => {
    for (const patch of [
      { id: 0 }, { id: -1 }, { id: 1.25 }, { id: 2147483648 }, { id: '1' },
      { status: null }, { status: undefined }, { status: 'unknown' }, { status: 'downloading' },
      { status: 'futurePendingType' }, { status: ['delay'] }, { downloadId: 0 },
      { downloadId: ' ' }, { downloadId: '' }, { downloadId: 'client' },
      { trackedDownloadStatus: 'ok' }, { trackedDownloadState: 'downloading' },
      { outputPath: '/data/sample' }, { statusMessages: [{}] }, { statusMessages: 'unknown' }
    ]) {
      expect(read({ ...row, status: 'delay', ...patch })).toEqual({ kind: 'unknown' })
    }
    for (const invalid of [null, undefined, 1, '', [], { id: 4, status: 'delay' }]) {
      expect(read(invalid)).toEqual({ kind: 'unknown' })
    }
  })
})

it('requires every episode, consistent seasons and one provider shape, even for delayed releases', () => {
  const status = 'delay'
  for (const patch of [
    { episode: null }, { seriesId: 8 }, { episodeId: 19 }, { seasonNumber: 1 },
    { series: { id: 8 } }, { episodeIds: [12] }, { movieId: 17 }
  ]) {
    expect(readSonarrQueueTarget('v3', { ...single, status, ...patch })).toEqual({ kind: 'unknown' })
  }
  for (const patch of [
    { episodes: [first] }, { episodes: [first, first] }, { seriesId: 8 }, { episodeId: 12 },
    { episodeIds: [12, 12] }, { episodeIds: [12, 14] }, { seasons: [] },
    { seasons: [{ seasonNumber: 1, episodeCount: 2 }] }, { movie: { id: 17 } }
  ]) {
    expect(readSonarrQueueTarget('v5', { ...grouped, status, ...patch })).toEqual({ kind: 'unknown' })
  }
  for (const patch of [
    { movie: null }, { movieId: 19 }, { movie: { id: 16 } }, { movieId: 0, movie: { id: 0 } },
    { seriesId: 7 }, { episodeIds: [12] }
  ]) {
    expect(readRadarrQueueTarget({ ...movie, status, ...patch })).toEqual({ kind: 'unknown' })
  }
  expect(readSonarrQueueTarget('v5', { ...single, status }).kind).toBe('unknown')
  expect(readSonarrQueueTarget('v3', { ...grouped, status }).kind).toBe('unknown')
  expect(readSonarrQueueTarget('v7' as never, { ...single, status }).kind).toBe('unknown')
})

it('builds the local Radarr movie route without using a metadata ID', () => {
  expect(radarrV3.movieById(17)).toBe('/api/v3/movie/17')
  for (const bad of [0, -1, 3.2, 2147483648, '17' as never, Number.NaN]) {
    expect(() => radarrV3.movieById(bad)).toThrow(TypeError)
  }
})
