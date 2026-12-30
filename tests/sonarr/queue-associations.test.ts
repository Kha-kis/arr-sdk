import { describe, expect, it } from 'vitest'
import { readSonarrQueueEpisodes, readRadarrQueueMovie } from '../../src/protocol/index.js'

const common = { id: 55, seriesId: 7, downloadId: 'series-pack' }
const episode = { id: 4, seriesId: 7, seasonNumber: 0 }
const other = { id: 8, seriesId: 7, seasonNumber: 1 }
const legacy = { ...common, episodeId: 4, seasonNumber: 0, episode }
const grouped = {
  ...common,
  episodeIds: [4, 8],
  episodes: [other, episode],
  seasons: [{ seasonNumber: 1, episodeCount: 1 }, { seasonNumber: 0, episodeCount: 1 }]
}

describe('queue row associations', () => {
  it('keeps API identity and checks the original v3 episode, including specials', () => {
    expect(readSonarrQueueEpisodes('v3', legacy)).toEqual({
      kind: 'matched', api: 'v3', queueId: 55, seriesId: 7, downloadId: 'series-pack',
      episodes: [{ id: 4, seasonNumber: 0 }]
    })
    expect(readSonarrQueueEpisodes('v5', legacy).kind).toBe('unknown')
    expect(readSonarrQueueEpisodes('v3', grouped).kind).toBe('unknown')
    for (const patch of [{ seriesId: 0 }, { id: -1 }, { episodeId: 8 }, { seasonNumber: 1 },
      { episode: null }, { episode: { ...episode, seriesId: 9 } }, { episodeIds: [4, 8] }]) {
      expect(readSonarrQueueEpisodes('v3', { ...legacy, ...patch })).toEqual({ kind: 'unknown' })
    }
  })

  it('returns every v5 member in the order of episodeIds, even across seasons', () => {
    expect(readSonarrQueueEpisodes('v5', grouped)).toEqual({
      kind: 'matched', api: 'v5', queueId: 55, seriesId: 7, downloadId: 'series-pack',
      episodes: [{ id: 4, seasonNumber: 0 }, { id: 8, seasonNumber: 1 }]
    })
    expect(grouped.episodes[0]).toEqual(other)
  })

  it('withholds associations if a row is missing detail, mixed or contradictory', () => {
    for (const patch of [
      { id: 0 }, { episodeIds: [] }, { episodeIds: [8, 8] }, { episodeIds: [4, 19] },
      { episodeIds: ['4', 8] }, { downloadId: ' ' }, { episodeId: 4 }, { episodes: [other] },
      { episodes: [other, other] }, { episodes: null }, { episodes: [episode, { ...other, seriesId: 8 }] },
      { series: { id: 6 } }, { seasons: [] }, { seasons: [{ seasonNumber: 1, episodeCount: 2 }] },
      { seasons: [grouped.seasons[0], grouped.seasons[0]] }, { seasons: [null] }
    ]) {
      expect(readSonarrQueueEpisodes('v5', { ...grouped, ...patch })).toEqual({ kind: 'unknown' })
    }
    expect(readSonarrQueueEpisodes('v7' as never, grouped).kind).toBe('unknown')
    expect(readSonarrQueueEpisodes('v5', null).kind).toBe('unknown')
  })

  it('checks the v3 Radarr movie instead of assuming an ID is a queue ID', () => {
    const row = { id: 91, movieId: 77, downloadId: 'movie', movie: { id: 77 } }
    expect(readRadarrQueueMovie(row)).toEqual({
      kind: 'matched', api: 'v3', queueId: 91, movieId: 77, downloadId: 'movie'
    })
    for (const patch of [{ id: 0 }, { movieId: 41 }, { movie: null }, { downloadId: null }]) {
      expect(readRadarrQueueMovie({ ...row, ...patch })).toEqual({ kind: 'unknown' })
    }
  })
})
