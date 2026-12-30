import { lookupQueueItem } from '../../protocol/queue.js'
import type { ClientMethods } from '../../core/resource.js'
import type { DeleteQueueOptions, GetQueueDetailsOptions, GetQueueOptions, Queue, QueueStatus } from './types.js'
import { sonarrV5 } from '../../protocol/paths.js'
import { id, ids } from '../../protocol/identifiers.js'
import { Pages } from './paging.js'

const path = '/api/v5/queue'
const removal = ['removeFromClient', 'changeCategory', 'ignore'] satisfies DeleteQueueOptions['removalMethod'][]
const blocklist = ['doNotBlocklist', 'blocklistAndSearch', 'blocklistOnly'] satisfies DeleteQueueOptions['blocklistMethod'][]

function removalQuery(options: DeleteQueueOptions) {
  const { removalMethod, blocklistMethod, message } = options ?? {}
  if (!removal.includes(removalMethod) || !blocklist.includes(blocklistMethod) ||
      (message !== undefined && typeof message !== 'string') ||
      Object.keys(options).some(key => !['removalMethod', 'blocklistMethod', 'message'].includes(key))) {
    throw new TypeError('Provide explicit v5 removalMethod and blocklistMethod, plus an optional message')
  }
  return { removalMethod, blocklistMethod, message }
}

export class QueueResource extends Pages<Queue, GetQueueOptions> {
  constructor(
    private http: ClientMethods,
    private mutate: (method: 'POST' | 'DELETE', path: string, body?: unknown, params?: Record<string, unknown>) => Promise<void>
  ) {
    super(http, path)
  }

  /** Fetch the full details list once. This lookup alone cannot authorize a queue mutation. */
  async getById(queueId: number): Promise<Queue> {
    return lookupQueueItem(queueId, () => this.getDetails())
  }

  async getDetails(options?: GetQueueDetailsOptions): Promise<Queue[]> {
    return this.http.get(sonarrV5.queueDetails(options))
  }

  getStatus(): Promise<QueueStatus> {
    return this.http.get(path + '/status')
  }

  /** One queue ID covers every linked episode in the download. Use the queue ID from the same v5 instance. */
  async delete(queueId: number, options: DeleteQueueOptions): Promise<void> {
    return this.mutate('DELETE', `${path}/${id(queueId)}`, undefined, removalQuery(options))
  }

  /** The provider deduplicates downloads and returns no per-ID receipt. Reconcile the queue before another action. */
  async bulkDelete(queueIds: number[], options: DeleteQueueOptions): Promise<void> {
    return this.mutate('DELETE', path + '/bulk', { ids: ids(queueIds) }, removalQuery(options))
  }

  async grab(queueId: number): Promise<void> {
    return this.mutate('POST', `${path}/grab/${id(queueId)}`)
  }

  /** A failed batch may have started some downloads. Never retry the whole batch blindly. */
  async bulkGrab(queueIds: number[]): Promise<void> {
    return this.mutate('POST', path + '/grab/bulk', { ids: ids(queueIds) })
  }
}
