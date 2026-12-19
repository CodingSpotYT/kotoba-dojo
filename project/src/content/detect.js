// Finds text nodes that should receive furigana. Uses TreeWalker, understands open shadow roots.
import { hasKanji } from '../shared/kana.js';

export const SKIP_SELECTOR = [
  'script', 'style', 'noscript', 'textarea', 'input', 'select', 'option', 'code', 'pre', 'kbd', 'samp',
  'ruby', 'rt', 'rp', 'template', 'svg', 'math', 'title', 'iframe', 'object', 'canvas',
  '[contenteditable]:not([contenteditable="false"])', '.fgn-wrap', '[data-fgn-skip]', '#fgn-dict-host',
  '[translate="no"]', '.notranslate',
].join(',');

export const USERNAME_SELECTOR = [
  '#author-text', '#channel-name', '#owner-name', 'ytd-channel-name', '#avatar',
  '.username', '.user-name', '.author', '[data-username]', '[itemprop="author"]',
  'a[href^="/@"]', 'a[href*="/@"]',
].join(',');

export function isSkipped(el) {
  try { return el.matches(SKIP_SELECTOR) || !!el.closest(SKIP_SELECTOR) || el.isContentEditable; } catch { return true; }
}

/**
 * Collect candidate text nodes under `root` (a Node). `extraReject(el)` lets callers exclude subtrees
 * (e.g. YouTube captions, which have their own low-latency path). `onShadow(shadowRoot)` is called
 * for every open shadow root encountered so the caller can observe/style it.
 */
export function collectTextNodes(root, { extraReject, onShadow } = {}) {
  const out = [];
  if (!root) return out;
  if (root.nodeType === 3) {
    const p = root.parentElement;
    if (hasKanji(root.nodeValue) && p && !isSkipped(p) && !(extraReject && extraReject(p))) out.push(root);
    return out;
  }
  if (root.nodeType === 1 && (isSkipped(root) || (extraReject && extraReject(root)))) return out;
  const doc = root.ownerDocument || root;
  const walker = doc.createTreeWalker(root, 1 | 4, {
    acceptNode(n) {
      if (n.nodeType === 1) {
        if (n.matches(SKIP_SELECTOR) || n.isContentEditable || (extraReject && extraReject(n))) return 2; // REJECT subtree
        if (n.shadowRoot && onShadow) {
          onShadow(n.shadowRoot);
          out.push(...collectTextNodes(n.shadowRoot, { extraReject, onShadow }));
        }
        return 3; // SKIP element, descend
      }
      return hasKanji(n.nodeValue) ? 1 : 3;
    },
  });
  while (walker.nextNode()) out.push(walker.currentNode);
  if (root.nodeType === 1 && root.shadowRoot && onShadow) {
    onShadow(root.shadowRoot);
    out.push(...collectTextNodes(root.shadowRoot, { extraReject, onShadow }));
  }
  return out;
}
