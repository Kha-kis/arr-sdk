import type { ClientMethods } from '../../core/resource.js'
import type { PaginatedResponse } from '../../core/types.js'

type Paging = { page?: number; pageSize?: number }

// V5 servers may cap the requested page size. Never declare a traversal
// complete based on the requested size, or keep fetching a repeated page.
export class Pages<T extends { id?: number }, Options extends Paging> {
  constructor(
    private client: ClientMethods,
    private path: string,
    private params: (options: Options) => Record<string, unknown> = options => ({ ...options })
  ) {}

  async get(options?: Options): Promise<PaginatedResponse<T>> {
    const result = await this.client.get<PaginatedResponse<T>>(this.path, options && this.params(options))
    if (!result || !Number.isSafeInteger(result.page) || result.page !== (options?.page ?? 1) || result.page < 1 ||
        !Number.isSafeInteger(result.pageSize) || result.pageSize < 1 ||
        !Number.isSafeInteger(result.totalRecords) || result.totalRecords < 0 || !Array.isArray(result.records)) {
      throw new Error(`Invalid page from ${this.path}`)
    }
    return result
  }

  async *getAll(options?: Omit<Options, 'page'>): AsyncGenerator<T, void, undefined> {
    let pageSize = options?.pageSize ?? 50
    let total: number | undefined
    const seen = new Set<number>()
    for (let page = 1; ; page++) {
      const result = await this.get({ ...options, page, pageSize } as Options)
      if (total !== undefined && (result.totalRecords !== total || result.pageSize !== pageSize)) {
        throw new Error(`Pagination changed during traversal of ${this.path}`)
      }
      total = result.totalRecords
      pageSize = result.pageSize
      const remaining = total - (page - 1) * pageSize
      if (result.records.length !== Math.min(remaining, pageSize)) {
        throw new Error(`Incomplete page from ${this.path}`)
      }
      for (const record of result.records) {
        const key = record?.id
        if (typeof key !== 'number' || !Number.isSafeInteger(key) || key < 1) {
          throw new Error(`Missing or invalid record ID from ${this.path}`)
        }
        if (seen.has(key)) throw new Error(`Duplicate record ID from ${this.path}`)
        seen.add(key)
      }
      yield* result.records
      if (remaining <= pageSize) return
    }
  }

  async getAllArray(options?: Omit<Options, 'page'>): Promise<T[]> {
    const results: T[] = []
    for await (const record of this.getAll(options)) results.push(record)
    return results
  }
}
