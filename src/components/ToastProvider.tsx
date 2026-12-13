"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from "lucide-react";
import { clearAllCache } from "@/lib/cache";
import { getCapacitorBackgroundPlugin } from "@/lib/capacitorRadar";

export interface AuthUser {
  id: number;
  name: string;
  username?: string | null;
  email: string;
  motor_type: string;
  phone: string;
  role?: string;
  tracking_token?: string | null;
  avatar_url?: string | null;
  created_at?: string;
}

type ToastVariant = "success" | "error" | "info" | "warning";

interface ToastItem {
  id: string;
  message: string;
  variant: ToastVariant;
}

interface ConfirmOptions {
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}

interface WakeLockSentinelLike {
  released: boolean;
  release: () => Promise<void>;
  addEventListener?: (type: string, listener: () => void) => void;
}

interface AppContextValue {
  user: AuthUser | null;
  authLoading: boolean;
  setUser: React.Dispatch<React.SetStateAction<AuthUser | null>>;
  refreshUser: () => Promise<AuthUser | null>;
  logout: () => Promise<void>;
  showToast: (message: string, variant?: ToastVariant) => void;
  confirmAction: (options: ConfirmOptions) => Promise<boolean>;
  radarAlwaysOn: boolean;
  setRadarAlwaysOn: (enabled: boolean) => void;
  radarGpsState: string;
  lastHeartbeatAt: string | null;
  wakeLockActive: boolean;
  toggleWakeLock: () => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);
const RADAR_STORAGE_KEY = "ludo_radar_always_on";

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(true);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [confirmState, setConfirmState] = useState<{
    options: ConfirmOptions;
    resolve: (ok: boolean) => void;
  } | null>(null);

  // Global Continuous Radar state (berjalan di seluruh halaman saat aplikasi terbuka)
  const [radarAlwaysOn, setRadarAlwaysOnState] = useState<boolean>(true);
  const [radarGpsState, setRadarGpsState] = useState<string>("Siap");
  const [lastHeartbeatAt, setLastHeartbeatAt] = useState<string | null>(null);
  const [wakeLockActive, setWakeLockActive] = useState<boolean>(false);

  const lastSentAtRef = useRef<number>(0);
  const latestCoordsRef = useRef<{ lat: number; lng: number } | null>(null);
  const wakeLockRef = useRef<WakeLockSentinelLike | null>(null);

  const showToast = useCallback((message: string, variant: ToastVariant = "info") => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { id, message, variant }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 4000);
  }, []);

  const refreshUser = useCallback(async (): Promise<AuthUser | null> => {
    try {
      const res = await fetch("/api/auth/me", { cache: "no-store" });
      if (!res.ok) {
        setUser(null);
        return null;
      }
      const data = await res.json();
      const nextUser = (data?.user as AuthUser | null) ?? null;
      setUser(nextUser);
      return nextUser;
    } catch {
      setUser(null);
      return null;
    } finally {
      setAuthLoading(false);
    }
  }, []);

  const logout = useCallback(async () => {
    try {
      await fetch("/api/auth/logout", { method: "POST" });
      clearAllCache();
      setUser(null);
      showToast("Berhasil keluar dari akun.", "info");
    } catch {
      showToast("Gagal keluar dari sesi.", "error");
    }
  }, [showToast]);

  const confirmAction = useCallback((options: ConfirmOptions) => {
    return new Promise<boolean>((resolve) => {
      setConfirmState({ options, resolve });
    });
  }, []);

  const setRadarAlwaysOn = useCallback((enabled: boolean) => {
    setRadarAlwaysOnState(enabled);
    if (typeof window !== "undefined") {
      window.localStorage.setItem(RADAR_STORAGE_KEY, enabled ? "1" : "0");
    }
  }, []);

  const toggleWakeLock = useCallback(async () => {
    if (typeof navigator === "undefined" || !("wakeLock" in navigator)) {
      showToast(
        "Browser ini belum mendukung fitur cegah layar mati (Wake Lock).",
        "warning"
      );
      return;
    }

    if (wakeLockRef.current && !wakeLockRef.current.released) {
      await wakeLockRef.current.release();
      wakeLockRef.current = null;
      setWakeLockActive(false);
      showToast("Mode jaga layar menyala dimatikan.", "info");
      return;
    }

    try {
      const navWithWakeLock = navigator as Navigator & {
        wakeLock: { request: (type: "screen") => Promise<WakeLockSentinelLike> };
      };
      const sentinel = await navWithWakeLock.wakeLock.request("screen");
      wakeLockRef.current = sentinel;
      setWakeLockActive(true);
      sentinel.addEventListener?.("release", () => {
        setWakeLockActive(false);
      });
      showToast(
        "Layar dijaga tetap menyala agar GPS terus aktif di jalan!",
        "success"
      );
    } catch {
      showToast("Gagal mengaktifkan pengunci layar tetap nyala.", "warning");
    }
  }, [showToast]);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const saved = window.localStorage.getItem(RADAR_STORAGE_KEY);
      if (saved === "0") {
        setRadarAlwaysOnState(false);
      }
    }
    void refreshUser();
  }, [refreshUser]);

  // Registrasi Service Worker PWA
  useEffect(() => {
    if (typeof window !== "undefined" && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    }
  }, []);

  // Presence ping ringan agar Admin tahu member sedang membuka aplikasi
  useEffect(() => {
    if (!user) return;
    const pingPresence = () => {
      const isTourMapPath =
        typeof window !== "undefined" &&
        window.location.pathname.startsWith("/tours/");
      fetch("/api/presence", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ map_open: isTourMapPath }),
      }).catch(() => undefined);
    };

    pingPresence();
    const timer = setInterval(pingPresence, 20000);
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        pingPresence();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [user]);

  // Pelacak Lokasi Global: Native Background Geolocation di Android APK, atau Web Geolocation di browser
  useEffect(() => {
    if (!user || !radarAlwaysOn) {
      setRadarGpsState(user ? "Dijeda" : "Login dulu");
      return;
    }
    if (typeof window === "undefined") return;

    const sendHeartbeat = async (lat: number, lng: number) => {
      const nowMs = Date.now();
      if (nowMs - lastSentAtRef.current < 2000) return;
      lastSentAtRef.current = nowMs;
      try {
        const isTourMapPath = window.location.pathname.startsWith("/tours/");
        const res = await fetch("/api/radar/heartbeat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            lat,
            lng,
            map_open: isTourMapPath,
            tracking_token: user.tracking_token ?? undefined,
          }),
        });
        if (res.ok) {
          setLastHeartbeatAt(new Date().toISOString());
          setRadarGpsState("Aktif");
        }
      } catch {
        // Abaikan kegagalan sementara
      }
    };

    const bgPlugin = getCapacitorBackgroundPlugin();
    if (bgPlugin) {
      let watcherId: string | null = null;
      let cancelled = false;

      bgPlugin
        .addWatcher(
          {
            backgroundTitle: "Ludo Touring Radar Aktif",
            backgroundMessage:
              "Posisi rombongan terus dikirim meski layar HP mati.",
            requestPermissions: true,
            stale: false,
            distanceFilter: 0,
          },
          (location, error) => {
            if (cancelled) return;
            if (error) {
              setRadarGpsState(
                error.code === "NOT_AUTHORIZED"
                  ? "Izin GPS ditolak"
                  : "Mencari sinyal"
              );
              return;
            }
            if (location) {
              const lat = Number(location.latitude.toFixed(6));
              const lng = Number(location.longitude.toFixed(6));
              latestCoordsRef.current = { lat, lng };
              setRadarGpsState("Background APK");
              void sendHeartbeat(lat, lng);
            }
          }
        )
        .then((id) => {
          if (cancelled) {
            void bgPlugin.removeWatcher({ id });
          } else {
            watcherId = id;
          }
        })
        .catch(() => {
          setRadarGpsState("Gagal Background GPS");
        });

      const apkPeriodicTimer = setInterval(() => {
        if (latestCoordsRef.current) {
          void sendHeartbeat(
            latestCoordsRef.current.lat,
            latestCoordsRef.current.lng
          );
        }
      }, 2000);

      return () => {
        cancelled = true;
        clearInterval(apkPeriodicTimer);
        if (watcherId) {
          void bgPlugin.removeWatcher({ id: watcherId });
        }
      };
    }

    if (!("geolocation" in navigator)) {
      setRadarGpsState("GPS tidak didukung");
      return;
    }

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        latestCoordsRef.current = { lat, lng };
        setRadarGpsState("Aktif");
        void sendHeartbeat(lat, lng);
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          setRadarGpsState("Izin GPS ditolak");
        } else {
          setRadarGpsState("Mencari sinyal");
        }
      },
      { enableHighAccuracy: true, maximumAge: 2000, timeout: 10000 }
    );

    const periodicTimer = setInterval(() => {
      if (latestCoordsRef.current) {
        void sendHeartbeat(
          latestCoordsRef.current.lat,
          latestCoordsRef.current.lng
        );
      }
    }, 2000);

    return () => {
      navigator.geolocation.clearWatch(watchId);
      clearInterval(periodicTimer);
    };
  }, [user, radarAlwaysOn]);

  const value = useMemo<AppContextValue>(
    () => ({
      user,
      authLoading,
      setUser,
      refreshUser,
      logout,
      showToast,
      confirmAction,
      radarAlwaysOn,
      setRadarAlwaysOn,
      radarGpsState,
      lastHeartbeatAt,
      wakeLockActive,
      toggleWakeLock,
    }),
    [
      user,
      authLoading,
      refreshUser,
      logout,
      showToast,
      confirmAction,
      radarAlwaysOn,
      setRadarAlwaysOn,
      radarGpsState,
      lastHeartbeatAt,
      wakeLockActive,
      toggleWakeLock,
    ]
  );

  const handleConfirmClose = (result: boolean) => {
    if (confirmState) {
      confirmState.resolve(result);
      setConfirmState(null);
    }
  };

  return (
    <AppContext.Provider value={value}>
      {children}

      {/* Custom Toast Stack */}
      <div
        aria-live="polite"
        className="pointer-events-none fixed right-4 top-16 z-[100] flex w-[calc(100%-2rem)] max-w-sm flex-col gap-2"
      >
        {toasts.map((toast) => {
          const iconMap = {
            success: <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />,
            error: <XCircle className="h-4 w-4 shrink-0 text-red-400" />,
            warning: <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />,
            info: <Info className="h-4 w-4 shrink-0 text-orange-400" />,
          };
          const borderMap = {
            success: "border-emerald-500/40 bg-obsidian-900/95",
            error: "border-red-500/50 bg-obsidian-900/95",
            warning: "border-amber-500/40 bg-obsidian-900/95",
            info: "border-orange-500/40 bg-obsidian-900/95",
          };

          return (
            <div
              key={toast.id}
              className={`pointer-events-auto flex items-start gap-2.5 rounded-xl border px-3.5 py-3 text-sm text-zinc-100 shadow-2xl backdrop-blur-md transition-all duration-200 ${borderMap[toast.variant]}`}
            >
              <div className="mt-0.5">{iconMap[toast.variant]}</div>
              <p className="flex-1 leading-snug">{toast.message}</p>
              <button
                type="button"
                onClick={() =>
                  setToasts((prev) => prev.filter((item) => item.id !== toast.id))
                }
                className="rounded p-0.5 text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-100"
                aria-label="Tutup notifikasi"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          );
        })}
      </div>

      {/* Custom Confirm Modal */}
      {confirmState && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[110] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
        >
          <div className="w-full max-w-md rounded-2xl border border-zinc-800 bg-obsidian-900 p-5 shadow-2xl">
            <h3 className="text-base font-bold text-zinc-100">
              {confirmState.options.title}
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-zinc-400">
              {confirmState.options.description}
            </p>
            <div className="mt-5 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => handleConfirmClose(false)}
                className="rounded-xl border border-zinc-700 bg-obsidian-800 px-4 py-2 text-sm font-medium text-zinc-200 transition hover:bg-zinc-800"
              >
                {confirmState.options.cancelLabel ?? "Batal"}
              </button>
              <button
                type="button"
                onClick={() => handleConfirmClose(true)}
                className={`rounded-xl px-4 py-2 text-sm font-semibold text-white transition ${
                  confirmState.options.danger
                    ? "bg-red-600 hover:bg-red-500"
                    : "bg-orange-600 hover:bg-orange-500"
                }`}
              >
                {confirmState.options.confirmLabel ?? "Ya, Lanjutkan"}
              </button>
            </div>
          </div>
        </div>
      )}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error("useApp harus digunakan di dalam AppProvider.");
  }
  return ctx;
}
