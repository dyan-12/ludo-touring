"use client";

import React, { useEffect } from "react";

export default function GlobalError({
  error,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    const msg = String(error?.message ?? "");
    const isChunkErr =
      error?.name === "ChunkLoadError" ||
      /Loading chunk|dynamically imported module|Failed to fetch dynamically/i.test(
        msg
      );
    if (!isChunkErr) return;
    try {
      const done = window.sessionStorage.getItem("ludo_global_reload");
      if (!done) {
        window.sessionStorage.setItem("ludo_global_reload", "1");
        window.location.reload();
      }
    } catch {
      // ignore
    }
  }, [error]);

  const handleHardReset = async () => {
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
      // ignore
    }
    window.location.replace("/");
  };

  return (
    <html lang="id" className="dark">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          backgroundColor: "#09090B",
          color: "#FAFAFA",
          fontFamily: "system-ui, -apple-system, sans-serif",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "20px",
        }}
      >
        <div
          style={{
            maxWidth: "380px",
            width: "100%",
            backgroundColor: "#141419",
            border: "1px solid #27272A",
            borderRadius: "20px",
            padding: "24px",
            textAlign: "center",
          }}
        >
          <h1 style={{ fontSize: "18px", fontWeight: 800, margin: "0 0 8px" }}>
            Ludo Touring Perlu Disegarkan
          </h1>
          <p
            style={{
              fontSize: "13px",
              color: "#A1A1AA",
              lineHeight: 1.5,
              margin: "0 0 16px",
            }}
          >
            Ada cache lama atau gangguan jaringan sementara. Tekan tombol di bawah untuk membuka ulang versi terbaru.
          </p>
          {error?.message && (
            <p
              style={{
                fontSize: "11px",
                color: "#FCA5A5",
                backgroundColor: "#09090B",
                padding: "8px 10px",
                borderRadius: "10px",
                wordBreak: "break-word",
                margin: "0 0 16px",
              }}
            >
              {error.message}
            </p>
          )}
          <button
            type="button"
            onClick={() => void handleHardReset()}
            style={{
              width: "100%",
              padding: "12px 16px",
              borderRadius: "12px",
              border: "none",
              background: "linear-gradient(90deg, #F97316, #DC2626)",
              color: "#FFFFFF",
              fontWeight: 800,
              fontSize: "13px",
              cursor: "pointer",
            }}
          >
            Bersihkan Cache &amp; Muat Ulang
          </button>
        </div>
      </body>
    </html>
  );
}
