"use client";

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Trash2, ShieldCheck, Eye, Code, HelpCircle, Moon, Sun } from 'lucide-react';

const getInitialTheme = () => {
  if (typeof window === 'undefined') return 'dark';
  return localStorage.getItem('visiobin-theme') || (document.body.classList.contains('light-mode') ? 'light' : 'dark');
};

export default function LoginScreen({ loginForm, setLoginForm, handleLogin, handleGuestLogin }) {
  const [theme, setTheme] = useState(getInitialTheme);
  const isLight = theme === 'light';
  const ThemeIcon = isLight ? Moon : Sun;

  useEffect(() => {
    document.body.classList.toggle('light-mode', isLight);
    localStorage.setItem('visiobin-theme', theme);
  }, [isLight, theme]);

  const toggleTheme = () => {
    setTheme(currentTheme => (currentTheme === 'dark' ? 'light' : 'dark'));
  };

  return (
    <div className="login-shell" style={{ display: 'flex', minHeight: '100vh', background: 'var(--bg-page)', position: 'relative' }}>
      <button
        type="button"
        onClick={toggleTheme}
        aria-label={isLight ? 'Gunakan dark mode' : 'Gunakan light mode'}
        title={isLight ? 'Gunakan dark mode' : 'Gunakan light mode'}
        style={{
          position: 'absolute',
          top: 24,
          right: 24,
          width: 40,
          height: 40,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: 'var(--bg-card)',
          color: 'var(--text-main)',
          border: '1px solid var(--border-color)',
          borderRadius: 8,
          cursor: 'pointer',
          zIndex: 10,
          boxShadow: 'var(--shadow-card)'
        }}
      >
        <ThemeIcon size={18} />
      </button>

      <div className="login-hero" style={{
        flex: 1,
        borderRight: '1px solid var(--border-color)',
        display: 'flex',
        flexDirection: 'column',
        padding: 60,
        position: 'relative',
        overflow: 'hidden',
        background: 'var(--bg-page)'
      }}>
        <div style={{ position: 'relative', zIndex: 1, display: 'flex', alignItems: 'center', gap: 12 }}>
          <span style={{ fontSize: 24, fontWeight: 700, color: 'var(--text-main)' }}>
            VisioBIN Core
          </span>
        </div>

        <div style={{
          flex: 1,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          position: 'relative',
          zIndex: 1,
          marginTop: 40
        }}>
          <div style={{
            marginBottom: 60,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: 240,
            height: 240,
            position: 'relative'
          }}>
            <Trash2
              size={160}
              strokeWidth={1.5}
              color="var(--text-main)"
              style={{ position: 'relative', zIndex: 2, opacity: 0.92 }}
            />
            <div style={{
              position: 'absolute',
              top: '55%',
              left: '50%',
              transform: 'translate(-50%, -50%)',
              zIndex: 3,
              background: 'var(--bg-card)',
              padding: 6,
              borderRadius: '50%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: 'var(--shadow-card)'
            }}>
              <Eye size={40} color="var(--brand-organic)" strokeWidth={2.5} />
            </div>
          </div>
          <h2 style={{ fontSize: 40, fontWeight: 600, color: 'var(--text-main)', letterSpacing: 0, marginBottom: 16, lineHeight: 1.1 }}>
            Terminal Sortir AI<br />Pintar & Otomatis.
          </h2>
          <p style={{ color: 'var(--text-muted)', fontSize: 16, lineHeight: 1.6, maxWidth: 440 }}>
            Sistem klasifikasi sampah otomatis generasi berikutnya berbasis model neural vision.
            Dibangun untuk presisi absolut.
          </p>
        </div>
      </div>

      <div className="login-form-pane" style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 40, background: 'var(--bg-page)' }}>
        <div style={{ width: '100%', maxWidth: 360 }}>
          <div className="login-brand">
            <span className="login-logo" aria-hidden="true" />
            VisioBIN
          </div>
          <h1 style={{ fontSize: 26, fontWeight: 600, color: 'var(--text-main)', letterSpacing: 0, marginBottom: 8 }}>
            Masuk dengan aman
          </h1>
          <p style={{ color: 'var(--text-muted)', fontSize: 14, marginBottom: 40 }}>
            Masukkan kredensial Anda untuk mengakses konsol
          </p>

          <form onSubmit={handleLogin} style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
            <div>
              <label htmlFor="login-username" style={{ display: 'block', fontSize: 13, color: 'var(--text-muted)', marginBottom: 8, fontWeight: 500 }}>
                Nama Pengguna
              </label>
              <input
                type="text"
                value={loginForm.username}
                id="login-username"
                autoComplete="username"
                onChange={e => setLoginForm(p => ({ ...p, username: e.target.value }))}
                style={{ width: '100%', padding: '12px 14px', background: 'var(--bg-hover)', border: '1px solid var(--border-color)', borderRadius: 8, color: 'var(--text-main)', fontSize: 14, outline: 'none' }}
                placeholder="admin"
                required
              />
            </div>

            <div>
              <label htmlFor="login-password" style={{ display: 'block', fontSize: 13, color: 'var(--text-muted)', marginBottom: 8, fontWeight: 500 }}>
                Kata Sandi
              </label>
              <input
                type="password"
                value={loginForm.password}
                id="login-password"
                autoComplete="current-password"
                onChange={e => setLoginForm(p => ({ ...p, password: e.target.value }))}
                style={{ width: '100%', padding: '12px 14px', background: 'var(--bg-hover)', border: '1px solid var(--border-color)', borderRadius: 8, color: 'var(--text-main)', fontSize: 14, outline: 'none' }}
                placeholder="********"
                required
              />
            </div>

            {loginForm.error && (
              <div style={{
                color: '#ef4444',
                fontSize: 13,
                textAlign: 'center',
                background: 'rgba(239, 68, 68, 0.1)',
                border: '1px solid rgba(239, 68, 68, 0.3)',
                padding: 10,
                borderRadius: 6
              }}>
                {loginForm.error}
              </div>
            )}

            <button
              type="submit"
              className="login-submit"
              disabled={loginForm.loading}
              style={{
                width: '100%',
                padding: '14px',
                background: 'var(--text-main)',
                color: 'var(--bg-page)',
                border: 'none',
                borderRadius: 8,
                fontSize: 14,
                fontWeight: 600,
                marginTop: 12,
                cursor: 'pointer',
                opacity: loginForm.loading ? 0.7 : 1
              }}
            >
              {loginForm.loading ? 'Mengautentikasi...' : 'Masuk ke Sistem'}
            </button>

            <div style={{ display: 'flex', alignItems: 'center', gap: 10, margin: '8px 0' }}>
              <div style={{ flex: 1, height: '1px', background: 'var(--border-color)' }} />
              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>atau</span>
              <div style={{ flex: 1, height: '1px', background: 'var(--border-color)' }} />
            </div>

            <button
              type="button"
              onClick={handleGuestLogin}
              disabled={loginForm.loading}
              style={{
                width: '100%',
                padding: '14px',
                background: 'transparent',
                color: 'var(--text-main)',
                border: '1px solid var(--border-color)',
                borderRadius: 8,
                fontSize: 14,
                fontWeight: 600,
                cursor: 'pointer',
                opacity: loginForm.loading ? 0.7 : 1,
                transition: 'all 0.2s ease',
                marginBottom: 12
              }}
            >
              Masuk sebagai Tamu
            </button>

            <Link
              href="/apidocs"
              className="login-docs"
              style={{
                width: '100%',
                padding: '14px',
                background: 'var(--bg-hover)',
                color: 'var(--brand-inorganic)',
                border: '1px solid var(--border-color)',
                borderRadius: 8,
                fontSize: 14,
                fontWeight: 600,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
                transition: 'all 0.2s ease',
                textDecoration: 'none'
              }}
            >
              <Code size={18} />
              Lihat Dokumentasi API
            </Link>
          </form>

          <div className="login-note" style={{
            marginTop: 40,
            borderTop: '1px solid var(--border-color)',
            paddingTop: 24,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 6,
            color: 'var(--text-muted)',
            fontSize: 12
          }}>
            <ShieldCheck size={14} color="var(--brand-organic)" />
            Diamankan oleh Protokol Zero-Trust VisioBin
          </div>

          <div style={{
            marginTop: 16,
            display: 'flex',
            justifyContent: 'center',
            gap: 20
          }}>
            <Link
              href="/help"
              style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', fontSize: 12, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4, textDecoration: 'none' }}
            >
              <HelpCircle size={14} /> Pusat Bantuan
            </Link>
            <div className="login-contact" style={{ width: 1, height: 12, background: 'var(--border-color)' }} />
            <a className="login-contact" href="#" style={{ color: 'var(--text-muted)', fontSize: 12, textDecoration: 'none' }}>
              Kontak Kami
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
