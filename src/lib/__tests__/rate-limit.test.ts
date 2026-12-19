/* eslint-env jest */
import {
  consumeRateLimit,
  getClientIp,
  resetAllRateLimits,
  resetRateLimit,
} from '../rate-limit';

beforeEach(() => {
  resetAllRateLimits();
});

describe('consumeRateLimit', () => {
  it('窗口内未超限时放行并递减剩余次数', () => {
    const first = consumeRateLimit('k', 3, 1000, 1000);
    expect(first).toEqual({ allowed: true, remaining: 2, retryAfter: 0 });

    const second = consumeRateLimit('k', 3, 1000, 1100);
    expect(second).toEqual({ allowed: true, remaining: 1, retryAfter: 0 });

    const third = consumeRateLimit('k', 3, 1000, 1200);
    expect(third).toEqual({ allowed: true, remaining: 0, retryAfter: 0 });
  });

  it('超过配额后拒绝并给出 Retry-After 秒数', () => {
    consumeRateLimit('k', 2, 60_000, 10_000);
    consumeRateLimit('k', 2, 60_000, 10_100);

    const blocked = consumeRateLimit('k', 2, 60_000, 20_000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.remaining).toBe(0);
    // 窗口在 70_000 结束，剩余 50s
    expect(blocked.retryAfter).toBe(50);
  });

  it('窗口到期后自动重置', () => {
    consumeRateLimit('k', 1, 1000, 0);
    expect(consumeRateLimit('k', 1, 1000, 500).allowed).toBe(false);
    expect(consumeRateLimit('k', 1, 1000, 1001).allowed).toBe(true);
  });

  it('不同 key 互不影响，可单独重置', () => {
    consumeRateLimit('a', 1, 1000, 0);
    expect(consumeRateLimit('a', 1, 1000, 10).allowed).toBe(false);
    expect(consumeRateLimit('b', 1, 1000, 10).allowed).toBe(true);

    resetRateLimit('a');
    expect(consumeRateLimit('a', 1, 1000, 20).allowed).toBe(true);
  });
});

describe('getClientIp', () => {
  const headers = (map: Record<string, string>) => ({
    get: (name: string) => map[name.toLowerCase()] ?? null,
  });

  it('优先取 x-forwarded-for 的第一个地址', () => {
    expect(
      getClientIp(
        headers({
          'x-forwarded-for': '203.0.113.9, 10.0.0.1',
          'x-real-ip': '1.1.1.1',
        })
      )
    ).toBe('203.0.113.9');
  });

  it('回退到 x-real-ip，再回退 unknown', () => {
    expect(getClientIp(headers({ 'x-real-ip': '198.51.100.7' }))).toBe(
      '198.51.100.7'
    );
    expect(getClientIp(headers({}))).toBe('unknown');
  });
});
