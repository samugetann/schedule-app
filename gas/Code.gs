/**
 * スケジュール管理アプリ用 Google Apps Script（Web API）
 *
 * 使い方（初回だけ）：
 *  1. Google スプレッドシートを新規作成 →「拡張機能」→「Apps Script」を開く
 *  2. このファイルの中身を、エディタの Code.gs に丸ごと貼り付けて保存
 *  3. 左の歯車「プロジェクトの設定」→ タイムゾーンを「日本標準時」にする
 *  4. 同じ画面の「スクリプト プロパティ」に、名前 TOKEN ・値 自分で決めた合言葉 を追加
 *     （合言葉はコードに書かず、ここにだけ置く）
 *  5. 上の関数選択で setup を選んで「実行」→ 権限を許可（シートの自動作成とカレンダー読み取りの許可）
 *  6. 「デプロイ」→「新しいデプロイ」→ 種類「ウェブアプリ」
 *       次のユーザーとして実行：自分 ／ アクセスできるユーザー：全員
 *     → 表示された「ウェブアプリの URL」をアプリの設定画面に入れる
 *  ※ このコードを書き換えたら「デプロイを管理」→ 編集 → バージョン「新しいバージョン」で再デプロイ
 */

const TZ = 'Asia/Tokyo';

// シートの列構成（1行目に列名を置く）。設計書の構成に、routines.created_at / memos.title / routine_log.id を追加している
const SCHEMA = {
  tasks:       ['id', 'title', 'category', 'deadline', 'priority', 'progress', 'memo', 'status', 'done_at', 'created_at', 'updated_at'],
  subtasks:    ['id', 'task_id', 'title', 'done', 'order'],
  routines:    ['id', 'name', 'category', 'repeat', 'days', 'time', 'duration_min', 'active', 'created_at'],
  routine_log: ['id', 'date', 'routine_id', 'done'],
  memos:       ['id', 'date', 'title', 'body', 'task_id', 'created_at'],
  schedule:    ['id', 'date', 'kind', 'ref_id', 'start', 'duration_min', 'source'],
  proposals:   ['id', 'type', 'target_date', 'payload', 'status', 'created_at'],
  settings:    ['key', 'value'],
};

// 列ごとの型（スプレッドシートは文字列を勝手に日付や数値に変えてしまうので、読み書きのときに戻す）
const BOOL_COLS = { done: 1, active: 1 };
const NUM_COLS = { progress: 1, duration_min: 1, order: 1 };
const DATE_COLS = { date: 1, target_date: 1 };                                  // yyyy-MM-dd
const DATETIME_COLS = { deadline: 1, done_at: 1, created_at: 1, updated_at: 1, start: 1 }; // yyyy-MM-ddTHH:mm
const TIME_COLS = { time: 1 };                                                  // HH:mm

// ---------- 初期設定（最初に1回だけ実行） ----------
function setup() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  Object.keys(SCHEMA).forEach((name) => {
    const cols = SCHEMA[name];
    const sheet = ss.getSheetByName(name) || ss.insertSheet(name);
    sheet.getRange(1, 1, 1, cols.length).setValues([cols]).setFontWeight('bold');
    // 全体を「書式なしテキスト」にして、日付や 07:00 が勝手に変換されないようにする
    sheet.getRange(1, 1, sheet.getMaxRows(), cols.length).setNumberFormat('@');
    sheet.setFrozenRows(1);
  });
  // 空の初期シートが残っていたら消す
  ['シート1', 'Sheet1'].forEach((n) => {
    const s = ss.getSheetByName(n);
    if (s && ss.getSheets().length > 1 && s.getLastRow() === 0) ss.deleteSheet(s);
  });
  CalendarApp.getDefaultCalendar(); // カレンダー読み取りの権限を求めるため
  Logger.log('setup 完了：8枚のシートを用意しました');
}

// ---------- 認証 ----------
function checkToken_(e) {
  const token = PropertiesService.getScriptProperties().getProperty('TOKEN');
  if (!token) return 'TOKEN がスクリプトプロパティに設定されていません';
  if (!e || !e.parameter || e.parameter.token !== token) return 'unauthorized';
  return null;
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// ---------- 取得（GET） ----------
function doGet(e) {
  const err = checkToken_(e);
  if (err) return json_({ ok: false, error: err });
  try {
    const action = e.parameter.action;
    if (action === 'ping') return json_({ ok: true });
    if (action === 'getAll') {
      const data = {};
      Object.keys(SCHEMA).forEach((name) => { data[name] = readSheet_(name); });
      const names = e.parameter.names ? JSON.parse(e.parameter.names) : [];
      return json_({ ok: true, data: data, calendar: readCalendar_(e.parameter.from, e.parameter.to, names) });
    }
    return json_({ ok: false, error: '不明な action です: ' + action });
  } catch (ex) {
    return json_({ ok: false, error: String(ex) });
  }
}

// ---------- 追加・更新・削除（POST） ----------
// 本文は JSON 文字列：{ ops: [ { op:'upsert', sheet, row } | { op:'delete', sheet, id } ] }
function doPost(e) {
  const err = checkToken_(e);
  if (err) return json_({ ok: false, error: err });
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    const body = JSON.parse(e.postData.contents);
    const bySheet = {};
    (body.ops || []).forEach((op) => {
      if (!SCHEMA[op.sheet]) throw new Error('不明なシートです: ' + op.sheet);
      (bySheet[op.sheet] = bySheet[op.sheet] || []).push(op);
    });
    Object.keys(bySheet).forEach((name) => applyOps_(name, bySheet[name]));
    return json_({ ok: true });
  } catch (ex) {
    return json_({ ok: false, error: String(ex) });
  } finally {
    lock.releaseLock();
  }
}

// ---------- シートの読み書き ----------
function keyCol_(name) { return name === 'settings' ? 'key' : 'id'; }

function readSheet_(name) {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
  if (!sheet || sheet.getLastRow() < 2) return [];
  const cols = SCHEMA[name];
  const values = sheet.getRange(2, 1, sheet.getLastRow() - 1, cols.length).getValues();
  const key = keyCol_(name);
  const rows = [];
  values.forEach((row) => {
    const obj = {};
    cols.forEach((c, i) => { obj[c] = fromCell_(c, row[i]); });
    if (obj[key] !== '') rows.push(obj);   // 空行は無視
  });
  return rows;
}

function applyOps_(name, ops) {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
  if (!sheet) throw new Error('シートがありません。先に setup を実行してください: ' + name);
  const cols = SCHEMA[name];
  const key = keyCol_(name);
  const keyIdx = cols.indexOf(key);

  // 既存の行番号（キー → シート上の行）
  const rowOf = {};
  const last = sheet.getLastRow();
  if (last >= 2) {
    sheet.getRange(2, keyIdx + 1, last - 1, 1).getValues().forEach((r, i) => { rowOf[String(r[0])] = i + 2; });
  }

  let next = last + 1;
  const deletes = [];
  ops.forEach((op) => {
    if (op.op === 'upsert') {
      const id = String(op.row[key]);
      const line = cols.map((c) => toCell_(c, op.row[c]));
      if (rowOf[id]) {
        sheet.getRange(rowOf[id], 1, 1, cols.length).setNumberFormat('@').setValues([line]);
      } else {
        sheet.getRange(next, 1, 1, cols.length).setNumberFormat('@').setValues([line]);
        rowOf[id] = next++;
      }
    } else if (op.op === 'delete') {
      if (rowOf[String(op.id)]) deletes.push(rowOf[String(op.id)]);
    }
  });
  // 削除は下の行から（行番号がずれないように）
  deletes.sort((a, b) => b - a).forEach((r) => sheet.deleteRow(r));
}

// セルの値 → アプリで使う値
function fromCell_(col, v) {
  if (BOOL_COLS[col]) return v === true || String(v).toUpperCase() === 'TRUE';
  if (NUM_COLS[col]) return v === '' || v === null ? 0 : Number(v);
  if (v instanceof Date) {            // 書式が崩れて日付になってしまっていた場合の救済
    if (DATE_COLS[col]) return Utilities.formatDate(v, TZ, 'yyyy-MM-dd');
    if (TIME_COLS[col]) return Utilities.formatDate(v, TZ, 'HH:mm');
    return Utilities.formatDate(v, TZ, "yyyy-MM-dd'T'HH:mm");
  }
  return v === null || v === undefined ? '' : String(v);
}

// アプリの値 → セルに書く値（すべて文字列で書く）
function toCell_(col, v) {
  if (v === undefined || v === null) return '';
  if (BOOL_COLS[col]) return v ? 'TRUE' : 'FALSE';
  if (typeof v === 'object') return JSON.stringify(v);   // proposals.payload など
  return String(v);
}

// ---------- Google カレンダー（読み取りのみ） ----------
// 自分のメインカレンダー（primary）と、names に含まれる名前のカレンダーから予定を返す
function readCalendar_(from, to, names) {
  if (!from || !to) return [];
  const start = new Date(from + 'T00:00:00+09:00');
  const end = new Date(to + 'T00:00:00+09:00');
  const out = [];
  CalendarApp.getAllCalendars().forEach((cal) => {
    const primary = cal.isMyPrimaryCalendar();
    const name = cal.getName();
    if (!primary && names.indexOf(name) < 0) return;
    cal.getEvents(start, end).forEach((ev) => {
      const allDay = ev.isAllDayEvent();
      out.push({
        id: ev.getId(),
        title: ev.getTitle(),
        // 終日の予定は日付だけ（end は含まない翌日）。時間のある予定は yyyy-MM-ddTHH:mm
        start: allDay ? Utilities.formatDate(ev.getAllDayStartDate(), TZ, 'yyyy-MM-dd') : Utilities.formatDate(ev.getStartTime(), TZ, "yyyy-MM-dd'T'HH:mm"),
        end: allDay ? Utilities.formatDate(ev.getAllDayEndDate(), TZ, 'yyyy-MM-dd') : Utilities.formatDate(ev.getEndTime(), TZ, "yyyy-MM-dd'T'HH:mm"),
        allDay: allDay,
        calendar: name,
        primary: primary,
      });
    });
  });
  return out;
}
