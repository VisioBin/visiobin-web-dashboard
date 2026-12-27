import assert from "node:assert/strict";

import {
  averageConfidence,
  averageInferenceMs,
  deriveAiExplanation,
  deriveSystemState,
  earliestFullTime,
  formatForecastTime,
  groupClassificationsByDay,
  hasChartFallbackData,
  hasClassificationData,
  hasTelemetryData,
  mapDailyStats,
  mapProcessingHistory,
  getBinLevel,
  mapVolumeHistory,
  normalizeSummaryBin,
} from "../src/app/utils/realDataTransforms.mjs";
import { TOKEN_STORAGE_KEY, parseJsonOrNull } from "../src/app/utils/session.mjs";
import { dispatchWsMessage, getReconnectDelay } from "../src/app/utils/reconnect.mjs";
import { DEFAULT_RUNTIME_CONFIG, mergeRuntimeConfig } from "../src/app/utils/runtimeConfig.mjs";

assert.deepEqual(mapVolumeHistory([]), []);

const soon = "2026-12-24T03:47:00Z";
const later = "2026-12-26T03:47:00Z";
assert.equal(earliestFullTime(null), null);
assert.equal(earliestFullTime({ estimated_full_organic: null, estimated_full_inorganic: later }), later);
assert.equal(earliestFullTime({ estimated_full_organic: later, estimated_full_inorganic: soon }), soon);
assert.equal(formatForecastTime(null, "id"), null);
assert.match(formatForecastTime(later, "id"), /2[56] Des/);
assert.match(formatForecastTime(later, "en"), /Dec 2[56]/);

assert.deepEqual(
  mapVolumeHistory([
    { hour: "08:00", volume: 42.5 },
    { hour: "09:00", volume: null },
  ]),
  [
    { jam: "08:00", volume: 42.5 },
    { jam: "09:00", volume: 0 },
  ],
);

assert.deepEqual(
  mapDailyStats([{ day: "26/05", organic: 3, inorganic: 2 }]),
  [{ hari: "26/05", organik: 3, anorganik: 2 }],
);

assert.deepEqual(
  mapProcessingHistory([{ hour: "10:00", items: 7 }]),
  [{ jam: "10:00", items: 7 }],
);

const logs = [
  {
    id: 1,
    predicted_class: "organic",
    confidence: 0.91,
    inference_time_ms: 120,
    classified_at: "2026-05-26T08:15:00Z",
  },
  {
    id: 2,
    predicted_class: "inorganic",
    confidence: 0.81,
    inference_time_ms: 80,
    classified_at: "2026-05-26T09:15:00Z",
  },
  {
    id: 3,
    predicted_class: "organic",
    confidence: 0.78,
    inference_time_ms: 100,
    classified_at: "2026-05-25T09:15:00Z",
  },
];

assert.equal(averageConfidence([]), 0);
assert.equal(averageConfidence(logs), 83.3);
assert.equal(averageInferenceMs([]), 0);
assert.equal(averageInferenceMs(logs), 100);

assert.deepEqual(groupClassificationsByDay(logs), [
  { tgl: "25/05/2026", organik: 1, anorganik: 0, total: 1, avgAccuracy: 78 },
  { tgl: "26/05/2026", organik: 1, anorganik: 1, total: 2, avgAccuracy: 86 },
]);

// Day grouping follows Asia/Jakarta: 17:30Z is 00:30 WIB the NEXT day.
assert.deepEqual(
  groupClassificationsByDay([
    { predicted_class: "organic", confidence: 0.5, classified_at: "2026-05-25T17:30:00Z" },
  ]),
  [{ tgl: "26/05/2026", organik: 1, anorganik: 0, total: 1, avgAccuracy: 50 }],
);

assert.equal(hasClassificationData({ distribution: [{ name: "Organik", value: 0 }] }, []), false);
assert.equal(hasClassificationData({ distribution: [{ name: "Organik", value: 1 }] }, []), true);
assert.equal(hasClassificationData({}, logs), true);

assert.equal(hasTelemetryData({ bin_statuses: [] }), false);
assert.equal(hasTelemetryData({ volume_history: [{ hour: "10:00", volume: 0 }] }), true);
assert.equal(hasTelemetryData({ bin_statuses: [{ volume_organic_pct: 12, volume_inorganic_pct: 0 }] }), true);

assert.deepEqual(deriveSystemState({ hasError: true }), { tone: "error", messageKey: "offline" });
assert.deepEqual(deriveSystemState({ hasError: false, unreadCount: 2 }), { tone: "warning", messageKey: "needs_attention" });
assert.deepEqual(deriveSystemState({ hasError: false, hasTelemetry: false, hasClassifications: false }), { tone: "muted", messageKey: "waiting_real_data" });
assert.deepEqual(deriveSystemState({ hasError: false, hasTelemetry: true, hasClassifications: true }), { tone: "ok", messageKey: "real_data_active" });

assert.deepEqual(deriveAiExplanation([]), {
  confidence: 0,
  trend: "unknown",
  misclassificationRisk: "unknown",
  reason: "Belum ada log klasifikasi yang bisa dianalisis.",
  sampleLabel: "-",
  sampleTime: "-",
});
assert.equal(deriveAiExplanation([{ item: "organic", prob: 92, time: "10:00" }]).confidence, 92);
assert.equal(deriveAiExplanation([{ item: "organic", prob: 62 }, { item: "inorganic", prob: 58 }, { item: "organic", prob: 65 }]).misclassificationRisk, "high");
assert.equal(hasChartFallbackData([{ organic: 0, inorganic: 0 }]), false);
assert.equal(hasChartFallbackData([{ organic: 1, inorganic: 0 }]), true);

// Batch 1: backend BinStatusSummary shape -> shape PetaView consumers read.
const summaryBin = normalizeSummaryBin({
  bin_id: "bin-1",
  bin_name: "Bin Utara",
  status: "active",
  location: "Gerbang Utara",
  latitude: -6.36,
  longitude: 106.82,
  volume_organic_pct: 90,
  volume_inorganic_pct: 10,
  gas_amonia_ppm: 12,
  battery_pct: 77,
  wifi_rssi_dbm: -55,
});
assert.equal(summaryBin.id, "bin-1");
assert.equal(summaryBin.name, "Bin Utara");
assert.equal(summaryBin.latest_reading.volume_organic_pct, 90);
assert.equal(summaryBin.latest_reading.volume_inorganic_pct, 10);
assert.equal(summaryBin.latest_reading.wifi_rssi_dbm, -55);
// Original summary fields are preserved for other consumers.
assert.equal(summaryBin.bin_id, "bin-1");
assert.equal(summaryBin.volume_organic_pct, 90);

// Bin with no reading yet (backend sends null volumes) must not invent a reading.
const emptySummaryBin = normalizeSummaryBin({
  bin_id: "bin-2",
  bin_name: "Bin Baru",
  volume_organic_pct: null,
  volume_inorganic_pct: null,
});
assert.equal(emptySummaryBin.id, "bin-2");
assert.equal(emptySummaryBin.latest_reading, null);

// Batch 1: one shared access-token storage key + body parsing that never throws on non-JSON.
assert.equal(TOKEN_STORAGE_KEY, "visiobin_token");
assert.deepEqual(parseJsonOrNull('{"success":true}'), { success: true });
assert.equal(parseJsonOrNull("<html>502 Bad Gateway</html>"), null);
assert.equal(parseJsonOrNull(""), null);
assert.equal(parseJsonOrNull(undefined), null);

// Batch 2: bin level is the fullest compartment (either side full needs
// pickup), identical for summary shape and normalized latest_reading shape.
assert.equal(getBinLevel({ volume_organic_pct: 90, volume_inorganic_pct: 10 }), 90);
assert.equal(getBinLevel({ latest_reading: { volume_organic_pct: 10, volume_inorganic_pct: 95 } }), 95);
assert.equal(getBinLevel(normalizeSummaryBin({ bin_id: "b", volume_organic_pct: 30, volume_inorganic_pct: 80 })), 80);
assert.equal(getBinLevel({ volume_organic_pct: null, volume_inorganic_pct: null }), 0);
assert.equal(getBinLevel({}), 0);
assert.equal(getBinLevel({ volume_organic_pct: 44.6, volume_inorganic_pct: 44.4 }), 45);

// WebSocket reconnect backoff: exponential from 1s, capped at 30s.
// attempt is 1-based: first retry waits 1s.
assert.equal(getReconnectDelay(1), 1000);
assert.equal(getReconnectDelay(2), 2000);
assert.equal(getReconnectDelay(3), 4000);
assert.equal(getReconnectDelay(10), 30000);
assert.equal(getReconnectDelay(0), 1000);

// Hub dispatch: valid frames reach every handler once, malformed frames
// return null without throwing, a throwing handler does not stop others.
{
  const seen = [];
  const handlers = new Set([
    (m) => seen.push(["a", m.event]),
    () => { throw new Error("boom"); },
    (m) => seen.push(["c", m.event]),
  ]);
  const parsed = dispatchWsMessage(handlers, JSON.stringify({ event: "alert_created", data: { id: 1 } }));
  assert.equal(parsed.event, "alert_created");
  assert.deepEqual(seen, [["a", "alert_created"], ["c", "alert_created"]]);
  assert.equal(dispatchWsMessage(handlers, "not json"), null);
}

// Runtime config (wired Config page): stored values override defaults,
// invalid values fall back, percentages clamp.
assert.deepEqual(mergeRuntimeConfig(null), DEFAULT_RUNTIME_CONFIG);
assert.equal(mergeRuntimeConfig({ pollDashboard: 30 }).pollDashboard, 30);
assert.equal(mergeRuntimeConfig({ pollDashboard: "x" }).pollDashboard, DEFAULT_RUNTIME_CONFIG.pollDashboard);
assert.equal(mergeRuntimeConfig({ pollDashboard: -5 }).pollDashboard, DEFAULT_RUNTIME_CONFIG.pollDashboard);
assert.equal(mergeRuntimeConfig({ binWarningPct: 150 }).binWarningPct, 100);
assert.equal(mergeRuntimeConfig({ autoRefresh: false }).autoRefresh, false);
assert.equal(mergeRuntimeConfig({ autoRefresh: "yes" }).autoRefresh, DEFAULT_RUNTIME_CONFIG.autoRefresh);
assert.equal(mergeRuntimeConfig("garbage").pollAlerts, DEFAULT_RUNTIME_CONFIG.pollAlerts);

console.log("realDataTransforms checks passed");

{
  const { cameraSrc } = await import("../src/app/utils/session.mjs");
  const api = "https://x.test/api/v1";
  const check = (got, want) => { if (got !== want) throw new Error(`cameraSrc: ${got} !== ${want}`); };
  check(cameraSrc("https://x.test/camera/stream", api, "a b"), "https://x.test/camera/stream?token=a+b");
  check(cameraSrc("http://192.168.1.10/stream", api, "t"), "http://192.168.1.10/stream");
  check(cameraSrc("https://x.test/camera/stream", api, ""), "https://x.test/camera/stream");
  console.log("cameraSrc ok");
}
