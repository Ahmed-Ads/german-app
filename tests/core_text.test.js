// @ts-check
/**
 * tests/core_text.test.js
 * Direct unit tests for src/core/text.js (Stage 2, CommonJS tail).
 */
import { describe, it, expect } from 'vitest';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { escapeHtml, escapeAttr, normalizeDe, normalizeAr, streakUnit, emptyStateHtml } =
  require('../src/core/text.js');

describe('escapeHtml / escapeAttr', () => {
  it('escapes all five HTML metacharacters', () => {
    expect(escapeHtml('<script>alert("xss")</script>')).toBe(
      '&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;'
    );
    expect(escapeHtml("L'Hôpital & Söhne")).toBe('L&#39;Hôpital &amp; Söhne');
  });

  it('returns an empty string for null and undefined, and stringifies numbers', () => {
    expect(escapeHtml(null)).toBe('');
    expect(escapeHtml(undefined)).toBe('');
    expect(escapeHtml(0)).toBe('0');
  });

  it('leaves Arabic and German text unchanged', () => {
    const ar = 'مرحبًا بك في كنز';
    const de = 'Grüße aus München';
    expect(escapeHtml(ar)).toBe(ar);
    expect(escapeHtml(de)).toBe(de);
  });

  it('escapeAttr inherits the single-quote escaping needed for attributes', () => {
    expect(escapeAttr('a"b\'c<d>')).toBe('a&quot;b&#39;c&lt;d&gt;');
    expect(escapeAttr(null)).toBe('');
  });
});

describe('normalizeDe', () => {
  const cases = [
    ['Äpfel', 'aepfel'],
    ['MÜNCHEN', 'muenchen'],
    ['Über', 'ueber'],
    ['Öl', 'oel'],
    ['Straße', 'strasse'],
    ['Weiß', 'weiss'],
    ['  Größe  ', 'groesse']
  ];
  for (const [input, expected] of cases) {
    it(input + ' -> ' + expected, () => {
      expect(normalizeDe(input)).toBe(expected);
    });
  }
});

describe('normalizeAr', () => {
  it('strips diacritics and normalises alef/ya/ta-marbuta variants', () => {
    expect(normalizeAr('مَرْحَبًا')).toBe('مرحبا');
    expect(normalizeAr('أإآ')).toBe('ااا');
    expect(normalizeAr('مصطفى')).toBe('مصطفي');
    expect(normalizeAr('كلمة')).toBe('كلمه');
  });

  it('trims and collapses whitespace, hyphens and underscores', () => {
    expect(normalizeAr('  كلمة   واحدة  ')).toBe('كلمه واحده');
    expect(normalizeAr('a-b_c')).toBe('a b c');
  });

  it('returns an empty string for empty input', () => {
    expect(normalizeAr('')).toBe('');
    expect(normalizeAr(null)).toBe('');
  });
});

describe('streakUnit', () => {
  const cases = [[1, 'يوم'], [2, 'يومان'], [3, 'أيام'], [10, 'أيام'], [0, 'يوم'], [11, 'يوم'], [100, 'يوم']];
  for (const [n, expected] of cases) {
    it(n + ' -> ' + expected, () => {
      expect(streakUnit(n)).toBe(expected);
    });
  }
});

describe('emptyStateHtml', () => {
  it('escapes the title and body text', () => {
    const out = emptyStateHtml({ title: '<b>العنوان</b>', text: 'a & b' });
    expect(out).toContain('&lt;b&gt;العنوان&lt;/b&gt;');
    expect(out).toContain('a &amp; b');
    expect(out).toContain('class="empty-state"');
    expect(out).toContain('empty-state-title');
  });

  it('renders an escaped action button with id and serialised route', () => {
    const out = emptyStateHtml({
      title: 'T',
      actionLabel: '<Go>',
      actionId: 'go"x',
      actionRoute: { screen: 'home', q: 'a"b' }
    });
    expect(out).toContain('&lt;Go&gt;');
    expect(out).toContain('id="go&quot;x"');
    expect(out).toContain('data-empty-route=');
    expect(out).toContain('&quot;screen&quot;:&quot;home&quot;');
    expect(out).toContain('&quot;q&quot;:&quot;a\\&quot;b&quot;');
  });

  it('falls back to the book icon and has no action by default', () => {
    const out = emptyStateHtml({});
    expect(out).toContain('<svg');
    expect(out).not.toContain('empty-state-action');
  });
});
