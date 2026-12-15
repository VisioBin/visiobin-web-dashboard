"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { getDashboardSummary, listClassifications, wsUrl } from "../services/api";
import { readRuntimeConfig } from "../utils/runtimeConfig.mjs";
import { getBinLevel, normalizeSummaryBin } from "../utils/realDataTransforms.mjs";
import { getReconnectDelay } from "../utils/reconnect.mjs";

/**
 * Fetches dashboard summary + recent classifications from the real API.
 * Auto-polls every POLL_DASHBOARD ms.
 */
export function useDashboard(token) {
  const [summary, setSummary] = useState({
    total_processed: 0,
    organic: 0,
    inorganic: 0,
    co2: 0,
    compost: 0,
    latency: 0,
    unread_alerts: 0,
    bins_near_full: 0,
    total_bins: 0,
    active_bins: 0,
    bin_statuses: [],
    volume_history: [],
    daily_stats: [],
    distribution: [],
    processing_history: [],
  });
  const [logs, setLogs] = useState([]);
  const [binLevel, setBinLevel] = useState(0);
  const [binLevelOrg, setBinLevelOrg] = useState(0);
  const [binLevelInorg, setBinLevelInorg] = useState(0);
  const [binLevelName, setBinLevelName] = useState("");
  const [vision, setVision] = useState({
    state: "scanning",
    label: "",
    prob: 0,
    box: null,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [lastUpdated, setLastUpdated] = useState(null);
  const [forecast, setForecast] = useState(null);
  const [wsActive, setWsActive] = useState(false);
  const visionTimeoutRef = useRef(null);

  const fetchData = useCallback(async () => {
    if (!token) return;
    try {
      // Fetch summary
      const summaryRes = await getDashboardSummary(token);
      if (summaryRes.success) {
        const s = summaryRes.data;
        const org = s.organic_count_today || 0;
        const inorg = s.inorganic_count_today || 0;

        setSummary({
          total_processed: org + inorg,
          organic: org,
          inorganic: inorg,
          co2: +(s.total_co2 || 0).toFixed(2),
          compost: +(s.total_compost || 0).toFixed(2),
          latency: 0,
          unread_alerts: s.unread_alerts || 0,
          bins_near_full: s.bins_near_full || 0,
          total_bins: s.total_bins || 0,
          active_bins: s.active_bins || 0,
          bin_statuses: s.bin_statuses || [],
          volume_history: s.volume_history || [],
          daily_stats: s.daily_stats || [],
          distribution: s.distribution || [],
          processing_history: s.processing_history || [],
        });

        // Headline bin level = worst bin (fullest compartment), labelled by
        // name — previously this silently showed only the first bin.
        if (s.bin_statuses?.length > 0) {
          let b = s.bin_statuses[0];
          let worstLvl = getBinLevel(b);
          for (const cand of s.bin_statuses) {
            const lvl = getBinLevel(cand);
            if (lvl > worstLvl) {
              worstLvl = lvl;
              b = cand;
            }
          }
          const orgLvl = b.volume_organic_pct || 0;
          const inorgLvl = b.volume_inorganic_pct || 0;

          setBinLevel(worstLvl);
          setBinLevelName(b.bin_name || "");
          setBinLevelOrg(Math.round(orgLvl));
          setBinLevelInorg(Math.round(inorgLvl));

          // Fetch forecast for this bin
          try {
            const { getForecast } = await import("../services/api");
            const forecastRes = await getForecast(token, b.bin_id);
            if (forecastRes.success) {
              setForecast(forecastRes.data);
            }
          } catch (fErr) {
            console.warn("Forecast fetch error:", fErr);
          }
        }
      }

      // Fetch classifications
      const logsRes = await listClassifications(token, { limit: 10 });
      if (logsRes.success) {
        const newLogs = (logsRes.data || []).map((l) => ({
          id: l.id,
          time: new Date(l.classified_at).toLocaleTimeString("id-ID", {
            hour12: false,
          }),
          type: "tempat-sampah",
          item: l.predicted_class,
          prob: +(l.confidence * 100).toFixed(1),
          inference_ms: l.inference_time_ms,
          bin_id: l.bin_id,
        }));
        setLogs(newLogs);
        setSummary((prev) => ({
          ...prev,
          latency: newLogs.length
            ? Math.round(
                newLogs.reduce((acc, log) => acc + (log.inference_ms || 0), 0) /
                  newLogs.length
              )
            : 0,
        }));

        // Update vision state with latest classification
        if (newLogs.length > 0) {
          const latest = newLogs[0];
          setVision({
            state: "locked",
            label: latest.item,
            prob: latest.prob,
            box: latest.box || null,
          });

          // Clear previous timeout
          if (visionTimeoutRef.current) {
            clearTimeout(visionTimeoutRef.current);
          }
          visionTimeoutRef.current = setTimeout(
            () => setVision((v) => ({ ...v, state: "scanning" })),
            2000
          );
        }
      }

      setError(null);
      setLastUpdated(new Date());
    } catch (err) {
      console.error("Dashboard fetch error:", err);
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    if (!token) return;

    const initialFetch = setTimeout(fetchData, 0);
    const runtimeCfg = readRuntimeConfig();
    const interval = runtimeCfg.autoRefresh
      ? setInterval(() => { if (!document.hidden) fetchData(); }, runtimeCfg.pollDashboard * 1000)
      : null;

    // WebSocket for Real-time, with exponential-backoff reconnect so a
    // server restart or network blip does not kill live updates for the
    // rest of the session (previously the socket died permanently).
    let ws = null;
    let reconnectTimer = null;
    let attempts = 0;
    let closed = false;

    const connect = () => {
      ws = new WebSocket(wsUrl(token));

      ws.onopen = () => { attempts = 0; setWsActive(true); };
      ws.onclose = () => {
        setWsActive(false);
        if (!closed) {
          attempts++;
          reconnectTimer = setTimeout(connect, getReconnectDelay(attempts));
        }
      };
      ws.onerror = () => setWsActive(false);

    ws.onmessage = (event) => {
      try {
        const { event: evType, data } = JSON.parse(event.data);

        if (evType === "telemetry_updated") {
          // Incrementally update summary or refetch
          // For charts consistency, a refetch is better
          fetchData();
        }

        if (evType === "classification_logged") {
          // Update logs locally for instant feedback
          const newLog = {
            id: data.id,
            time: new Date(data.classified_at).toLocaleTimeString("id-ID", {
              hour12: false,
            }),
            type: "tempat-sampah",
            item: data.predicted_class,
            prob: +(data.confidence * 100).toFixed(1),
            inference_ms: data.inference_time_ms,
            bin_id: data.bin_id,
          };

          setLogs((prev) => [newLog, ...prev.filter((l) => l.id !== newLog.id).slice(0, 9)]);

          // Visual Feedback for AI Vision
          setVision({
            state: "locked",
            label: data.predicted_class,
            prob: +(data.confidence * 100).toFixed(1),
            box: data.bounding_box || null,
          });

          if (visionTimeoutRef.current) clearTimeout(visionTimeoutRef.current);
          visionTimeoutRef.current = setTimeout(
            () => setVision((v) => ({ ...v, state: "scanning" })),
            3000
          );

          // Update summary counts
          setSummary((prev) => ({
            ...prev,
            total_processed: prev.total_processed + 1,
            organic: data.predicted_class === "organic" ? prev.organic + 1 : prev.organic,
            inorganic: data.predicted_class === "inorganic" ? prev.inorganic + 1 : prev.inorganic,
          }));
        }
      } catch (err) {
        console.error("WS Message Error:", err);
      }
      };
    };
    connect();

    return () => {
      closed = true;
      clearTimeout(initialFetch);
      clearInterval(interval);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (ws) ws.close();
      if (visionTimeoutRef.current) clearTimeout(visionTimeoutRef.current);
    };
  }, [token, fetchData]);

  return {
    summary,
    logs,
    binLevel,
    binLevelOrg,
    binLevelInorg,
    binLevelName,
    vision,
    forecast,
    wsActive,
    bins: (summary.bin_statuses || []).map(normalizeSummaryBin),
    loading,
    error,
    lastUpdated,
    refetch: fetchData,
  };
}
