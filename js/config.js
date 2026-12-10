// 設定値をまとめるファイル。色・時間・分類などはここだけを書き換えればOK。

export const CONFIG = {
  // 1日のタイムラインの範囲（時）
  dayStartHour: 7,   // 起床時刻
  dayEndHour: 24,    // 就寝時刻

  // ドラッグ時のスナップ幅（分）
  snapMinutes: 15,

  // 新しくタイムラインに置いたときの初期の長さ（分）
  defaultDurationMin: 30,

  // この時間（分）以上の空きがあれば「空き時間カード」を出す
  freeSlotMinMinutes: 30,
  showFreeSlots: true,

  // 長押しと判定するまでの時間（ミリ秒）
  longPressMs: 450,

  // ドラッグ中、画面の上下端からこの距離（px）以内に指があると自動でスクロールする
  autoScrollEdgePx: 70,

  // 1時間あたりの高さ（px）。ブロックの高さはこれに比例する
  hourHeightPx: 64,

  // Nowバーの色
  nowBarColor: '#ff3b30',

  // 自分のメインの Google カレンダー（primary）は、この分類として扱う。
  // 名前での照合は他のカレンダー用なので、primaryCalendarName は「マイカレンダー」の calendarName と同じにしておく
  primaryCalendarCategory: 'my',
  primaryCalendarName: 'マイカレンダー',

  // 分類（名前・色・対応する Google カレンダー名）。色はあとで調整してOK
  categories: [
    { id: 'my',       name: 'マイカレンダー', color: '#4285f4', calendarName: 'マイカレンダー' },
    { id: 'baito',    name: 'バイト',         color: '#f6a623', calendarName: 'バイト' },
    { id: 'private',  name: 'プライベート',   color: '#34c759', calendarName: 'プライベート' },
    { id: 'school',   name: '学校',           color: '#af52de', calendarName: '学校' },
    { id: 'shukatsu', name: '就活関連',       color: '#00b8d9', calendarName: '就活関連' },
    { id: 'important',name: '重要イベント',   color: '#ff3b30', calendarName: '重要イベント' },
  ],

  // タイトルに含まれる言葉 → 自動で付けるアイコン（手動変更も後で可能にする）
  iconRules: [
    { keyword: 'レポート', icon: '📝' },
    { keyword: 'バイト',   icon: '💼' },
    { keyword: 'ジム',     icon: '🏃' },
    { keyword: '授業',     icon: '🏫' },
    { keyword: '就活',     icon: '👔' },
  ],
  defaultIcon: '📌',

  // 下のタブバー（id は画面の id と対応）
  tabs: [
    { id: 'today',    label: '今日',       icon: '🗓️' },
    { id: 'tasks',    label: 'タスク',     icon: '✅' },
    { id: 'routines', label: 'ルーティン', icon: '🔁' },
    { id: 'memos',    label: 'メモ',       icon: '📓' },
    { id: 'calendar', label: '週・月',     icon: '📅' },
  ],

  // localStorage のキー
  storageKey: 'schedule-app-data-v1',
};
