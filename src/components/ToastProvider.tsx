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
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Info,
  RefreshCw,
  ShieldCheck,
  X,
  XCircle,
} from "lucide-react";
import { clearAllCache } from "@/lib/cache";
import {
  getCapacitorBackgroundPlugin,
  getNativeRadarPlugin,
  isCapacitorAndroid,
  type NativeRadarPermissionStatus,
} from "@/lib/capacitorRadar";

export interface AuthUser {
  id: number;
  name: string;
  username?: string | null;
  email: string;
  motor_type: string;
  plate_number?: string | null;
  phone: string;
  role?: string;
  default_tandem_mode?: string;
  default_tandem_user_id?: number | null;
  default_tandem_name?: string | null;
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
  apkPermissions: NativeRadarPermissionStatus | null;
  refreshApkPermissions: () => Promise<NativeRadarPermissionStatus | null>;
  requestApkBackgroundPermission: () => Promise<void>;
  requestApkBatteryUnrestricted: () => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);
const RADAR_STORAGE_KEY = "ludo_radar_always_on";
const USER_CACHE_KEY = "ludo_auth_user_v1";

export function AppProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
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
  const [apkPermissions, setApkPermissions] =
    useState<NativeRadarPermissionStatus | null>(null);
  const [showApkPrompt, setShowApkPrompt] = useState<boolean>(false);
  const [apkUpdateRequired, setApkUpdateRequired] = useState<{
    installedVersion: string;
    latestVersionName: string;
    downloadUrl: string;
    releaseNotes: string;
    canSelfUpdate: boolean;
    mandatory: boolean;
  } | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState<boolean>(false);
  const [apkUpdateProgress, setApkUpdateProgress] = useState<number | null>(null);
  const [apkUpdateState, setApkUpdateState] = useState<
    "idle" | "downloading" | "installing" | "needs_permission" | "error"
  >("idle");
  const [apkUpdateError, setApkUpdateError] = useState<string | null>(null);

  const lastSentAtRef = useRef<number>(0);
  const latestCoordsRef = useRef<{ lat: number; lng: number } | null>(null);
  const wakeLockRef = useRef<WakeLockSentinelLike | null>(null);
  const apkPromptDismissedRef = useRef<boolean>(false);
  const autoUpdateTriggeredRef = useRef<boolean>(false);

  const runInAppUpdate = useCallback(async (downloadUrl: string) => {
    const nativeRadar = getNativeRadarPlugin();
    if (!nativeRadar?.installApkUpdate) return false;

    setApkUpdateState("downloading");
    setApkUpdateProgress(0);
    setApkUpdateError(null);

    try {
      const res = await nativeRadar.installApkUpdate({ downloadUrl });
      if (res?.needsInstallPermission) {
        setApkUpdateState("needs_permission");
        setApkUpdateProgress(null);
        return false;
      }
      if (res?.installedPromptShown) {
        setApkUpdateState("installing");
        setApkUpdateProgress(100);
      }
      return true;
    } catch (err) {
      setApkUpdateState("error");
      setApkUpdateProgress(null);
      setApkUpdateError(
        err instanceof Error ? err.message : "Gagal mengunduh pembaruan."
      );
      return false;
    }
  }, []);

  const checkApkVersion = useCallback(async () => {
    if (typeof window === "undefined" || !isCapacitorAndroid()) return;
    setCheckingUpdate(true);
    try {
      const res = await fetch("/api/app-version", { cache: "no-store" });
      if (!res.ok) return;
      const latest = await res.json();
      const nativeRadar = getNativeRadarPlugin();
      let installedCode = 0;
      let installedName = "Versi Lama";
      if (nativeRadar) {
        try {
          const st = await nativeRadar.getPermissionStatus();
          if (typeof st.versionCode === "number" && st.versionCode > 0) {
            installedCode = st.versionCode;
            installedName = st.versionName
              ? `v${st.versionName}`
              : `Build ${st.versionCode}`;
          }
        } catch {
          // APK lama belum mengembalikan versionCode
        }
      }

      const canSelfUpdate = Boolean(nativeRadar?.installApkUpdate);
      const needsMandatory = installedCode < Number(latest?.minVersionCode ?? 0);
      const hasNewerVersion =
        canSelfUpdate &&
        installedCode > 0 &&
        installedCode < Number(latest?.latestVersionCode ?? 0);

      if (needsMandatory || hasNewerVersion) {
        const downloadUrl = String(latest.downloadUrl ?? "");
        setApkUpdateRequired({
          installedVersion: installedName,
          latestVersionName: String(latest.latestVersionName ?? "Terbaru"),
          downloadUrl,
          releaseNotes: String(latest.releaseNotes ?? ""),
          canSelfUpdate,
          mandatory: needsMandatory,
        });
        if (
          needsMandatory &&
          canSelfUpdate &&
          !autoUpdateTriggeredRef.current &&
          downloadUrl
        ) {
          autoUpdateTriggeredRef.current = true;
          void runInAppUpdate(downloadUrl);
        }
      } else {
        setApkUpdateRequired(null);
      }
    } catch {
      // Abaikan gangguan jaringan sementara
    } finally {
      setCheckingUpdate(false);
    }
  }, [runInAppUpdate]);

  useEffect(() => {
    const nativeRadar = getNativeRadarPlugin();
    if (!nativeRadar || typeof nativeRadar.addListener !== "function") return;

    let listenerHandle: { remove: () => Promise<void> | void } | null = null;
    try {
      const maybeHandle = nativeRadar.addListener("apkDownloadProgress", (ev) => {
        if (typeof ev?.progress === "number") {
          setApkUpdateProgress(ev.progress);
        }
        if (ev?.status === "downloading") {
          setApkUpdateState("downloading");
        } else if (ev?.status === "installing") {
          setApkUpdateState("installing");
          setApkUpdateProgress(100);
        } else if (ev?.status === "error") {
          setApkUpdateState("error");
          if (ev?.message) setApkUpdateError(ev.message);
        }
      });

      void Promise.resolve(maybeHandle)
        .then((handle) => {
          listenerHandle = handle ?? null;
        })
        .catch(() => undefined);
    } catch {
      // Abaikan jika plugin belum mendukung addListener
    }

    return () => {
      try {
        void listenerHandle?.remove?.();
      } catch {
        // Abaikan
      }
    };
  }, []);

  useEffect(() => {
    if (
      !apkUpdateRequired?.canSelfUpdate ||
      apkUpdateState !== "needs_permission"
    ) {
      return;
    }
    const onVisibleResume = () => {
      if (document.visibilityState === "visible") {
        void runInAppUpdate(apkUpdateRequired.downloadUrl);
      }
    };
    document.addEventListener("visibilitychange", onVisibleResume);
    return () => document.removeEventListener("visibilitychange", onVisibleResume);
  }, [apkUpdateRequired, apkUpdateState, runInAppUpdate]);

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
        if (typeof window !== "undefined") {
          try {
            window.sessionStorage.removeItem(USER_CACHE_KEY);
          } catch {
            // Abaikan
          }
        }
        return null;
      }
      const data = await res.json();
      const nextUser = (data?.user as AuthUser | null) ?? null;
      setUser(nextUser);
      return nextUser;
    } catch {
      return null;
    } finally {
      setAuthLoading(false);
    }
  }, []);

  const logout = useCallback(async () => {
    try {
      try {
        await getNativeRadarPlugin()?.stopTracking();
      } catch {
        // Abaikan
      }
      await fetch("/api/auth/logout", { method: "POST" });
      clearAllCache();
      if (typeof window !== "undefined") {
        try {
          window.sessionStorage.removeItem(USER_CACHE_KEY);
        } catch {
          // Abaikan
        }
      }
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
      try {
        window.localStorage.setItem(RADAR_STORAGE_KEY, enabled ? "1" : "0");
      } catch {
        // Abaikan jika storage dibatasi
      }
    }
  }, []);

  const refreshApkPermissions = useCallback(async () => {
    const nativeRadar = getNativeRadarPlugin();
    if (!nativeRadar) return null;
    try {
      const status = await nativeRadar.getPermissionStatus();
      setApkPermissions(status);
      return status;
    } catch {
      return null;
    }
  }, []);

  const requestApkBackgroundPermission = useCallback(async () => {
    const nativeRadar = getNativeRadarPlugin();
    if (!nativeRadar) return;
    try {
      let status = await nativeRadar.requestAllPermissions();
      setApkPermissions(status);
      if (!status.backgroundLocation) {
        showToast(
          "Pilih Izin -> Lokasi -> 'Izinkan sepanjang waktu' agar GPS tetap aktif saat layar mati.",
          "info"
        );
        await nativeRadar.openAppLocationSettings();
        status = await nativeRadar.getPermissionStatus();
        setApkPermissions(status);
      }
      if (status.fineLocation && user?.tracking_token && radarAlwaysOn) {
        await nativeRadar.startTracking({
          trackingToken: user.tracking_token,
          serverUrl: window.location.origin,
        });
        setRadarGpsState("Background APK (Native)");
      }
      if (
        status.fineLocation &&
        status.backgroundLocation &&
        status.notifications &&
        status.ignoringBatteryOptimizations
      ) {
        setShowApkPrompt(false);
        showToast("Semua izin radar layar mati APK sudah aktif!", "success");
      }
    } catch {
      showToast("Gagal membuka pengaturan izin lokasi APK.", "error");
    }
  }, [radarAlwaysOn, showToast, user?.tracking_token]);

  const requestApkBatteryUnrestricted = useCallback(async () => {
    const nativeRadar = getNativeRadarPlugin();
    if (!nativeRadar) return;
    try {
      await nativeRadar.requestBatteryOptimization();
      setTimeout(() => {
        void refreshApkPermissions().then((st) => {
          if (
            st &&
            st.fineLocation &&
            st.backgroundLocation &&
            st.notifications &&
            st.ignoringBatteryOptimizations
          ) {
            setShowApkPrompt(false);
            showToast("Pembatasan baterai dimatikan! Radar siap jalan.", "success");
          }
        });
      }, 1200);
    } catch {
      showToast("Gagal membuka pengaturan baterai.", "error");
    }
  }, [refreshApkPermissions, showToast]);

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
      try {
        const saved = window.localStorage.getItem(RADAR_STORAGE_KEY);
        if (saved === "0") {
          setRadarAlwaysOnState(false);
        }
        const cachedUserRaw = window.sessionStorage.getItem(USER_CACHE_KEY);
        if (cachedUserRaw) {
          const cachedUser = JSON.parse(cachedUserRaw) as AuthUser;
          if (cachedUser && cachedUser.id) {
            setUser(cachedUser);
            setAuthLoading(false);
          }
        }
      } catch {
        // Abaikan jika storage dibatasi
      }
    }
    router.prefetch("/");
    router.prefetch("/profile");
    void refreshUser();
    void checkApkVersion();
  }, [refreshUser, checkApkVersion, router]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      if (user) {
        window.sessionStorage.setItem(USER_CACHE_KEY, JSON.stringify(user));
        if (user.role === "admin") {
          router.prefetch("/admin");
        }
      }
    } catch {
      // Abaikan
    }
  }, [user, router]);

  // Registrasi Service Worker PWA (hanya di browser biasa, tidak perlu di WebView APK)
  useEffect(() => {
    if (
      typeof window !== "undefined" &&
      "serviceWorker" in navigator &&
      !getNativeRadarPlugin()
    ) {
      try {
        navigator.serviceWorker.register("/sw.js").catch(() => undefined);
      } catch {
        // Abaikan
      }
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
      try {
        void getNativeRadarPlugin()?.stopTracking();
      } catch {
        // Abaikan
      }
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

    const nativeRadar = getNativeRadarPlugin();
    if (nativeRadar) {
      let stopped = false;

      const initNativeRadar = async () => {
        try {
          let token = user.tracking_token ?? "";
          if (!token) {
            const tokenRes = await fetch("/api/profile/tracking-token", {
              method: "POST",
            });
            if (tokenRes.ok) {
              const tokenJson = await tokenRes.json();
              if (tokenJson?.tracking_token) {
                token = String(tokenJson.tracking_token);
                setUser((prev) =>
                  prev ? { ...prev, tracking_token: token } : prev
                );
              }
            }
          }

          if (stopped) return;
          const status = await nativeRadar.getPermissionStatus();
          setApkPermissions(status);

          if (status.notificationTapped) {
            const wantStop = await confirmAction({
              title: "Akhiri Radar Touring?",
              description:
                "Tekan 'Akhiri Radar Touring' untuk menghentikan pelacakan GPS & peta di latar belakang.",
              confirmLabel: "Akhiri Radar Touring",
              cancelLabel: "Tetap Aktif",
              danger: true,
            });
            if (wantStop) {
              setRadarAlwaysOn(false);
              await nativeRadar.stopTracking();
              setRadarGpsState("Radar Diakhiri");
              return;
            }
          }

          if (status.stoppedManually) {
            setRadarAlwaysOn(false);
            setRadarGpsState("Radar Diakhiri");
            return;
          }

          const needsSetup =
            !status.fineLocation ||
            !status.backgroundLocation ||
            !status.notifications ||
            !status.ignoringBatteryOptimizations;

          if (needsSetup && !apkPromptDismissedRef.current) {
            setShowApkPrompt(true);
          }

          if (token && status.fineLocation) {
            await nativeRadar.startTracking({
              trackingToken: token,
              serverUrl: window.location.origin,
            });
            setRadarGpsState("Background APK (Native)");
          } else if (!status.fineLocation) {
            setRadarGpsState("Butuh Izin Lokasi APK");
          }
        } catch {
          // Fallback ke watcher di bawah
        }
      };

      void initNativeRadar();

      const syncOnVisible = () => {
        if (document.visibilityState === "visible") {
          void refreshApkPermissions().then(async (st) => {
            if (!st) return;
            if (st.notificationTapped) {
              const wantStop = await confirmAction({
                title: "Akhiri Radar Touring?",
                description:
                  "Tekan 'Akhiri Radar Touring' untuk menghentikan pelacakan GPS & peta di latar belakang.",
                confirmLabel: "Akhiri Radar Touring",
                cancelLabel: "Tetap Aktif",
                danger: true,
              });
              if (wantStop) {
                setRadarAlwaysOn(false);
                await nativeRadar.stopTracking();
                setRadarGpsState("Radar Diakhiri");
                return;
              }
            }
            if (st.stoppedManually) {
              setRadarAlwaysOn(false);
              setRadarGpsState("Radar Diakhiri");
              return;
            }
            if (st.fineLocation && !st.serviceRunning && radarAlwaysOn && user.tracking_token) {
              await nativeRadar.startTracking({
                trackingToken: user.tracking_token,
                serverUrl: window.location.origin,
              });
              setRadarGpsState("Background APK (Native)");
            }
          });
        }
      };
      document.addEventListener("visibilitychange", syncOnVisible);

      return () => {
        stopped = true;
        document.removeEventListener("visibilitychange", syncOnVisible);
      };
    }

    const bgPlugin = getCapacitorBackgroundPlugin();
    if (bgPlugin) {
      let watcherId: string | null = null;
      let cancelled = false;
      let retryTimer: ReturnType<typeof setTimeout> | null = null;

      const startWatcher = (attempt = 0) => {
        try {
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
              if (!cancelled && attempt < 2) {
                retryTimer = setTimeout(() => startWatcher(attempt + 1), 1500);
              } else {
                setRadarGpsState("Gagal Background GPS");
              }
            });
        } catch {
          setRadarGpsState("Gagal Background GPS");
        }
      };

      startWatcher(0);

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
        if (retryTimer) clearTimeout(retryTimer);
        clearInterval(apkPeriodicTimer);
        if (watcherId) {
          try {
            void bgPlugin.removeWatcher({ id: watcherId });
          } catch {
            // Abaikan
          }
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
  }, [user, radarAlwaysOn, confirmAction, refreshApkPermissions, setRadarAlwaysOn]);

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
      apkPermissions,
      refreshApkPermissions,
      requestApkBackgroundPermission,
      requestApkBatteryUnrestricted,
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
      apkPermissions,
      refreshApkPermissions,
      requestApkBackgroundPermission,
      requestApkBatteryUnrestricted,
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
      {/* Prompt Izin Background GPS & Baterai Khusus APK Android */}
      {showApkPrompt && apkPermissions && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[108] flex items-end justify-center bg-black/80 p-0 backdrop-blur-sm sm:items-center sm:p-4"
        >
          <div className="w-full max-w-md rounded-t-3xl border border-orange-500/40 bg-obsidian-900 p-5 shadow-2xl sm:rounded-3xl">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-orange-500/15 text-orange-400">
                  <ShieldCheck className="h-5 w-5" />
                </span>
                <div>
                  <h3 className="text-base font-extrabold text-white">
                    Aktifkan Radar Layar Mati
                  </h3>
                  <p className="text-xs text-zinc-400">
                    Agar lokasi Anda tetap online (hijau) meski layar HP dikunci
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  apkPromptDismissedRef.current = true;
                  setShowApkPrompt(false);
                }}
                className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-2.5">
              <div className="flex items-center justify-between rounded-2xl border border-zinc-800 bg-obsidian-950 p-3">
                <div>
                  <p className="text-xs font-bold text-white">
                    1. Lokasi Sepanjang Waktu &amp; Notifikasi
                  </p>
                  <p className="text-[11px] text-zinc-400">
                    {apkPermissions.backgroundLocation && apkPermissions.notifications
                      ? "Sudah diizinkan sepanjang waktu."
                      : "Wajib pilih 'Izinkan sepanjang waktu' agar GPS jalan di latar belakang."}
                  </p>
                </div>
                <span
                  className={`rounded-lg px-2 py-0.5 text-[10px] font-bold ${
                    apkPermissions.backgroundLocation && apkPermissions.notifications
                      ? "bg-emerald-500/20 text-emerald-300"
                      : "bg-red-500/20 text-red-300"
                  }`}
                >
                  {apkPermissions.backgroundLocation && apkPermissions.notifications
                    ? "AKTIF"
                    : "BELUM"}
                </span>
              </div>

              <div className="flex items-center justify-between rounded-2xl border border-zinc-800 bg-obsidian-950 p-3">
                <div>
                  <p className="text-xs font-bold text-white">
                    2. Matikan Pembatasan Baterai
                  </p>
                  <p className="text-[11px] text-zinc-400">
                    {apkPermissions.ignoringBatteryOptimizations
                      ? "Optimasi baterai sudah dimatikan."
                      : "Mencegah HP memutus internet radar saat layar mati."}
                  </p>
                </div>
                <span
                  className={`rounded-lg px-2 py-0.5 text-[10px] font-bold ${
                    apkPermissions.ignoringBatteryOptimizations
                      ? "bg-emerald-500/20 text-emerald-300"
                      : "bg-red-500/20 text-red-300"
                  }`}
                >
                  {apkPermissions.ignoringBatteryOptimizations
                    ? "AKTIF"
                    : "BELUM"}
                </span>
              </div>
            </div>

            <div className="mt-4 space-y-2">
              {(!apkPermissions.backgroundLocation ||
                !apkPermissions.notifications ||
                !apkPermissions.fineLocation) && (
                <button
                  type="button"
                  onClick={() => void requestApkBackgroundPermission()}
                  className="w-full rounded-xl bg-gradient-to-r from-orange-500 to-red-600 px-4 py-2.5 text-xs font-extrabold text-white shadow-glow"
                >
                  Izinkan Lokasi Sepanjang Waktu
                </button>
              )}

              {!apkPermissions.ignoringBatteryOptimizations && (
                <button
                  type="button"
                  onClick={() => void requestApkBatteryUnrestricted()}
                  className="w-full rounded-xl border border-emerald-500/50 bg-emerald-600/90 px-4 py-2.5 text-xs font-extrabold text-white"
                >
                  Matikan Pembatasan Baterai
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  apkPromptDismissedRef.current = true;
                  setShowApkPrompt(false);
                }}
                className="w-full rounded-xl border border-zinc-700 bg-obsidian-800 px-4 py-2 text-xs font-semibold text-zinc-300"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Layar Update Otomatis APK langsung di dalam aplikasi */}
      {apkUpdateRequired && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[99999] flex items-center justify-center bg-obsidian-950/95 p-5"
        >
          <div className="relative w-full max-w-md rounded-3xl border border-orange-500/50 bg-obsidian-900 p-6 text-center shadow-2xl">
            {!apkUpdateRequired.mandatory && (
              <button
                type="button"
                aria-label="Tutup pembaruan"
                onClick={() => setApkUpdateRequired(null)}
                className="absolute right-4 top-4 rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            )}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/icons/icon-192.png"
              alt="Ludo Touring"
              className="mx-auto h-20 w-20 rounded-2xl border border-zinc-700 object-cover shadow-glow"
            />
            <span className="mt-4 inline-block rounded-full border border-orange-500/40 bg-orange-500/15 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-orange-300">
              Update Aplikasi Tersedia
            </span>
            <h2 className="mt-2.5 text-xl font-extrabold text-white">
              Pembaruan Ludo Touring
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-zinc-300">
              Versi terpasang: <strong>{apkUpdateRequired.installedVersion}</strong>{" "}
              &rarr; Versi terbaru:{" "}
              <strong className="text-emerald-400">
                v{apkUpdateRequired.latestVersionName}
              </strong>
            </p>
            <p className="mt-2.5 rounded-2xl border border-zinc-800 bg-obsidian-950 p-3 text-xs leading-relaxed text-zinc-400">
              {apkUpdateRequired.releaseNotes}
            </p>

            {apkUpdateRequired.canSelfUpdate &&
              (apkUpdateState === "downloading" || apkUpdateState === "installing") && (
                <div className="mt-4 space-y-2">
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-obsidian-950">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-orange-500 to-emerald-500 transition-all duration-200"
                      style={{ width: `${Math.max(8, apkUpdateProgress ?? 12)}%` }}
                    />
                  </div>
                  <p className="text-xs font-bold text-orange-300">
                    {apkUpdateState === "installing"
                      ? "Membuka pemasang aplikasi..."
                      : `Mengunduh pembaruan di aplikasi... ${apkUpdateProgress ?? 0}%`}
                  </p>
                </div>
              )}

            {apkUpdateState === "needs_permission" && (
              <p className="mt-3 rounded-xl border border-amber-500/40 bg-amber-500/15 p-2.5 text-xs font-semibold text-amber-200">
                Aktifkan izin &ldquo;Izinkan dari sumber ini&rdquo; pada pengaturan Android lalu kembali ke aplikasi untuk melanjutkan pemasangan otomatis.
              </p>
            )}

            {apkUpdateState === "error" && apkUpdateError && (
              <p className="mt-3 rounded-xl border border-red-500/40 bg-red-500/15 p-2.5 text-xs text-red-200">
                {apkUpdateError}
              </p>
            )}

            <div className="mt-5 space-y-2.5">
              {apkUpdateRequired.canSelfUpdate ? (
                <button
                  type="button"
                  disabled={apkUpdateState === "downloading"}
                  onClick={() => void runInAppUpdate(apkUpdateRequired.downloadUrl)}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-orange-500 to-red-600 px-4 py-3 text-sm font-extrabold text-white shadow-glow transition hover:brightness-110 disabled:opacity-60"
                >
                  <Download className="h-4 w-4" />
                  {apkUpdateState === "downloading"
                    ? `Mengunduh... ${apkUpdateProgress ?? 0}%`
                    : apkUpdateState === "installing"
                    ? "Pasang Pembaruan"
                    : apkUpdateState === "needs_permission"
                    ? "Lanjutkan Pembaruan di Aplikasi"
                    : "Update Langsung Sekarang"}
                </button>
              ) : (
                <a
                  href={apkUpdateRequired.downloadUrl}
                  download="ludo-touring.apk"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-orange-500 to-red-600 px-4 py-3 text-sm font-extrabold text-white shadow-glow transition hover:brightness-110"
                >
                  <Download className="h-4 w-4" />
                  Update APK Sekarang
                </a>
              )}
              <button
                type="button"
                disabled={checkingUpdate}
                onClick={() => void checkApkVersion()}
                className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-zinc-700 bg-obsidian-800 px-4 py-2.5 text-xs font-semibold text-zinc-200 disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${checkingUpdate ? "animate-spin" : ""}`}
                />
                {checkingUpdate ? "Memeriksa..." : "Saya Sudah Update / Cek Ulang"}
              </button>
              {!apkUpdateRequired.mandatory && (
                <button
                  type="button"
                  onClick={() => setApkUpdateRequired(null)}
                  className="flex w-full items-center justify-center rounded-xl border border-zinc-800 bg-obsidian-950 px-4 py-2.5 text-xs font-semibold text-zinc-300 transition hover:bg-zinc-800 hover:text-white"
                >
                  {apkUpdateState === "installing"
                    ? "Masuk ke Aplikasi"
                    : "Lewati / Masuk Aplikasi"}
                </button>
              )}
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
