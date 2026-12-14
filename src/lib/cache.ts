interface CacheEntry<T> {
  value: T;
  storedAt: number;
}

const memoryCache = new Map<string, CacheEntry<unknown>>();
const inflightPrefetch = new Map<string, Promise<void>>();
const DEFAULT_TTL_MS = 60 * 1000; // 60 detik
const STORAGE_PREFIX = "lt_cache:";

function readStorage<T>(key: string): CacheEntry<T> | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(`${STORAGE_PREFIX}${key}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CacheEntry<T>;
    if (parsed && typeof parsed.storedAt === "number") {
      memoryCache.set(key, parsed);
      return parsed;
    }
  } catch {
    // Abaikan error storage
  }
  return null;
}

function writeStorage<T>(key: string, entry: CacheEntry<T>): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(`${STORAGE_PREFIX}${key}`, JSON.stringify(entry));
  } catch {
    // Abaikan quota exceeded
  }
}

export function getCachedEntry<T>(
  key: string,
  ttlMs = DEFAULT_TTL_MS
): { value: T; fresh: boolean } | null {
  const entry =
    (memoryCache.get(key) as CacheEntry<T> | undefined) ?? readStorage<T>(key);
  if (!entry) return null;
  const fresh = Date.now() - entry.storedAt <= ttlMs;
  return { value: entry.value, fresh };
}

export function getCached<T>(key: string, ttlMs = DEFAULT_TTL_MS): T | null {
  const hit = getCachedEntry<T>(key, ttlMs);
  if (!hit || !hit.fresh) return null;
  return hit.value;
}

export function setCached<T>(key: string, value: T): void {
  const entry: CacheEntry<T> = { value, storedAt: Date.now() };
  memoryCache.set(key, entry);
  writeStorage(key, entry);
}

export function prefetchCachedJson(
  key: string,
  url: string,
  ttlMs = 15 * 1000
): void {
  if (typeof window === "undefined") return;
  const hit = getCachedEntry(key, ttlMs);
  if (hit?.fresh) return;
  if (inflightPrefetch.has(key)) return;

  const task = fetch(url, { cache: "no-store" })
    .then(async (res) => {
      if (!res.ok) return;
      const json = await res.json();
      setCached(key, json);
    })
    .catch(() => undefined)
    .finally(() => {
      inflightPrefetch.delete(key);
    });

  inflightPrefetch.set(key, task);
}

export function invalidateCacheByPrefix(prefix: string): void {
  const keys = Array.from(memoryCache.keys());
  for (const key of keys) {
    if (key.startsWith(prefix)) {
      memoryCache.delete(key);
    }
  }
  if (typeof window !== "undefined") {
    try {
      const toRemove: string[] = [];
      for (let i = 0; i < window.sessionStorage.length; i += 1) {
        const k = window.sessionStorage.key(i);
        if (k && k.startsWith(`${STORAGE_PREFIX}${prefix}`)) {
          toRemove.push(k);
        }
      }
      for (const k of toRemove) {
        window.sessionStorage.removeItem(k);
      }
    } catch {
      // Abaikan
    }
  }
}

export function clearAllCache(): void {
  memoryCache.clear();
  if (typeof window !== "undefined") {
    try {
      const toRemove: string[] = [];
      for (let i = 0; i < window.sessionStorage.length; i += 1) {
        const k = window.sessionStorage.key(i);
        if (k && k.startsWith(STORAGE_PREFIX)) {
          toRemove.push(k);
        }
      }
      for (const k of toRemove) {
        window.sessionStorage.removeItem(k);
      }
    } catch {
      // Abaikan
    }
  }
}
