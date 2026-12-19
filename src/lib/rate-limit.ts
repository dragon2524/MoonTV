/**
 * 轻量固定窗口限流（Edge / Node 通用，无外部依赖）
 *
 * 说明：计数保存在当前实例内存中。Serverless / Edge 多实例部署下只能做到
 * 「每实例」近似限流，用于抬高暴力破解与滥用成本，不能替代网关级限流。
 */

interface Bucket {
  count: number;
  resetAt: number;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  /** 被限流时建议的等待秒数（用于 Retry-After） */
  retryAfter: number;
}

const MAX_BUCKETS = 10_000;

// 用 globalThis 持有，避免开发环境热更新时重复创建
const store: Map<string, Bucket> = (() => {
  const holder = globalThis as { __MOONTV_RATE_LIMIT__?: Map<string, Bucket> };
  if (!holder.__MOONTV_RATE_LIMIT__) {
    holder.__MOONTV_RATE_LIMIT__ = new Map();
  }
  return holder.__MOONTV_RATE_LIMIT__;
})();

/**
 * 消耗一次配额。
 * @param key 限流维度（例如 `login:${ip}:${username}`）
 * @param limit 窗口内允许的次数
 * @param windowMs 窗口长度（毫秒）
 */
export function consumeRateLimit(
  key: string,
  limit: number,
  windowMs: number,
  now: number = Date.now()
): RateLimitResult {
  const bucket = store.get(key);

  if (!bucket || bucket.resetAt <= now) {
    // 简单兜底，避免键无限增长（边缘实例内存有限）
    if (store.size >= MAX_BUCKETS) {
      store.clear();
    }
    store.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, remaining: Math.max(0, limit - 1), retryAfter: 0 };
  }

  if (bucket.count >= limit) {
    return {
      allowed: false,
      remaining: 0,
      retryAfter: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)),
    };
  }

  bucket.count += 1;
  return {
    allowed: true,
    remaining: limit - bucket.count,
    retryAfter: 0,
  };
}

export function resetRateLimit(key: string): void {
  store.delete(key);
}

export function resetAllRateLimits(): void {
  store.clear();
}

/**
 * 从请求头解析客户端地址。
 * 注意：x-forwarded-for 可被伪造，这里只作为限流维度，不作为鉴权依据。
 */
export function getClientIp(headers: {
  get(name: string): string | null;
}): string {
  const forwarded = headers.get('x-forwarded-for') || '';
  const first = forwarded.split(',')[0]?.trim();
  if (first) return first;
  return headers.get('x-real-ip')?.trim() || 'unknown';
}
