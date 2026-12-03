/**
 * Print X Machine Maintenance — Spare Parts inventory (add-on file) · v3: sections (v2: scan codes + labels)
 *
 * Add this as a script file named "SpareParts" in the dashboard's bound Apps Script
 * project (v2 replaces the v1 file of the same name). It does not change Code.gs: it only adds
 * functions the page calls with google.script.run (all prefixed "sp") plus one-time helpers.
 *
 * Storage lives in the dashboard's own bound spreadsheet (next to Runs / Issues / Config):
 *   "Spare Parts"  – one row per part (added / edited / removed from the dashboard)
 *                    v2 adds "Code" (scannable, e.g. SP-0001, unique) and "Alt Codes"
 *                    (extra codes such as a manufacturer barcode) at the END of the header.
 *                    v3 adds "Section" (Nip Rollers / Flexo Rollers / Blades & Bearings / Screws / Filters / Misc).
 *   "Parts Usage"  – log of every use / receive / count change / edit / delete / scan
 *                    v2 adds "Code" and "Via" (scan / manual / repair) at the END of the header.
 *
 * One-time steps (run from the editor, in this order):
 *   1. spMigrate()       – v1 -> v2: adds the new columns (existing rows and columns are not moved
 *                          or changed) and gives every part without a code the next SP-#### code.
 *                          Safe to re-run. (Fresh install: spSetupSheets() first, then spMigrate().)
 *   2. spPreviewPatch()  – dry run: checks the live dashboard page can be patched.
 *   3. spPatchIndex()    – backs up the live page file in Drive, then swaps the v1 add-on block
 *                          (or nothing, on an unpatched page) for the v2 UI from SparePartsUI.html.
 *                          Safe to re-run: it skips if v2 is already there.
 */

var SP_CFG = {
  PARTS_TAB: 'Spare Parts',
  USAGE_TAB: 'Parts Usage',
  DATA_SHEET_ID: '',  // leave blank: uses the spreadsheet this script is bound to
  SEED_SOURCE_ID: '1ayAz3wtYT3ARrdWb3qpdzi2CqlDeQWxT20L_Kgv2r9A',  // user's original "Spare Parts" list (seed only, read-only)
  SEED_SOURCE_TAB: 'Sheet1',
  INDEX_FILE_ID: '1qELMYaF7kuczo1qQS93vrN0YN3KRqBDQ',  // Drive file "Print X Machine Maintenance - Index.html"
  UI_FILE: 'SparePartsUI',
  MARK: 'SPARE-PARTS-ADDON',
  VERSION: 'v3',
  CODE_PREFIX: 'SP-',
  TZ: 'America/Denver'
};
var SP_PART_COLS = ['ID', 'Machine', 'Part', 'Part #', 'On Hand', 'Min Qty', 'Location', 'Notes', 'Updated', 'Updated By', 'Code', 'Alt Codes', 'Section'];
var SP_SECTIONS = ['Nip Rollers', 'Flexo Rollers', 'Blades & Bearings', 'Screws', 'Filters', 'Misc'];  // display order on the page
var SP_USAGE_COLS = ['Date', 'Time', 'Type', 'Machine', 'Issue ID', 'Issue', 'Part ID', 'Part', 'Qty', 'On Hand Before', 'On Hand After', 'By', 'Note', 'Code', 'Via'];
var SP_TEXT_COLS = ['Code', 'Alt Codes', 'Part #'];  // kept as plain text so barcodes like 012345 keep their leading zeros

// Snapshot of the user's list as of Nov 18, 2026 (used only if the source sheet can't be read at setup time).
var SP_SEED_FALLBACK = [
  ['GM Finishers', 'Flex or HS 13" Nip Roller 60D'],
  ['GM Finishers', 'Flex or HS 13" Nip Roller 90D'],
  ['GM Finishers', 'Flex or HS 13" Impression Roller'],
  ['GM Finishers', 'Flex or HS 10" Impressions Roller'],
  ['GM Finishers', 'Flex or HS Annilox Roller'],
  ['GM Finishers', 'GM Underscore Blades (SN: )'],
  ['GM Finishers', 'Flex or HS Auto-Slitter Top Blades'],
  ['GM Finishers', 'Flex or HS Auto-Slitter Under Blades'],
  ['GM Finishers', 'Flex or HS Replacement Nip Arms'],
  ['GM Finishers', 'Mini Replacement Nip Arms'],
  ['GM Finishers', 'Mini 13" Nip Roller 60D'],
  ['GM Finishers', 'Mini 13" Impression Roller'],
  ['GM Finishers', 'Mini 13" Annilox Roller'],
  ['GM Finishers', '9mm Screws'],
  ['Slitter', 'Circle Replacement Blades'],
  ['JetFx', 'Fan filters']
];
var SP_GROUPS = { gmfinishers: 'GM Finishers', poucher: 'Poucher', slitter: 'Slitter', jetfx: 'JetFx' };

// ---------------------------------------------------------------- page API

/** Everything the Spare Parts UI needs. */
function spList() {
  var ss = spSs_(), rp = spReadParts_(ss);
  return {
    parts: rp.parts,
    usage: spReadUsage_(ss, 100),
    nextCode: spNextCode_(rp.parts),
    me: spMe_(''),
    at: Date.now()
  };
}

/** Add (no id) or edit (with id) a part. Returns spList(). */
function spSavePart(p, by) {
  p = p || {};
  var name = String(p.part || '').trim();
  if (!name) throw new Error('Part name is required.');
  var onHand = spNum_(p.onHand), minQty = spNum_(p.minQty);
  if (onHand != null && onHand < 0) throw new Error('On hand can\'t be negative.');
  if (minQty != null && minQty < 0) throw new Error('Min qty can\'t be negative.');
  return spLocked_(function () {
    var ss = spSs_(), who = spMe_(by), now = spNow_();
    var sh = spPartsSheet_(ss);
    var rp = spReadParts_(ss), cur = p.id ? rp.byId[p.id] : null;
    if (p.id && !cur) throw new Error('That part no longer exists — it may have been removed. Reload and try again.');
    var code = spCleanCode_(p.code), alts = spSplitCodes_(p.altCodes);
    if (!code) code = (cur && cur.code) || spNextCode_(rp.parts);
    var selfId = cur ? cur.id : null, seen = {};
    [code].concat(alts).forEach(function (c) {
      var k = spCodeKey_(c);
      if (seen[k]) throw new Error('Code ' + c + ' is listed twice.');
      seen[k] = 1;
      var owner = spCodeOwner_(rp.parts, c, selfId);
      if (owner) throw new Error('Code ' + c + ' is already used by "' + owner.part + '".');
    });
    var rec = {
      id: cur ? cur.id : 'P' + Utilities.getUuid().replace(/-/g, '').slice(0, 8).toUpperCase(),
      machine: String(p.machine || '').trim(), part: name, partNo: String(p.partNo || '').trim(),
      onHand: onHand, minQty: minQty, location: String(p.location || '').trim(), notes: String(p.notes || '').trim(),
      updated: now.stamp, updatedBy: who, code: code, altCodes: alts,
      section: p.section == null && cur ? cur.section : String(p.section || '').trim()
    };
    var row = spPartRow_(rp.header, rec);
    if (cur) sh.getRange(cur._row, 1, 1, row.length).setValues([row]);
    else sh.appendRow(row);
    spNoteCode_(code);
    var via = p.via === 'scan' ? 'scan' : 'manual';
    if (!cur) spLog_(ss, now, 'add', rec, '', null, null, rec.onHand, who, 'Part added' + (via === 'scan' ? ' from an unknown scanned code' : ''), via);
    else if (cur.onHand !== rec.onHand) spLog_(ss, now, 'edit', rec, '', null, cur.onHand, rec.onHand, who, 'On hand changed in Edit part', via);
    return spList();
  });
}

/** Remove a part. Returns spList(). */
function spDeletePart(id, by) {
  return spLocked_(function () {
    var ss = spSs_(), rp = spReadParts_(ss), cur = rp.byId[id];
    if (!cur) throw new Error('That part no longer exists.');
    spPartsSheet_(ss).deleteRow(cur._row);
    spLog_(ss, spNow_(), 'delete', cur, '', null, cur.onHand, null, spMe_(by), 'Part removed from inventory', 'manual');
    return spList();
  });
}

/**
 * Receive / set count / use one part.
 * type: 'receive' (add qty), 'set' (count = qty), 'use' (subtract qty).
 * opts: {note, by, issue:{id,title,machine}, confirmShort, via:'scan'|'manual'}
 * Returns {ok, warnings, before, after, data:spList()} (or {needConfirm, shortages} for a short 'use').
 */
function spAdjust(id, type, qty, opts) {
  opts = opts || {};
  if (type === 'use') {
    var r = spUseParts(opts.issue || null, [{ id: id, qty: qty, note: opts.note, via: opts.via }], !!opts.confirmShort, opts.by);
    if (r.ok && r.results && r.results[0]) { r.before = r.results[0].before; r.after = r.results[0].after; }
    return r;
  }
  qty = spNum_(qty);
  if (qty == null || qty < 0) throw new Error('Enter a quantity of 0 or more.');
  if (type === 'receive' && !(qty > 0)) throw new Error('Enter how many were received.');
  return spLocked_(function () {
    var ss = spSs_(), rp = spReadParts_(ss), cur = rp.byId[id], who = spMe_(opts.by), now = spNow_();
    if (!cur) throw new Error('That part no longer exists.');
    var before = cur.onHand, after;
    if (type === 'receive') after = (before || 0) + qty;
    else if (type === 'set') after = qty;
    else throw new Error('Unknown adjustment: ' + type);
    spWriteOnHand_(ss, rp, cur, after, now, who);
    spLog_(ss, now, type, cur, qty, opts.issue || null, before, after, who, String(opts.note || '').trim(), opts.via === 'scan' ? 'scan' : 'manual');
    return { ok: true, warnings: [], before: before, after: after, data: spList() };
  });
}

/**
 * Deduct parts used on a repair. items: [{id, qty, note}].
 * If any item would take On Hand below 0 and confirmShort is false, nothing is changed and
 * {needConfirm:true, shortages:[...]} comes back so the page can ask first.
 * Parts with no On Hand count yet are logged but their count is left blank.
 */
function spUseParts(issue, items, confirmShort, by) {
  items = (items || []).filter(function (x) { return x && x.id && spNum_(x.qty) > 0; });
  if (!items.length) throw new Error('Pick at least one part and a quantity above 0.');
  return spLocked_(function () {
    var ss = spSs_(), rp = spReadParts_(ss), who = spMe_(by), now = spNow_();
    var need = {}, shortages = [], missing = [];
    items.forEach(function (x) { need[x.id] = (need[x.id] || 0) + spNum_(x.qty); });
    Object.keys(need).forEach(function (pid) {
      var c = rp.byId[pid];
      if (!c) { missing.push(pid); return; }
      if (c.onHand != null && need[pid] > c.onHand) shortages.push({ id: pid, part: c.part, onHand: c.onHand, qty: need[pid] });
    });
    if (missing.length) throw new Error('Some parts no longer exist (' + missing.join(', ') + '). Reload and try again.');
    if (shortages.length && !confirmShort) return { ok: false, needConfirm: true, shortages: shortages };
    var warnings = [], results = [];
    items.forEach(function (x) {
      var c = rp.byId[x.id], q = spNum_(x.qty), before = c.onHand, after = before, note = String(x.note || '').trim();
      if (before == null) {
        warnings.push(c.part + ': no on-hand count set, so nothing was deducted (usage still logged).');
        note = (note ? note + ' · ' : '') + 'No count on file';
      } else {
        after = Math.max(0, before - q);
        if (before - q < 0) {
          warnings.push(c.part + ': used ' + q + ' but only ' + before + ' on hand — count set to 0.');
          note = (note ? note + ' · ' : '') + 'Short by ' + (q - before) + ' (count set to 0)';
        }
        spWriteOnHand_(ss, rp, c, after, now, who);
        c.onHand = after;
      }
      spLog_(ss, now, 'use', c, q, issue, before, after, who, note, x.via === 'scan' ? 'scan' : (issue && issue.id ? 'repair' : 'manual'));
      results.push({ id: c.id, before: before, after: after });
    });
    return { ok: true, warnings: warnings, results: results, data: spList() };
  });
}

/**
 * Scanner entry point: find the part by Code / Alt Codes and optionally act on it in one call.
 * type: '' (look up only), 'use', 'receive'. opts as spAdjust (via is forced to 'scan').
 * Returns {found:false, code} for an unknown code, else {found:true, part, ...spAdjust result}.
 */
function spScan(code, type, qty, opts) {
  var c = spCleanCode_(code);
  if (!c) throw new Error('Nothing was scanned.');
  var p = spFindByCode_(spReadParts_(spSs_()).parts, c);
  if (!p) return { found: false, code: c };
  if (!type) return { found: true, part: spPublic_(p) };
  if (type !== 'use' && type !== 'receive') throw new Error('Scan action must be use or receive.');
  opts = opts || {}; opts.via = 'scan';
  var r = spAdjust(p.id, type, qty == null || qty === '' ? 1 : qty, opts);
  r.found = true;
  r.part = spPublic_((r.data ? r.data.parts : []).filter(function (x) { return x.id === p.id; })[0] || p);
  return r;
}

/** Attach an extra code (e.g. a manufacturer barcode that was just scanned) to an existing part. Returns spList(). */
function spAddAltCode(id, code, by) {
  var c = spCleanCode_(code);
  if (!c) throw new Error('No code to add.');
  return spLocked_(function () {
    var ss = spSs_(), rp = spReadParts_(ss), cur = rp.byId[id], who = spMe_(by), now = spNow_();
    if (!cur) throw new Error('That part no longer exists.');
    var owner = spCodeOwner_(rp.parts, c, null);
    if (owner && owner.id === id) return spList();
    if (owner) throw new Error('Code ' + c + ' is already used by "' + owner.part + '".');
    var ix = spIdx_(rp.header), sh = spPartsSheet_(ss);
    sh.getRange(cur._row, ix['alt codes'] + 1).setValue(cur.altCodes.concat([c]).join(', '));
    sh.getRange(cur._row, ix['updated'] + 1).setValue(now.stamp);
    sh.getRange(cur._row, ix['updated by'] + 1).setValue(who);
    spLog_(ss, now, 'code', cur, '', null, cur.onHand, cur.onHand, who, 'Scanned code ' + c + ' added to this part', 'scan');
    return spList();
  });
}

// ---------------------------------------------------------------- one-time setup (run from the editor)

/**
 * v1 -> v2 migration. Run once from the editor (safe to re-run):
 *  - adds the missing columns Code / Alt Codes (Spare Parts) and Code / Via (Parts Usage) at the end
 *    of each header — existing columns and rows are not moved, rewritten or deleted;
 *  - sets Code / Alt Codes / Part # to plain-text format;
 *  - gives every part with a blank Code the next free SP-#### code, in sheet order.
 */
function spMigrate() {
  return spOut_(spLocked_(function () {
    var ss = spSs_();
    var ps = ss.getSheetByName(SP_CFG.PARTS_TAB), us = ss.getSheetByName(SP_CFG.USAGE_TAB);
    if (!ps) return 'No "' + SP_CFG.PARTS_TAB + '" tab yet — run spSetupSheets() first.';
    var rowsBefore = ps.getLastRow();
    var addedP = spEnsureCols_(ps, SP_PART_COLS), addedU = us ? spEnsureCols_(us, SP_USAGE_COLS) : [];
    var rp = spReadParts_(ss), ix = spIdx_(rp.header), used = 0, assigned = [];
    rp.parts.forEach(function (p) {
      if (p.code) { used++; return; }
      var code = spNextCode_(rp.parts);
      ps.getRange(p._row, ix['code'] + 1).setValue(code);
      p.code = code; spNoteCode_(code); assigned.push(p.part + ' = ' + code);
    });
    if (ps.getLastRow() !== rowsBefore) throw new Error('Row count changed during migration — stop and check the sheet.');
    return 'Migrated. Columns added: ' + (addedP.concat(addedU).join(', ') || 'none (already there)') + '. ' +
      rp.parts.length + ' parts; ' + used + ' already had codes; ' + assigned.length + ' codes assigned' +
      (assigned.length ? ': ' + assigned.join('; ') : '') + '.';
  }));
}

/** Create the two tabs and seed "Spare Parts" once from the user's original list. Safe to re-run. */
function spSetupSheets() {
  var ss = spSs_();
  var sh = spPartsSheet_(ss);
  spUsageSheet_(ss);
  var existing = spReadParts_(ss).parts.length;
  if (existing) return spOut_('Spare Parts tab already has ' + existing + ' parts — not re-seeding.');
  var src = 'source sheet', seed;
  try {
    var vals = SpreadsheetApp.openById(SP_CFG.SEED_SOURCE_ID).getSheetByName(SP_CFG.SEED_SOURCE_TAB).getRange('A:A').getValues();
    seed = spParseSeed_(vals.map(function (r) { return r[0]; }));
  } catch (e) {
    src = 'built-in snapshot (couldn\'t read source: ' + e + ')';
    seed = SP_SEED_FALLBACK.map(function (r) { return { group: r[0], part: r[1], machine: spMachinesFor_(r[0], r[1]) }; });
  }
  var now = spNow_(), who = spMe_('');
  var rows = seed.map(function (s, i) {
    return spPartRow_(SP_PART_COLS, {
      id: 'P' + ('000' + (i + 1)).slice(-3), machine: s.machine, part: s.part, partNo: '', onHand: null, minQty: null,
      location: '', notes: '', updated: now.stamp, updatedBy: who, code: SP_CFG.CODE_PREFIX + ('0000' + (i + 1)).slice(-4), altCodes: []
    });
  });
  spTextFormat_(sh);
  if (rows.length) sh.getRange(2, 1, rows.length, SP_PART_COLS.length).setValues(rows);
  if (rows.length) spNoteCode_(SP_CFG.CODE_PREFIX + ('0000' + rows.length).slice(-4));
  sh.getRange(1, 5, Math.max(rows.length + 200, 300), 2).setNumberFormat('0.##');  // On Hand / Min Qty as numbers
  return spOut_('Seeded ' + rows.length + ' parts from the ' + src + '.');
}

/** Dry run of spPatchIndex: reports whether the live page can be patched, changes nothing. */
function spPreviewPatch() {
  var html = DriveApp.getFileById(SP_CFG.INDEX_FILE_ID).getBlob().getDataAsString('UTF-8');
  var n = html.split('\n').length;
  if (spHasVersion_(html)) return spOut_('Live page already has the Spare Parts add-on ' + SP_CFG.VERSION + ' (' + n + ' lines) — nothing to do.');
  var inPlace = spReplaceInPlace_(html, spUi_());
  if (inPlace) return spOut_('OK: live page ' + n + ' lines, older add-on found (replaced in place, same position) -> patched ' + inPlace.split('\n').length + ' lines.');
  var base = spStripAddon_(html), out = spApplyPatch_(base, spUi_());
  var was = base === html ? 'no add-on yet' : 'old add-on found (' + (n - base.split('\n').length) + ' lines will be replaced)';
  return spOut_('OK: live page ' + n + ' lines, ' + was + ' -> patched ' + out.split('\n').length + ' lines.');
}

/** Back up the live page in Drive, then put the v2 Spare Parts UI in it (replacing any older add-on block). */
function spPatchIndex() {
  var file = DriveApp.getFileById(SP_CFG.INDEX_FILE_ID);
  var html = file.getBlob().getDataAsString('UTF-8');
  if (spHasVersion_(html)) return spOut_('Already patched with ' + SP_CFG.VERSION + ' — nothing changed.');
  var out = spReplaceInPlace_(html, spUi_()) || spApplyPatch_(spStripAddon_(html), spUi_());
  var stamp = Utilities.formatDate(new Date(), SP_CFG.TZ, 'yyyy-MM-dd HHmm');
  var backup = file.makeCopy(file.getName().replace(/\.html$/i, '') + ' (backup ' + stamp + ' before spare parts ' + SP_CFG.VERSION + ').html');
  file.setContent(out);
  return spOut_('Patched: ' + html.split('\n').length + ' -> ' + out.split('\n').length + ' lines. Backup file id: ' + backup.getId());
}

/** Show a one-time step's result in the editor's Execution log (the editor doesn't display return values). */
function spOut_(msg) { try { Logger.log(msg); } catch (e) {} return msg; }

function spUi_() { return HtmlService.createHtmlOutputFromFile(SP_CFG.UI_FILE).getContent(); }

function spJsMarker_() { return '// ===== ' + SP_CFG.MARK + ' js ' + SP_CFG.VERSION + ' ====='; }
function spHasVersion_(html) { return html.indexOf(spJsMarker_()) >= 0; }

/** Pure: remove an add-on block inserted by any version of spApplyPatch_ (gives back the original page). */
function spStripAddon_(html) {
  var cssMark = '/* ' + SP_CFG.MARK + ' css */';
  var a = html.indexOf(cssMark);
  if (a >= 0) { var b = html.indexOf('</style>', a); if (b > a) html = html.slice(0, a) + html.slice(b); }
  var endMark = '// ===== end ' + SP_CFG.MARK + ' =====';
  var j0 = html.indexOf('\n// ===== ' + SP_CFG.MARK + ' js'), j1 = html.indexOf(endMark);
  if (j0 >= 0 && j1 > j0) html = html.slice(0, j0) + html.slice(j1 + endMark.length);
  return html;
}

/** Pure (v3): swap an existing add-on's CSS and JS blocks for the new ones IN PLACE, so the add-ons
 *  inserted after it (Dies, Cases, Docs, Die Orders) keep their order. Returns null when there's no old block. */
function spReplaceInPlace_(html, ui) {
  var cssMark = '/* ' + SP_CFG.MARK + ' css */\n', endMark = '// ===== end ' + SP_CFG.MARK + ' =====';
  var a = html.indexOf(cssMark), b = a >= 0 ? html.indexOf('</style>', a) : -1;
  var j0 = html.indexOf('\n// ===== ' + SP_CFG.MARK + ' js'), j1 = html.indexOf(endMark);
  if (a < 0 || b < 0 || j0 < 0 || j1 < j0 || b > j0) return null;
  var cssO = '<style id="sp-css">', jsO = '<script id="sp-js">';
  var ca = ui.indexOf(cssO), ja = ui.indexOf(jsO);
  if (ca < 0 || ja < 0) throw new Error('SparePartsUI file is missing its <style id="sp-css"> or <script id="sp-js"> block.');
  var css = ui.slice(ca + cssO.length, ui.indexOf('</style>', ca)).replace(/^\n+|\s+$/g, '');
  var js = ui.slice(ja + jsO.length, ui.lastIndexOf('</script>')).replace(/^\n+|\s+$/g, '');
  return html.slice(0, a) + cssMark + css + '\n' + html.slice(b, j0) + '\n' + spJsMarker_() + '\n' + js + '\n' + html.slice(j1);
}

/** Pure: insert the add-on CSS before the page's first </style> and its JS just before the final init(); call. */
function spApplyPatch_(html, ui) {
  function between(s, open, close, useLast) {
    var a = s.indexOf(open); if (a < 0) return null; a += open.length;
    var b = useLast ? s.lastIndexOf(close) : s.indexOf(close, a); return b > a ? s.slice(a, b) : null;
  }
  var cssBlock = between(ui, '<style id="sp-css">', '</style>', false);
  var jsBlock = between(ui, '<script id="sp-js">', '</script>', true);
  if (cssBlock == null || jsBlock == null) throw new Error('SparePartsUI file is missing its <style id="sp-css"> or <script id="sp-js"> block.');
  if (html.indexOf(SP_CFG.MARK) >= 0) throw new Error('Page still has an add-on block — strip it first.');
  var si = html.indexOf('</style>');
  if (si < 0) throw new Error('Live page has no </style> — patch by hand.');
  html = html.slice(0, si) + '/* ' + SP_CFG.MARK + ' css */\n' + cssBlock.replace(/^\n+|\s+$/g, '') + '\n' + html.slice(si);
  var re = /\n[ \t]*init\(\);[ \t]*\r?\n/g, m, last = -1;
  while ((m = re.exec(html))) last = m.index;
  if (last < 0) throw new Error('Live page has no top-level "init();" line — patch by hand.');
  html = html.slice(0, last) + '\n' + spJsMarker_() + '\n' + jsBlock.replace(/^\n+|\s+$/g, '') + '\n// ===== end ' + SP_CFG.MARK + ' =====' + html.slice(last);
  return html;
}

// ---------------------------------------------------------------- helpers

function spSs_() {
  var ss = SP_CFG.DATA_SHEET_ID ? SpreadsheetApp.openById(SP_CFG.DATA_SHEET_ID) : SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('Spare Parts: no bound spreadsheet — set SP_CFG.DATA_SHEET_ID.');
  return ss;
}

/** The parts tab, with any missing v2 columns added at the end (so a forgotten spMigrate never drops codes). */
function spPartsSheet_(ss) { var sh = spSheet_(ss, SP_CFG.PARTS_TAB, SP_PART_COLS); spEnsureCols_(sh, SP_PART_COLS); return sh; }
function spUsageSheet_(ss) { var sh = spSheet_(ss, SP_CFG.USAGE_TAB, SP_USAGE_COLS); spEnsureCols_(sh, SP_USAGE_COLS); return sh; }

/** Append any of cols missing from row 1 after the last header cell. Never moves or rewrites existing cells. */
function spEnsureCols_(sh, cols) {
  var lastCol = Math.max(1, sh.getLastColumn());
  var header = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(function (v) { return String(v).trim().toLowerCase(); });
  while (lastCol > 1 && !header[lastCol - 1]) lastCol--;
  var added = [];
  cols.forEach(function (c) {
    if (header.indexOf(c.toLowerCase()) >= 0) return;
    lastCol++;
    sh.getRange(1, lastCol).setValue(c).setFontWeight('bold');
    header[lastCol - 1] = c.toLowerCase();
    added.push(sh.getName() + '!' + c);
  });
  if (added.length && sh.getName() === SP_CFG.PARTS_TAB) spTextFormat_(sh);
  return added;
}

function spTextFormat_(sh) {
  var lastCol = Math.max(1, sh.getLastColumn());
  var header = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(function (v) { return String(v).trim().toLowerCase(); });
  var rows = Math.max(sh.getMaxRows(), 2);
  SP_TEXT_COLS.forEach(function (c) { var i = header.indexOf(c.toLowerCase()); if (i >= 0) sh.getRange(1, i + 1, rows, 1).setNumberFormat('@'); });
}

function spSheet_(ss, name, cols) {
  var sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.getRange(1, 1, 1, cols.length).setValues([cols]).setFontWeight('bold');
    sh.setFrozenRows(1);
  } else if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, cols.length).setValues([cols]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  return sh;
}

function spNum_(v) {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') return isFinite(v) ? v : null;
  var s = String(v).replace(/,/g, '').trim();
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : null;
}

function spIdx_(header) {
  var ix = {};
  header.forEach(function (hd, i) { ix[String(hd).trim().toLowerCase()] = i; });
  return ix;
}

function spReadParts_(ss) {
  var sh = spPartsSheet_(ss);
  var vals = sh.getDataRange().getValues();
  var header = (vals[0] || SP_PART_COLS).map(String), ix = spIdx_(header);
  var g = function (r, k) { var i = ix[k.toLowerCase()]; return i == null ? '' : r[i]; };
  var parts = [], byId = {};
  for (var i = 1; i < vals.length; i++) {
    var r = vals[i], name = String(g(r, 'Part') || '').trim();
    if (!name) continue;
    var p = {
      id: String(g(r, 'ID') || '').trim() || ('row' + (i + 1)), machine: String(g(r, 'Machine') || '').trim(), part: name,
      partNo: String(g(r, 'Part #') || '').trim(), onHand: spNum_(g(r, 'On Hand')), minQty: spNum_(g(r, 'Min Qty')),
      location: String(g(r, 'Location') || '').trim(), notes: String(g(r, 'Notes') || '').trim(),
      updated: g(r, 'Updated') instanceof Date ? Utilities.formatDate(g(r, 'Updated'), SP_CFG.TZ, 'yyyy-MM-dd HH:mm') : String(g(r, 'Updated') || ''),
      updatedBy: String(g(r, 'Updated By') || ''), code: spCleanCode_(g(r, 'Code')), altCodes: spSplitCodes_(g(r, 'Alt Codes')),
      section: String(g(r, 'Section') || '').trim(), _row: i + 1
    };
    p.low = p.onHand != null && p.minQty != null && p.onHand <= p.minQty;
    parts.push(p); byId[p.id] = p;
  }
  return { parts: parts, byId: byId, header: header };
}

function spPartRow_(header, rec) {
  var map = { 'id': rec.id, 'machine': rec.machine, 'part': rec.part, 'part #': rec.partNo,
    'on hand': rec.onHand == null ? '' : rec.onHand, 'min qty': rec.minQty == null ? '' : rec.minQty,
    'location': rec.location, 'notes': rec.notes, 'updated': rec.updated, 'updated by': rec.updatedBy,
    'code': rec.code || '', 'alt codes': (rec.altCodes || []).join(', '), 'section': rec.section || '' };
  return header.map(function (hd) { var k = String(hd).trim().toLowerCase(); return k in map ? map[k] : ''; });
}

function spWriteOnHand_(ss, rp, cur, after, now, who) {
  var sh = spPartsSheet_(ss), ix = spIdx_(rp.header);
  var set = function (k, v) { if (ix[k] != null) sh.getRange(cur._row, ix[k] + 1).setValue(v); };
  set('on hand', after == null ? '' : after); set('updated', now.stamp); set('updated by', who);
}

function spReadUsage_(ss, limit) {
  var sh = spUsageSheet_(ss);
  var last = sh.getLastRow();
  if (last < 2) return [];
  var start = Math.max(2, last - limit + 1);
  var header = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0], ix = spIdx_(header);
  var vals = sh.getRange(start, 1, last - start + 1, header.length).getValues();
  var g = function (r, k) { var i = ix[k.toLowerCase()]; var v = i == null ? '' : r[i]; return v instanceof Date ? Utilities.formatDate(v, SP_CFG.TZ, k === 'Date' ? 'yyyy-MM-dd' : 'yyyy-MM-dd HH:mm') : v; };
  return vals.map(function (r) {
    return { date: String(g(r, 'Date')), time: String(g(r, 'Time')), type: String(g(r, 'Type')), machine: String(g(r, 'Machine')),
      issueId: String(g(r, 'Issue ID')), issue: String(g(r, 'Issue')), partId: String(g(r, 'Part ID')), part: String(g(r, 'Part')),
      qty: spNum_(g(r, 'Qty')), before: spNum_(g(r, 'On Hand Before')), after: spNum_(g(r, 'On Hand After')),
      by: String(g(r, 'By')), note: String(g(r, 'Note')), code: String(g(r, 'Code')), via: String(g(r, 'Via')) };
  }).reverse();
}

function spLog_(ss, now, type, part, qty, issue, before, after, who, note, via) {
  var sh = spUsageSheet_(ss);
  var header = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
  var map = { 'date': now.date, 'time': now.stamp, 'type': type, 'machine': (issue && issue.machine) || part.machine || '',
    'issue id': (issue && issue.id) || '', 'issue': (issue && issue.title) || '', 'part id': part.id, 'part': part.part,
    'qty': qty === '' || qty == null ? '' : qty, 'on hand before': before == null ? '' : before, 'on hand after': after == null ? '' : after,
    'by': who, 'note': note || '', 'code': part.code || '', 'via': via || '' };
  sh.appendRow(header.map(function (hd) { var k = String(hd).trim().toLowerCase(); return k in map ? map[k] : ''; }));
}

function spNow_() {
  var d = new Date();
  return { date: Utilities.formatDate(d, SP_CFG.TZ, 'yyyy-MM-dd'), stamp: Utilities.formatDate(d, SP_CFG.TZ, 'yyyy-MM-dd HH:mm') };
}

function spMe_(fallback) {
  var e = '';
  try { e = Session.getActiveUser().getEmail(); } catch (x) {}
  return e || String(fallback || '');
}

function spLocked_(fn) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { return fn(); } finally { lock.releaseLock(); }
}

/** Column A of the original list -> [{group, part, machine}] (group headers become the Machine). */
function spParseSeed_(colA) {
  var group = '', out = [];
  colA.forEach(function (v) {
    var s = String(v == null ? '' : v).trim();
    if (!s) return;
    var g = SP_GROUPS[s.toLowerCase().replace(/[^a-z0-9]/g, '')];
    if (g) { group = g; return; }
    out.push({ group: group, part: s, machine: spMachinesFor_(group, s) });
  });
  return out;
}

/** GM Finishers items map to the GM machines their name names; other groups map to themselves. */
function spMachinesFor_(group, name) {
  if (group === 'GM Finishers') {
    var n = String(name).toLowerCase();
    if (/^flex or hs\b/.test(n)) return 'GM Flex, GM HS';
    if (/^mini\b/.test(n)) return 'GM Mini';
    return 'GM Flex, GM HS, GM Mini';
  }
  return group || '';
}

// ---------------------------------------------------------------- codes

/** Trim a scanned / typed code and drop control characters some scanners add (prefix/suffix, CR, tab). */
function spCleanCode_(v) {
  if (v === null || v === undefined) return '';
  return String(v).replace(/[\u0000-\u001f\u007f]/g, '').trim();
}
function spCodeKey_(v) { return spCleanCode_(v).toUpperCase(); }
function spSplitCodes_(v) {
  var seen = {}, out = [];
  String(v == null ? '' : v).split(/[,;\n]+/).forEach(function (s) {
    var c = spCleanCode_(s), k = c.toUpperCase();
    if (c && !seen[k]) { seen[k] = 1; out.push(c); }
  });
  return out;
}
/** The part (other than exceptId) whose Code or Alt Codes already include code, if any. */
function spCodeOwner_(parts, code, exceptId) {
  var k = spCodeKey_(code);
  if (!k) return null;
  for (var i = 0; i < parts.length; i++) {
    var p = parts[i];
    if (exceptId && p.id === exceptId) continue;
    if (spCodeKey_(p.code) === k) return p;
    for (var j = 0; j < (p.altCodes || []).length; j++) if (spCodeKey_(p.altCodes[j]) === k) return p;
  }
  return null;
}
function spFindByCode_(parts, code) { return spCodeOwner_(parts, code, null); }
/**
 * Next SP-#### code: one above the highest SP-number in use as a Code or Alt Code, and above the highest
 * ever issued (kept in Script Properties), so a removed part's code — and its printed label — is never reused.
 */
function spNextCode_(parts) {
  var max = spCodeNum_(spProp_('SP_LAST_CODE')) || 0, re = spCodeRe_();
  parts.forEach(function (p) {
    [p.code].concat(p.altCodes || []).forEach(function (c) { var m = re.exec(spCleanCode_(c)); if (m) max = Math.max(max, Number(m[1])); });
  });
  return SP_CFG.CODE_PREFIX + ('0000' + (max + 1)).slice(-Math.max(4, String(max + 1).length));
}
function spPublic_(p) { var o = {}; Object.keys(p).forEach(function (k) { if (k !== '_row') o[k] = p[k]; }); return o; }
function spCodeRe_() { return new RegExp('^' + SP_CFG.CODE_PREFIX.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&') + '(\\d+)$', 'i'); }
function spCodeNum_(c) { var m = spCodeRe_().exec(spCleanCode_(c)); return m ? Number(m[1]) : null; }
/** Remember the highest SP-number handed out (only ever goes up). */
function spNoteCode_(code) {
  var n = spCodeNum_(code);
  if (n == null || n <= (spCodeNum_(spProp_('SP_LAST_CODE')) || 0)) return;
  try { PropertiesService.getScriptProperties().setProperty('SP_LAST_CODE', SP_CFG.CODE_PREFIX + n); } catch (e) {}
}
function spProp_(k) { try { return PropertiesService.getScriptProperties().getProperty(k) || ''; } catch (e) { return ''; } }