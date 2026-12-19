/**
 * Route Handler 用的极简进程内 TTL 缓存。
 *
 * 目的：豆瓣接口本身带 CDN 缓存头，但自托管部署（Docker / Node）没有 CDN，
 * 每次首屏都会重新请求豆瓣，容易出现 403 或明显变慢。
 * 这里加一层实例内缓存，与 Cache-Control 形成两级缓存；实例重启即失效，无状态依赖。
 */

interface CacheEntry<T> {
  expires: number;
  value: T;
}

// 防止长时间运行后无限增长
const MAX_ENTRIES = 200;
const store = new Map<string, CacheEntry<unknown>>();

export function getCached<T>(key: string): T | null {
  const entry = store.get(key);
  if (!entry) return null;
  if (entry.expires <= Date.now()) {
    store.delete(key);
    return null;
  }
  return entry.value as T;
}

export function setCached<T>(key: string, value: T, ttlMs: number): void {
  if (store.size >= MAX_ENTRIES) {
    // 简单淘汰：删除最早写入的条目
    const oldestKey = store.keys().next().value;
    if (oldestKey !== undefined) store.delete(oldestKey);
  }
  store.set(key, { expires: Date.now() + ttlMs, value });
}

export async function withServerCache<T>(
  key: string,
  ttlMs: number,
  loader: () => Promise<T>
): Promise<{ value: T; hit: boolean }> {
  const cached = getCached<T>(key);
  if (cached !== null) {
    return { value: cached, hit: true };
  }
  const value = await loader();
  setCached(key, value, ttlMs);
  return { value, hit: false };
}
