/**
 * @jest-environment node
 */
/* eslint-env jest */
import { webcrypto } from 'crypto';

import {
  generateLocalAuthToken,
  hmacSha256Hex,
  verifyLocalAuthToken,
} from '../auth';

const DAY = 24 * 60 * 60 * 1000;

// jest 的 node 环境不保证暴露 WebCrypto，测试内显式补齐
beforeAll(() => {
  if (!(globalThis as { crypto?: Crypto }).crypto?.subtle) {
    Object.defineProperty(globalThis, 'crypto', {
      value: webcrypto as unknown as Crypto,
      configurable: true,
    });
  }
});

describe('hmacSha256Hex', () => {
  it('与标准测试向量一致', async () => {
    await expect(
      hmacSha256Hex('The quick brown fox jumps over the lazy dog', 'key')
    ).resolves.toBe(
      'f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8'
    );
  });

  it('输出 64 位十六进制', async () => {
    await expect(hmacSha256Hex('local:v1:1', 'secret')).resolves.toMatch(
      /^[0-9a-f]{64}$/
    );
  });
});

describe('generateLocalAuthToken', () => {
  it('令牌不可逆推出站点口令', async () => {
    const token = await generateLocalAuthToken(1700000000000, 'my-password');
    expect(token).toMatch(/^[0-9a-f]{64}$/);
    expect(token).not.toContain('my-password');
    // 相同输入稳定
    await expect(
      generateLocalAuthToken(1700000000000, 'my-password')
    ).resolves.toBe(token);
  });

  it('不同时间戳 / 不同口令生成不同令牌', async () => {
    const a = await generateLocalAuthToken(1700000000000, 'pw');
    const b = await generateLocalAuthToken(1700000000001, 'pw');
    const c = await generateLocalAuthToken(1700000000000, 'other');
    expect(a).not.toBe(b);
    expect(a).not.toBe(c);
  });
});

describe('verifyLocalAuthToken', () => {
  it('有效令牌通过校验', async () => {
    const timestamp = Date.now();
    const token = await generateLocalAuthToken(timestamp, 'pw');
    await expect(
      verifyLocalAuthToken({ token, timestamp }, 'pw')
    ).resolves.toBe(true);
  });

  it('口令不匹配时拒绝', async () => {
    const timestamp = Date.now();
    const token = await generateLocalAuthToken(timestamp, 'pw');
    await expect(
      verifyLocalAuthToken({ token, timestamp }, 'other-pw')
    ).resolves.toBe(false);
  });

  it('缺失字段或格式非法时拒绝', async () => {
    const timestamp = Date.now();
    const token = await generateLocalAuthToken(timestamp, 'pw');
    await expect(verifyLocalAuthToken(null, 'pw')).resolves.toBe(false);
    await expect(verifyLocalAuthToken({}, 'pw')).resolves.toBe(false);
    await expect(verifyLocalAuthToken({ token }, 'pw')).resolves.toBe(false);
    await expect(verifyLocalAuthToken({ timestamp }, 'pw')).resolves.toBe(
      false
    );
    await expect(
      verifyLocalAuthToken({ token: token.slice(0, 10), timestamp }, 'pw')
    ).resolves.toBe(false);
  });

  it('超过 7 天的令牌失效', async () => {
    const stale = Date.now() - 7 * DAY - 1000;
    const token = await generateLocalAuthToken(stale, 'pw');
    await expect(
      verifyLocalAuthToken({ token, timestamp: stale }, 'pw')
    ).resolves.toBe(false);
  });

  it('拒绝未来时间戳（防重放/伪造）', async () => {
    const future = Date.now() + 60 * 1000;
    const token = await generateLocalAuthToken(future, 'pw');
    await expect(
      verifyLocalAuthToken({ token, timestamp: future }, 'pw')
    ).resolves.toBe(false);
  });

  it('篡改时间戳后签名失效', async () => {
    const timestamp = Date.now();
    const token = await generateLocalAuthToken(timestamp, 'pw');
    await expect(
      verifyLocalAuthToken({ token, timestamp: timestamp - 1 }, 'pw')
    ).resolves.toBe(false);
  });
});
