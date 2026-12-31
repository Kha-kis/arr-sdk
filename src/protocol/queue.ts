import { id } from './identifiers.js'

// The queue/{id} endpoint only supports DELETE. These providers return
// tracked downloads and pending entries together from queue/details.
export async function lookupQueueItem<T extends { id?: number }>(queueId: number, read: () => Promise<T[]>): Promise<T> {
  id(queueId)
  const rows = await read()
  if (!Array.isArray(rows)) throw new Error('Invalid queue details')
  let found: T | undefined
  for (const row of rows) {
    if (!object(row) || !identifier(row.id)) throw new Error('Invalid queue item ID')
    if (row.id !== queueId) continue
    if (found) throw new Error('Ambiguous queue item ID')
    found = row
  }
  if (!found) throw new Error('Item absent from queue details')
  return found
}

type Unknown = { kind: 'unknown' }
type Matched = { kind: 'matched'; queueId: number; downloadId: string }
type Member = { id: number; seasonNumber: number }
type SonarrSubject = {
  api: 'v3' | 'v5'
  seriesId: number
  episodes: Member[]
}
type RadarrSubject = { api: 'v3'; movieId: number }
export type SonarrQueueEpisodes = Unknown | Matched & SonarrSubject
export type RadarrQueueMovie = Unknown | Matched & RadarrSubject

export type PendingReleaseReason = 'delay' | 'downloadClientUnavailable'
type Pending = { kind: 'pending'; queueId: number; reason: PendingReleaseReason }
export type SonarrQueueTarget = SonarrQueueEpisodes | Pending & SonarrSubject
export type RadarrQueueTarget = RadarrQueueMovie | Pending & RadarrSubject

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function identifier(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= 0x7fffffff
}

function season(value: unknown): value is number {
  return value === 0 || identifier(value)
}

function queueRow(value: unknown): value is Record<string, unknown> & { id: number; downloadId: string } {
  return object(value) && identifier(value.id) && typeof value.downloadId === 'string' && value.downloadId.trim() !== ''
}

function groupedMembers(row: Record<string, unknown>): Member[] | undefined {
  const { episodeIds, episodes, seasons } = row
  if (!Array.isArray(episodeIds) || !episodeIds.length || !Array.isArray(episodes) ||
      episodes.length !== episodeIds.length || !Array.isArray(seasons)) return

  const byId = new Map<number, number>()
  const counts = new Map<number, number>()
  for (const episode of episodes) {
    if (!object(episode) || episode.seriesId !== row.seriesId || !identifier(episode.id) ||
        byId.has(episode.id) || !season(episode.seasonNumber)) return
    byId.set(episode.id, episode.seasonNumber)
    counts.set(episode.seasonNumber, (counts.get(episode.seasonNumber) ?? 0) + 1)
  }

  for (const group of seasons) {
    if (!object(group) || !season(group.seasonNumber) || !identifier(group.episodeCount) ||
        counts.get(group.seasonNumber) !== group.episodeCount) return
    counts.delete(group.seasonNumber)
  }
  if (counts.size) return

  const members: Member[] = []
  for (const key of episodeIds) {
    if (!identifier(key)) return
    const seasonNumber = byId.get(key)
    if (seasonNumber === undefined) return
    members.push({ id: key, seasonNumber })
    byId.delete(key)
  }
  return members
}

function sonarrSubject(api: 'v3' | 'v5', row: Record<string, unknown>): SonarrSubject | undefined {
  if (!identifier(row.seriesId) || (row.series != null && (!object(row.series) || row.series.id !== row.seriesId))) return
  const identity = { api, seriesId: row.seriesId }
  if (api === 'v3' && !('episodeIds' in row || 'episodes' in row || 'seasons' in row)) {
    const { episode, episodeId, seasonNumber } = row
    if (identifier(episodeId) && season(seasonNumber) && object(episode) &&
        episode.id === episodeId && episode.seriesId === row.seriesId && episode.seasonNumber === seasonNumber) {
      return { ...identity, episodes: [{ id: episodeId, seasonNumber }] }
    }
  }
  if (api === 'v5' && !('episodeId' in row || 'episode' in row || 'seasonNumber' in row)) {
    const episodes = groupedMembers(row)
    if (episodes) return { ...identity, episodes }
  }
  return undefined
}

function radarrSubject(row: Record<string, unknown>): RadarrSubject | undefined {
  if (identifier(row.movieId) && object(row.movie) && row.movie.id === row.movieId) {
    return { api: 'v3', movieId: row.movieId }
  }
  return undefined
}

/**
 * Check one decoded row, including its episode details. Get those details
 * with includeEpisode on v3 or includeSubresources: ['episodes'] on v5.
 * Does not prove page coverage, freshness, or authority to change a download.
 */
export function readSonarrQueueEpisodes(api: 'v3' | 'v5', row: unknown): SonarrQueueEpisodes {
  if (!queueRow(row)) return { kind: 'unknown' }
  const subject = sonarrSubject(api, row)
  return subject ? { kind: 'matched', queueId: row.id, downloadId: row.downloadId, ...subject } : { kind: 'unknown' }
}

/** Check a single Radarr row fetched with includeMovie. */
export function readRadarrQueueMovie(row: unknown): RadarrQueueMovie {
  if (!queueRow(row)) return { kind: 'unknown' }
  const subject = radarrSubject(row)
  return subject ? { kind: 'matched', queueId: row.id, downloadId: row.downloadId, ...subject } : { kind: 'unknown' }
}

// The provider combines tracked downloads and pending releases on the same
// queue page. Both filter out fallback releases before returning the page.
// A missing downloadId alone cannot distinguish pending from tracked rows.
function queueIdentity(row: Record<string, unknown>): Matched | Pending | undefined {
  if (!identifier(row.id)) return
  switch (row.status) {
    case 'delay':
    case 'downloadClientUnavailable':
      if (row.downloadId == null && row.trackedDownloadStatus == null && row.trackedDownloadState == null &&
          row.outputPath == null && row.errorMessage == null &&
          (row.statusMessages == null || (Array.isArray(row.statusMessages) && !row.statusMessages.length))) {
        return { kind: 'pending', queueId: row.id, reason: row.status }
      }
      return
    case 'queued':
    case 'downloading':
    case 'completed':
    case 'paused':
    case 'failed':
    case 'warning':
      if (queueRow(row)) return { kind: 'matched', queueId: row.id, downloadId: row.downloadId }
  }
  return undefined
}

/** Read episode membership only. A pending release has no download identity. */
export function readSonarrQueueTarget(api: 'v3' | 'v5', row: unknown): SonarrQueueTarget {
  if (!object(row) || 'movieId' in row || 'movie' in row) return { kind: 'unknown' }
  const identity = queueIdentity(row)
  const subject = sonarrSubject(api, row)
  return identity && subject ? { ...identity, ...subject } : { kind: 'unknown' }
}

/** Read movie membership only. An unknown row cannot establish an empty queue. */
export function readRadarrQueueTarget(row: unknown): RadarrQueueTarget {
  if (!object(row) || 'seriesId' in row || 'series' in row || 'episodeId' in row ||
      'episode' in row || 'episodeIds' in row || 'episodes' in row || 'seasons' in row || 'seasonNumber' in row) {
    return { kind: 'unknown' }
  }
  const identity = queueIdentity(row)
  const subject = radarrSubject(row)
  return identity && subject ? { ...identity, ...subject } : { kind: 'unknown' }
}
