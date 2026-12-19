/**
 * 用户输入校验（注册、管理员建号、改密、登录）
 *
 * 目的：
 * 1. 防止超长 / 含分隔符的用户名破坏存储键布局（`u:{user}:pwd`、`u:{user}:fav:{key}`）
 * 2. 防止超长密码触发无意义的 PBKDF2 计算（DoS）
 * 3. 给新密码设置最低长度
 */

export const USERNAME_MAX_LENGTH = 32;
export const PASSWORD_MIN_LENGTH = 6;
export const PASSWORD_MAX_LENGTH = 128;
// 登录时只做上限校验，避免历史短密码用户被挡在门外
export const LOGIN_PASSWORD_MAX_LENGTH = 256;

// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

/**
 * 校验用户名。返回错误信息，合法时返回 null。
 */
export function validateUsername(value: unknown): string | null {
  if (typeof value !== 'string' || value.length === 0) {
    return '用户名不能为空';
  }
  if (value !== value.trim()) {
    return '用户名不能包含首尾空格';
  }
  if (value.length > USERNAME_MAX_LENGTH) {
    return `用户名不能超过 ${USERNAME_MAX_LENGTH} 个字符`;
  }
  // ':' 是存储键的分隔符，混入会破坏用户数据隔离
  if (value.includes(':')) {
    return '用户名不能包含冒号';
  }
  if (CONTROL_CHARS.test(value)) {
    return '用户名包含非法字符';
  }
  return null;
}

/**
 * 校验新密码（注册 / 管理员建号 / 改密）。返回错误信息，合法时返回 null。
 */
export function validateNewPassword(value: unknown): string | null {
  if (typeof value !== 'string' || value.length === 0) {
    return '密码不能为空';
  }
  if (value.length < PASSWORD_MIN_LENGTH) {
    return `密码至少 ${PASSWORD_MIN_LENGTH} 位`;
  }
  if (value.length > PASSWORD_MAX_LENGTH) {
    return `密码不能超过 ${PASSWORD_MAX_LENGTH} 位`;
  }
  if (CONTROL_CHARS.test(value)) {
    return '密码包含非法字符';
  }
  return null;
}

/**
 * 校验登录时提交的密码：只做类型与长度上限检查。
 */
export function validatePasswordInput(value: unknown): string | null {
  if (typeof value !== 'string' || value.length === 0) {
    return '密码不能为空';
  }
  if (value.length > LOGIN_PASSWORD_MAX_LENGTH) {
    return '密码长度非法';
  }
  return null;
}

/**
 * 定长字符串比较，避免逐字符提前返回带来的时序侧信道。
 */
export function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}
