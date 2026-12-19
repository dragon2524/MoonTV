/* eslint-disable no-console,@typescript-eslint/no-explicit-any */
import { NextRequest, NextResponse } from 'next/server';

import { generateLocalAuthToken, hmacSha256Hex } from '@/lib/auth';
import { getConfig } from '@/lib/config';
import { db } from '@/lib/db';
import { consumeRateLimit, getClientIp } from '@/lib/rate-limit';
import {
  constantTimeEqual,
  USERNAME_MAX_LENGTH,
  validatePasswordInput,
} from '@/lib/validation';

export const runtime = 'edge';

// 登录限流：同一来源 5 分钟内最多 10 次尝试，抬高撞库成本
const LOGIN_WINDOW_MS = 5 * 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 10;

// 读取存储类型环境变量，默认 localstorage
const STORAGE_TYPE =
  (process.env.NEXT_PUBLIC_STORAGE_TYPE as
    | 'localstorage'
    | 'redis'
    | 'd1'
    | 'upstash'
    | undefined) || 'localstorage';

function tooManyRequests(retryAfter: number) {
  return NextResponse.json(
    { error: '尝试过于频繁，请稍后再试' },
    { status: 429, headers: { 'Retry-After': String(retryAfter) } }
  );
}

// 生成认证Cookie（带签名）
async function generateAuthCookie(
  username?: string,
  role?: 'owner' | 'admin' | 'user'
): Promise<string> {
  const authData: any = { role: role || 'user' };

  if (username && process.env.PASSWORD) {
    authData.username = username;
    // 使用密码作为密钥对用户名进行签名
    authData.signature = await hmacSha256Hex(username, process.env.PASSWORD);
    authData.timestamp = Date.now(); // 添加时间戳防重放攻击
  }

  return encodeURIComponent(JSON.stringify(authData));
}

export async function POST(req: NextRequest) {
  try {
    // 本地 / localStorage 模式——仅校验固定密码
    if (STORAGE_TYPE === 'localstorage') {
      const envPassword = process.env.PASSWORD;

      // 未配置 PASSWORD 时直接放行
      if (!envPassword) {
        const response = NextResponse.json({ ok: true });

        // 清除可能存在的认证cookie
        response.cookies.set('auth', '', {
          path: '/',
          expires: new Date(0),
          sameSite: 'lax', // 改为 lax 以支持 PWA
          httpOnly: false, // PWA 需要客户端可访问
          secure: false, // 根据协议自动设置
        });

        return response;
      }

      const { password } = await req.json();

      const passwordError = validatePasswordInput(password);
      if (passwordError) {
        return NextResponse.json({ error: passwordError }, { status: 400 });
      }

      const rateLimit = consumeRateLimit(
        `login:${getClientIp(req.headers)}`,
        LOGIN_MAX_ATTEMPTS,
        LOGIN_WINDOW_MS
      );
      if (!rateLimit.allowed) {
        return tooManyRequests(rateLimit.retryAfter);
      }

      // 定长比较，避免通过响应时间推测口令
      if (!constantTimeEqual(password, envPassword)) {
        return NextResponse.json(
          { ok: false, error: '密码错误' },
          { status: 401 }
        );
      }

      // 验证成功，设置认证cookie
      // localstorage 模式只保存不可逆令牌，不再把明文口令写进 cookie
      const response = NextResponse.json({ ok: true });
      const timestamp = Date.now();
      const token = await generateLocalAuthToken(timestamp, envPassword);
      const cookieValue = encodeURIComponent(
        JSON.stringify({ role: 'user', token, timestamp })
      );
      const expires = new Date();
      expires.setDate(expires.getDate() + 7); // 7天过期

      response.cookies.set('auth', cookieValue, {
        path: '/',
        expires,
        sameSite: 'lax', // 改为 lax 以支持 PWA
        httpOnly: true, // 令牌仅服务端可见，避免被脚本窃取
        secure: false, // 根据协议自动设置
      });

      return response;
    }

    // 数据库 / redis 模式——校验用户名并尝试连接数据库
    const { username, password } = await req.json();

    if (!username || typeof username !== 'string') {
      return NextResponse.json({ error: '用户名不能为空' }, { status: 400 });
    }
    if (username.length > USERNAME_MAX_LENGTH) {
      return NextResponse.json({ error: '用户名或密码错误' }, { status: 401 });
    }
    const passwordError = validatePasswordInput(password);
    if (passwordError) {
      return NextResponse.json({ error: passwordError }, { status: 400 });
    }

    // 限流维度带上用户名，避免同一出口 IP 下误伤其他用户
    const rateLimit = consumeRateLimit(
      `login:${getClientIp(req.headers)}:${username}`,
      LOGIN_MAX_ATTEMPTS,
      LOGIN_WINDOW_MS
    );
    if (!rateLimit.allowed) {
      return tooManyRequests(rateLimit.retryAfter);
    }

    // 可能是站长，直接读环境变量
    if (
      username === process.env.USERNAME &&
      constantTimeEqual(password, process.env.PASSWORD || '')
    ) {
      // 验证成功，设置认证cookie
      const response = NextResponse.json({ ok: true });
      const cookieValue = await generateAuthCookie(username, 'owner'); // 数据库模式不包含 password
      const expires = new Date();
      expires.setDate(expires.getDate() + 7); // 7天过期

      response.cookies.set('auth', cookieValue, {
        path: '/',
        expires,
        sameSite: 'lax', // 改为 lax 以支持 PWA
        httpOnly: false, // PWA 需要客户端可访问
        secure: false, // 根据协议自动设置
      });

      return response;
    } else if (username === process.env.USERNAME) {
      return NextResponse.json({ error: '用户名或密码错误' }, { status: 401 });
    }

    const config = await getConfig();
    const user = config.UserConfig.Users.find((u) => u.username === username);
    if (user && user.banned) {
      return NextResponse.json({ error: '用户被封禁' }, { status: 401 });
    }

    // 校验用户密码
    try {
      const pass = await db.verifyUser(username, password);
      if (!pass) {
        return NextResponse.json(
          { error: '用户名或密码错误' },
          { status: 401 }
        );
      }

      // 验证成功，设置认证cookie
      const response = NextResponse.json({ ok: true });
      const cookieValue = await generateAuthCookie(
        username,
        user?.role || 'user'
      ); // 数据库模式不包含 password
      const expires = new Date();
      expires.setDate(expires.getDate() + 7); // 7天过期

      response.cookies.set('auth', cookieValue, {
        path: '/',
        expires,
        sameSite: 'lax', // 改为 lax 以支持 PWA
        httpOnly: false, // PWA 需要客户端可访问
        secure: false, // 根据协议自动设置
      });

      return response;
    } catch (err) {
      console.error('数据库验证失败', err);
      return NextResponse.json({ error: '数据库错误' }, { status: 500 });
    }
  } catch (error) {
    console.error('登录接口异常', error);
    return NextResponse.json({ error: '服务器错误' }, { status: 500 });
  }
}
