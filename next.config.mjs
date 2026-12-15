import createNextIntlPlugin from 'next-intl/plugin';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const withNextIntl = createNextIntlPlugin();
const repoRoot = path.dirname(fileURLToPath(import.meta.url));

// Repo-local .env first, then the shared one from a sibling visiobin-infra clone.
function loadRootEnv() {
  const envPath = [path.join(repoRoot, '.env'), path.join(repoRoot, '..', 'visiobin-infra', '.env')].find(fs.existsSync);
  if (!envPath) return;

  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#') || !trimmed.includes('=')) continue;

    const [key, ...valueParts] = trimmed.split('=');
    process.env[key.trim()] ??= valueParts.join('=').trim().replace(/^['"]|['"]$/g, '');
  }
}

loadRootEnv();

function requiredEnv(name) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

/** @type {import('next').NextConfig} */
const nextConfig = {
  output: "standalone",
  env: {
    NEXT_PUBLIC_API_URL: requiredEnv("NEXT_PUBLIC_API_URL"),
    NEXT_PUBLIC_CAMERA_STREAM_URL: requiredEnv("CAMERA_STREAM_URL"),
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          {
            key: "Content-Security-Policy",
            // img/connect stay broad on scheme: the camera MJPEG stream and
            // API/WS endpoints live on LAN IPs configured via env.
            value: [
              "default-src 'self'",
              "script-src 'self' 'unsafe-inline'",
              "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
              "img-src 'self' data: blob: http: https:",
              "connect-src 'self' http: https: ws: wss:",
              "font-src 'self' data: https://fonts.gstatic.com",
              "frame-ancestors 'none'",
              "base-uri 'self'",
              "form-action 'self'",
              "object-src 'none'",
            ].join("; "),
          },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "same-origin" },
          { key: "X-Frame-Options", value: "DENY" },
        ],
      },
    ];
  },
};

export default withNextIntl(nextConfig);

