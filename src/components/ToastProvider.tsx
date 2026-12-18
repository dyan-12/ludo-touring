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
  RECONNECT_BACKOFF_MS,
  appendLocalRadarDiagLog,
  computeGpsSpeedMps,
  enqueueOfflineWebPoint,
  getAdaptiveRadarIntervalMs,
  getCapacitorBackgroundPlugin,
  getNativeRadarPlugin,
  getOfflineWebQueue,
  isCapacitorAndroid,
  isValidGpsPoint,
  shiftOfflineWebQueue,
  shouldAcceptGpsFix,
  type GpsFixSample,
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
  requestApkLocationEnable: () => Promise<void>;
  requestApkExactAlarmPermission: () => Promise<void>;
  requestApkBatteryUnrestricted: () => Promise<void>;
  startLiveRadarFlow: () => Promise<boolean>;
  stopLiveRadarFlow: () => Promise<void>;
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
  const [showWebLocationPrompt, setShowWebLocationPrompt] = useState<boolean>(false);
  const [webLocationHint, setWebLocationHint] = useState<string>(
    "Izinkan akses lokasi (Selalu Izinkan) dan pastikan GPS HP Anda aktif agar Live Radar akurat."
  );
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
  const latestCoordsRef = useRef<GpsFixSample | null>(null);
  const wakeLockRef = useRef<WakeLockSentinelLike | null>(null);
  const apkPromptDismissedRef = useRef<boolean>(false);
  const webPromptDismissedRef = useRef<boolean>(false);
  const autoStartupPromptedRef = useRef<boolean>(false);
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
          (needsMandatory || hasNewerVersion) &&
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
        await getNativeRadarPlugin()?.stopTracking({ manual: false });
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

  const isAllApkLocationReady = (st: NativeRadarPermissionStatus | null) =>
    Boolean(
      st &&
        st.fineLocation &&
        st.backgroundLocation &&
        st.notifications &&
        st.locationEnabled !== false &&
        st.ignoringBatteryOptimizations &&
        st.canScheduleExactAlarms !== false
    );

  const requestApkLocationEnable = useCallback(async () => {
    const nativeRadar = getNativeRadarPlugin();
    if (!nativeRadar) return;
    try {
      const status =
        (await nativeRadar.requestEnableLocation?.()) ??
        (await nativeRadar.getPermissionStatus());
      setApkPermissions(status);
      setTimeout(() => {
        void refreshApkPermissions().then((st) => {
          if (isAllApkLocationReady(st)) {
            setShowApkPrompt(false);
            showToast("GPS aktif & semua izin lokasi siap!", "success");
          }
        });
      }, 1000);
    } catch {
      showToast("Aktifkan GPS / Lokasi di pengaturan cepat HP Anda.", "warning");
    }
  }, [refreshApkPermissions, showToast]);

  const requestApkBackgroundPermission = useCallback(async () => {
    const nativeRadar = getNativeRadarPlugin();
    if (!nativeRadar) return;
    try {
      let status = await nativeRadar.requestAllPermissions();
      setApkPermissions(status);
      if (!status.backgroundLocation) {
        showToast(
          "Pilih Izin -> Lokasi -> 'Selalu izinkan' / 'Izinkan sepanjang waktu' agar GPS selalu aktif.",
          "info"
        );
        await nativeRadar.openAppLocationSettings();
        status = await nativeRadar.getPermissionStatus();
        setApkPermissions(status);
      }
      if (status.locationEnabled === false) {
        await nativeRadar.requestEnableLocation?.();
        status = await nativeRadar.getPermissionStatus();
        setApkPermissions(status);
      }
      if (status.fineLocation && user?.tracking_token && radarAlwaysOn) {
        await nativeRadar.startTracking({
          trackingToken: user.tracking_token,
          serverUrl: window.location.origin,
          lat: latestCoordsRef.current?.lat,
          lng: latestCoordsRef.current?.lng,
          accuracy: latestCoordsRef.current?.accuracy,
        });
        setRadarGpsState("Background APK (Native)");
      }
      if (isAllApkLocationReady(status)) {
        setShowApkPrompt(false);
        showToast("Semua izin radar layar mati APK sudah aktif!", "success");
      }
    } catch {
      showToast("Gagal membuka pengaturan izin lokasi APK.", "error");
    }
  }, [radarAlwaysOn, showToast, user?.tracking_token]);

  const requestApkExactAlarmPermission = useCallback(async () => {
    const nativeRadar = getNativeRadarPlugin();
    if (!nativeRadar) return;
    try {
      await nativeRadar.requestExactAlarmPermission?.();
      setTimeout(() => {
        void refreshApkPermissions().then((st) => {
          if (isAllApkLocationReady(st)) {
            setShowApkPrompt(false);
            showToast("Izin alarm anti-Doze aktif! Radar tetap menyala saat layar mati.", "success");
          }
        });
      }, 1200);
    } catch {
      showToast("Gagal membuka pengaturan Alarm & Pengingat.", "error");
    }
  }, [refreshApkPermissions, showToast]);

  const requestApkBatteryUnrestricted = useCallback(async () => {
    const nativeRadar = getNativeRadarPlugin();
    if (!nativeRadar) return;
    try {
      await nativeRadar.requestBatteryOptimization();
      setTimeout(() => {
        void refreshApkPermissions().then((st) => {
          if (isAllApkLocationReady(st)) {
            setShowApkPrompt(false);
            showToast("Pembatasan baterai dimatikan! Radar siap jalan.", "success");
          }
        });
      }, 1200);
    } catch {
      showToast("Gagal membuka pengaturan baterai.", "error");
    }
  }, [refreshApkPermissions, showToast]);

  // Alur permintaan izin bertahap: minta 'When In Use' dulu, lalu arahkan ke 'Allow all the time'
  const startLiveRadarFlow = useCallback(async (): Promise<boolean> => {
    const nativeRadar = getNativeRadarPlugin();
    if (nativeRadar) {
      try {
        let status = await nativeRadar.getPermissionStatus();
        setApkPermissions(status);

        // Tahap 1: Minta izin lokasi saat aplikasi digunakan ('When In Use')
        if (!status.fineLocation) {
          status =
            (await nativeRadar.requestWhenInUseLocationPermission?.()) ??
            (await nativeRadar.requestAllPermissions());
          setApkPermissions(status);
          if (!status.fineLocation) {
            showToast(
              "Izin lokasi 'Saat aplikasi digunakan' diperlukan untuk memulai Live Radar.",
              "warning"
            );
            return false;
          }
        }

        // Tahap 2: Arahkan ke 'Allow all the time' ('Izinkan sepanjang waktu')
        if (!status.backgroundLocation) {
          const proceedAlways = await confirmAction({
            title: "Izinkan Lokasi Sepanjang Waktu",
            description:
              "Izin dasar sudah aktif. Berikutnya pilih 'Izinkan sepanjang waktu (Allow all the time)' agar Live Radar tetap berjalan saat aplikasi di-minimize atau layar HP dimatikan.",
            confirmLabel: "Lanjutkan Pengaturan",
            cancelLabel: "Tetap Mulai",
          });
          if (proceedAlways) {
            status =
              (await nativeRadar.requestBackgroundLocationPermission?.()) ??
              (await nativeRadar.requestAllPermissions());
            setApkPermissions(status);
            if (!status.backgroundLocation) {
              await nativeRadar.openAppLocationSettings();
              status = await nativeRadar.getPermissionStatus();
              setApkPermissions(status);
            }
          }
        }

        if (status.locationEnabled === false) {
          await nativeRadar.requestEnableLocation?.();
          status = await nativeRadar.getPermissionStatus();
          setApkPermissions(status);
        }

        // Tahap 3: Minta pengecualian Battery Optimization agar tidak dimatikan saat layar mati
        if (!status.ignoringBatteryOptimizations) {
          const disableBatteryOpt = await confirmAction({
            title: "Matikan Pembatasan Baterai",
            description:
              "Agar Live Radar tidak terputus setelah 5 menit layar mati, kecualikan Ludo Touring dari optimasi baterai (Tidak dibatasi).",
            confirmLabel: "Matikan Pembatasan",
            cancelLabel: "Lewati",
          });
          if (disableBatteryOpt) {
            await nativeRadar.requestBatteryOptimization();
            status = await nativeRadar.getPermissionStatus();
            setApkPermissions(status);
          }
        }

        setRadarAlwaysOn(true);
        if (user?.tracking_token && status.fineLocation) {
          await nativeRadar.startTracking({
            trackingToken: user.tracking_token,
            serverUrl: window.location.origin,
            lat: latestCoordsRef.current?.lat,
            lng: latestCoordsRef.current?.lng,
            accuracy: latestCoordsRef.current?.accuracy,
          });
          setRadarGpsState("Background APK (Native)");
        }
        showToast("Live Radar Background diaktifkan!", "success");
        return true;
      } catch {
        showToast("Gagal mengaktifkan Live Radar Background.", "error");
        return false;
      }
    }

    if (typeof window === "undefined" || !("geolocation" in navigator)) {
      showToast("Perangkat tidak mendukung GPS/Geolocation.", "error");
      return false;
    }

    return new Promise<boolean>((resolve) => {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          if (isValidGpsPoint(pos.coords.latitude, pos.coords.longitude)) {
            const acc = Number.isFinite(pos.coords.accuracy) ? pos.coords.accuracy : 999;
            const lat = Number(pos.coords.latitude.toFixed(6));
            const lng = Number(pos.coords.longitude.toFixed(6));
            const speedMps = computeGpsSpeedMps(
              latestCoordsRef.current,
              lat,
              lng,
              Date.now(),
              pos.coords.speed
            );
            latestCoordsRef.current = {
              lat,
              lng,
              accuracy: acc,
              updatedAt: Date.now(),
              source: "browser",
              speedMps,
            };
          }
          setRadarAlwaysOn(true);
          setRadarGpsState("Aktif");
          showToast("Live Radar diaktifkan!", "success");
          resolve(true);
        },
        (err) => {
          if (err.code === err.PERMISSION_DENIED) {
            setWebLocationHint(
              "Izin lokasi ditolak. Buka pengaturan situs browser -> Lokasi -> Izinkan, lalu aktifkan GPS HP."
            );
            setShowWebLocationPrompt(true);
          } else {
            showToast("Pastikan GPS HP aktif lalu coba lagi.", "warning");
          }
          resolve(false);
        },
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
      );
    });
  }, [confirmAction, setRadarAlwaysOn, showToast, user?.tracking_token]);

  const stopLiveRadarFlow = useCallback(async () => {
    setRadarAlwaysOn(false);
    try {
      await getNativeRadarPlugin()?.stopTracking({ manual: true });
    } catch {
      // Abaikan
    }
    setRadarGpsState("Dijeda");
    showToast("Live Radar dihentikan.", "info");
  }, [setRadarAlwaysOn, showToast]);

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

  // Perintah otomatis saat membuka aplikasi: selalu izinkan lokasi & aktifkan GPS HP
  useEffect(() => {
    if (typeof window === "undefined") return;
    const nativeRadar = getNativeRadarPlugin();

    if (nativeRadar) {
      let cancelled = false;
      const promptOnStartup = async () => {
        try {
          let st = await nativeRadar.getPermissionStatus();
          if (cancelled) return;
          setApkPermissions(st);

          if (!autoStartupPromptedRef.current) {
            autoStartupPromptedRef.current = true;
            if (!st.fineLocation || !st.notifications) {
              st = await nativeRadar.requestAllPermissions();
              if (cancelled) return;
              setApkPermissions(st);
            }
            if (st.locationEnabled === false) {
              await nativeRadar.requestEnableLocation?.();
              st = await nativeRadar.getPermissionStatus();
              if (cancelled) return;
              setApkPermissions(st);
            }
          }

          if (!isAllApkLocationReady(st) && !apkPromptDismissedRef.current) {
            setShowApkPrompt(true);
          } else if (isAllApkLocationReady(st)) {
            setShowApkPrompt(false);
          }
        } catch {
          // Abaikan
        }
      };

      void promptOnStartup();

      const onResumeCheck = () => {
        if (document.visibilityState === "visible") {
          void refreshApkPermissions().then((st) => {
            if (!st) return;
            if (isAllApkLocationReady(st)) {
              setShowApkPrompt(false);
            }
          });
        }
      };
      document.addEventListener("visibilitychange", onResumeCheck);
      return () => {
        cancelled = true;
        document.removeEventListener("visibilitychange", onResumeCheck);
      };
    }

    // Untuk browser HP / PWA: minta izin lokasi & aktifkan GPS saat aplikasi dibuka
    if (!("geolocation" in navigator)) return;
    let permStatusObj: PermissionStatus | null = null;
    const requestWebGeo = () => {
      navigator.geolocation.getCurrentPosition(
        () => {
          setShowWebLocationPrompt(false);
        },
        (err) => {
          if (webPromptDismissedRef.current) return;
          if (err.code === err.PERMISSION_DENIED) {
            setWebLocationHint(
              "Izin lokasi diblokir browser. Tekan ikon gembok/pengaturan situs -> Lokasi -> Selalu Izinkan, lalu aktifkan GPS HP."
            );
            setShowWebLocationPrompt(true);
          } else if (err.code === err.POSITION_UNAVAILABLE) {
            setWebLocationHint(
              "GPS / Lokasi HP tampak mati. Aktifkan GPS di pengaturan HP lalu coba lagi."
            );
            setShowWebLocationPrompt(true);
          }
        },
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
      );
    };

    const handlePermChange = () => {
      if (!permStatusObj) return;
      if (permStatusObj.state === "granted") {
        setShowWebLocationPrompt(false);
      } else if (!webPromptDismissedRef.current) {
        setShowWebLocationPrompt(true);
      }
    };

    if (navigator.permissions?.query) {
      navigator.permissions
        .query({ name: "geolocation" })
        .then((perm) => {
          permStatusObj = perm;
          perm.addEventListener("change", handlePermChange);
          if (perm.state === "prompt") {
            if (!webPromptDismissedRef.current) {
              setShowWebLocationPrompt(true);
            }
            requestWebGeo();
          } else if (perm.state === "denied") {
            if (!webPromptDismissedRef.current) {
              setWebLocationHint(
                "Izin lokasi belum diizinkan. Aktifkan GPS HP & pilih 'Selalu Izinkan' pada izin lokasi situs ini."
              );
              setShowWebLocationPrompt(true);
            }
          }
        })
        .catch(() => {
          requestWebGeo();
        });
    } else {
      requestWebGeo();
    }

    return () => {
      permStatusObj?.removeEventListener("change", handlePermChange);
    };
  }, [refreshApkPermissions]);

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
    if (authLoading) return;
    if (!user || !radarAlwaysOn) {
      try {
        void getNativeRadarPlugin()?.stopTracking({ manual: Boolean(user && !radarAlwaysOn) });
      } catch {
        // Abaikan
      }
      setRadarGpsState(user ? "Dijeda" : "Login dulu");
      return;
    }
    if (typeof window === "undefined") return;

    let reconnectAttempt = 0;
    let nextReconnectAt = 0;
    let lastKeepAliveAt = 0;
    let lastSentCoords: { lat: number; lng: number } | null = null;

    const isLiveRadarTabHandlingSync = () => {
      const lastTabPush =
        (window as Window & { __ludoRadarTabLastPushAt?: number }).__ludoRadarTabLastPushAt ?? 0;
      return (
        window.location.pathname.startsWith("/tours/") &&
        document.visibilityState === "visible" &&
        Date.now() - lastTabPush < 10_000
      );
    };

    const flushOfflineWebPoints = async (): Promise<boolean> => {
      if (typeof navigator !== "undefined" && !navigator.onLine) return false;
      const isTourMapPath = window.location.pathname.startsWith("/tours/");
      while (true) {
        const batch = getOfflineWebQueue().slice(0, 50);
        if (batch.length === 0) return true;
        try {
          const res = await fetch("/api/radar/heartbeat", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              points: batch,
              map_open: isTourMapPath,
              tracking_token: user.tracking_token ?? undefined,
            }),
          });
          if (!res.ok) return false;
          shiftOfflineWebQueue(batch.length);
          appendLocalRadarDiagLog("OK", `Antrean offline terkirim (${batch.length} titik)`);
        } catch {
          return false;
        }
      }
    };

    const sendKeepAlivePing = async () => {
      const nowMs = Date.now();
      if (nowMs - lastKeepAliveAt < 15_000) return;
      if (isLiveRadarTabHandlingSync()) return;
      if (typeof navigator !== "undefined" && !navigator.onLine) return;
      lastKeepAliveAt = nowMs;
      try {
        const isTourMapPath = window.location.pathname.startsWith("/tours/");
        const res = await fetch("/api/radar/heartbeat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            keep_alive: true,
            map_open: isTourMapPath,
            tracking_token: user.tracking_token ?? undefined,
          }),
        });
        if (res.ok) {
          reconnectAttempt = 0;
          nextReconnectAt = 0;
          setLastHeartbeatAt(new Date().toISOString());
        }
      } catch {
        // Ditangani mekanisme reconnect
      }
    };

    const sendHeartbeat = async (lat: number, lng: number, useKeepalive = false) => {
      const nowMs = Date.now();
      if (!useKeepalive && isLiveRadarTabHandlingSync()) return;
      if (!useKeepalive && nowMs < nextReconnectAt) {
        enqueueOfflineWebPoint(lat, lng, nowMs);
        return;
      }
      const movedEnough =
        !lastSentCoords ||
        Math.abs(lat - lastSentCoords.lat) >= 0.000045 ||
        Math.abs(lng - lastSentCoords.lng) >= 0.000045;
      const adaptiveMinMs = movedEnough
        ? getAdaptiveRadarIntervalMs(latestCoordsRef.current?.speedMps)
        : 15_000;
      if (!useKeepalive && nowMs - lastSentAtRef.current < adaptiveMinMs) return;
      lastSentAtRef.current = nowMs;
      const isTourMapPath = window.location.pathname.startsWith("/tours/");

      if (typeof navigator !== "undefined" && !navigator.onLine) {
        const qLen = enqueueOfflineWebPoint(lat, lng, nowMs);
        setRadarGpsState(`Mencari sinyal (antrean ${qLen})`);
        return;
      }

      if (getOfflineWebQueue().length > 0 && !useKeepalive) {
        const flushed = await flushOfflineWebPoints();
        if (!flushed) {
          const qLen = enqueueOfflineWebPoint(lat, lng, nowMs);
          const delayMs = RECONNECT_BACKOFF_MS[Math.min(reconnectAttempt, RECONNECT_BACKOFF_MS.length - 1)];
          nextReconnectAt = Date.now() + delayMs;
          if (reconnectAttempt < RECONNECT_BACKOFF_MS.length - 1) reconnectAttempt += 1;
          setRadarGpsState(`Mencari sinyal (antrean ${qLen})`);
          return;
        }
      }

      const maxAttempts = useKeepalive ? 1 : 2;
      let lastErr = "";

      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        try {
          const res = await fetch("/api/radar/heartbeat", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            keepalive: useKeepalive,
            body: JSON.stringify({
              lat,
              lng,
              map_open: isTourMapPath,
              tracking_token: user.tracking_token ?? undefined,
            }),
          });
          if (res.ok) {
            if (attempt > 0 || reconnectAttempt > 0) {
              appendLocalRadarDiagLog("OK", "Heartbeat reconnect berhasil");
            }
            reconnectAttempt = 0;
            nextReconnectAt = 0;
            lastKeepAliveAt = Date.now();
            lastSentCoords = { lat, lng };
            setLastHeartbeatAt(new Date().toISOString());
            setRadarGpsState("Terhubung");
            return;
          }
          lastErr = `HTTP ${res.status}`;
          if (res.status >= 400 && res.status < 500) break;
        } catch (err) {
          lastErr = err instanceof Error ? err.message : "Network error";
        }
        if (attempt + 1 < maxAttempts) {
          await new Promise((r) => setTimeout(r, 1500));
        }
      }

      const qLen = enqueueOfflineWebPoint(lat, lng, nowMs);
      const delayMs = RECONNECT_BACKOFF_MS[Math.min(reconnectAttempt, RECONNECT_BACKOFF_MS.length - 1)];
      nextReconnectAt = Date.now() + delayMs;
      if (reconnectAttempt < RECONNECT_BACKOFF_MS.length - 1) reconnectAttempt += 1;
      setRadarGpsState(`Mencari sinyal (antrean ${qLen})`);
      if (lastErr) {
        appendLocalRadarDiagLog("ERR", `Heartbeat gagal (${lastErr}), retry dlm ${delayMs / 1000}d`);
      }
    };

    const flushOnScreenHide = () => {
      const coords = latestCoordsRef.current;
      const isTourMapPath = window.location.pathname.startsWith("/tours/");
      if (coords) {
        void getNativeRadarPlugin()?.syncCoordinates?.(coords);
        void sendHeartbeat(coords.lat, coords.lng, true);
      } else {
        fetch("/api/radar/heartbeat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          keepalive: true,
          body: JSON.stringify({
            keep_alive: true,
            map_open: isTourMapPath,
            tracking_token: user.tracking_token ?? undefined,
          }),
        }).catch(() => undefined);
      }
    };

    const nativeRadar = getNativeRadarPlugin();
    if (nativeRadar) {
      let stopped = false;
      let nativeLocHandle: { remove: () => Promise<void> | void } | null = null;
      const watchStartedAt = Date.now();

      const acceptSample = (
        rawLat: number,
        rawLng: number,
        rawAcc: number | undefined,
        source: "native" | "browser"
      ) => {
        if (stopped || !isValidGpsPoint(rawLat, rawLng)) return;
        const acc = typeof rawAcc === "number" && Number.isFinite(rawAcc) && rawAcc > 0 ? rawAcc : 999;
        if (
          !shouldAcceptGpsFix(latestCoordsRef.current, acc, Date.now(), {
            source,
            isNativeApk: true,
            watchElapsedMs: Date.now() - watchStartedAt,
          })
        ) {
          return;
        }
        const lat = Number(rawLat.toFixed(6));
        const lng = Number(rawLng.toFixed(6));
        const sample: GpsFixSample = {
          lat,
          lng,
          accuracy: acc,
          updatedAt: Date.now(),
          source,
        };
        latestCoordsRef.current = sample;
        if (source === "browser" && acc <= 65) {
          void nativeRadar.syncCoordinates?.({ lat, lng, accuracy: acc });
        }
        window.dispatchEvent(new CustomEvent("ludo:gps-fix", { detail: sample }));
        setRadarGpsState(source === "native" ? "GPS Native Aktif" : "Aktif");
        void sendHeartbeat(lat, lng);
      };

      if (typeof nativeRadar.addListener === "function") {
        try {
          const maybeHandle = nativeRadar.addListener("nativeLocationUpdate", (ev) => {
            if (typeof ev?.lat === "number" && typeof ev?.lng === "number") {
              acceptSample(ev.lat, ev.lng, ev.accuracy, "native");
            }
          });
          void Promise.resolve(maybeHandle)
            .then((h) => {
              if (stopped) {
                void h?.remove?.();
              } else {
                nativeLocHandle = h ?? null;
              }
            })
            .catch(() => undefined);
        } catch {
          // Abaikan
        }
      }

      if (typeof nativeRadar.getCurrentLocation === "function") {
        void nativeRadar
          .getCurrentLocation()
          .then((loc) => {
            if (loc?.available && typeof loc.lat === "number" && typeof loc.lng === "number") {
              acceptSample(loc.lat, loc.lng, loc.accuracy, "native");
            }
          })
          .catch(() => undefined);
      }

      if ("geolocation" in navigator) {
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            acceptSample(
              pos.coords.latitude,
              pos.coords.longitude,
              pos.coords.accuracy,
              "browser"
            );
          },
          () => undefined,
          { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
        );
      }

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
              await nativeRadar.stopTracking({ manual: true });
              setRadarGpsState("Radar Diakhiri");
              return;
            }
          }

          if (status.stoppedManually) {
            setRadarAlwaysOn(false);
            setRadarGpsState("Radar Diakhiri");
            return;
          }

          const needsSetup = !isAllApkLocationReady(status);

          if (needsSetup && !apkPromptDismissedRef.current) {
            setShowApkPrompt(true);
          } else if (!needsSetup) {
            setShowApkPrompt(false);
          }

          if (token && status.fineLocation) {
            await nativeRadar.startTracking({
              trackingToken: token,
              serverUrl: window.location.origin,
              lat: latestCoordsRef.current?.lat,
              lng: latestCoordsRef.current?.lng,
              accuracy: latestCoordsRef.current?.accuracy,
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
        if (document.visibilityState === "hidden") {
          flushOnScreenHide();
          return;
        }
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
                await nativeRadar.stopTracking({ manual: true });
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
                lat: latestCoordsRef.current?.lat,
                lng: latestCoordsRef.current?.lng,
                accuracy: latestCoordsRef.current?.accuracy,
              });
              setRadarGpsState("Background APK (Native)");
            }
          });
        }
      };
      document.addEventListener("visibilitychange", syncOnVisible);
      window.addEventListener("pagehide", flushOnScreenHide);

      return () => {
        stopped = true;
        try {
          void nativeLocHandle?.remove?.();
        } catch {
          // Abaikan
        }
        document.removeEventListener("visibilitychange", syncOnVisible);
        window.removeEventListener("pagehide", flushOnScreenHide);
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
                  const acc =
                    typeof location.accuracy === "number" && Number.isFinite(location.accuracy)
                      ? location.accuracy
                      : 50;
                  if (!shouldAcceptGpsFix(latestCoordsRef.current, acc)) return;
                  const lat = Number(location.latitude.toFixed(6));
                  const lng = Number(location.longitude.toFixed(6));
                  latestCoordsRef.current = { lat, lng, accuracy: acc, updatedAt: Date.now() };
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

    const watchStartedAt = Date.now();
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        if (!isValidGpsPoint(pos.coords.latitude, pos.coords.longitude)) return;
        const acc = Number.isFinite(pos.coords.accuracy) ? pos.coords.accuracy : 999;
        if (
          !shouldAcceptGpsFix(latestCoordsRef.current, acc, Date.now(), {
            source: "browser",
            isNativeApk: false,
            watchElapsedMs: Date.now() - watchStartedAt,
          })
        ) {
          return;
        }
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        const speedMps = computeGpsSpeedMps(
          latestCoordsRef.current,
          lat,
          lng,
          Date.now(),
          pos.coords.speed
        );
        const sample: GpsFixSample = {
          lat,
          lng,
          accuracy: acc,
          updatedAt: Date.now(),
          source: "browser",
          speedMps,
        };
        latestCoordsRef.current = sample;
        window.dispatchEvent(new CustomEvent("ludo:gps-fix", { detail: sample }));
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
      { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 }
    );

    const periodicTimer = setInterval(() => {
      if (latestCoordsRef.current) {
        void sendHeartbeat(
          latestCoordsRef.current.lat,
          latestCoordsRef.current.lng
        );
      } else {
        void sendKeepAlivePing();
      }
      if (Date.now() - lastSentAtRef.current >= 12_000) {
        void sendKeepAlivePing();
      }
    }, 1000);

    const onNetworkOnline = () => {
      reconnectAttempt = 0;
      nextReconnectAt = 0;
      appendLocalRadarDiagLog("OK", "Sinyal internet browser pulih, mengirim antrean...");
      void flushOfflineWebPoints().then((ok) => {
        if (ok) {
          setRadarGpsState("Terhubung");
        }
      });
    };

    const onNetworkOffline = () => {
      const qCount = getOfflineWebQueue().length;
      setRadarGpsState(qCount > 0 ? `Mencari sinyal (antrean ${qCount})` : "Mencari sinyal");
      appendLocalRadarDiagLog("WARN", "Internet browser terputus, menyimpan lokasi ke antrean offline");
    };

    const onWebHide = () => {
      if (document.visibilityState === "hidden") {
        flushOnScreenHide();
      }
    };
    window.addEventListener("online", onNetworkOnline);
    window.addEventListener("offline", onNetworkOffline);
    document.addEventListener("visibilitychange", onWebHide);
    window.addEventListener("pagehide", flushOnScreenHide);

    return () => {
      navigator.geolocation.clearWatch(watchId);
      clearInterval(periodicTimer);
      window.removeEventListener("online", onNetworkOnline);
      window.removeEventListener("offline", onNetworkOffline);
      document.removeEventListener("visibilitychange", onWebHide);
      window.removeEventListener("pagehide", flushOnScreenHide);
    };
  }, [user, authLoading, radarAlwaysOn, confirmAction, refreshApkPermissions, setRadarAlwaysOn]);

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
      requestApkLocationEnable,
      requestApkExactAlarmPermission,
      requestApkBatteryUnrestricted,
      startLiveRadarFlow,
      stopLiveRadarFlow,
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
      requestApkLocationEnable,
      requestApkExactAlarmPermission,
      requestApkBatteryUnrestricted,
      startLiveRadarFlow,
      stopLiveRadarFlow,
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
      {/* Prompt Izin Selalu Izinkan & Aktifkan GPS Khusus APK Android */}
      {showApkPrompt && apkPermissions && !apkUpdateRequired && (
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
                    Selalu Izinkan &amp; Aktifkan GPS
                  </h3>
                  <p className="text-xs text-zinc-400">
                    Wajib aktif agar posisi Live Radar sesuai keberadaan asli &amp; tetap online saat layar mati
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
                    1. Aktifkan GPS / Lokasi HP
                  </p>
                  <p className="text-[11px] text-zinc-400">
                    {apkPermissions.locationEnabled !== false
                      ? "GPS perangkat sudah menyala."
                      : "GPS HP masih mati. Wajib nyalakan lokasi akurasi tinggi."}
                  </p>
                </div>
                <span
                  className={`rounded-lg px-2 py-0.5 text-[10px] font-bold ${
                    apkPermissions.locationEnabled !== false
                      ? "bg-emerald-500/20 text-emerald-300"
                      : "bg-red-500/20 text-red-300"
                  }`}
                >
                  {apkPermissions.locationEnabled !== false ? "AKTIF" : "MATI"}
                </span>
              </div>

              <div className="flex items-center justify-between rounded-2xl border border-zinc-800 bg-obsidian-950 p-3">
                <div>
                  <p className="text-xs font-bold text-white">
                    2. Selalu Izinkan Lokasi (Sepanjang Waktu)
                  </p>
                  <p className="text-[11px] text-zinc-400">
                    {apkPermissions.fineLocation &&
                    apkPermissions.backgroundLocation &&
                    apkPermissions.notifications
                      ? "Sudah diizinkan sepanjang waktu."
                      : "Pilih Izin Lokasi -> 'Selalu izinkan / Izinkan sepanjang waktu'."}
                  </p>
                </div>
                <span
                  className={`rounded-lg px-2 py-0.5 text-[10px] font-bold ${
                    apkPermissions.fineLocation &&
                    apkPermissions.backgroundLocation &&
                    apkPermissions.notifications
                      ? "bg-emerald-500/20 text-emerald-300"
                      : "bg-red-500/20 text-red-300"
                  }`}
                >
                  {apkPermissions.fineLocation &&
                  apkPermissions.backgroundLocation &&
                  apkPermissions.notifications
                    ? "AKTIF"
                    : "BELUM"}
                </span>
              </div>

              <div className="flex items-center justify-between rounded-2xl border border-zinc-800 bg-obsidian-950 p-3">
                <div>
                  <p className="text-xs font-bold text-white">
                    3. Matikan Pembatasan Baterai
                  </p>
                  <p className="text-[11px] text-zinc-400">
                    {apkPermissions.ignoringBatteryOptimizations
                      ? "Optimasi baterai sudah dimatikan."
                      : "Mencegah HP memutus GPS radar saat layar mati."}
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

              {(apkPermissions.sdkInt ?? 0) >= 31 && (
                <div className="flex items-center justify-between rounded-2xl border border-zinc-800 bg-obsidian-950 p-3">
                  <div>
                    <p className="text-xs font-bold text-white">
                      4. Alarm Anti-Doze (Layar Mati Lama)
                    </p>
                    <p className="text-[11px] text-zinc-400">
                      {apkPermissions.canScheduleExactAlarms !== false
                        ? "Alarm penjadwalan tepat waktu sudah aktif."
                        : "Agar tetap online & kirim GPS tiap 25 detik meski layar mati >3 menit."}
                    </p>
                  </div>
                  <span
                    className={`rounded-lg px-2 py-0.5 text-[10px] font-bold ${
                      apkPermissions.canScheduleExactAlarms !== false
                        ? "bg-emerald-500/20 text-emerald-300"
                        : "bg-red-500/20 text-red-300"
                    }`}
                  >
                    {apkPermissions.canScheduleExactAlarms !== false ? "AKTIF" : "BELUM"}
                  </span>
                </div>
              )}
            </div>

            <div className="mt-4 space-y-2">
              {apkPermissions.locationEnabled === false && (
                <button
                  type="button"
                  onClick={() => void requestApkLocationEnable()}
                  className="w-full rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 px-4 py-2.5 text-xs font-extrabold text-white shadow-lg"
                >
                  Aktifkan GPS / Lokasi HP Sekarang
                </button>
              )}

              {(!apkPermissions.backgroundLocation ||
                !apkPermissions.notifications ||
                !apkPermissions.fineLocation) && (
                <button
                  type="button"
                  onClick={() => void requestApkBackgroundPermission()}
                  className="w-full rounded-xl bg-gradient-to-r from-orange-500 to-red-600 px-4 py-2.5 text-xs font-extrabold text-white shadow-glow"
                >
                  Selalu Izinkan Lokasi (Sepanjang Waktu)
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

              {(apkPermissions.sdkInt ?? 0) >= 31 &&
                apkPermissions.canScheduleExactAlarms === false && (
                  <button
                    type="button"
                    onClick={() => void requestApkExactAlarmPermission()}
                    className="w-full rounded-xl border border-amber-500/50 bg-amber-600/90 px-4 py-2.5 text-xs font-extrabold text-white"
                  >
                    Izinkan Alarm Anti-Doze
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

      {/* Prompt Izin & Aktifkan GPS untuk Browser HP / PWA */}
      {showWebLocationPrompt && !showApkPrompt && !apkUpdateRequired && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[107] flex items-end justify-center bg-black/75 p-0 backdrop-blur-sm sm:items-center sm:p-4"
        >
          <div className="w-full max-w-md rounded-t-3xl border border-orange-500/40 bg-obsidian-900 p-5 shadow-2xl sm:rounded-3xl">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-orange-500/15 text-orange-400">
                  <ShieldCheck className="h-5 w-5" />
                </span>
                <div>
                  <h3 className="text-base font-extrabold text-white">
                    Selalu Izinkan &amp; Aktifkan GPS
                  </h3>
                  <p className="text-xs text-zinc-400">
                    Diperlukan untuk membaca lokasi HP Anda secara akurat
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  webPromptDismissedRef.current = true;
                  setShowWebLocationPrompt(false);
                }}
                className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="mt-3 rounded-2xl border border-zinc-800 bg-obsidian-950 p-3 text-xs leading-relaxed text-zinc-300">
              {webLocationHint}
            </p>

            <div className="mt-4 space-y-2">
              <button
                type="button"
                onClick={() => {
                  if (!("geolocation" in navigator)) return;
                  navigator.geolocation.getCurrentPosition(
                    () => {
                      setShowWebLocationPrompt(false);
                      showToast("GPS aktif & lokasi diizinkan!", "success");
                    },
                    (err) => {
                      if (err.code === err.PERMISSION_DENIED) {
                        setWebLocationHint(
                          "Izin masih diblokir. Buka Pengaturan Situs di browser (ikon gembok di sebelah URL) -> Izin -> Lokasi -> Selalu Izinkan, dan nyalakan GPS HP."
                        );
                      } else {
                        setWebLocationHint(
                          "Pastikan GPS / Lokasi di HP sudah aktif (mode Akurasi Tinggi), lalu tekan coba lagi."
                        );
                      }
                    },
                    { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
                  );
                }}
                className="w-full rounded-xl bg-gradient-to-r from-orange-500 to-red-600 px-4 py-2.5 text-xs font-extrabold text-white shadow-glow"
              >
                Selalu Izinkan &amp; Aktifkan GPS Sekarang
              </button>
              <button
                type="button"
                onClick={() => {
                  webPromptDismissedRef.current = true;
                  setShowWebLocationPrompt(false);
                }}
                className="w-full rounded-xl border border-zinc-700 bg-obsidian-800 px-4 py-2 text-xs font-semibold text-zinc-300"
              >
                Nanti Saja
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
