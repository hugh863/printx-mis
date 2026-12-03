/**
 * Print X Machine Maintenance — Die order tracking (add-on file) · v1.1
 *
 * Add this as a script file named "DieOrders" in the dashboard's bound Apps
 * Script project, with DieOrdersUI.html as "DieOrdersUI". It does not change
 * Code.gs, Cases, Docs, SpareParts, or the Dies page block (still v3.3).
 * Dies.gs gets a small hook: after diesAddCopy it calls
 * dieOrdersOnCopiesPrinted_ when this file is in the project.
 *
 * v1.1: dieOrdersList also returns openQtyByDie (normalized die # keys) so
 * the overview tile can exclude open orders without a client-side race.
 *
 * Storage, in the bound spreadsheet, tab "Die Orders":
 *   id, dieNo, vendor, qty, orderNo, orderedAt, orderedBy, expectedShip,
 *   status (ordered|received|cancelled), receivedAt, receivedQty, source, notes
 *
 * Public API (google.script.run or the editor):
 *   dieOrdersList(dieNo?)  – orders plus openQtyByDie (keys like "2084")
 *   dieOrdersToBeOrdered() – {n, openQtyByDie} for the overview tile
 *   dieOrdersAdd(obj)      – log an order (from the Dies tab or from email)
 *   dieOrdersReceive(id)   – mark received
 *   dieOrdersCancel(id)    – mark cancelled
 *   dieOrdersSetupSheets() / dieOrdersPreviewPatch() / dieOrdersPatchIndex()
 *   dieOrdersPreviewRepatch() / dieOrdersRepatchIndex()
 */

var DIEORDERS_CFG = {
  TAB: 'Die Orders',
  DIES_TAB: 'Dies',
  DATA_SHEET_ID: '',
  INDEX_FILE_ID: '1qELMYaF7kuczo1qQS93vrN0YN3KRqBDQ',
  UI_FILE: 'DieOrdersUI',
  MARK: 'DIE-ORDERS-ADDON',
  VERSION: 'v1.1',
  TZ: 'America/Denver',
  DEFAULT_VENDOR: 'Kocher & Beck'
};

var DIEORDERS_COLS = ['id', 'dieNo', 'vendor', 'qty', 'orderNo', 'orderedAt', 'orderedBy', 'expectedShip', 'status', 'receivedAt', 'receivedQty', 'source', 'notes'];
var DIEORDERS_OPEN = 'ordered';
var DIEORDERS_RECEIVED = 'received';
var DIEORDERS_CANCELLED = 'cancelled';

// ---------------------------------------------------------------- page API

/** All orders, or only those for one die number. Always includes openQtyByDie. */
function dieOrdersList(dieNo) {
  var rows = dieOrdersRead_(dieOrdersSs_());
  var want = dieOrdersKey_(dieNo);
  var out = [];
  for (var i = 0; i < rows.length; i++) {
    if (want && dieOrdersKey_(rows[i].dieNo) !== want) continue;
    out.push(dieOrdersPublic_(rows[i]));
  }
  return { orders: out, openQtyByDie: dieOrdersOpenQtyByDie_(rows), at: Date.now() };
}

/**
 * Count of dies with In Use = 0 and no open order. Used by the overview tile
 * and from the editor. n is null if Dies.gs is not in the project.
 */
function dieOrdersToBeOrdered() {
  var rows = dieOrdersRead_(dieOrdersSs_());
  var open = dieOrdersOpenQtyByDie_(rows);
  var n = null;
  if (typeof diesList === 'function') {
    var list = diesList();
    var dies = (list && list.dies) || [];
    n = 0;
    for (var i = 0; i < dies.length; i++) {
      if ((Number(dies[i].inUse) || 0) === 0 && !open[dieOrdersKey_(dies[i].dieNo)]) n++;
    }
  }
  return { n: n, openQtyByDie: open, at: Date.now() };
}

/**
 * Log a die order. obj: {dieNo, vendor, qty, orderNo, orderedAt, orderedBy,
 * expectedShip, status, source, notes, id?}. Vendor defaults to Kocher & Beck;
 * status defaults to ordered. Matches dieNo against the Dies tab (diesKey).
 * Returns {ok, order, matched, die}.
 */
function dieOrdersAdd(obj) {
  obj = obj || {};
  var dieNo = dieOrdersClean_(obj.dieNo);
  if (!dieNo) throw new Error('Die # is required.');
  var qty = obj.qty == null || obj.qty === '' ? 1 : Number(obj.qty);
  if (!isFinite(qty) || qty < 1 || qty !== Math.floor(qty)) throw new Error('Quantity must be a whole number, 1 or more.');
  var status = dieOrdersNormStatus_(obj.status || DIEORDERS_OPEN);
  var rec = {
    id: dieOrdersClean_(obj.id) || dieOrdersNewId_(),
    dieNo: dieNo,
    vendor: dieOrdersClean_(obj.vendor) || DIEORDERS_CFG.DEFAULT_VENDOR,
    qty: qty,
    orderNo: dieOrdersClean_(obj.orderNo),
    orderedAt: dieOrdersClean_(obj.orderedAt) || dieOrdersNow_(),
    orderedBy: dieOrdersClean_(obj.orderedBy) || dieOrdersMe_(obj.by),
    expectedShip: dieOrdersClean_(obj.expectedShip),
    status: status,
    receivedAt: dieOrdersClean_(obj.receivedAt) || (status === DIEORDERS_RECEIVED ? dieOrdersNow_() : ''),
    receivedQty: status === DIEORDERS_RECEIVED ? (obj.receivedQty == null ? qty : Number(obj.receivedQty) || qty) : (Number(obj.receivedQty) || 0),
    source: dieOrdersClean_(obj.source) || 'manual',
    notes: dieOrdersClean_(obj.notes)
  };
  var ss = dieOrdersSs_();
  var match = dieOrdersMatchDie_(ss, dieNo);
  var existing = dieOrdersById_(ss, rec.id);
  if (existing) throw new Error('An order with that id already exists.');
  dieOrdersAppend_(ss, rec);
  return { ok: true, order: dieOrdersPublic_(rec), matched: !!match, die: match };
}

function dieOrdersReceive(id, opts) {
  return dieOrdersSetStatus_(id, DIEORDERS_RECEIVED, opts || {});
}

function dieOrdersCancel(id, opts) {
  return dieOrdersSetStatus_(id, DIEORDERS_CANCELLED, opts || {});
}

// ---------------------------------------------------------------- setup / patch

function dieOrdersSetupSheets() {
  dieOrdersSheet_(dieOrdersSs_());
  return dieOrdersOut_('Die Orders tab ready: "' + DIEORDERS_CFG.TAB + '".');
}

function dieOrdersPreviewPatch() {
  var html = DriveApp.getFileById(DIEORDERS_CFG.INDEX_FILE_ID).getBlob().getDataAsString('UTF-8');
  var n = html.split('\n').length;
  if (dieOrdersHasVersion_(html)) return dieOrdersOut_('Live page already has the Die Orders add-on ' + DIEORDERS_CFG.VERSION + ' (' + n + ' lines) — nothing to do.');
  if (!dieOrdersHasSpareParts_(html)) return dieOrdersOut_('STOP: the live page does not have the Spare Parts add-on, which Die Orders expects. Patch Spare Parts first.');
  if (!dieOrdersHasDies_(html)) return dieOrdersOut_('STOP: the live page does not have the Dies add-on. Patch Dies first so this update is applied on top of the current dashboard.');
  var base = dieOrdersStrip_(html), out = dieOrdersApplyPatch_(base, dieOrdersUi_());
  return dieOrdersOut_('OK: live page ' + n + ' lines, ' + (base === html ? 'no Die Orders add-on yet' : 'older Die Orders add-on found (will be replaced)') +
    ' -> patched ' + out.split('\n').length + ' lines.');
}

function dieOrdersPatchIndex() {
  var file = DriveApp.getFileById(DIEORDERS_CFG.INDEX_FILE_ID);
  var html = file.getBlob().getDataAsString('UTF-8');
  if (dieOrdersHasVersion_(html)) return dieOrdersOut_('Already patched with Die Orders ' + DIEORDERS_CFG.VERSION + ' — nothing changed.');
  if (!dieOrdersHasSpareParts_(html)) throw new Error('The live page does not have the Spare Parts add-on, which Die Orders expects.');
  if (!dieOrdersHasDies_(html)) throw new Error('The live page does not have the Dies add-on. Patch Dies first.');
  var out = dieOrdersApplyPatch_(dieOrdersStrip_(html), dieOrdersUi_());
  var stamp = Utilities.formatDate(new Date(), DIEORDERS_CFG.TZ, 'yyyy-MM-dd HHmm');
  var backup = file.makeCopy(file.getName().replace(/\.html$/i, '') + ' (backup ' + stamp + ' before die orders ' + DIEORDERS_CFG.VERSION + ').html');
  file.setContent(out);
  return dieOrdersOut_('Patched: ' + html.split('\n').length + ' -> ' + out.split('\n').length + ' lines. Backup file id: ' + backup.getId());
}

function dieOrdersPreviewRepatch() {
  var html = DriveApp.getFileById(DIEORDERS_CFG.INDEX_FILE_ID).getBlob().getDataAsString('UTF-8');
  var n = html.split('\n').length;
  if (!dieOrdersHasSpareParts_(html)) return dieOrdersOut_('STOP: the live page does not have the Spare Parts add-on, which Die Orders expects. Patch Spare Parts first.');
  if (!dieOrdersHasDies_(html)) return dieOrdersOut_('STOP: the live page does not have the Dies add-on. Patch Dies first so this update is applied on top of the current dashboard.');
  var base = dieOrdersStrip_(html), out = dieOrdersApplyPatch_(base, dieOrdersUi_());
  if (html === out) return dieOrdersOut_('OK: live page already matches Die Orders ' + DIEORDERS_CFG.VERSION + ' (' + n + ' lines) — re-patch would not change it.');
  return dieOrdersOut_('OK: live page ' + n + ' lines, ' + (base === html ? 'no Die Orders add-on yet' : 'Die Orders block will be replaced') +
    ' -> re-patched ' + out.split('\n').length + ' lines.');
}

function dieOrdersRepatchIndex() {
  var file = DriveApp.getFileById(DIEORDERS_CFG.INDEX_FILE_ID);
  var html = file.getBlob().getDataAsString('UTF-8');
  if (!dieOrdersHasSpareParts_(html)) throw new Error('The live page does not have the Spare Parts add-on, which Die Orders expects.');
  if (!dieOrdersHasDies_(html)) throw new Error('The live page does not have the Dies add-on. Patch Dies first.');
  var out = dieOrdersApplyPatch_(dieOrdersStrip_(html), dieOrdersUi_());
  if (html === out) return dieOrdersOut_('Already matches Die Orders ' + DIEORDERS_CFG.VERSION + ' — nothing changed.');
  var stamp = Utilities.formatDate(new Date(), DIEORDERS_CFG.TZ, 'yyyy-MM-dd HHmm');
  var backup = file.makeCopy(file.getName().replace(/\.html$/i, '') + ' (backup ' + stamp + ' before die orders ' + DIEORDERS_CFG.VERSION + ' re-patch).html');
  file.setContent(out);
  return dieOrdersOut_('Re-patched: ' + html.split('\n').length + ' -> ' + out.split('\n').length + ' lines. Backup file id: ' + backup.getId());
}

function dieOrdersOut_(msg) { try { Logger.log(msg); } catch (e) {} return msg; }
function dieOrdersUi_() { return HtmlService.createHtmlOutputFromFile(DIEORDERS_CFG.UI_FILE).getContent(); }
function dieOrdersJsMarker_() { return '// ===== ' + DIEORDERS_CFG.MARK + ' js ' + DIEORDERS_CFG.VERSION + ' ====='; }
function dieOrdersHasSpareParts_(html) { return html.indexOf('SPARE-PARTS-ADDON js') >= 0; }
function dieOrdersHasDies_(html) { return html.indexOf('DIES-ADDON js') >= 0; }
function dieOrdersHasVersion_(html) { return html.indexOf(dieOrdersJsMarker_()) >= 0; }

function dieOrdersStrip_(html) {
  var cssMark = '/* ' + DIEORDERS_CFG.MARK + ' css */', cssEnd = '/* end ' + DIEORDERS_CFG.MARK + ' css */';
  var a = html.indexOf(cssMark), b = html.indexOf(cssEnd);
  if (a >= 0 && b > a) html = html.slice(0, a) + html.slice(b + cssEnd.length + 1);
  var endMark = '// ===== end ' + DIEORDERS_CFG.MARK + ' =====';
  var j0 = html.indexOf('\n// ===== ' + DIEORDERS_CFG.MARK + ' js'), j1 = html.indexOf(endMark);
  if (j0 >= 0 && j1 > j0) html = html.slice(0, j0) + html.slice(j1 + endMark.length);
  return html;
}

function dieOrdersApplyPatch_(html, ui) {
  function between(s, open, close, useLast) {
    var a = s.indexOf(open); if (a < 0) return null; a += open.length;
    var b = useLast ? s.lastIndexOf(close) : s.indexOf(close, a); return b > a ? s.slice(a, b) : null;
  }
  var cssBlock = between(ui, '<style id="dieorders-css">', '</style>', false);
  var jsBlock = between(ui, '<script id="dieorders-js">', '</script>', true);
  if (cssBlock == null || jsBlock == null) throw new Error('DieOrdersUI file is missing its <style id="dieorders-css"> or <script id="dieorders-js"> block.');
  if (html.indexOf(DIEORDERS_CFG.MARK) >= 0) throw new Error('Page still has a Die Orders block — strip it first.');
  var sm = /<style[^>]*>\n?/.exec(html);
  if (!sm || html.indexOf('</style>') < sm.index) throw new Error('Live page has no <style> block — patch by hand.');
  var si = sm.index + sm[0].length;
  html = html.slice(0, si) + '/* ' + DIEORDERS_CFG.MARK + ' css */\n' + cssBlock.replace(/^\n+|\s+$/g, '') + '\n/* end ' + DIEORDERS_CFG.MARK + ' css */\n' + html.slice(si);
  var re = /\n[ \t]*init\(\);[ \t]*\r?\n/g, m, last = -1;
  while ((m = re.exec(html))) last = m.index;
  if (last < 0) throw new Error('Live page has no top-level "init();" line — patch by hand.');
  html = html.slice(0, last) + '\n' + dieOrdersJsMarker_() + '\n' + jsBlock.replace(/^\n+|\s+$/g, '') + '\n// ===== end ' + DIEORDERS_CFG.MARK + ' =====' + html.slice(last);
  return html;
}

// ---------------------------------------------------------------- auto-close hook (called from Dies.gs diesAddCopy)

/**
 * When new copy labels are printed for a die, apply the copies to the oldest
 * open order(s). Close an order once receivedQty reaches qty.
 */
function dieOrdersOnCopiesPrinted_(die, copies, who, now) {
  var n = (copies && copies.length) ? copies.length : 0;
  if (!n || !die || !die.dieNo) return { applied: 0, closed: [] };
  var ss = dieOrdersSs_();
  var sh = dieOrdersSheet_(ss);
  var all = dieOrdersRead_(ss);
  var want = dieOrdersKey_(die.dieNo);
  var open = all.filter(function (o) { return dieOrdersKey_(o.dieNo) === want && dieOrdersIsOpen_(o); });
  open.sort(function (a, b) { return String(a.orderedAt).localeCompare(String(b.orderedAt)) || String(a.id).localeCompare(String(b.id)); });
  var stamp = now || dieOrdersNow_();
  var applied = 0, closed = [];
  for (var i = 0; i < open.length && n > 0; i++) {
    var o = open[i], rem = dieOrdersRemaining_(o);
    if (rem <= 0) continue;
    var add = Math.min(n, rem);
    o.receivedQty = (Number(o.receivedQty) || 0) + add;
    n -= add;
    applied += add;
    if (dieOrdersRemaining_(o) <= 0) {
      o.status = DIEORDERS_RECEIVED;
      o.receivedAt = stamp;
      o.receivedQty = o.qty;
      closed.push(o.id);
    }
    dieOrdersWriteRow_(sh, o);
  }
  return { applied: applied, closed: closed };
}

// ---------------------------------------------------------------- sheets

function dieOrdersSs_() {
  return DIEORDERS_CFG.DATA_SHEET_ID ? SpreadsheetApp.openById(DIEORDERS_CFG.DATA_SHEET_ID) : SpreadsheetApp.getActiveSpreadsheet();
}

function dieOrdersSheet_(ss) {
  var sh = dieOrdersMakeSheet_(ss, DIEORDERS_CFG.TAB, DIEORDERS_COLS);
  dieOrdersEnsureCols_(sh, DIEORDERS_COLS);
  return sh;
}

function dieOrdersMakeSheet_(ss, name, cols) {
  var sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.getRange(1, 1, 1, cols.length).setValues([cols]).setFontWeight('bold');
    sh.setFrozenRows(1);
  } else {
    try { sh.setFrozenRows(1); } catch (e) {}
  }
  return sh;
}

function dieOrdersEnsureCols_(sh, cols) {
  var last = Math.max(1, sh.getLastColumn());
  var header = sh.getRange(1, 1, 1, last).getValues()[0].map(function (c) { return String(c || ''); });
  var add = [];
  cols.forEach(function (c) { if (header.indexOf(c) < 0) add.push(c); });
  if (!add.length) return;
  sh.getRange(1, header.length + 1, 1, add.length).setValues([add]).setFontWeight('bold');
}

function dieOrdersIdx_(header) {
  var o = {};
  header.forEach(function (c, i) { o[String(c)] = i; });
  return o;
}

function dieOrdersCell_(header, rec, col) {
  var i = dieOrdersIdx_(header)[col];
  return i == null ? '' : rec[i];
}

function dieOrdersClean_(v) { return v === null || v === undefined ? '' : String(v).replace(/[\u0000-\u001f\u007f]/g, '').trim(); }
function dieOrdersKey_(v) { return dieOrdersClean_(v).toUpperCase(); }
function dieOrdersNow_() { return Utilities.formatDate(new Date(), DIEORDERS_CFG.TZ, 'yyyy-MM-dd HH:mm'); }
function dieOrdersMe_(fallback) { var e = ''; try { e = Session.getActiveUser().getEmail(); } catch (x) {} return e || String(fallback || ''); }
function dieOrdersNewId_() { return 'DO' + Utilities.getUuid().replace(/-/g, '').slice(0, 10).toUpperCase(); }

function dieOrdersNormStatus_(s) {
  s = dieOrdersClean_(s).toLowerCase();
  if (s === DIEORDERS_RECEIVED || s === DIEORDERS_CANCELLED) return s;
  return DIEORDERS_OPEN;
}

function dieOrdersIsOpen_(o) { return dieOrdersNormStatus_(o.status) === DIEORDERS_OPEN; }
function dieOrdersRemaining_(o) {
  var qty = Number(o.qty) || 0;
  var got = Number(o.receivedQty) || 0;
  return Math.max(0, qty - got);
}
function dieOrdersOpenQtyByDie_(rows) {
  var map = {};
  (rows || []).forEach(function (o) {
    if (!dieOrdersIsOpen_(o)) return;
    var rem = dieOrdersRemaining_(o);
    if (rem <= 0) return;
    var k = dieOrdersKey_(o.dieNo);
    if (!k) return;
    map[k] = (map[k] || 0) + rem;
  });
  return map;
}

function dieOrdersPublic_(o) {
  return {
    id: o.id, dieNo: o.dieNo, vendor: o.vendor, qty: o.qty, orderNo: o.orderNo,
    orderedAt: o.orderedAt, orderedBy: o.orderedBy, expectedShip: o.expectedShip,
    status: o.status, receivedAt: o.receivedAt, receivedQty: o.receivedQty || 0,
    source: o.source, notes: o.notes, openQty: dieOrdersIsOpen_(o) ? dieOrdersRemaining_(o) : 0
  };
}

function dieOrdersFromRow_(header, rec, row) {
  return {
    id: dieOrdersClean_(dieOrdersCell_(header, rec, 'id')),
    dieNo: dieOrdersClean_(dieOrdersCell_(header, rec, 'dieNo')),
    vendor: dieOrdersClean_(dieOrdersCell_(header, rec, 'vendor')),
    qty: Number(dieOrdersCell_(header, rec, 'qty')) || 0,
    orderNo: dieOrdersClean_(dieOrdersCell_(header, rec, 'orderNo')),
    orderedAt: dieOrdersClean_(dieOrdersCell_(header, rec, 'orderedAt')),
    orderedBy: dieOrdersClean_(dieOrdersCell_(header, rec, 'orderedBy')),
    expectedShip: dieOrdersClean_(dieOrdersCell_(header, rec, 'expectedShip')),
    status: dieOrdersNormStatus_(dieOrdersCell_(header, rec, 'status')),
    receivedAt: dieOrdersClean_(dieOrdersCell_(header, rec, 'receivedAt')),
    receivedQty: Number(dieOrdersCell_(header, rec, 'receivedQty')) || 0,
    source: dieOrdersClean_(dieOrdersCell_(header, rec, 'source')),
    notes: dieOrdersClean_(dieOrdersCell_(header, rec, 'notes')),
    _row: row
  };
}

function dieOrdersToRow_(header, o) {
  var ix = dieOrdersIdx_(header);
  var row = [];
  for (var i = 0; i < header.length; i++) row[i] = '';
  function set(col, val) { if (ix[col] != null) row[ix[col]] = val == null ? '' : val; }
  set('id', o.id); set('dieNo', o.dieNo); set('vendor', o.vendor); set('qty', o.qty);
  set('orderNo', o.orderNo); set('orderedAt', o.orderedAt); set('orderedBy', o.orderedBy);
  set('expectedShip', o.expectedShip); set('status', o.status); set('receivedAt', o.receivedAt);
  set('receivedQty', o.receivedQty || 0); set('source', o.source); set('notes', o.notes);
  return row;
}

function dieOrdersRead_(ss) {
  var sh = dieOrdersSheet_(ss);
  var last = sh.getLastRow(), lastCol = Math.max(1, sh.getLastColumn());
  var header = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(function (c) { return String(c || ''); });
  var rows = [];
  if (last < 2) return rows;
  var vals = sh.getRange(2, 1, last - 1, lastCol).getValues();
  for (var r = 0; r < vals.length; r++) {
    var rec = dieOrdersFromRow_(header, vals[r], r + 2);
    if (!rec.id) continue;
    rows.push(rec);
  }
  return rows;
}

function dieOrdersById_(ss, id) {
  id = dieOrdersClean_(id);
  var rows = dieOrdersRead_(ss);
  for (var i = 0; i < rows.length; i++) if (rows[i].id === id) return rows[i];
  return null;
}

function dieOrdersAppend_(ss, o) {
  var sh = dieOrdersSheet_(ss);
  var lastCol = Math.max(DIEORDERS_COLS.length, sh.getLastColumn());
  var header = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(function (c) { return String(c || ''); });
  var row = sh.getLastRow() + 1;
  var vals = dieOrdersToRow_(header, o);
  sh.getRange(row, 1, 1, vals.length).setValues([vals]);
  o._row = row;
}

function dieOrdersWriteRow_(sh, o) {
  if (!o._row) throw new Error('Order row is missing.');
  var lastCol = Math.max(DIEORDERS_COLS.length, sh.getLastColumn());
  var header = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(function (c) { return String(c || ''); });
  var vals = dieOrdersToRow_(header, o);
  sh.getRange(o._row, 1, 1, vals.length).setValues([vals]);
}

function dieOrdersSetStatus_(id, status, opts) {
  opts = opts || {};
  var ss = dieOrdersSs_();
  var sh = dieOrdersSheet_(ss);
  var o = dieOrdersById_(ss, id);
  if (!o) throw new Error('Order not found.');
  o.status = dieOrdersNormStatus_(status);
  if (o.status === DIEORDERS_RECEIVED) {
    o.receivedAt = dieOrdersClean_(opts.receivedAt) || dieOrdersNow_();
    if (!o.receivedQty || o.receivedQty < o.qty) o.receivedQty = o.qty;
  }
  if (o.status === DIEORDERS_CANCELLED && !o.receivedAt) o.receivedAt = '';
  dieOrdersWriteRow_(sh, o);
  return { ok: true, order: dieOrdersPublic_(o) };
}

function dieOrdersMatchDie_(ss, dieNo) {
  var sh = ss.getSheetByName(DIEORDERS_CFG.DIES_TAB);
  if (!sh) return null;
  var last = sh.getLastRow(), lastCol = Math.max(1, sh.getLastColumn());
  if (last < 2) return null;
  var header = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(function (c) { return String(c || ''); });
  var ix = dieOrdersIdx_(header);
  var dieIx = ix['Die #'] != null ? ix['Die #'] : ix.dieNo;
  var idIx = ix.ID != null ? ix.ID : ix.id;
  var codeIx = ix.Code != null ? ix.Code : ix.code;
  if (dieIx == null) return null;
  var want = dieOrdersKey_(dieNo);
  var vals = sh.getRange(2, 1, last - 1, lastCol).getValues();
  for (var r = 0; r < vals.length; r++) {
    if (dieOrdersKey_(vals[r][dieIx]) === want) {
      return {
        id: idIx != null ? String(vals[r][idIx] || '') : '',
        dieNo: String(vals[r][dieIx] || ''),
        code: codeIx != null ? String(vals[r][codeIx] || '') : ''
      };
    }
  }
  return null;
}