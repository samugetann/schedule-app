// Later リスト（時間未定のタスク置き場）。画面下の引き出しパネル。
// タスクを長押ししてタイムラインへドラッグすると、その時刻に配置される。

import { CONFIG } from './config.js';
import { store } from './store.js';
import { esc, catOf, iconFor } from './util.js';
import { getLaterTasks, placeTask, openTaskSheet } from './tasks.js';
import { trackPointer } from './drag.js';

const rootEl = document.getElementById('later');
const toggleEl = document.getElementById('later-toggle');
const listEl = document.getElementById('later-list');

function render() {
  const tasks = getLaterTasks();
  toggleEl.textContent = `Later（${tasks.length}）`;
  listEl.innerHTML = tasks.length
    ? tasks.map((t) => `<div class="later-item" data-id="${t.id}" style="--cat:${catOf(t.category).color}">
        <span class="later-title">${iconFor(t.title)} ${esc(t.title)}</span>
        <span class="later-grip">長押しでドラッグ</span></div>`).join('')
    : '<div class="later-empty">Later のタスクはありません</div>';
}

// ctx: timeline.js から渡される、タイムラインの座標変換など
export function initLater(ctx) {
  let swallowClick = false;

  toggleEl.addEventListener('click', () => rootEl.classList.toggle('open'));
  listEl.addEventListener('contextmenu', (e) => e.preventDefault());
  listEl.addEventListener('click', (e) => {
    if (swallowClick) { swallowClick = false; return; }
    const item = e.target.closest('.later-item');
    if (item) openTaskSheet(item.dataset.id);
  });

  // ドロップ位置（タイムライン上の時刻）を求める。タイムラインの外なら null
  function dropAt(x, y) {
    const r = ctx.timelineEl.getBoundingClientRect();
    const sr = ctx.scrollEl.getBoundingClientRect();
    if (x < r.left || x > r.right || y < sr.top || y > sr.bottom) return null;
    const dur = CONFIG.defaultDurationMin;
    const start = ctx.snap(ctx.minAt(y) - dur / 2); // 指の位置がブロックの真ん中になるように
    return { start: Math.min(Math.max(start, ctx.dayStart()), ctx.dayEnd() - dur), dur };
  }

  listEl.addEventListener('pointerdown', (e) => {
    swallowClick = false;
    if (e.button) return;
    const item = e.target.closest('.later-item');
    if (!item) return;
    const task = store.get('tasks', item.dataset.id);
    let ghost = null;

    trackPointer(e, {
      scrollEl: ctx.scrollEl,
      onActivate(x, y) {
        swallowClick = true;
        ghost = document.createElement('div');
        ghost.className = 'drag-ghost';
        ghost.style.setProperty('--cat', catOf(task.category).color);
        ghost.textContent = `${iconFor(task.title)} ${task.title}`;
        document.body.appendChild(ghost);
        rootEl.classList.add('dragging'); // 引き出しを透明にして、下のタイムラインを見えるようにする
      },
      onMove(x, y) {
        ghost.style.left = `${x}px`;
        ghost.style.top = `${y}px`;
        const d = dropAt(x, y);
        if (d) ctx.showDrop(d.start, d.dur); else ctx.hideDrop();
      },
      onDrop(x, y) {
        const d = dropAt(x, y);
        cleanup();
        if (d) placeTask(task.id, ctx.getSelected(), d.start, d.dur);
      },
      onCancel: cleanup,
    });

    function cleanup() {
      ghost?.remove();
      rootEl.classList.remove('dragging');
      ctx.hideDrop();
    }
  });

  store.subscribe(render);
  render();
}
