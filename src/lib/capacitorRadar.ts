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

interface CapacitorWindow extends Window {
  Capacitor?: {
    isNativePlatform?: () => boolean;
    getPlatform?: () => string;
    Plugins?: {
      BackgroundGeolocation?: BackgroundGeolocationPluginLike;
    };
  };
}

export function isCapacitorAndroid(): boolean {
  if (typeof window === "undefined") return false;
  const cap = (window as CapacitorWindow).Capacitor;
  if (!cap?.isNativePlatform?.()) return false;
  return cap.getPlatform?.() === "android" || Boolean(cap.Plugins?.BackgroundGeolocation);
}

export function getCapacitorBackgroundPlugin():
  | BackgroundGeolocationPluginLike
  | null {
  if (typeof window === "undefined") return null;
  const cap = (window as CapacitorWindow).Capacitor;
  return cap?.Plugins?.BackgroundGeolocation ?? null;
}
