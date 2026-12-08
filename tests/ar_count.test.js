import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const m = html.match(/\/\/ <ar-count>([\s\S]*?)\/\/ <\/ar-count>/);
if (!m) throw new Error('ar-count block not found in index.html');
const arCount = new Function(m[1] + '\nreturn arCount;')();

describe('arCount: Arabic counted-noun agreement', () => {
  it('keeps the existing label forms for 0, 1 and 11+', () => {
    expect(arCount(0, 'word')).toBe('0 كلمة');
    expect(arCount(1, 'word')).toBe('1 كلمة');
    expect(arCount(11, 'word')).toBe('11 كلمة');
    expect(arCount(31, 'word')).toBe('31 كلمة');
    expect(arCount(200, 'word')).toBe('200 كلمة');
  });
  it('uses the plural for 3-10 and the dual for 2', () => {
    expect(arCount(3, 'word')).toBe('3 كلمات');
    expect(arCount(10, 'word')).toBe('10 كلمات');
    expect(arCount(2, 'word')).toBe('كلمتان');
    expect(arCount(2, 'word', { obl: true })).toBe('كلمتين');
  });
  it('spells out one inside sentences', () => {
    expect(arCount(1, 'word', { one: true })).toBe('كلمة واحدة');
    expect(arCount(1, 'answer', { one: true })).toBe('إجابة واحدة');
    expect(arCount(1, 'day', { one: true })).toBe('يوم واحد');
  });
  it('agrees a trailing adjective', () => {
    expect(arCount(7, 'word', { adj: 'متقنة' })).toBe('7 كلمات متقنة');
    expect(arCount(31, 'word', { adj: 'متقنة' })).toBe('31 كلمة متقنة');
    expect(arCount(2, 'word', { adj: 'متقنة' })).toBe('كلمتان متقنتان');
    expect(arCount(2, 'word', { obl: true, adj: 'متقنة' })).toBe('كلمتين متقنتين');
  });
  it('covers answers and days', () => {
    expect(arCount(5, 'answer')).toBe('5 إجابات');
    expect(arCount(2, 'answer', { obl: true })).toBe('إجابتين');
    expect(arCount(4, 'day')).toBe('4 أيام');
    expect(arCount(2, 'day')).toBe('يومان');
    expect(arCount(30, 'day')).toBe('30 يوم');
  });
  it('is used by the review result messages instead of a bare number + noun', () => {
    expect(html).not.toMatch(/\$\{exState\.wrongCount\} (كلمة|سؤال)/);
    expect(html).not.toMatch(/\$\{c\.words\.length\} كلمة/);
  });
});
