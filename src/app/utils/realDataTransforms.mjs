function toNumber(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function formatDateKey(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Tanggal tidak valid";
  // Day boundaries follow the operations timezone (Asia/Jakarta), matching
  // the backend's AT TIME ZONE grouping — UTC would shift early-morning
  // WIB events into the previous day.
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Jakarta",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(date);
}

export function mapVolumeHistory(points = []) {
  return points.map((point) => ({
    jam: point.hour,
    volume: toNumber(point.volume),
  }));
}

export function mapDailyStats(points = []) {
  return points.map((point) => ({
    hari: point.day,
    organik: toNumber(point.organic),
    anorganik: toNumber(point.inorganic),
  }));
}

export function mapProcessingHistory(points = []) {
  return points.map((point) => ({
    jam: point.hour,
    items: toNumber(point.items),
  }));
}

export function averageConfidence(logs = []) {
  if (!logs.length) return 0;
  const total = logs.reduce((acc, log) => acc + toNumber(log.confidence), 0);
  return +((total / logs.length) * 100).toFixed(1);
}

export function averageInferenceMs(logs = []) {
  if (!logs.length) return 0;
  const total = logs.reduce((acc, log) => acc + toNumber(log.inference_time_ms), 0);
  return Math.round(total / logs.length);
}

export function groupClassificationsByDay(logs = []) {
  const grouped = new Map();

  logs.forEach((log) => {
    const key = formatDateKey(log.classified_at);
    const current = grouped.get(key) || {
      tgl: key,
      organik: 0,
      anorganik: 0,
      total: 0,
      confidenceTotal: 0,
    };

    if (log.predicted_class === "organic") {
      current.organik += 1;
    }
    if (log.predicted_class === "inorganic") {
      current.anorganik += 1;
    }

    current.total += 1;
    current.confidenceTotal += toNumber(log.confidence);
    grouped.set(key, current);
  });

  return Array.from(grouped.values())
    .sort((a, b) => {
      const [ad, am, ay] = a.tgl.split("/").map(Number);
      const [bd, bm, by] = b.tgl.split("/").map(Number);
      return Date.UTC(ay, am - 1, ad) - Date.UTC(by, bm - 1, bd);
    })
    .map(({ confidenceTotal, ...item }) => ({
      ...item,
      avgAccuracy: item.total ? +((confidenceTotal / item.total) * 100).toFixed(1) : 0,
    }));
}

export function hasClassificationData(summary = {}, logs = []) {
  if (logs.length > 0) return true;
  if (toNumber(summary.organic_count_today) + toNumber(summary.inorganic_count_today) > 0) return true;
  if ((summary.daily_stats || []).some((point) => toNumber(point.organic) + toNumber(point.inorganic) > 0)) return true;
  return (summary.distribution || []).some((item) => toNumber(item.value) > 0);
}

export function hasTelemetryData(summary = {}) {
  if ((summary.volume_history || []).length > 0) return true;
  if ((summary.processing_history || []).length > 0) return true;
  return (summary.bin_statuses || []).some(
    (bin) =>
      toNumber(bin.volume_pct) > 0 ||
      toNumber(bin.volume_total_pct) > 0 ||
      toNumber(bin.volume_organic_pct) > 0 ||
      toNumber(bin.volume_inorganic_pct) > 0 ||
      toNumber(bin.gas_amonia_ppm) > 0,
  );
}

export function deriveSystemState({
  hasError = false,
  unreadCount = 0,
  hasTelemetry = false,
  hasClassifications = false,
} = {}) {
  if (hasError) return { tone: "error", messageKey: "offline" };
  if (unreadCount > 0) return { tone: "warning", messageKey: "needs_attention" };
  if (!hasTelemetry && !hasClassifications) return { tone: "muted", messageKey: "waiting_real_data" };
  return { tone: "ok", messageKey: "real_data_active" };
}

export function deriveAiExplanation(logs = []) {
  if (!logs.length) {
    return {
      confidence: 0,
      trend: "unknown",
      misclassificationRisk: "unknown",
      reason: "Belum ada log klasifikasi yang bisa dianalisis.",
      sampleLabel: "-",
      sampleTime: "-",
    };
  }

  const normalized = logs.map((log) => ({
    ...log,
    score: toNumber(log.prob ?? (toNumber(log.confidence) * 100)),
  }));
  const latest = normalized[0];
  const confidence = +latest.score.toFixed(1);
  const lowConfidenceCount = normalized.filter((log) => log.score > 0 && log.score < 70).length;
  const misclassificationRisk = lowConfidenceCount >= 3 ? "high" : lowConfidenceCount > 0 ? "medium" : "low";
  const previous = normalized.slice(1, 6);
  const previousAverage = previous.length
    ? previous.reduce((acc, log) => acc + log.score, 0) / previous.length
    : confidence;
  const trend = confidence >= previousAverage + 4 ? "up" : confidence <= previousAverage - 4 ? "down" : "stable";
  const label = latest.item || latest.predicted_class || "-";

  return {
    confidence,
    trend,
    misclassificationRisk,
    reason: confidence >= 85
      ? "Model yakin karena confidence tinggi dan hasil terbaru konsisten."
      : confidence >= 70
        ? "Model cukup yakin, tetapi operator tetap perlu melihat frame bila kondisi objek bertumpuk."
        : "Confidence rendah. Validasi manual disarankan sebelum memakai hasil untuk keputusan operasional.",
    sampleLabel: label,
    sampleTime: latest.time || latest.classified_at || "-",
  };
}

/**
 * Adapt a backend BinStatusSummary ({bin_id, bin_name, volume_*_pct, ...})
 * to the bin shape map/detail consumers read ({id, name, latest_reading}).
 * Original fields are preserved for consumers that read the summary shape.
 * Bins that already carry a latest_reading (e.g. GET /bins detail) pass
 * through, and a bin with no reading yet keeps latest_reading as null
 * instead of inventing one.
 */
export function normalizeSummaryBin(bin = {}) {
  const id = bin.id ?? bin.bin_id;
  const name = bin.name ?? bin.bin_name ?? "";
  if (bin.latest_reading) {
    return { ...bin, id, name };
  }
  const hasReading =
    bin.volume_organic_pct != null ||
    bin.volume_inorganic_pct != null ||
    bin.gas_amonia_ppm != null ||
    bin.battery_pct != null ||
    bin.wifi_rssi_dbm != null;
  if (!hasReading) {
    return { ...bin, id, name, latest_reading: null };
  }
  return {
    ...bin,
    id,
    name,
    latest_reading: {
      volume_organic_pct: bin.volume_organic_pct ?? null,
      volume_inorganic_pct: bin.volume_inorganic_pct ?? null,
      gas_amonia_ppm: bin.gas_amonia_ppm ?? null,
      battery_pct: bin.battery_pct ?? null,
      wifi_rssi_dbm: bin.wifi_rssi_dbm ?? null,
    },
  };
}

/**
 * Bin fill level: the fullest compartment wins, because either side being
 * full needs a pickup. Accepts both backend shapes (summary top-level
 * volume_*_pct and normalized latest_reading) so every surface (dashboard
 * KPI, sidebar, map) shows the same number for the same bin instead of
 * mixing averages and maximums.
 */
export function getBinLevel(bin = {}) {
  const reading = bin.latest_reading || {};
  const org = bin.volume_organic_pct ?? reading.volume_organic_pct ?? 0;
  const inorg = bin.volume_inorganic_pct ?? reading.volume_inorganic_pct ?? 0;
  return Math.round(Math.max(toNumber(org), toNumber(inorg)));
}

export function hasChartFallbackData(points = []) {
  return points.some((point) => Object.values(point).some((value) => toNumber(value) > 0));
}

/** The compartment that fills first decides when the bin must be picked up. */
export function earliestFullTime(forecast) {
  const times = [forecast?.estimated_full_organic, forecast?.estimated_full_inorganic].filter(Boolean);
  return times.sort((a, b) => new Date(a) - new Date(b))[0] ?? null;
}

/** Forecasts can be days away, so the date is part of the label. */
export function formatForecastTime(value, locale) {
  if (!value) return null;
  return new Date(value).toLocaleString(locale, {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}
