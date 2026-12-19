/* eslint-disable no-console */
/**
 * 密码哈希工具（Edge / Node 通用，依赖 WebCrypto）
 *
 * 存储格式：pbkdf2$sha256$<iterations>$<saltHex>$<hashHex>
 * - 新密码一律使用 PBKDF2-SHA256 存储
 * - 旧版本明文密码在首次校验成功后会惰性升级为哈希
 */

const ALGORITHM = 'pbkdf2';
const DIGEST = 'sha256';
const ITERATIONS = 100000;
const SALT_BYTES = 16;
const KEY_BITS = 256;

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function fromHex(hex: string): Uint8Array {
  if (!/^[0-9a-f]+$/i.test(hex) || hex.length % 2 !== 0) {
    throw new Error('无效的十六进制字符串');
  }
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

async function derive(
  password: string,
  salt: Uint8Array,
  iterations: number
): Promise<Uint8Array> {
  const encoder = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    KEY_BITS
  );
  return new Uint8Array(bits);
}

// 定长比较，避免逐字节提前返回
function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

export function isHashedPassword(stored: string): boolean {
  return stored.startsWith(`${ALGORITHM}$`);
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const hash = await derive(password, salt, ITERATIONS);
  return `${ALGORITHM}$${DIGEST}$${ITERATIONS}$${toHex(salt)}$${toHex(hash)}`;
}

/**
 * 校验密码。
 * needsUpgrade 为 true 表示命中的是旧版明文存储，调用方应写回哈希。
 */
export async function verifyPassword(
  password: string,
  stored: string
): Promise<{ valid: boolean; needsUpgrade: boolean }> {
  if (!stored) {
    return { valid: false, needsUpgrade: false };
  }

  if (!isHashedPassword(stored)) {
    // 兼容旧数据：明文比较
    const valid = stored === password;
    return { valid, needsUpgrade: valid };
  }

  try {
    const parts = stored.split('$');
    if (parts.length !== 5) {
      return { valid: false, needsUpgrade: false };
    }
    const iterations = parseInt(parts[2], 10);
    if (!Number.isFinite(iterations) || iterations <= 0) {
      return { valid: false, needsUpgrade: false };
    }
    const salt = fromHex(parts[3]);
    const expected = fromHex(parts[4]);
    const actual = await derive(password, salt, iterations);
    return { valid: constantTimeEqual(actual, expected), needsUpgrade: false };
  } catch (err) {
    console.error('校验密码哈希失败:', err);
    return { valid: false, needsUpgrade: false };
  }
}
