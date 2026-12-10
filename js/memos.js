// メモ：日付ごとに新しい順で表示（tunelot 風）。タスクに紐付け可能

import { store, newId } from './store.js';
import { esc, pad, nowStr, memoTitle } from './util.js';
import { openSheet } from './sheet.js';

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'];
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const dateLabel = (s) => {
  const [y, m, d] = s.split('-').map(Number);
  return `${m}月${d}日（${WEEKDAYS[new Date(y, m - 1, d).getDay()]}）`;
};

const listEl = document.getElementById('memo-list');

function render() {
  const memos = [...store.list('memos')].sort((a, b) => b.date.localeCompare(a.date) || b.created_at.localeCompare(a.created_at));
  if (!memos.length) {
    listEl.innerHTML = '<div class="placeholder">メモはありません。右下の＋から追加できます</div>';
    return;
  }
  let html = '', last = '';
  for (const m of memos) {
    if (m.date !== last) { html += `<h2 class="section-title">${dateLabel(m.date)}</h2>`; last = m.date; }
    const task = m.task_id && store.get('tasks', m.task_id);
    // タイトルがある場合は「太字のタイトル＋本文」、古い（タイトルなしの）メモは本文だけ
    html += `<div class="memo" data-id="${m.id}">
      ${m.title ? `<div class="memo-title">${esc(m.title)}</div>` : ''}
      ${m.body ? `<div class="memo-body ${m.title ? 'sub' : ''}">${esc(m.body)}</div>` : ''}
      ${task ? `<div class="memo-task">📌 ${esc(task.title)}</div>` : ''}
    </div>`;
  }
  listEl.innerHTML = html;
}

listEl.addEventListener('click', (e) => {
  const m = e.target.closest('.memo');
  if (m) openMemoSheet(m.dataset.id);
});

export function initMemos() {
  render();
  store.subscribe(render);
}

export function openMemoSheet(id = null) {
  const m = id ? store.get('memos', id) : null;
  const tasks = store.list('tasks');
  let sh;
  const body = `
    <label>日付<input id="m-date" type="date" value="${m?.date ?? todayStr()}"></label>
    <label>タイトル<input id="m-title" type="text" value="${esc(m ? memoTitle(m) === '（無題）' ? '' : memoTitle(m) : '')}" placeholder="例：バイトの引き継ぎ"></label>
    <label>内容（なしでもOK）<textarea id="m-body" rows="6" placeholder="今日あったこと、気づいたことなど">${esc(m?.body ?? '')}</textarea></label>
    <label>関連するタスク（なしでもOK）<select id="m-task">
      <option value="">なし</option>
      ${tasks.map((t) => `<option value="${t.id}" ${m?.task_id === t.id ? 'selected' : ''}>${esc(t.title)}${t.status === 'done' ? '（完了）' : ''}</option>`).join('')}
    </select></label>`;

  sh = openSheet({
    title: m ? 'メモを編集' : '新しいメモ',
    body,
    deleteLabel: 'このメモを削除',
    onDelete: m && (() => store.remove('memos', m.id)),
    onSave() {
      const title = sh.$('#m-title').value.trim();
      if (!title) { alert('タイトルを入力してください'); return false; }
      const row = { date: sh.$('#m-date').value || todayStr(), title, body: sh.$('#m-body').value.trim(), task_id: sh.$('#m-task').value };
      if (m) store.update('memos', m.id, row);
      else store.add('memos', { id: newId('memo'), ...row, created_at: nowStr() });
    },
  });
  if (!m) sh.$('#m-title').focus();
}
