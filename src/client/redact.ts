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

export interface MockEnvironmentOptions {
  /** Additional exact (case-insensitive) words to keep verbatim. */
  readonly allowedWords?: readonly string[];
}

const SAFE_ENV_WORDS = new Set([
  'dev', 'sit', 'uat', 'prod', 'staging', 'stage', 'test', 'testing', 'local', 'localhost',
  'windows', 'linux', 'macos', 'mac', 'chrome', 'firefox', 'safari', 'edge',
  'ios', 'android', 'web', 'h5', 'pc', 'mobile', 'desktop', 'server', 'client',
  'http', 'https', 'api', 'ui', 'ux', 'db', 'ci', 'cd', 'jira', 'default',
  'true', 'false', 'yes', 'no', 'ok', 'na', 'none', 'null', 'beta', 'alpha', 'rc',
  'release', 'master', 'main', 'develop', 'feature', 'bugfix', 'hotfix', 'cn', 'en',
  'zh', 'us', 'eu', 'ap', 'amd64', 'arm64', 'x86', 'x64', 'utf8', 'json', 'yaml',
]);

const SAFE_SLASH_PAIRS = new Set([
  'ios/android', 'android/ios', 'h5/web', 'web/h5', 'dev/sit', 'sit/uat', 'uat/prod',
  'dev/test', 'dev/prod', 'sit/prod', 'mac/windows', 'windows/linux', 'linux/macos',
  'client/server', 'frontend/backend', 'pc/mobile', 'web/mobile',
]);

const SHORT_VERSION_RE = /^v?\d{1,3}(?:\.\d{1,3}){1,3}$/i;
const YEAR_OR_SHORT_NUM_RE = /^(?:(?:19|20)\d{2}|\d{1,5})$/;
const URL_STOP = '\\s"\'<>?,，;；。！!()（）\\[\\]【】|\\u4e00-\\u9fff';
const JDBC_URL_RE = new RegExp(`\\bjdbc:[^${URL_STOP}]+`, 'gi');
const STD_URL_RE = new RegExp(
  `\\b(?:https?|ftps?|redis|rediss|amqps?|mongodb(?:\\+srv)?|mysql|postgresql|postgres|ssh|smb|file|ldap|ldaps|ws|wss|tcp|udp):\\/\\/[^${URL_STOP}]+`,
  'gi',
);
const IPV6_BRACKET_RE = /\[[0-9A-Fa-f:]{2,45}\](?::\d{1,5})?/g;
const IPV6_BARE_RE = /(^|[^\w:])((?:[0-9A-Fa-f]{0,4}:){2,7}[0-9A-Fa-f]{0,4}(?:\/\d{1,3})?)(?![0-9A-Za-z:])/g;
const IPV4_RE = /(^|[^\d.])((?:\d{1,3}\s*\.\s*){3}\d{1,3}(?:\s*:\s*\d{1,5})?(?:\/\d{1,2})?)(?![\d.])/g;
const HOST_PORT_RE = /\b([A-Za-z_][A-Za-z0-9_.-]{0,31}:\d{1,5})\b/g;
const BARE_DOMAIN_RE = /\b((?:[A-Za-z0-9]{1,8}\.){1,4}[A-Za-z]{2,8})\b/g;
const SLASH_PAIR_RE = /\b([A-Za-z0-9_.-]{1,24}\/[A-Za-z0-9_!@#$%^&*+~=-]{1,24})\b/g;
const KEY_LABEL_RE =
  /((?:\b(?:password|passwd|pwd|secret|token|api_?key|access_?key|user(?:name)?|login|port)\b|密码|口令|账号|用户名|端口)\s*[:= ]\s*)([^\s,，;；、。"'<>!?！？()（）\[\]【】]{2,64})/gi;
const TOKEN_SCAN_RE = /\u0000P\d+\u0000|[A-Za-z0-9_!@#$%^&*+./~-]{2,}/g;
const PLACEHOLDER_RESTORE_RE = /\u0000P(\d+)\u0000/g;

function maskKeepEnds(token: string): string {
  if (token.length < 5) return '***';
  const first = token.match(/[A-Za-z0-9]/)?.[0] ?? '';
  const last = [...token].reverse().join('').match(/[A-Za-z0-9]/)?.[0] ?? '';
  return first && last ? `${first}***${last}` : '***';
}

function normalizeFullWidth(text: string): string {
  return text
    .replace(/[\uFF01-\uFF5E]/g, (ch) =>
      ch === '（' || ch === '）' ? ch : String.fromCharCode(ch.charCodeAt(0) - 0xfee0),
    )
    .replace(/\u3000/g, ' ');
}

type ProtectFn = (match: string, ...args: unknown[]) => string;

function maskIpv4(raw: string): string {
  const trimmed = raw.trim();
  if (/\s/.test(trimmed)) return '***';
  const match = trimmed.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(:(\d{1,5}))?(\/(\d{1,2}))?$/);
  if (!match) return '***';
  const [, first, , , last, portPart, , cidrPart] = match;
  return `${first}.*.*.${last}${portPart ? ':***' : ''}${cidrPart ? '/***' : ''}`;
}

function maskDomain(raw: string): string {
  const parts = raw.split('.');
  if (parts.length < 2) return maskKeepEnds(raw);
  const firstCh = parts[0].match(/[A-Za-z0-9]/)?.[0] ?? '';
  const maskedFirst = firstCh ? `${firstCh}***` : '***';
  const last = parts[parts.length - 1];
  return parts.length === 2 ? `${maskedFirst}.${last}` : `${maskedFirst}.***.${last}`;
}

function maskHost(raw: string): string {
  if (!raw) return '***';
  if (raw.startsWith('[') && raw.endsWith(']')) return '[***]';
  if (/^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(raw)) return maskIpv4(raw);
  if (raw.includes('.')) return maskDomain(raw);
  return maskKeepEnds(raw);
}

function maskUrl(raw: string): string {
  const schemeIdx = raw.indexOf('://');
  if (schemeIdx === -1) {
    const colonIdx = raw.indexOf(':');
    return colonIdx > 0 ? `${raw.slice(0, colonIdx + 1)}***` : '***';
  }
  const scheme = raw.slice(0, schemeIdx + 3);
  const rest = raw.slice(schemeIdx + 3);
  const pathMatch = rest.search(/[/?#]/);
  const authority = pathMatch === -1 ? rest : rest.slice(0, pathMatch);
  const suffix = pathMatch === -1 ? '' : rest.slice(pathMatch);

  const atIdx = authority.lastIndexOf('@');
  const userinfoPart = atIdx === -1 ? '' : '***@';
  const hostPort = atIdx === -1 ? authority : authority.slice(atIdx + 1);

  let host = hostPort;
  let hasPort = false;
  if (hostPort.startsWith('[')) {
    const closeIdx = hostPort.indexOf(']');
    if (closeIdx === -1) return `${scheme}${userinfoPart}***`;
    host = hostPort.slice(0, closeIdx + 1);
    hasPort = hostPort.slice(closeIdx + 1).startsWith(':');
  } else {
    const colonIdx = hostPort.lastIndexOf(':');
    if (colonIdx !== -1) {
      host = hostPort.slice(0, colonIdx);
      hasPort = true;
    }
  }

  let maskedSuffix = '';
  if (suffix === '/') {
    maskedSuffix = '/';
  } else if (suffix.length > 0) {
    maskedSuffix = suffix.startsWith('/') ? '/***' : '***';
  }
  return `${scheme}${userinfoPart}${maskHost(host)}${hasPort ? ':***' : ''}${maskedSuffix}`;
}

function maskEmail(raw: string): string {
  const atIdx = raw.lastIndexOf('@');
  if (atIdx === -1) return '***';
  return `${maskKeepEnds(raw.slice(0, atIdx))}@${maskDomain(raw.slice(atIdx + 1))}`;
}

function maskHostPort(raw: string): string {
  const colonIdx = raw.lastIndexOf(':');
  if (colonIdx === -1) return maskHost(raw);
  return `${maskHost(raw.slice(0, colonIdx))}:***`;
}

/**
 * Browser-safe, rule-aligned port of `@jira-bridge/core` `mockEnvironmentText`.
 * High-confidence secrets become `[REDACTED:...]`; addresses preserve protocol
 * and anchor segments while masking middle segments, ports, paths, credentials
 * and non-whitelisted tokens. All regexes are linear-time.
 */
export function mockEnvironmentText(input: string, options?: MockEnvironmentOptions): string {
  if (!input || typeof input !== 'string') return input;
  const placeholders: string[] = [];
  const protect = (value: string): string => {
    const idx = placeholders.push(value) - 1;
    return `\u0000P${idx}\u0000`;
  };
  const apply = (text: string, re: RegExp, replacement: string | ProtectFn): string =>
    text.replace(re, ((match: string, ...args: unknown[]) => {
      const next = typeof replacement === 'string' ? replacement : replacement(match, ...args);
      return protect(next);
    }) as never);

  let out = input;

  out = apply(out, PEM_PRIVATE_KEY_RE, '[REDACTED:PRIVATE_KEY]');
  out = apply(out, AUTH_HEADER_RE, (_m, prefix: unknown) => `${String(prefix)}[REDACTED:TOKEN]`);
  out = apply(out, JWT_RE, '[REDACTED:JWT]');
  for (const rule of PLATFORM_SECRET_RULES) {
    out = apply(out, rule.re, rule.tag);
  }
  out = apply(
    out,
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
    }) as ProtectFn,
  );
  out = apply(
    out,
    KV_TOKEN_RE,
    ((
      full: string,
      prefix: string,
      quote: string | undefined,
      quotedVal: string | undefined,
      bareVal: string | undefined,
    ) => redactKeyValueMatch(full, prefix, quote, quotedVal, bareVal, '[REDACTED:TOKEN]', 8)) as ProtectFn,
  );

  out = normalizeFullWidth(out);

  out = apply(out, JDBC_URL_RE, (m) => maskUrl(m));
  out = apply(out, STD_URL_RE, (m) => maskUrl(m));
  out = apply(out, EMAIL_RE, (m) => maskEmail(m));
  out = apply(out, IPV6_BRACKET_RE, (m) => (m.includes(']:') ? '[***]:***' : '[***]'));
  out = apply(out, IPV6_BARE_RE, (_m, prefix: unknown) => `${String(prefix)}***`);
  out = apply(out, IPV4_RE, (_m, prefix: unknown, addr: unknown) => `${String(prefix)}${maskIpv4(String(addr))}`);
  out = apply(out, HOST_PORT_RE, (m) => maskHostPort(m));
  out = apply(out, BARE_DOMAIN_RE, (m) => maskDomain(m));

  out = apply(out, SLASH_PAIR_RE, (match) =>
    SAFE_SLASH_PAIRS.has(match.toLowerCase()) ? match : '***',
  );
  out = apply(out, KEY_LABEL_RE, (_m, prefix: unknown) => {
    const label = String(prefix).trimEnd().replace(/[:=]$/, '');
    return `${label}:***`;
  });

  const allowed = new Set(SAFE_ENV_WORDS);
  for (const word of options?.allowedWords ?? []) allowed.add(word.toLowerCase());
  out = out.replace(TOKEN_SCAN_RE, (token) => {
    if (/^\u0000P\d+\u0000$/.test(token)) return token;
    const lower = token.toLowerCase();
    if (allowed.has(lower) || SHORT_VERSION_RE.test(token) || YEAR_OR_SHORT_NUM_RE.test(token)) {
      return token;
    }
    return maskKeepEnds(token);
  });

  return out.replace(PLACEHOLDER_RESTORE_RE, (_m, idx: string) => placeholders[Number(idx)] ?? '***');
}
