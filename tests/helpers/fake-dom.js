/**
 * tests/helpers/fake-dom.js
 *
 * Tiny, dependency-free fake DOM used by the Stage 4g-1 session trace harness.
 * It is deliberately minimal: just enough HTML parsing, selector matching and
 * event dispatch for the REAL render* / event-handler code in index.html to run
 * unchanged inside a Node vm sandbox. No application logic lives here.
 */

const VOID_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta',
  'param', 'source', 'track', 'wbr'
]);

function decodeEntities(value) {
  return String(value)
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#([0-9]+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
}

function escapeAttr(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeText(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function kebabToCamel(name) {
  return name.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
}

function camelToKebab(name) {
  return name.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase());
}

class FakeText {
  constructor(text) {
    this.nodeType = 3;
    this.textContent = text;
    this.parentNode = null;
  }
  get outerHTML() { return escapeText(this.textContent); }
}

function splitSelectorList(selector) {
  const out = [];
  let quote = null;
  let depth = 0;
  let start = 0;
  const s = String(selector || '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quote) {
      if (c === '\\') i++;
      else if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'") { quote = c; continue; }
    if (c === '[' || c === '(') depth++;
    else if (c === ']' || c === ')') depth--;
    else if (c === ',' && depth === 0) {
      out.push(s.slice(start, i).trim());
      start = i + 1;
    }
  }
  out.push(s.slice(start).trim());
  return out.filter(Boolean);
}

function parseCompound(part) {
  const tokens = [];
  let i = 0;
  const s = part;
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) { i++; continue; }
    if (c === '*') { i++; continue; }
    if (c === '#') {
      let j = i + 1;
      while (j < s.length && !/[\s.#[\]()]/.test(s[j])) j++;
      tokens.push({ type: 'id', value: s.slice(i + 1, j) });
      i = j;
    } else if (c === '.') {
      let j = i + 1;
      while (j < s.length && !/[\s.#[\]()]/.test(s[j])) j++;
      tokens.push({ type: 'class', value: s.slice(i + 1, j) });
      i = j;
    } else if (c === '[') {
      let j = i + 1;
      let quote = null;
      while (j < s.length) {
        const ch = s[j];
        if (quote) {
          if (ch === '\\') j++;
          else if (ch === quote) quote = null;
        } else if (ch === '"' || ch === "'") quote = ch;
        else if (ch === ']') break;
        j++;
      }
      const raw = s.slice(i + 1, j).trim();
      const eq = raw.indexOf('=');
      if (eq === -1) {
        tokens.push({ type: 'attr', name: raw.toLowerCase(), value: null });
      } else {
        const name = raw.slice(0, eq).trim().toLowerCase();
        let val = raw.slice(eq + 1).trim();
        if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
          val = val.slice(1, -1);
        }
        tokens.push({ type: 'attr', name, value: decodeEntities(val) });
      }
      i = j + 1;
    } else {
      let j = i;
      while (j < s.length && !/[\s.#[\]()]/.test(s[j])) j++;
      tokens.push({ type: 'tag', value: s.slice(i, j).toUpperCase() });
      i = j;
    }
  }
  return tokens;
}

function matchesCompound(el, tokens) {
  if (!el || el.nodeType !== 1) return false;
  for (const t of tokens) {
    if (t.type === 'tag') {
      if (el.tagName !== t.value) return false;
    } else if (t.type === 'id') {
      if (el.getAttribute('id') !== t.value) return false;
    } else if (t.type === 'class') {
      if (!el.classList.contains(t.value)) return false;
    } else if (t.type === 'attr') {
      const v = el.getAttribute(t.name);
      if (v === null) return false;
      if (t.value !== null && v !== t.value) return false;
    }
  }
  return true;
}

function matchesSelector(el, selector) {
  for (const branch of splitSelectorList(selector)) {
    const parts = branch.split(/\s+/).filter(Boolean).map(parseCompound);
    if (!parts.length) continue;
    if (!matchesCompound(el, parts[parts.length - 1])) continue;
    let ok = true;
    let node = el.parentNode;
    for (let i = parts.length - 2; i >= 0; i--) {
      while (node && (node.nodeType !== 1 || !matchesCompound(node, parts[i]))) {
        node = node.parentNode;
      }
      if (!node) { ok = false; break; }
      node = node.parentNode;
    }
    if (ok) return true;
  }
  return false;
}

function parseHTML(html, ownerDocument) {
  const root = new FakeElement('div', ownerDocument);
  const stack = [root];
  const s = String(html == null ? '' : html);
  let i = 0;

  function current() { return stack[stack.length - 1]; }

  while (i < s.length) {
    const lt = s.indexOf('<', i);
    if (lt === -1) {
      const text = decodeEntities(s.slice(i));
      if (text) current().appendChild(new FakeText(text));
      break;
    }
    if (lt > i) {
      const text = decodeEntities(s.slice(i, lt));
      if (text) current().appendChild(new FakeText(text));
    }
    if (s.startsWith('<!--', lt)) {
      const end = s.indexOf('-->', lt + 4);
      i = end === -1 ? s.length : end + 3;
      continue;
    }
    if (s.startsWith('<!', lt)) {
      const end = s.indexOf('>', lt + 2);
      i = end === -1 ? s.length : end + 1;
      continue;
    }
    if (s.startsWith('</', lt)) {
      const end = s.indexOf('>', lt + 2);
      if (end === -1) break;
      const name = s.slice(lt + 2, end).trim().toUpperCase();
      for (let k = stack.length - 1; k >= 1; k--) {
        if (stack[k].tagName === name) {
          stack.length = k;
          break;
        }
      }
      i = end + 1;
      continue;
    }
    // Opening tag.
    let j = lt + 1;
    while (j < s.length && /[A-Za-z0-9:_-]/.test(s[j])) j++;
    const tag = s.slice(lt + 1, j);
    if (!tag) {
      // A literal '<' in text.
      current().appendChild(new FakeText('<'));
      i = lt + 1;
      continue;
    }
    let selfClosing = false;
    const attrs = [];
    while (j < s.length) {
      while (j < s.length && /\s/.test(s[j])) j++;
      if (j >= s.length) break;
      if (s[j] === '>') { j++; break; }
      if (s[j] === '/' && s[j + 1] === '>') { selfClosing = true; j += 2; break; }
      if (s[j] === '/') { j++; continue; }
      let nameStart = j;
      while (j < s.length && !/[\s=/>]/.test(s[j])) j++;
      const name = s.slice(nameStart, j).toLowerCase();
      while (j < s.length && /\s/.test(s[j])) j++;
      let value = '';
      if (s[j] === '=') {
        j++;
        while (j < s.length && /\s/.test(s[j])) j++;
        if (s[j] === '"' || s[j] === "'") {
          const q = s[j++];
          const start = j;
          while (j < s.length && s[j] !== q) j++;
          value = s.slice(start, j);
          if (j < s.length) j++;
        } else {
          const start = j;
          while (j < s.length && !/[\s>]/.test(s[j])) j++;
          value = s.slice(start, j);
        }
      }
      attrs.push([name, decodeEntities(value)]);
    }
    const el = new FakeElement(tag, ownerDocument);
    for (const [name, value] of attrs) el.setAttribute(name, value);
    current().appendChild(el);
    if (!selfClosing && !VOID_TAGS.has(el.tagName.toLowerCase())) stack.push(el);
    i = j;
  }
  return root.children.slice();
}

class FakeClassList {
  constructor(el) { this._el = el; }
  _list() {
    const raw = this._el.getAttribute('class') || '';
    return raw.split(/\s+/).filter(Boolean);
  }
  _set(list) {
    const unique = [];
    for (const c of list) if (c && !unique.includes(c)) unique.push(c);
    this._el.setAttribute('class', unique.join(' '));
  }
  contains(c) { return this._list().includes(c); }
  add(...cs) { const list = this._list(); for (const c of cs) if (c && !list.includes(c)) list.push(c); this._set(list); }
  remove(...cs) { const set = new Set(cs); this._set(this._list().filter((c) => !set.has(c))); }
  toggle(c, force) {
    const has = this.contains(c);
    const want = force === undefined ? !has : !!force;
    if (want) this.add(c); else this.remove(c);
    return want;
  }
  get length() { return this._list().length; }
  toString() { return this._el.getAttribute('class') || ''; }
}

class FakeElement {
  constructor(tagName, ownerDocument) {
    this.nodeType = 1;
    this.tagName = String(tagName || 'DIV').toUpperCase();
    this.ownerDocument = ownerDocument;
    this.attributes = new Map();
    this.children = [];
    this.parentNode = null;
    this._listeners = new Map();
    this._rawHTML = '';
    this._value = '';
    this._style = {};
    this.selectionStart = 0;
    this.selectionEnd = 0;
    this.onclick = null;
    this.classList = new FakeClassList(this);
  }

  get id() { return this.getAttribute('id') || ''; }
  set id(v) { this.setAttribute('id', v); }

  get className() { return this.getAttribute('class') || ''; }
  set className(v) { this.setAttribute('class', v); }

  get value() { return this._value; }
  set value(v) { this._value = String(v == null ? '' : v); }

  get disabled() { return this.hasAttribute('disabled'); }
  set disabled(v) { if (v) this.setAttribute('disabled', ''); else this.removeAttribute('disabled'); }

  get readOnly() { return this.hasAttribute('readonly'); }
  set readOnly(v) { if (v) this.setAttribute('readonly', ''); else this.removeAttribute('readonly'); }

  get type() { return this.getAttribute('type') || ''; }
  set type(v) { this.setAttribute('type', v); }

  get style() { return this._style; }
  set style(v) { this._style = v || {}; }

  get dataset() {
    const out = {};
    for (const [name, value] of this.attributes) {
      if (name.startsWith('data-')) out[kebabToCamel(name.slice(5))] = value;
    }
    return out;
  }

  get firstChild() { return this.children[0] || null; }
  get lastChild() { return this.children[this.children.length - 1] || null; }
  get nextSibling() {
    if (!this.parentNode) return null;
    const idx = this.parentNode.children.indexOf(this);
    return idx >= 0 ? (this.parentNode.children[idx + 1] || null) : null;
  }

  get textContent() {
    let out = '';
    for (const child of this.children) out += child.textContent;
    return out;
  }
  set textContent(v) {
    for (const child of this.children) child.parentNode = null;
    this.children = [];
    const text = String(v == null ? '' : v);
    if (text) this.appendChild(new FakeText(text));
  }

  get innerHTML() { return this._rawHTML; }
  set innerHTML(html) {
    for (const child of this.children) child.parentNode = null;
    this.children = [];
    this._rawHTML = String(html == null ? '' : html);
    const parsed = parseHTML(this._rawHTML, this.ownerDocument);
    for (const child of parsed) this.appendChild(child);
  }

  get outerHTML() {
    const tag = this.tagName.toLowerCase();
    let attrs = '';
    for (const [name, value] of this.attributes) attrs += ' ' + name + '="' + escapeAttr(value) + '"';
    if (VOID_TAGS.has(tag)) return '<' + tag + attrs + '>';
    return '<' + tag + attrs + '>' + this.children.map((c) => c.outerHTML || escapeText(c.textContent)).join('') + '</' + tag + '>';
  }

  getAttribute(name) {
    const key = String(name).toLowerCase();
    return this.attributes.has(key) ? this.attributes.get(key) : null;
  }
  setAttribute(name, value) {
    this.attributes.set(String(name).toLowerCase(), String(value == null ? '' : value));
  }
  removeAttribute(name) { this.attributes.delete(String(name).toLowerCase()); }
  hasAttribute(name) { return this.attributes.has(String(name).toLowerCase()); }

  appendChild(child) {
    if (!child) return child;
    if (child.parentNode && typeof child.parentNode.removeChild === 'function') child.parentNode.removeChild(child);
    child.parentNode = this;
    this.children.push(child);
    return child;
  }
  removeChild(child) {
    const idx = this.children.indexOf(child);
    if (idx >= 0) this.children.splice(idx, 1);
    if (child) child.parentNode = null;
    return child;
  }
  prepend(child) {
    if (!child) return child;
    if (child.parentNode && typeof child.parentNode.removeChild === 'function') child.parentNode.removeChild(child);
    child.parentNode = this;
    this.children.unshift(child);
    return child;
  }
  insertBefore(newNode, refNode) {
    if (!newNode) return newNode;
    if (newNode.parentNode && typeof newNode.parentNode.removeChild === 'function') newNode.parentNode.removeChild(newNode);
    newNode.parentNode = this;
    const idx = refNode ? this.children.indexOf(refNode) : -1;
    if (idx === -1) this.children.push(newNode);
    else this.children.splice(idx, 0, newNode);
    return newNode;
  }
  insertAdjacentElement(position, el) {
    const where = String(position || '').toLowerCase();
    if (!el) return null;
    if (where === 'afterend' && this.parentNode) {
      this.parentNode.insertBefore(el, this.nextSibling);
    } else if (where === 'beforebegin' && this.parentNode) {
      this.parentNode.insertBefore(el, this);
    } else if (where === 'afterbegin') {
      this.prepend(el);
    } else {
      this.appendChild(el);
    }
    return el;
  }
  remove() {
    if (this.parentNode) this.parentNode.removeChild(this);
  }
  contains(node) {
    let cur = node;
    while (cur) {
      if (cur === this) return true;
      cur = cur.parentNode;
    }
    return false;
  }

  _walk(fn) {
    for (const child of this.children) {
      if (child.nodeType === 1) {
        fn(child);
        child._walk(fn);
      }
    }
  }
  querySelectorAll(selector) {
    const out = [];
    this._walk((el) => {
      if (matchesSelector(el, selector)) out.push(el);
    });
    return out;
  }
  querySelector(selector) {
    return this.querySelectorAll(selector)[0] || null;
  }
  matches(selector) { return matchesSelector(this, selector); }
  closest(selector) {
    let cur = this;
    while (cur && cur.nodeType === 1) {
      if (matchesSelector(cur, selector)) return cur;
      cur = cur.parentNode;
    }
    return null;
  }

  addEventListener(type, fn) {
    if (typeof fn !== 'function') return;
    const key = String(type);
    if (!this._listeners.has(key)) this._listeners.set(key, []);
    this._listeners.get(key).push(fn);
  }
  removeEventListener(type, fn) {
    const list = this._listeners.get(String(type));
    if (!list) return;
    const idx = list.indexOf(fn);
    if (idx >= 0) list.splice(idx, 1);
  }
  dispatchEvent(event) {
    const ev = event || {};
    const type = ev.type || '';
    ev.target = ev.target || this;
    if (typeof ev.preventDefault !== 'function') ev.preventDefault = () => { ev.defaultPrevented = true; };
    // stopPropagation() must halt the ancestor bubble chain (including the
    // document listener used by the production global click delegation).
    ev.stopPropagation = () => { ev._stop = true; };
    const invoke = (node) => {
      ev.currentTarget = node;
      const prop = node['on' + type];
      if (typeof prop === 'function') prop.call(node, ev);
      const listeners = (node._listeners && node._listeners.get(type)) || [];
      for (const fn of listeners.slice()) fn.call(node, ev);
    };
    let cur = this;
    while (cur && !ev._stop) {
      invoke(cur);
      cur = cur.parentNode;
    }
    if (!ev._stop && this.ownerDocument && this.ownerDocument._listeners) {
      ev.currentTarget = this.ownerDocument;
      const docListeners = this.ownerDocument._listeners.get(type) || [];
      for (const fn of docListeners.slice()) fn.call(this.ownerDocument, ev);
    }
    return !ev.defaultPrevented;
  }
  click() {
    return this.dispatchEvent({ type: 'click', target: this });
  }
  focus() {
    if (this.ownerDocument) this.ownerDocument.activeElement = this;
  }
  blur() {
    if (this.ownerDocument && this.ownerDocument.activeElement === this) this.ownerDocument.activeElement = null;
  }
  setSelectionRange(start, end) {
    this.selectionStart = start;
    this.selectionEnd = end;
  }
  scrollIntoView() {}
  setProperty(name, value) { this._style[name] = value; }
}

class FakeEvent {
  constructor(type, opts) {
    this.type = String(type);
    this.bubbles = !!(opts && opts.bubbles);
    this.defaultPrevented = false;
  }
  preventDefault() { this.defaultPrevented = true; }
  stopPropagation() {}
}

export function createFakeDocument() {
  const doc = {
    activeElement: null,
    _listeners: new Map(),
    createElement(tag) { return new FakeElement(tag, doc); },
    createEvent() { return new FakeEvent('event'); },
    addEventListener(type, fn) {
      const key = String(type);
      if (!this._listeners.has(key)) this._listeners.set(key, []);
      this._listeners.get(key).push(fn);
    },
    removeEventListener(type, fn) {
      const list = this._listeners.get(String(type));
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    getElementById(id) {
      const target = String(id);
      let found = null;
      const root = doc.body;
      const visit = (el) => {
        if (found) return;
        if (el.nodeType === 1) {
          if (el.getAttribute('id') === target) { found = el; return; }
          for (const child of el.children) visit(child);
        }
      };
      visit(root);
      return found;
    },
    querySelectorAll(selector) {
      const out = [];
      const visit = (el) => {
        if (el.nodeType === 1) {
          if (matchesSelector(el, selector)) out.push(el);
          for (const child of el.children) visit(child);
        }
      };
      visit(doc.body);
      return out;
    },
    querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  };
  doc.body = new FakeElement('body', doc);
  doc.documentElement = new FakeElement('html', doc);
  doc.documentElement.appendChild(doc.body);
  doc.app = new FakeElement('div', doc);
  doc.app.setAttribute('id', 'app');
  doc.body.appendChild(doc.app);
  docsById.set(doc, doc.app);
  return doc;
}

const docsById = new WeakMap();

/** Simple deterministic DOM signature used for uiHash diagnostics. */
export function domSignature(el) {
  if (!el || el.nodeType !== 1) return '';
  const tag = el.tagName.toLowerCase();
  const attrs = [];
  for (const key of Array.from(el.attributes.keys()).sort()) {
    if (key === 'style') continue;
    attrs.push(key + '=' + JSON.stringify(el.attributes.get(key)));
  }
  const children = el.children.map((child) => (
    child.nodeType === 3 ? JSON.stringify(child.textContent) : domSignature(child)
  )).join(',');
  return tag + '[' + attrs.join(' ') + ']{' + children + '}';
}

export { FakeElement, FakeText, FakeEvent };
