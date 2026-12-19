// Heuristics for English -> Japanese webpage translation. No DOM here so tests can use it.
import { hasJapanese } from './kana.js';

const LATIN_RE = /[A-Za-z]/;
const URL_RE = /^(https?:\/\/|www\.)\S+$/i;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const HANDLE_RE = /^@[A-Za-z0-9._-]{2,}$/;
const CODEISH_RE = /^[\w./:@+-]+$/;

// Isolated UI labels that generic MT often mistranslates (Home -> 家, Comments -> 注釈).
export const UI_GLOSSARY = {
  home: 'ホーム', comments: 'コメント', comment: 'コメント', share: '共有', subscribe: 'チャンネル登録',
  subscribed: '登録済み', subscriptions: '登録チャンネル', library: 'ライブラリ', history: '履歴',
  settings: '設定', search: '検索', download: 'ダウンロード', downloads: 'ダウンロード',
  notifications: '通知', trending: '急上昇', shorts: 'ショート', playlists: '再生リスト',
  playlist: '再生リスト', watch: '視聴', reply: '返信', replies: '返信', like: '高く評価',
  likes: '高評価', dislike: '低く評価', save: '保存', saved: '保存済み', cancel: 'キャンセル',
  close: '閉じる', next: '次へ', previous: '前へ', back: '戻る', more: 'もっと見る',
  'show more': 'もっと見る', 'see more': 'もっと見る', 'sign in': 'ログイン', 'sign out': 'ログアウト',
  'log in': 'ログイン', 'log out': 'ログアウト', login: 'ログイン', logout: 'ログアウト',
  menu: 'メニュー', filter: 'フィルタ', filters: 'フィルタ', sort: '並べ替え', upload: 'アップロード',
  live: 'ライブ', chat: 'チャット', about: '概要', description: '説明', views: '回視聴',
};

export function glossaryLookup(text) {
  const key = text.trim().toLowerCase().replace(/\s+/g, ' ');
  return UI_GLOSSARY[key] || null;
}

export function looksEnglish(text) {
  if (!text) return false;
  const t = text.trim();
  if (t.length < 2 || t.length > 4000) return false;
  if (!LATIN_RE.test(t)) return false;
  if (hasJapanese(t)) return false;
  if (URL_RE.test(t) || EMAIL_RE.test(t) || HANDLE_RE.test(t)) return false;
  if (/^[\d\s.,:%+\-/#]+$/.test(t)) return false;
  if (CODEISH_RE.test(t) && !/\s/.test(t) && t.length < 24 && !glossaryLookup(t)) return false;
  const letters = (t.match(/[A-Za-z]/g) || []).length;
  return letters >= 2;
}

export function pageLooksJapanese(doc = document) {
  const lang = ((doc.documentElement && doc.documentElement.lang) || '').toLowerCase();
  if (lang.startsWith('ja')) return true;
  if (lang.startsWith('en')) return false;
  const sample = ((doc.body && doc.body.innerText) || '').slice(0, 4000);
  if (!sample.trim()) return false;
  const jp = (sample.match(/[\u3040-\u30FF\u4E00-\u9FFF]/g) || []).length;
  const latin = (sample.match(/[A-Za-z]/g) || []).length;
  return jp > 40 && jp > latin;
}

export function preserveSpace(original, translated) {
  const lead = original.match(/^\s*/)[0];
  const trail = original.match(/\s*$/)[0];
  return lead + translated.trim() + trail;
}
