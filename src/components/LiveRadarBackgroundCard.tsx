"use client";

import React, { useState } from "react";
import { Power, Radio } from "lucide-react";
import { useApp } from "./ToastProvider";

interface LiveRadarBackgroundCardProps {
  onStarted?: () => void;
  onStopped?: () => void;
  disabled?: boolean;
}

export function LiveRadarBackgroundCard({
  onStarted,
  onStopped,
  disabled = false,
}: LiveRadarBackgroundCardProps) {
  const {
    user,
    radarAlwaysOn,
    radarGpsState,
    apkPermissions,
    startLiveRadarFlow,
    stopLiveRadarFlow,
  } = useApp();
  const [radarBusy, setRadarBusy] = useState(false);

  if (!user) return null;

  return (
    <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-zinc-800 bg-obsidian-900 px-4 py-3.5">
      <div className="min-w-0 flex-1 space-y-0.5">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`h-2.5 w-2.5 rounded-full ${
              radarAlwaysOn ? "animate-pulse bg-emerald-400" : "bg-zinc-500"
            }`}
          />
          <span className="text-xs font-extrabold uppercase tracking-wider text-white sm:text-sm">
            Live Radar Background
          </span>
          <span
            className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${
              radarAlwaysOn
                ? "bg-emerald-500/20 text-emerald-300"
                : "bg-zinc-700/60 text-zinc-300"
            }`}
          >
            {radarAlwaysOn ? "AKTIF" : "NONAKTIF"}
          </span>
        </div>
        <p className="text-[11px] text-zinc-400">
          Status GPS: <strong className="text-zinc-200">{radarGpsState}</strong>
          {apkPermissions && !apkPermissions.backgroundLocation
            ? " • Perlu izin 'Izinkan sepanjang waktu'"
            : ""}
        </p>
      </div>

      <button
        type="button"
        disabled={radarBusy || disabled}
        onClick={async () => {
          if (radarBusy || disabled) return;
          setRadarBusy(true);
          try {
            if (radarAlwaysOn) {
              await stopLiveRadarFlow();
              onStopped?.();
            } else {
              const ok = await startLiveRadarFlow();
              if (ok) onStarted?.();
            }
          } finally {
            setRadarBusy(false);
          }
        }}
        className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-extrabold text-white transition disabled:opacity-60 ${
          radarAlwaysOn
            ? "border border-red-500/50 bg-red-600/90 hover:bg-red-500"
            : "bg-gradient-to-r from-emerald-600 to-teal-600 shadow-lg hover:brightness-110"
        }`}
      >
        {radarAlwaysOn ? (
          <>
            <Power className="h-4 w-4" />
            {radarBusy ? "Memproses..." : "Hentikan Live Radar"}
          </>
        ) : (
          <>
            <Radio className="h-4 w-4" />
            {radarBusy ? "Meminta Izin..." : "Mulai Live Radar"}
          </>
        )}
      </button>
    </section>
  );
}
