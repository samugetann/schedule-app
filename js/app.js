// 起動とタブ切り替え

import { CONFIG } from './config.js';
import { initToday, selectDate } from './timeline.js';
import { initCalendar } from './calendar.js';
import { store } from './store.js';
import './settings.js';
import { initTasks, openTaskSheet } from './tasks.js';
import { initRoutines, openRoutineSheet } from './routines.js';
import { initMemos, openMemoSheet } from './memos.js';
import { showActionMenu } from './menu.js';

const tabbar = document.getElementById('tabbar');
const screens = document.querySelectorAll('.screen');

// タブバーを config.js の内容から作る
tabbar.innerHTML = CONFIG.tabs
  .map(
    (t) => `<button class="tab" data-tab="${t.id}" aria-label="${t.label}">
      <span class="tab-icon">${t.icon}</span><span class="tab-label">${t.label}</span>
    </button>`
  )
  .join('');

// 指定タブの画面だけを表示する
function showTab(id) {
  document.body.dataset.tab = id; // CSS から「今日タブのときだけ Later を出す」などに使う
  screens.forEach((s) => s.classList.toggle('active', s.id === `screen-${id}`));
  tabbar.querySelectorAll('.tab').forEach((b) =>
    b.classList.toggle('active', b.dataset.tab === id)
  );
  try {
    localStorage.setItem('schedule-app-last-tab', id);
  } catch (e) {}
  document.dispatchEvent(new CustomEvent('tab-shown', { detail: id }));
}

// 週・月画面で日付をタップしたら、「今日」タブでその日を開く
document.addEventListener('goto-day', (e) => {
  showTab('today');
  selectDate(e.detail);
});

tabbar.addEventListener('click', (e) => {
  const btn = e.target.closest('.tab');
  if (btn) showTab(btn.dataset.tab);
});

// 分類の色を CSS 変数として登録（style.css から使える）
CONFIG.categories.forEach((c) =>
  document.documentElement.style.setProperty(`--cat-${c.id}`, c.color)
);
document.documentElement.style.setProperty('--now-bar', CONFIG.nowBarColor);

// 前回開いていたタブを復元（なければ「今日」）
let last = 'today';
try {
  last = localStorage.getItem('schedule-app-last-tab') || 'today';
} catch (e) {}
showTab(CONFIG.tabs.some((t) => t.id === last) ? last : 'today');

// 「今日」画面を描画（画面が表示された後でないと自動スクロールできないので、タブ復元の後に呼ぶ）
initToday();

initTasks();
initRoutines();
initMemos();
initCalendar();
store.startSync(); // GAS につないでいれば、最新データとカレンダーの予定を取り込む

// 右下の「＋」ボタン：開いているタブが タスク／ルーティン／メモ ならそれを直接追加、
// それ以外のタブでは何を追加するか選ぶメニューを出す
document.getElementById('fab').addEventListener('click', () => {
  const tab = document.body.dataset.tab;
  if (tab === 'tasks') return openTaskSheet(null);
  if (tab === 'routines') return openRoutineSheet(null);
  if (tab === 'memos') return openMemoSheet(null);
  showActionMenu('追加', [
    { label: '📝 タスク', run: () => openTaskSheet(null) },
    { label: '🔁 ルーティン', run: () => openRoutineSheet(null) },
    { label: '📓 メモ', run: () => openMemoSheet(null) },
  ]);
});

// Service Worker を登録（オフライン表示用）。https または localhost でのみ動く
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch((e) => console.warn('Service Worker の登録に失敗しました', e));
  });
}
