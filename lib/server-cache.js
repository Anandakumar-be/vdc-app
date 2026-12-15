/**
 * Bounded, user-scoped in-memory TTL cache with O(1) mutation epoch invalidation.
 * Never shares patient or financial data across different users or roles.
 */

const MAX_ENTRIES = 200;
const cache = new Map();
let cacheEpoch = 1;

export function getUserCacheKey(user, namespace, subkey = '') {
  const uid = String(user?.id || 'anon');
  const role = String(user?.role || 'none').toLowerCase().trim();
  return `${cacheEpoch}:${namespace}:${uid}:${role}:${subkey}`;
}

export function getCachedValue(key) {
  const entry = cache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    cache.delete(key);
    return null;
  }
  return entry.value;
}

export function setCachedValue(key, value, ttlMs = 15000) {
  if (cache.size >= MAX_ENTRIES) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey !== undefined) cache.delete(oldestKey);
  }
  cache.set(key, { value, expiresAt: Date.now() + ttlMs });
}

export function invalidateClinicCache() {
  cacheEpoch += 1;
  cache.clear();
}
