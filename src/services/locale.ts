'use server';

import {cookies} from 'next/headers';

const COOKIE_NAME = 'NEXT_LOCALE';
const DEFAULT_LOCALE = 'en';
const SUPPORTED_LOCALES = ['en', 'id'] as const;
type SupportedLocale = (typeof SUPPORTED_LOCALES)[number];

function isSupportedLocale(value: string | undefined): value is SupportedLocale {
  return value !== undefined && (SUPPORTED_LOCALES as readonly string[]).includes(value);
}

export async function getUserLocale() {
  const cookieStore = await cookies();
  const value = cookieStore.get(COOKIE_NAME)?.value;
  // Anything else (stale or tampered cookie) falls back instead of feeding
  // an arbitrary string into the dynamic message import, which 500s.
  return isSupportedLocale(value) ? value : DEFAULT_LOCALE;
}

export async function setUserLocale(locale: string) {
  if (!isSupportedLocale(locale)) return;
  const cookieStore = await cookies();
  cookieStore.set(COOKIE_NAME, locale);
}
