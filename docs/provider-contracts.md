# Sonarr and Radarr provider contracts

An application version and an API version answer different questions. Choose a client explicitly for each configured instance. Keep saved queue and command IDs scoped to that instance and API version.

| Source checked | Client | Queue associations to request |
| --- | --- | --- |
| [Sonarr 4.0.20.3014](https://github.com/Sonarr/Sonarr/tree/cab419ade8ac7fcab5bf80394ee492abd35d5f5a/src/Sonarr.Api.V3) | `SonarrClient` | `includeEpisode: true` |
| [Sonarr 5.0.0.3190](https://github.com/Sonarr/Sonarr/tree/f8e9c8e6c363f4d8a225332f772afcff858f1109/src/Sonarr.Api.V5) and [5.0.0.3250](https://github.com/Sonarr/Sonarr/tree/0d6c347c6b8d42f114365a760ea84976a4cdd187/src/Sonarr.Api.V5) | `SonarrV5Client` | `includeSubresources: ['episodes']` |
| [Radarr 6.4.4.10685](https://github.com/Radarr/Radarr/releases/tag/v6.4.4.10685) and [7.1.2.11103](https://github.com/Radarr/Radarr/tree/20851c9cdf742c91a2d2d44a025ff0bf5d86273b/src/Radarr.Api.V3) | `RadarrClient` | `includeMovie: true` |

These are source and request-fixture comparisons. Verify the endpoints you use on your exact installation, especially prerelease builds. Sonarr 5 also has compatibility endpoints under v3. Switching from those endpoints to v5 requires a fresh read of the queue.

## Native Sonarr 5 coverage

Import `SonarrV5Client`, `paths` and `components` from `arr-sdk/sonarr/v5`. The generated schema covers more routes than the convenience client.

- Read system status, series, episodes, episode files, posters, calendar, wanted items, history, queue, manual import previews, quality definitions, profiles, tags, root folders, custom formats, connections and selected settings.
- Submit episode, season and series searches and read commands. Queue actions support grab and removal, individually or in bulk. Import execution and profile updates are outside these native convenience methods.
- Use one episode selector at a time. A season requires a series. For manual imports, pass `downloadIds` as a list, an individual folder, or a series. The v3 APIs use `downloadId` for a single download.
- A history query uses `episode` as a subresource. A queue query uses `episodes`. History event filters accept SDK names or numeric codes. Repeated filters become repeated query keys.
- The v5 pagination helpers reject changing totals, repeated records and short pages during traversal. A generator can yield records before a later page fails. Collect and verify the complete result before using it for an all-items decision. A sequence of pages cannot guarantee a consistent snapshot of a changing queue.

## Request safety

Native Sonarr v5 requires an HTTP or HTTPS base URL with an optional path prefix. Give the client the installation root without credentials, a query string or a fragment. Use the final service URL because this client rejects redirects. On Node.js its requests with side effects use a single-use body to prevent [Fetch from repeating them on HTTP 421](https://fetch.spec.whatwg.org/#http-network-or-cache-fetch).

For existing clients, set `strictTransport: true` to use the same transport policy. They retain their previous transport behavior by default. This option does not alter provider permissions, command result interpretation or the behavior of proxies outside the SDK. Use request hooks only for trusted code.

## Queue and search outcomes

### Checking for a search already in the queue

[Sonarr](https://github.com/Sonarr/Sonarr/blob/0d6c347c6b8d42f114365a760ea84976a4cdd187/src/NzbDrone.Core/Download/Pending/PendingReleaseService.cs#L447-L519) and [Radarr](https://github.com/Radarr/Radarr/blob/20851c9cdf742c91a2d2d44a025ff0bf5d86273b/src/NzbDrone.Core/Download/Pending/PendingReleaseService.cs#L331-L351) include pending releases in their queue. Those entries can have a queue ID and a complete media association before they have a download ID.

Use `readSonarrQueueTarget('v3', row)`, `readSonarrQueueTarget('v5', row)` or `readRadarrQueueTarget(row)` from `arr-sdk/protocol` for a read-only overlap check. Request the nested episode or movie details from the table above. On paged queue requests set `includeUnknownSeriesItems: true` for Sonarr or `includeUnknownMovieItems: true` for Radarr so unassociated items stay visible. Both providers filter out fallback releases. An unexpected fallback row or a pending row with a media error yields `unknown`.

| Result | What the caller can establish |
| --- | --- |
| `matched` | A recognized tracked status, a download ID and the associated movie or episodes. |
| `pending` | The same media membership with a queue ID and reason of `delay` or `downloadClientUnavailable`. This result has no download ID. |
| `unknown` | The row cannot establish membership. An overlap check must stop if any required row is unknown. |

Check **all** members of a grouped release and count both tracked and pending matches as possible duplicates. Check page completeness, consistent IDs across rows and freshness separately. These functions do not authorize a search, grab or removal. Use the existing stricter download identity checks for actions on a tracked item.

For a fresh lookup by Radarr's local movie ID, `radarrV3.movieById(17)` produces `/api/v3/movie/17`. Verify that the response still identifies the movie you selected. The list filter `radarrV3.movies({ tmdbId: 17 })` uses a different identifier.

### Tracked downloads and search acknowledgments

`queue.getById(id)` reads the entire tracked and pending queue through `queue/details` once, then looks for one exact ID. Sonarr and Radarr reserve the item route for DELETE. A missing, malformed or ambiguous result raises an error. For repeated lookups, fetch one list and index it locally. Keep separate completeness and identity checks for cleanup.

Sonarr [groups episodes by download](https://github.com/Sonarr/Sonarr/blob/0d6c347c6b8d42f114365a760ea84976a4cdd187/src/NzbDrone.Core/Queue/QueueService.cs). Use `readSonarrQueueEpisodes('v3', row)`, `readSonarrQueueEpisodes('v5', row)` or `readRadarrQueueMovie(row)` from `arr-sdk/protocol` with the associations above. If the result is `unknown`, leave the item alone. A match describes one row. Check instance, current download identity, other affected rows and user intent before any action.

V5 removal requires both `removalMethod` and `blocklistMethod`. A successful response is HTTP 204. [Bulk removal](https://github.com/Sonarr/Sonarr/blob/0d6c347c6b8d42f114365a760ea84976a4cdd187/src/Sonarr.Api.V5/Queue/QueueController.cs) deduplicates downloads and can reject missing IDs before removal. A 204 carries no per-ID result. [Bulk grab](https://github.com/Sonarr/Sonarr/blob/0d6c347c6b8d42f114365a760ea84976a4cdd187/src/Sonarr.Api.V5/Queue/QueueActionController.cs) can fail after earlier items were processed. Reconcile the outcome per download. An error or timeout can follow a successful change. The v5 client refuses redirects and does not replay actions.

Applications with their own transport can use the protocol helpers without giving the SDK credentials. The following example checks the response to one search request.

```ts
import { readSearchReceipt, search, sonarrV5 } from 'arr-sdk/protocol'

const path = sonarrV5.command
const body = search.episodes([101, 102])

// Supply the status and decoded JSON from the request that used path and body.
function inspect(status: number, json: unknown) {
  return readSearchReceipt(status, json, body)
}
```

Send command fields at the top level. A matching HTTP 201, command ID, name, status and target in the returned body establish acknowledgment only. The server can return an existing command. Read `providerStatus` and reconcile actual progress separately. An `unknown` result gives no permission to resend. Keep durable attempts, instance ownership, retry policy and authorization in the application.

## Quality limits

Use `qualitySizeStorage(app, version)` only as a read hint. Check each provider's actual representation before editing. Sonarr 4 and Radarr 6 and 7 use quality definitions. In Sonarr 5 inspect the quality items within each profile, including grouped items. A compatibility-route update can affect multiple profiles. The `resetQualityDefinitions()` helper only builds a command. It cannot reset Sonarr 5 per-profile size limits.

## Regeneration

`npm run generate:compat` verifies SHA-256 before generating the pinned [Sonarr 4 v3](https://github.com/Sonarr/Sonarr/blob/cab419ade8ac7fcab5bf80394ee492abd35d5f5a/src/Sonarr.Api.V3/openapi.json), [Sonarr 5 v5](https://github.com/Sonarr/Sonarr/blob/47a64489a6ae17e73057a2b7b5fb7970b8b16323/src/Sonarr.Api.V5/openapi.json) and [Radarr v3](https://github.com/Radarr/Radarr/blob/e4072a15adfa6922d3a5732b6a00ccd5cabdf7b9/src/Radarr.Api.V3/openapi.json) schemas. Review the source and update the pins together when adopting a new revision.

`npm run generate` tracks upstream schemas for the regeneration workflow while keeping Sonarr 4 pinned. When a regeneration PR changes Sonarr or Radarr, update its pinned revision and source digest before merging. On a clean checkout of the committed PR, run `npm run generate:compat` and `git diff --exit-code -- src/sonarr src/radarr`. Both must pass. Review differences in controller behavior and enum values alongside the generated API. Run `npm run typecheck`, `npm run test:types`, `npm run test:run` and `npm run build` before packaging. Publishing uses the checked-in definitions.
