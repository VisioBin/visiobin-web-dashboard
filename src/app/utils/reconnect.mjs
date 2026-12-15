/**
 * Exponential reconnect backoff for WebSocket hooks: 1s, 2s, 4s … capped
 * at 30s so a long outage does not hammer the server, and a short blip
 * recovers within a couple of seconds. `attempt` is 1-based (first retry).
 */
export function getReconnectDelay(attempt) {
  const exp = Math.max(0, Math.min(attempt - 1, 5));
  return Math.min(30000, 1000 * 2 ** exp);
}
