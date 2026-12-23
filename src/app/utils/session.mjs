// Single source of truth for the access-token storage key. Auth state
// (useAuth) and the refresh flow (api.js) must agree on it, or a refreshed
// token is written somewhere nobody reads.
export const TOKEN_STORAGE_KEY = "visiobin_token";

/** Parse a response body as JSON without throwing on empty/non-JSON bodies. */
export function parseJsonOrNull(text) {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** <img> cannot send headers, so a same-origin camera gets the JWT as ?token=. */
export function cameraSrc(src, apiBase, token) {
  if (!token || !URL.canParse(src) || !URL.canParse(apiBase)) return src;
  const url = new URL(src);
  // never hand the token to another host (e.g. a camera on the LAN)
  if (url.origin !== new URL(apiBase).origin) return src;
  url.searchParams.set("token", token);
  return url.href;
}
