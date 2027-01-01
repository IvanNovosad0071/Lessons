/** @OnlyCurrentDoc */
// Скрипт створено з самої таблиці (Розширення, Apps Script), тому він має доступ лише до неї.
// «Мої уроки»: зв'язок між сторінкою на GitHub і Google Таблицею власниці цього скрипта.
// Запустіть один раз кнопкою Run: створить вкладки в таблиці й перенесе туди вже внесені записи.
function setup() {
  var d = JSON.parse(pull('')).data;
  Logger.log('Готово. У таблиці учнів: ' + Object.keys(d.students).length + ', уроків: ' + Object.keys(d.lessons).length +
    ', оплат: ' + Object.keys(d.payments).length + ', щотижневих уроків: ' + Object.keys(d.slots).length);
}

// Ключ є лише тут і в посиланні на застосунок. У відкритому коді на GitHub його немає.
var KEY = 'ВСТАВТЕ_КЛЮЧ';

function doGet() {
  return HtmlService.createHtmlOutput('<p style="font:18px sans-serif">Застосунок «Мої уроки» переїхав. Попросіть нове посилання.</p>').setTitle('Мої уроки');
}

// Сюди звертається сторінка: {k: ключ, a: 'pull' або 'push', rev, ops}.
function doPost(e) {
  var out;
  try {
    var q = JSON.parse(e.postData.contents);
    if (q.k !== KEY) out = '{"error":"key"}';
    else if (q.a === 'pull') out = pull(q.rev);
    else if (q.a === 'push') out = push(q.rev, JSON.stringify(q.ops));
    else out = '{"error":"bad_request"}';
  } catch (x) { out = JSON.stringify({ error: String(x && x.message || x) }); }
  return ContentService.createTextOutput(out).setMimeType(ContentService.MimeType.JSON);
}

var COLS = ['students', 'slots', 'lessons', 'payments', 'settings'];
var DAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд'];
var STATUS = { plan: 'заплановано', done: 'проведено', cancel: 'скасовано' };

// Вкладки: [поле, заголовок, вид]. Колонки знаходимо за заголовком, тож їх можна пересувати. Службові колонки з «Код» приховані.
var TABS = {
  students: { title: 'Учні', cols: [['name', 'Учень', 'text'], ['note', 'Нотатка', 'text'], ['archived', 'Стан', 'archived'],
    ['id', 'Код', 'text'], ['n', 'Порядок', 'num'], ['c', 'Колір', 'num']] },
  slots: { title: 'Щотижневий розклад', cols: [['who', 'Учень', 'text'], ['dow', 'День', 'dow'], ['time', 'Початок', 'time'], ['dur', 'Тривалість, хв', 'num'],
    ['from', 'Діє з', 'date'], ['to', 'Діє до', 'date'], ['id', 'Код', 'text'], ['sid', 'Код учня', 'text']] },
  lessons: { title: 'Уроки', cols: [['date', 'Дата', 'date'], ['who', 'Учень', 'text'], ['time', 'Початок', 'time'], ['dur', 'Тривалість, хв', 'num'],
    ['status', 'Стан', 'status'], ['price', 'Ціна, ₴', 'num'], ['id', 'Код', 'text'], ['sid', 'Код учня', 'text'], ['slot', 'Код розкладу', 'text'], ['odate', 'Дата за розкладом', 'date']] },
  payments: { title: 'Оплати', cols: [['date', 'Дата', 'date'], ['who', 'Учень', 'text'], ['amount', 'Сума, ₴', 'num'], ['note', 'Нотатка', 'text'],
    ['id', 'Код', 'text'], ['sid', 'Код учня', 'text'], ['lesson', 'Код уроку', 'text']] },
  settings: { title: 'Налаштування', cols: [['price', 'Ціна уроку, ₴', 'num'], ['dur', 'Тривалість, хв', 'num'], ['id', 'Код', 'text']] }
};
var FORMAT = { text: 'General', time: 'General', dow: 'General', status: 'General', archived: 'General', num: '0.##', date: 'dd.mm.yyyy' };

var SEED = { students: {}, slots: {}, lessons: {}, payments: {}, settings: {} };

function isNum_(x) { return typeof x === 'number' && isFinite(x); }
function isStr_(x, n) { return typeof x === 'string' && x.length <= n; }
function isDay_(x) { return typeof x === 'string' && /^\d{4}-\d\d-\d\d$/.test(x) && !isNaN(new Date(x + 'T12:00:00Z')); }
function isTime_(x) { return typeof x === 'string' && /^\d\d:\d\d$/.test(x); }
function isId_(x) { return typeof x === 'string' && /^[\w-]{1,80}$/.test(x); }
function opt_(x, f) { return x === undefined || x === null || f(x); }

var FIELDS = {
  students: { name: function (x) { return isStr_(x, 60) && x !== ''; }, n: isNum_, c: isNum_,
    note: function (x) { return opt_(x, function (y) { return isStr_(y, 200); }); },
    archived: function (x) { return opt_(x, function (y) { return typeof y === 'boolean'; }); } },
  slots: { sid: isId_, dow: function (x) { return [0, 1, 2, 3, 4, 5, 6].indexOf(x) >= 0; }, time: isTime_, dur: isNum_, from: isDay_,
    to: function (x) { return opt_(x, isDay_); } },
  lessons: { sid: isId_, date: isDay_, time: isTime_, dur: isNum_, status: function (x) { return ['plan', 'done', 'cancel'].indexOf(x) >= 0; },
    price: function (x) { return opt_(x, isNum_); }, slot: function (x) { return opt_(x, isId_); }, odate: function (x) { return opt_(x, isDay_); } },
  payments: { sid: isId_, amount: isNum_, date: isDay_, lesson: function (x) { return opt_(x, isId_); },
    note: function (x) { return opt_(x, function (y) { return isStr_(y, 120); }); } },
  settings: { price: isNum_, dur: isNum_ }
};

// Повертає чистий запис або кидає помилку: посилання відкрите всім, тож чужим даним не довіряємо.
function clean_(col, d) {
  var f = FIELDS[col], out = {};
  if (!d || typeof d !== 'object') throw new Error('bad_record');
  for (var k in f) {
    if (!f[k](d[k])) throw new Error('bad_record');
    if (d[k] !== undefined) out[k] = d[k];
  }
  if (col === 'lessons' && out.slot && !out.odate) throw new Error('bad_record');
  return out;
}
function key_(col, id) {
  if (COLS.indexOf(col) < 0 || !isId_(id)) throw new Error('bad_record');
  return col + '/' + id;
}

function newId_() { return 't' + Utilities.getUuid().replace(/-/g, '').slice(0, 15); }
function pad_(x) { return ('0' + x).slice(-2); }

// Значення для комірки. Апостроф на початку змушує таблицю вважати його текстом: інакше чуже «=...» стало б формулою.
function toCell_(kind, x) {
  if (kind === 'archived') x = x ? 'прибрано' : 'активний';
  if (x === undefined || x === null || x === '') return '';
  if (kind === 'num') return x;
  if (kind === 'date') { var p = x.split('-'); return Math.round((Date.UTC(+p[0], +p[1] - 1, +p[2]) - Date.UTC(1899, 11, 30)) / 864e5); }
  return "'" + (kind === 'dow' ? DAYS[x] : kind === 'status' ? STATUS[x] : x);
}
// І навпаки: те, що видно в комірці, у поле запису. undefined означає порожньо або незрозуміло.
function fromCell_(kind, shown, raw) {
  var s = String(shown).trim().replace(/^'/, ''), low = s.toLowerCase(), m;
  if (kind === 'archived') return low === 'прибрано' ? true : undefined;
  if (!s) return undefined;
  if (kind === 'num') { var n = typeof raw === 'number' ? raw : Number(s.replace(/\s/g, '').replace(',', '.')); return isNum_(n) ? n : undefined; }
  if (kind === 'date') {
    if (isDay_(s)) return s;
    m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(s);
    return m ? m[3] + '-' + pad_(m[2]) + '-' + pad_(m[1]) : undefined;
  }
  if (kind === 'time') { m = /^(\d{1,2}):(\d\d)(:\d\d)?$/.exec(s); return m ? pad_(m[1]) + ':' + m[2] : undefined; }
  if (kind === 'dow') { for (var i = 0; i < 7; i++) if (low.indexOf(DAYS[i].toLowerCase()) === 0) return i; return ['понеділок', 'вівторок', 'середа', 'четвер', "п'ятниця", 'субота', 'неділя'].indexOf(low) >= 0 ? ['понеділок', 'вівторок', 'середа', 'четвер', "п'ятниця", 'субота', 'неділя'].indexOf(low) : undefined; }
  if (kind === 'status') { for (var k in STATUS) if (STATUS[k] === low) return k; return undefined; }
  return s;
}

function locked_(f) {
  var lock = LockService.getScriptLock();
  lock.waitLock(28000);
  try { var out = f(PropertiesService.getScriptProperties()); SpreadsheetApp.flush(); return out; } finally { lock.releaseLock(); }
}

// Вкладки впізнаємо за внутрішнім номером, тож їх можна перейменовувати.
function tabs_(store) {
  var ss = SpreadsheetApp.getActiveSpreadsheet(), ids = JSON.parse(store.getProperty('tabs') || 'null'), out = {};
  if (!ids) {
    ids = {};
    COLS.forEach(function (c) { ids[c] = makeTab_(ss, TABS[c]).getSheetId(); });
    store.setProperty('tabs', JSON.stringify(ids));
  }
  var byId = {};
  ss.getSheets().forEach(function (s) { byId[s.getSheetId()] = s; });
  COLS.forEach(function (c) {
    var sh = byId[ids[c]];
    if (!sh) throw new Error('Вкладку «' + TABS[c].title + '» видалено з таблиці. Поверніть її через Файл, Історія версій.');
    out[c] = sh;
  });
  return out;
}
function makeTab_(ss, t) {
  var old = ss.getSheetByName(t.title), n = t.cols.length;
  if (old) {
    var head = old.getRange(1, 1, 1, n).getDisplayValues()[0];
    if (t.cols.every(function (c, i) { return head[i] === c[1]; })) return old;
    if (old.getLastRow() > 0) throw new Error('У таблиці вже є вкладка «' + t.title + '» з іншими даними. Перейменуйте її й запустіть ще раз.');
  }
  var sh = old || ss.insertSheet(t.title, ss.getSheets().length);
  sh.getRange(1, 1, 1, n).setValues([t.cols.map(function (c) { return c[1]; })]).setFontWeight('bold').setBackground('#cfe0e0');
  sh.setFrozenRows(1);
  t.cols.forEach(function (c, i) {
    sh.getRange(2, i + 1, sh.getMaxRows() - 1, 1).setNumberFormat(FORMAT[c[2]]);
    if (/^(id|sid|slot|odate|lesson|n|c)$/.test(c[0])) sh.hideColumns(i + 1);
  });
  return sh;
}

function table_(sh, col) {
  var t = TABS[col], range = sh.getDataRange(), shown = range.getDisplayValues(), raw = range.getValues(), at = {};
  t.cols.forEach(function (c) {
    at[c[0]] = shown[0].map(function (x) { return String(x).trim(); }).indexOf(c[1]);
    if (at[c[0]] < 0) throw new Error('У вкладці «' + sh.getName() + '» немає колонки «' + c[1] + '». Поверніть її заголовок у перший рядок.');
  });
  var rows = [];
  for (var r = 1; r < shown.length; r++) {
    var f = {}, any = false;
    t.cols.forEach(function (c) {
      var i = at[c[0]], v = fromCell_(c[2], shown[r][i], raw[r][i]);
      if (v !== undefined) f[c[0]] = v;
      if (String(shown[r][i]).trim()) any = true;
    });
    if (any) rows.push({ row: r + 1, f: f });
  }
  return { sheet: sh, at: at, rows: rows, last: shown.length };
}
function setCell_(tab, row, field, kind, x) { tab.sheet.getRange(row, tab.at[field] + 1).setNumberFormat(FORMAT[kind]).setValue(toCell_(kind, x)); }

// Читає всю таблицю. Рядкам, які дописали в таблиці вручну, дає код; незаповнені до кінця рядки пропускає.
function read_(tabs) {
  var data = {}, active = {};
  COLS.forEach(function (c) { data[c] = {}; });
  COLS.forEach(function (col) {
    var tab = table_(tabs[col], col), maxN = -1;
    if (col === 'students') tab.rows.forEach(function (r) { if (isNum_(r.f.n)) maxN = Math.max(maxN, r.f.n); });
    tab.rows.forEach(function (r) {
      var f = r.f, fix = [], rec = {};
      if (!isId_(f.id) || data[col][f.id]) { f.id = col === 'settings' ? 'main' : newId_(); fix.push(['id', f.id]); if (data[col][f.id]) return; }
      if (col === 'students') {
        if (!isNum_(f.n)) { f.n = ++maxN; fix.push(['n', f.n]); }
        if (!isNum_(f.c) || f.c < 0 || f.c % 1) { f.c = f.n % 6; fix.push(['c', f.c]); }
        if (f.name) f.name = f.name.slice(0, 60);
      } else if (col !== 'settings') {
        var own = data.students[f.sid], same = active[f.who] || [];
        if (same.length === 1 && same[0] !== f.sid && !(own && own.name === f.who)) { f.sid = same[0]; fix.push(['sid', f.sid]); }
        else if (own && own.name !== f.who) fix.push(['who', own.name]);
      }
      if (col === 'lessons' && !f.status) f.status = 'plan';
      if (f.note) f.note = f.note.slice(0, col === 'students' ? 200 : 120);
      for (var k in FIELDS[col]) if (f[k] !== undefined) rec[k] = f[k];
      if ((col === 'students' || col === 'payments') && rec.note === undefined) rec.note = '';
      if (col === 'slots' && rec.to === undefined) rec.to = null;
      try { rec = clean_(col, rec); } catch (e) { return; }
      fix.forEach(function (x) { setCell_(tab, r.row, x[0], typeof x[1] === 'number' ? 'num' : 'text', x[1]); });
      data[col][f.id] = rec;
      if (col === 'students' && !rec.archived) (active[rec.name] = active[rec.name] || []).push(f.id);
    });
  });
  return data;
}

function write_(tabs, ops, students) {
  COLS.forEach(function (col) {
    var mine = ops.filter(function (o) { return o[0] === col; });
    if (!mine.length) return;
    var tab = table_(tabs[col], col), t = TABS[col], n = t.cols.length, where = {}, add = {}, gone = [];
    tab.rows.forEach(function (r) { if (r.f.id && !where[r.f.id]) where[r.f.id] = r.row; });
    var inOrder = t.cols.every(function (c, i) { return tab.at[c[0]] === i; });
    var cells = function (id, d) { return t.cols.map(function (c) {
      return toCell_(c[2], c[0] === 'id' ? id : c[0] === 'who' ? (students[d.sid] || {}).name : d[c[0]]); }); };
    var formats = t.cols.map(function (c) { return FORMAT[c[2]]; });
    var put = function (row, list) {
      if (inOrder) return void tab.sheet.getRange(row, 1, list.length, n).setNumberFormats(list.map(function () { return formats; })).setValues(list);
      list.forEach(function (v, i) { t.cols.forEach(function (c, k) { tab.sheet.getRange(row + i, tab.at[c[0]] + 1).setNumberFormat(formats[k]).setValue(v[k]); }); });
    };
    var final = {};
    mine.forEach(function (o) { final[o[1]] = o[2]; });
    for (var id in final) {
      if (final[id] === null) { if (where[id]) gone.push(where[id]); }
      else if (where[id]) put(where[id], [cells(id, final[id])]);
      else add[id] = final[id];
    }
    var ids = Object.keys(add);
    if (ids.length) {
      var need = tab.last + ids.length + 1 - tab.sheet.getMaxRows();
      if (need > 0) tab.sheet.insertRowsAfter(tab.sheet.getMaxRows(), need);
      put(tab.last + 1, ids.map(function (i) { return cells(i, add[i]); }));
    }
    gone.sort(function (a, b) { return b - a; }).forEach(function (r) { tab.sheet.deleteRow(r); });
  });
}

// Переносить записи зі старого сховища скрипта. Повториться, якщо старою версією ще щось внесли. Старі записи там і лишаються.
function migrate_(store, tabs) {
  var rev = store.getProperty('rev') || 'seed';
  if (store.getProperty('migrated') === rev) return;
  var old = {}, ops = [];
  COLS.forEach(function (c) { old[c] = {}; });
  if (rev === 'seed') old = SEED;
  else {
    var all = store.getProperties();
    for (var k in all) { var i = k.indexOf('/'); if (i > 0) old[k.slice(0, i)][k.slice(i + 1)] = JSON.parse(all[k]); }
  }
  COLS.forEach(function (c) { for (var id in old[c]) ops.push([c, id, old[c][id]]); });
  write_(tabs, ops, old.students);
  SpreadsheetApp.flush();
  store.setProperty('migrated', rev);
}

function answer_(data, rev) {
  var hash = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, JSON.stringify(data), Utilities.Charset.UTF_8));
  return JSON.stringify(hash === rev ? { rev: hash } : { rev: hash, data: data });
}

// Сторінка питає, чи щось змінилося. Повний набір записів повертається лише тоді, коли так.
function pull(rev) {
  return locked_(function (store) {
    var tabs = tabs_(store);
    migrate_(store, tabs);
    return answer_(read_(tabs), rev);
  });
}

// ops: [[розділ, id, запис або null, якщо видалити], ...]
function push(rev, json) {
  var ops = JSON.parse(json);
  if (!Array.isArray(ops) || ops.length > 2000) throw new Error('bad_record');
  ops = ops.map(function (o) { key_(o[0], o[1]); return [o[0], o[1], o[2] === null ? null : clean_(o[0], o[2])]; });
  return locked_(function (store) {
    var tabs = tabs_(store);
    migrate_(store, tabs);
    var students = read_(tabs).students;
    ops.forEach(function (o) { if (o[0] === 'students') { if (o[2]) students[o[1]] = o[2]; else delete students[o[1]]; } });
    write_(tabs, ops, students);
    SpreadsheetApp.flush();
    return answer_(read_(tabs), '');
  });
}
