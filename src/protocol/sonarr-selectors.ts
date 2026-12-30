import { id, ids } from './identifiers.js'
import type {
  GetEpisodesOptions, GetEpisodeFilesOptions, GetManualImportOptions, GetQueueDetailsOptions
} from '../sonarr/v5/types.js'

function season(value?: number) {
  if (value !== undefined && value !== 0) id(value)
}

function oneOf(...values: unknown[]) {
  if (values.filter(value => value !== undefined).length !== 1) {
    throw new TypeError('Choose exactly one Sonarr selector')
  }
}

function checkKeys(options: object, keys: string[]) {
  if (Object.keys(options).some(key => !keys.includes(key))) {
    throw new TypeError('Unsupported Sonarr v5 selector')
  }
}

export function episodeQuery(options: GetEpisodesOptions) {
  checkKeys(options, ['seriesId', 'seasonNumber', 'episodeFileId', 'episodeIds', 'includeSubresources'])
  const { seriesId, seasonNumber, episodeFileId, episodeIds } = options
  oneOf(seriesId, episodeIds, episodeFileId)
  if (seriesId !== undefined) id(seriesId)
  if (seasonNumber !== undefined && seriesId === undefined) throw new TypeError('A season requires a series')
  season(seasonNumber)
  if (episodeIds !== undefined) ids(episodeIds)
  if (episodeFileId !== undefined) id(episodeFileId)
  return options
}

export function episodeFileQuery(options: GetEpisodeFilesOptions) {
  checkKeys(options, ['seriesId', 'episodeFileIds'])
  oneOf(options.seriesId, options.episodeFileIds)
  if (options.seriesId !== undefined) id(options.seriesId)
  else ids(options.episodeFileIds)
  return options
}

export function queueDetailsQuery(options: GetQueueDetailsOptions = {}) {
  checkKeys(options, ['seriesId', 'episodeIds', 'includeSubresources'])
  if (options.seriesId !== undefined || options.episodeIds !== undefined) {
    oneOf(options.seriesId, options.episodeIds)
    if (options.seriesId !== undefined) id(options.seriesId)
    else if (options.episodeIds !== undefined) ids(options.episodeIds)
  }
  return options
}

export function manualImportQuery(options: GetManualImportOptions) {
  checkKeys(options, ['folder', 'seriesId', 'seasonNumber', 'downloadIds', 'filterExistingFiles'])
  const { folder, seriesId, seasonNumber, downloadIds } = options
  if (seriesId !== undefined) id(seriesId)
  if (downloadIds !== undefined) {
    if (folder !== undefined || seasonNumber !== undefined || !Array.isArray(downloadIds) || !downloadIds.length ||
        !Array.from(downloadIds).every(value => typeof value === 'string' && value.trim())) {
      throw new TypeError('Expected download IDs with an optional series ID')
    }
  } else if (seriesId !== undefined) {
    if (folder !== undefined) throw new TypeError('Choose a series or a folder')
    season(seasonNumber)
  } else if (seasonNumber !== undefined || typeof folder !== 'string' || !folder.trim()) {
    throw new TypeError('Expected a folder, series or download IDs')
  }
  return options
}
