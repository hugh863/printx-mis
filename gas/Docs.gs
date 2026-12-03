/**
 * Print X Machine Maintenance — Machine documents (add-on file) · v1
 *
 * Add this as a script file named "Docs" in the dashboard's bound Apps Script
 * project, with DocsUI.html as "DocsUI". It does not change Code.gs, Cases,
 * SpareParts, or Dies. It only adds docsList / docsGet (called from the page
 * with google.script.run) plus one-time helpers to create the tabs and patch
 * the live Drive page.
 *
 * Files are stored in the bound spreadsheet, not in Drive, so anyone who can
 * open the web app can download them without a Drive share:
 *   "Machine Docs"        – id, machine, title, fileName, mimeType, chunkCount,
 *                           addedAt, addedBy
 *   "Machine Doc Chunks"  – docId, idx, data  (base64 pieces under 45k chars)
 *
 * One-time steps (run from the editor, in this order; see DEPLOY.md):
 *   1. docsSetupSheets()   – creates the two tabs if missing. Safe to re-run.
 *                            Does not overwrite existing document rows.
 *   2. docsPreviewPatch()  – dry run against the live dashboard page.
 *   3. docsPatchIndex()    – backs up the live page, then inserts or upgrades
 *                            the Docs UI from DocsUI.html. No-op if already
 *                            this version.
 *   4. docsPreviewRepatch() / docsRepatchIndex() – force a replace even if
 *                            this version is already on the page (still backs
 *                            up first).
 */

var DOCS_CFG = {
  DOCS_TAB: 'Machine Docs',
  CHUNKS_TAB: 'Machine Doc Chunks',
  DATA_SHEET_ID: '',  // leave blank: uses the spreadsheet this script is bound to
  INDEX_FILE_ID: '1qELMYaF7kuczo1qQS93vrN0YN3KRqBDQ',
  UI_FILE: 'DocsUI',
  MARK: 'DOCS-ADDON',
  VERSION: 'v1',
  TZ: 'America/Denver',
  CHUNK: 45000
};

var DOCS_COLS = ['id', 'machine', 'title', 'fileName', 'mimeType', 'chunkCount', 'addedAt', 'addedBy'];
var DOCS_CHUNK_COLS = ['docId', 'idx', 'data'];

// ---------------------------------------------------------------- page API

/** Metadata only (no file bytes) for one machine, or every machine if machine is blank. */
function docsList(machine) {
  var rows = docsReadMeta_(docsSs_());
  var want = docsNorm_(machine);
  var out = [];
  for (var i = 0; i < rows.length; i++) {
    var d = rows[i];
    if (want && docsNorm_(d.machine) !== want) continue;
    out.push(docsPublic_(d));
  }
  return { docs: out, at: Date.now() };
}

/** Reassemble one document's base64. Throws if the id is missing or chunks are incomplete. */
function docsGet(id) {
  var rec = docsGet_(docsSs_(), id);
  return rec;
}

function docsPublic_(d) {
  return {
    id: d.id,
    machine: d.machine,
    title: d.title,
    fileName: d.fileName,
    mimeType: d.mimeType || 'application/pdf',
    chunkCount: d.chunkCount,
    addedAt: d.addedAt,
    addedBy: d.addedBy
  };
}

// ---------------------------------------------------------------- setup / patch

/** Create the Machine Docs / Machine Doc Chunks tabs if they are missing. Safe to re-run. */
function docsSetupSheets() {
  var ss = docsSs_();
  docsSheet_(ss);
  docsChunkSheet_(ss);
  return docsOut_('Docs tabs ready: "' + DOCS_CFG.DOCS_TAB + '" and "' + DOCS_CFG.CHUNKS_TAB + '".');
}

/** Dry run of docsPatchIndex: reports whether the live page can be patched, changes nothing. */
function docsPreviewPatch() {
  var html = DriveApp.getFileById(DOCS_CFG.INDEX_FILE_ID).getBlob().getDataAsString('UTF-8');
  var n = html.split('\n').length;
  if (docsHasVersion_(html)) return docsOut_('Live page already has the Docs add-on ' + DOCS_CFG.VERSION + ' (' + n + ' lines) — nothing to do.');
  if (!docsHasSpareParts_(html)) return docsOut_('STOP: the live page does not have the Spare Parts add-on, which Docs expects. Patch Spare Parts first.');
  if (!docsHasDies_(html)) return docsOut_('STOP: the live page does not have the Dies add-on. Patch Dies first so this update is applied on top of the current dashboard.');
  var base = docsStrip_(html), out = docsApplyPatch_(base, docsUi_());
  return docsOut_('OK: live page ' + n + ' lines, ' + (base === html ? 'no Docs add-on yet' : 'older Docs add-on found (will be replaced)') +
    ' -> patched ' + out.split('\n').length + ' lines.');
}

/** Back up the live page in Drive, then put the Docs UI in it (replacing any older Docs block). */
function docsPatchIndex() {
  var file = DriveApp.getFileById(DOCS_CFG.INDEX_FILE_ID);
  var html = file.getBlob().getDataAsString('UTF-8');
  if (docsHasVersion_(html)) return docsOut_('Already patched with Docs ' + DOCS_CFG.VERSION + ' — nothing changed.');
  if (!docsHasSpareParts_(html)) throw new Error('The live page does not have the Spare Parts add-on, which Docs expects.');
  if (!docsHasDies_(html)) throw new Error('The live page does not have the Dies add-on. Patch Dies first.');
  var out = docsApplyPatch_(docsStrip_(html), docsUi_());
  var stamp = Utilities.formatDate(new Date(), DOCS_CFG.TZ, 'yyyy-MM-dd HHmm');
  var backup = file.makeCopy(file.getName().replace(/\.html$/i, '') + ' (backup ' + stamp + ' before docs ' + DOCS_CFG.VERSION + ').html');
  file.setContent(out);
  return docsOut_('Patched: ' + html.split('\n').length + ' -> ' + out.split('\n').length + ' lines. Backup file id: ' + backup.getId());
}

/** Dry run of docsRepatchIndex: always shows what a replace would do, even if this version is already on the page. */
function docsPreviewRepatch() {
  var html = DriveApp.getFileById(DOCS_CFG.INDEX_FILE_ID).getBlob().getDataAsString('UTF-8');
  var n = html.split('\n').length;
  if (!docsHasSpareParts_(html)) return docsOut_('STOP: the live page does not have the Spare Parts add-on, which Docs expects. Patch Spare Parts first.');
  if (!docsHasDies_(html)) return docsOut_('STOP: the live page does not have the Dies add-on. Patch Dies first so this update is applied on top of the current dashboard.');
  var base = docsStrip_(html), out = docsApplyPatch_(base, docsUi_());
  if (html === out) return docsOut_('OK: live page already matches Docs ' + DOCS_CFG.VERSION + ' (' + n + ' lines) — re-patch would not change it.');
  return docsOut_('OK: live page ' + n + ' lines, ' + (base === html ? 'no Docs add-on yet' : 'Docs block will be replaced') +
    ' -> re-patched ' + out.split('\n').length + ' lines.');
}

/** Back up the live page, then replace any Docs block (including this version) with the current DocsUI. */
function docsRepatchIndex() {
  var file = DriveApp.getFileById(DOCS_CFG.INDEX_FILE_ID);
  var html = file.getBlob().getDataAsString('UTF-8');
  if (!docsHasSpareParts_(html)) throw new Error('The live page does not have the Spare Parts add-on, which Docs expects.');
  if (!docsHasDies_(html)) throw new Error('The live page does not have the Dies add-on. Patch Dies first.');
  var out = docsApplyPatch_(docsStrip_(html), docsUi_());
  if (html === out) return docsOut_('Already matches Docs ' + DOCS_CFG.VERSION + ' — nothing changed.');
  var stamp = Utilities.formatDate(new Date(), DOCS_CFG.TZ, 'yyyy-MM-dd HHmm');
  var backup = file.makeCopy(file.getName().replace(/\.html$/i, '') + ' (backup ' + stamp + ' before docs ' + DOCS_CFG.VERSION + ' re-patch).html');
  file.setContent(out);
  return docsOut_('Re-patched: ' + html.split('\n').length + ' -> ' + out.split('\n').length + ' lines. Backup file id: ' + backup.getId());
}

function docsOut_(msg) { try { Logger.log(msg); } catch (e) {} return msg; }
function docsUi_() { return HtmlService.createHtmlOutputFromFile(DOCS_CFG.UI_FILE).getContent(); }
function docsJsMarker_() { return '// ===== ' + DOCS_CFG.MARK + ' js ' + DOCS_CFG.VERSION + ' ====='; }
function docsHasSpareParts_(html) { return html.indexOf('SPARE-PARTS-ADDON js') >= 0; }
function docsHasDies_(html) { return html.indexOf('DIES-ADDON js') >= 0; }
function docsHasVersion_(html) { return html.indexOf(docsJsMarker_()) >= 0; }

/** Pure: remove a Docs block inserted by any version of docsApplyPatch_ (other add-ons are left alone). */
function docsStrip_(html) {
  var cssMark = '/* ' + DOCS_CFG.MARK + ' css */', cssEnd = '/* end ' + DOCS_CFG.MARK + ' css */';
  var a = html.indexOf(cssMark), b = html.indexOf(cssEnd);
  if (a >= 0 && b > a) html = html.slice(0, a) + html.slice(b + cssEnd.length + 1);
  var endMark = '// ===== end ' + DOCS_CFG.MARK + ' =====';
  var j0 = html.indexOf('\n// ===== ' + DOCS_CFG.MARK + ' js'), j1 = html.indexOf(endMark);
  if (j0 >= 0 && j1 > j0) html = html.slice(0, j0) + html.slice(j1 + endMark.length);
  return html;
}

/** Pure: insert the Docs CSS right after the page's first <style> tag and its JS just before the final init(); call. */
function docsApplyPatch_(html, ui) {
  function between(s, open, close, useLast) {
    var a = s.indexOf(open); if (a < 0) return null; a += open.length;
    var b = useLast ? s.lastIndexOf(close) : s.indexOf(close, a); return b > a ? s.slice(a, b) : null;
  }
  var cssBlock = between(ui, '<style id="docs-css">', '</style>', false);
  var jsBlock = between(ui, '<script id="docs-js">', '</script>', true);
  if (cssBlock == null || jsBlock == null) throw new Error('DocsUI file is missing its <style id="docs-css"> or <script id="docs-js"> block.');
  if (html.indexOf(DOCS_CFG.MARK) >= 0) throw new Error('Page still has a Docs block — strip it first.');
  var sm = /<style[^>]*>\n?/.exec(html);
  if (!sm || html.indexOf('</style>') < sm.index) throw new Error('Live page has no <style> block — patch by hand.');
  var si = sm.index + sm[0].length;
  html = html.slice(0, si) + '/* ' + DOCS_CFG.MARK + ' css */\n' + cssBlock.replace(/^\n+|\s+$/g, '') + '\n/* end ' + DOCS_CFG.MARK + ' css */\n' + html.slice(si);
  var re = /\n[ \t]*init\(\);[ \t]*\r?\n/g, m, last = -1;
  while ((m = re.exec(html))) last = m.index;
  if (last < 0) throw new Error('Live page has no top-level "init();" line — patch by hand.');
  html = html.slice(0, last) + '\n' + docsJsMarker_() + '\n' + jsBlock.replace(/^\n+|\s+$/g, '') + '\n// ===== end ' + DOCS_CFG.MARK + ' =====' + html.slice(last);
  return html;
}

// ---------------------------------------------------------------- sheets

function docsSs_() {
  return DOCS_CFG.DATA_SHEET_ID ? SpreadsheetApp.openById(DOCS_CFG.DATA_SHEET_ID) : SpreadsheetApp.getActiveSpreadsheet();
}

function docsSheet_(ss) { var sh = docsMakeSheet_(ss, DOCS_CFG.DOCS_TAB, DOCS_COLS); docsEnsureCols_(sh, DOCS_COLS); return sh; }
function docsChunkSheet_(ss) { var sh = docsMakeSheet_(ss, DOCS_CFG.CHUNKS_TAB, DOCS_CHUNK_COLS); docsEnsureCols_(sh, DOCS_CHUNK_COLS); return sh; }

function docsMakeSheet_(ss, name, cols) {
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

function docsEnsureCols_(sh, cols) {
  var last = Math.max(1, sh.getLastColumn());
  var header = sh.getRange(1, 1, 1, last).getValues()[0].map(function (c) { return String(c || ''); });
  var add = [];
  cols.forEach(function (c) { if (header.indexOf(c) < 0) add.push(c); });
  if (!add.length) return;
  sh.getRange(1, header.length + 1, 1, add.length).setValues([add]).setFontWeight('bold');
}

function docsIdx_(header) {
  var o = {};
  header.forEach(function (c, i) { o[String(c)] = i; });
  return o;
}

function docsCell_(header, rec, col) {
  var i = docsIdx_(header)[col];
  return i == null ? '' : rec[i];
}

function docsNorm_(m) {
  return String(m || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
}

function docsReadMeta_(ss) {
  var sh = docsSheet_(ss);
  var last = sh.getLastRow(), lastCol = Math.max(1, sh.getLastColumn());
  var header = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(function (c) { return String(c || ''); });
  var rows = [];
  if (last < 2) return rows;
  var vals = sh.getRange(2, 1, last - 1, lastCol).getValues();
  for (var r = 0; r < vals.length; r++) {
    var rec = vals[r];
    var id = String(docsCell_(header, rec, 'id') || '').trim();
    if (!id) continue;
    rows.push({
      id: id,
      machine: String(docsCell_(header, rec, 'machine') || ''),
      title: String(docsCell_(header, rec, 'title') || ''),
      fileName: String(docsCell_(header, rec, 'fileName') || ''),
      mimeType: String(docsCell_(header, rec, 'mimeType') || 'application/pdf'),
      chunkCount: Number(docsCell_(header, rec, 'chunkCount') || 0),
      addedAt: String(docsCell_(header, rec, 'addedAt') || ''),
      addedBy: String(docsCell_(header, rec, 'addedBy') || '')
    });
  }
  return rows;
}

function docsGet_(ss, id) {
  id = String(id || '').trim();
  if (!id) throw new Error('Missing document id.');
  var rows = docsReadMeta_(ss);
  var meta = null;
  for (var i = 0; i < rows.length; i++) if (rows[i].id === id) { meta = rows[i]; break; }
  if (!meta) throw new Error('Document not found.');
  var sh = docsChunkSheet_(ss);
  var last = sh.getLastRow(), lastCol = Math.max(1, sh.getLastColumn());
  if (last < 2) throw new Error('Document has no file data.');
  var header = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(function (c) { return String(c || ''); });
  var vals = sh.getRange(2, 1, last - 1, lastCol).getValues();
  var parts = [];
  for (var r = 0; r < vals.length; r++) {
    var rec = vals[r];
    if (String(docsCell_(header, rec, 'docId') || '') !== id) continue;
    parts.push({ idx: Number(docsCell_(header, rec, 'idx')), data: String(docsCell_(header, rec, 'data') || '') });
  }
  parts.sort(function (a, b) { return a.idx - b.idx; });
  if (meta.chunkCount && parts.length !== meta.chunkCount) {
    throw new Error('Document is incomplete (' + parts.length + ' of ' + meta.chunkCount + ' parts).');
  }
  if (!parts.length) throw new Error('Document has no file data.');
  var data = '';
  for (var p = 0; p < parts.length; p++) data += parts[p].data;
  var out = docsPublic_(meta);
  out.data = data;
  return out;
}