// Google カレンダーの予定（GAS 経由で取得した読み取り専用データ）を、画面で使う形に直す

import { CONFIG } from './config.js';
import { store } from './store.js';

const pad = (n) => String(n).padStart(2, '0');
const dayOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const strOf = (d) => `${dayOf(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
const toDate = (s) => new Date(s.length === 10 ? `${s}T00:00` : s); // 時刻なしは0時として扱う（端末のローカル時刻）

// 予定の分類：メインカレンダーは primaryCalendarCategory、それ以外はカレンダー名で config の分類と照合
function categoryOf(ev) {
  if (ev.primary) return CONFIG.primaryCalendarCategory;
  return (CONFIG.categories.find((c) => c.calendarName === ev.calendar) ?? CONFIG.categories[0]).id;
}

// その日の「時間のある予定」。日をまたぐ予定は、その日の範囲に切り詰める。タイムライン用のブロックの形で返す
export function timedEventsFor(date) {
  const dayStart = toDate(date);
  const dayEnd = new Date(dayStart); dayEnd.setDate(dayEnd.getDate() + 1);
  const out = [];
  for (const ev of store.calendarEvents()) {
    if (ev.allDay) continue;
    const s = toDate(ev.start), e = toDate(ev.end);
    if (e <= dayStart && !(e.getTime() === s.getTime() && s >= dayStart)) continue;
    if (s >= dayEnd) continue;
    const cs = s > dayStart ? s : dayStart;
    const ce = e < dayEnd ? e : dayEnd;
    const dur = Math.round((ce - cs) / 60000);
    out.push({
      id: `cal_${ev.id}_${ev.start}`, title: ev.title || '（タイトルなし）', category: categoryOf(ev),
      start: strOf(cs), duration_min: dur > 0 ? dur : 15, // 長さ0分の予定は15分の幅で見せる
      done: false, source: 'calendar',
    });
  }
  return out;
}

// その日の「終日の予定」。end は含まない翌日なので、start <= 日付 < end で判定する
export function alldayEventsFor(date) {
  return store.calendarEvents()
    .filter((ev) => ev.allDay && ev.start <= date && date < ev.end)
    .map((ev) => ({ title: ev.title || '（タイトルなし）', category: categoryOf(ev) }));
}
