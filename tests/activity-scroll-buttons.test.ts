import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { computeScrollButtonVisibility } from '../src/client/panel/activityScroll.js';

describe('computeScrollButtonVisibility', () => {
  it('hides both buttons when content does not exceed threshold', () => {
    expect(computeScrollButtonVisibility({ scrollTop: 0, scrollHeight: 400, clientHeight: 320 })).toEqual({
      showTop: false,
      showBottom: false,
    });
    expect(computeScrollButtonVisibility({ scrollTop: 0, scrollHeight: 440, clientHeight: 320 })).toEqual({
      showTop: false,
      showBottom: false,
    });
  });

  it('handles exact threshold boundaries', () => {
    expect(computeScrollButtonVisibility({ scrollTop: 120, scrollHeight: 600, clientHeight: 300 })).toEqual({
      showTop: false,
      showBottom: true,
    });
    expect(computeScrollButtonVisibility({ scrollTop: 121, scrollHeight: 600, clientHeight: 300 })).toEqual({
      showTop: true,
      showBottom: true,
    });
    expect(computeScrollButtonVisibility({ scrollTop: 180, scrollHeight: 600, clientHeight: 300 })).toEqual({
      showTop: true,
      showBottom: false,
    });
  });

  it('shows only top button near bottom and only bottom button near top', () => {
    expect(computeScrollButtonVisibility({ scrollTop: 0, scrollHeight: 1000, clientHeight: 300 })).toEqual({
      showTop: false,
      showBottom: true,
    });
    expect(computeScrollButtonVisibility({ scrollTop: 700, scrollHeight: 1000, clientHeight: 300 })).toEqual({
      showTop: true,
      showBottom: false,
    });
    expect(computeScrollButtonVisibility({ scrollTop: 350, scrollHeight: 1000, clientHeight: 300 })).toEqual({
      showTop: true,
      showBottom: true,
    });
  });

  it('restores showBottom after load-more grows scrollHeight', () => {
    const before = computeScrollButtonVisibility({
      scrollTop: 700,
      scrollHeight: 1000,
      clientHeight: 300,
    });
    expect(before).toEqual({ showTop: true, showBottom: false });

    const after = computeScrollButtonVisibility({
      scrollTop: 700,
      scrollHeight: 1600,
      clientHeight: 300,
    });
    expect(after).toEqual({ showTop: true, showBottom: true });
  });

  it('supports custom threshold', () => {
    expect(
      computeScrollButtonVisibility({ scrollTop: 60, scrollHeight: 400, clientHeight: 300, threshold: 60 }),
    ).toEqual({ showTop: false, showBottom: false });
    expect(
      computeScrollButtonVisibility({ scrollTop: 61, scrollHeight: 500, clientHeight: 300, threshold: 60 }),
    ).toEqual({ showTop: true, showBottom: true });
  });

  it('keeps translucent, contrasting button colors in light and dark themes', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/client/jira.module.css'), 'utf8');
    const controls = css.match(/\.jira_activityScrollControls\s*\{([^}]*)\}/)?.[1] ?? '';
    const btn = css.match(/\.jira_activityScrollBtn\s*\{([^}]*)\}/)?.[1] ?? '';
    const dark =
      css.match(/body\[data-ds-dark-theme\]\s*\.jira_activityScrollBtn\s*\{([^}]*)\}/)?.[1] ?? '';
    expect(controls).toMatch(/position:\s*absolute/);
    expect(controls).not.toMatch(/position:\s*fixed/);
    expect(btn).toMatch(/rgba\(255,\s*255,\s*255,\s*0\.\d+\)/);
    expect(btn).toMatch(/color:\s*var\(--jira-text\)/);
    expect(dark).toMatch(/rgba\(60,\s*60,\s*64,\s*0\.\d+\)/);
    expect(dark).toMatch(/border-color:\s*rgba\(255,\s*255,\s*255,\s*0\.\d+\)/);
    expect(dark).toMatch(/color:\s*var\(--jira-text\)/);
  });
});
