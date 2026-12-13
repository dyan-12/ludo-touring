"use client";

import React, { useEffect, useState } from "react";
import { Clock } from "lucide-react";

function getIndonesiaZoneLabel(ianaZone: string): string {
  if (ianaZone === "Asia/Jakarta" || ianaZone === "Asia/Pontianak") return "WIB";
  if (ianaZone === "Asia/Makassar") return "WITA";
  if (ianaZone === "Asia/Jayapura") return "WIT";
  const shortPart = ianaZone.split("/").pop()?.replace(/_/g, " ");
  return shortPart || ianaZone;
}

export function DeviceClock({ compact = false }: { compact?: boolean }) {
  const [now, setNow] = useState<Date | null>(null);
  const [zoneLabel, setZoneLabel] = useState<string>("Lokal");

  useEffect(() => {
    try {
      const tz =
        Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Jakarta";
      setZoneLabel(getIndonesiaZoneLabel(tz));
    } catch {
      setZoneLabel("WIB");
    }
    setNow(new Date());

    const timer = setInterval(() => {
      setNow(new Date());
    }, 1000);

    return () => clearInterval(timer);
  }, []);

  if (!now) {
    return (
      <div className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-obsidian-900 px-2.5 py-1 text-[11px] font-mono text-zinc-400">
        <Clock className="h-3 w-3 text-orange-400" />
        <span>--:--:--</span>
      </div>
    );
  }

  const timeText = new Intl.DateTimeFormat("id-ID", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(now);

  const dateText = new Intl.DateTimeFormat("id-ID", {
    weekday: "short",
    day: "2-digit",
    month: "short",
  }).format(now);

  return (
    <div
      title={`Waktu real-time perangkat (${zoneLabel})`}
      className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-obsidian-900/90 px-2.5 py-1 text-[11px] text-zinc-200"
    >
      <Clock className="h-3 w-3 shrink-0 text-orange-400" />
      <span className="font-mono font-semibold tracking-tight">{timeText}</span>
      <span className="rounded bg-orange-500/15 px-1 py-0.2 text-[10px] font-bold text-orange-300">
        {zoneLabel}
      </span>
      {!compact && (
        <span className="hidden text-zinc-400 lg:inline">• {dateText}</span>
      )}
    </div>
  );
}
