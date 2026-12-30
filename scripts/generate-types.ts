import openapiTS, { astToString } from 'openapi-typescript'
import { createHash } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

// Keep the legacy client on Sonarr 4's v3 schema. The Sonarr 5 compatibility
// controller has a different schema and must not replace the v3 baseline.
const compatibility = [
  {
    name: 'sonarr',
    url: 'https://raw.githubusercontent.com/Sonarr/Sonarr/cab419ade8ac7fcab5bf80394ee492abd35d5f5a/src/Sonarr.Api.V3/openapi.json',
    sha256: '03108f7f6b20300b84af879392ac44947cd3d3c19c073184e5fbf94e127165f9'
  },
  {
    name: 'sonarr/v5',
    url: 'https://raw.githubusercontent.com/Sonarr/Sonarr/47a64489a6ae17e73057a2b7b5fb7970b8b16323/src/Sonarr.Api.V5/openapi.json',
    sha256: 'c4b9350ca4fd189cd244a25e05a141ab25baa2c58230ff860f21f25514e1e9c3'
  },
  {
    name: 'radarr',
    url: 'https://raw.githubusercontent.com/Radarr/Radarr/e4072a15adfa6922d3a5732b6a00ccd5cabdf7b9/src/Radarr.Api.V3/openapi.json',
    sha256: 'e18760910a8bfa22ec60da0162051f58d7fe566a1c4832c03b3af50501edc0d3'
  }
]

const upstream = [
  ...compatibility.map(spec => spec.name === 'sonarr' ? spec : {
    name: spec.name,
    url: spec.url.replace(/\/[0-9a-f]{40}\//, '/develop/')
  }),
  { name: 'prowlarr', url: 'https://raw.githubusercontent.com/Prowlarr/Prowlarr/develop/src/Prowlarr.Api.V1/openapi.json' },
  { name: 'lidarr', url: 'https://raw.githubusercontent.com/lidarr/Lidarr/develop/src/Lidarr.Api.V1/openapi.json' },
  { name: 'readarr', url: 'https://raw.githubusercontent.com/Readarr/Readarr/develop/src/Readarr.Api.V1/openapi.json' }
]

async function generate() {
  const specs = process.argv.includes('--compat') ? compatibility : upstream
  for (const spec of specs) {
    console.log(`Generating ${spec.name} types from ${spec.url}`)
    const response = await fetch(spec.url)
    if (!response.ok) throw new Error(`${spec.name} returned HTTP ${response.status}`)
    const bytes = Buffer.from(await response.arrayBuffer())
    if ('sha256' in spec && createHash('sha256').update(bytes).digest('hex') !== spec.sha256) {
      throw new Error(`Unexpected OpenAPI content for ${spec.name}`)
    }
    const ast = await openapiTS(JSON.parse(bytes.toString('utf8')), {
      exportType: true,
      alphabetize: true,
      pathParamsAsTypes: false
    })
    const dir = path.join(__dirname, '..', 'src', spec.name)
    await fs.mkdir(dir, { recursive: true })
    await fs.writeFile(path.join(dir, 'generated-types.ts'), astToString(ast), 'utf8')
  }
}

generate().catch(error => {
  console.error(error)
  process.exitCode = 1
})
