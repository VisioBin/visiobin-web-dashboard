"use client";

import React, { useEffect, useRef, useState, useMemo, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Battery, Zap, Trash2, Search, MapPin, Activity, AlertTriangle, X, Navigation,
  Flame, Locate, Plus, Minus,
} from "lucide-react";
import { getBinLevelColor } from "../utils/formatters";
import { getBinLevel as computeBinLevel } from "../utils/realDataTransforms.mjs";
import { readRuntimeConfig } from "../utils/runtimeConfig.mjs";
import { useTranslations } from 'next-intl';
import { useDashboardContext } from "../context/DashboardContext";

const DEFAULT_CENTER = [-6.3625, 106.8241];

const TILES = {
  dark: "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}",
  light: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}",
};

function hasCoords(bin) {
  return Number.isFinite(bin?.latitude) && Number.isFinite(bin?.longitude);
}

function coordsOf(bin) {
  return hasCoords(bin) ? [bin.latitude, bin.longitude] : null;
}

function isOffline(bin) {
  const status = String(bin?.status || bin?.connection_status || "").toLowerCase();
  return status.includes("offline") || status.includes("inactive") || status.includes("nonaktif");
}

function batteryOf(bin) {
  return bin?.battery_pct ?? bin?.latest_reading?.battery_pct ?? null;
}

function rssiOf(bin) {
  return bin?.wifi_rssi_dbm ?? bin?.latest_reading?.wifi_rssi_dbm ?? null;
}

function orgPctOf(bin) {
  return bin?.volume_organic_pct ?? bin?.latest_reading?.volume_organic_pct ?? null;
}

function inorgPctOf(bin) {
  return bin?.volume_inorganic_pct ?? bin?.latest_reading?.volume_inorganic_pct ?? null;
}

function getGridSize(zoomBucket) {
  if (zoomBucket >= 17) return 0; // No clustering at very high zoom
  if (zoomBucket === 16) return 0.0015;
  if (zoomBucket === 15) return 0.003;
  if (zoomBucket === 14) return 0.006;
  if (zoomBucket === 13) return 0.012;
  return 0.024;
}

/** Exposes the Leaflet map instance to overlay controls outside MapContainer. */
function MapInstance({ LeafletComponents, mapRef }) {
  const map = LeafletComponents.useMap();
  useEffect(() => {
    mapRef.current = map;
    return () => { mapRef.current = null; };
  }, [map, mapRef]);
  return null;
}

/**
 * Fits all units once on mount and again only when the reset signal changes
 * (a "focus all" button). Polling updates points without moving the camera.
 */
function FitController({ LeafletComponents, points, signal }) {
  const map = LeafletComponents.useMap();
  const lastSignal = useRef(-1);
  useEffect(() => {
    if (lastSignal.current === signal) return;
    lastSignal.current = signal;
    if (!points?.length) return;
    if (points.length === 1) map.setView(points[0], 16);
    else map.fitBounds(points, { padding: [40, 40] });
  }, [points, signal, map]);
  return null;
}

/**
 * Flies to the selected unit exactly once per selection change. Keyed on the
 * bin ID, not the center array, so polling re-renders never fight the user's
 * own pan/zoom.
 */
function SelectionController({ LeafletComponents, target, targetKey }) {
  const map = LeafletComponents.useMap();
  useEffect(() => {
    if (!target) return;
    const desiredZoom = Math.max(map.getZoom(), 16);
    if (Math.abs(map.getZoom() - desiredZoom) < 0.5) {
      // Same zoom level: a smooth pan is much lighter than a zoom animation
      // and avoids the tile-scale flicker that reads as map jitter.
      map.panTo(target, { animate: true, duration: 0.45 });
    } else {
      map.flyTo(target, desiredZoom, { duration: 0.6 });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- move only when the selected unit changes
  }, [targetKey]);
  return null;
}

function MapEventsController({ LeafletComponents, onZoomBucketChange }) {
  LeafletComponents.useMapEvents({
    zoomend: (e) => onZoomBucketChange(Math.floor(e.target.getZoom())),
  });
  return null;
}

function ResizeMapController({ LeafletComponents }) {
  const map = LeafletComponents.useMap();
  useEffect(() => {
    const timer = setTimeout(() => { if (map) map.invalidateSize(); }, 400);
    return () => clearTimeout(timer);
  }, [map]);
  return null;
}

// Cluster click zooms in. Uses the map instance from context instead of
// Leaflet's internal `e.target._map`, which is not part of the event API.
function ClusterMarker({ Marker, useMap, position, icon }) {
  const map = useMap();
  return (
    <Marker
      position={position}
      icon={icon}
      eventHandlers={{
        click: () => map.flyTo(position, Math.min(map.getZoom() + 2, 18), { duration: 0.6 }),
      }}
    />
  );
}

export default function PetaView({ bins }) {
  const t = useTranslations('map');
  const { searchQuery, setSearchQuery } = useDashboardContext();
  const [activeBinId, setActiveBinId] = useState(null);
  const [isMounted, setIsMounted] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [LeafletComponents, setLeafletComponents] = useState(null);
  const [activeFilter, setActiveFilter] = useState("all");
  const [showHeatmap, setShowHeatmap] = useState(false);
  const [isDarkMode, setIsDarkMode] = useState(() => (
    typeof document === "undefined" ? true : !document.body.classList.contains("light-mode")
  ));
  const [zoomBucket, setZoomBucket] = useState(15);
  const [fitSignal, setFitSignal] = useState(0);
  const mapRef = useRef(null);

  useEffect(() => {
    const observer = new MutationObserver(() => {
      setIsDarkMode(!document.body.classList.contains("light-mode"));
    });
    observer.observe(document.body, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const loadLeaflet = async () => {
      try {
        const L = await import("leaflet");
        await import("leaflet/dist/leaflet.css");
        const { MapContainer, TileLayer, Marker, Circle, useMap, useMapEvents } = await import("react-leaflet");
        setLeafletComponents({ L, MapContainer, TileLayer, Marker, Circle, useMap, useMapEvents });
        setIsMounted(true);
      } catch (err) {
        // Offline LAN without module access must show an error, not spin forever.
        console.error("Leaflet load failed:", err);
        setLoadError(true);
      }
    };
    loadLeaflet();
  }, []);

  const allBins = useMemo(() => bins || [], [bins]);
  const withCoords = useMemo(() => allBins.filter(hasCoords), [allBins]);
  const withoutCoordsCount = allBins.length - withCoords.length;

  const operationalStatus = useCallback((bin) => {
    if (isOffline(bin)) return "offline";
    const { binWarningPct, binCriticalPct } = readRuntimeConfig();
    const level = computeBinLevel(bin);
    if (level > binCriticalPct) return "full";
    if (level > binWarningPct) return "nearFull";
    return "normal";
  }, []);

  const filteredBins = useMemo(() => {
    let result = allBins;
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      result = result.filter((bin) =>
        bin.name?.toLowerCase().includes(q) || bin.location?.toLowerCase().includes(q)
      );
    }
    if (activeFilter !== "all") {
      result = result.filter((bin) => (
        activeFilter === "offline" ? isOffline(bin) : operationalStatus(bin) === activeFilter
      ));
    }
    // Most urgent first: an ops page should lead with what needs action.
    return [...result].sort((a, b) => computeBinLevel(b) - computeBinLevel(a));
  }, [allBins, searchQuery, activeFilter, operationalStatus]);

  const mappedFiltered = useMemo(() => filteredBins.filter(hasCoords), [filteredBins]);

  // Selection is by ID and resolved against the latest data every render, so
  // the detail drawer never shows a stale snapshot after polling.
  const activeBin = useMemo(
    () => allBins.find((b) => b.id === activeBinId) || null,
    [allBins, activeBinId]
  );

  const kpiStats = useMemo(() => {
    const levels = allBins.map(computeBinLevel);
    const { binWarningPct, binCriticalPct } = readRuntimeConfig();
    return {
      total: allBins.length,
      active: allBins.filter((b) => b.status === 'active').length,
      avg: allBins.length > 0 ? Math.round(levels.reduce((a, b) => a + b, 0) / allBins.length) : 0,
      full: levels.filter((l) => l > binCriticalPct).length,
      offline: allBins.filter(isOffline).length,
      safe: levels.filter((l) => l <= binWarningPct).length,
      near: levels.filter((l) => l > binWarningPct && l <= binCriticalPct).length,
    };
  }, [allBins]);

  const clusters = useMemo(() => {
    const gridSize = getGridSize(zoomBucket);
    if (gridSize === 0) {
      return mappedFiltered.map((bin) => ({ isCluster: false, bin, latitude: bin.latitude, longitude: bin.longitude }));
    }
    const groups = [];
    for (const bin of mappedFiltered) {
      const found = groups.find(
        (g) => Math.abs(g.latitude - bin.latitude) < gridSize && Math.abs(g.longitude - bin.longitude) < gridSize
      );
      if (found) {
        found.bins.push(bin);
        found.latitude = found.bins.reduce((sum, b) => sum + b.latitude, 0) / found.bins.length;
        found.longitude = found.bins.reduce((sum, b) => sum + b.longitude, 0) / found.bins.length;
      } else {
        groups.push({ bins: [bin], latitude: bin.latitude, longitude: bin.longitude });
      }
    }
    return groups.map((g, i) => (
      g.bins.length === 1
        ? { isCluster: false, bin: g.bins[0], latitude: g.latitude, longitude: g.longitude }
        : { isCluster: true, id: `cluster-${g.bins[0].id ?? i}`, bins: g.bins, latitude: g.latitude, longitude: g.longitude }
    ));
  }, [mappedFiltered, zoomBucket]);

  const makeBinIcon = useCallback((level) => {
    const color = getBinLevelColor(level);
    const pulse = level > readRuntimeConfig().binCriticalPct ? 'map-marker-pulse-danger' : '';
    return LeafletComponents.L.divIcon({
      className: "custom-bin-marker",
      html: `<div style="width:38px;height:38px;background:var(--bg-card);border:2.5px solid ${color};border-radius:50%;display:flex;align-items:center;justify-content:center;box-shadow:0 4px 14px rgba(0,0,0,0.25);animation:${pulse} 2s infinite;position:relative;"><span style="font-size:10px;font-weight:700;color:${color};font-family:'JetBrains Mono',monospace;line-height:1;">${level}%</span></div>`,
      iconSize: [38, 38],
      iconAnchor: [19, 19],
    });
  }, [LeafletComponents]);

  const makeClusterIcon = useCallback((clusterBins) => {
    const avg = Math.round(clusterBins.reduce((acc, b) => acc + computeBinLevel(b), 0) / clusterBins.length);
    const color = getBinLevelColor(avg);
    return LeafletComponents.L.divIcon({
      className: "custom-cluster-marker",
      html: `<div style="width:42px;height:42px;background:var(--bg-card);border:3px double ${color};border-radius:50%;display:flex;flex-direction:column;align-items:center;justify-content:center;box-shadow:0 4px 16px rgba(0,0,0,0.35);position:relative;"><span style="font-size:13px;font-weight:800;color:var(--text-main);line-height:1;">${clusterBins.length}</span><span style="font-size:8px;font-weight:600;color:${color};font-family:'JetBrains Mono',monospace;line-height:1;margin-top:2px;">${avg}%</span></div>`,
      iconSize: [42, 42],
      iconAnchor: [21, 21],
    });
  }, [LeafletComponents]);

  // Memoized per level/cluster so poll re-renders reuse the same Leaflet icon
  // instances instead of recreating marker DOM every few seconds.
  const binIcons = useMemo(() => {
    const icons = {};
    if (!LeafletComponents) return icons;
    for (const bin of mappedFiltered) {
      const level = computeBinLevel(bin);
      if (!(level in icons)) icons[level] = makeBinIcon(level);
    }
    return icons;
  }, [LeafletComponents, mappedFiltered, makeBinIcon]);

  const clusterIcons = useMemo(() => {
    const icons = {};
    if (!LeafletComponents) return icons;
    for (const item of clusters) {
      if (item.isCluster) icons[item.id] = makeClusterIcon(item.bins);
    }
    return icons;
  }, [LeafletComponents, clusters, makeClusterIcon]);

  const openPickupRoute = (bin) => {
    const coords = coordsOf(bin);
    if (!coords) return;
    window.open(`https://www.google.com/maps/dir/?api=1&destination=${coords[0]},${coords[1]}`, "_blank", "noopener,noreferrer");
  };

  const signalLabel = (rssi) => {
    if (rssi === null || rssi === undefined) return "—";
    if (rssi >= -50) return t('strong') || 'Kuat';
    if (rssi >= -70) return t('good') || 'Sedang';
    return t('weak') || 'Lemah';
  };

  const initialCenter = useMemo(
    () => (withCoords.length > 0 ? coordsOf(withCoords[0]) : DEFAULT_CENTER),
    [withCoords]
  );
  const fitPoints = useMemo(() => withCoords.map(coordsOf), [withCoords]);
  const activeCoords = activeBin ? coordsOf(activeBin) : null;

  const filters = [
    { key: "all", label: t('filterAll'), tone: "" },
    { key: "normal", label: t('filterNormal'), tone: "safe" },
    { key: "nearFull", label: t('filterNearFull'), tone: "warn" },
    { key: "full", label: t('filterFull'), tone: "danger" },
    { key: "offline", label: t('filterOffline'), tone: "muted" },
  ];

  const loadingSkeleton = (
    <div className="mp-page">
      <div className="mp-toolbar">
        <div className="skeleton-shimmer" style={{ height: 38, flex: 1, borderRadius: 12 }} />
        <div className="skeleton-shimmer" style={{ height: 38, width: 260, borderRadius: 999 }} />
      </div>
      <div className="skeleton-shimmer mp-stage-skeleton" />
    </div>
  );

  if (loadError) {
    return (
      <div className="mp-error">
        <AlertTriangle size={22} />
        <p>Peta gagal dimuat. Periksa koneksi internet lalu muat ulang halaman.</p>
      </div>
    );
  }

  if (!isMounted || !LeafletComponents) {
    return loadingSkeleton;
  }

  const { MapContainer, TileLayer, Marker, Circle, useMap } = LeafletComponents;
  const tileUrl = isDarkMode ? TILES.dark : TILES.light;

  const activeLevel = activeBin ? computeBinLevel(activeBin) : 0;
  const activeStatus = activeBin ? operationalStatus(activeBin) : null;
  const activeBattery = activeBin ? batteryOf(activeBin) : null;
  const activeRssi = activeBin ? rssiOf(activeBin) : null;
  const activeOrg = activeBin ? orgPctOf(activeBin) : null;
  const activeInorg = activeBin ? inorgPctOf(activeBin) : null;

  const kpiChips = [
    { icon: Trash2, value: kpiStats.total, label: t('totalUnits'), tone: "#3B82F6" },
    { icon: Activity, value: kpiStats.active, label: t('activeUnits'), tone: "var(--brand-organic)" },
    { icon: Navigation, value: `${kpiStats.avg}%`, label: t('avgCapacity'), tone: "#f59e0b" },
    { icon: AlertTriangle, value: kpiStats.full, label: t('fullUnits'), tone: "#ef4444" },
    { icon: Zap, value: kpiStats.offline, label: t('offlineUnits'), tone: "var(--text-muted)" },
  ];

  return (
    <div className="mp-page">
      {/* Toolbar: search, status filters, heatmap toggle */}
      <div className="mp-toolbar">
        <div className="mp-search">
          <Search size={15} />
          <input
            type="text"
            placeholder={t('search')}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label={t('search')}
          />
        </div>
        <div className="mp-filters" role="group" aria-label="Filter status unit">
          {filters.map((f) => (
            <button
              key={f.key}
              type="button"
              className={`mp-filter ${f.tone} ${activeFilter === f.key ? 'active' : ''}`}
              onClick={() => setActiveFilter(f.key)}
              aria-pressed={activeFilter === f.key}
            >
              {f.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          className={`mp-heatmap ${showHeatmap ? 'active' : ''}`}
          onClick={() => setShowHeatmap((v) => !v)}
          aria-pressed={showHeatmap}
        >
          <Flame size={15} /> Heatmap
        </button>
      </div>

      {/* Map stage with floating overlays */}
      <div className="mp-stage">
        <MapContainer
          center={initialCenter}
          zoom={15}
          style={{ height: "100%", width: "100%" }}
          zoomControl={false}
        >
          <TileLayer
            attribution='Tiles &copy; Esri &mdash; Source: Esri, USDA, USGS, GeoEye, Getmapping, Aerogrid, IGN, IGP, and the GIS User Community'
            url={tileUrl}
          />
          <ResizeMapController LeafletComponents={LeafletComponents} />
          <MapInstance LeafletComponents={LeafletComponents} mapRef={mapRef} />
          <FitController LeafletComponents={LeafletComponents} points={fitPoints} signal={fitSignal} />
          <SelectionController LeafletComponents={LeafletComponents} target={activeCoords} targetKey={activeBinId} />
          <MapEventsController LeafletComponents={LeafletComponents} onZoomBucketChange={setZoomBucket} />

          {!showHeatmap ? (
            clusters.map((item, index) => {
              if (item.isCluster) {
                return (
                  <ClusterMarker
                    key={item.id ?? `cluster-${index}`}
                    Marker={Marker}
                    useMap={useMap}
                    position={[item.latitude, item.longitude]}
                    icon={clusterIcons[item.id]}
                  />
                );
              }
              const { bin } = item;
              const level = computeBinLevel(bin);
              return (
                <Marker
                  key={bin.id ?? `marker-${index}`}
                  position={[bin.latitude, bin.longitude]}
                  icon={binIcons[level]}
                  eventHandlers={{ click: () => setActiveBinId(bin.id) }}
                />
              );
            })
          ) : (
            mappedFiltered.map((bin, index) => {
              const level = computeBinLevel(bin);
              const { binWarningPct, binCriticalPct } = readRuntimeConfig();
              const color = level > binCriticalPct ? '#ef4444' : level > binWarningPct ? '#f59e0b' : 'var(--brand-organic)';
              return (
                <Circle
                  key={`heatmap-${bin.id ?? index}`}
                  center={[bin.latitude, bin.longitude]}
                  radius={180}
                  pathOptions={{ fillColor: color, fillOpacity: 0.45, color: 'transparent', weight: 0 }}
                />
              );
            })
          )}
        </MapContainer>

        {/* KPI chips floating over the map */}
        <div className="mp-kpis">
          {kpiChips.map(({ icon: Icon, value, label, tone }) => (
            <div key={label} className="mp-kpi">
              <Icon size={13} style={{ color: tone }} />
              <span className="mp-kpi-value" style={{ color: tone }}>{value}</span>
              <span className="mp-kpi-label">{label}</span>
            </div>
          ))}
        </div>

        {/* Map controls */}
        <div className="mp-controls">
          <button type="button" className="mp-ctrl" onClick={() => mapRef.current?.zoomIn()} aria-label="Perbesar peta"><Plus size={15} /></button>
          <button type="button" className="mp-ctrl" onClick={() => mapRef.current?.zoomOut()} aria-label="Perkecil peta"><Minus size={15} /></button>
          <button type="button" className="mp-ctrl" onClick={() => setFitSignal((s) => s + 1)} aria-label="Fokus semua unit"><Locate size={15} /></button>
        </div>

        {/* Legend */}
        {!activeBin && (
          <div className="mp-legend">
            <span className="mp-legend-item"><i className="mp-legend-dot" style={{ background: '#10B981' }} /> {t('safe')}</span>
            <span className="mp-legend-item"><i className="mp-legend-dot" style={{ background: '#f59e0b' }} /> {t('nearFull')}</span>
            <span className="mp-legend-item"><i className="mp-legend-dot" style={{ background: '#ef4444' }} /> {t('full')}</span>
          </div>
        )}

        {/* Detail drawer */}
        <AnimatePresence>
          {activeBin && (
            <motion.aside
              className="mp-detail"
              initial={{ opacity: 0, x: 24 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 24 }}
              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            >
              <div className="mp-detail-head">
                <div>
                  <div className="mp-detail-title">{activeBin.name}</div>
                  <div className="mp-detail-sub">
                    <MapPin size={10} />
                    {activeBin.location || t('noLocation')}
                  </div>
                </div>
                <button type="button" className="mp-detail-close" onClick={() => setActiveBinId(null)} aria-label="Tutup detail">
                  <X size={14} />
                </button>
              </div>

              <div className="mp-detail-grid">
                <div className="mp-detail-metric">
                  <div className="mp-detail-metric-label">{t('battery')}</div>
                  <div className="mp-detail-metric-value" style={{ color: '#f59e0b' }}>
                    {activeBattery === null ? "—" : `${activeBattery}%`}
                  </div>
                </div>
                <div className="mp-detail-metric">
                  <div className="mp-detail-metric-label">{t('signal')}</div>
                  <div className="mp-detail-metric-value" style={{ color: '#22d3ee' }}>
                    {signalLabel(activeRssi)}
                  </div>
                </div>
              </div>

              <div className="mp-detail-bar">
                <div className="mp-detail-bar-head">
                  <span>{t('organic')}</span>
                  <b style={{ color: 'var(--brand-organic)' }}>{activeOrg === null ? "—" : `${Math.round(activeOrg)}%`}</b>
                </div>
                <div className="mp-detail-track">
                  <div className="mp-detail-fill" style={{ width: `${activeOrg ?? 0}%`, background: 'var(--brand-organic)' }} />
                </div>
              </div>
              <div className="mp-detail-bar">
                <div className="mp-detail-bar-head">
                  <span>{t('inorganic')}</span>
                  <b style={{ color: 'var(--brand-inorganic)' }}>{activeInorg === null ? "—" : `${Math.round(activeInorg)}%`}</b>
                </div>
                <div className="mp-detail-track">
                  <div className="mp-detail-fill" style={{ width: `${activeInorg ?? 0}%`, background: 'var(--brand-inorganic)' }} />
                </div>
              </div>

              <div className={`mp-detail-status ${activeStatus === 'full' || activeStatus === 'offline' ? 'danger' : activeStatus === 'nearFull' ? 'warning' : 'safe'}`}>
                {(activeStatus === 'full' || activeStatus === 'nearFull' || activeStatus === 'offline') ? <AlertTriangle size={14} /> : <Activity size={14} />}
                {t(`status_${activeStatus}`)} · {activeLevel}%
              </div>

              <div className="mp-detail-actions">
                {hasCoords(activeBin) ? (
                  <button type="button" className="mp-action-primary" onClick={() => openPickupRoute(activeBin)}>
                    <Navigation size={14} /> {t('createRoute')}
                  </button>
                ) : (
                  <div className="mp-detail-note">Unit ini belum memiliki koordinat lokasi.</div>
                )}
                <button type="button" className="mp-action-secondary" onClick={() => setActiveFilter(activeStatus)}>
                  <Activity size={14} /> {t('filterSimilar')}
                </button>
              </div>
            </motion.aside>
          )}
        </AnimatePresence>
      </div>

      {/* Unit cards */}
      <section className="mp-units" aria-label={t('unitList')}>
        <div className="mp-units-head">
          <h2 className="mp-units-title">
            <MapPin size={15} color="var(--brand-organic)" /> {t('unitList')}
            <span className="mp-units-count">{filteredBins.length} {t('unitsDetected')}</span>
          </h2>
          <div className="mp-units-stats">
            <span className="mp-stat safe"><b>{kpiStats.safe}</b> {t('safe')}</span>
            <span className="mp-stat near"><b>{kpiStats.near}</b> {t('nearFull')}</span>
            <span className="mp-stat full"><b>{kpiStats.full}</b> {t('full')}</span>
          </div>
        </div>

        {withoutCoordsCount > 0 && (
          <div className="mp-nocoords-note">
            {withoutCoordsCount} unit tanpa koordinat tidak ditampilkan di peta.
          </div>
        )}

        {filteredBins.length === 0 ? (
          <div className="mp-empty">
            <Trash2 size={22} />
            <span>{t('noData')}</span>
          </div>
        ) : (
          <div className="mp-grid">
            {filteredBins.map((bin, index) => {
              const level = computeBinLevel(bin);
              const color = getBinLevelColor(level);
              const opStatus = operationalStatus(bin);
              const battery = batteryOf(bin);
              const rssi = rssiOf(bin);
              return (
                <button
                  key={bin.id ?? index}
                  type="button"
                  className={`mp-card ${activeBinId === bin.id ? 'selected' : ''}`}
                  onClick={() => setActiveBinId(bin.id)}
                >
                  <div className="mp-card-top">
                    <span className={`mp-card-dot ${isOffline(bin) ? 'off' : 'on'}`} />
                    <span className="mp-card-name">{bin.name}</span>
                    <span className="mp-card-level" style={{ color }}>{level}%</span>
                  </div>
                  <div className="mp-card-loc">
                    <MapPin size={11} />
                    {bin.location || t('noLocation')}
                  </div>
                  <div className="mp-card-bar">
                    <i style={{ width: `${level}%`, background: color }} />
                  </div>
                  <div className="mp-card-meta">
                    <span className={`mp-pill ${opStatus}`}>{t(`status_${opStatus}`)}</span>
                    {!hasCoords(bin) && <span className="mp-pill warn">Tanpa koordinat</span>}
                    <span className="mp-mini"><Battery size={11} /> {battery === null ? "—" : `${battery}%`}</span>
                    <span className="mp-mini"><Zap size={11} /> {rssi === null ? "—" : `${rssi}`}</span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      <style jsx global>{`
        @keyframes map-marker-pulse-danger {
          0% { box-shadow: 0 0 0 0 rgba(239, 68, 68, 0.5); }
          70% { box-shadow: 0 0 0 12px rgba(239, 68, 68, 0); }
          100% { box-shadow: 0 0 0 0 rgba(239, 68, 68, 0); }
        }
      `}</style>
    </div>
  );
}
