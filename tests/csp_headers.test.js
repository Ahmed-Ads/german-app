// @ts-check
/**
 * tests/csp_headers.test.js
 *
 * Security hardening 2/3 guards:
 *  - the static Cloudflare Pages headers are present for every path;
 *  - the cache rules for /sw.js and /manifest.json are unchanged;
 *  - the ENFORCED CSP is generated at build time from the FINAL built HTML;
 *  - every inline <script> hash in the CSP equals a hash recomputed here;
 *  - script-src never contains 'unsafe-inline' / 'unsafe-eval';
 *  - exactly one enforced CSP, no leftover report-only header, and no COOP are shipped.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { buildSite } from '../scripts/build_site.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let tempSiteDir = '';
let builtHeaders = '';
let rootHeaders = '';
let rules = [];
let allRule = null;
let swRule = null;
let manifestRule = null;

beforeAll(() => {
  tempSiteDir = fs.mkdtempSync(path.join(os.tmpdir(), 'german-app-csp-headers-'));
  buildSite(tempSiteDir);
  builtHeaders = read('_headers');
  rootHeaders = fs.readFileSync(path.join(ROOT, '_headers'), 'utf8');
  rules = parseHeaderRules(builtHeaders);
  allRule = rules.find((r) => r.pattern === '/*');
  swRule = rules.find((r) => r.pattern === '/sw.js');
  manifestRule = rules.find((r) => r.pattern === '/manifest.json');
});

afterAll(() => {
  if (tempSiteDir) {
    try {
      fs.rmSync(tempSiteDir, { recursive: true, force: true });
    } catch (e) {}
  }
});

function read(rel) {
  return fs.readFileSync(path.join(tempSiteDir, rel), 'utf8');
}

function parseHeaderRules(text) {
  const rules = [];
  let current = null;
  for (const raw of text.split(/\r?\n/)) {
    if (!raw.trim() || raw.trimStart().startsWith('#')) continue;
    if (!/^\s/.test(raw)) {
      current = { pattern: raw.trim(), headers: [] };
      rules.push(current);
      continue;
    }
    if (!current) continue;
    const idx = raw.indexOf(':');
    if (idx === -1) continue;
    current.headers.push({
      name: raw.slice(0, idx).trim(),
      value: raw.slice(idx + 1).trim()
    });
  }
  return rules;
}

function getHeader(rule, name) {
  const found = rule.headers.find((h) => h.name.toLowerCase() === name.toLowerCase());
  return found ? found.value : undefined;
}

function inlineScriptHashes(html) {
  const hashes = [];
  const re = /<script\b(?![^>]*\bsrc\s*=)[^>]*>([\s\S]*?)<\/script>/gi;
  let match;
  while ((match = re.exec(html)) !== null) {
    const source = match[1].replace(/\r\n?/g, '\n');
    hashes.push("'sha256-" + crypto.createHash('sha256').update(source, 'utf8').digest('base64') + "'");
  }
  return hashes;
}

function directivesOf(policy) {
  const map = new Map();
  for (const part of policy.split(';')) {
    const tokens = part.trim().split(/\s+/).filter(Boolean);
    if (!tokens.length) continue;
    map.set(tokens[0], tokens.slice(1));
  }
  return map;
}

function setOf(tokens) {
  return new Set(tokens || []);
}

describe('Cloudflare Pages headers and enforced CSP', () => {
  it('keeps the existing cache rules exactly', () => {
    expect(swRule, 'missing /sw.js header rule').toBeDefined();
    expect(manifestRule, 'missing /manifest.json header rule').toBeDefined();
    expect(getHeader(swRule, 'Cache-Control')).toBe('no-cache');
    expect(getHeader(manifestRule, 'Cache-Control')).toBe('no-cache');
    expect(getHeader(allRule, 'Cache-Control')).toBeUndefined();
  });

  it('sets the hardening headers for every path', () => {
    expect(allRule, 'missing /* header rule').toBeDefined();
    expect(getHeader(allRule, 'X-Content-Type-Options')).toBe('nosniff');
    expect(getHeader(allRule, 'Referrer-Policy')).toBe('strict-origin-when-cross-origin');
    expect(getHeader(allRule, 'X-Frame-Options')).toBe('DENY');
    expect(getHeader(allRule, 'Permissions-Policy')).toBe(
      'camera=(), microphone=(), geolocation=(), payment=(), usb=(), bluetooth=()'
    );
    expect(getHeader(allRule, 'Strict-Transport-Security')).toBe('max-age=31536000');
  });

  it('does not add COOP (Firebase popup auth needs window.opener)', () => {
    expect(getHeader(allRule, 'Cross-Origin-Opener-Policy')).toBeUndefined();
    expect(rules.every((r) => getHeader(r, 'Cross-Origin-Opener-Policy') === undefined)).toBe(true);
  });

  it('ships exactly one ENFORCED CSP and no leftover report-only header', () => {
    const reportOnly = allRule.headers.filter(
      (h) => h.name.toLowerCase() === 'content-security-policy-report-only'
    );
    const enforced = allRule.headers.filter(
      (h) => h.name.toLowerCase() === 'content-security-policy'
    );
    expect(enforced).toHaveLength(1);
    expect(reportOnly).toHaveLength(0);
    expect(rules.filter((r) => r !== allRule).every((r) => getHeader(r, 'Content-Security-Policy') === undefined)).toBe(true);
  });

  it('does not hand-paste the CSP or inline hashes into the repository _headers', () => {
    expect(rootHeaders).not.toMatch(/^\s*Content-Security-Policy(?:-Report-Only)?\s*:/im);
    expect(rootHeaders).not.toMatch(/'sha256-/);
  });

  it('recomputes the two inline-script hashes from the final built HTML and matches script-src exactly', () => {
    const html = read('index.html');
    const expectedHashes = inlineScriptHashes(html);
    expect(expectedHashes).toHaveLength(2);

    const policy = getHeader(allRule, 'Content-Security-Policy');
    expect(policy, 'missing enforced CSP').toBeTruthy();
    const directives = directivesOf(policy);
    const scriptSrc = directives.get('script-src');
    expect(scriptSrc, 'missing script-src').toBeDefined();

    const scriptSet = setOf(scriptSrc);
    // Firebase Auth loads gapi from apis.google.com: allowed by exact path only (never the whole host).
    const googleScripts = [
      'https://apis.google.com/js/api.js',
      'https://apis.google.com/_/scs/abc-static/_/js/'
    ];
    const expectedSet = new Set(["'self'", ...expectedHashes, ...googleScripts]);
    expect(scriptSet).toEqual(expectedSet);

    expect(scriptSrc).not.toContain("'unsafe-inline'");
    expect(scriptSrc).not.toContain("'unsafe-eval'");
    expect(scriptSrc).not.toContain("'strict-dynamic'");
    // No host-wide or wildcard script sources.
    expect(scriptSrc).not.toContain('https://apis.google.com');
    expect(scriptSrc.some((token) => token.includes('*'))).toBe(false);
    expect(scriptSrc.filter((token) => token.startsWith('https://') && !googleScripts.includes(token))).toEqual([]);
  });

  it('uses the documented directives and the exact Firebase/Google origins', () => {
    const policy = getHeader(allRule, 'Content-Security-Policy');
    const d = directivesOf(policy);
    expect(new Set(d.keys())).toEqual(new Set([
      'default-src',
      'script-src',
      'style-src',
      'img-src',
      'font-src',
      'connect-src',
      'frame-src',
      'object-src',
      'base-uri',
      'form-action',
      'manifest-src',
      'worker-src'
    ]));

    expect(d.get('default-src')).toEqual(["'self'"]);
    expect(d.get('style-src')).toEqual(["'self'", "'unsafe-inline'"]);
    expect(d.get('img-src')).toEqual(["'self'", 'data:']);
    expect(d.get('font-src')).toEqual(["'self'"]);
    expect(new Set(d.get('connect-src'))).toEqual(new Set([
      "'self'",
      'https://identitytoolkit.googleapis.com',
      'https://securetoken.googleapis.com',
      'https://firestore.googleapis.com',
      'https://german-app-ads.firebaseapp.com'
    ]));
    expect(new Set(d.get('frame-src'))).toEqual(new Set([
      'https://german-app-ads.firebaseapp.com',
      'https://accounts.google.com'
    ]));
    expect(d.get('object-src')).toEqual(["'none'"]);
    expect(d.get('base-uri')).toEqual(["'self'"]);
    expect(d.get('form-action')).toEqual(["'self'"]);
    expect(d.get('manifest-src')).toEqual(["'self'"]);
    expect(d.get('worker-src')).toEqual(["'self'"]);
    expect(policy).not.toMatch(/report-uri|report-to/i);
  });
});
