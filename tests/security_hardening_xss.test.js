import { describe, it, expect } from 'vitest';
import vm from 'vm';
import { loadFunctions, readIndexHtml } from './helpers/app-source.js';

const XSS = '<img src=x onerror=alert(1)>';
const ATTR_BREAK = '" onmouseover="alert(1)';

function makeSandbox() {
  const code = loadFunctions([
    'escapeHtml',
    'escapeAttr',
    'headerHtml',
    'accountRow',
    'resultSummaryHtml',
    'safeArticle',
    'genderTag'
  ]);
  const sb = {
    KANZ_MARK_SVG: '',
    exerciseProgressForHeader: () => null,
    displayStreak: () => 3,
    streakUnit: () => 'days',
    getTodayCount: () => 2,
    getDailyGoal: () => 20
  };
  vm.createContext(sb);
  vm.runInContext(code + '\n;this.__f = { headerHtml, accountRow, resultSummaryHtml, genderTag };', sb);
  return sb.__f;
}

describe('L-1: renderer helpers escape boundary values', () => {
  it('headerHtml escapes backTo instead of interpolating raw markup', () => {
    const f = makeSandbox();
    const out = f.headerHtml(true, XSS);
    expect(out).not.toContain('<img');
    expect(out).toContain('&lt;img');
  });

  it('accountRow escapes label, value and the data attribute', () => {
    const f = makeSandbox();
    const out = f.accountRow('goal', XSS, XSS);
    expect(out).not.toContain('<img');
    expect(out).toContain('&lt;img');
    const attr = f.accountRow(ATTR_BREAK, 'label', 'value');
    expect(attr).not.toContain('data-account-sub="" onmouseover=');
    expect(attr).toContain('&quot;');
  });

  it('resultSummaryHtml escapes plain-text sub and every missed item', () => {
    const f = makeSandbox();
    const out = f.resultSummaryHtml(1, 2, { sub: XSS, missed: [XSS, ATTR_BREAK] });
    expect(out).not.toContain('<img');
    expect(out).toContain('&lt;img');
    expect((out.match(/&lt;img/g) || []).length).toBeGreaterThanOrEqual(2);
  });

  it('resultSummaryHtml keeps an explicit subHtml escape hatch for intentional markup', () => {
    const f = makeSandbox();
    const out = f.resultSummaryHtml(1, 2, { subHtml: '<b>done</b>' });
    expect(out).toContain('<b>done</b>');
  });

  it('genderTag whitelists der/die/das for both class and text', () => {
    const f = makeSandbox();
    expect(f.genderTag('der')).toBe('<span class="gender-tag der">der</span>');
    expect(f.genderTag('DIE ')).toBe('<span class="gender-tag die">die</span>');
    expect(f.genderTag('das')).toBe('<span class="gender-tag das">das</span>');
    expect(f.genderTag(XSS)).toBe('');
    expect(f.genderTag('der"><img src=x>')).toBe('');
  });

  it('introduces a safeArticle helper and uses it for article markup', () => {
    const html = readIndexHtml();
    expect(html).toMatch(/function\s+safeArticle\s*\(/);
    expect(html).toMatch(/safeArticle\(/);
    expect(html).toMatch(/art-\$\{art\}/);
    expect(html).toMatch(/function\s+genderTag\s*\(/);
  });
});
