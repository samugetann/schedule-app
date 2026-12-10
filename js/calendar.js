// 週・月画面：週表示、月表示（1か月ずつ）、日付の詳細、Claude の見通し、提案の履歴

import { store } from './store.js';
import { esc, pad, catOf, iconFor, memoTitle } from './util.js';
import { openMemoSheet } from './memos.js';
import { itemsFor } from './timeline.js';
import { routinesForDate } from './routines.js';
import { alldayEventsFor } from './gcal.js';

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'];
const MONTH_CELL_MAX_LINES = 3; // 月表示の1マスに出す予定名の最大数

const fmt = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseDate = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const weekStartOf = (d) => addDays(d, -d.getDay()); // 日曜始まり
const dateLabel = (s) => { const d = parseDate(s); return `${d.getMonth() + 1}月${d.getDate()}日（${WEEKDAYS[d.getDay()]}）`; };

const today = fmt(new Date());
let mode = 'week';                                       // 'week' | 'month'
let weekStart = weekStartOf(parseDate(today));
let monthFirst = new Date(parseDate(today).getFullYear(), parseDate(today).getMonth(), 1);
let selectedDay = today;                                 // 月表示で詳細を出している日

const toolbarEl = document.getElementById('cal-toolbar');
const viewEl = document.getElementById('cal-view');
const outlookEl = document.getElementById('cal-outlook');
const historyEl = document.getElementById('cal-history');

// ---------- その日にあったこと ----------
// entries：タイムラインに置いた予定／タスクの締切／（置いていなくても）その日に完了したタスク
// routines：その日のルーティンと、達成したかどうか
function dayData(date) {
  const entries = [];
  const placed = new Set();
  for (const i of itemsFor(date)) {
    if (i.source === 'routine') continue; // ルーティンは下で別に扱う
    const isCal = i.source === 'calendar'; // Google カレンダーの予定
    if (!isCal) placed.add(i.task_id);
    entries.push({ kind: isCal ? 'calendar' : 'task', time: i.start.slice(11), title: i.title, color: catOf(i.category).color, done: i.done });
  }
  // 終日の予定は時刻の代わりに「終日」と表示し、いちばん上に並べる
  for (const a of alldayEventsFor(date)) entries.push({ kind: 'calendar', time: '終日', title: a.title, color: catOf(a.category).color, done: false });
  for (const t of store.list('tasks')) {
    const color = catOf(t.category).color;
    if (t.status === 'todo' && t.deadline?.slice(0, 10) === date) {
      entries.push({ kind: 'deadline', time: t.deadline.slice(11), title: t.title, color, done: false });
    }
    if (t.status === 'done' && t.done_at?.slice(0, 10) === date && !placed.has(t.id)) {
      entries.push({ kind: 'completed', time: t.done_at.slice(11), title: t.title, color, done: true });
    }
  }
  const sortKey = (e) => (e.time === '終日' ? '' : e.time);
  entries.sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
  const routines = routinesForDate(date).map((r) => ({ name: r.name, time: r.time, done: r.done, color: catOf(r.category).color }));
  // メモ：タイトルと、本文（週表示では目立たない形で添える）
  const memos = store.list('memos').filter((m) => m.date === date)
    .map((m) => ({ id: m.id, title: memoTitle(m), note: m.title ? String(m.body ?? '').replace(/\s+/g, ' ').trim() : '' }));
  return { entries, routines, memos };
}

const mark = (e) => (e.kind === 'deadline' ? '⏰' : e.done ? '✓' : '');
function gotoDay(date) { document.dispatchEvent(new CustomEvent('goto-day', { detail: date })); }

// ---------- ツールバー（画面上部に固定。CSS の position: sticky） ----------
function renderToolbar() {
  let nav;
  if (mode === 'week') {
    const end = addDays(weekStart, 6);
    nav = { label: `${weekStart.getMonth() + 1}/${weekStart.getDate()} 〜 ${end.getMonth() + 1}/${end.getDate()}`, now: '今週' };
  } else {
    nav = { label: `${monthFirst.getFullYear()}年${monthFirst.getMonth() + 1}月`, now: '今月' };
  }
  toolbarEl.innerHTML = `
    <div class="seg">
      <button data-mode="week" class="${mode === 'week' ? 'on' : ''}">週</button>
      <button data-mode="month" class="${mode === 'month' ? 'on' : ''}">月</button>
    </div>
    <div class="cal-nav">
      <button class="chip" data-nav="-1" aria-label="前へ">‹</button>
      <span class="cal-range">${nav.label}</span>
      <button class="chip" data-nav="1" aria-label="次へ">›</button>
      <button class="chip" data-nav="today">${nav.now}</button>
    </div>`;
}

toolbarEl.addEventListener('click', (e) => {
  const m = e.target.closest('[data-mode]');
  if (m) { mode = m.dataset.mode; return render(); }
  const n = e.target.closest('[data-nav]');
  if (!n) return;
  const step = n.dataset.nav;
  if (mode === 'week') {
    weekStart = step === 'today' ? weekStartOf(parseDate(today)) : addDays(weekStart, 7 * Number(step));
  } else {
    const t = parseDate(today);
    monthFirst = step === 'today' ? new Date(t.getFullYear(), t.getMonth(), 1) : new Date(monthFirst.getFullYear(), monthFirst.getMonth() + Number(step), 1);
    // 表示中の月に入らない日の詳細は閉じる。「今月」に戻したときは今日を選ぶ
    selectedDay = step === 'today' ? today : (selectedDay && selectedDay.slice(0, 7) === fmt(monthFirst).slice(0, 7) ? selectedDay : null);
  }
  render();
});

// ---------- 週表示 ----------
function renderWeek() {
  let html = '';
  for (let i = 0; i < 7; i++) {
    const d = addDays(weekStart, i), s = fmt(d);
    const { entries, routines, memos } = dayData(s);
    const rt = routines.length ? `<div class="week-entry rt" style="--cat:var(--sub)"><span class="we-title">🔁 ルーティン ${routines.filter((r) => r.done).length}/${routines.length} 達成</span></div>` : '';
    // メモ：タイトルは予定と同じ見た目、本文は同じ行に小さい薄い文字で添える
    const mm = memos.map((m) => `<div class="week-entry memo" style="--cat:var(--sub)"><span class="we-time">📓</span>
      <span class="we-title">${esc(m.title)}${m.note ? `<span class="we-note">　${esc(m.note)}</span>` : ''}</span></div>`).join('');
    html += `<div class="week-day ${s === today ? 'is-today' : ''}" data-date="${s}">
      <div class="week-head"><b>${d.getMonth() + 1}/${d.getDate()}</b><span>${WEEKDAYS[d.getDay()]}</span></div>
      <div class="week-body">${entries.length || rt || mm
        ? entries.map((e) => `<div class="week-entry ${e.done ? 'done' : ''}" style="--cat:${e.color}">
            <span class="we-time">${e.time}</span><span class="we-title">${mark(e)} ${esc(e.title)}</span></div>`).join('') + mm + rt
        : '<span class="we-none">予定なし</span>'}</div>
    </div>`;
  }
  viewEl.innerHTML = html;
}

// ---------- 月表示（1か月ずつ） ----------
function renderMonth() {
  const y = monthFirst.getFullYear(), mo = monthFirst.getMonth();
  const days = new Date(y, mo + 1, 0).getDate();
  const cache = {};
  let cells = '';
  for (let d = 1; d <= days; d++) {
    const s = fmt(new Date(y, mo, d));
    const data = (cache[s] = dayData(s));
    // 1マスの行：予定・タスクのあとにメモ（月はタイトルだけ）
    const lines = [...data.entries.map((e) => ({ ...e, memo: false })), ...data.memos.map((m) => ({ title: m.title, memo: true }))];
    const shown = lines.slice(0, MONTH_CELL_MAX_LINES);
    const more = lines.length - shown.length;
    const doneCount = data.routines.filter((r) => r.done).length;
    cells += `<button class="mg-day ${s === today ? 'is-today' : ''} ${s === selectedDay ? 'is-selected' : ''}" data-day="${s}">
      <span class="mg-num">${d}</span>
      ${shown.map((e) => `<span class="mg-line ${e.done ? 'done' : ''} ${e.memo ? 'memo' : ''}" style="--cat:${e.color ?? 'var(--sub)'}">${e.memo ? '📓' : ''}${esc(e.title)}</span>`).join('')}
      ${more > 0 ? `<span class="mg-more">+${more}</span>` : ''}
      ${data.routines.length ? `<span class="mg-rt ${doneCount === data.routines.length ? 'all' : ''}">🔁${doneCount}/${data.routines.length}</span>` : ''}
    </button>`;
  }
  viewEl.innerHTML = `
    <div class="month-grid">
      ${WEEKDAYS.map((w) => `<div class="mg-dow">${w}</div>`).join('')}
      ${'<div></div>'.repeat(monthFirst.getDay())}${cells}
    </div>
    ${selectedDay && cache[selectedDay] ? dayDetail(selectedDay, cache[selectedDay]) : '<div class="we-none dd-hint">日付をタップすると、その日の詳細が出ます</div>'}`;
}

// 選んだ日の詳細：予定、完了したタスク、ルーティンの達成状況
function dayDetail(date, { entries, routines, memos }) {
  const KIND = { task: '', deadline: '締切', completed: '完了' };
  const rows = entries.map((e) => `<div class="dd-row ${e.done ? 'done' : ''}" style="--cat:${e.color}">
      <span class="we-time">${e.time}</span><span class="dd-title">${esc(e.title)}</span>
      <span class="dd-tag">${e.kind === 'calendar' ? '' : e.kind === 'task' ? (e.done ? '✓ 完了' : '未完了') : `${e.kind === 'completed' ? '✓ ' : '⏰ '}${KIND[e.kind]}`}</span></div>`).join('');
  const rrows = routines.map((r) => `<div class="dd-row ${r.done ? 'done' : ''}" style="--cat:${r.color}">
      <span class="we-time">${r.time || '—'}</span><span class="dd-title">${esc(r.name)}</span>
      <span class="dd-tag">${r.done ? '✓ 達成' : '○ 未達成'}</span></div>`).join('');
  // メモはタイトルだけ。タップすると編集シートで本文を見られる
  const mrows = memos.map((m) => `<div class="dd-row memo-row" data-memo="${m.id}" style="--cat:var(--sub)">
      <span class="we-time">📓</span><span class="dd-title">${esc(m.title)}</span></div>`).join('');
  return `<div class="day-detail">
    <div class="dd-head"><b>${dateLabel(date)}</b><button class="chip" data-open="${date}">この日を開く</button></div>
    ${rows ? `<div class="dd-sec">予定・タスク</div>${rows}` : ''}
    ${mrows ? `<div class="dd-sec">メモ</div>${mrows}` : ''}
    ${rrows ? `<div class="dd-sec">ルーティン</div>${rrows}` : ''}
    ${!rows && !rrows && !mrows ? '<div class="we-none">この日の記録はありません</div>' : ''}
  </div>`;
}

viewEl.addEventListener('click', (e) => {
  const open = e.target.closest('[data-open]');
  if (open) return gotoDay(open.dataset.open);
  const memo = e.target.closest('[data-memo]');
  if (memo) return openMemoSheet(memo.dataset.memo);
  const cell = e.target.closest('.mg-day');
  if (cell) {
    selectedDay = cell.dataset.day;
    renderMonth();
    // 詳細パネルが画面の外にあるときだけスクロールして見せる
    viewEl.querySelector('.day-detail')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    return;
  }
  const week = e.target.closest('.week-day');
  if (week) gotoDay(week.dataset.date);
});

// ---------- Claude の見通し・提案履歴 ----------
// proposals シートの payload は JSON 文字列（またはオブジェクト）
function payloadOf(p) {
  if (typeof p.payload !== 'string') return p.payload ?? {};
  try { return JSON.parse(p.payload); } catch { return {}; }
}
const TYPE_LABEL = { daily: '翌日', weekly: '週', monthly: '月' };
const STATUS_LABEL = { new: '未確認', partial: '一部採用', adopted: '採用', dismissed: '却下' };

function latest(type) {
  return store.list('proposals').filter((p) => p.type === type).sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
}

function renderOutlook() {
  const parts = [['weekly', '今週の見通し'], ['monthly', '今月の見通し']].map(([type, label]) => {
    const p = latest(type);
    if (!p) return `<div class="outlook"><div class="outlook-label">${label}</div><div class="we-none">まだ提案はありません</div></div>`;
    const pl = payloadOf(p);
    // notes は「日付ごとの短い文」の配列。文字列でも {date, text} でも表示できるようにしておく
    const notes = (pl.notes ?? []).map((n) => (typeof n === 'string' ? n : `${n.date ? n.date.slice(5).replace('-', '/') + ' ' : ''}${n.text ?? ''}`));
    return `<div class="outlook"><div class="outlook-label">${label}</div>
      <div class="outlook-summary">${esc(pl.summary ?? '')}</div>
      ${notes.length ? `<ul>${notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}</div>`;
  });
  outlookEl.innerHTML = `<h2 class="section-title">Claude の見通し</h2>${parts.join('')}`;
}

function renderHistory() {
  const ps = [...store.list('proposals')].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 30);
  historyEl.innerHTML = `<h2 class="section-title">提案の履歴</h2>` + (ps.length
    ? ps.map((p) => `<div class="history-row">
        <span class="h-type">${TYPE_LABEL[p.type] ?? p.type}</span>
        <span class="h-main">${p.target_date ? esc(p.target_date) + '　' : ''}${esc(payloadOf(p).summary ?? '')}</span>
        <span class="h-status">${STATUS_LABEL[p.status] ?? ''}</span></div>`).join('')
    : '<div class="we-none">まだ提案の履歴はありません</div>');
}

// ---------- 起動 ----------
function render() {
  renderToolbar();
  if (mode === 'week') renderWeek(); else renderMonth();
  renderOutlook();
  renderHistory();
}

export function initCalendar() {
  render();
  store.subscribe(render);
}
