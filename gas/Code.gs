/**
 * Print X Machine Maintenance - Google Apps Script backend.
 * Data lives in this spreadsheet's tabs: PM Tasks, PM Log, Issues, Runs, Config, People.
 *
 * One-time setup: run setup() from the editor, then Deploy > New deployment > Web app
 *   Execute as: Me  /  Who has access: Anyone within printx.net
 */

const TABS = {
  pm_tasks: { name: 'PM Tasks', cols: ['id','machine','name','category','freqDays','order'] },
  pm_log:   { name: 'PM Log',   cols: ['id','taskId','machine','date','by','note','ts'] },
  events:   { name: 'Issues',   cols: ['id','machine','kind','title','severity','opened','status','resolved','by','resolvedBy','ts',
                                       'machineDown','downStart','downEnd','downtimeHrs','caseFiled','caseNo','remoteNeeded',
                                       'partNeeded','partOrdered','partName','partVendor','part','notes','solution','resolution'] },
  runs:     { name: 'Runs',     cols: ['id','key','machine','date','ticket','hrs','ft','importedBy','importedAt'] },
  config:   { name: 'Config',   cols: ['id','json'] },
  people:   { name: 'People',   cols: ['email','name','admin'] },
  orders:   { name: 'Part Orders', cols: ['id','machine','part','partNo','qty','vendor','urgency','issueId','notes','status','by','ts','orderedAt','receivedAt'] }
};
const PARTS_EMAIL = 'jorge@printx.net';
const NUM  = ['qty','orderedAt','receivedAt','freqDays','order','ts','downStart','downEnd','downtimeHrs','hrs','ft','importedAt'];
const BOOL = ['machineDown','caseFiled','remoteNeeded','partNeeded','partOrdered','admin'];
const ADMIN_ONLY = ['pm_tasks','config:settings','people'];

// Page and starting data live in Drive files (the page can be updated without touching this script).
const INDEX_FILE_ID = '1FZwg22AbZAhccYPtXy_i16UpLfpR_2Gp';
const SEED_FILE_ID  = '1_VWj8y9AbwhuilZFJrud0Ab6-cDZPXz0';

// ---------- web app ----------
function doGet() {
  const html = indexFile_().getBlob().getDataAsString('UTF-8');
  return HtmlService.createHtmlOutput(html)
    .setTitle('Print X Machine Maintenance')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

// Newest Drive file with this name is the live page (upload a new one to update the dashboard).
function indexFile_() {
  const it = DriveApp.getFilesByName('Print X Machine Maintenance - Index.html');
  let best = null;
  while (it.hasNext()) { const f = it.next(); if (!f.isTrashed() && (!best || f.getDateCreated() > best.getDateCreated())) best = f; }
  return best || DriveApp.getFileById(INDEX_FILE_ID);
}

// ---------- sheet helpers ----------
function sheet_(key) {
  const t = TABS[key], ss = SpreadsheetApp.getActive();
  let s = ss.getSheetByName(t.name);
  if (!s) {
    s = ss.insertSheet(t.name);
    s.getRange(1, 1, s.getMaxRows(), t.cols.length).setNumberFormat('@'); // keep everything as plain text
    s.getRange(1, 1, 1, t.cols.length).setValues([t.cols]).setFontWeight('bold');
    s.setFrozenRows(1);
  }
  return s;
}
function toCell_(v) {
  if (v === null || v === undefined) return '';
  if (v === true) return 'TRUE';
  if (v === false) return 'FALSE';
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}
function fromCell_(col, v) {
  if (v instanceof Date) return Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  if (BOOL.indexOf(col) >= 0) return v === true || String(v).toUpperCase() === 'TRUE';
  if (v === '' || v === null) return null;
  if (NUM.indexOf(col) >= 0) { const n = Number(v); return isNaN(n) ? null : n; }
  return String(v);
}
function rows_(key) {
  const s = sheet_(key), t = TABS[key];
  const last = s.getLastRow();
  if (last < 2) return [];
  const vals = s.getRange(2, 1, last - 1, t.cols.length).getValues();
  const out = [];
  vals.forEach(r => {
    if (r[0] === '' || r[0] === null) return;
    const o = {};
    t.cols.forEach((c, i) => { o[c] = fromCell_(c, r[i]); });
    out.push(o);
  });
  return out;
}
function rowArray_(key, obj) { return TABS[key].cols.map(c => toCell_(obj[c])); }
function findRow_(key, id) {
  const s = sheet_(key), last = s.getLastRow();
  if (last < 2) return -1;
  const ids = s.getRange(2, 1, last - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) if (String(ids[i][0]) === String(id)) return i + 2;
  return -1;
}

// ---------- identity ----------
function me_() { return (Session.getActiveUser().getEmail() || '').toLowerCase(); }
function isAdmin_(email) {
  if (!email) return false;
  if (email === (Session.getEffectiveUser().getEmail() || '').toLowerCase()) return true;
  return rows_('people').some(p => (p.email || '').toLowerCase() === email && p.admin);
}

// ---------- API (called from the page with google.script.run) ----------
function getData() {
  const email = me_();
  const cfg = {};
  rows_('config').forEach(r => { try { cfg[r.id] = JSON.parse(r.json || 'null'); } catch (e) { cfg[r.id] = null; } });
  const names = {};
  rows_('people').forEach(p => { if (p.email) names[p.email.toLowerCase()] = p.name || p.email; });
  return JSON.stringify({
    orders: rows_('orders'), tasks: rows_('pm_tasks'), log: rows_('pm_log'), events: rows_('events'), runs: rows_('runs'),
    config: cfg.settings || null, runMeta: cfg.runs_meta || null,
    me: email, canEdit: isAdmin_(email), names: names
  });
}

/** op: 'set' | 'update' | 'delete'. coll: pm_tasks, pm_log, events, runs, config. */
function write(op, coll, id, data) {
  if (!TABS[coll] || coll === 'people') throw new Error('Unknown collection: ' + coll);
  const email = me_();
  if ((ADMIN_ONLY.indexOf(coll) >= 0 || ADMIN_ONLY.indexOf(coll + ':' + id) >= 0) && !isAdmin_(email))
    throw new Error('Permission denied: only admins can change this.');
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const s = sheet_(coll);
    if (coll === 'config') {
      const row = findRow_(coll, id);
      let obj = data;
      if (op === 'update' && row > 0) { try { obj = Object.assign(JSON.parse(s.getRange(row, 2).getValue() || '{}'), data); } catch (e) {} }
      if (op === 'delete') { if (row > 0) s.deleteRow(row); }
      else if (row > 0) s.getRange(row, 1, 1, 2).setValues([[id, JSON.stringify(obj)]]);
      else s.appendRow([id, JSON.stringify(obj)]);
    } else {
      const row = findRow_(coll, id);
      if (op === 'delete') { if (row > 0) s.deleteRow(row); }
      else {
        let obj = Object.assign({}, data, { id: id });
        if (op === 'update') {
          if (row < 0) throw new Error('Record not found: ' + id);
          const cur = {}; const vals = s.getRange(row, 1, 1, TABS[coll].cols.length).getValues()[0];
          TABS[coll].cols.forEach((c, i) => { cur[c] = fromCell_(c, vals[i]); });
          obj = Object.assign(cur, data, { id: id });
        }
        // Stamp who did it from the signed-in Google account (not from the browser)
        if (email && row < 0 && TABS[coll].cols.indexOf('by') >= 0) obj.by = email;
        if (email && data && data.resolvedBy !== undefined && data.resolvedBy !== null) obj.resolvedBy = email;
        const arr = rowArray_(coll, obj);
        if (row > 0) s.getRange(row, 1, 1, arr.length).setValues([arr]);
        else s.appendRow(arr);
      }
    }
    SpreadsheetApp.flush();
  } finally { lock.releaseLock(); }
  return getData();
}

/** Part order request: record it, tie it to an issue if chosen, email the parts buyer. */
function orderPart(d) {
  if (!d || !d.part || !d.machine) throw new Error('Part and machine are required.');
  const email = me_(), id = 'po' + Date.now().toString(36);
  write('set', 'orders', id, Object.assign({}, d, { id: id, status: 'requested', ts: Date.now() }));
  let issue = null;
  if (d.issueId) {
    issue = rows_('events').filter(e => e.id === d.issueId)[0] || null;
    if (issue) write('update', 'events', d.issueId, { partNeeded: true, partOrdered: false,
      partName: d.part + (d.partNo ? ' (#' + d.partNo + ')' : ''), partVendor: d.vendor || '' });
  }
  const names = {}; rows_('people').forEach(p => { if (p.email) names[p.email.toLowerCase()] = p.name; });
  const from = names[email] || email || 'Someone';
  const lines = [
    ['Machine', d.machine], ['Part', d.part], ['Part #', d.partNo], ['Quantity', d.qty || 1],
    ['Order from', d.vendor], ['Urgency', d.urgency], ['For issue', issue ? issue.title : ''],
    ['Notes', d.notes], ['Requested by', from]
  ].filter(l => l[1] !== '' && l[1] !== null && l[1] !== undefined);
  const esc = v => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const subject = (d.urgency === 'Urgent' ? '[URGENT] ' : '') + 'Part order request: ' + d.part + ' - ' + d.machine;
  const opts = {
    to: PARTS_EMAIL, subject: subject,
    body: 'Part order request from the Print X Machine Maintenance dashboard\n\n' + lines.map(l => l[0] + ': ' + l[1]).join('\n') +
          '\n\nOnce ordered, mark it "Ordered" on the machine\'s Parts section.',
    htmlBody: '<p>Part order request from the <b>Print X Machine Maintenance</b> dashboard</p><table cellpadding="4">' +
      lines.map(l => '<tr><td><b>' + esc(l[0]) + '</b></td><td>' + esc(l[1]) + '</td></tr>').join('') +
      '</table><p>Once ordered, mark it <b>Ordered</b> on the machine\'s Parts section.</p>',
    name: 'Print X Machine Maintenance'
  };
  if (email) { opts.cc = email; opts.replyTo = email; }
  MailApp.sendEmail(opts);
  return getData();
}

/** Upsert Label Traxx run rows in one go. */
function importRuns(runs, meta) {
  const lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    const s = sheet_('runs'), cols = TABS.runs.cols, email = me_();
    const last = s.getLastRow();
    const existing = last >= 2 ? s.getRange(2, 1, last - 1, cols.length).getValues() : [];
    const idx = {}; existing.forEach((r, i) => { idx[String(r[0])] = i; });
    const now = Date.now();
    (runs || []).forEach(r => {
      const id = String(r.key).replace(/[^A-Za-z0-9]/g, '_');
      const arr = rowArray_('runs', Object.assign({}, r, { id: id, importedBy: email, importedAt: now }));
      if (id in idx) existing[idx[id]] = arr; else { idx[id] = existing.length; existing.push(arr); }
    });
    if (existing.length) {
      s.getRange(2, 1, existing.length, cols.length).setNumberFormat('@').setValues(existing.map(r => r.map(toCell_)));
    }
    SpreadsheetApp.flush();
  } finally { lock.releaseLock(); }
  write('set', 'config', 'runs_meta', Object.assign({ at: Date.now(), by: me_() }, meta || {}));
  return getData();
}

// ---------- one-time setup ----------
function setup() {
  const SEED = JSON.parse(DriveApp.getFileById(SEED_FILE_ID).getBlob().getDataAsString('UTF-8'));
  Object.keys(TABS).forEach(sheet_);
  const ss = SpreadsheetApp.getActive();
  const def = ss.getSheetByName('Sheet1');
  if (def && def.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(def);

  if (rows_('pm_tasks').length === 0) {
    const s = sheet_('pm_tasks');
    const arr = SEED.tasks.map(t => rowArray_('pm_tasks', t));
    s.getRange(2, 1, arr.length, arr[0].length).setValues(arr);
  }
  if (rows_('events').length === 0 && SEED.events.length) {
    const s = sheet_('events');
    const arr = SEED.events.map(e => rowArray_('events', e));
    s.getRange(2, 1, arr.length, arr[0].length).setValues(arr);
  }
  if (findRow_('config', 'settings') < 0) sheet_('config').appendRow(['settings', JSON.stringify(SEED.config)]);
  if (rows_('people').length === 0) {
    const owner = (Session.getEffectiveUser().getEmail() || '').toLowerCase();
    sheet_('people').appendRow([owner, 'Hugh', 'TRUE']);
  }
  Object.keys(TABS).forEach(k => sheet_(k).autoResizeColumns(1, Math.min(TABS[k].cols.length, 8)));
  SpreadsheetApp.flush();
  Logger.log('Setup complete.');
}

function debugIndex() {
  const it = DriveApp.getFilesByName('Print X Machine Maintenance - Index.html');
  while (it.hasNext()) { const f = it.next(); Logger.log(f.getId() + ' ' + f.getDateCreated() + ' trashed=' + f.isTrashed() + ' size=' + f.getSize()); }
  Logger.log('chosen ' + indexFile_().getId());
}
