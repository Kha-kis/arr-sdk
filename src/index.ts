// Main exports
export { SonarrClient, SonarrV5Client } from './sonarr/index.js'
export { RadarrClient } from './radarr/index.js'
export { ProwlarrClient } from './prowlarr/index.js'
export { LidarrClient } from './lidarr/index.js'
export { ReadarrClient } from './readarr/index.js'

// Core exports
export { BaseClient } from './core/client.js'
export type { ClientConfig, RequestConfig, PaginatedResponse, PaginationOptions, SortDirection } from './core/types.js'
export {
  ArrError,
  ValidationError,
  NotFoundError,
  UnauthorizedError,
  ForbiddenError,
  ConflictError,
  ServerError,
  TimeoutError,
  NetworkError,
  type ValidationErrorDetail
} from './core/errors.js'
