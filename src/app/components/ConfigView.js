"use client";
import React, { useState } from "react";
import { motion } from "framer-motion";
import { Settings2, Wifi, Bell, Clock, Database, Cpu, Save, RotateCcw, Loader2, AlertTriangle } from "lucide-react";
import { useToast } from "./shared/Toast";
import { APP_CONFIG } from "../config/appConfig";
import { DEFAULT_RUNTIME_CONFIG, mergeRuntimeConfig } from "../utils/runtimeConfig.mjs";

  const InputRow = ({ icon: Icon, label, desc, children }) => (
    <div className="wrap-mobile" style={{
      display: "flex", justifyContent: "space-between", alignItems: "center",
      padding: "14px 0", borderBottom: "1px solid var(--border-color)",
    }}>
      <div style={{ display: "flex", gap: 12, alignItems: "center", flex: "1 1 220px" }}>
        <div style={{ width: 32, height: 32, borderRadius: 8, background: "var(--bg-hover)", display: "flex", alignItems: "center", justifyContent: "center" }}>
          <Icon size={15} color="var(--text-muted)" />
        </div>
        <div>
          <div style={{ fontSize: 13, fontWeight: 500, color: "var(--text-main)" }}>{label}</div>
          {desc && <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 2 }}>{desc}</div>}
        </div>
      </div>
      <div style={{ flexShrink: 0 }}>{children}</div>
    </div>
  );

  const NumInput = ({ value, onChange, unit, min = 1, max = 300 }) => (
    <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
      <input type="number" value={value} min={min} max={max}
        onChange={e => onChange(Number(e.target.value))}
        style={{
          width: 70, padding: "6px 10px", background: "var(--bg-page)",
          border: "1px solid var(--border-color)", borderRadius: 6, color: "var(--text-main)",
          fontSize: 13, outline: "none", textAlign: "right",
        }}
      />
      {unit && <span style={{ fontSize: 12, color: "var(--text-muted)" }}>{unit}</span>}
    </div>
  );

  const Toggle = ({ value, onChange }) => (
    <button onClick={() => onChange(!value)} style={{
      width: 44, height: 24, borderRadius: 12, border: "none", cursor: "pointer",
      background: value ? "var(--brand-organic)" : "var(--border-color)",
      position: "relative", transition: "background 0.2s",
    }}>
      <div style={{
        width: 18, height: 18, borderRadius: "50%", background: "var(--bg-card)",
        position: "absolute", top: 3, left: value ? 23 : 3, transition: "left 0.2s",
      }} />
    </button>
  );

export default function ConfigView() {
  const toast = useToast();
  const [config, setConfig] = useState(() => {
    try {
      const stored = localStorage.getItem("visiobin_config");
      return mergeRuntimeConfig(stored ? JSON.parse(stored) : null);
    } catch { return { ...DEFAULT_RUNTIME_CONFIG }; }
  });
  const [saved, setSaved] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const update = (key, value) => {
    setConfig(prev => ({ ...prev, [key]: value }));
    setSaved(false);
  };

  const save = async () => {
    setIsSaving(true);
    // Simulating API call/delay
    await new Promise(r => setTimeout(r, 800));
    
    try {
      localStorage.setItem("visiobin_config", JSON.stringify(config));
      setSaved(true);
      toast.success("Berhasil", "Konfigurasi berhasil disimpan!");
      setTimeout(() => setSaved(false), 3000);
    } catch (e) {
      toast.error("Gagal", "Gagal menyimpan konfigurasi");
    } finally {
      setIsSaving(false);
    }
  };

  const reset = () => {
    setConfig({ ...DEFAULT_RUNTIME_CONFIG });
    localStorage.removeItem("visiobin_config");
    setSaved(false);
    toast.info("Info", "Konfigurasi direset ke default");
  };


  return (
    <motion.div
      initial="hidden"
      animate="visible"
      variants={{
        visible: { transition: { staggerChildren: 0.05 } }
      }}
    >
      {/* Connection */}
      <motion.div variants={{ hidden: { opacity: 0, y: 15 }, visible: { opacity: 1, y: 0 } }} className="card" style={{ marginBottom: 24 }}>
        <div className="card-title"><Wifi size={16} /> Koneksi API</div>
        <div style={{ marginTop: 8 }}>
          <InputRow icon={Database} label="API Base URL" desc="Dari env build (NEXT_PUBLIC_API_URL) — ubah lewat .env dan build ulang, tidak bisa diubah di sini">
            <input type="text" value={APP_CONFIG.apiBaseUrl} readOnly
              style={{
                width: 280, maxWidth: "100%", padding: "6px 12px", background: "var(--bg-page)",
                border: "1px solid var(--border-color)", borderRadius: 6, color: "var(--text-muted)",
                fontSize: 13, outline: "none", fontFamily: "JetBrains Mono, monospace",
              }}
            />
          </InputRow>
        </div>
      </motion.div>

      {/* Polling */}
      <motion.div variants={{ hidden: { opacity: 0, y: 15 }, visible: { opacity: 1, y: 0 } }} className="card" style={{ marginBottom: 24 }}>
        <div className="card-title"><Clock size={16} /> Interval Polling</div>
        <div style={{ marginTop: 8 }}>
          <InputRow icon={Clock} label="Dashboard" desc="Ringkasan & klasifikasi">
            <NumInput value={config.pollDashboard} onChange={v => update("pollDashboard", v)} unit="detik" />
          </InputRow>
          <InputRow icon={Bell} label="Notifikasi" desc="Cek alert baru">
            <NumInput value={config.pollAlerts} onChange={v => update("pollAlerts", v)} unit="detik" />
          </InputRow>
          <InputRow icon={Cpu} label="Perangkat" desc="Status bin & sensor">
            <NumInput value={config.pollBins} onChange={v => update("pollBins", v)} unit="detik" />
          </InputRow>
          <InputRow icon={Settings2} label="Auto Refresh" desc="Aktifkan polling otomatis">
            <Toggle value={config.autoRefresh} onChange={v => update("autoRefresh", v)} />
          </InputRow>
        </div>
      </motion.div>

      {/* Thresholds */}
      <motion.div variants={{ hidden: { opacity: 0, y: 15 }, visible: { opacity: 1, y: 0 } }} className="card" style={{ marginBottom: 24 }}>
        <div className="card-title"><AlertTriangle size={16} color="#f59e0b" /> Threshold Peringatan</div>
        <div style={{ marginTop: 8 }}>
          <InputRow icon={Settings2} label="Volume Peringatan" desc="Warna kuning saat melebihi">
            <NumInput value={config.binWarningPct} onChange={v => update("binWarningPct", v)} unit="%" max={100} />
          </InputRow>
          <InputRow icon={Settings2} label="Volume Kritis" desc="Warna merah saat melebihi">
            <NumInput value={config.binCriticalPct} onChange={v => update("binCriticalPct", v)} unit="%" max={100} />
          </InputRow>
          <div style={{ padding: "10px 0", fontSize: 12, color: "var(--text-muted)" }}>
            Threshold gas amonia ditentukan backend (peringatan 25 ppm, kritis 50 ppm) dan tidak diatur dari sini.
          </div>
        </div>
      </motion.div>

      {/* Notifications */}
      <motion.div variants={{ hidden: { opacity: 0, y: 15 }, visible: { opacity: 1, y: 0 } }} className="card" style={{ marginBottom: 24 }}>
        <div className="card-title"><Bell size={16} /> Notifikasi</div>
        <div style={{ marginTop: 8 }}>
          <InputRow icon={Bell} label="Notifikasi Browser" desc="Push notification saat alert kritis">
            <Toggle value={config.enableBrowserNotif} onChange={v => update("enableBrowserNotif", v)} />
          </InputRow>
          <div style={{ padding: "10px 0", fontSize: 12, color: "var(--text-muted)" }}>
            Suara alert belum tersedia.
          </div>
        </div>
      </motion.div>

      <div style={{ fontSize: 12, color: "var(--text-muted)", marginBottom: 12 }}>
        Perubahan interval polling, threshold, dan notifikasi browser berlaku setelah halaman dimuat ulang.
      </div>

      {/* Actions */}
      <motion.div variants={{ hidden: { opacity: 0 }, visible: { opacity: 1 } }} style={{ display: "flex", gap: 12, justifyContent: "flex-end" }}>
        <button onClick={reset} disabled={isSaving} style={{
          padding: "10px 20px", background: "transparent", border: "1px solid var(--border-color)",
          borderRadius: 8, color: "var(--text-muted)", fontSize: 13, fontWeight: 500, cursor: isSaving ? "not-allowed" : "pointer",
          display: "flex", alignItems: "center", gap: 6,
        }}>
          <RotateCcw size={14} /> Reset Default
        </button>
        <button onClick={save} disabled={isSaving} style={{
          padding: "10px 24px", background: saved ? "var(--brand-organic)" : "var(--text-main)",
          border: "none", borderRadius: 8, color: saved ? "#fff" : "var(--bg-page)",
          fontSize: 13, fontWeight: 600, cursor: isSaving ? "not-allowed" : "pointer",
          display: "flex", alignItems: "center", gap: 6,
          transition: "all 0.2s",
          minWidth: 160, justifyContent: "center"
        }}>
          {isSaving ? (
            <><Loader2 size={14} className="animate-spin" /> Menyimpan...</>
          ) : saved ? (
            <><Save size={14} /> Tersimpan</>
          ) : (
            <><Save size={14} /> Simpan Konfigurasi</>
          )}
        </button>
      </motion.div>
    </motion.div>
  );
}

