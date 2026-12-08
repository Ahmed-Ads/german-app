import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { describe, it, expect } from 'vitest';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

// emptyStateHtml contains nested template literals, so slice it up to the next
// top-level function instead of using the brace-matcher in extract_written.js.
function extractTopLevelFunction(source, name) {
  const start = source.indexOf(`function ${name}(`);
  if (start === -1) throw new Error(`Function ${name} not found in index.html`);
  const next = source.indexOf('\nfunction ', start + 1);
  return source.slice(start, next === -1 ? undefined : next);
}

const code = [
  extractTopLevelFunction(html, 'escapeHtml'),
  extractTopLevelFunction(html, 'escapeAttr'),
  extractTopLevelFunction(html, 'emptyStateHtml')
].join('\n');

const { emptyStateHtml } = new Function(`${code}\nreturn { emptyStateHtml };`)();

/*
 * Shared empty-state helper: one markup shape for every zero screen.
 * The specs only rely on the documented options
 * ({icon,title,text,actionLabel,actionRoute}), so these tests pin the markup
 * contract: decorative icon, escaped copy, and at most one primary action.
 */
describe('emptyStateHtml', () => {
  it('renders a decorative icon, title, text and one routed action', () => {
    const out = emptyStateHtml({
      icon: 'star',
      title: 'لا توجد كلمات',
      text: 'أضف كلمة أولًا.',
      actionLabel: 'تصفّح الأقسام',
      actionRoute: { screen: 'sections' }
    });

    expect(out).toContain('class="empty-state"');
    expect(out).toContain('class="empty-state-icon" aria-hidden="true"');
    expect(out).toContain('<p class="empty-state-title">لا توجد كلمات</p>');
    expect(out).toContain('<p class="empty-state-text">أضف كلمة أولًا.</p>');
    expect(out).toContain('class="empty-state-action"');
    expect(out).toContain('>تصفّح الأقسام</button>');
    expect(out).toContain('data-empty-route="{&quot;screen&quot;:&quot;sections&quot;}"');
    expect(out.match(/empty-state-action/g)).toHaveLength(1);
  });

  it('escapes every user-facing string (no raw markup leaks)', () => {
    const out = emptyStateHtml({
      title: '<b>عنوان</b>',
      text: 'نص & "اقتباس" <script>',
      actionLabel: '<i>زر</i>',
      actionRoute: { screen: 'review' }
    });

    expect(out).not.toContain('<b>');
    expect(out).not.toContain('<script>');
    expect(out).toContain('&lt;b&gt;عنوان&lt;/b&gt;');
    expect(out).toContain('&amp; &quot;اقتباس&quot; &lt;script&gt;');
    expect(out).toContain('&lt;i&gt;زر&lt;/i&gt;');
  });

  it('omits the action entirely when no label is given', () => {
    const out = emptyStateHtml({ title: 'لا يوجد شيء', text: 'عُد لاحقًا.' });

    expect(out).toContain('empty-state-title');
    expect(out).not.toContain('empty-state-action');
    expect(out).not.toContain('data-empty-route');
  });

  it('keeps the optional action id and extra class used by legacy tests', () => {
    const out = emptyStateHtml({
      icon: 'star',
      title: 'المفضلة فارغة',
      text: 'اضغط النجمة.',
      actionLabel: 'تصفّح الأقسام',
      actionId: 'browseSectionsBtn',
      extraClass: 'empty-line',
      actionRoute: { screen: 'sections' }
    });

    expect(out).toContain('class="empty-state empty-line"');
    expect(out).toContain('id="browseSectionsBtn"');
    expect(out).toContain('class="empty-state-action" id="browseSectionsBtn"');
  });

  it('falls back to the book icon for an unknown icon name', () => {
    const out = emptyStateHtml({ icon: 'nope', title: 'لا شيء' });
    expect(out).toContain('<path d="M4 5.5A2.5 2.5 0 016.5 3H20v16H6.5A2.5 2.5 0 004 21V5.5z"/>');
  });
});
