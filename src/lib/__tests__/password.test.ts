/**
 * @jest-environment node
 */
/* eslint-env jest */
import { webcrypto } from 'crypto';

import { hashPassword, isHashedPassword, verifyPassword } from '../password';

// jest 的 node 环境不保证暴露 WebCrypto，测试内显式补齐
beforeAll(() => {
  if (!(globalThis as { crypto?: Crypto }).crypto?.subtle) {
    Object.defineProperty(globalThis, 'crypto', {
      value: webcrypto as unknown as Crypto,
      configurable: true,
    });
  }
});

describe('hashPassword', () => {
  it('输出 pbkdf2$sha256$迭代次数$盐$哈希 格式', async () => {
    const hashed = await hashPassword('p@ssw0rd');
    expect(hashed).toMatch(
      /^pbkdf2\$sha256\$100000\$[0-9a-f]{32}\$[0-9a-f]{64}$/
    );
    expect(isHashedPassword(hashed)).toBe(true);
  });

  it('每次哈希使用不同盐，结果不相同', async () => {
    const first = await hashPassword('same-password');
    const second = await hashPassword('same-password');
    expect(first).not.toEqual(second);
    // 但都能通过校验
    await expect(verifyPassword('same-password', first)).resolves.toEqual({
      valid: true,
      needsUpgrade: false,
    });
    await expect(verifyPassword('same-password', second)).resolves.toEqual({
      valid: true,
      needsUpgrade: false,
    });
  });
});

describe('verifyPassword', () => {
  it('正确密码通过，错误密码拒绝', async () => {
    const hashed = await hashPassword('correct');
    await expect(verifyPassword('correct', hashed)).resolves.toEqual({
      valid: true,
      needsUpgrade: false,
    });
    await expect(verifyPassword('wrong', hashed)).resolves.toEqual({
      valid: false,
      needsUpgrade: false,
    });
  });

  it('兼容旧明文密码，并提示需要升级', async () => {
    await expect(verifyPassword('legacy-pass', 'legacy-pass')).resolves.toEqual(
      {
        valid: true,
        needsUpgrade: true,
      }
    );
    await expect(verifyPassword('other', 'legacy-pass')).resolves.toEqual({
      valid: false,
      needsUpgrade: false,
    });
  });

  it('拒绝空值与格式异常的数据', async () => {
    // 格式异常时 verifyPassword 会记录错误日志，测试内静音
    const consoleError = jest
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);

    await expect(verifyPassword('x', '')).resolves.toEqual({
      valid: false,
      needsUpgrade: false,
    });
    await expect(
      verifyPassword('x', 'pbkdf2$sha256$abc$zz$yy')
    ).resolves.toEqual({
      valid: false,
      needsUpgrade: false,
    });
    await expect(verifyPassword('x', 'pbkdf2$sha256$0$00$00')).resolves.toEqual(
      {
        valid: false,
        needsUpgrade: false,
      }
    );
    await expect(
      verifyPassword('x', 'pbkdf2$sha256$1000$zz$zz')
    ).resolves.toEqual({
      valid: false,
      needsUpgrade: false,
    });

    consoleError.mockRestore();
  });

  it('哈希被篡改后校验失败', async () => {
    const hashed = await hashPassword('tamper-me');
    const tampered = hashed.slice(0, -1) + (hashed.endsWith('0') ? '1' : '0');
    await expect(verifyPassword('tamper-me', tampered)).resolves.toEqual({
      valid: false,
      needsUpgrade: false,
    });
  });
});
