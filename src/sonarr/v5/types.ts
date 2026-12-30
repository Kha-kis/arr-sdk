import type { components, paths } from './generated-types.js'
import type { EventTypeFilter, EventTypeInput } from '../resources/history.js'

type Schema = components['schemas']
type Query<P extends keyof paths> =
  paths[P] extends { get: { parameters: { query?: infer Q } } } ? NonNullable<Q> : never

export type SystemResource = Schema['SystemResource']
export type Series = Schema['SeriesResource']
export type Episode = Schema['EpisodeResource']
export type EpisodeFile = Schema['EpisodeFileResource']
export type Queue = Schema['QueueResource']
export type QueueSeason = Schema['QueueSeasonResource']
export type QueueStatus = Schema['QueueStatusResource']
export type History = Schema['HistoryResource']
export type EpisodeHistoryEventType = Schema['EpisodeHistoryEventType']
export type QualityProfile = Schema['QualityProfileResource']
export type CustomFormat = Schema['CustomFormatResource']
export type RootFolder = Schema['RootFolderResource']
export type Tag = Schema['TagResource']
export type Connection = Schema['ConnectionResource']
export type CommandResource = Schema['CommandResource']
export type CommandStatus = Schema['CommandStatus']

export type GetQueueOptions = Query<'/api/v5/queue'>
export type GetQueueDetailsOptions = Query<'/api/v5/queue/details'> &
  ({ seriesId?: number; episodeIds?: never } | { seriesId?: never; episodeIds: number[] })
export type GetMissingOptions = Query<'/api/v5/wanted/missing'>
export type GetCutoffOptions = Query<'/api/v5/wanted/cutoff'>
export type GetSeriesOptions = Query<'/api/v5/series'>
export type GetSeriesByIdOptions = Query<'/api/v5/series/{id}'>
// The OpenAPI parameters are all optional, but the controllers apply the
// first matching selector and ignore lower-priority ones.
export type GetEpisodesOptions = Query<'/api/v5/episode'> & (
  | { seriesId: number; episodeIds?: never; episodeFileId?: never }
  | { seriesId?: never; seasonNumber?: never; episodeIds: number[]; episodeFileId?: never }
  | { seriesId?: never; seasonNumber?: never; episodeIds?: never; episodeFileId: number }
)
export type GetEpisodeFilesOptions = Query<'/api/v5/episodefile'> &
  ({ seriesId: number; episodeFileIds?: never } | { seriesId?: never; episodeFileIds: number[] })
export type GetManualImportOptions = Query<'/api/v5/manualimport'> & (
  | { folder: string; seriesId?: never; seasonNumber?: never; downloadIds?: never }
  | { folder?: never; seriesId: number; downloadIds?: never }
  | { folder?: never; seasonNumber?: never; downloadIds: string[] }
)
export type ManualImport = Schema['ManualImportResource']
export type QualityDefinition = Schema['QualityDefinitionResource']
export type QualityProfileQualityItem = Schema['QualityProfileQualityItemResource']
export type CalendarOptions = Query<'/api/v5/calendar'>
export type GetHistoryOptions = Omit<Query<'/api/v5/history'>, 'eventType'> & {
  eventType?: EventTypeFilter
}
export type HistoryFilter = {
  eventType?: EventTypeInput
  includeSubresources?: Schema['HistorySubresource'][]
}

// Both enums are checked by QueueController.ValidateRemovalOptions even
// though the OpenAPI query parameters are marked optional.
export type DeleteQueueOptions = {
  removalMethod: Schema['QueueRemovalMethod']
  blocklistMethod: Schema['QueueBlocklistMethod']
  message?: string
}
