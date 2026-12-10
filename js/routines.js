// ルーティン：作成・編集、今日のチェックリスト、継続日数

import { CONFIG } from './config.js';
import { store, newId } from './store.js';
import { esc, pad, nowStr, catOf, iconFor } from './util.js';
import { openSheet } from './sheet.js';

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'];
const REPEAT_LABEL = { daily: '毎日', weekdays: '平日', days: '曜日指定', weekly: '毎週' };

// ---------- 日付の小道具 ----------
const fmt = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseDate = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
// days 列は "1,3,5" のような文字列（スプレッドシートに入れやすいように）
const daysOf = (r) => String(r.days ?? '').split(',').filter((x) => x !== '').map(Number);

// ---------- データ処理 ----------
// その日に行うルーティンか（曜日の判定）
export function isDue(r, dateStr) {
  const dow = parseDate(dateStr).getDay();
  if (r.repeat === 'daily') return true;
  if (r.repeat === 'weekdays') return dow >= 1 && dow <= 5;
  return daysOf(r).includes(dow); // days / weekly
}

const logId = (date, rid) => `${date}_${rid}`;
export const isDone = (rid, date) => !!store.get('routine_log', logId(date, rid))?.done;

export function toggleRoutineDone(rid, date) {
  const id = logId(date, rid);
  if (store.get('routine_log', id)) store.update('routine_log', id, { done: !isDone(rid, date) });
  else store.add('routine_log', { id, date, routine_id: rid, done: true });
}

// その日に実施する予定のルーティンか（曜日に加えて、有効かどうかと作成日も見る）
// 作成日より前の日には出さない（作る前の日が「未達成」に見えないように）。created_at がない古いデータは常に出す
const dueOn = (r, date) => r.active && isDue(r, date) && (!r.created_at || date >= r.created_at.slice(0, 10));

// その日のルーティン（有効なものだけ）。done 付き
export function routinesForDate(date) {
  return store.list('routines').filter((r) => dueOn(r, date)).map((r) => ({ ...r, done: isDone(r.id, date) }));
}

// 連続で達成している回数。実施日でない日は飛ばす。今日がまだ未完了なら昨日までを数える
export function streakOf(r, todayStr) {
  const d = parseDate(todayStr);
  if (isDue(r, todayStr) && !isDone(r.id, todayStr)) d.setDate(d.getDate() - 1);
  let n = 0;
  for (let i = 0; i < 400; i++) {
    const s = fmt(d);
    if (isDue(r, s)) { if (isDone(r.id, s)) n++; else break; }
    d.setDate(d.getDate() - 1);
  }
  return n;
}

const repeatText = (r) =>
  REPEAT_LABEL[r.repeat] + (r.repeat === 'days' || r.repeat === 'weekly' ? `（${daysOf(r).map((d) => WEEKDAYS[d]).join('・')}）` : '');

// ---------- 画面 ----------
const todayEl = document.getElementById('routine-today');
const monthEl = document.getElementById('routine-month');
const allEl = document.getElementById('routine-all');

// ---------- 月の達成状況（マス埋め） ----------
let monthFirst = (() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); })();

function renderMonthGrid() {
  const y = monthFirst.getFullYear(), mo = monthFirst.getMonth();
  const days = new Date(y, mo + 1, 0).getDate();
  const todayStr = fmt(new Date());
  let totalDue = 0, totalDone = 0;

  const cards = store.list('routines').filter((r) => r.active).map((r) => {
    let due = 0, done = 0, cells = '<i></i>'.repeat(monthFirst.getDay()); // 1日の曜日までの空きマス
    for (let d = 1; d <= days; d++) {
      const s = fmt(new Date(y, mo, d));
      const planned = dueOn(r, s), did = isDone(r.id, s);
      if (planned && s <= todayStr) { due++; if (did) done++; }
      // done=達成 / missed=過ぎたのに未達成 / pending=今日の未達成 / future=これから / off=実施日ではない
      const state = !planned ? 'off' : did ? 'done' : s > todayStr ? 'future' : s === todayStr ? 'pending' : 'missed';
      cells += state === 'off' || state === 'future'
        ? `<span class="rg-cell ${state}">${d}</span>`
        : `<button class="rg-cell ${state}" data-rid="${r.id}" data-date="${s}" aria-label="${mo + 1}月${d}日">${d}</button>`;
    }
    totalDue += due; totalDone += done;
    const rate = due ? Math.round((done / due) * 100) : null;
    return `<div class="rg-card" style="--cat:${catOf(r.category).color}">
      <div class="rg-main">
        <div class="task-title">${iconFor(r.name)} ${esc(r.name)}</div>
        <div class="rg-grid">${WEEKDAYS.map((w) => `<b>${w}</b>`).join('')}${cells}</div>
      </div>
      <div class="rg-rate"><span class="rg-pct">${rate === null ? '—' : rate + '%'}</span><span class="rg-count">${done}/${due}</span></div>
    </div>`;
  });

  const total = totalDue ? Math.round((totalDone / totalDue) * 100) : null;
  monthEl.innerHTML = `
    <h2 class="section-title">月の達成状況</h2>
    <div class="cal-nav">
      <button class="chip" data-rnav="-1" aria-label="前の月">‹</button>
      <span class="cal-range">${y}年${mo + 1}月</span>
      <button class="chip" data-rnav="1" aria-label="次の月">›</button>
      <button class="chip" data-rnav="today">今月</button>
    </div>
    ${cards.length ? `<div class="rg-total"><div><b>全体の達成率</b><span>${totalDone}/${totalDue}</span></div>
        <div class="bar"><i style="width:${total ?? 0}%"></i></div><b class="rg-total-pct">${total === null ? '—' : total + '%'}</b></div>${cards.join('')}
        <div class="rg-legend"><span class="rg-cell done" style="--cat:var(--accent)"></span>達成 <span class="rg-cell missed"></span>未達成 <span class="rg-cell pending" style="--cat:var(--accent)"></span>今日 ・マスをタップで達成を切り替え</div>`
      : '<div class="placeholder">ルーティンを追加すると、ここに達成状況が出ます</div>'}`;
}

monthEl.addEventListener('click', (e) => {
  const nav = e.target.closest('[data-rnav]');
  if (nav) {
    const t = new Date();
    monthFirst = nav.dataset.rnav === 'today'
      ? new Date(t.getFullYear(), t.getMonth(), 1)
      : new Date(monthFirst.getFullYear(), monthFirst.getMonth() + Number(nav.dataset.rnav), 1);
    return renderMonthGrid();
  }
  // 過ぎた日のマスをタップして、記録し忘れた達成を付けたり外したりできる
  const cell = e.target.closest('.rg-cell[data-rid]');
  if (cell) toggleRoutineDone(cell.dataset.rid, cell.dataset.date);
});

function render() {
  renderMonthGrid();
  const today = fmt(new Date());
  const due = routinesForDate(today);
  const all = store.list('routines');

  todayEl.innerHTML = `<h2 class="section-title">今日のルーティン</h2>` + (due.length
    ? due.map((r) => {
        const streak = streakOf(r, today);
        return `<div class="task-item ${r.done ? 'done' : ''}" data-id="${r.id}" style="--cat:${catOf(r.category).color}">
          <button class="check" data-act="toggle" aria-label="完了の切り替え">${r.done ? '✓' : ''}</button>
          <div class="task-main">
            <div class="task-title">${iconFor(r.name)} ${esc(r.name)}</div>
            <div class="task-meta">${r.time ? `${r.time} ・ ` : ''}${r.duration_min ? `${r.duration_min}分` : '時間指定なし'}</div>
          </div>
          <span class="streak">${streak > 0 ? `🔥${streak}日` : ''}</span>
        </div>`;
      }).join('')
    : '<div class="placeholder">今日のルーティンはありません</div>');

  allEl.innerHTML = `<h2 class="section-title">すべてのルーティン</h2>` + (all.length
    ? all.map((r) => `<div class="rt-row ${r.active ? '' : 'inactive'}" data-id="${r.id}" style="--cat:${catOf(r.category).color}">
        <div class="task-title">${iconFor(r.name)} ${esc(r.name)}${r.active ? '' : '（停止中）'}</div>
        <div class="task-meta">${repeatText(r)}${r.time ? ` ・ ${r.time}` : ''}</div></div>`).join('')
    : '<div class="placeholder">右下の＋からルーティンを追加できます</div>');
}

todayEl.addEventListener('click', (e) => {
  const item = e.target.closest('.task-item');
  if (!item) return;
  if (e.target.closest('[data-act="toggle"]')) toggleRoutineDone(item.dataset.id, fmt(new Date()));
  else openRoutineSheet(item.dataset.id);
});
allEl.addEventListener('click', (e) => {
  const row = e.target.closest('.rt-row');
  if (row) openRoutineSheet(row.dataset.id);
});

export function initRoutines() {
  render();
  store.subscribe(render);
}

// ---------- 追加・編集シート ----------
export function openRoutineSheet(id = null) {
  const r = id ? store.get('routines', id) : null;
  const v = {
    name: r?.name ?? '', category: r?.category ?? CONFIG.categories[0].id, repeat: r?.repeat ?? 'daily',
    days: r ? daysOf(r) : [], time: r?.time ?? '', dur: r?.duration_min ?? CONFIG.defaultDurationMin, active: r?.active ?? true,
  };
  let sh;

  const body = `
    <label>名前<input id="r-name" type="text" value="${esc(v.name)}" placeholder="例：ランニング"></label>
    <label>分類<select id="r-cat">${CONFIG.categories.map((c) => `<option value="${c.id}" ${v.category === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
    <label>繰り返し<select id="r-repeat">${Object.entries(REPEAT_LABEL).map(([k, l]) => `<option value="${k}" ${v.repeat === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    <div class="field" id="r-days-wrap">曜日
      <div class="days">${WEEKDAYS.map((w, i) => `<label class="day-chip"><input type="checkbox" value="${i}" ${v.days.includes(i) ? 'checked' : ''}><span>${w}</span></label>`).join('')}</div>
    </div>
    <label>時間帯（なしならチェックリストだけに表示）<input id="r-time" type="time" value="${v.time}"></label>
    <label>所要時間（分）<input id="r-dur" type="number" min="5" step="5" value="${v.dur}"></label>
    <label class="inline"><input id="r-active" type="checkbox" ${v.active ? 'checked' : ''}> 有効にする</label>`;

  sh = openSheet({
    title: r ? 'ルーティンを編集' : '新しいルーティン',
    body,
    deleteLabel: 'このルーティンを削除',
    onDelete: r && (() => {
      store.list('routine_log').filter((l) => l.routine_id === r.id).forEach((l) => store.remove('routine_log', l.id));
      store.remove('routines', r.id);
    }),
    onSave() {
      const name = sh.$('#r-name').value.trim();
      if (!name) { alert('名前を入力してください'); return false; }
      const repeat = sh.$('#r-repeat').value;
      const days = [...sh.el.querySelectorAll('#r-days-wrap input:checked')].map((c) => c.value).join(',');
      if ((repeat === 'days' || repeat === 'weekly') && !days) { alert('曜日を選んでください'); return false; }
      const row = {
        name, category: sh.$('#r-cat').value, repeat, days: repeat === 'days' || repeat === 'weekly' ? days : '',
        time: sh.$('#r-time').value, duration_min: Number(sh.$('#r-dur').value) || CONFIG.defaultDurationMin,
        active: sh.$('#r-active').checked,
      };
      if (r) store.update('routines', r.id, row);
      else store.add('routines', { id: newId('routine'), ...row, created_at: nowStr() });
    },
  });

  // 繰り返しの種類に合わせて曜日欄を出し入れ。「毎週」は曜日を1つだけ選べる
  const syncDays = () => { sh.$('#r-days-wrap').hidden = !['days', 'weekly'].includes(sh.$('#r-repeat').value); };
  syncDays();
  sh.el.onchange = (e) => {
    if (e.target.id === 'r-repeat') {
      syncDays();
      if (e.target.value === 'weekly') {
        const on = [...sh.el.querySelectorAll('#r-days-wrap input:checked')];
        on.slice(1).forEach((c) => (c.checked = false));
      }
    } else if (e.target.matches('#r-days-wrap input') && sh.$('#r-repeat').value === 'weekly' && e.target.checked) {
      sh.el.querySelectorAll('#r-days-wrap input').forEach((c) => { if (c !== e.target) c.checked = false; });
    }
  };
}
