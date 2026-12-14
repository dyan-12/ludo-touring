import type { Metadata, Viewport } from "next";
import "./globals.css";
import { AppProvider } from "@/components/ToastProvider";
import { Navbar } from "@/components/Navbar";

export const metadata: Metadata = {
  title: "Ludo Touring — Komunitas Motor & Live Radar",
  description:
    "Manajemen perjalanan touring komunitas motor: jadwal rombongan, live radar GPS, tombol darurat SOS, dan patungan biaya otomatis.",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Ludo Touring",
  },
  icons: {
    icon: "/icons/icon-192.png",
    apple: "/icons/icon-192.png",
  },
};

export const viewport: Viewport = {
  themeColor: "#09090B",
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="id" className="dark" style={{ backgroundColor: "#09090B" }}>
      <body
        style={{ backgroundColor: "#09090B", color: "#FAFAFA" }}
        className="ludo-theme-bg relative min-h-screen font-sans text-zinc-100 antialiased selection:bg-orange-500/30 selection:text-orange-100"
      >
        <div
          aria-hidden="true"
          className="ludo-theme-logo-layer pointer-events-none fixed inset-0 z-0"
        />
        <AppProvider>
          <div className="relative z-10 flex min-h-screen flex-col">
            <Navbar />
            <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-24 pt-5 sm:px-6 md:pb-12 md:pt-7">
              {children}
            </main>
          </div>
        </AppProvider>
      </body>
    </html>
  );
}
