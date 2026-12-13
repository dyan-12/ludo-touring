export const TOUR_ROLES = [
  "Road Captain",
  "Voorijder",
  "Sweeper",
  "Safety Officer",
  "Bendahara",
  "Member",
] as const;

export type TourRole = (typeof TOUR_ROLES)[number];

export const TOUR_STATUSES = ["upcoming", "ongoing", "completed"] as const;
export type TourStatus = (typeof TOUR_STATUSES)[number];

export const SOS_PRESETS = [
  "Ban Bocor",
  "Mogok",
  "Habis Bensin",
  "Medis",
] as const;

export const ROLE_META: Record<
  TourRole,
  { badgeClass: string; shortLabel: string; markerColor: string }
> = {
  "Road Captain": {
    badgeClass: "bg-orange-500/15 text-orange-300 border-orange-500/40",
    shortLabel: "RC",
    markerColor: "#F97316",
  },
  Voorijder: {
    badgeClass: "bg-amber-500/15 text-amber-300 border-amber-500/40",
    shortLabel: "VJ",
    markerColor: "#F59E0B",
  },
  Sweeper: {
    badgeClass: "bg-sky-500/15 text-sky-300 border-sky-500/40",
    shortLabel: "SW",
    markerColor: "#38BDF8",
  },
  "Safety Officer": {
    badgeClass: "bg-emerald-500/15 text-emerald-300 border-emerald-500/40",
    shortLabel: "SO",
    markerColor: "#10B981",
  },
  Bendahara: {
    badgeClass: "bg-violet-500/15 text-violet-300 border-violet-500/40",
    shortLabel: "BD",
    markerColor: "#8B5CF6",
  },
  Member: {
    badgeClass: "bg-zinc-700/40 text-zinc-200 border-zinc-600/60",
    shortLabel: "MB",
    markerColor: "#A1A1AA",
  },
};

export const STATUS_META: Record<
  TourStatus,
  { label: string; badgeClass: string }
> = {
  upcoming: {
    label: "Mendatang",
    badgeClass: "bg-orange-500/15 text-orange-300 border-orange-500/40",
  },
  ongoing: {
    label: "Berjalan",
    badgeClass: "bg-emerald-500/15 text-emerald-300 border-emerald-500/40",
  },
  completed: {
    label: "Selesai",
    badgeClass: "bg-zinc-700/40 text-zinc-300 border-zinc-600/60",
  },
};

export function formatRupiah(amount: number): string {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(amount);
}

export function formatDateTimeID(input: string | Date): string {
  try {
    const date = input instanceof Date ? input : new Date(input);
    if (Number.isNaN(date.getTime())) return "-";
    return new Intl.DateTimeFormat("id-ID", {
      weekday: "short",
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(date);
  } catch {
    return "-";
  }
}

export function formatRelativeTime(input: string | Date): string {
  try {
    const date = input instanceof Date ? input : new Date(input);
    if (Number.isNaN(date.getTime())) return "baru saja";
    const diffSec = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
  if (diffSec < 10) return "baru saja";
  if (diffSec < 60) return `${diffSec} dtk lalu`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} mnt lalu`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr} jam lalu`;
  return formatDateTimeID(date);
  } catch {
    return "-";
  }
}

export const ARRIVAL_RADIUS_METERS = 150;

export function calculateDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}
