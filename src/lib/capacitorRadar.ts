interface CapacitorBackgroundLocation {
  latitude: number;
  longitude: number;
  accuracy?: number;
  time?: number;
}

interface BackgroundGeolocationPluginLike {
  addWatcher: (
    options: {
      backgroundMessage?: string;
      backgroundTitle?: string;
      requestPermissions?: boolean;
      stale?: boolean;
      distanceFilter?: number;
    },
    callback: (
      location?: CapacitorBackgroundLocation,
      error?: { code?: string; message?: string }
    ) => void
  ) => Promise<string>;
  removeWatcher: (options: { id: string }) => Promise<void>;
  openSettings?: () => Promise<void>;
}

export interface NativeRadarPermissionStatus {
  fineLocation: boolean;
  backgroundLocation: boolean;
  notifications: boolean;
  locationEnabled?: boolean;
  ignoringBatteryOptimizations: boolean;
  canScheduleExactAlarms?: boolean;
  canInstallPackages?: boolean;
  serviceRunning: boolean;
  stoppedManually?: boolean;
  notificationTapped?: boolean;
  sdkInt?: number;
  versionCode?: number;
  versionName?: string;
}

export interface NativeLocationFix {
  available?: boolean;
  lat?: number;
  lng?: number;
  accuracy?: number;
  updatedAt?: number;
  provider?: string;
  reason?: string;
}

export interface RadarDiagnosticLogsResult {
  logs: string[];
  lastSuccessAt?: number;
  lastError?: string;
  serviceRunning?: boolean;
}

export interface NativeRadarPluginLike {
  startTracking: (options: {
    trackingToken: string;
    serverUrl: string;
    lat?: number;
    lng?: number;
    accuracy?: number;
  }) => Promise<NativeRadarPermissionStatus & { started?: boolean; reason?: string }>;
  stopTracking: (options?: { manual?: boolean }) => Promise<{ stopped?: boolean }>;
  syncCoordinates?: (options: {
    lat: number;
    lng: number;
    accuracy?: number;
  }) => Promise<{ synced?: boolean }>;
  getCurrentLocation?: () => Promise<NativeLocationFix>;
  getPermissionStatus: () => Promise<NativeRadarPermissionStatus>;
  requestWhenInUseLocationPermission?: () => Promise<NativeRadarPermissionStatus>;
  requestBackgroundLocationPermission?: () => Promise<NativeRadarPermissionStatus>;
  requestAllPermissions: () => Promise<NativeRadarPermissionStatus>;
  requestEnableLocation?: () => Promise<NativeRadarPermissionStatus>;
  requestExactAlarmPermission?: () => Promise<NativeRadarPermissionStatus>;
  requestBatteryOptimization: () => Promise<NativeRadarPermissionStatus>;
  openAppLocationSettings: () => Promise<NativeRadarPermissionStatus>;
  getDiagnosticLogs?: () => Promise<RadarDiagnosticLogsResult>;
  clearDiagnosticLogs?: () => Promise<{ cleared?: boolean }>;
  installApkUpdate?: (options: { downloadUrl: string }) => Promise<{
    started?: boolean;
    needsInstallPermission?: boolean;
    installedPromptShown?: boolean;
    alreadyDownloading?: boolean;
  }>;
  addListener?: (
    eventName: string,
    listenerFunc: (data: {
      progress?: number;
      status?: string;
      message?: string;
      lat?: number;
      lng?: number;
      accuracy?: number;
      updatedAt?: number;
      provider?: string;
    }) => void
  ) =>
    | Promise<{ remove: () => Promise<void> | void }>
    | { remove: () => Promise<void> | void };
}

interface CapacitorWindow extends Window {
  Capacitor?: {
    isNativePlatform?: () => boolean;
    getPlatform?: () => string;
    Plugins?: {
      BackgroundGeolocation?: BackgroundGeolocationPluginLike;
      NativeRadar?: NativeRadarPluginLike;
    };
  };
}

export function isCapacitorAndroid(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const cap = (window as CapacitorWindow).Capacitor;
    if (!cap?.isNativePlatform?.()) return false;
    return (
      cap.getPlatform?.() === "android" ||
      Boolean(cap.Plugins?.NativeRadar) ||
      Boolean(cap.Plugins?.BackgroundGeolocation)
    );
  } catch {
    return false;
  }
}

export function getCapacitorBackgroundPlugin():
  | BackgroundGeolocationPluginLike
  | null {
  if (typeof window === "undefined") return null;
  try {
    const cap = (window as CapacitorWindow).Capacitor;
    return cap?.Plugins?.BackgroundGeolocation ?? null;
  } catch {
    return null;
  }
}

export function getNativeRadarPlugin(): NativeRadarPluginLike | null {
  if (typeof window === "undefined") return null;
  try {
    const cap = (window as CapacitorWindow).Capacitor;
    return cap?.Plugins?.NativeRadar ?? null;
  } catch {
    return null;
  }
}

export interface GpsFixSample {
  lat: number;
  lng: number;
  accuracy: number;
  updatedAt: number;
  source?: "native" | "browser";
  speedMps?: number;
  heading?: number | null;
}

export function computeGpsBearingDeg(
  prev: GpsFixSample | null,
  nextLat: number,
  nextLng: number,
  reportedHeading?: number | null
): number | null {
  if (
    typeof reportedHeading === "number" &&
    Number.isFinite(reportedHeading) &&
    reportedHeading >= 0 &&
    reportedHeading <= 360
  ) {
    return Math.round(reportedHeading) % 360;
  }
  if (!prev) return null;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const toDeg = (rad: number) => (rad * 180) / Math.PI;
  const R = 6371000;
  const dLat = toRad(nextLat - prev.lat);
  const dLng = toRad(nextLng - prev.lng);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(prev.lat)) *
      Math.cos(toRad(nextLat)) *
      Math.sin(dLng / 2) ** 2;
  const distM = 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  if (!Number.isFinite(distM) || distM < 2.5) {
    return typeof prev.heading === "number" ? prev.heading : null;
  }
  const phi1 = toRad(prev.lat);
  const phi2 = toRad(nextLat);
  const y = Math.sin(dLng) * Math.cos(phi2);
  const x =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLng);
  return Math.round((toDeg(Math.atan2(y, x)) + 360) % 360);
}

export function computeGpsSpeedMps(
  prev: GpsFixSample | null,
  nextLat: number,
  nextLng: number,
  nowMs = Date.now(),
  reportedSpeedMps?: number | null
): number {
  if (
    typeof reportedSpeedMps === "number" &&
    Number.isFinite(reportedSpeedMps) &&
    reportedSpeedMps >= 0
  ) {
    return reportedSpeedMps;
  }
  if (!prev) return 0;
  const dtMs = nowMs - prev.updatedAt;
  if (dtMs <= 400 || dtMs > 120_000) return prev.speedMps ?? 0;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371000;
  const dLat = toRad(nextLat - prev.lat);
  const dLng = toRad(nextLng - prev.lng);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(prev.lat)) *
      Math.cos(toRad(nextLat)) *
      Math.sin(dLng / 2) ** 2;
  const distM = 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  if (!Number.isFinite(distM) || distM < 1.5) return 0;
  return distM / (dtMs / 1000);
}

/**
 * Interval adaptif sesuai kecepatan:
 * - > 15 km/jam: 2 detik
 * - < 3 km/jam (berhenti): 3 detik
 * - 3–15 km/jam: 2.5 detik
 */
export function getAdaptiveRadarIntervalMs(speedMps?: number | null): number {
  const safeMps =
    typeof speedMps === "number" && Number.isFinite(speedMps) && speedMps >= 0
      ? speedMps
      : 0;
  const speedKmh = safeMps * 3.6;
  if (speedKmh > 15) return 2000;
  return 3000;
}

const LOCAL_RADAR_LOG_KEY = "ludo_radar_diag_logs_v1";
const LOCAL_OFFLINE_QUEUE_KEY = "ludo_radar_offline_queue_v1";
export const RECONNECT_BACKOFF_MS = [3000, 6000, 15000, 30000] as const;

export interface OfflineGpsPoint {
  lat: number;
  lng: number;
  ts: number;
}

export function enqueueOfflineWebPoint(lat: number, lng: number, ts = Date.now()): number {
  if (typeof window === "undefined" || !isValidGpsPoint(lat, lng)) return 0;
  try {
    const raw = window.localStorage.getItem(LOCAL_OFFLINE_QUEUE_KEY);
    const list = raw ? (JSON.parse(raw) as OfflineGpsPoint[]) : [];
    const safeList = Array.isArray(list) ? list : [];
    const rLat = Number(lat.toFixed(6));
    const rLng = Number(lng.toFixed(6));
    const last = safeList[safeList.length - 1];
    if (
      last &&
      Math.abs(last.lat - rLat) < 0.00004 &&
      Math.abs(last.lng - rLng) < 0.00004 &&
      Math.abs(ts - last.ts) < 10_000
    ) {
      return safeList.length;
    }
    safeList.push({ lat: rLat, lng: rLng, ts });
    const trimmed = safeList.slice(-300);
    window.localStorage.setItem(LOCAL_OFFLINE_QUEUE_KEY, JSON.stringify(trimmed));
    return trimmed.length;
  } catch {
    return 0;
  }
}

export function getOfflineWebQueue(): OfflineGpsPoint[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(LOCAL_OFFLINE_QUEUE_KEY);
    const list = raw ? (JSON.parse(raw) as OfflineGpsPoint[]) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export function shiftOfflineWebQueue(count: number): void {
  if (typeof window === "undefined" || count <= 0) return;
  try {
    const list = getOfflineWebQueue();
    const remaining = list.slice(count);
    window.localStorage.setItem(LOCAL_OFFLINE_QUEUE_KEY, JSON.stringify(remaining));
  } catch {
    // Abaikan
  }
}

export function appendLocalRadarDiagLog(level: "INFO" | "WARN" | "ERR" | "OK", message: string): void {
  if (typeof window === "undefined") return;
  try {
    const raw = window.localStorage.getItem(LOCAL_RADAR_LOG_KEY);
    const list = raw ? (JSON.parse(raw) as string[]) : [];
    const safeList = Array.isArray(list) ? list : [];
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, "0");
    const ts = `${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
    safeList.push(`${ts} [${level}] ${message}`);
    window.localStorage.setItem(LOCAL_RADAR_LOG_KEY, JSON.stringify(safeList.slice(-40)));
  } catch {
    // Abaikan jika storage penuh
  }
}

export function getLocalRadarDiagLogs(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(LOCAL_RADAR_LOG_KEY);
    const list = raw ? (JSON.parse(raw) as string[]) : [];
    return Array.isArray(list) ? [...list].reverse() : [];
  } catch {
    return [];
  }
}

export function clearLocalRadarDiagLogs(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(LOCAL_RADAR_LOG_KEY);
  } catch {
    // Abaikan
  }
}

export function isValidGpsPoint(lat: unknown, lng: unknown): boolean {
  if (typeof lat !== "number" || typeof lng !== "number") return false;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return false;
  return !(Math.abs(lat) < 0.00001 && Math.abs(lng) < 0.00001);
}

/**
 * Menolak koordinat BTS/jaringan kasar yang dapat membuat posisi rider melompat ratusan meter
 * namun tetap menerima pembaruan GPS bergerak secara kontinu tiap ~1 detik.
 */
export function shouldAcceptGpsFix(
  prev: GpsFixSample | null,
  nextAccuracyRaw: number | null | undefined,
  nowMs = Date.now(),
  options?: {
    source?: "native" | "browser";
    isNativeApk?: boolean;
    watchElapsedMs?: number;
  }
): boolean {
  const nextAcc =
    typeof nextAccuracyRaw === "number" && Number.isFinite(nextAccuracyRaw) && nextAccuracyRaw > 0
      ? nextAccuracyRaw
      : 999;

  const source = options?.source ?? "browser";
  const isNativeApk = Boolean(options?.isNativeApk);
  const watchElapsedMs = options?.watchElapsedMs ?? 10_000;

  if (isNativeApk && nextAcc > 150) {
    return false;
  }

  if (!prev) {
    // Saat awal buka di browser HP, tunggu sebentar (6 detik) agar fix GPS asli masuk sebelum menerima fix BTS > 200m
    if (source === "browser" && nextAcc > 200 && watchElapsedMs < 6000) {
      return false;
    }
    return nextAcc <= 800;
  }

  const ageMs = Math.max(0, nowMs - prev.updatedAt);
  const prevFreshAndSharp = ageMs <= 90_000 && prev.accuracy <= 45;

  if (prevFreshAndSharp && nextAcc > 80) {
    return false;
  }
  if (nextAcc > 200 && prev.accuracy <= 150 && ageMs <= 180_000) {
    return false;
  }

  // Jika native GPS baru saja mengirim fix (<= 3.5 detik), utamakan native; jika native jeda/diam > 3.5 detik, terima fix browser agar radar tetap responsif
  if (prev.source === "native" && source === "browser" && ageMs <= 3_500) {
    return nextAcc <= 35 && nextAcc + 5 < prev.accuracy;
  }

  if (nextAcc <= prev.accuracy + 15) {
    return true;
  }
  if (nextAcc <= 80 && ageMs >= 800) {
    return true;
  }
  return ageMs > 20_000 && nextAcc <= 150;
}
