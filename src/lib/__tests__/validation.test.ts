/* eslint-env jest */
import {
  constantTimeEqual,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  USERNAME_MAX_LENGTH,
  validateNewPassword,
  validatePasswordInput,
  validateUsername,
} from '../validation';

describe('validateUsername', () => {
  it('接受普通与中文用户名', () => {
    expect(validateUsername('alice')).toBeNull();
    expect(validateUsername('张三')).toBeNull();
    expect(validateUsername('a_b-1')).toBeNull();
  });

  it('拒绝空值、超长、首尾空格与冒号', () => {
    expect(validateUsername('')).not.toBeNull();
    expect(validateUsername(undefined)).not.toBeNull();
    expect(validateUsername(123)).not.toBeNull();
    expect(
      validateUsername('x'.repeat(USERNAME_MAX_LENGTH + 1))
    ).not.toBeNull();
    expect(validateUsername(' alice')).not.toBeNull();
    expect(validateUsername('a:b')).not.toBeNull();
  });

  it('拒绝控制字符', () => {
    expect(validateUsername('a\u0000b')).not.toBeNull();
    expect(validateUsername('a\nb')).not.toBeNull();
  });
});

describe('validateNewPassword', () => {
  it('接受符合长度要求的密码', () => {
    expect(validateNewPassword('123456')).toBeNull();
    expect(validateNewPassword('x'.repeat(PASSWORD_MAX_LENGTH))).toBeNull();
    expect(validateNewPassword('中文密码可以吗')).toBeNull();
  });

  it('拒绝空值、过短、过长与控制字符', () => {
    expect(validateNewPassword('')).not.toBeNull();
    expect(validateNewPassword('12345')).not.toBeNull();
    expect(
      validateNewPassword('x'.repeat(PASSWORD_MAX_LENGTH + 1))
    ).not.toBeNull();
    expect(validateNewPassword('abc\u0007def')).not.toBeNull();
    expect(validateNewPassword(undefined)).not.toBeNull();
    expect(PASSWORD_MIN_LENGTH).toBe(6);
  });
});

describe('validatePasswordInput', () => {
  it('登录只限制类型与上限，兼容历史短密码', () => {
    expect(validatePasswordInput('123')).toBeNull();
    expect(validatePasswordInput('x'.repeat(256))).toBeNull();
    expect(validatePasswordInput('x'.repeat(257))).not.toBeNull();
    expect(validatePasswordInput('')).not.toBeNull();
    expect(validatePasswordInput(null)).not.toBeNull();
  });
});

describe('constantTimeEqual', () => {
  it('仅完全相等时返回 true', () => {
    expect(constantTimeEqual('abc', 'abc')).toBe(true);
    expect(constantTimeEqual('abc', 'abd')).toBe(false);
    expect(constantTimeEqual('abc', 'ab')).toBe(false);
    expect(constantTimeEqual('', '')).toBe(true);
  });
});
