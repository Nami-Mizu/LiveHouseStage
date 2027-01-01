/**
 * Parses an absolute http(s) URL. Other schemes, relative values and URLs with
 * embedded credentials are rejected (returns null).
 */
export function parseHttpUrl(value: unknown): URL | null {
  if (typeof value !== 'string') return null
  const input = value.trim()
  if (input === '') return null
  let url: URL
  try {
    url = new URL(input)
  } catch {
    return null
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
  if (url.username !== '' || url.password !== '') return null
  return url
}

/**
 * Returns the origin (scheme + host + port) of a valid http(s) URL, or null.
 * The Web client requests absolute `/api` and `/ws` paths, so a server is always
 * identified and loaded by its origin.
 */
export function normalizeWebOrigin(value: unknown): string | null {
  return parseHttpUrl(value)?.origin ?? null
}

/**
 * Accepts either a full http(s) URL or a bare server address such as
 * "203.135.99.141" or "192.168.1.20:8787". Bare addresses default to http.
 */
export function normalizeServerAddress(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const input = value.trim()
  if (input === '') return null
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(input) ? input : `http://${input}`
  return normalizeWebOrigin(withScheme)
}
