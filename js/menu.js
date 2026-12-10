// 下から出る簡単なメニュー（長押しメニュー、空き時間の候補表示などで使う）

import { esc } from './util.js';

const menuEl = document.getElementById('menu');

// actions: [{ label, danger?, run }]
export function showActionMenu(title, actions) {
  menuEl.innerHTML = `
    <div class="sheet-backdrop" data-i="-1"></div>
    <div class="menu-panel" role="menu">
      <div class="menu-title">${esc(title)}</div>
      ${actions.map((a, i) => `<button class="menu-item ${a.danger ? 'danger-text' : ''}" data-i="${i}">${esc(a.label)}</button>`).join('')}
      <button class="menu-item cancel" data-i="-1">キャンセル</button>
    </div>`;
  menuEl.hidden = false;
  menuEl.onclick = (e) => {
    const b = e.target.closest('[data-i]');
    if (!b) return;
    closeMenu();
    const a = actions[Number(b.dataset.i)];
    if (a) a.run();
  };
}

export function closeMenu() {
  menuEl.hidden = true;
  menuEl.innerHTML = '';
}
