// Document copy is found by walking the markup; runtime copy in script.js is marked with `t()`.

import { isUnit, UNIT_MARKER } from './guard.mjs';

const SKIP_ELEMENTS = new Set(['script', 'style', 'svg', 'pre', 'code']);

/// Marks an element whose subtree must never be translated (the ASCII logo).
const SKIP_ATTRIBUTE = 'data-i18n-skip';

/// Brand names a translator would mangle or transliterate.
const PROTECTED = new Set([
  'Nymbot', 'Nymchat', 'Nostr', 'Zapstore',
  // Store names are brands, not prose — Apple and Google keep them in English.
  'App Store', 'Google Play', 'TestFlight',
  // The legal entity behind the site. A translated company name names nobody.
  '21 Million LLC',
]);

const TEXT_ATTRIBUTES = ['alt', 'title', 'placeholder', 'aria-label'];

const META_CONTENT = new Set([
  'description', 'og:title', 'og:description',
  'twitter:title', 'twitter:description', 'apple-mobile-web-app-title',
  'og:image:alt', 'twitter:image:alt',
]);

/// Anything outside this set is left encoded rather than guessed at.
const ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0',
  copy: '\u00a9', reg: '\u00ae', larr: '\u2190', rarr: '\u2192',
  ndash: '\u2013', mdash: '\u2014', hellip: '\u2026',
};

/// Translators get decoded text, or `&amp;` comes back and is escaped twice.
function decodeEntities(text) {
  return text.replace(/&(#[Xx][0-9a-fA-F]+|#[0-9]+|[a-zA-Z][a-zA-Z0-9]*);/g, (whole, body) => {
    if (body[0] === '#') {
      const code = body[1] === 'x' || body[1] === 'X'
        ? parseInt(body.slice(2), 16)
        : parseInt(body.slice(1), 10);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    }
    return Object.prototype.hasOwnProperty.call(ENTITIES, body) ? ENTITIES[body] : whole;
  });
}

/// Text that is a value, not prose: numbers, symbols, single glyphs, URLs.
function isTranslatable(text) {
  const t = text.trim();
  if (t.length < 2) return false;
  if (!/\p{L}/u.test(t)) return false;
  if (/^[\d\s.,:%+\-–—/]+$/.test(t)) return false;
  if (/^https?:\/\//i.test(t)) return false;
  if (/^[@#][\w-]+$/.test(t)) return false;
  // An address, not prose: a transliterated email is unusable.
  if (/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(t)) return false;
  if (/^[\w-]+(\.[\w-]+)+$/.test(t)) return false;
  if (PROTECTED.has(t)) return false;
  return true;
}

function* walkText(html) {
  // `<!...>` covers comments and the doctype, which would otherwise read as prose.
  const tagOrText = /<!--[\s\S]*?-->|<![^>]*>|<\/?([a-zA-Z][\w-]*)\b[^>]*>|[^<]+/g;
  const skipStack = [];
  let m;
  while ((m = tagOrText.exec(html)) !== null) {
    const chunk = m[0];
    const start = m.index;
    if (chunk.startsWith('<!')) continue; // comments and <!DOCTYPE>
    if (chunk.startsWith('<')) {
      const tag = (m[1] || '').toLowerCase();
      const closing = chunk.startsWith('</');
      const selfClosing = chunk.endsWith('/>') || /^(br|img|input|meta|link|hr|source|path|circle|line|rect|polygon|use)$/.test(tag);
      const opaque = SKIP_ELEMENTS.has(tag) || (!closing && chunk.includes(SKIP_ATTRIBUTE));
      if (opaque && !selfClosing) {
        if (closing) {
          if (skipStack[skipStack.length - 1] === tag) skipStack.pop();
        } else {
          skipStack.push(tag);
        }
      } else if (closing && skipStack[skipStack.length - 1] === tag) {
        skipStack.pop();
      }
      continue;
    }
    if (skipStack.length > 0) continue;
    yield { text: chunk, start, end: start + chunk.length };
  }
}

/// Elements that sit inside a sentence; anything else ends one.
const INLINE = new Set([
  'a', 'abbr', 'b', 'bdi', 'bdo', 'br', 'cite', 'code', 'data', 'dfn', 'em', 'i', 'img', 'kbd',
  'mark', 'q', 's', 'samp', 'small', 'span', 'strong', 'sub', 'sup', 'time', 'u', 'var', 'wbr',
]);

const VOID = /^(br|img|input|meta|link|hr|source|path|circle|line|rect|polygon|use|wbr|area|base|col|embed|param|track)$/;

/// A tree just deep enough to see which text and inline elements share a sentence.
function parseTree(html) {
  const tagOrText = /<!--[\s\S]*?-->|<![^>]*>|<\/?([a-zA-Z][\w-]*)\b[^>]*>|[^<]+/g;
  const root = { tag: '#root', children: [] };
  const stack = [root];
  let m;
  while ((m = tagOrText.exec(html)) !== null) {
    const chunk = m[0];
    const start = m.index;
    const end = start + chunk.length;
    const top = stack[stack.length - 1];
    if (chunk.startsWith('<!')) {
      top.children.push({ tag: '#comment', start, end });
      continue;
    }
    if (!chunk.startsWith('<')) {
      top.children.push({ tag: '#text', start, end, text: chunk });
      continue;
    }
    const tag = (m[1] || '').toLowerCase();
    if (chunk.startsWith('</')) {
      const at = stack.map((n) => n.tag).lastIndexOf(tag);
      if (at <= 0) continue;
      // Elements left open inside this one end where it closes.
      while (stack.length > at + 1) {
        const open = stack.pop();
        open.closeStart = start;
        open.end = start;
      }
      const node = stack.pop();
      node.closeStart = start;
      node.end = end;
      continue;
    }
    const node = { tag, start, openEnd: end, end, children: [], skip: chunk.includes(SKIP_ATTRIBUTE) };
    top.children.push(node);
    if (chunk.endsWith('/>') || VOID.test(tag)) {
      node.void = true;
      node.closeStart = end;
      continue;
    }
    // Raw-text elements hold no markup worth parsing.
    if (tag === 'script' || tag === 'style') {
      const close = html.toLowerCase().indexOf(`</${tag}`, end);
      const stop = close === -1 ? html.length : close;
      node.closeStart = stop;
      const gt = html.indexOf('>', stop);
      node.end = gt === -1 ? html.length : gt + 1;
      tagOrText.lastIndex = node.end;
      continue;
    }
    stack.push(node);
  }
  while (stack.length > 1) {
    const node = stack.pop();
    node.closeStart = node.closeStart ?? html.length;
    node.end = html.length;
  }
  return root;
}

const isText = (node) => node.tag === '#text';
const opaque = (node) => SKIP_ELEMENTS.has(node.tag) || node.skip;

/// Whether an inline element's own words are prose, and so travel inside the sentence.
function hasProse(node) {
  if (isText(node)) return isTranslatable(decodeEntities(node.text));
  if (!node.children || opaque(node)) return false;
  return node.children.some(hasProse);
}

/// Everything below is text or inline, so the element can be carried whole.
function inlineOnly(node) {
  if (isText(node) || node.tag === '#comment') return true;
  if (!INLINE.has(node.tag)) return false;
  if (opaque(node) || node.void) return true;
  return node.children.every(inlineOnly);
}

/// Builds a unit's source text: prose decoded, every tag a numbered marker.
function unitOf(html, nodes) {
  const tags = [];
  let value = '';
  const walk = (list) => {
    for (const node of list) {
      if (node.tag === '#comment') continue;
      if (isText(node)) {
        value += decodeEntities(node.text);
        continue;
      }
      const n = tags.length;
      if (opaque(node) || node.void || !hasProse(node)) {
        tags.push({ n, start: node.start, end: node.end, atomic: true });
        value += `{${n}}`;
        continue;
      }
      tags.push({ n, start: node.start, end: node.openEnd, closeStart: node.closeStart, closeEnd: node.end });
      value += `{${n}}`;
      walk(node.children);
      value += `{/${n}}`;
    }
  };
  walk(nodes);
  return { value, tags };
}

/// The old per-text-node slots inside a range, kept as the fallback rendering.
function textSlots(html, start, end) {
  const slots = [];
  for (const run of walkText(html.slice(start, end))) {
    const lead = run.text.length - run.text.trimStart().length;
    const trail = run.text.length - run.text.trimEnd().length;
    const core = decodeEntities(run.text.slice(lead, run.text.length - trail));
    if (!isTranslatable(core)) continue;
    slots.push({ start: start + run.start + lead, end: start + run.end - trail, value: core, kind: 'text' });
  }
  return slots;
}

/// Sentences that hold a link, code or emphasis, found as runs of text and inline siblings.
function findUnits(html) {
  const units = [];
  const visit = (node) => {
    if (!node.children || opaque(node)) return;
    let run = [];
    const flush = () => {
      let list = run;
      run = [];
      const blank = (n) => n.tag === '#comment' || (isText(n) && !n.text.trim())
        || (!isText(n) && !hasProse(n));
      while (list.length && blank(list[0])) list = list.slice(1);
      while (list.length && blank(list[list.length - 1])) list = list.slice(0, -1);
      const prose = list.some((n) => isText(n) && isTranslatable(decodeEntities(n.text)));
      const elements = list.some((n) => !isText(n) && n.tag !== '#comment');
      if (!prose || !elements) {
        for (const n of list) if (!isText(n)) visit(n);
        return;
      }
      const textual = list.filter(isText).map((n) => n.text).join('');
      if (/[{}]/.test(textual)) {
        for (const n of list) if (!isText(n)) visit(n);
        return;
      }
      const start = list[0].start;
      const end = list[list.length - 1].end;
      const lead = isText(list[0]) ? list[0].text.length - list[0].text.trimStart().length : 0;
      const last = list[list.length - 1];
      const trail = isText(last) ? last.text.length - last.text.trimEnd().length : 0;
      const { value, tags } = unitOf(html, list);
      units.push({
        start: start + lead,
        end: end - trail,
        value: value.trim(),
        kind: 'unit',
        tags,
        parts: textSlots(html, start + lead, end - trail),
      });
    };
    for (const child of node.children) {
      if (isText(child) || child.tag === '#comment' || inlineOnly(child)) run.push(child);
      else {
        flush();
        visit(child);
      }
    }
    flush();
  };
  visit(parseTree(html));
  return units;
}

/// `{ start, end, value }`, where `value` is the English source; with `units`, a sentence carrying inline markup is one slot.
export function extractHtml(html, { units = false } = {}) {
  const slots = [];

  const found = units ? findUnits(html) : [];
  const inUnit = (at) => found.some((u) => at >= u.start && at < u.end);
  slots.push(...found);

  for (const run of walkText(html)) {
    // Preserve the surrounding whitespace; only the trimmed core is prose.
    const lead = run.text.length - run.text.trimStart().length;
    const trail = run.text.length - run.text.trimEnd().length;
    const core = decodeEntities(run.text.slice(lead, run.text.length - trail));
    if (!isTranslatable(core)) continue;
    if (found.length && inUnit(run.start + lead)) continue;
    slots.push({ start: run.start + lead, end: run.end - trail, value: core, kind: 'text' });
  }

  // Scanned per tag so an untranslatable element keeps its attributes too, e.g. `placeholder="owner/repo"`.
  const attrRe = new RegExp(`\\s(${TEXT_ATTRIBUTES.join('|')})="([^"]*)"`, 'g');
  const tagRe = /<[a-zA-Z][^>]*>/g;
  let m;
  let tag;
  const attrs = [];
  while ((tag = tagRe.exec(html)) !== null) {
    if (tag[0].includes(SKIP_ATTRIBUTE)) continue;
    attrRe.lastIndex = 0;
    while ((m = attrRe.exec(tag[0])) !== null) {
      const value = decodeEntities(m[2]);
      if (!isTranslatable(value)) continue;
      const valueStart = tag.index + m.index + m[0].indexOf('="') + 2;
      attrs.push({ start: valueStart, end: valueStart + m[2].length, value, kind: 'attr' });
    }
  }

  // <title> is inside no skipped element but is matched as its own tag pair.
  const titleRe = /<title>([^<]+)<\/title>/i;
  const titleMatch = titleRe.exec(html);
  if (titleMatch && isTranslatable(decodeEntities(titleMatch[1]))) {
    const valueStart = titleMatch.index + '<title>'.length;
    slots.push({
      start: valueStart,
      end: valueStart + titleMatch[1].length,
      value: decodeEntities(titleMatch[1]),
      kind: 'text',
    });
  }

  const metaRe = /<meta\b[^>]*>/gi;
  while ((m = metaRe.exec(html)) !== null) {
    const tag = m[0];
    const key = (/(?:name|property)="([^"]+)"/i.exec(tag) || [])[1];
    if (!key || !META_CONTENT.has(key.toLowerCase())) continue;
    const content = /content="([^"]*)"/i.exec(tag);
    if (!content || !isTranslatable(decodeEntities(content[1]))) continue;
    const valueStart = m.index + tag.indexOf(content[0]) + content[0].indexOf('="') + 2;
    slots.push({
      start: valueStart,
      end: valueStart + content[1].length,
      value: decodeEntities(content[1]),
      kind: 'attr',
    });
  }

  // Passes can overlap; keep the first slot at each offset and drop anything nested in it.
  slots.sort((a, b) => a.start - b.start || b.end - a.end);
  const merged = [];
  let lastEnd = -1;
  for (const slot of slots) {
    if (slot.start < lastEnd) continue;
    merged.push(slot);
    lastEnd = slot.end;
  }
  // An attribute inside a unit's tags is still its own slot.
  const covered = (a) => merged.some((s) => s.kind !== 'unit' && a.start >= s.start && a.start < s.end);
  const all = [...merged, ...attrs.filter((a) => !covered(a))];
  all.sort((a, b) => a.start - b.start || b.end - a.end);
  return all;
}

export function sourceStrings(html, options) {
  return [...new Set(extractHtml(html, options).map((s) => s.value))];
}

/// The text pieces a unit used to be translated as, so an older cache still renders it.
export function unitParts(value) {
  return String(value).split(UNIT_MARKER).map((p) => p.trim()).filter(isTranslatable);
}

/// Covered when the whole sentence is translated, or every piece it was translated as before.
export function isCovered(cache, source) {
  if (typeof cache[source] === 'string') return true;
  return isUnit(source) && unitParts(source).every((p) => typeof cache[p] === 'string');
}

/// Translations are third-party data, escaped for their slot, including quotes in attributes.
function escapeFor(kind, text) {
  const base = String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return kind === 'attr' ? base.replace(/"/g, '&quot;') : base;
}

/// Rebuilds a unit from a translation, or returns null when its markers do not pair up as the source's do.
function renderUnit(html, slot, translated, attrsIn) {
  const want = slot.value.match(UNIT_MARKER) || [];
  const got = String(translated).match(UNIT_MARKER) || [];
  if (want.length !== got.length || [...want].sort().join() !== [...got].sort().join()) return null;
  const byN = new Map(slot.tags.map((t) => [String(t.n), t]));
  const stack = [];
  let out = '';
  let cursor = 0;
  const re = new RegExp(UNIT_MARKER.source, 'g');
  let m;
  while ((m = re.exec(translated)) !== null) {
    out += escapeFor('text', translated.slice(cursor, m.index));
    cursor = m.index + m[0].length;
    const closing = m[0][1] === '/';
    const n = m[0].replace(/[{}/]/g, '');
    const tag = byN.get(n);
    if (!tag) return null;
    if (closing) {
      if (tag.atomic || stack.pop() !== n) return null;
      out += html.slice(tag.closeStart, tag.closeEnd);
    } else if (tag.atomic) {
      out += attrsIn(tag.start, tag.end);
    } else {
      stack.push(n);
      out += attrsIn(tag.start, tag.end);
    }
  }
  if (stack.length) return null;
  out += escapeFor('text', translated.slice(cursor));
  return out;
}

/// Unchanged slots keep their original bytes, so author entities survive and an identity pass is a no-op.
export function applyTranslations(html, lookup, options) {
  const slots = extractHtml(html, options);
  const attrSlots = slots.filter((s) => s.kind === 'attr');

  const replaceSlot = (slot) => {
    const replacement = lookup(slot.value);
    return (replacement === undefined || replacement === null || replacement === slot.value)
      ? html.slice(slot.start, slot.end)
      : escapeFor(slot.kind, replacement);
  };

  // A range of the document with the given slots replaced.
  const splice = (start, end, inside) => {
    let out = '';
    let cursor = start;
    for (const slot of inside) {
      out += html.slice(cursor, slot.start);
      out += replaceSlot(slot);
      cursor = slot.end;
    }
    return out + html.slice(cursor, end);
  };
  const attrsIn = (start, end) => splice(start, end, attrSlots.filter((a) => a.start >= start && a.end <= end));

  let out = '';
  let cursor = 0;
  for (let i = 0; i < slots.length; i++) {
    const slot = slots[i];
    if (slot.start < cursor) continue;
    out += html.slice(cursor, slot.start);
    if (slot.kind !== 'unit') {
      out += replaceSlot(slot);
      cursor = slot.end;
      continue;
    }
    const translated = lookup(slot.value);
    const whole = (typeof translated === 'string' && translated !== slot.value)
      ? renderUnit(html, slot, translated, attrsIn)
      : null;
    if (whole !== null) {
      out += whole;
    } else {
      const inside = [...slot.parts, ...attrSlots.filter((a) => a.start >= slot.start && a.end <= slot.end)]
        .sort((a, b) => a.start - b.start);
      out += splice(slot.start, slot.end, inside);
    }
    cursor = slot.end;
  }
  return out + html.slice(cursor);
}

/// A `t(` starting a call, not a declaration or an identifier's tail (`setTimeout(`).
const T_PREFIX = String.raw`(?<!function\s)(?<![\w$.])t\(`;

/// `t('…')`, `t("…")` or `t(\`…\`)` as a plain literal, optionally followed by more arguments.
const T_CALL = new RegExp(
  T_PREFIX +
  String.raw`\s*(?:'((?:[^'\\]|\\[\s\S])*)'|"((?:[^"\\]|\\[\s\S])*)"|` +
  '`((?:[^`\\\\$]|\\\\[\\s\\S])*)`' +
  String.raw`)\s*[,)]`,
  'g');

/// Every call site, matched or not, so an unsupported form fails the build.
const T_ANY = new RegExp(T_PREFIX, 'g');

const SHORT_ESCAPES = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', v: '\v', '0': '\0' };

/// Turns the bytes between the quotes back into the string the runtime sees.
function decodeJsString(body) {
  return body.replace(
    /\\(?:u\{([0-9a-fA-F]+)\}|u([0-9a-fA-F]{4})|x([0-9a-fA-F]{2})|([\s\S]))/g,
    (_m, codePoint, u4, x2, ch) => {
      if (codePoint !== undefined) return String.fromCodePoint(parseInt(codePoint, 16));
      if (u4 !== undefined) return String.fromCharCode(parseInt(u4, 16));
      if (x2 !== undefined) return String.fromCharCode(parseInt(x2, 16));
      if (ch === '\n') return ''; // line continuation
      return Object.prototype.hasOwnProperty.call(SHORT_ESCAPES, ch) ? SHORT_ESCAPES[ch] : ch;
    });
}

/// An unreadable call throws, since a dropped string would ship English inside a translated page.
export function scriptStrings(js) {
  const byOffset = new Map();
  let m;
  T_CALL.lastIndex = 0;
  while ((m = T_CALL.exec(js)) !== null) {
    byOffset.set(m.index, decodeJsString(m[1] ?? m[2] ?? m[3]));
  }
  T_ANY.lastIndex = 0;
  while ((m = T_ANY.exec(js)) !== null) {
    if (byOffset.has(m.index)) continue;
    const context = js.slice(m.index, m.index + 60).split('\n')[0];
    throw new Error(
      `t() must wrap a plain string literal so it can be extracted; found: ${context}`);
  }
  return [...new Set(byOffset.values())];
}
