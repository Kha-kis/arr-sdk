import { BaseClient, SonarrV5Client, SonarrClient, RadarrClient } from '../../src/index.js'
import type { SonarrV5Client as Native, Queue, paths, DeleteQueueOptions } from '../../src/sonarr/v5/index.js'
import type { Movie, HostConfig, paths as RadarrPaths } from '../../src/radarr/index.js'

// Existing BaseClient subclasses can already use both property names.
class Extension extends BaseClient {
  private redirect = 'existing'
  private requestWithStatus = () => this.redirect
  extension() { return this.requestWithStatus() }
}
declare const v5: SonarrV5Client
declare const v3: SonarrClient
declare const radarr: RadarrClient
const native: Native = v5
const grouped: Queue = {
  id: 9, episodeIds: [4, 5], seasons: [{ seasonNumber: 2, episodeCount: 2 }],
  sizeLeft: 10, isFullSeason: true
}
const q: paths['/api/v5/queue']['get']['parameters']['query'] = { includeSubresources: ['series', 'episodes'] }
native.queue.get(q)
native.queue.getById(9)
new RadarrClient({ baseUrl: 'http://localhost', apiKey: 'test', strictTransport: true }).queue.getById(1)
native.episode.getAll({ seriesId: 8, seasonNumber: 0 })
native.episodeFile.getAll({ episodeFileIds: [5, 6] })
native.manualImport.get({ downloadIds: ['xyz'], seriesId: 8 })
native.manualImport.get({ seriesId: 8, seasonNumber: 1 })
native.manualImport.get({ folder: '/fixture' })
// @ts-expect-error the provider would drop episodeIds
native.queue.getDetails({ seriesId: 1, episodeIds: [2] })
// @ts-expect-error a season requires a series
native.episode.getAll({ seasonNumber: 1 })
// @ts-expect-error avoid a silent series-wide read
native.episodeFile.getAll({ seriesId: 1, episodeFileIds: [9] })
// @ts-expect-error v5 accepts downloadIds, not downloadId
native.manualImport.get({ downloadId: 'abc' })
native.queue.getDetails({ episodeIds: [1, 2] })
native.history.get({ eventType: ['grabbed', 0], includeSubresources: ['episode'] })
native.wanted.cutoff({ quality: [3, 6], includeSubresources: ['episodeFile'] })
native.wanted.missingAllArray({ includeSpecials: false, seriesIds: [9] })
native.command.episodeSearch([4, 5])
v3.queue.get({ includeSeries: true, includeEpisode: false })
const choices: DeleteQueueOptions = { removalMethod: 'ignore', blocklistMethod: 'doNotBlocklist' }
native.queue.delete(9, choices)

// @ts-expect-error v5 groups episodes
grouped.episodeId
// @ts-expect-error v5 uses a list of subresources
native.queue.get({ includeEpisode: true })
// @ts-expect-error queue accepts "episodes", history accepts "episode"
native.queue.get({ includeSubresources: ['episode'] })
// @ts-expect-error do not default v5 removal choices
native.queue.delete(9)
// @ts-expect-error legacy flags do not describe v5 side effects
native.queue.delete(9, { blocklist: true })
// @ts-expect-error missing items do not have an episode file
native.wanted.missing({ includeSubresources: ['episodeFile'] })
// @ts-expect-error searches must specify episode IDs
native.command.execute({ name: 'EpisodeSearch' })

const movie: Movie = { id: 42, wikidataId: 'Q1' }
const host: HostConfig = { authenticationMethod: 'oidc', oidcProviderName: 'Example' }
const query: RadarrPaths['/api/v3/movie']['get']['parameters']['query'] = { languageId: 3 }
radarr.movie.getAll(query)
radarr.history.getMovie(42, { eventType: 'movieFileDeleted' })
radarr.history.get({ quality: [7, 9] })
radarr.history.get({ quality: 7 })
