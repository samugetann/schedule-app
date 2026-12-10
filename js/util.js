// 複数の画面で使う小さな道具

import { CONFIG } from './config.js';

export const pad = (n) => String(n).padStart(2, '0');

// ユーザーが入力した文字を HTML に埋め込むときは必ずこれを通す（表示崩れ・XSS 防止）
export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// 現在時刻を 'YYYY-MM-DDTHH:mm' で返す
export function nowStr() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export const catOf = (id) => CONFIG.categories.find((c) => c.id === id) ?? CONFIG.categories[0];

export const iconFor = (title) =>
  (CONFIG.iconRules.find((r) => title.includes(r.keyword)) ?? { icon: CONFIG.defaultIcon }).icon;

// メモのタイトル。タイトルがない古いメモは、本文の1行目を代わりに使う
export function memoTitle(m) {
  if (m.title) return m.title;
  const first = String(m.body ?? '').split('\n')[0].trim();
  if (!first) return '（無題）';
  return first.length > 20 ? `${first.slice(0, 20)}…` : first;
}

export const PRIORITY_LABEL = { high: '高', mid: '中', low: '低' };
