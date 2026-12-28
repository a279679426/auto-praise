const sensitiveKey =
  /password|secret|token|authorization|cookie|api[-_]?key|database[-_]?url/i;

function redactText(value: string): string {
  let text = value
    .replace(
      /((?:postgres(?:ql)?|redis|https?):\/\/)[^\s/@]+@/gi,
      '$1[已脱敏]@',
    )
    .replace(/\bBearer\s+[^\s,;]+/gi, 'Bearer [已脱敏]')
    .replace(
      /((?:password|secret|token|api[_-]?key|authorization|cookie)\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi,
      '$1[已脱敏]',
    );
  for (const [key, secret] of Object.entries(process.env)) {
    if (sensitiveKey.test(key) && secret && secret.length >= 6)
      text = text.split(secret).join('[已脱敏]');
  }
  return text;
}

export function redactLogValue(
  value: unknown,
  seen = new WeakSet<object>(),
): unknown {
  if (typeof value === 'string') return redactText(value);
  if (typeof value !== 'object' || value === null) return value;
  if (seen.has(value)) return '[循环引用]';
  seen.add(value);
  if (value instanceof Error) {
    return {
      name: value.name,
      message: redactText(value.message),
      stack: redactText(value.stack ?? ''),
    };
  }
  if (Array.isArray(value))
    return value.map((item) => redactLogValue(item, seen));
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key,
      sensitiveKey.test(key) ? '[已脱敏]' : redactLogValue(item, seen),
    ]),
  );
}
