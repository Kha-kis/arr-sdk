import type { ClientMethods } from '../../core/resource.js'
import { encodeEventType } from '../resources/history.js'
import { id } from '../../protocol/identifiers.js'
import { Pages } from './paging.js'
import type { GetHistoryOptions, History, HistoryFilter } from './types.js'

const path = '/api/v5/history'

function filters(options?: GetHistoryOptions) {
  return { ...options, eventType: encodeEventType(options?.eventType) }
}

export class HistoryResource extends Pages<History, GetHistoryOptions> {
  constructor(private http: ClientMethods) {
    super(http, path, filters)
  }

  getSince(date: Date | string, options?: HistoryFilter): Promise<History[]> {
    return this.http.get(path + '/since', { ...filters(options), date })
  }

  getSeries(seriesId: number, options?: HistoryFilter): Promise<History[]> {
    return this.http.get(path + '/series', { ...filters(options), seriesId: id(seriesId) })
  }

  getSeason(seriesId: number, seasonNumber: number, options?: HistoryFilter): Promise<History[]> {
    return this.http.get(path + '/season', { ...filters(options), seriesId: id(seriesId), seasonNumber })
  }

  getEpisode(episodeId: number, options?: HistoryFilter): Promise<History[]> {
    return this.http.get(path + '/episode', { ...filters(options), episodeId: id(episodeId) })
  }
}
