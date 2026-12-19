import { getAllFavorites } from '@/lib/db.client';

/**
 * 收藏列表的进程内批量缓存。
 *
 * 搜索页/首页会同时渲染大量 VideoCard，如果每张卡片各自调用 isFavorited()，
 * 数据库存储模式（D1/Redis/Upstash）下会放大成 N 次网络请求。
 * 这里把读取合并成一次，并在 favoritesUpdated 事件到达时同步更新。
 */

type FavoritesMap = Awaited<ReturnType<typeof getAllFavorites>>;

const CACHE_TTL = 30 * 1000;

let cache: FavoritesMap | null = null;
let cachedAt = 0;
let inflight: Promise<FavoritesMap> | null = null;

export async function loadFavorites(): Promise<FavoritesMap> {
  if (cache && Date.now() - cachedAt < CACHE_TTL) {
    return cache;
  }

  if (!inflight) {
    inflight = getAllFavorites()
      .then((data) => {
        cache = data;
        cachedAt = Date.now();
        return data;
      })
      .catch(() => {
        const empty: FavoritesMap = {};
        return empty;
      })
      .finally(() => {
        inflight = null;
      });
  }

  return inflight;
}

export function updateFavoritesCache(data: FavoritesMap) {
  cache = data;
  cachedAt = Date.now();
}
