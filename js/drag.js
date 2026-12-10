// タイムライン上のブロック操作：長押し→ドラッグで移動、下端ドラッグで長さ変更、長押しだけならメニュー
// Pointer Events で実装。スクロールとの切り分けは次のルール：
//  - 長押し（config.longPressMs）の前に指が動いたら「スクロール」とみなして何もしない
//  - 長押しが成立したら、以降はスクロールを止めてドラッグとして扱う

import { CONFIG } from './config.js';
import { store } from './store.js';
import { pad, esc } from './util.js';
import { showActionMenu } from './menu.js';
import { openTaskSheet, deleteTask, unplaceTask } from './tasks.js';

const minutesOf = (s) => { const [h, m] = s.slice(11).split(':').map(Number); return h * 60 + m; };
const hm = (min) => `${pad(Math.floor(min / 60) % 24)}:${pad(min % 60)}`;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/**
 * 指（マウス）の動きを追いかける共通部品。ブロック操作と Later のドラッグの両方で使う。
 * opts: { scrollEl, immediate, onActivate, onMove(x,y), onDrop(x,y,moved), onCancel }
 *  - immediate: true なら長押しを待たずにすぐドラッグ開始（長さ変更用）
 */
export function trackPointer(startEvent, opts) {
  const id = startEvent.pointerId;
  const x0 = startEvent.clientX, y0 = startEvent.clientY;
  let x = x0, y = y0, active = false, moved = false, timer = 0, raf = 0;

  // ドラッグ中は画面がスクロールしないようにする（iPhone 対策）
  const blockTouch = (ev) => { if (active) ev.preventDefault(); };

  function activate() {
    active = true;
    navigator.vibrate?.(15);
    opts.onActivate?.(x, y);
    loop();
  }

  // 毎フレーム：画面の端なら自動スクロールして、位置を更新し直す
  function loop() {
    const r = opts.scrollEl.getBoundingClientRect();
    const edge = CONFIG.autoScrollEdgePx;
    if (y < r.top + edge) opts.scrollEl.scrollTop -= 10;
    else if (y > r.bottom - edge) opts.scrollEl.scrollTop += 10;
    opts.onMove(x, y);
    raf = requestAnimationFrame(loop);
  }

  function stop() {
    clearTimeout(timer);
    cancelAnimationFrame(raf);
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onCancel);
    document.removeEventListener('touchmove', blockTouch);
  }

  function onMove(ev) {
    if (ev.pointerId !== id) return;
    x = ev.clientX; y = ev.clientY;
    if (!active) {
      // 長押しの前に動いた＝スクロール操作。追跡をやめる
      if (Math.hypot(x - x0, y - y0) > 8) stop();
      return;
    }
    if (Math.hypot(x - x0, y - y0) > 6) moved = true;
  }
  function onUp(ev) {
    if (ev.pointerId !== id) return;
    const was = active;
    stop();
    if (was) opts.onDrop(ev.clientX, ev.clientY, moved);
  }
  function onCancel(ev) {
    if (ev.pointerId !== id) return;
    const was = active;
    stop();
    if (was) opts.onCancel?.();
  }

  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onCancel);
  document.addEventListener('touchmove', blockTouch, { passive: false });

  if (opts.immediate) activate();
  else timer = setTimeout(activate, CONFIG.longPressMs);
}

/**
 * タイムライン内のブロック操作を有効にする。
 * ctx: { timelineEl, scrollEl, dayStart(), dayEnd(), minAt(clientY), yOf(min), snap(min), rerender() }
 */
export function initBlockDrag(ctx) {
  const { timelineEl, scrollEl } = ctx;
  let swallowClick = false; // ドラッグ操作のあとに出る click を無視するための目印

  timelineEl.addEventListener('click', (e) => {
    if (swallowClick) { e.stopImmediatePropagation(); e.preventDefault(); swallowClick = false; }
  }, true);
  timelineEl.addEventListener('contextmenu', (e) => e.preventDefault());

  timelineEl.addEventListener('pointerdown', (e) => {
    swallowClick = false;
    if (e.button) return;
    const block = e.target.closest('.block[data-sch-id]');
    if (!block || e.target.closest('.check')) return;
    const sch = store.get('schedule', block.dataset.schId);
    if (!sch) return;

    const resizing = !!e.target.closest('.resize');
    const start0 = minutesOf(sch.start);
    const dur0 = sch.duration_min;
    const grab = ctx.minAt(e.clientY) - start0; // つかんだ位置と開始時刻のずれ
    let start = start0, dur = dur0;

    trackPointer(e, {
      scrollEl,
      immediate: resizing,
      onActivate() { swallowClick = true; block.classList.add('dragging'); },
      onMove(x, y) {
        if (resizing) dur = clamp(ctx.snap(ctx.minAt(y) - start0), CONFIG.snapMinutes, ctx.dayEnd() - start0);
        else start = clamp(ctx.snap(ctx.minAt(y) - grab), ctx.dayStart(), ctx.dayEnd() - dur0);
        block.style.top = `${ctx.yOf(start) + 1}px`;
        block.style.height = `${ctx.yOf(start + dur) - ctx.yOf(start) - 2}px`;
        block.querySelector('.block-time').textContent = `${hm(start)}–${hm(start + dur)}`;
      },
      onDrop(x, y, moved) {
        block.classList.remove('dragging');
        if (!moved && !resizing) { // 動かさず離した＝長押しメニュー
          ctx.rerender();
          openBlockMenu(block.dataset.taskId);
          return;
        }
        store.update('schedule', sch.id, { start: `${sch.date}T${hm(start)}`, duration_min: dur });
        ctx.rerender();
      },
      onCancel() { ctx.rerender(); },
    });
  });
}

function openBlockMenu(taskId) {
  const t = store.get('tasks', taskId);
  if (!t) return;
  showActionMenu(t.title, [
    { label: '編集', run: () => openTaskSheet(taskId) },
    { label: '後で（Laterへ戻す）', run: () => unplaceTask(taskId) },
    { label: '削除', danger: true, run: () => { if (confirm('このタスクを削除しますか？')) deleteTask(taskId); } },
  ]);
}
