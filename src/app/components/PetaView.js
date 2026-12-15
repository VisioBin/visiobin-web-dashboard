"use client";

import React, { useEffect, useRef, useState, useMemo, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Battery, Zap, Trash2, Search, MapPin, Activity, AlertTriangle, X, Navigation, Flame,
} from "lucide-react";
import { getBinLevelColor } from "../utils/formatters";
import { getBinLevel as computeBinLevel } from "../utils/realDataTransforms.mjs";
import { readRuntimeConfig } from "../utils/runtimeConfig.mjs";
import { useTranslations } from 'next-intl';
import { useDashboardContext } from "../context/DashboardContext";

const DEFAULT_CENTER = [-6.3625, 106.8241];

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

/**
 * Flies the map to the selected bin exactly once per selection change.
 * The previous ChangeView depended on the center array + zoom, both of
 * which changed on every poll/render, so the camera kept fighting the
 * user's own pan/zoom ("map moves weird"). Here the trigger is only the
 * selected bin's identity; user gestures afterwards are never overridden.
 */
function SelectionController({ LeafletComponents, target, targetKey }) {
  const map = LeafletComponents.useMap();
  useEffect(() => {
    if (!target) return;
    map.flyTo(target, Math.max(map.getZoom(), 16), { duration: 0.7 });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fly only when the selected bin changes
  }, [targetKey]);
  return null;
}

/** Frames all mapped bins once, on first mount only. */
function FitOnceController({ LeafletComponents, points }) {
  const map = LeafletComponents.useMap();
  const doneRef = useRef(false);
  useEffect(() => {
    if (doneRef.current || !points?.length) return;
    doneRef.current = true;
    if (points.length === 1) {
      map.setView(points[0], 16);
    } else {
      map.fitBounds(points, { padding: [40, 40] });
    }
  });
  return null;
}

function MapEventsController({ LeafletComponents, onZoomBucketChange }) {
  LeafletComponents.useMapEvents({
    zoomend: (e) => {
      onZoomBucketChange(e.target.getZoom());
    },
  });
  return null;
}

function ResizeMapController({ LeafletComponents }) {
  const map = LeafletComponents.useMap();
  useEffect(() => {
    const timer = setTimeout(() => {
      if (map) map.invalidateSize();
    }, 400);
    return () => clearTimeout(timer);
  }, [map]);
  return null;
}

function getGridSize(zoomBucket) {
  if (zoomBucket >= 17) return 0; // No clustering at very high zoom
  if (zoomBucket === 16) return 0.0015;
  if (zoomBucket === 15) return 0.003;
  if (zoomBucket === 14) return 0.006;
  if (zoomBucket === 13) return 0.012;
  return 0.024;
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
  // (marker icons are memoized below, no ref cache needed)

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
        bin.name?.toLowerCase().includes(q) ||
        bin.location?.toLowerCase().includes(q)
      );
    }
    if (activeFilter !== "all") {
      result = result.filter((bin) => {
        if (activeFilter === "offline") return isOffline(bin);
        return operationalStatus(bin) === activeFilter;
      });
    }
    return result;
  }, [allBins, searchQuery, activeFilter, operationalStatus]);

  const mappedFiltered = useMemo(() => filteredBins.filter(hasCoords), [filteredBins]);

  // Selected bin is derived from the latest data by ID, so poll updates
  // refresh the detail panel instead of showing a stale snapshot object.
  const activeBin = useMemo(
    () => allBins.find((b) => b.id === activeBinId) || null,
    [allBins, activeBinId]
  );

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
    return groups.map((g, i) =>
      g.bins.length === 1
        ? { isCluster: false, bin: g.bins[0], latitude: g.latitude, longitude: g.longitude }
        : { isCluster: true, id: `cluster-${g.bins[0].id ?? i}`, bins: g.bins, latitude: g.latitude, longitude: g.longitude }
    );
  }, [mappedFiltered, zoomBucket]);

  const kpiStats = useMemo(() => {
    const levels = allBins.map(computeBinLevel);
    return {
      total: allBins.length,
      active: allBins.filter((b) => b.status === 'active').length,
      avg: allBins.length > 0 ? Math.round(levels.reduce((a, b) => a + b, 0) / allBins.length) : 0,
      full: levels.filter((l) => l > readRuntimeConfig().binCriticalPct).length,
      offline: allBins.filter(isOffline).length,
    };
  }, [allBins]);

  const handleZoomBucket = useCallback((z) => {
    const bucket = Math.floor(z);
    setZoomBucket((prev) => (prev === bucket ? prev : bucket));
  }, []);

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

  // Memoized per level/cluster so poll re-renders reuse the same Leaflet
  // icon instances instead of recreating DOM markers every 5 seconds.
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

  if (loadError) {
    return (
      <div className="map-loading">
        <div className="map-loading-content">
          <div className="map-loading-text">Peta gagal dimuat. Periksa koneksi internet lalu muat ulang halaman.</div>
        </div>
      </div>
    );
  }

  if (!isMounted || !LeafletComponents) {
    return (
      <div>
        <div className="map-kpi-strip">
          {[1, 2, 3, 4].map(i => (
            <div key={i} className="map-kpi-card">
              <div className="skeleton-shimmer" style={{ width: 36, height: 36, borderRadius: 10 }} />
              <div className="map-kpi-info">
                <div className="skeleton-shimmer" style={{ width: 40, height: 18, borderRadius: 5 }} />
                <div className="skeleton-shimmer" style={{ width: 60, height: 11, borderRadius: 4, marginTop: 3 }} />
              </div>
            </div>
          ))}
        </div>
        <div className="map-loading">
          <div className="map-loading-content">
            <div className="map-loading-spinner" />
            <div className="map-loading-text">{t('initMap')}</div>
          </div>
        </div>
      </div>
    );
  }

  const { MapContainer, TileLayer, Marker, Circle } = LeafletComponents;

  const filters = [
    { key: "all", label: t('filterAll'), activeClass: "active" },
    { key: "normal", label: t('filterNormal'), activeClass: "active" },
    { key: "nearFull", label: t('filterNearFull'), activeClass: "active-warning" },
    { key: "full", label: t('filterFull'), activeClass: "active-danger" },
    { key: "offline", label: t('filterOffline'), activeClass: "active-danger" },
  ];

  const activeBattery = activeBin ? batteryOf(activeBin) : null;
  const activeRssi = activeBin ? rssiOf(activeBin) : null;
  const activeOrg = activeBin ? orgPctOf(activeBin) : null;
  const activeInorg = activeBin ? inorgPctOf(activeBin) : null;
  const activeLevel = activeBin ? computeBinLevel(activeBin) : 0;
  const activeStatus = activeBin ? operationalStatus(activeBin) : null;

  return (
    <div>
      <motion.div
        className="map-kpi-strip"
        initial={{ opacity: 0, y: -10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3 }}
      >
        <div className="map-kpi-card">
          <div className="map-kpi-icon" style={{ background: 'rgba(59, 130, 246, 0.12)' }}>
            <Trash2 size={17} color="#3B82F6" />
          </div>
          <div className="map-kpi-info">
            <div className="map-kpi-value">{kpiStats.total}</div>
            <div className="map-kpi-label">{t('totalUnits')}</div>
          </div>
        </div>
        <div className="map-kpi-card">
          <div className="map-kpi-icon" style={{ background: 'rgba(16, 185, 129, 0.12)' }}>
            <Activity size={17} color="#10B981" />
          </div>
          <div className="map-kpi-info">
            <div className="map-kpi-value" style={{ color: 'var(--brand-organic)' }}>{kpiStats.active}</div>
            <div className="map-kpi-label">{t('activeUnits')}</div>
          </div>
        </div>
        <div className="map-kpi-card">
          <div className="map-kpi-icon" style={{ background: 'rgba(245, 158, 11, 0.12)' }}>
            <Navigation size={17} color="#f59e0b" />
          </div>
          <div className="map-kpi-info">
            <div className="map-kpi-value" style={{ color: '#f59e0b' }}>{kpiStats.avg}%</div>
            <div className="map-kpi-label">{t('avgCapacity')}</div>
          </div>
        </div>
        <div className="map-kpi-card">
          <div className="map-kpi-icon" style={{ background: 'rgba(239, 68, 68, 0.12)' }}>
            <AlertTriangle size={17} color="#ef4444" />
          </div>
          <div className="map-kpi-info">
            <div className="map-kpi-value" style={{ color: '#ef4444' }}>{kpiStats.full}</div>
            <div className="map-kpi-label">{t('fullUnits')}</div>
          </div>
        </div>
        <div className="map-kpi-card">
          <div className="map-kpi-icon" style={{ background: 'rgba(148, 163, 184, 0.12)' }}>
            <Zap size={17} color="var(--text-muted)" />
          </div>
          <div className="map-kpi-info">
            <div className="map-kpi-value" style={{ color: 'var(--text-muted)' }}>{kpiStats.offline}</div>
            <div className="map-kpi-label">{t('offlineUnits')}</div>
          </div>
        </div>
      </motion.div>

      <div className="map-main-layout">
        <motion.aside
          className="map-sidebar"
          initial={{ opacity: 0, x: -20 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.3, delay: 0.1 }}
        >
          <div className="map-sidebar-header">
            <div className="map-sidebar-title">
              <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}><MapPin size={16} color="var(--brand-organic)" /> {t('unitList')}</span>
              <span className="map-sidebar-count">{filteredBins.length} {t('unitsDetected')}</span>
            </div>
            <div className="map-search-wrapper">
              <Search size={14} className="map-search-icon" />
              <input
                type="text"
                className="map-search-input"
                placeholder={t('search')}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0 20px', marginBottom: 12 }}>
            <span style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-muted)', letterSpacing: '0.5px' }}>
              Filter
            </span>
            <button
              type="button"
              onClick={() => setShowHeatmap(!showHeatmap)}
              style={{
                background: showHeatmap ? 'rgba(139, 92, 246, 0.15)' : 'rgba(255, 255, 255, 0.03)',
                border: `1px solid ${showHeatmap ? 'rgba(139, 92, 246, 0.4)' : 'var(--border-color)'}`,
                borderRadius: 8, padding: '4px 10px', fontSize: 11, fontWeight: 600,
                color: showHeatmap ? '#a78bfa' : 'var(--text-main)', cursor: 'pointer', transition: 'all 0.2s'
              }}
              aria-pressed={showHeatmap}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}><Flame size={16} color={showHeatmap ? "#f97316" : "var(--text-muted)"} /> {showHeatmap ? 'Heatmap Aktif' : 'Tampilan Heatmap'}</span>
            </button>
          </div>

          <div className="map-filter-chips" role="group" aria-label="Filter status unit">
            {filters.map(f => (
              <button
                key={f.key}
                type="button"
                className={`map-filter-chip ${activeFilter === f.key ? f.activeClass : ''}`}
                onClick={() => setActiveFilter(f.key)}
                aria-pressed={activeFilter === f.key}
              >
                {f.label}
              </button>
            ))}
          </div>

          {withoutCoordsCount > 0 && (
            <div className="map-nocoords-notice">
              {withoutCoordsCount} unit tanpa koordinat tidak ditampilkan di peta.
            </div>
          )}

          <div className="map-bin-list">
            {filteredBins.length === 0 ? (
              <div className="map-empty-state">
                <div className="map-empty-state-icon">
                  <Trash2 size={24} color="var(--text-muted)" />
                </div>
                <div className="map-empty-state-title">{t('noData')}</div>
              </div>
            ) : (
              filteredBins.map((bin, index) => {
                const level = computeBinLevel(bin);
                const color = getBinLevelColor(level);
                const isSelected = activeBinId === bin.id;
                const opStatus = operationalStatus(bin);
                return (
                  <button
                    key={bin.id ?? index}
                    type="button"
                    className={`map-bin-item ${isSelected ? 'selected' : ''}`}
                    onClick={() => setActiveBinId(bin.id)}
                    aria-pressed={isSelected}
                  >
                    <div className="map-bin-item-header">
                      <div className="map-bin-item-name">
                        <div className={`map-bin-status-dot ${bin.status === 'active' ? 'active' : 'inactive'}`} />
                        {bin.name}
                      </div>
                      <span className="map-bin-item-level" style={{ color }}>{level}%</span>
                    </div>
                    <div className="map-bin-item-location">
                      <MapPin size={10} />
                      {bin.location || t('noLocation')}
                    </div>
                    <div className={`map-bin-operational-status status-${opStatus}`}>
                      {t(`status_${opStatus}`)}
                      {!hasCoords(bin) && <span className="map-bin-nocoords">Tanpa koordinat</span>}
                    </div>
                    <div className="map-bin-item-stats">
                      <div className="map-bin-item-bar-wrapper">
                        <div className="map-bin-item-bar">
                          <div
                            className="map-bin-item-bar-fill"
                            style={{ width: `${level}%`, background: color }}
                          />
                        </div>
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>

          <div className="map-sidebar-footer">
            <div className="map-sidebar-stat">
              <div className="map-sidebar-stat-value" style={{ color: 'var(--brand-organic)' }}>
                {allBins.filter(b => computeBinLevel(b) <= readRuntimeConfig().binWarningPct).length}
              </div>
              <div className="map-sidebar-stat-label">{t('safe')}</div>
            </div>
            <div className="map-sidebar-stat">
              <div className="map-sidebar-stat-value" style={{ color: '#f59e0b' }}>
                {allBins.filter(b => { const l = computeBinLevel(b); const c = readRuntimeConfig(); return l > c.binWarningPct && l <= c.binCriticalPct; }).length}
              </div>
              <div className="map-sidebar-stat-label">{t('nearFull')}</div>
            </div>
            <div className="map-sidebar-stat">
              <div className="map-sidebar-stat-value" style={{ color: '#ef4444' }}>
                {allBins.filter(b => computeBinLevel(b) > readRuntimeConfig().binCriticalPct).length}
              </div>
              <div className="map-sidebar-stat-label">{t('full')}</div>
            </div>
          </div>
        </motion.aside>

        <motion.section
          className={`map-container-wrapper ${isDarkMode ? 'dark-map-tiles' : ''}`}
          initial={{ opacity: 0, scale: 0.98 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.3, delay: 0.15 }}
          aria-label="Peta sebaran unit"
        >
          <MapContainer
            center={initialCenter}
            zoom={15}
            style={{ height: "100%", width: "100%", background: isDarkMode ? '#1a1a2e' : '#f8fafc' }}
            zoomControl={true}
          >
            <TileLayer
              attribution='Tiles &copy; Esri &mdash; Source: Esri, i-cubed, USDA, USGS, AEX, GeoEye, Getmapping, Aerogrid, IGN, IGP, UPR-EGP, and the GIS User Community'
              url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}"
            />
            <ResizeMapController LeafletComponents={LeafletComponents} />
            <FitOnceController LeafletComponents={LeafletComponents} points={fitPoints} />
            <SelectionController LeafletComponents={LeafletComponents} target={activeCoords} targetKey={activeBinId} />
            <MapEventsController LeafletComponents={LeafletComponents} onZoomBucketChange={handleZoomBucket} />

            {!showHeatmap ? (
              clusters.map((item, index) => {
                if (item.isCluster) {
                  return (
                    <Marker
                      key={item.id ?? `cluster-${index}`}
                      position={[item.latitude, item.longitude]}
                      icon={clusterIcons[item.id]}
                      eventHandlers={{
                        click: (e) => {
                          const map = e.target._map;
                          if (map) {
                            map.flyTo([item.latitude, item.longitude], Math.min(map.getZoom() + 2, 18), { duration: 0.6 });
                          }
                        }
                      }}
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
                    eventHandlers={{
                      click: () => setActiveBinId(bin.id),
                    }}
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

          <motion.div
            className="map-legend"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.4 }}
          >
            <div className="map-legend-title">{t('capacity')}</div>
            <div className="map-legend-items">
              <div className="map-legend-item">
                <div className="map-legend-dot" style={{ background: 'var(--brand-organic)' }} />
                <span>{t('safe')}</span>
              </div>
              <div className="map-legend-item">
                <div className="map-legend-dot" style={{ background: '#f59e0b' }} />
                <span>{t('nearFull')}</span>
              </div>
              <div className="map-legend-item">
                <div className="map-legend-dot" style={{ background: '#ef4444' }} />
                <span>{t('full')}</span>
              </div>
            </div>
          </motion.div>

          <AnimatePresence>
            {activeBin && (
              <motion.div
                className="map-detail-panel"
                initial={{ opacity: 0, y: 20, scale: 0.95 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 20, scale: 0.95 }}
                transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
              >
                <div className="map-detail-header">
                  <div>
                    <div className="map-detail-title">{activeBin.name}</div>
                    <div className="map-detail-subtitle">
                      <MapPin size={10} />
                      {activeBin.location || t('noLocation')}
                    </div>
                  </div>
                  <button className="map-detail-close" onClick={() => setActiveBinId(null)} aria-label="Tutup detail">
                    <X size={14} />
                  </button>
                </div>

                <div className="map-detail-grid">
                  <div className="map-detail-metric">
                    <div className="map-detail-metric-label">{t('battery')}</div>
                    <div className="map-detail-metric-value" style={{ color: '#f59e0b' }}>
                      {activeBattery === null ? "—" : `${activeBattery}%`}
                    </div>
                  </div>
                  <div className="map-detail-metric">
                    <div className="map-detail-metric-label">{t('signal')}</div>
                    <div className="map-detail-metric-value" style={{ color: '#22d3ee' }}>
                      {signalLabel(activeRssi)}
                      {activeRssi !== null && (
                        <span style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 'normal', marginLeft: 4 }}>
                          ({activeRssi} dBm)
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="map-detail-bars">
                  <div className="map-detail-bar-item">
                    <div className="map-detail-bar-header">
                      <span className="map-detail-bar-label">{t('organic')}</span>
                      <span className="map-detail-bar-value" style={{ color: 'var(--brand-organic)' }}>
                        {activeOrg === null ? "—" : `${Math.round(activeOrg)}%`}
                      </span>
                    </div>
                    <div className="map-detail-bar-track">
                      <div
                        className="map-detail-bar-fill"
                        style={{ width: `${activeOrg ?? 0}%`, background: 'var(--brand-organic)' }}
                      />
                    </div>
                  </div>
                  <div className="map-detail-bar-item">
                    <div className="map-detail-bar-header">
                      <span className="map-detail-bar-label">{t('inorganic')}</span>
                      <span className="map-detail-bar-value" style={{ color: 'var(--brand-inorganic)' }}>
                        {activeInorg === null ? "—" : `${Math.round(activeInorg)}%`}
                      </span>
                    </div>
                    <div className="map-detail-bar-track">
                      <div
                        className="map-detail-bar-fill"
                        style={{ width: `${activeInorg ?? 0}%`, background: 'var(--brand-inorganic)' }}
                      />
                    </div>
                  </div>
                </div>

                <div className={`map-detail-status ${activeStatus === 'full' || activeStatus === 'offline' ? 'status-danger' : activeStatus === 'nearFull' ? 'status-warning' : 'status-safe'}`}>
                  {(activeStatus === 'full' || activeStatus === 'nearFull') ? <AlertTriangle size={14} /> : <Activity size={14} />}
                  {t(`status_${activeStatus}`)}
                </div>

                <div className="map-detail-actions">
                  {hasCoords(activeBin) && (
                    <button type="button" className="map-route-button" onClick={() => openPickupRoute(activeBin)}>
                      <Navigation size={14} />
                      {t('createRoute')}
                    </button>
                  )}
                  <button type="button" className="map-secondary-button" onClick={() => setActiveFilter(activeStatus)}>
                    <Activity size={14} />
                    {t('filterSimilar')}
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </motion.section>
      </div>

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
