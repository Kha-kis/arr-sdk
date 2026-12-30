import type { ClientMethods } from '../../core/resource.js'
import { readSearchReceipt, search, type SonarrSearch } from '../../protocol/commands.js'
import { sonarrV5 } from '../../protocol/paths.js'
import type { CommandResource } from './types.js'

export type SonarrCommand = SonarrSearch

function searchBody(command: SonarrCommand): SonarrCommand {
  switch (command.name) {
    case 'EpisodeSearch': return search.episodes(command.episodeIds)
    case 'SeasonSearch': return search.season(command.seriesId, command.seasonNumber)
    case 'SeriesSearch': return search.series(command.seriesId)
    default: throw new TypeError('Unsupported search command')
  }
}

export class Commands {
  constructor(
    private http: ClientMethods,
    private submit: (command: SonarrSearch) => Promise<{ status: number; data: CommandResource }>
  ) {}

  getAll(): Promise<CommandResource[]> {
    return this.http.get(sonarrV5.command)
  }

  getById(commandId: number): Promise<CommandResource> {
    return this.http.get(sonarrV5.commandById(commandId))
  }

  /** Send once. A returned command ID does not prove completion or a download. */
  async execute(command: SonarrCommand): Promise<CommandResource> {
    const body = searchBody(command)
    const { status, data } = await this.submit(body)
    if (readSearchReceipt(status, data, body).kind !== 'acknowledged') {
      throw new Error('Unconfirmed Sonarr command. Check command history before submitting another search.')
    }
    return data
  }

  episodeSearch(episodeIds: number[]): Promise<CommandResource> {
    return this.execute({ name: 'EpisodeSearch', episodeIds })
  }

  seasonSearch(seriesId: number, seasonNumber: number): Promise<CommandResource> {
    return this.execute({ name: 'SeasonSearch', seriesId, seasonNumber })
  }

  seriesSearch(seriesId: number): Promise<CommandResource> {
    return this.execute({ name: 'SeriesSearch', seriesId })
  }
}
