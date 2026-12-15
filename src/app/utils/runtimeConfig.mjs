// Runtime configuration backed by the Config page (localStorage).
// Defaults mirror the previously hardcoded behavior exactly, so wiring
// the Config page to these values changes nothing until the user saves
// different ones. Values are read when hooks mount / helpers are called,
// so polling/threshold changes apply after a page reload.

export const RUNTIME_CONFIG_KEY = "visiobin_config";

export const DEFAULT_RUNTIME_CONFIG = Object.freeze({
  pollDashboard: 5,
  pollAlerts: 8,
  pollBins: 10,
  binWarningPct: 60,
  binCriticalPct: 80,
  enableBrowserNotif: true,
  autoRefresh: true,
});

function positiveNumber(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function clampedPct(value, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(100, Math.max(0, n));
}

function booleanOr(value, fallback) {
  return typeof value === "boolean" ? value : fallback;
}

/**
 * Merge a stored config object over defaults, validating every field so
 * tampered/stale localStorage can never poison intervals or thresholds.
 */
export function mergeRuntimeConfig(raw) {
  const merged = { ...DEFAULT_RUNTIME_CONFIG };
  if (!raw || typeof raw !== "object") return merged;
  merged.pollDashboard = positiveNumber(raw.pollDashboard, merged.pollDashboard);
  merged.pollAlerts = positiveNumber(raw.pollAlerts, merged.pollAlerts);
  merged.pollBins = positiveNumber(raw.pollBins, merged.pollBins);
  merged.binWarningPct = clampedPct(raw.binWarningPct, merged.binWarningPct);
  merged.binCriticalPct = clampedPct(raw.binCriticalPct, merged.binCriticalPct);
  merged.enableBrowserNotif = booleanOr(raw.enableBrowserNotif, merged.enableBrowserNotif);
  merged.autoRefresh = booleanOr(raw.autoRefresh, merged.autoRefresh);
  return merged;
}

export function readRuntimeConfig() {
  if (typeof window === "undefined") return { ...DEFAULT_RUNTIME_CONFIG };
  try {
    const stored = window.localStorage.getItem(RUNTIME_CONFIG_KEY);
    return mergeRuntimeConfig(stored ? JSON.parse(stored) : null);
  } catch {
    return { ...DEFAULT_RUNTIME_CONFIG };
  }
}

/** Poll interval in ms for a seconds-valued config key. */
export function pollIntervalMs(key) {
  return readRuntimeConfig()[key] * 1000;
}
