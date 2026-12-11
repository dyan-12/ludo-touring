interface CacheEntry<T> {
  value: T;
  storedAt: number;
}

const memoryCache = new Map<string, CacheEntry<unknown>>();
const DEFAULT_TTL_MS = 60 * 1000; // 60 detik

export function getCached<T>(key: string, ttlMs = DEFAULT_TTL_MS): T | null {
  const entry = memoryCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.storedAt > ttlMs) {
    memoryCache.delete(key);
    return null;
  }
  return entry.value as T;
}

export function setCached<T>(key: string, value: T): void {
  memoryCache.set(key, { value, storedAt: Date.now() });
}

export function invalidateCacheByPrefix(prefix: string): void {
  const keys = Array.from(memoryCache.keys());
  for (const key of keys) {
    if (key.startsWith(prefix)) {
      memoryCache.delete(key);
    }
  }
}

export function clearAllCache(): void {
  memoryCache.clear();
}
