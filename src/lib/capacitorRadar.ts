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
  ignoringBatteryOptimizations: boolean;
  canInstallPackages?: boolean;
  serviceRunning: boolean;
  stoppedManually?: boolean;
  notificationTapped?: boolean;
  sdkInt?: number;
  versionCode?: number;
  versionName?: string;
}

export interface NativeRadarPluginLike {
  startTracking: (options: {
    trackingToken: string;
    serverUrl: string;
  }) => Promise<NativeRadarPermissionStatus & { started?: boolean; reason?: string }>;
  stopTracking: () => Promise<{ stopped?: boolean }>;
  getPermissionStatus: () => Promise<NativeRadarPermissionStatus>;
  requestAllPermissions: () => Promise<NativeRadarPermissionStatus>;
  requestBatteryOptimization: () => Promise<NativeRadarPermissionStatus>;
  openAppLocationSettings: () => Promise<NativeRadarPermissionStatus>;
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
