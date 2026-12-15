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
