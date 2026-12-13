"use client";

import React, { useEffect, useState } from "react";
import { AlertTriangle, RefreshCw } from "lucide-react";

async function clearStaleCachesAndReload(targetHref?: string) {
  try {
    if ("serviceWorker" in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister()));
    }
    if ("caches" in window) {
      const keys = await window.caches.keys();
      await Promise.all(keys.map((k) => window.caches.delete(k)));
    }
  } catch {
    // Abaikan jika browser membatasi akses storage
  }
  if (targetHref) {
    window.location.replace(targetHref);
  } else {
    window.location.reload();
  }
}

export default function AppErrorBoundary({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const [cleaning, setCleaning] = useState(false);

  useEffect(() => {
    const msg = String(error?.message ?? "");
    const isChunkErr =
      error?.name === "ChunkLoadError" ||
      /Loading chunk|dynamically imported module|Failed to fetch dynamically/i.test(
        msg
      );
    if (!isChunkErr) return;

    try {
      const alreadyReloaded = window.sessionStorage.getItem("ludo_chunk_reload");
      if (!alreadyReloaded) {
        window.sessionStorage.setItem("ludo_chunk_reload", "1");
        void clearStaleCachesAndReload();
      }
    } catch {
      // Abaikan
    }
  }, [error]);

  return (
    <div className="mx-auto mt-10 max-w-md rounded-3xl border border-red-500/30 bg-obsidian-900 p-6 text-center shadow-2xl">
      <AlertTriangle className="mx-auto h-10 w-10 text-orange-400" />
      <h1 className="mt-3 text-lg font-extrabold text-white">
        Tampilan Perlu Disegarkan
      </h1>
      <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">
        Terjadi pembaruan versi atau cache lama di perangkat Anda. Tekan tombol di bawah untuk memuat ulang versi terbaru.
      </p>
      {error?.message && (
        <p className="mt-3 break-words rounded-xl border border-zinc-800 bg-obsidian-950 p-2.5 font-mono text-[11px] text-zinc-400">
          {error.message}
        </p>
      )}
      <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
        <button
          type="button"
          onClick={() => reset()}
          className="rounded-xl border border-zinc-700 bg-obsidian-800 px-4 py-2.5 text-xs font-semibold text-zinc-200"
        >
          Coba Lagi
        </button>
        <button
          type="button"
          disabled={cleaning}
          onClick={() => {
            setCleaning(true);
            void clearStaleCachesAndReload("/");
          }}
          className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-orange-500 to-red-600 px-4 py-2.5 text-xs font-bold text-white"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${cleaning ? "animate-spin" : ""}`} />
          {cleaning ? "Menyegarkan..." : "Bersihkan Cache & Muat Ulang"}
        </button>
      </div>
    </div>
  );
}
