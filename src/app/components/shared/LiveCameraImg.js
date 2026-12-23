"use client";

import React, { useState } from "react";
import { APP_CONFIG } from "../../config/appConfig";
import { TOKEN_STORAGE_KEY, cameraSrc } from "../../utils/session.mjs";

/**
 * Camera stream <img> with an explicit offline state. Previously a failed
 * stream hid the image (display:none) while scan/animation overlays kept
 * running, so a dead camera looked alive. On error this shows a message
 * with a retry that remounts the stream URL.
 */
export default function LiveCameraImg({ src, style }) {
  const [failed, setFailed] = useState(false);
  const [retryKey, setRetryKey] = useState(0);

  if (failed) {
    return (
      <div
        style={{
          ...style,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: 8,
          background: "var(--bg-hover)",
          color: "var(--text-muted)",
          fontSize: 13,
          textAlign: "center",
          padding: 12,
          boxSizing: "border-box",
        }}
      >
        <span>Kamera tidak terhubung</span>
        <button
          type="button"
          onClick={() => { setFailed(false); setRetryKey((k) => k + 1); }}
          style={{
            padding: "6px 14px",
            borderRadius: 6,
            border: "1px solid var(--border-color)",
            background: "var(--bg-card)",
            color: "var(--text-main)",
            fontSize: 12,
            fontWeight: 600,
            cursor: "pointer",
          }}
        >
          Coba lagi
        </button>
      </div>
    );
  }

  return (
    // alt="" is deliberate: when the (hanging) stream fails, browsers render
    // alt text in the tile, which leaked stray labels into the layout. The
    // error state above already conveys status in text.
    /* eslint-disable-next-line @next/next/no-img-element */
    <img
      key={retryKey}
      src={cameraSrc(src, APP_CONFIG.apiBaseUrl, typeof window === "undefined" ? "" : localStorage.getItem(TOKEN_STORAGE_KEY))}
      alt=""
      style={style}
      onError={() => setFailed(true)}
    />
  );
}
