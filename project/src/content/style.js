// Pushes user appearance settings into CSS custom properties on <html>. CSSOM writes are not blocked by
// page CSP, unlike injected <style> text.
const FONTS = {
  sans: '"Noto Sans JP","Hiragino Sans","Yu Gothic UI","Meiryo",system-ui,sans-serif',
  serif: '"Noto Serif JP","Hiragino Mincho ProN","Yu Mincho",serif',
  rounded: '"Zen Maru Gothic","Hiragino Maru Gothic ProN","M PLUS Rounded 1c",system-ui,sans-serif',
  mono: 'ui-monospace,"SFMono-Regular",Menlo,Consolas,monospace',
};

function luminance(rgb) {
  const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?/.exec(rgb);
  if (!m) return null;
  if (m[4] !== undefined && parseFloat(m[4]) < 0.1) return null;
  const [r, g, b] = [m[1], m[2], m[3]].map((v) => {
    v /= 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Best-effort detection of a dark page: first opaque background of body, then html. */
export function isDarkSite() {
  for (const e of [document.body, document.documentElement]) {
    if (!e) continue;
    const l = luminance(getComputedStyle(e).backgroundColor);
    if (l !== null) return l < 0.35;
  }
  try { return getComputedStyle(document.documentElement).colorScheme.includes('dark') || false; } catch { return false; }
}

export function applyStyleVars(s) {
  const root = document.documentElement;
  const set = (k, v) => (v === null ? root.style.removeProperty(k) : root.style.setProperty(k, v));
  set('--fgn-size', s.sizePct + '%');
  set('--fgn-gap', s.spacing + 'px');
  set('--fgn-align', s.align);
  set('--fgn-color', s.colorMode === 'custom' ? (isDarkSite() ? s.colorDark : s.colorLight) : null);
  const font = s.fontFamily === 'inherit' ? null : s.fontFamily === 'custom' ? (s.customFont || null) : FONTS[s.fontFamily];
  set('--fgn-font', font);
  set('--fgn-weight', s.fontWeight === 'inherit' ? null : s.fontWeight);
  set('--fgn-shadow', s.rtShadow ? '0 0 2px rgba(0,0,0,.45), 0 1px 1px rgba(0,0,0,.25)' : null);
  set('--fgn-bg', s.rtBackground ? 'color-mix(in srgb, currentColor 9%, transparent)' : null);
  set('--fgn-yt-size', s.ytSizePct + '%');
  set('--fgn-yt-color', s.ytColorMode === 'custom' ? s.ytColor : null);
  root.setAttribute('data-fgn-reveal', s.replaceReveal);
  root.setAttribute('data-fgn-dict', s.dictEnabled && s.dictClick !== 'off' ? 'on' : 'off');
}

export function clearStyleVars() {
  const root = document.documentElement;
  for (const k of ['--fgn-size', '--fgn-gap', '--fgn-align', '--fgn-color', '--fgn-font', '--fgn-weight', '--fgn-shadow', '--fgn-bg', '--fgn-yt-size', '--fgn-yt-color']) root.style.removeProperty(k);
  root.removeAttribute('data-fgn-reveal');
  root.removeAttribute('data-fgn-dict');
  root.classList.remove('fgn-reveal');
}
