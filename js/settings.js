// 同期の設定画面（GAS の URL と合言葉）。入力した値は端末の中だけに保存され、コードや GitHub には載らない

import { store } from './store.js';
import { openSheet } from './sheet.js';
import { esc, pad } from './util.js';

const btn = document.getElementById('btn-settings');

const STATE_TEXT = { off: '未接続（この端末の中だけに保存されています）', idle: '同期済み', syncing: '同期中…', offline: 'オフライン（つながったら自動で送ります）', error: 'エラー' };
const STATE_MARK = { error: ' ⚠️', offline: ' 📴', syncing: ' ⟳' };

function statusText() {
  const s = store.status;
  let t = STATE_TEXT[s.state] ?? '';
  if (s.state === 'error' && s.message) t += `：${s.message}`;
  if (store.isConnected() && store.lastSync) { const d = new Date(store.lastSync); t += `（最終同期 ${pad(d.getHours())}:${pad(d.getMinutes())}）`; }
  if (store.pendingCount) t += ` ／ 未送信 ${store.pendingCount}件`;
  return t;
}

function refresh() {
  btn.textContent = `⚙︎${STATE_MARK[store.status.state] ?? ''}`;
  const el = document.getElementById('s-status');
  if (el) el.textContent = statusText();
}
store.onStatus(refresh);
refresh();
btn.addEventListener('click', openSettings);

function openSettings() {
  const conn = store.getConnection();
  const body = `
    <div class="set-note">Google スプレッドシートにつなぐと、PC と iPhone でデータが共通になり、Google カレンダーの予定も表示されます。
      URL と合言葉は、この端末の中だけに保存されます。</div>
    <div class="field">状態<div id="s-status" class="set-status"></div></div>
    <label>GAS ウェブアプリの URL<input id="s-url" type="url" inputmode="url" autocapitalize="off" autocorrect="off" spellcheck="false" value="${esc(conn?.url ?? '')}" placeholder="https://script.google.com/macros/s/…/exec"></label>
    <label>合言葉<input id="s-token" type="password" autocomplete="off" value="${esc(conn?.token ?? '')}"></label>
    <div id="s-msg" class="set-msg"></div>
    ${conn ? '<button class="chip" id="s-sync">今すぐ同期</button>' : ''}
    ${conn ? '<button class="danger" id="s-off">接続を解除（この端末のデータは残ります）</button>' : ''}`;

  let sh;
  const msg = (t) => { const m = sh.$('#s-msg'); if (m) m.textContent = t; };

  sh = openSheet({
    title: '同期の設定',
    body,
    onSave() {
      const url = sh.$('#s-url').value.trim(), token = sh.$('#s-token').value.trim();
      if (!url || !token) { msg('URL と合言葉の両方を入力してください'); return false; }
      if (conn && conn.url === url && conn.token === token) return true; // 変更なし
      (async () => {
        msg('接続を確認中…');
        try {
          const t = await store.testConnection(url, token);
          let mode = 'download';
          if (t.localHas && !t.remoteHas) mode = 'upload';  // スプレッドシートが空 → この端末のデータを送る
          else if (t.localHas && t.remoteHas && !confirm('この端末のデータは、スプレッドシートのデータで置き換えられます。続けますか？')) { msg('キャンセルしました'); return; }
          await store.connect(url, token, t, mode);
          sh.close();
        } catch (e) {
          msg(`接続できませんでした：${e.message}`);
        }
      })();
      return false; // 接続の確認が終わるまでシートは閉じない
    },
  });
  sh.$('#s-status').textContent = statusText();
  const sync = sh.$('#s-sync');
  if (sync) sync.onclick = async () => { msg('同期中…'); await store.syncNow(); msg(''); refresh(); };
  const off = sh.$('#s-off');
  if (off) off.onclick = () => { if (confirm('接続を解除しますか？（この端末のデータは残ります）')) { store.disconnect(); sh.close(); } };
}
