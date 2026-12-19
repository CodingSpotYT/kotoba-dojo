// DOM rendering. Design notes:
//  * The original Text node is KEPT in the DOM (emptied) and a sibling <span class="fgn-wrap"> holds the
//    rendered ruby. Frameworks (React/Vue) that hold references to the text node keep working, and
//    restoring is just writing the original string back.
//  * Edits the site makes to the text node are detected (characterData) and re-rendered.
const records = new WeakMap(); // Text node -> { wrapper, text, items, ctx }
const live = new Set(); // Text nodes we have rendered (strong refs, pruned on disconnect)
const wrapperOwner = new WeakMap(); // wrapper element -> Text node

export const isRendered = (node) => records.has(node);
export const getRecord = (node) => records.get(node);
export const liveCount = () => live.size;

function el(tag, cls, attrs) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (attrs) for (const k in attrs) e.setAttribute(k, attrs[k]);
  return e;
}

export function buildFragment(items, mode) {
  const frag = document.createDocumentFragment();
  for (const it of items) {
    if (it && typeof it === 'object' && it.sp) {
      if (mode === 'replace') { const sp = el('span', 'fgn-sp'); sp.textContent = ' '; frag.append(sp); }
      continue;
    }
    if (typeof it === 'string') { frag.append(document.createTextNode(it)); continue; }
    const tok = el('span', mode === 'replace' ? 'fgn-tok fgn-rep' : 'fgn-tok', { 'data-s': it.s, 'data-b': it.b, 'data-r': it.r });
    if (mode === 'replace') {
      const r = el('span', 'fgn-rep-r'); r.textContent = it.r;
      const o = el('span', 'fgn-rep-o'); o.textContent = it.s;
      tok.append(r, o);
    } else {
      for (const part of it.p) {
        if (typeof part === 'string') { tok.append(document.createTextNode(part)); continue; }
        const ruby = el('ruby', 'fgn-ruby');
        ruby.append(document.createTextNode(part[0]));
        const rp1 = el('rp'); rp1.textContent = '(';
        const rt = el('rt'); rt.textContent = part[1];
        const rp2 = el('rp'); rp2.textContent = ')';
        ruby.append(rp1, rt, rp2);
        tok.append(ruby);
      }
    }
    frag.append(tok);
  }
  return frag;
}

/** True if the items actually contain furigana-bearing tokens. */
export const hasTokens = (items) => items.some((i) => i && typeof i !== 'string' && i.s);

export function applyToTextNode(node, items, mode, ctx = 'page') {
  const parent = node.parentNode;
  if (!parent || !hasTokens(items)) return false;
  let rec = records.get(node);
  const text = rec ? rec.text : node.nodeValue;
  if (rec) rec.wrapper.remove();
  const wrapper = el('span', 'fgn-wrap');
  wrapper.append(buildFragment(items, mode));
  parent.insertBefore(wrapper, node.nextSibling);
  node.nodeValue = '';
  records.set(node, { wrapper, text, items, ctx });
  wrapperOwner.set(wrapper, node);
  live.add(node);
  return true;
}

export function restoreTextNode(node) {
  const rec = records.get(node);
  if (!rec) return;
  rec.wrapper.remove();
  if (node.nodeValue === '') node.nodeValue = rec.text;
  records.delete(node);
  live.delete(node);
}

/** The site removed the (emptied) text node itself: drop the orphaned wrapper. */
export function cleanupRemoved(node) {
  const rec = records.get(node);
  if (!rec) return false;
  rec.wrapper.remove();
  records.delete(node);
  live.delete(node);
  return true;
}

export function restoreAll() {
  for (const n of [...live]) restoreTextNode(n);
}

export function rerenderAll(modeFor) {
  for (const n of [...live]) {
    const rec = records.get(n);
    if (!rec || !n.isConnected) { live.delete(n); continue; }
    const wrapper = el('span', 'fgn-wrap');
    wrapper.append(buildFragment(rec.items, modeFor(rec.ctx)));
    rec.wrapper.replaceWith(wrapper);
    rec.wrapper = wrapper;
    wrapperOwner.set(wrapper, n);
  }
}

export function pruneDisconnected() {
  for (const n of live) {
    if (!n.isConnected) {
      const rec = records.get(n);
      if (rec) rec.wrapper.remove();
      records.delete(n);
      live.delete(n);
    }
  }
}

/** Original (unrendered) source text for a wrapper, and the source offset of a DOM position inside it. */
export function sourceOffsetWithin(wrapper, node, offset) {
  let pos = 0;
  const srcLen = (n) => {
    if (n.nodeType === 3) return n.nodeValue.length;
    if (n.classList && n.classList.contains('fgn-tok')) return (n.getAttribute('data-s') || '').length;
    return 0;
  };
  for (const child of wrapper.childNodes) {
    if (child === node || child.contains(node)) {
      if (child.nodeType === 3) return pos + offset;
      // inside a token: return the token start
      return pos;
    }
    pos += srcLen(child);
  }
  return pos;
}
export function sourceTextOfWrapper(wrapper) {
  const n = wrapperOwner.get(wrapper);
  const r = n && records.get(n);
  return r ? r.text : null;
}
