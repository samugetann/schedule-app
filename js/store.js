// データの読み書きはこのファイルに集める。画面側のコードは store の関数だけを使う。
//
// 仕組み：
//  - 端末の localStorage が「手元のコピー」。画面の操作は、まずこのコピーに即座に反映される。
//  - GAS（Google スプレッドシート）につないでいるときは、変更を「送信待ちの列（queue）」に積み、
//    裏で GAS に送る。オフラインなら列に溜めておき、つながったときにまとめて送る。
//  - 定期的に GAS から最新データを取り込む（スプレッドシートを直接編集した内容や、
//    Claude が書いた提案もここで入ってくる）。
//  - 接続設定（URL・合言葉）は端末ごとに保存。コードや GitHub には載らない。

import { CONFIG } from './config.js';

const SHEETS = ['tasks', 'subtasks', 'routines', 'routine_log', 'memos', 'schedule', 'proposals'];
const CONN_KEY = 'schedule-app-conn';
const QUEUE_KEY = 'schedule-app-queue';
const CAL_KEY = 'schedule-app-calendar';
const SYNC_KEY = 'schedule-app-lastsync';

// 空のデータ（スプレッドシートのシート構成に対応）
function emptyData() {
  return { tasks: [], subtasks: [], routines: [], routine_log: [], memos: [], schedule: [], proposals: [], settings: {} };
}

const readJson = (key, fallback) => {
  try { const raw = localStorage.getItem(key); if (raw) return JSON.parse(raw); } catch (e) { console.warn('読み込み失敗', key, e); }
  return fallback;
};
const writeJson = (key, value) => {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { console.warn('保存失敗', key, e); }
};

let data = { ...emptyData(), ...readJson(CONFIG.storageKey, {}) };
let conn = readJson(CONN_KEY, null);          // { url, token } または null（未接続）
let queue = readJson(QUEUE_KEY, []);          // 送信待ちの操作
let calendar = readJson(CAL_KEY, []);         // Google カレンダーの予定（読み取り専用）
let lastSync = readJson(SYNC_KEY, null);      // 最後に同期した時刻（ISO文字列）

// ---------- 変更通知（画面の再描画用） ----------
const listeners = [];
function notify() { listeners.forEach((fn) => fn()); }
function persist() { writeJson(CONFIG.storageKey, data); }
function save() { persist(); notify(); }

// 一意なIDを作る（例：task_lq3k9x2a）
export function newId(prefix) {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
}

// ---------- 同期の状態 ----------
// state: 'off'（未接続）/ 'idle'（同期済み）/ 'syncing'（通信中）/ 'offline'（オフライン）/ 'error'
let status = { state: conn ? 'idle' : 'off', message: '' };
const statusListeners = [];
function setStatus(state, message = '') {
  status = { state, message };
  statusListeners.forEach((fn) => fn(status));
}

// ---------- GAS との通信 ----------
async function call(method, params, body) {
  const url = new URL(conn.url);
  url.searchParams.set('token', conn.token);
  Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v));
  // POST は text/plain で送る（ブラウザの事前確認 CORS プリフライトを起こさないため）
  const res = await fetch(url, method === 'GET' ? {} : { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body) });
  let json;
  try { json = await res.json(); } catch { throw new Error('GAS から正しい応答が返りませんでした（URL を確認してください）'); }
  if (!json.ok) throw new Error(json.error === 'unauthorized' ? '合言葉が違います' : json.error || 'GAS でエラーが発生しました');
  return json;
}

const pad = (n) => String(n).padStart(2, '0');
const dayStr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
function calendarParams() {
  const t = new Date();
  const from = new Date(t.getFullYear(), t.getMonth(), t.getDate() - 60);
  const to = new Date(t.getFullYear(), t.getMonth(), t.getDate() + 365);
  // primary 以外で取得するカレンダー名（分類に対応するもの）
  const names = CONFIG.categories.map((c) => c.calendarName).filter((n) => n && n !== CONFIG.primaryCalendarName);
  return { action: 'getAll', from: dayStr(from), to: dayStr(to), names: JSON.stringify(names) };
}

// 操作の列を整理する：同じ行への操作は最後の1つだけ残す（各操作は行の全体を持っているので、これで正しい）
function compact(ops) {
  const map = new Map();
  for (const op of ops) map.set(`${op.sheet}:${op.row?.id ?? op.row?.key ?? op.id}`, op);
  return [...map.values()];
}

// 操作を手元のデータに当てはめる
function applyOps(d, ops) {
  for (const op of ops) {
    if (op.sheet === 'settings') {
      if (op.op === 'upsert') d.settings[op.row.key] = op.row.value;
      continue;
    }
    if (op.op === 'upsert') {
      const i = d[op.sheet].findIndex((r) => r.id === op.row.id);
      if (i >= 0) d[op.sheet][i] = { ...op.row }; else d[op.sheet].push({ ...op.row });
    } else if (op.op === 'delete') {
      d[op.sheet] = d[op.sheet].filter((r) => r.id !== op.id);
    }
  }
}

function enqueue(op) {
  if (!conn) return; // 未接続のときは端末内だけで完結
  queue.push(op);
  writeJson(QUEUE_KEY, queue);
  clearTimeout(enqueue.timer);
  enqueue.timer = setTimeout(flush, 700); // 連続操作をまとめて送る
}

let flushing = false;
async function flush() {
  if (!conn || flushing || !queue.length) return true;
  if (!navigator.onLine) { setStatus('offline'); return false; }
  flushing = true;
  setStatus('syncing');
  const sent = queue.slice();
  try {
    await call('POST', { action: 'apply' }, { ops: compact(sent) });
    queue = queue.slice(sent.length); // 送っている間に増えた分は残す
    writeJson(QUEUE_KEY, queue);
    setStatus('idle');
    return true;
  } catch (e) {
    setStatus(navigator.onLine ? 'error' : 'offline', e.message);
    return false;
  } finally {
    flushing = false;
  }
}

// ドラッグ中・入力シートを開いている間は、画面を差し替えない
const busy = () => document.body.classList.contains('sheet-open') || !!document.querySelector('.block.dragging, #later.dragging');
async function whenIdle() {
  for (let i = 0; i < 30 && busy(); i++) await new Promise((r) => setTimeout(r, 1000));
}

let pulling = false;
// GAS から最新データを取り込む。先に手元の変更を送ってから取り込む
async function pull() {
  if (!conn || pulling) return;
  if (!navigator.onLine) return setStatus('offline');
  pulling = true;
  try {
    if (!(await flush())) return;
    setStatus('syncing');
    const json = await call('GET', calendarParams());
    await whenIdle();
    replaceFromRemote(json);
    lastSync = new Date().toISOString();
    writeJson(SYNC_KEY, lastSync);
    setStatus('idle');
  } catch (e) {
    setStatus(navigator.onLine ? 'error' : 'offline', e.message);
  } finally {
    pulling = false;
  }
}

// 取り込んだデータで手元のコピーを置き換える。取り込み中に増えた未送信の変更は上乗せし直す
function replaceFromRemote(json) {
  const next = emptyData();
  SHEETS.forEach((s) => { next[s] = json.data[s] ?? []; });
  (json.data.settings ?? []).forEach((r) => { next.settings[r.key] = r.value; });
  applyOps(next, queue);
  data = next;
  calendar = json.calendar ?? [];
  writeJson(CAL_KEY, calendar);
  save();
}

// ---------- 画面から使う store ----------
export const store = {
  // シート全体を取得
  list(sheet) { return data[sheet] ?? []; },
  // データ変更の通知を受け取る
  subscribe(fn) { listeners.push(fn); },
  // id で1件取得
  get(sheet, id) { return data[sheet].find((r) => r.id === id); },
  // 1件追加
  add(sheet, row) {
    data[sheet].push(row);
    enqueue({ op: 'upsert', sheet, row: { ...row } });
    save();
    return row;
  },
  // id で更新
  update(sheet, id, changes) {
    const row = data[sheet].find((r) => r.id === id);
    if (row) { Object.assign(row, changes); enqueue({ op: 'upsert', sheet, row: { ...row } }); }
    save();
    return row;
  },
  // id で削除
  remove(sheet, id) {
    data[sheet] = data[sheet].filter((r) => r.id !== id);
    enqueue({ op: 'delete', sheet, id });
    save();
  },
  // 設定値（スプレッドシートの settings シートと同期される）
  getSetting(key, fallback) { return key in data.settings ? data.settings[key] : fallback; },
  setSetting(key, value) {
    data.settings[key] = value;
    enqueue({ op: 'upsert', sheet: 'settings', row: { key, value } });
    save();
  },

  // Google カレンダーの予定（読み取り専用）
  calendarEvents() { return calendar; },

  // ----- 接続まわり（設定画面から使う） -----
  isConnected() { return !!conn; },
  getConnection() { return conn ? { ...conn } : null; },
  get status() { return status; },
  get lastSync() { return lastSync; },
  get pendingCount() { return queue.length; },
  onStatus(fn) { statusListeners.push(fn); },

  // 接続できるか試す（まだ保存しない）。リモート・手元にデータがあるかも返す
  async testConnection(url, token) {
    const saved = conn;
    conn = { url, token };
    try {
      const json = await call('GET', calendarParams());
      return {
        json,
        remoteHas: SHEETS.some((s) => (json.data[s] ?? []).length > 0),
        localHas: SHEETS.some((s) => data[s].length > 0),
      };
    } finally {
      conn = saved;
    }
  },

  // 接続を確定する。mode: 'upload'＝手元のデータをスプレッドシートへ送る / 'download'＝スプレッドシートの内容で置き換える
  async connect(url, token, test, mode) {
    conn = { url, token };
    writeJson(CONN_KEY, conn);
    if (mode === 'upload') {
      queue = [];
      SHEETS.forEach((s) => data[s].forEach((row) => queue.push({ op: 'upsert', sheet: s, row: { ...row } })));
      Object.entries(data.settings).forEach(([key, value]) => queue.push({ op: 'upsert', sheet: 'settings', row: { key, value } }));
      writeJson(QUEUE_KEY, queue);
      calendar = test.json.calendar ?? [];
      writeJson(CAL_KEY, calendar);
      setStatus('idle');
      if (await flush()) { lastSync = new Date().toISOString(); writeJson(SYNC_KEY, lastSync); }
      notify();
    } else {
      queue = [];
      writeJson(QUEUE_KEY, queue);
      replaceFromRemote(test.json);
      lastSync = new Date().toISOString();
      writeJson(SYNC_KEY, lastSync);
      setStatus('idle');
    }
  },

  // 接続を解除する（手元のデータはそのまま残る）
  disconnect() {
    conn = null; queue = []; calendar = [];
    try { localStorage.removeItem(CONN_KEY); localStorage.removeItem(QUEUE_KEY); localStorage.removeItem(CAL_KEY); } catch (e) {}
    setStatus('off');
    notify();
  },

  // 今すぐ同期
  syncNow() { return pull(); },

  // 起動時に呼ぶ：すぐ同期し、以後は画面に戻ったとき・オンラインになったとき・5分ごとに同期する
  startSync() {
    pull(); // 未接続なら何もしない。イベントは先に登録しておき、あとで接続したときも自動で動くようにする
    window.addEventListener('online', pull);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && (!lastSync || Date.now() - new Date(lastSync) > 30 * 1000)) pull();
    });
    setInterval(() => { if (document.visibilityState === 'visible') pull(); }, 5 * 60 * 1000);
  },
};
