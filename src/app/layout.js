import { Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";
import { AuthProvider } from "./hooks/useAuth";
import { ToastProvider } from "./components/shared/Toast";
import { NextIntlClientProvider } from 'next-intl';
import { getLocale, getMessages } from 'next-intl/server';

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ["latin"]
});

const description = "Tempat sampah pintar yang memilah organik dan anorganik. Pantau isi, sensor, dan kamera secara langsung.";

export const metadata = {
  // alamat penuh untuk gambar preview diambil dari alamat API saat build
  metadataBase: new URL(new URL(process.env.NEXT_PUBLIC_API_URL).origin),
  title: "VisioBIN Dashboard",
  description,
  icons: {
    icon: "/logo.png",
  },
  openGraph: {
    type: "website",
    siteName: "VisioBIN",
    title: "VisioBIN, tempat sampah pintar",
    description,
    images: [{ url: "/og.png", width: 1200, height: 630, alt: "Logo VisioBIN" }],
  },
  twitter: { card: "summary_large_image" },
};

export default async function RootLayout({ children }) {
  const locale = await getLocale();
  const messages = await getMessages();

  return (
    <html lang={locale}>
      <body className={plusJakartaSans.className}>
        <NextIntlClientProvider messages={messages}>
          <ToastProvider>
            <AuthProvider>
              {children}
            </AuthProvider>
          </ToastProvider>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}