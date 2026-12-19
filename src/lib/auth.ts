import { NextRequest } from 'next/server';

// localstorage 模式认证令牌有效期（与 cookie 的 7 天保持一致）
const LOCAL_AUTH_MAX_AGE = 7 * 24 * 60 * 60 * 1000;

/**
 * 使用站点口令对数据做 HMAC-SHA256，返回十六进制签名。
 * 用于生成/校验 localstorage 模式的不可逆认证令牌。
 */
export async function hmacSha256Hex(
  data: string,
  secret: string
): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(data));
  return Array.from(new Uint8Array(signature))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * 生成 localstorage 模式的认证令牌：token = HMAC(PASSWORD, `local:v1:${timestamp}`)
 * cookie 中不再保存明文密码，令牌不可逆推口令。
 */
export async function generateLocalAuthToken(
  timestamp: number,
  secret: string
): Promise<string> {
  return hmacSha256Hex(`local:v1:${timestamp}`, secret);
}

/**
 * 校验 localstorage 模式的认证令牌（签名 + 有效期）。
 */
export async function verifyLocalAuthToken(
  authData: { token?: string; timestamp?: number } | null,
  secret: string
): Promise<boolean> {
  if (!authData?.token || !authData.timestamp) return false;
  const age = Date.now() - authData.timestamp;
  if (!Number.isFinite(age) || age < 0 || age > LOCAL_AUTH_MAX_AGE) {
    return false;
  }
  try {
    const expected = await generateLocalAuthToken(authData.timestamp, secret);
    if (expected.length !== authData.token.length) return false;
    // 定长比较
    let diff = 0;
    for (let i = 0; i < expected.length; i++) {
      diff |= expected.charCodeAt(i) ^ authData.token.charCodeAt(i);
    }
    return diff === 0;
  } catch {
    return false;
  }
}

// 从cookie获取认证信息 (服务端使用)
export function getAuthInfoFromCookie(request: NextRequest): {
  password?: string;
  username?: string;
  signature?: string;
  timestamp?: number;
  token?: string;
} | null {
  const authCookie = request.cookies.get('auth');

  if (!authCookie) {
    return null;
  }

  try {
    const decoded = decodeURIComponent(authCookie.value);
    const authData = JSON.parse(decoded);
    return authData;
  } catch (error) {
    return null;
  }
}

// 从cookie获取认证信息 (客户端使用)
export function getAuthInfoFromBrowserCookie(): {
  password?: string;
  username?: string;
  signature?: string;
  timestamp?: number;
  role?: 'owner' | 'admin' | 'user';
} | null {
  if (typeof window === 'undefined') {
    return null;
  }

  try {
    // 解析 document.cookie
    const cookies = document.cookie.split(';').reduce((acc, cookie) => {
      const trimmed = cookie.trim();
      const firstEqualIndex = trimmed.indexOf('=');

      if (firstEqualIndex > 0) {
        const key = trimmed.substring(0, firstEqualIndex);
        const value = trimmed.substring(firstEqualIndex + 1);
        if (key && value) {
          acc[key] = value;
        }
      }

      return acc;
    }, {} as Record<string, string>);

    const authCookie = cookies['auth'];
    if (!authCookie) {
      return null;
    }

    // 处理可能的双重编码
    let decoded = decodeURIComponent(authCookie);

    // 如果解码后仍然包含 %，说明是双重编码，需要再次解码
    if (decoded.includes('%')) {
      decoded = decodeURIComponent(decoded);
    }

    const authData = JSON.parse(decoded);
    return authData;
  } catch (error) {
    return null;
  }
}
