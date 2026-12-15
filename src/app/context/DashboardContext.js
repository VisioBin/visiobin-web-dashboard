"use client";

import React, { createContext, useContext, useState, useRef, useCallback, useEffect } from "react";
import { useDashboard } from "../hooks/useDashboard";
import { useAlerts } from "../hooks/useAlerts";
import { useAuth } from "../hooks/useAuth";
import { readRuntimeConfig } from "../utils/runtimeConfig.mjs";
import { wsUrl } from "../services/api";
import { dispatchWsMessage, getReconnectDelay } from "../utils/reconnect.mjs";
import { useNotifications } from "../hooks/useNotifications";

const DashboardContext = createContext(null);

export function DashboardProvider({ children }) {
  const { token, isAuthenticated } = useAuth();
  
  // Single shared WebSocket hub: one socket per session, fanned out to
  // dashboard/notifications/chat subscribers (previously each hook
  // opened its own socket to the same endpoint).
  const wsHandlersRef = useRef(new Set());
  const socketRef = useRef(null);
  const [wsActive, setWsActive] = useState(false);
  const subscribeWs = useCallback((handler) => {
    wsHandlersRef.current.add(handler);
    return () => { wsHandlersRef.current.delete(handler); };
  }, []);

  useEffect(() => {
    if (!isAuthenticated || !token) return;
    let closed = false;
    let reconnectTimer = null;
    let attempts = 0;
    const connect = () => {
      const ws = new WebSocket(wsUrl(token));
      socketRef.current = ws;
      ws.onopen = () => { attempts = 0; setWsActive(true); };
      ws.onclose = () => {
        setWsActive(false);
        if (!closed) {
          attempts++;
          reconnectTimer = setTimeout(connect, getReconnectDelay(attempts));
        }
      };
      ws.onerror = () => setWsActive(false);
      ws.onmessage = (event) => { dispatchWsMessage(wsHandlersRef.current, event.data); };
    };
    connect();
    return () => {
      closed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (socketRef.current) socketRef.current.close();
      setWsActive(false);
    };
  }, [isAuthenticated, token]);

  const dashboardState = useDashboard(isAuthenticated ? token : null, subscribeWs, wsActive);
  const alertData = useAlerts(isAuthenticated ? token : null);
  useNotifications({ token: isAuthenticated ? token : null, pushEnabled: readRuntimeConfig().enableBrowserNotif, subscribeWs });

  const [searchQuery, setSearchQuery] = useState("");

  return (
    <DashboardContext.Provider
      value={{
        ...dashboardState,
        wsActive,
        subscribeWs,
        ...alertData,
        loading: dashboardState.loading,
        error: dashboardState.error,
        refetch: dashboardState.refetch,
        dashLoading: dashboardState.loading,
        dashError: dashboardState.error,
        dashRefetch: dashboardState.refetch,
        alertLoading: alertData.loading,
        alertError: alertData.error,
        alertRefetch: alertData.refetch,
        searchQuery,
        setSearchQuery,
      }}
    >
      {children}
    </DashboardContext.Provider>
  );
}

export function useDashboardContext() {
  const context = useContext(DashboardContext);
  if (!context) {
    throw new Error("useDashboardContext must be used within a DashboardProvider");
  }
  return context;
}
