// User preferences (chrome.storage.local — never synced, never leaves the machine).
export const DEFAULTS = {
  // general
  enabled: true,
  furigana: true,
  excludedSites: [],
  theme: 'auto', // auto | light | dark (extension UI only)
  // translation (English -> Japanese)
  translateEnabled: false,
  translateMode: 'all', // all | allowlist
  translateAllowlist: [],
  translateDisallowlist: [],
  // appearance
  displayMode: 'ruby', // ruby | replace
  replaceReveal: 'alt', // alt | hover | off
  colorMode: 'auto', // auto | custom
  colorLight: '#b3261e',
  colorDark: '#ff9d94',
  sizePct: 55,
  spacing: 0, // px, positive lifts the reading away from the base text
  fontFamily: 'inherit', // inherit | sans | serif | rounded | mono | custom
  customFont: '',
  fontWeight: 'inherit',
  align: 'center', // center | start | space-between | space-around
  rtShadow: false,
  rtBackground: false,
  // youtube
  ytEnabled: true,
  ytAuto: true,
  ytPreferManual: true,
  ytPrefetch: true,
  ytPauseOnLookup: true,
  ytMode: 'inherit', // inherit | ruby | replace
  ytSizePct: 60,
  ytColorMode: 'custom', // inherit | custom
  ytColor: '#ffe082',
  // dictionary
  dictEnabled: true,
  dictClick: 'click', // off | click | alt
  dictSelect: true,
  dictShortcutEnabled: true,
  dictShortcut: 'Alt+J',
  // performance
  cacheEnabled: true,
  batchSize: 40,
  dynamic: true,
  visibleOnly: true,
  debounceMs: 120,
};

export async function getSettings() {
  const stored = await chrome.storage.local.get('settings');
  return { ...DEFAULTS, ...(stored.settings || {}) };
}
export async function patchSettings(patch) {
  const cur = await getSettings();
  const next = { ...cur, ...patch };
  await chrome.storage.local.set({ settings: next });
  return next;
}
export async function resetSettings() {
  await chrome.storage.local.set({ settings: { ...DEFAULTS } });
  return { ...DEFAULTS };
}
export function onSettingsChanged(cb) {
  const fn = (changes, area) => {
    if (area === 'local' && changes.settings) cb({ ...DEFAULTS, ...(changes.settings.newValue || {}) });
  };
  chrome.storage.onChanged.addListener(fn);
  return () => chrome.storage.onChanged.removeListener(fn);
}

export function hostMatches(host, pattern) {
  host = host.toLowerCase();
  pattern = pattern.toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^www\./, '');
  return host === pattern || host === 'www.' + pattern || host.endsWith('.' + pattern);
}
export function isSiteExcluded(settings, host) {
  return (settings.excludedSites || []).some((p) => p && hostMatches(host, p));
}
export function siteActive(settings, host) {
  return settings.enabled && !isSiteExcluded(settings, host);
}
export function listHasHost(list, host) {
  return (list || []).some((p) => p && hostMatches(host, p));
}
export function normalizeHost(value) {
  return String(value || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^www\./, '');
}
/** Disallowlist always wins. Allowlist mode translates only listed hosts. */
export function siteTranslateAllowed(settings, host) {
  if (!settings.enabled || !settings.translateEnabled || isSiteExcluded(settings, host)) return false;
  if (listHasHost(settings.translateDisallowlist, host)) return false;
  if (settings.translateMode === 'allowlist') return listHasHost(settings.translateAllowlist, host);
  return true;
}
