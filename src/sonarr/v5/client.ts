import { BaseClient, requestWithStatus } from '../../core/client.js'
import type { ClientConfig } from '../../core/types.js'
import type { ClientMethods } from '../../core/resource.js'
import { sonarrV5 } from '../../protocol/paths.js'
import { Commands } from './command.js'
import { HistoryResource } from './history.js'
import { id } from '../../protocol/identifiers.js'
import { Pages } from './paging.js'
import { QueueResource } from './queue.js'
import type {
  CalendarOptions, CommandResource, Connection, CustomFormat, Episode, EpisodeFile, GetCutoffOptions, GetEpisodeFilesOptions,
  GetEpisodesOptions, GetManualImportOptions, GetMissingOptions, GetSeriesByIdOptions, GetSeriesOptions, ManualImport, QualityDefinition,
  QualityProfile, RootFolder, Series, SystemResource, Tag
} from './types.js'
import type { components } from './generated-types.js'

const api = '/api/v5'
type Schema = components['schemas']

function collection<T>(http: ClientMethods, path: string) {
  return {
    getAll: (): Promise<T[]> => http.get(api + path),
    getById: (resourceId: number): Promise<T> => http.get(`${api}${path}/${id(resourceId)}`)
  }
}

function wanted(http: ClientMethods) {
  const missing = new Pages<Episode, GetMissingOptions>(http, api + '/wanted/missing')
  const cutoff = new Pages<Episode, GetCutoffOptions>(http, api + '/wanted/cutoff')
  return {
    missing: missing.get.bind(missing),
    missingAll: missing.getAll.bind(missing),
    missingAllArray: missing.getAllArray.bind(missing),
    cutoff: cutoff.get.bind(cutoff),
    cutoffAll: cutoff.getAll.bind(cutoff),
    cutoffAllArray: cutoff.getAllArray.bind(cutoff)
  }
}

/** Explicit Sonarr v5 API. Never probes or falls back to the v3 API. */
export class SonarrV5Client extends BaseClient {
  constructor(config: ClientConfig) {
    super({ ...config, strictTransport: true })
  }

  readonly system = { get: (): Promise<SystemResource> => this.get(sonarrV5.systemStatus) }
  readonly queue = new QueueResource(this, async (method, path, body, params) => {
    const { status } = await this[requestWithStatus]<void>(method, path, { body, params })
    if (status !== 204) {
      throw new Error('Unconfirmed Sonarr queue change. Check queue state before taking further action.')
    }
  })
  readonly command = new Commands(this, body =>
    this[requestWithStatus]<CommandResource>('POST', sonarrV5.command, { body }))
  readonly history = new HistoryResource(this)
  readonly wanted = wanted(this)

  readonly series = {
    getAll: (options?: GetSeriesOptions): Promise<Series[]> => this.get(sonarrV5.series(), options),
    getById: (seriesId: number, options?: GetSeriesByIdOptions): Promise<Series> =>
      this.get(sonarrV5.series(id(seriesId)), options),
    lookup: (term: string, language?: number): Promise<Series[]> => this.get(api + '/series/lookup', { term, language })
  }

  readonly episode = {
    getAll: async (options: GetEpisodesOptions): Promise<Episode[]> => this.get(sonarrV5.episodes(options)),
    getById: (episodeId: number): Promise<Episode> => this.get(`${api}/episode/${id(episodeId)}`),
    getBySeries: (seriesId: number, options?: Pick<GetEpisodesOptions, 'seasonNumber' | 'includeSubresources'>) =>
      this.episode.getAll({ ...options, seriesId: id(seriesId) })
  }

  readonly episodeFile = {
    getAll: async (options: GetEpisodeFilesOptions): Promise<EpisodeFile[]> => this.get(sonarrV5.episodeFiles(options)),
    getById: (fileId: number): Promise<EpisodeFile> => this.get(`${api}/episodefile/${id(fileId)}`)
  }

  readonly mediaCover = {
    getPoster: (seriesId: number): Promise<ArrayBuffer> => this.getBuffer(sonarrV5.poster(seriesId))
  }

  readonly calendar = {
    get: (options?: CalendarOptions): Promise<Episode[]> => this.get(api + '/calendar', options)
  }
  readonly manualImport = {
    get: async (options: GetManualImportOptions): Promise<ManualImport[]> => this.get(sonarrV5.manualImport(options))
  }
  readonly qualityDefinition = collection<QualityDefinition>(this, '/qualitydefinition')
  readonly qualityProfile = {
    ...collection<QualityProfile>(this, '/qualityprofile'),
    getSchema: (): Promise<QualityProfile> => this.get(api + '/qualityprofile/schema')
  }
  readonly customFormat = collection<CustomFormat>(this, '/customformat')
  readonly tag = collection<Tag>(this, '/tag')
  readonly rootFolder = collection<RootFolder>(this, '/rootfolder')
  readonly connection = collection<Connection>(this, '/connection')
  readonly settings = {
    general: (): Promise<Schema['GeneralSettingsResource']> => this.get(api + '/settings/general'),
    mediaManagement: (): Promise<Schema['MediaManagementSettingsResource']> => this.get(api + '/settings/mediamanagement'),
    naming: (): Promise<Schema['NamingSettingsResource']> => this.get(sonarrV5.naming)
  }
}
