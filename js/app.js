// 起動とタブ切り替え

import { CONFIG } from './config.js';
import { initToday } from './timeline.js';
import { initTasks, openTaskSheet } from './tasks.js';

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
}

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

// 右下の「＋」ボタン：いまはタスク追加（ルーティン・メモはステップ5で選べるようにする）
document.getElementById('fab').addEventListener('click', () => {
  openTaskSheet(null);
});
