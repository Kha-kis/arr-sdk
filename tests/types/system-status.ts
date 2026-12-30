import type { LidarrClient, SystemResource as LidarrStatus } from '../../src/lidarr/index.js'
import type { ReadarrClient, SystemResource as ReadarrStatus } from '../../src/readarr/index.js'

declare const lidarr: LidarrClient
declare const readarr: ReadarrClient
declare const client: LidarrClient | ReadarrClient

const lidarrStatus: Promise<LidarrStatus> = lidarr.system.get()
const readarrStatus: Promise<ReadarrStatus> = readarr.system.get()
const status: ReturnType<typeof client.system.getStatus> = client.system.get()
