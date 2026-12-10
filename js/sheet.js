// 下から出る入力シートの共通部品（ルーティン・メモの編集で使う）
// ※タスクのシートは tasks.js に独自実装がある。

import { esc } from './util.js';

const sheetEl = document.getElementById('sheet');

/**
 * opts: { title, body(HTML文字列), onSave(), onDelete?, deleteLabel? }
 *  - onSave が false を返したら閉じない（入力チェックで弾くとき用）
 * 戻り値: { el, $, close }
 */
export function openSheet({ title, body, onSave, onDelete, deleteLabel = '削除' }) {
  sheetEl.innerHTML = `
    <div class="sheet-backdrop" data-act="cancel"></div>
    <div class="sheet-panel" role="dialog" aria-label="${esc(title)}">
      <div class="sheet-head">
        <button class="link" data-act="cancel">キャンセル</button>
        <strong>${esc(title)}</strong>
        <button class="link primary" data-act="save">保存</button>
      </div>
      <div class="sheet-body">
        ${body}
        ${onDelete ? `<button class="danger" data-act="delete">${esc(deleteLabel)}</button>` : ''}
      </div>
    </div>`;
  sheetEl.hidden = false;
  document.body.classList.add('sheet-open');

  const $ = (sel) => sheetEl.querySelector(sel);
  function close() {
    sheetEl.hidden = true;
    sheetEl.innerHTML = '';
    document.body.classList.remove('sheet-open');
  }

  // 前に開いたシート（タスク用）のイベントが残らないように入れ替える
  sheetEl.onchange = null;
  sheetEl.oninput = null;
  sheetEl.onclick = (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'cancel') close();
    else if (act === 'save') { if (onSave() !== false) close(); }
    else if (act === 'delete') { if (confirm('削除しますか？')) { onDelete(); close(); } }
  };
  return { el: sheetEl, $, close };
}
