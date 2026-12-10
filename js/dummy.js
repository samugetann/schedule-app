// ステップ2用のダミーデータ（ステップ3でタスク機能ができたら store.js のデータに置き換える）
// start は 'YYYY-MM-DDTHH:mm'。source が 'calendar' のものは Google カレンダーの予定を想定。

export function dummyItems(dateStr) {
  const d = (hm) => `${dateStr}T${hm}`;
  return [
    { id: 'd1', title: '材料力学 授業',     category: 'school',    start: d('09:00'), duration_min: 90,  done: true,  source: 'calendar' },
    { id: 'd2', title: '昼ごはん',           category: 'private',   start: d('12:00'), duration_min: 45,  done: false, source: 'manual' },
    { id: 'd3', title: '材料力学レポート',   category: 'school',    start: d('14:00'), duration_min: 90,  done: false, source: 'manual', priority: 'high' },
    { id: 'd4', title: 'ジム',               category: 'private',   start: d('16:00'), duration_min: 60,  done: false, source: 'manual', priority: 'low' },
    { id: 'd5', title: 'バイト',             category: 'baito',     start: d('18:00'), duration_min: 240, done: false, source: 'calendar' },
    { id: 'd6', title: '就活 ES 作成',       category: 'shukatsu',  start: d('18:30'), duration_min: 60,  done: false, source: 'manual', priority: 'mid' },
  ];
}
