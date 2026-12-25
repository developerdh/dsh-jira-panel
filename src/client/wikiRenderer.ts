export interface WikiAttachmentRef {
  filename: string;
  content: string;
}

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function isSafeHttpUrl(url: string): boolean {
  const trimmed = url.trim();
  return /^https?:\/\/[^\s"'<>]+$/i.test(trimmed);
}

function buildSafeAnchor(href: string, label: string): string {
  const safeHref = escapeHtml(href.trim());
  const safeLabel = escapeHtml(label);
  return `<a href="${safeHref}" target="_blank" rel="noopener noreferrer">${safeLabel}</a>`;
}

function findAttachmentUrl(
  filename: string,
  attachments?: readonly WikiAttachmentRef[],
): string | undefined {
  if (!attachments || attachments.length === 0) return undefined;
  const matched = attachments.find((a) => a.filename === filename);
  if (!matched || !isSafeHttpUrl(matched.content)) return undefined;
  return matched.content;
}

function renderInline(rawLine: string, attachments?: readonly WikiAttachmentRef[]): string {
  // First protect inline code {{...}}, links [...], and !filename! via placeholders
  const tokens: string[] = [];
  const stash = (html: string): string => {
    const idx = tokens.length;
    tokens.push(html);
    return `\u0000T${idx}\u0000`;
  };

  let s = rawLine;

  // 1. Inline monospace {{...}}
  s = s.replace(/\{\{([^}]+)\}\}/g, (_m, inner: string) =>
    stash(`<code>${escapeHtml(inner)}</code>`),
  );

  // 2. Attachment syntax [^filename]
  s = s.replace(/\[\^([^\]]+)\]/g, (full, rawName: string) => {
    const filename = rawName.trim();
    const url = findAttachmentUrl(filename, attachments);
    if (url) {
      return stash(buildSafeAnchor(url, filename));
    }
    return stash(escapeHtml(full));
  });

  // 3. Embedded image/attachment syntax !filename! or !filename|thumbnail!
  // C-14: NEVER emit <img>; emit full link if matched, else escaped plain text.
  s = s.replace(/!([^!\s][^!\r\n]*)!/g, (full, inner: string) => {
    const filename = inner.split('|')[0].trim();
    const url = findAttachmentUrl(filename, attachments);
    if (url) {
      return stash(buildSafeAnchor(url, filename));
    }
    return stash(escapeHtml(full));
  });

  // 4. Wiki links [label|url] or [url]
  s = s.replace(/\[([^\]|]+)\|([^\]]+)\]/g, (full, label: string, url: string) => {
    if (isSafeHttpUrl(url)) {
      return stash(buildSafeAnchor(url, label.trim() || url.trim()));
    }
    return stash(escapeHtml(full));
  });

  s = s.replace(/\[([^\]]+)\]/g, (full, url: string) => {
    if (isSafeHttpUrl(url)) {
      return stash(buildSafeAnchor(url, url.trim()));
    }
    return stash(escapeHtml(full));
  });

  // 5. Escape all remaining raw HTML so <script>, <img>, on*, etc. are strictly inert text
  s = escapeHtml(s);

  // 6. Simple inline emphasis on escaped text
  s = s.replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,!?:;]|$)/g, '$1<strong>$2</strong>');
  s = s.replace(/(^|[\s(])_([^_\n]+)_(?=[\s).,!?:;]|$)/g, '$1<em>$2</em>');
  s = s.replace(/(^|[\s(])-([^-\n]+)-(?=[\s).,!?:;]|$)/g, '$1<del>$2</del>');

  // 7. Restore stashed safe HTML tokens
  s = s.replace(/\u0000T(\d+)\u0000/g, (_m, idxStr: string) => tokens[Number(idxStr)] ?? '');
  return s;
}

/**
 * Self-authored lightweight Jira wiki -> restricted HTML renderer (C-14).
 *
 * Allowed tags ONLY: p, br, h1..h6, strong, em, del, code, pre, ul, ol, li, blockquote, a.
 * Allowed attributes ONLY: a[href] (http/https) + target="_blank" rel="noopener noreferrer".
 * Forbidden: <img>, <script>, <style>, <iframe>, on*, style, class, javascript:/data:/vbscript:/file:.
 */
export function renderJiraWikiToSafeHtml(
  text: string,
  attachments?: readonly WikiAttachmentRef[],
): string {
  if (!text) return '';

  const normalized = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = normalized.split('\n');
  const out: string[] = [];

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];

    // {code} / {noformat} block
    if (/^\{(code|noformat)(?::[^}]*)?\}$/i.test(line.trim())) {
      const tag = line.trim().toLowerCase().startsWith('{code') ? 'code' : 'noformat';
      const endRe = new RegExp(`^\\{${tag}\\}$`, 'i');
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !endRe.test(lines[i].trim())) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      out.push(`<pre><code>${escapeHtml(codeLines.join('\n'))}</code></pre>`);
      continue;
    }

    // {quote} block
    if (/^\{quote\}$/i.test(line.trim())) {
      const quoteLines: string[] = [];
      i++;
      while (i < lines.length && !/^\{quote\}$/i.test(lines[i].trim())) {
        quoteLines.push(renderInline(lines[i], attachments));
        i++;
      }
      if (i < lines.length) i++;
      out.push(`<blockquote><p>${quoteLines.join('<br>')}</p></blockquote>`);
      continue;
    }

    // Blank line
    if (line.trim().length === 0) {
      i++;
      continue;
    }

    // Heading h1. .. h6.
    const headingMatch = line.match(/^h([1-6])\.\s+(.*)$/);
    if (headingMatch) {
      const level = headingMatch[1];
      out.push(`<h${level}>${renderInline(headingMatch[2], attachments)}</h${level}>`);
      i++;
      continue;
    }

    // Single-line blockquote bq.
    const bqMatch = line.match(/^bq\.\s+(.*)$/);
    if (bqMatch) {
      out.push(`<blockquote><p>${renderInline(bqMatch[1], attachments)}</p></blockquote>`);
      i++;
      continue;
    }

    // Unordered list (* or - followed by space)
    if (/^([*-])\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^([*-])\s+/.test(lines[i])) {
        items.push(`<li>${renderInline(lines[i].replace(/^([*-])\s+/, ''), attachments)}</li>`);
        i++;
      }
      out.push(`<ul>${items.join('')}</ul>`);
      continue;
    }

    // Ordered list (# followed by space)
    if (/^#\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^#\s+/.test(lines[i])) {
        items.push(`<li>${renderInline(lines[i].replace(/^#\s+/, ''), attachments)}</li>`);
        i++;
      }
      out.push(`<ol>${items.join('')}</ol>`);
      continue;
    }

    // Paragraph (collect consecutive plain lines)
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim().length > 0 &&
      !/^h[1-6]\.\s+/.test(lines[i]) &&
      !/^bq\.\s+/.test(lines[i]) &&
      !/^([*-]|#)\s+/.test(lines[i]) &&
      !/^\{(code|noformat|quote)(?::[^}]*)?\}$/i.test(lines[i].trim())
    ) {
      paraLines.push(renderInline(lines[i], attachments));
      i++;
    }
    if (paraLines.length > 0) {
      out.push(`<p>${paraLines.join('<br>')}</p>`);
    }
  }

  return out.join('');
}

export function formatUnknownFieldValue(value: unknown, maxLen = 400): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'string') return value.length > maxLen ? `${value.slice(0, maxLen)}…` : value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  try {
    const json = JSON.stringify(value);
    return json.length > maxLen ? `${json.slice(0, maxLen)}…` : json;
  } catch {
    return '[unserializable]';
  }
}
