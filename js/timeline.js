// 「今日」画面：日付ストリップ＋縦タイムライン（ステップ2：見るだけ）

import { CONFIG } from './config.js';
import { timedEventsFor, alldayEventsFor } from './gcal.js';
import { store } from './store.js';
import { esc, catOf, iconFor } from './util.js';
import { openTaskSheet, toggleTaskDone, getLaterTasks, placeTask } from './tasks.js';
import { showActionMenu } from './menu.js';
import { routinesForDate, toggleRoutineDone, openRoutineSheet } from './routines.js';
import { initBlockDrag } from './drag.js';
import { initLater } from './later.js';

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'];

// ---------- 日付まわりの小道具 ----------
const pad = (n) => String(n).padStart(2, '0');
const fmtDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseDate = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
// 'YYYY-MM-DDTHH:mm' → その日の0時からの分
const minutesOf = (s) => { const [h, m] = s.slice(11).split(':').map(Number); return h * 60 + m; };
const hm = (min) => `${pad(Math.floor(min / 60) % 24)}:${pad(min % 60)}`;
const durText = (min) => {
  const h = Math.floor(min / 60), m = min % 60;
  return (h ? `${h}時間` : '') + (m ? `${m}分` : '');
};

// その日に表示する予定：登録したタスク（schedule シート）＋カレンダー由来のダミー
// ※カレンダー由来のダミーはステップ9で本物の Google カレンダーに置き換える
export function itemsFor(dateStr) {
  const mine = store.list('schedule')
    .filter((s) => s.date === dateStr && s.kind === 'task')
    .map((s) => {
      const t = store.get('tasks', s.ref_id);
      return t && { id: s.id, task_id: t.id, title: t.title, category: t.category, start: s.start,
        duration_min: s.duration_min, done: t.status === 'done', source: 'manual', priority: t.priority };
    })
    .filter(Boolean);
  // 時間帯のあるルーティンは自動でタイムラインに出す（時間帯がないものはルーティン画面のチェックリストだけ）
  const routines = routinesForDate(dateStr)
    .filter((r) => r.time)
    .map((r) => ({ id: `rt_${r.id}`, routine_id: r.id, title: r.name, category: r.category,
      start: `${dateStr}T${r.time}`, duration_min: r.duration_min || CONFIG.defaultDurationMin, done: r.done, source: 'routine' }));
  return [...timedEventsFor(dateStr), ...routines, ...mine];
}

// ---------- 状態 ----------
const today = fmtDate(new Date());
let selected = today;                       // 表示中の日付
let weekStart = startOfWeek(parseDate(today));
let showFree = CONFIG.showFreeSlots;

function startOfWeek(d) { return addDays(d, -d.getDay()); } // 日曜始まり

// ---------- DOM ----------
const strip = document.getElementById('date-strip');
const monthLabel = document.getElementById('month-label');
const timelineEl = document.getElementById('timeline');
const alldayEl = document.getElementById('allday');
const scrollEl = document.getElementById('screen-today');

// ---------- 日付ストリップ ----------
function renderStrip() {
  const first = weekStart;
  monthLabel.textContent = `${first.getFullYear()}年${first.getMonth() + 1}月`;
  strip.innerHTML = '';
  for (let i = 0; i < 7; i++) {
    const d = addDays(first, i);
    const s = fmtDate(d);
    const b = document.createElement('button');
    b.className = 'day' + (s === selected ? ' selected' : '') + (s === today ? ' is-today' : '');
    b.innerHTML = `<span class="dow">${WEEKDAYS[d.getDay()]}</span><span class="num">${d.getDate()}</span>`;
    b.addEventListener('click', () => { selected = s; renderAll(); });
    strip.appendChild(b);
  }
}

// 左右スワイプで週を移動
let swipeX = null;
strip.addEventListener('pointerdown', (e) => { swipeX = e.clientX; });
strip.addEventListener('pointerup', (e) => {
  if (swipeX === null) return;
  const dx = e.clientX - swipeX;
  swipeX = null;
  if (Math.abs(dx) > 50) { weekStart = addDays(weekStart, dx < 0 ? 7 : -7); renderStrip(); }
});
strip.addEventListener('pointercancel', () => { swipeX = null; });

document.getElementById('btn-today').addEventListener('click', () => {
  selected = today;
  weekStart = startOfWeek(parseDate(today));
  renderAll();
  scrollToNow();
});

const freeBtn = document.getElementById('btn-free');
freeBtn.addEventListener('click', () => { showFree = !showFree; renderTimeline(); });

// ---------- タイムライン ----------
const dayStartMin = () => CONFIG.dayStartHour * 60;
const dayEndMin = () => CONFIG.dayEndHour * 60;
const yOf = (min) => ((min - dayStartMin()) / 60) * CONFIG.hourHeightPx;

// 重なる予定を横に並べるため、列番号を割り当てる
function layoutColumns(items) {
  const sorted = [...items].sort((a, b) => a._s - b._s || a._e - b._e);
  const cols = [];              // 各列の末尾の終了時刻
  const groups = [];            // 重なりグループ
  let groupEnd = -1, current = null;
  for (const it of sorted) {
    if (it._s >= groupEnd) { current = []; groups.push(current); cols.length = 0; }
    let c = cols.findIndex((end) => end <= it._s);
    if (c === -1) c = cols.length;
    cols[c] = it._e;
    it._col = c;
    current.push(it);
    groupEnd = Math.max(groupEnd, it._e);
  }
  groups.forEach((g) => { const n = Math.max(...g.map((x) => x._col)) + 1; g.forEach((x) => (x._cols = n)); });
}

// 予定のない時間帯（30分以上）を求める
function freeSlots(items) {
  const busy = items.map((i) => [i._s, i._e]).sort((a, b) => a[0] - b[0]);
  const slots = [];
  let cursor = dayStartMin();
  for (const [s, e] of busy) {
    if (s - cursor >= CONFIG.freeSlotMinMinutes) slots.push([cursor, s]);
    cursor = Math.max(cursor, e);
  }
  if (dayEndMin() - cursor >= CONFIG.freeSlotMinMinutes) slots.push([cursor, dayEndMin()]);
  return slots;
}

function renderTimeline() {
  const H = CONFIG.hourHeightPx;
  const totalH = ((dayEndMin() - dayStartMin()) / 60) * H;
  timelineEl.style.height = `${totalH}px`;
  timelineEl.innerHTML = '';
  // 終日の予定（時間がないのでタイムラインの上に帯で出す）
  alldayEl.innerHTML = alldayEventsFor(selected)
    .map((e) => `<span class="allday-chip" style="--cat:${catOf(e.category).color}">${esc(e.title)}</span>`).join('');
  freeBtn.textContent = showFree ? '空き時間を隠す' : '空き時間を表示';

  // 時間の目盛り
  for (let h = CONFIG.dayStartHour; h <= CONFIG.dayEndHour; h++) {
    const y = (h - CONFIG.dayStartHour) * H;
    timelineEl.insertAdjacentHTML('beforeend',
      `<div class="hour-line" style="top:${y}px"><span>${h === 24 ? '24:00' : hm(h * 60)}</span></div>`);
  }

  // 表示範囲に収まるよう切り詰めた予定
  const items = itemsFor(selected)
    .map((i) => ({ ...i, _s: Math.max(minutesOf(i.start), dayStartMin()), _e: Math.min(minutesOf(i.start) + i.duration_min, dayEndMin()) }))
    .filter((i) => i._e > i._s);
  layoutColumns(items);

  // 空き時間カード
  if (showFree) {
    for (const [s, e] of freeSlots(items)) {
      timelineEl.insertAdjacentHTML('beforeend',
        `<div class="free-slot" data-s="${s}" data-e="${e}" style="top:${yOf(s) + 2}px;height:${yOf(e) - yOf(s) - 4}px">空き時間 ${durText(e - s)}</div>`);
    }
  }

  // 予定ブロック
  for (const it of items) {
    const cat = catOf(it.category);
    const el = document.createElement('div');
    el.className = 'block' + (it.done ? ' done' : '') + (it.source === 'calendar' ? ' cal' : '');
    el.style.cssText =
      `top:${yOf(it._s) + 1}px;height:${yOf(it._e) - yOf(it._s) - 2}px;` +
      `left:calc(var(--label-w) + (100% - var(--label-w)) * ${it._col / it._cols});` +
      `width:calc((100% - var(--label-w)) / ${it._cols} - 4px);--cat:${cat.color}`;
    const prio = it.priority ? `<span class="prio prio-${it.priority}"></span>` : '';
    if (it.task_id) { el.dataset.taskId = it.task_id; el.dataset.schId = it.id; }
    if (it.routine_id) el.dataset.routineId = it.routine_id; // ルーティンはドラッグ対象外（時間帯はルーティン側で編集）
    el.innerHTML =
      `<button class="check" data-act="toggle" aria-label="完了の切り替え">${it.done ? '✓' : ''}</button>` +
      `<div class="block-body"><div class="block-title">${iconFor(it.title)} ${esc(it.title)}${prio}</div>` +
      `<div class="block-time">${hm(minutesOf(it.start))}–${hm(minutesOf(it.start) + it.duration_min)}</div></div>` +
      (it.task_id ? '<div class="resize" aria-hidden="true"></div>' : ''); // 下端の長さ変更ハンドル
    timelineEl.appendChild(el);
  }

  renderNowBar();
}

// ---------- Nowバー ----------
function renderNowBar() {
  timelineEl.querySelector('.now-bar')?.remove();
  if (selected !== today) return;
  const now = new Date();
  const min = now.getHours() * 60 + now.getMinutes();
  if (min < dayStartMin() || min > dayEndMin()) return;
  timelineEl.insertAdjacentHTML('beforeend', `<div class="now-bar" style="top:${yOf(min)}px"></div>`);
}

function scrollToNow() {
  const bar = timelineEl.querySelector('.now-bar');
  if (!bar) return;
  scrollEl.scrollTo({ top: Math.max(0, bar.offsetTop + timelineEl.offsetTop - scrollEl.clientHeight / 3) });
}

function renderAll() {
  renderStrip();
  renderTimeline();
}

// 週・月画面から日付を指定して開くとき用
export function selectDate(dateStr) {
  selected = dateStr;
  weekStart = startOfWeek(parseDate(dateStr));
  renderAll();
  if (dateStr === today) scrollToNow(); else scrollEl.scrollTop = 0;
}

// ---------- 起動 ----------
// ブロックのタップ：チェックなら完了の切り替えだけ、それ以外はタスク詳細を開く
// 空き時間カードのタップ：その空き時間に入れられる Later のタスクを候補として出す
timelineEl.addEventListener('click', (e) => {
  const slot = e.target.closest('.free-slot');
  if (slot) return suggestForSlot(Number(slot.dataset.s), Number(slot.dataset.e));
  const block = e.target.closest('.block');
  const toggle = e.target.closest('[data-act="toggle"]');
  if (block?.dataset.routineId) {
    if (toggle) toggleRoutineDone(block.dataset.routineId, selected);
    else openRoutineSheet(block.dataset.routineId);
    return;
  }
  const id = block?.dataset.taskId;
  if (!id) return; // カレンダーの予定は編集できない
  if (toggle) toggleTaskDone(id);
  else openTaskSheet(id);
});

function suggestForSlot(s, e) {
  const dur = Math.min(CONFIG.defaultDurationMin, e - s);
  const tasks = getLaterTasks();
  const title = `${hm(s)}–${hm(e)} の空き時間`;
  if (!tasks.length) return showActionMenu(`${title}（Later のタスクはありません）`, []);
  showActionMenu(`${title}に入れる`, tasks.map((t) => ({
    label: `${iconFor(t.title)} ${t.title}`,
    run: () => placeTask(t.id, selected, s, dur),
  })));
}

// ドラッグ中に「ここに置かれる」位置を示す点線のプレビュー
function showDrop(startMin, dur) {
  let el = timelineEl.querySelector('.drop-preview');
  if (!el) { el = document.createElement('div'); el.className = 'drop-preview'; timelineEl.appendChild(el); }
  el.style.top = `${yOf(startMin)}px`;
  el.style.height = `${yOf(startMin + dur) - yOf(startMin)}px`;
  el.textContent = `${hm(startMin)}–${hm(startMin + dur)}`;
}
const hideDrop = () => timelineEl.querySelector('.drop-preview')?.remove();

export function initToday() {
  // ドラッグ操作や Later から使うための、タイムラインの座標変換などの道具
  const ctx = {
    timelineEl, scrollEl,
    dayStart: dayStartMin, dayEnd: dayEndMin, yOf,
    minAt: (clientY) => dayStartMin() + ((clientY - timelineEl.getBoundingClientRect().top) / CONFIG.hourHeightPx) * 60,
    snap: (m) => Math.round(m / CONFIG.snapMinutes) * CONFIG.snapMinutes,
    getSelected: () => selected,
    rerender: renderTimeline,
    showDrop, hideDrop,
  };
  initBlockDrag(ctx);
  initLater(ctx);
  store.subscribe(renderTimeline);
  renderAll();
  scrollToNow();
  setInterval(renderNowBar, 60 * 1000); // 1分ごとにNowバーを動かす
}
