// These provider IDs are positive Int32 values. Validate before constructing
// a URL or serializing a command, including calls from untyped JS clients.
export function id(value: number): number {
  if (!Number.isInteger(value) || value < 1 || value > 0x7fffffff) {
    throw new TypeError('Expected a positive 32-bit ID')
  }
  return value
}

export function ids(values: number[]): number[] {
  if (!Array.isArray(values) || !values.length || new Set(values).size !== values.length) {
    throw new TypeError('Expected a non-empty list of distinct IDs')
  }
  return Array.from(values, id)
}
