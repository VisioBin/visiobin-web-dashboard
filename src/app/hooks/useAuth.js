"use client";

import React, { createContext, useContext, useState, useEffect, useCallback } from "react";
import { login as apiLogin, loginGuest as apiLoginGuest, updateProfile as apiUpdateProfile, TOKEN_REFRESHED_EVENT, SESSION_EXPIRED_EVENT } from "../services/api";
import { TOKEN_STORAGE_KEY } from "../utils/session.mjs";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [mounted, setMounted] = useState(false);
  // Hydrate auth state lazily from localStorage instead of a mount effect
  // (the layout renders null until mounted, so there is no SSR mismatch).
  const [isAuthenticated, setIsAuthenticated] = useState(() =>
    typeof window !== "undefined" &&
    window.localStorage.getItem("visiobin_auth") === "true" &&
    !!window.localStorage.getItem(TOKEN_STORAGE_KEY)
  );
  const [isCheckingAuth, setIsCheckingAuth] = useState(false);
  const [token, setToken] = useState(() =>
    typeof window === "undefined" ? "" : window.localStorage.getItem(TOKEN_STORAGE_KEY) || ""
  );
  const [user, setUser] = useState(() => {
    if (typeof window === "undefined") return null;
    try {
      const storedUser = window.localStorage.getItem("visiobin_user");
      return storedUser ? JSON.parse(storedUser) : null;
    } catch { return null; }
  });

  useEffect(() => {
    // setTimeout, not rAF: requestAnimationFrame never fires in hidden
    // tabs, which would leave the whole dashboard permanently blank.
    const id = setTimeout(() => {
      setMounted(true);
      setIsCheckingAuth(false);
    }, 0);
    return () => clearTimeout(id);
  }, []);

  const login = useCallback(async (username, password) => {
    try {
      const res = await apiLogin(username, password);
      if (res.success) {
        const { token: t, user: u } = res.data;
        localStorage.setItem("visiobin_auth", "true");
        localStorage.setItem(TOKEN_STORAGE_KEY, t);
        localStorage.setItem("visiobin_user", JSON.stringify(u));
        if (res.data.refresh_token) localStorage.setItem("refresh_token", res.data.refresh_token);
        setToken(t);
        setUser(u);
        setIsAuthenticated(true);
        return { success: true };
      }
      return { success: false, error: "Kredensial tidak valid." };
    } catch (err) {
      if (err.status === 401) {
        return { success: false, error: "Username atau password salah." };
      }
      if (err.status === 403) {
        return { success: false, error: "Akun Anda tidak memiliki akses." };
      }
      return {
        success: false,
        error: "Gagal menghubungkan ke server. Silakan periksa koneksi Anda.",
      };
    }
  }, []);

  const guestLogin = useCallback(async () => {
    try {
      const res = await apiLoginGuest();
      if (res.success) {
        const { token: t, user: u } = res.data;
        localStorage.setItem("visiobin_auth", "true");
        localStorage.setItem(TOKEN_STORAGE_KEY, t);
        localStorage.setItem("visiobin_user", JSON.stringify(u));
        setToken(t);
        setUser(u);
        setIsAuthenticated(true);
        return { success: true };
      }
      return { success: false, error: "Gagal masuk sebagai tamu." };
    } catch (err) {
      return {
        success: false,
        error: "Gagal menghubungkan ke server. Silakan periksa koneksi Anda.",
      };
    }
  }, []);

  const logout = useCallback(() => {
    localStorage.removeItem("visiobin_auth");
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    localStorage.removeItem("visiobin_user");
    localStorage.removeItem("refresh_token");
    setIsAuthenticated(false);
    setToken("");
    setUser(null);
  }, []);

  // Keep context state in sync with api.js: a successful silent refresh
  // pushes the new token here (WebSocket hooks read it from context), and a
  // failed refresh ends the session instead of leaving a zombie logged-in UI.
  useEffect(() => {
    const onTokenRefreshed = (e) => {
      if (e.detail?.token) setToken(e.detail.token);
    };
    const onSessionExpired = () => logout();
    window.addEventListener(TOKEN_REFRESHED_EVENT, onTokenRefreshed);
    window.addEventListener(SESSION_EXPIRED_EVENT, onSessionExpired);
    return () => {
      window.removeEventListener(TOKEN_REFRESHED_EVENT, onTokenRefreshed);
      window.removeEventListener(SESSION_EXPIRED_EVENT, onSessionExpired);
    };
  }, [logout]);

  const updateProfile = useCallback(async (payload) => {
    try {
      const res = await apiUpdateProfile(token, payload);
      if (res.success) {
        const u = res.data;
        localStorage.setItem("visiobin_user", JSON.stringify(u));
        setUser(u);
        return { success: true };
      }
      return { success: false, error: res.message || "Gagal memperbarui profil." };
    } catch (err) {
      return {
        success: false,
        error: err.message || "Gagal menghubungkan ke server. Silakan periksa koneksi Anda.",
      };
    }
  }, [token]);

  return (
    <AuthContext.Provider
      value={{
        mounted,
        isAuthenticated,
        isCheckingAuth,
        token,
        user,
        login,
        guestLogin,
        logout,
        updateProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be inside AuthProvider");
  return ctx;
}
