import { describe, it, expect } from 'vitest'
import {
  sonarrV3, sonarrV5, radarrV3, search, readSearchReceipt, resetQualityDefinitions, qualitySizeStorage,
  type SearchCommand
} from '../../src/protocol/index.js'

describe('transport-independent provider protocol', () => {
  it('keeps poster reads on the selected provider API and limits filenames to known variants', () => {
    expect(radarrV3.poster(42, 'poster-500.jpg')).toBe('/api/v3/mediacover/42/poster-500.jpg')
    expect(sonarrV5.poster(5)).toBe('/api/v5/mediacover/5/poster.jpg')
    expect(sonarrV3.poster(5)).toBe('/api/v3/mediacover/5/poster.jpg')
    expect(() => radarrV3.poster(42, 'bad' as never)).toThrow()
    expect(() => sonarrV5.poster(-8)).toThrow()
  })

  it('builds a reset command without implying a profile size change or issuing any request', () => {
    expect(resetQualityDefinitions()).toEqual({ name: 'ResetQualityDefinitions', resetTitles: false })
    expect(resetQualityDefinitions(true)).toEqual({ name: 'ResetQualityDefinitions', resetTitles: true })
    expect(() => resetQualityDefinitions('false' as never)).toThrow()
  })

  it('builds bounded-caller URLs without a host, credentials or network access', () => {
    expect(sonarrV3.systemStatus).toBe('/api/v3/system/status')
    expect(sonarrV5.series()).toBe('/api/v5/series')
    expect(sonarrV5.series(25)).toBe('/api/v5/series/25')
    expect(sonarrV5.episodes({ seriesId: 25 })).toBe('/api/v5/episode?seriesId=25')
    expect(sonarrV5.wanted('missing', { seriesIds: [25], page: 1, pageSize: 100, sortKey: 'airDateUtc',
      sortDirection: 'descending', monitored: true }))
      .toBe('/api/v5/wanted/missing?seriesIds=25&page=1&pageSize=100&sortKey=airDateUtc&sortDirection=descending&monitored=true')
    expect(sonarrV3.queue({ page: 1, pageSize: 1, status: ['queued', 'downloading', 'paused', 'delay'] }))
      .toBe('/api/v3/queue?page=1&pageSize=1&status=queued&status=downloading&status=paused&status=delay')
    expect(radarrV3.movies()).toBe('/api/v3/movie')
    expect(sonarrV5.queue({ includeSubresources: ['series', 'episodes'] }))
      .toBe('/api/v5/queue?includeSubresources=series&includeSubresources=episodes')
    expect(sonarrV3.command).toBe('/api/v3/command')
    expect(radarrV3.commandById(551)).toBe('/api/v3/command/551')
    expect(sonarrV5.command).toBe('/api/v5/command')
    expect(sonarrV3.seriesHistory(13)).toBe('/api/v3/history/series?seriesId=13')
    expect(radarrV3.movieHistory(12)).toBe('/api/v3/history/movie?movieId=12')
  })

  it('distinguishes import selection, naming and quality writes by protocol', () => {
    expect(sonarrV3.manualImport({ downloadId: 'A+B&C' })).toBe('/api/v3/manualimport?downloadId=A%2BB%26C')
    expect(radarrV3.manualImport({ movieId: 7, filterExistingFiles: false }))
      .toBe('/api/v3/manualimport?movieId=7&filterExistingFiles=false')
    expect(sonarrV5.manualImport({ downloadIds: ['A+B', 'C/D'] }))
      .toBe('/api/v5/manualimport?downloadIds=A%2BB&downloadIds=C%2FD')
    expect(sonarrV5.naming).toBe('/api/v5/settings/naming')
    expect(sonarrV3.naming).toBe('/api/v3/config/naming')
    expect(radarrV3.qualityDefinitionUpdate).toBe('/api/v3/qualitydefinition/update')
    expect(sonarrV5.qualityDefinitionUpdate).toBe('/api/v5/qualitydefinition')
    expect(() => sonarrV5.wanted('../command' as never)).toThrow()
    expect(() => radarrV3.commandById(-2)).toThrow()
    expect(() => sonarrV5.series(0)).toThrow()
  })

  it('uses provider build, not just URL version, to identify the size model', () => {
    expect(qualitySizeStorage('Sonarr', '4.0.20.3014')).toBe('definition')
    expect(qualitySizeStorage('Sonarr', '5.0.0.3190')).toBe('profile-item')
    expect(qualitySizeStorage('Sonarr', '5.0.0.3250')).toBe('profile-item')
    expect(qualitySizeStorage('Radarr', '6.4.4.10685')).toBe('definition')
    expect(qualitySizeStorage('Radarr', '7.1.2.11103')).toBe('definition')
    for (const v of ['5.0', '6.0.0.0', '5.0.0.3190beta', '', undefined]) {
      expect(qualitySizeStorage('Sonarr', v)).toBe('unknown')
    }
  })

  it.each([
    search.episodes([5, 8]), search.season(5, 1), search.series(5), search.movies([2, 3])
  ])('only classifies a matching accepted $name, even if the command failed later', command => {
    const receipt = { id: 1, name: command.name, status: 'failed', body: command }
    expect(readSearchReceipt(201, receipt, command)).toEqual({
      kind: 'acknowledged', commandId: 1, providerStatus: 'failed'
    })
    expect(readSearchReceipt(200, receipt, command)).toEqual({ kind: 'unknown' })
    for (const data of [null, [], { ...receipt, id: 0 }, { ...receipt, status: 'fictional' },
      { ...receipt, name: 'Other' }, { ...receipt, body: { name: command.name } },
      { ...receipt, body: { ...command, name: 'Other' } }]) {
      expect(readSearchReceipt(201, data, command)).toEqual({ kind: 'unknown' })
    }
  })

  it('rejects different targets, extra episodes and malformed expectations', () => {
    const pairs: [SearchCommand, SearchCommand][] = [
      [search.episodes([1]), search.episodes([1, 2])],
      [search.episodes([1, 2]), search.episodes([2, 1])],
      [search.movies([5]), search.movies([4])],
      [search.season(5, 1), search.season(5, 2)],
      [search.season(5, 1), search.season(1, 1)],
      [search.series(36), search.series(37)],
      [{ name: 'EpisodeSearch', episodeIds: [] }, { name: 'EpisodeSearch', episodeIds: [] }]
    ]
    for (const [expected, body] of pairs) {
      const value = { id: 2, name: expected.name, body, status: 'completed' }
      expect(readSearchReceipt(201, value, expected)).toEqual({ kind: 'unknown' })
    }
    expect(() => search.movies([])).toThrow()
    expect(() => search.episodes([4, 4])).toThrow()
    expect(() => search.season(11, -1)).toThrow()
    expect(() => search.series(2 ** 32)).toThrow()
  })
})
