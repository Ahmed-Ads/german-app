/**
 * tests/helpers/app-source.js
 * Single access point for production source code that tests evaluate.
 *
 * Stage 1 of the architecture refactor keeps the app in one index.html
 * monolith. Tests that need to execute a production function must not
 * hard-code that layout. This helper resolves function bodies from the
 * current monolith and is already prepared to prefer the future `src/`
 * module layout without changing any caller.
 *
 * Resolution order:
 *   1. `src/ (all nested .js files)` (preferred once the monolith is split)
 *   2. `index.html`      (current layout)
 *
 * The extractor is a small scanner (no parser, Node built-ins only): it skips
 * braces inside comments, strings, regular-expression literals and template
 * literals, including nested `${ ... }` substitutions that contain further
 * template literals. loadFunction() also syntax-checks what it extracted.
 *
 * Exports:
 *   loadFunction(name)        -> source text of one function
 *   loadFunctions(names)      -> source text of several functions, joined by "\n"
 *   loadBlock(start, end)     -> text between two literal markers (inclusive)
 *   extractFunction(source, name)
 *   readIndexHtml()
 *   getAppSourcePaths()
 *
 * ESM/CJS: the module uses ESM syntax (the test suite is ESM). On Node 20.19+
 * `require()` also returns the same named exports via module syntax detection.
 */

import fs from 'fs';
import path from 'path';
import vm from 'vm';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..', '..');
const INDEX_PATH = path.join(ROOT_DIR, 'index.html');
const SRC_DIR = path.join(ROOT_DIR, 'src');

const sourceCache = new Map();

function readText(file) {
  if (!sourceCache.has(file)) {
    sourceCache.set(file, fs.readFileSync(file, 'utf8'));
  }
  return sourceCache.get(file);
}

function walkJsFiles(dir, out) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch (e) {
    return;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkJsFiles(full, out);
    } else if (entry.isFile() && entry.name.endsWith('.js')) {
      out.push(full);
    }
  }
}

/**
 * Ordered list of files that may contain production function bodies.
 * `src/` is checked first when it exists, so a future split is picked up
 * automatically. index.html remains the fallback for the current layout.
 */
export function getAppSourcePaths() {
  const files = [];
  if (fs.existsSync(SRC_DIR)) walkJsFiles(SRC_DIR, files);
  files.push(INDEX_PATH);
  return { rootDir: ROOT_DIR, index: INDEX_PATH, srcDir: SRC_DIR, files };
}

export function readIndexHtml() {
  return readText(INDEX_PATH);
}

function readAppSources() {
  return getAppSourcePaths().files.map((file) => ({ file, text: readText(file) }));
}

// Keywords after which a `/` starts a regular expression, not a division.
const REGEX_PRECEDING_KEYWORDS = new Set([
  'return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void',
  'case', 'do', 'else', 'yield', 'await'
]);

/**
 * If `source[i]` is a `/` that begins a regular expression literal, return the
 * index of the closing `/`, otherwise -1. Regex literals cannot span a line, so
 * anything unterminated on the same line is treated as division.
 */
function regexLiteralEnd(source, i) {
  let j = i + 1;
  let inClass = false;
  while (j < source.length) {
    const c = source[j];
    if (c === '\n' || c === '\r') return -1;
    if (c === '\\') { j += 2; continue; }
    if (c === '[') inClass = true;
    else if (c === ']') inClass = false;
    else if (c === '/' && !inClass) return j;
    j++;
  }
  return -1;
}

/** Heuristic: is the `/` at `source[i]` in a position where a regex can start? */
function startsRegex(source, i) {
  let j = i - 1;
  while (j >= 0 && /\s/.test(source[j])) j--;
  if (j < 0) return true;
  const c = source[j];
  if ('([{=,:;!&|?+-*%^~<>'.includes(c)) return true;
  const word = /[A-Za-z_$][A-Za-z0-9_$]*$/.exec(source.slice(Math.max(0, j - 12), j + 1));
  return !!(word && REGEX_PRECEDING_KEYWORDS.has(word[0]));
}

/** Index of the closing quote of the '...' or "..." literal that starts at `i`. */
function skipString(source, i) {
  const q = source[i];
  i++;
  while (i < source.length) {
    if (source[i] === '\\') i += 2;
    else if (source[i] === q) return i;
    else i++;
  }
  return source.length;
}

/**
 * Index of the closing backtick of the template literal that starts at `i`.
 * `${ ... }` substitutions are scanned as real code (they may contain nested
 * template literals, strings, regexes, comments and braces).
 */
function skipTemplate(source, i) {
  i++;
  while (i < source.length) {
    const c = source[i];
    if (c === '\\') { i += 2; continue; }
    if (c === '`') return i;
    if (c === '$' && source[i + 1] === '{') {
      const close = skipBalanced(source, i + 2);
      if (close === -1) return source.length;
      i = close + 1;
      continue;
    }
    i++;
  }
  return source.length;
}

/**
 * Scan code that starts just after an opening delimiter and return the index of
 * the matching closer ('}' for the default, ')' when `open='(' close=')'`),
 * or -1 if the source ends first. Skips comments, strings, template literals
 * (including nested substitutions) and regular-expression literals.
 */
function skipBalanced(source, i, open = '{', close = '}') {
  let depth = 1;
  while (i < source.length) {
    const c = source[i];
    if (c === open) depth++;
    else if (c === close) {
      depth--;
      if (depth === 0) return i;
    } else if (c === '/' && source[i + 1] === '/') {
      const nl = source.indexOf('\n', i);
      if (nl === -1) return -1;
      i = nl;
    } else if (c === '/' && source[i + 1] === '*') {
      const e = source.indexOf('*/', i + 2);
      if (e === -1) return -1;
      i = e + 1;
    } else if (c === '/' && startsRegex(source, i)) {
      const end = regexLiteralEnd(source, i);
      if (end !== -1) i = end;
    } else if (c === '"' || c === "'") {
      i = skipString(source, i);
    } else if (c === '`') {
      i = skipTemplate(source, i);
    }
    i++;
  }
  return -1;
}

/**
 * Extract one function (declaration) from a source string.
 * Handles `function name(` and `async function name(`, default parameters that
 * contain braces, and balances the body with skipBalanced().
 */
export function extractFunction(source, fnName) {
  let startIdx = source.indexOf(`async function ${fnName}(`);
  if (startIdx === -1) {
    startIdx = source.indexOf(`function ${fnName}(`);
  }
  if (startIdx === -1) throw new Error(`Function ${fnName} not found in source`);
  const openParen = source.indexOf('(', startIdx);
  const closeParen = skipBalanced(source, openParen + 1, '(', ')');
  if (closeParen === -1) throw new Error(`Unterminated parameter list for ${fnName}`);
  const openBrace = source.indexOf('{', closeParen);
  if (openBrace === -1) throw new Error(`Opening brace for ${fnName} not found in source`);
  const closeBrace = skipBalanced(source, openBrace + 1);
  if (closeBrace === -1) throw new Error(`Unterminated function body for ${fnName}`);
  return source.slice(startIdx, closeBrace + 1);
}

function findFunction(name) {
  const errors = [];
  for (const { file, text } of readAppSources()) {
    try {
      return extractFunction(text, name);
    } catch (e) {
      errors.push(`${file}: ${e.message}`);
    }
  }
  throw new Error(
    `Function ${name} not found in production sources.\n` +
    `Searched:\n  ${getAppSourcePaths().files.join('\n  ')}\n` +
    `Details:\n  ${errors.join('\n  ')}`
  );
}

/** Source text of a single production function. */
export function loadFunction(name) {
  const code = findFunction(name);
  // Self-check: a truncated or mis-scanned extraction must fail loudly here
  // instead of silently feeding a wrong snippet to a test.
  try {
    new vm.Script(code, { filename: `extracted:${name}` });
  } catch (e) {
    throw new Error(`Extracted source for ${name} is not valid JavaScript: ${e.message}`);
  }
  return code;
}

/**
 * Source text of several production functions, in the requested order,
 * joined with newlines. Mirrors the historical
 * `names.map(n => extractFunction(html, n)).join('\n')` pattern.
 */
export function loadFunctions(names) {
  if (!Array.isArray(names)) throw new TypeError('loadFunctions(names) expects an array');
  return names.map((name) => loadFunction(name)).join('\n');
}

/**
 * Text between two literal markers, inclusive of both markers.
 * Useful for HTML/CSS blocks that are not plain functions.
 */
export function loadBlock(startMarker, endMarker) {
  if (typeof startMarker !== 'string' || typeof endMarker !== 'string') {
    throw new TypeError('loadBlock(startMarker, endMarker) expects two strings');
  }
  for (const { file, text } of readAppSources()) {
    const start = text.indexOf(startMarker);
    if (start === -1) continue;
    const end = text.indexOf(endMarker, start + startMarker.length);
    if (end === -1) {
      throw new Error(`End marker ${JSON.stringify(endMarker)} not found after start marker in ${file}`);
    }
    return text.slice(start, end + endMarker.length);
  }
  throw new Error(
    `Start marker ${JSON.stringify(startMarker)} not found in production sources:\n  ` +
    getAppSourcePaths().files.join('\n  ')
  );
}
