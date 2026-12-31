import { buildQueryParams } from '../core/utils.js'
import { id } from './identifiers.js'
import { episodeQuery, episodeFileQuery, manualImportQuery, queueDetailsQuery } from './sonarr-selectors.js'
import type {
  GetEpisodesOptions, GetEpisodeFilesOptions, GetManualImportOptions, GetQueueDetailsOptions
} from '../sonarr/v5/types.js'
import type { paths as Radarr } from '../radarr/generated-types.js'
import type { paths as Sonarr } from '../sonarr/generated-types.js'
import type { paths as SonarrV5 } from '../sonarr/v5/generated-types.js'

type Query<API, Path extends keyof API> = API[Path] extends {
  get: { parameters: { query?: infer Params } }
} ? NonNullable<Params> : never

// Only return provider-relative paths. Applications can keep their own
// credentials, response byte budgets, deadline and write authorization.
function withQuery(path: string, query?: Record<string, unknown>): string {
  const params = buildQueryParams(query).toString()
  return params ? path + '?' + params : path
}

function routes(prefix: '/api/v3' | '/api/v5') {
  return {
    systemStatus: prefix + '/system/status',
    command: prefix + '/command',
    poster(itemId: number, filename: 'poster.jpg' | 'poster-500.jpg' = 'poster.jpg') {
      if (filename !== 'poster.jpg' && filename !== 'poster-500.jpg') throw new TypeError('Unknown poster filename')
      return prefix + '/mediacover/' + id(itemId) + '/' + filename
    },
    commandById: (commandId: number) => prefix + '/command/' + id(commandId),
    history: prefix + '/history',
    naming: prefix + (prefix === '/api/v5' ? '/settings/naming' : '/config/naming'),
    qualityDefinition: prefix + '/qualitydefinition',
    qualityDefinitionUpdate: prefix + (prefix === '/api/v5' ? '/qualitydefinition' : '/qualitydefinition/update'),
  }
}

function seriesPath(prefix: string, seriesId?: number) {
  return prefix + '/series' + (seriesId === undefined ? '' : '/' + id(seriesId))
}

function wantedPath(prefix: string, mode: string, options?: Record<string, unknown>) {
  if (mode !== 'missing' && mode !== 'cutoff') throw new TypeError('Unknown wanted mode')
  return withQuery(prefix + '/wanted/' + mode, options)
}

type Wanted = 'missing' | 'cutoff'

export const sonarrV3 = {
  ...routes('/api/v3'),
  series: (seriesId?: number) => seriesPath('/api/v3', seriesId),
  episodes: (options: Query<Sonarr, '/api/v3/episode'>) => withQuery('/api/v3/episode', options),
  seriesHistory: (seriesId: number) => withQuery('/api/v3/history/series', { seriesId: id(seriesId) }),
  queue: (options?: Query<Sonarr, '/api/v3/queue'>) => withQuery('/api/v3/queue', options),
  manualImport: (options?: Query<Sonarr, '/api/v3/manualimport'>) => withQuery('/api/v3/manualimport', options),
  wanted: <M extends Wanted>(mode: M, options?: Query<Sonarr, `/api/v3/wanted/${M}`>) =>
    wantedPath('/api/v3', mode, options)
}

export const sonarrV5 = {
  ...routes('/api/v5'),
  series: (seriesId?: number) => seriesPath('/api/v5', seriesId),
  episodes: (options: GetEpisodesOptions) => withQuery('/api/v5/episode', episodeQuery(options)),
  episodeFiles: (options: GetEpisodeFilesOptions) => withQuery('/api/v5/episodefile', episodeFileQuery(options)),
  queueDetails: (options?: GetQueueDetailsOptions) => withQuery('/api/v5/queue/details', queueDetailsQuery(options)),
  seriesHistory: (seriesId: number) => withQuery('/api/v5/history/series', { seriesId: id(seriesId) }),
  queue: (options?: Query<SonarrV5, '/api/v5/queue'>) => withQuery('/api/v5/queue', options),
  manualImport: (options: GetManualImportOptions) => withQuery('/api/v5/manualimport', manualImportQuery(options)),
  wanted: <M extends Wanted>(mode: M, options?: Query<SonarrV5, `/api/v5/wanted/${M}`>) =>
    wantedPath('/api/v5', mode, options)
}

export const radarrV3 = {
  ...routes('/api/v3'),
  movieById: (movieId: number) => '/api/v3/movie/' + id(movieId),
  movies: (options?: Query<Radarr, '/api/v3/movie'>) => withQuery('/api/v3/movie', options),
  movieHistory: (movieId: number) => withQuery('/api/v3/history/movie', { movieId: id(movieId) }),
  queue: (options?: Query<Radarr, '/api/v3/queue'>) => withQuery('/api/v3/queue', options),
  manualImport: (options?: Query<Radarr, '/api/v3/manualimport'>) => withQuery('/api/v3/manualimport', options),
  wanted: <M extends Wanted>(mode: M, options?: Query<Radarr, `/api/v3/wanted/${M}`>) =>
    wantedPath('/api/v3', mode, options)
}

/** A layout hint for reads, never authorization to overwrite or reset a profile. */
export function qualitySizeStorage(
  app: 'Sonarr' | 'Radarr',
  version: string | null | undefined
): 'definition' | 'profile-item' | 'unknown' {
  if (typeof version !== 'string' || !/^\d+\.\d+\.\d+\.\d+$/.test(version)) return 'unknown'
  const [major] = version.split('.')
  if (app === 'Sonarr' && major === '5') return 'profile-item'
  if ((app === 'Sonarr' && major === '4') || (app === 'Radarr' && (major === '6' || major === '7'))) {
    return 'definition'
  }
  return 'unknown'
}
