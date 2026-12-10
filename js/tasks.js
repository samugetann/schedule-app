// タスク機能：一覧画面、追加・編集シート、完了の切り替え

import { CONFIG } from './config.js';
import { store, newId } from './store.js';
import { esc, pad, nowStr, catOf, iconFor, PRIORITY_LABEL } from './util.js';

// ---------- データの小道具 ----------
const subtasksOf = (taskId) =>
  store.list('subtasks').filter((s) => s.task_id === taskId).sort((a, b) => a.order - b.order);

// 進捗率：サブタスクがあれば完了数から自動計算、なければ手入力の値。完了済みは100%
export function taskProgress(task) {
  if (task.status === 'done') return 100;
  const subs = subtasksOf(task.id);
  if (subs.length) return Math.round((subs.filter((s) => s.done).length / subs.length) * 100);
  return task.progress || 0;
}

export function toggleTaskDone(id) {
  const t = store.get('tasks', id);
  if (!t) return;
  const done = t.status !== 'done';
  store.update('tasks', id, { status: done ? 'done' : 'todo', done_at: done ? nowStr() : '', updated_at: nowStr() });
}

const prioRank = { high: 0, mid: 1, low: 2 };
const SORTERS = {
  deadline: (a, b) => (a.deadline || '9999').localeCompare(b.deadline || '9999'),
  priority: (a, b) => prioRank[a.priority] - prioRank[b.priority] || (a.deadline || '9999').localeCompare(b.deadline || '9999'),
  created: (a, b) => b.created_at.localeCompare(a.created_at),
};
const fmtDeadline = (s) => (s ? `${Number(s.slice(5, 7))}/${Number(s.slice(8, 10))} ${s.slice(11)}` : '');

// Later = 未完了で、タイムラインに置いていないタスク
export function getLaterTasks() {
  const placed = new Set(store.list('schedule').filter((s) => s.kind === 'task').map((s) => s.ref_id));
  return store.list('tasks').filter((t) => t.status === 'todo' && !placed.has(t.id)).sort(SORTERS.deadline);
}

// タスクをタイムラインに置く（すでにあれば位置を更新）。startMin はその日の0時からの分
export function placeTask(taskId, date, startMin, durationMin) {
  const start = `${date}T${pad(Math.floor(startMin / 60))}:${pad(startMin % 60)}`;
  const row = { date, kind: 'task', ref_id: taskId, start, duration_min: durationMin, source: 'manual' };
  const old = store.list('schedule').find((s) => s.kind === 'task' && s.ref_id === taskId);
  if (old) store.update('schedule', old.id, row);
  else store.add('schedule', { id: newId('sch'), ...row });
}

// タイムラインから外して Later に戻す
export function unplaceTask(taskId) {
  store.list('schedule').filter((s) => s.ref_id === taskId).forEach((s) => store.remove('schedule', s.id));
}

// タスクと、それに紐づくサブタスク・配置をまとめて削除
export function deleteTask(id) {
  subtasksOf(id).forEach((s) => store.remove('subtasks', s.id));
  unplaceTask(id);
  store.remove('tasks', id);
}

// ---------- 一覧画面 ----------
const view = { status: 'todo', category: 'all', sort: 'deadline' };
const toolbarEl = document.getElementById('task-toolbar');
const listEl = document.getElementById('task-list');

function renderToolbar() {
  toolbarEl.innerHTML = `
    <div class="seg">
      <button data-status="todo" class="${view.status === 'todo' ? 'on' : ''}">未完了</button>
      <button data-status="done" class="${view.status === 'done' ? 'on' : ''}">完了済み</button>
    </div>
    <div class="filters">
      <select id="tf-cat"><option value="all">すべての分類</option>
        ${CONFIG.categories.map((c) => `<option value="${c.id}" ${view.category === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
      </select>
      <select id="tf-sort">
        <option value="deadline" ${view.sort === 'deadline' ? 'selected' : ''}>締切順</option>
        <option value="priority" ${view.sort === 'priority' ? 'selected' : ''}>優先度順</option>
        <option value="created" ${view.sort === 'created' ? 'selected' : ''}>新しい順</option>
      </select>
    </div>`;
}

function renderList() {
  const now = nowStr();
  const tasks = store.list('tasks')
    .filter((t) => t.status === view.status && (view.category === 'all' || t.category === view.category))
    .sort(SORTERS[view.sort]);
  if (!tasks.length) {
    listEl.innerHTML = `<div class="placeholder">${view.status === 'todo' ? 'タスクはありません。右下の＋から追加できます' : '完了済みのタスクはありません'}</div>`;
    return;
  }
  listEl.innerHTML = tasks.map((t) => {
    const cat = catOf(t.category), p = taskProgress(t);
    const overdue = t.deadline && t.status !== 'done' && t.deadline < now;
    return `<div class="task-item ${t.status === 'done' ? 'done' : ''}" data-id="${t.id}" style="--cat:${cat.color}">
      <button class="check" data-act="toggle" aria-label="完了の切り替え">${t.status === 'done' ? '✓' : ''}</button>
      <div class="task-main">
        <div class="task-title">${iconFor(t.title)} ${esc(t.title)}<span class="prio prio-${t.priority}" title="優先度：${PRIORITY_LABEL[t.priority]}"></span></div>
        <div class="task-meta"><span class="dot"></span>${esc(cat.name)}${t.deadline ? ` ・ <span class="${overdue ? 'overdue' : ''}">締切 ${fmtDeadline(t.deadline)}</span>` : ''}</div>
        <div class="bar"><i style="width:${p}%"></i></div>
      </div>
      <span class="pct">${p}%</span>
    </div>`;
  }).join('');
}

toolbarEl.addEventListener('click', (e) => {
  const b = e.target.closest('[data-status]');
  if (b) { view.status = b.dataset.status; renderToolbar(); renderList(); }
});
toolbarEl.addEventListener('change', (e) => {
  if (e.target.id === 'tf-cat') view.category = e.target.value;
  if (e.target.id === 'tf-sort') view.sort = e.target.value;
  renderList();
});
listEl.addEventListener('click', (e) => {
  const item = e.target.closest('.task-item');
  if (!item) return;
  if (e.target.closest('[data-act="toggle"]')) toggleTaskDone(item.dataset.id);
  else openTaskSheet(item.dataset.id);
});

export function initTasks() {
  renderToolbar();
  renderList();
  store.subscribe(renderList);
}

// ---------- 追加・編集シート ----------
const sheetEl = document.getElementById('sheet');

export function openTaskSheet(taskId = null, defaults = {}) {
  const task = taskId ? store.get('tasks', taskId) : null;
  const sched = task ? store.list('schedule').find((s) => s.kind === 'task' && s.ref_id === task.id) : null;
  const subs = task ? subtasksOf(task.id).map((s) => ({ id: s.id, title: s.title, done: s.done })) : [];

  const v = {
    title: task?.title ?? '',
    category: task?.category ?? CONFIG.categories[0].id,
    deadline: task?.deadline ?? '',
    priority: task?.priority ?? 'mid',
    progress: task?.progress ?? 0,
    memo: task?.memo ?? '',
    done: task?.status === 'done',
    date: sched?.date ?? defaults.date ?? '',
    time: sched ? sched.start.slice(11) : '',
    dur: sched?.duration_min ?? CONFIG.defaultDurationMin,
  };

  sheetEl.innerHTML = `
    <div class="sheet-backdrop" data-act="cancel"></div>
    <div class="sheet-panel" role="dialog" aria-label="タスク">
      <div class="sheet-head">
        <button class="link" data-act="cancel">キャンセル</button>
        <strong>${task ? 'タスクを編集' : '新しいタスク'}</strong>
        <button class="link primary" data-act="save">保存</button>
      </div>
      <div class="sheet-body">
        <label>タイトル<input id="f-title" type="text" value="${esc(v.title)}" placeholder="例：材料力学レポート"></label>
        <label>分類<select id="f-cat">${CONFIG.categories.map((c) => `<option value="${c.id}" ${v.category === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
        <label>締切日時（なしでもOK）<input id="f-deadline" type="datetime-local" value="${v.deadline}"></label>
        <label>優先度<select id="f-prio">${['high', 'mid', 'low'].map((k) => `<option value="${k}" ${v.priority === k ? 'selected' : ''}>${PRIORITY_LABEL[k]}</option>`).join('')}</select></label>
        <label>進捗率 <b id="f-pct"></b><input id="f-progress" type="range" min="0" max="100" step="5" value="${v.progress}"></label>
        <div class="field">サブタスク
          <div id="f-subs"></div>
          <div class="sub-add"><input id="f-sub-new" type="text" placeholder="サブタスクを追加"><button class="chip" data-act="sub-add">追加</button></div>
        </div>
        <label>詳細メモ<textarea id="f-memo" rows="3">${esc(v.memo)}</textarea></label>
        <div class="field">タイムラインに置く（空欄ならLater扱い）
          <div class="row3">
            <input id="f-date" type="date" value="${v.date}">
            <input id="f-time" type="time" value="${v.time}">
            <input id="f-dur" type="number" min="5" step="5" value="${v.dur}" aria-label="長さ（分）">
          </div>
        </div>
        ${task ? `<label class="inline"><input id="f-done" type="checkbox" ${v.done ? 'checked' : ''}> 完了にする</label>
        <button class="danger" data-act="delete">このタスクを削除</button>` : ''}
      </div>
    </div>`;
  sheetEl.hidden = false;
  document.body.classList.add('sheet-open');

  const $ = (id) => sheetEl.querySelector(id);

  // サブタスク欄と進捗率の表示更新
  function renderSubs() {
    $('#f-subs').innerHTML = subs.map((s, i) => `
      <div class="sub-row">
        <input type="checkbox" data-i="${i}" ${s.done ? 'checked' : ''}>
        <span class="${s.done ? 'sub-done' : ''}">${esc(s.title)}</span>
        <button class="link" data-act="sub-del" data-i="${i}" aria-label="削除">✕</button>
      </div>`).join('');
    const auto = subs.length > 0;
    const pct = auto ? Math.round((subs.filter((s) => s.done).length / subs.length) * 100) : Number($('#f-progress').value);
    $('#f-progress').disabled = auto;
    if (auto) $('#f-progress').value = pct;
    $('#f-pct').textContent = `${pct}%${auto ? '（サブタスクから自動）' : ''}`;
  }
  renderSubs();

  function addSub() {
    const input = $('#f-sub-new');
    const t = input.value.trim();
    if (!t) return;
    subs.push({ id: newId('sub'), title: t, done: false });
    input.value = '';
    renderSubs();
  }

  function close() {
    sheetEl.hidden = true;
    sheetEl.innerHTML = '';
    document.body.classList.remove('sheet-open');
  }

  function save() {
    const title = $('#f-title').value.trim();
    if (!title) { alert('タイトルを入力してください'); return; }
    const now = nowStr();
    const done = task ? $('#f-done').checked : false;
    const fields = {
      title,
      category: $('#f-cat').value,
      deadline: $('#f-deadline').value,
      priority: $('#f-prio').value,
      progress: Number($('#f-progress').value),
      memo: $('#f-memo').value,
      status: done ? 'done' : 'todo',
      done_at: done ? (task?.done_at || now) : '',
      updated_at: now,
    };
    const id = task ? task.id : newId('task');
    if (task) store.update('tasks', id, fields);
    else store.add('tasks', { id, ...fields, created_at: now });

    // サブタスクは全部入れ直す
    subtasksOf(id).forEach((s) => store.remove('subtasks', s.id));
    subs.forEach((s, i) => store.add('subtasks', { id: s.id, task_id: id, title: s.title, done: s.done, order: i }));

    // タイムライン上の位置（日付と開始時刻が両方あるときだけ）
    const date = $('#f-date').value, time = $('#f-time').value;
    const old = store.list('schedule').find((s) => s.kind === 'task' && s.ref_id === id);
    if (date && time) {
      const row = { date, kind: 'task', ref_id: id, start: `${date}T${time}`, duration_min: Number($('#f-dur').value) || CONFIG.defaultDurationMin, source: 'manual' };
      if (old) store.update('schedule', old.id, row);
      else store.add('schedule', { id: newId('sch'), ...row });
    } else if (old) {
      store.remove('schedule', old.id);
    }
    close();
  }

  function remove() {
    if (!confirm('このタスクを削除しますか？')) return;
    deleteTask(task.id);
    close();
  }

  sheetEl.onclick = (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    const i = Number(e.target.closest('[data-i]')?.dataset.i);
    if (act === 'cancel') close();
    else if (act === 'save') save();
    else if (act === 'delete') remove();
    else if (act === 'sub-add') addSub();
    else if (act === 'sub-del') { subs.splice(i, 1); renderSubs(); }
  };
  sheetEl.onchange = (e) => {
    if (e.target.matches('.sub-row input[type=checkbox]')) { subs[Number(e.target.dataset.i)].done = e.target.checked; renderSubs(); }
  };
  sheetEl.oninput = (e) => {
    if (e.target.id === 'f-progress') $('#f-pct').textContent = `${e.target.value}%`;
  };
  $('#f-sub-new').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addSub(); } });
  if (!task) $('#f-title').focus();
}
