import { describe, expect, it } from 'vitest';
import {
  formatUnknownFieldValue,
  renderJiraWikiToSafeHtml,
} from '../src/client/wikiRenderer.js';

describe('Jira wiki whitelist renderer (Tasks 5.3 ~ 5.4, C-14)', () => {
  it('renders headings, emphasis, code blocks, lists, blockquotes and safe http/https links', () => {
    const wiki = [
      'h2. Summary',
      'This is *bold* and _italic_ and -deleted- with {{inline}}.',
      '* item one',
      '* item two',
      '# step 1',
      'bq. quoted line',
      '{code:ts}',
      'const x = 1 < 2;',
      '{code}',
      'Visit [Docs|https://example.com/docs] or [http://example.com].',
    ].join('\n');

    const html = renderJiraWikiToSafeHtml(wiki);
    expect(html).toContain('<h2>Summary</h2>');
    expect(html).toContain('<strong>bold</strong>');
    expect(html).toContain('<em>italic</em>');
    expect(html).toContain('<del>deleted</del>');
    expect(html).toContain('<code>inline</code>');
    expect(html).toContain('<ul><li>item one</li><li>item two</li></ul>');
    expect(html).toContain('<ol><li>step 1</li></ol>');
    expect(html).toContain('<blockquote><p>quoted line</p></blockquote>');
    expect(html).toContain('<pre><code>const x = 1 &lt; 2;</code></pre>');
    expect(html).toContain(
      '<a href="https://example.com/docs" target="_blank" rel="noopener noreferrer">Docs</a>',
    );
    expect(html).toContain(
      '<a href="http://example.com" target="_blank" rel="noopener noreferrer">http://example.com</a>',
    );
  });

  it('blocks XSS scripts, img tags, event handlers, style/class, and non-http protocols', () => {
    const malicious = [
      '<script>alert(1)</script>',
      '<img src="https://evil.com/x.png" onerror="alert(2)">',
      '<a href="javascript:alert(3)" style="color:red" class="bad">click</a>',
      '[Click|javascript:alert(4)]',
      '[Data|data:text/html,<script>x</script>]',
      '[File|file:///etc/passwd]',
    ].join('\n');

    const html = renderJiraWikiToSafeHtml(malicious);
    // No active HTML tags for script/img/a should be emitted; all raw tags are escaped as inert text
    expect(html).not.toContain('<script');
    expect(html).not.toContain('<img');
    expect(html).not.toContain('<a ');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('&lt;img ');
    expect(html).not.toContain('href="javascript:');
    expect(html).not.toContain('href="data:');
    expect(html).not.toContain('href="file:');
  });

  it('converts matched [^file] and !image! to full attachment links (no <img>) and keeps unmatched syntax as escaped plain text', () => {
    const attachments = [
      { filename: 'arch.png', content: 'https://jira.example.com/secure/attachment/1/arch.png' },
      { filename: 'spec.pdf', content: 'https://jira.example.com/secure/attachment/2/spec.pdf' },
    ];

    const wiki = 'See !arch.png|thumbnail! and [^spec.pdf] and !missing.png! and [^ghost.txt]';
    const html = renderJiraWikiToSafeHtml(wiki, attachments);

    expect(html).not.toContain('<img');
    expect(html).toContain(
      '<a href="https://jira.example.com/secure/attachment/1/arch.png" target="_blank" rel="noopener noreferrer">arch.png</a>',
    );
    expect(html).toContain(
      '<a href="https://jira.example.com/secure/attachment/2/spec.pdf" target="_blank" rel="noopener noreferrer">spec.pdf</a>',
    );
    expect(html).toContain('!missing.png!');
    expect(html).toContain('[^ghost.txt]');
  });

  it('safely truncates unrecognized complex objects', () => {
    const huge = { nested: 'a'.repeat(600) };
    const formatted = formatUnknownFieldValue(huge, 100);
    expect(formatted.length).toBeLessThanOrEqual(101);
    expect(formatted.endsWith('…')).toBe(true);
  });
});
