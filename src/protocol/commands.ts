import type { CommandStatus } from '../sonarr/v5/types.js'
import { id, ids } from './identifiers.js'

export type SonarrSearch =
  | { name: 'EpisodeSearch'; episodeIds: number[] }
  | { name: 'SeasonSearch'; seriesId: number; seasonNumber: number }
  | { name: 'SeriesSearch'; seriesId: number }
export type MovieSearch = { name: 'MoviesSearch'; movieIds: number[] }
export type SearchCommand = SonarrSearch | MovieSearch
export type ResetQualityDefinitions = { name: 'ResetQualityDefinitions'; resetTitles?: boolean }

// CommandController reads a flat request, even though the OpenAPI body
// describes the returned resource. Building a command never submits it.
export const search = {
  episodes: (episodeIds: number[]) => ({ name: 'EpisodeSearch' as const, episodeIds: ids(episodeIds) }),
  series: (seriesId: number) => ({ name: 'SeriesSearch' as const, seriesId: id(seriesId) }),
  season(seriesId: number, seasonNumber: number) {
    if (!Number.isInteger(seasonNumber) || seasonNumber < 0 || seasonNumber > 0x7fffffff) {
      throw new TypeError('Expected a non-negative season number')
    }
    return { name: 'SeasonSearch' as const, seriesId: id(seriesId), seasonNumber }
  },
  movies: (movieIds: number[]) => ({ name: 'MoviesSearch' as const, movieIds: ids(movieIds) })
}

/** This is a queued command. On Sonarr 5 it cannot reset per-profile size limits. */
export function resetQualityDefinitions(resetTitles = false): ResetQualityDefinitions {
  if (typeof resetTitles !== 'boolean') throw new TypeError('Expected a boolean resetTitles option')
  return { name: 'ResetQualityDefinitions', resetTitles }
}

export type SearchReceipt =
  | { kind: 'acknowledged'; commandId: number; providerStatus: CommandStatus }
  | { kind: 'unknown' }

const statuses: ReadonlySet<string> = new Set<CommandStatus>([
  'queued', 'started', 'completed', 'failed', 'aborted', 'cancelled', 'orphaned'
])

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function sameIds(actual: unknown, expected: number[]): boolean {
  return Array.isArray(actual) && actual.length === expected.length &&
    ids(expected).every((value, index) => value === actual[index])
}

function sameTarget(body: Record<string, unknown>, command: SearchCommand): boolean {
  switch (command.name) {
    case 'EpisodeSearch': return sameIds(body.episodeIds, command.episodeIds)
    case 'MoviesSearch': return sameIds(body.movieIds, command.movieIds)
    case 'SeriesSearch': return body.seriesId === id(command.seriesId)
    case 'SeasonSearch': {
      const expected = search.season(command.seriesId, command.seasonNumber)
      return body.seriesId === expected.seriesId && body.seasonNumber === expected.seasonNumber
    }
    default: return false
  }
}

/**
 * Classify a decoded command reply from either API generation.
 * A provider can return an existing command. Even a matching 201 does not
 * establish a new search or download. Unknown outcomes must not be replayed.
 */
export function readSearchReceipt(status: number, payload: unknown, expected: SearchCommand): SearchReceipt {
  if (status !== 201 || !record(payload) || !record(payload.body) || typeof payload.id !== 'number' ||
      typeof payload.status !== 'string' || !statuses.has(payload.status) || !expected ||
      payload.name !== expected.name || payload.body.name !== expected.name) {
    return { kind: 'unknown' }
  }

  try {
    if (!sameTarget(payload.body, expected)) return { kind: 'unknown' }
    return { kind: 'acknowledged', commandId: id(payload.id), providerStatus: payload.status as CommandStatus }
  } catch {
    return { kind: 'unknown' }
  }
}
