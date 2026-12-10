// データの読み書きはこのファイルに集める。
// いまは localStorage 版。あとで GAS 版に差し替えても、画面側のコードは変えなくて済む。

import { CONFIG } from './config.js';

// 空のデータ（スプレッドシートのシート構成に対応）
function emptyData() {
  return {
    tasks: [],
    subtasks: [],
    routines: [],
    routine_log: [],
    memos: [],
    schedule: [],
    proposals: [],
    settings: {},
  };
}

let data = load();

function load() {
  try {
    const raw = localStorage.getItem(CONFIG.storageKey);
    if (raw) return { ...emptyData(), ...JSON.parse(raw) };
  } catch (e) {
    console.warn('データの読み込みに失敗しました', e);
  }
  return emptyData();
}

// データが変わったときに呼ばれる関数（画面の再描画用）
const listeners = [];

function save() {
  try {
    localStorage.setItem(CONFIG.storageKey, JSON.stringify(data));
  } catch (e) {
    console.warn('データの保存に失敗しました', e);
  }
  listeners.forEach((fn) => fn());
}

// 一意なIDを作る（例：task_lq3k9x2a）
export function newId(prefix) {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
}

export const store = {
  // シート全体を取得
  list(sheet) {
    return data[sheet] ?? [];
  },
  // データ変更の通知を受け取る
  subscribe(fn) {
    listeners.push(fn);
  },
  // id で1件取得
  get(sheet, id) {
    return data[sheet].find((r) => r.id === id);
  },
  // 1件追加
  add(sheet, row) {
    data[sheet].push(row);
    save();
    return row;
  },
  // id で更新
  update(sheet, id, changes) {
    const row = data[sheet].find((r) => r.id === id);
    if (row) Object.assign(row, changes);
    save();
    return row;
  },
  // id で削除
  remove(sheet, id) {
    data[sheet] = data[sheet].filter((r) => r.id !== id);
    save();
  },
  // 設定値
  getSetting(key, fallback) {
    return key in data.settings ? data.settings[key] : fallback;
  },
  setSetting(key, value) {
    data.settings[key] = value;
    save();
  },
};
