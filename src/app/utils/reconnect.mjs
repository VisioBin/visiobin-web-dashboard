/**
 * Exponential reconnect backoff for WebSocket hooks: 1s, 2s, 4s … capped
 * at 30s so a long outage does not hammer the server, and a short blip
 * recovers within a couple of seconds. `attempt` is 1-based (first retry).
 */
export function getReconnectDelay(attempt) {
  const exp = Math.max(0, Math.min(attempt - 1, 5));
  return Math.min(30000, 1000 * 2 ** exp);
}

/**
 * Parse one raw WebSocket frame and fan it out to all hub subscribers.
 * Malformed frames return null; a throwing subscriber is isolated so it
 * cannot break delivery to the others. Returns the parsed message.
 */
export function dispatchWsMessage(handlers, raw) {
  let msg;
  try {
    msg = JSON.parse(raw);
  } catch {
    return null;
  }
  for (const handler of handlers) {
    try {
      handler(msg);
    } catch (err) {
      console.error("WS hub handler error:", err);
    }
  }
  return msg;
}
