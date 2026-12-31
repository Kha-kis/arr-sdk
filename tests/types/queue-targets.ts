import {
  readSonarrQueueTarget, readRadarrQueueTarget, radarrV3,
  type SonarrQueueTarget, type RadarrQueueTarget, type PendingReleaseReason
} from '../../src/protocol/index.js'

declare const row: unknown
const episode: SonarrQueueTarget = readSonarrQueueTarget('v5', row)
const movie: RadarrQueueTarget = readRadarrQueueTarget(row)
if (episode.kind === 'pending') {
  const reason: PendingReleaseReason = episode.reason
  // @ts-expect-error A pending queue item has no download identity.
  episode.downloadId
}
if (movie.kind !== 'unknown') {
  const path: string = radarrV3.movieById(movie.movieId)
  // @ts-expect-error Confirm a tracked download separately before using its ID.
  movie.downloadId
}
if (movie.kind === 'matched') {
  const downloadId: string = movie.downloadId
}
// @ts-expect-error Unknown API generations require separate support.
readSonarrQueueTarget('v6', row)
