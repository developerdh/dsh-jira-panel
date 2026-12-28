/**
 * Browser-safe client-side redaction, rule-aligned with
 * `@jira-bridge/core` `src/security/redactor.ts` (C-01: zero imports from core).
 */

export interface RedactResult {
  readonly text: string;
  readonly count: number;
}

const PEM_PRIVATE_KEY_RE =
  /-----BEGIN (?:(?:RSA|EC|OPENSSH|DSA|PGP|ENCRYPTED) )?PRIVATE KEY-----[\s\S]{16,16384}?-----END (?:(?:RSA|EC|OPENSSH|DSA|PGP|ENCRYPTED) )?PRIVATE KEY-----/g;

const AUTH_HEADER_RE =
  /\b(Authorization\s*:\s*(?:Bearer|Basic|Token)\s+)([^\s'"`<>]+)/gi;

const JWT_RE =
  /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{10,}\b/g;

const URI_PASSWORD_RE =
  /\b((?:mysql|postgresql|postgres|mongodb(?:\+srv)?|redis|rediss|amqp|amqps|ftp|ftps|https?):\/\/[^/\s:@"'<>]+:)([^/\s@"'<>]+)(@)/gi;

const JDBC_PASSWORD_RE =
  /(\bjdbc:[^\s"'<>]*?[;?&](?:password|pwd)=)([^;&\s"'<>]+)/gi;

const PLATFORM_SECRET_RULES: ReadonlyArray<{ re: RegExp; tag: string }> = [
  { re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, tag: '[REDACTED:AWS_KEY]' },
  { re: /\bLTAI[0-9A-Za-z]{16,24}\b/g, tag: '[REDACTED:ALIYUN_KEY]' },
  {
    re: /\b(?:gh[pousr]_[A-Za-z0-9_]{30,}|github_pat_[A-Za-z0-9_]{22,})\b/g,
    tag: '[REDACTED:GITHUB_TOKEN]',
  },
  { re: /\bglpat-[A-Za-z0-9_-]{20,}\b/g, tag: '[REDACTED:GITLAB_TOKEN]' },
  {
    re: /\bsk-(?:proj-|ant-api\d+-)?[A-Za-z0-9_-]{20,}\b/g,
    tag: '[REDACTED:API_KEY]',
  },
  { re: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g, tag: '[REDACTED:TOKEN]' },
];

const KV_SECRET_RE =
  /((?:\b(?:password|passwd|pwd|client_secret|app_secret|api_key|apikey|access_key|access_secret|private_key|secret_key|secret)\b|(?:密码|口令|密钥|秘钥))\s*[:：=]\s*)(?:(["'])([^"'\r\n]{1,256})\2|([\x21-\x7E]{2,256}))/gi;

const KV_TOKEN_RE =
  /((?:\b(?:access_token|refresh_token|auth_token|api_token|token)\b|令牌)\s*[:：=]\s*)(?:(["'])([^"'\r\n]{8,256})\2|([\x21-\x7E]{8,256}))/gi;

const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;

const ATTACHMENT_URL_RE =
  /https?:\/\/[^\s"'<>]*?(?:\/rest\/api\/\d+\/attachment\/|\/secure\/attachment\/|\/download\/attachments\/)[^\s"'<>]*/gi;

const SENSITIVE_FIELD_NAME_RE =
  /password|passwd|pwd|secret|token|credential|密码|口令|密钥|秘钥|令牌/i;

const TRAILING_PUNCT_RE = /([,;)\]}'"`>!?。；，、）]+)$/;

const PLACEHOLDER_LITERALS = new Set([
  'null',
  'undefined',
  'none',
  'nil',
  'n/a',
  'na',
  'empty',
  'true',
  'false',
  'yes',
  'no',
  'xxx',
  'xxxx',
  'xxxxx',
  'placeholder',
  'changeme',
  'your_password',
  'your_token',
  'your_api_key',
  'your_secret',
  '无',
  '空',
  '未设置',
  '见附件',
  '略',
  '待补充',
  '暂无',
]);

function isPlaceholderValue(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith('[REDACTED:')) return true;
  if (/^\*{2,}$/.test(trimmed) || /^\.{3,}$/.test(trimmed) || /^x{3,}$/i.test(trimmed)) {
    return true;
  }
  if (
    /^\$\{[^}]+\}$/.test(trimmed) ||
    /^\{\{[^}]+\}\}$/.test(trimmed) ||
    /^<[^>]+>$/.test(trimmed) ||
    /^%[A-Z0-9_]+%$/i.test(trimmed) ||
    /^\$[A-Z_][A-Z0-9_]*$/.test(trimmed)
  ) {
    return true;
  }
  return PLACEHOLDER_LITERALS.has(trimmed.toLowerCase());
}

function redactKeyValueMatch(
  full: string,
  prefix: string,
  quote: string | undefined,
  quotedVal: string | undefined,
  bareVal: string | undefined,
  tag: string,
  minLen: number,
): string {
  if (quote && quotedVal !== undefined) {
    if (quotedVal.trim().length < minLen || isPlaceholderValue(quotedVal)) return full;
    return `${prefix}${quote}${tag}${quote}`;
  }
  if (bareVal !== undefined) {
    if (isPlaceholderValue(bareVal)) return full;
    const trailingMatch = bareVal.match(TRAILING_PUNCT_RE);
    const trailing = trailingMatch ? trailingMatch[1] : '';
    const coreVal = trailing ? bareVal.slice(0, bareVal.length - trailing.length) : bareVal;
    if (coreVal.length < minLen || isPlaceholderValue(coreVal)) return full;
    return `${prefix}${tag}${trailing}`;
  }
  return full;
}

/** True when a custom/issue field name denotes a credential that must never be emitted verbatim. */
export function isSensitiveFieldName(name: string): boolean {
  return SENSITIVE_FIELD_NAME_RE.test(name);
}

/** Strips user email addresses and attachment download URLs from free text. */
export function stripSensitiveIdentifiers(text: string): RedactResult {
  let count = 0;
  const stripped = text
    .replace(ATTACHMENT_URL_RE, () => {
      count += 1;
      return '[REDACTED:ATTACHMENT_URL]';
    })
    .replace(EMAIL_RE, () => {
      count += 1;
      return '[REDACTED:EMAIL]';
    });
  return { text: stripped, count };
}

/** Redacts high-confidence secrets from free text and reports how many hits were replaced. */
export function redactSensitiveTextWithCount(text: string): RedactResult {
  if (!text || typeof text !== 'string') return { text, count: 0 };
  let out = text;
  let count = 0;

  const apply = (re: RegExp, replacement: string | ((...args: never[]) => string)): void => {
    const next = out.replace(re, replacement as never);
    if (next !== out) {
      count += Math.max(1, out.match(re)?.length ?? 0);
      out = next;
    }
  };

  apply(PEM_PRIVATE_KEY_RE, '[REDACTED:PRIVATE_KEY]');
  apply(AUTH_HEADER_RE, '$1[REDACTED:TOKEN]');
  apply(JWT_RE, '[REDACTED:JWT]');
  apply(URI_PASSWORD_RE, '$1[REDACTED:PASSWORD]$3');
  apply(JDBC_PASSWORD_RE, '$1[REDACTED:PASSWORD]');

  for (const rule of PLATFORM_SECRET_RULES) {
    apply(rule.re, rule.tag);
  }

  apply(
    KV_SECRET_RE,
    ((
      full: string,
      prefix: string,
      quote: string | undefined,
      quotedVal: string | undefined,
      bareVal: string | undefined,
    ) => {
      const isPwd = /password|passwd|pwd|密码|口令/i.test(prefix);
      return redactKeyValueMatch(
        full,
        prefix,
        quote,
        quotedVal,
        bareVal,
        isPwd ? '[REDACTED:PASSWORD]' : '[REDACTED:SECRET]',
        2,
      );
    }) as never,
  );

  apply(
    KV_TOKEN_RE,
    ((
      full: string,
      prefix: string,
      quote: string | undefined,
      quotedVal: string | undefined,
      bareVal: string | undefined,
    ) => redactKeyValueMatch(full, prefix, quote, quotedVal, bareVal, '[REDACTED:TOKEN]', 8)) as never,
  );

  return { text: out, count };
}

export function redactSensitiveText(text: string): string {
  return redactSensitiveTextWithCount(text).text;
}
