export function tokenTtlSeconds(value: string): number {
  const match = /^([1-9]\d*)(s|m|h|d)$/.exec(value);
  if (!match) throw new Error('令牌有效期配置无效');
  const multiplier: Record<string, number> = { s: 1, m: 60, h: 3600, d: 86400 };
  const seconds = Number(match[1]) * multiplier[match[2]!]!;
  if (!Number.isSafeInteger(seconds)) throw new Error('令牌有效期超出允许范围');
  return seconds;
}
