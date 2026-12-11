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
    icon: "/icons/icon-192.svg",
    apple: "/icons/icon-192.svg",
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
    <html lang="id" className="dark">
      <body className="min-h-screen bg-obsidian-950 font-sans text-zinc-100 antialiased selection:bg-orange-500/30 selection:text-orange-100">
        <AppProvider>
          <div className="flex min-h-screen flex-col">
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
