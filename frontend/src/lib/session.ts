/** Remove the local login token from the address before any requests or rendering. */
export function takeLoginToken(
  location: { hash: string; pathname: string; search: string },
  history: { replaceState: (state: unknown, unused: string, url: string) => void },
): string {
  const fragment = new URLSearchParams(location.hash.slice(1))
  const token = fragment.get('token') || ''
  if (fragment.has('token')) history.replaceState(null, '', location.pathname + location.search)
  return token
}