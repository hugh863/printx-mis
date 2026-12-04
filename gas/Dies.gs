/**
 * Print X Machine Maintenance — Dies inventory (add-on file, separate from Spare Parts)
 *
 * Add this as a NEW script file named "Dies" in the dashboard's bound Apps Script project.
 * It does not change Code.gs or the SpareParts file: it only adds functions the page calls with
 * google.script.run (all prefixed "dies") plus one-time helpers.
 *
 * Storage, in the dashboard's own bound spreadsheet:
 *   "Dies"        – one row per label die (Code + Alt Codes for looking the die up, Die #, Size, Qty
 *                   (In Stock: copies with status In), # Around, # Across, Manufacturer, Type, Location, Notes;
 *                   Status / Checked Out To / By / At are leftover v2 summary cells, not used)
 *   "Die Copies"  – (v3) one row per physical copy: code DIE-<die#>-<n>, status In (= In Stock) / Out (= In Use) / Retired,
 *                   first / last scanned, last machine (optional, from the scan bar)
 *   "Die Log"     – every scan in / scan out / add copy / add / edit / remove / code / import / retire / usage
 *   "Die Lives" / "Die Usage" – completed lives and footage / run-hour entries
 * Die numbers and sizes come from the LABELS section of the Production Schedule "LEGEND" tab
 * (read-only; that sheet is never written to). # Across is filled from the Legend's "6K Across"
 * column. # Around is set to 1 when the second number in Size is >= 8 (inches; mm is converted),
 * and left blank otherwise. Manufacturer and Type are dropdowns from DIES_CFG.MFR_TYPES.
 *
 * One-time steps (run from the editor, in this order):
 *   New install: diesSetup() – creates the tabs and imports the Legend's label dies ONCE. Safe to re-run.
 *   v2 -> v3:    diesMigrateV3() – Qty = copies currently In (0 until a copy is scanned in), creates
 *                "Die Copies", fills blank Across from the Legend and blank Around from the size rule,
 *                reports (does not delete) any leftover v2 checkout rows. Safe to re-run.
 *   v3 -> v3.1:  no sheet migration. Replace Dies / DiesUI, then diesPreviewPatch() / diesPatchIndex()
 *                to put the updated Dies block on the live page (centered columns; no per-row Labels button).
 *   v3.1 -> v3.2: no sheet migration. In Use / In Stock are computed from Die Copies (Qty stays In Stock).
 *                Replace Dies / DiesUI, then diesPreviewPatch() / diesPatchIndex().
 *   v3.2 -> v3.3: no sheet migration. CSS only: data columns use ~2/3 of the Dies table; spacer before Edit gets the rest.
 *                Replace Dies / DiesUI, then diesPreviewPatch() / diesPatchIndex().
 *   v3.3 -> v3.4: no sheet migration. Bulk Print labels makes all new copies in one server call (diesAddCopiesBulk) and
 *                the label window opens right away; ticking a row no longer jumps the page to the top.
 *                Replace Dies / DiesUI, then diesPreviewPatch() / diesPatchIndex().
 *   Die Orders: Dies.gs also calls dieOrdersOnCopiesPrinted_ after diesAddCopy when DieOrders.gs is in the project.
 *                That hook auto-receives open die orders; the page UI is a separate DieOrders add-on (do not bump this VERSION).
 *   then         diesPreviewPatch() – dry run: checks the live dashboard page can be patched (replaces an older Dies block).
 *                diesPatchIndex()   – backs up the live page file in Drive, then puts this version's Dies UI in it.
 *                                     Safe to re-run: it skips if this version is already there.
 * The page needs the Spare Parts add-on (v2) already on it: Dies reuses its QR / barcode / beep helpers.
 */

var DIES_CFG = {
  TAB: 'Dies',
  LOG_TAB: 'Die Log',
  DATA_SHEET_ID: '',  // blank: the spreadsheet this script is bound to
  LEGEND_ID: '1AYkaNNtraUyQ3Ty_gWT_Uyda7XL0VbC4ep1FV_R1I5k',  // Production Schedule (read-only)
  LEGEND_TAB: 'LEGEND',
  LEGEND_SECTION: 'LABELS',
  INDEX_FILE_ID: '1qELMYaF7kuczo1qQS93vrN0YN3KRqBDQ',  // Drive file "Print X Machine Maintenance - Index.html"
  UI_FILE: 'DiesUI',
  MARK: 'DIES-ADDON',
  VERSION: 'v3.4',
  CO_TAB: 'Die Checkouts',  // leftover v2 tab; migrate reports any rows, does not delete them
  CP_TAB: 'Die Copies',
  LIFE_TAB: 'Die Lives',
  USE_TAB: 'Die Usage',
  CODE_PREFIX: 'DIE-',
  TZ: 'America/Denver',
  LT_SHIFT_HRS: -2,
  // Manufacturer -> its Type choices. Both are dropdowns on each table row (no free text).
  // A manufacturer with [] has no types: its Type box is disabled and Type is stored blank.
  // Editable on the page (Manufacturers & types…), which saves to Script Property DIES_MFR_TYPES;
  // this is the default until then.
  MFR_TYPES: { 'Kocher & Beck': ['Universal', '3L'], 'Sinkotech': [] }
};
var DIES_COLS = ['ID', 'Code', 'Alt Codes', 'Die #', 'Size', '# Around', '# Across', 'Manufacturer', 'Type', 'Location',
  'Status', 'Checked Out To', 'Checked Out By', 'Checked Out At', 'Notes', 'Source', 'Updated', 'Updated By', 'Qty',
  'In Service', 'Current Life Ft', 'Current Life Hrs', 'Last Life Ft', 'Last Life Hrs', 'Last Life Days', 'Last Life Source',
  'Avg Life Ft', 'Avg Life Hrs', 'Avg Life Days', 'Lives Count'];
var DIES_LIFE_COLS = ['Life ID', 'Die ID', 'Code', 'Die #', 'Copy', 'Copy Code', 'In Service', 'Retired', 'Days in Service', 'Life Ft', 'Ft Source', 'Life Hrs', 'Hrs Source',
  'Label Traxx Ft', 'Label Traxx Hrs', 'Manual Ft', 'Manual Hrs', 'Replaced', 'Reason', 'By', 'Note', 'Recorded'];
var DIES_USE_COLS = ['Usage ID', 'Date', 'Die ID', 'Code', 'Die #', 'Machine', 'Ticket', 'Ft', 'Hrs', 'Source', 'Match', 'By', 'Note', 'Recorded'];
var DIES_CO_COLS = ['Checkout ID', 'Die ID', 'Code', 'Die #', 'Machine', 'By', 'At', 'Via', 'Note'];
var DIES_CP_COLS = ['Copy ID', 'Die ID', 'Code', 'Die #', 'Copy', 'Status', 'First Scanned', 'Last Scanned', 'Last Machine', 'In Service', 'By', 'Via', 'Note'];
var DIES_LOG_COLS = ['Date', 'Time', 'Action', 'Die ID', 'Code', 'Die #', 'Machine', 'From', 'To', 'By', 'Via', 'Note'];
var DIES_TEXT_COLS = ['Code', 'Alt Codes', 'Die #', 'In Service'];
var DIES_IN = 'In', DIES_OUT = 'Out', DIES_RETIRED = 'Retired';

// Snapshot of the LEGEND tab's LABELS section on Nov 18, 2026: [Die #, Size (Legend "Height X Width"), Legend note].
// Used only if the Legend can't be read when diesSetup() runs.
var DIES_SEED_FALLBACK = [
  ["2001", "5.75 X 15.00", ""], ["2002", "2.625 X 15.00", ""], ["2003", "2.875 X 13.50", ""], ["2004", "4.25 X 11.00", ""],
  ["2005", "3.125 X 11.00", ""], ["2006", "3.50 X 8.50", ""], ["2007", "5.50 x 13.00", ""], ["2008", "2.375 X 6.25", ""],
  ["2009", "2.125 X 8.50", ""], ["2010", "4.50 X 15.50", "Needs 12.5\" Lam"], ["2011", "4.25 X 10.50", ""], ["2012", "2.375 X 11.00", ""],
  ["2013", "4.75 X 10.50", ""], ["2014", "2.00 X 4.00", ""], ["2015", "4.25 X 6.00", ""], ["2016", "0.50 X 2.00", "Old die"],
  ["2017", "4.875 X 16.50", ""], ["2018", "5.75 X 16.50", ""], ["2019", "6.875 X 17.375", ""], ["2020", "2.625 X 7.25", ""],
  ["2021", "1.50 X 2.00", ""], ["2022", "3.125 x 8.25", ""], ["2023", "1.75 X 4.00", ""], ["2024", "0.50 X 1.25", ""],
  ["2025", "0.625 X 1.375", ""], ["2026", "5.25 X 11.00", ""], ["2027", "2.25 X 5.50", ""], ["2028", "2.625 X 6.00", ""],
  ["2029", "2.375 X 6.00", ""], ["2030", "5.61 x 7.185", ""], ["2031", "1.50 X 5.25", ""], ["2032", "4.375 X 11.00", ""],
  ["2033", "1.25 X 2.00", ""], ["2034", "3.00 X 14.96", ""], ["2035", "1.875 X 5.25", ""], ["2037", "6.50 X 14.50", ""],
  ["2038", "4.125 X 10.50", ""], ["2039", "5.625 X 15.00", ""], ["2040", "4.00 X 10.50", ""], ["2041", "3.125 X 9.00", ""],
  ["2042", "1.50 X 11.375", ""], ["2043", "3.00 X 8.25", ""], ["2044", "3.25 X 6.50", ""], ["2045", "2.5625 X 14.50", ""],
  ["2046", "1.75 X 6.00", ""], ["2047", "5.75 X 17.00", ""], ["2048", "3.1875 X 11.00", ""], ["2049", "6.00 X 16.75", ""],
  ["2050", "6.125 X 15.00", ""], ["2051", "3.75 X 8.75", ""], ["2052", "5.75 X 10.50", ""], ["2053", "1.75 X 3.625", ""],
  ["2054", "4.00 X 15.50", ""], ["2055", "4.1875 X 10.50", ""], ["2056", "3.6875 X 10.50", ""], ["2057", "7.087 x 8.465", ""],
  ["2058", "2.875 X 11.00", ""], ["2059", "2.00 X 3.75", ""], ["2060", "3.125 X 7.50", ""], ["2061", "4.25 X 14.00", ""],
  ["2062", "1.375 X 0.50", ""], ["2063", "4.50 X 15.00", "Laminate too narrow"], ["2064", "1.75 X 4.00", ""], ["2065", "1.50 X 11.375", ""],
  ["2066", "1.875 X 3.75", ""], ["2067", "4.25 X 2.00", ""], ["2068", "4.50 X 1.875", ""], ["2069", "0.60 X 1.77", ""],
  ["2070", "1.9202 X 5.8112", ""], ["2071", "2.875 X 7.50", ""], ["2072", "0.60 X 2.00", ""], ["2073", "2.125 X 5.125", ""],
  ["2074", "3.50 X 8.75", ""], ["2075", "3.25 X 8.125", ""], ["2076", "3.25 X 8.00", ""], ["2077", "2.00 X 2.00", "Circle"],
  ["2078", "6.875 X 3.00", ""], ["2079", "5.50 X 11.00", ""], ["2080", "4.25 X 15.50", ""], ["2081", "2.625 X 7.00", ""],
  ["2082", "3.25 X 4.50", ""], ["2083", "3.375 X 8.00", ""], ["2084", "3.00 X 4.625", ""], ["2085", "3.125 x 7.75", ""],
  ["2086", "1.75 X 3.75", ""], ["2087", "3.50 X 7.00", ""], ["2089", "2.875 X 13.00", ""], ["2090", "5.25 X 10.50", ""],
  ["2091", "3.75 X 8.50", ""], ["2092", "4.25 X 13.00", ""], ["2093", "4.00 X 8.50", ""], ["2094", "1.00 x 2.125", ""],
  ["2095", "2.25 X 6.50", ""], ["2096", "2.75 X 2.75", ""], ["2097", "3.50 X 4.50", ""], ["2098", "2.00 X 4.25", ""],
  ["2099", "2.75 X 4.75", ""], ["2100", "2.00 X 6.00", ""], ["2101", "3.75 X 9.00", ""], ["2102", "4.75 X 11.00", ""],
  ["2103", "1.375 X 7.50", ""], ["2104", "2.75 X 7.50", ""], ["2105", "2.25 X 11.00", ""], ["2106", "1.375 X 9.00", ""],
  ["2107", "3.125 X 8.00", ""], ["2108", "5.00 X 10.50", ""], ["2109", "2.00 X 0.60", ""], ["2110", "4.25 X 2.50", ""],
  ["2111", "4.25 X 3.25", ""], ["2112", "3.00 X 11.00", ""], ["2113", "3.875 X 7.75", ""], ["2114", "4.125 X 8.00", ""],
  ["2115", "4.50 X 16.50", ""], ["2116", "4.00 x 6.00", ""], ["2117", "3.00 x 9.00", ""], ["2118", "4.25 X 15.00", ""],
  ["2119", "3.25 X 5.25", ""], ["2120", "5.625 X 13.25", ""], ["2121", "3.00 X 15.00", ""], ["2122", "3.125 X 11.25", ""],
  ["2123", "1.25 X 8.00", ""], ["2124", "5.50 X 3.50", ""], ["2125", "4.00 X 15.00", ""], ["2126", "6.00 X 10.00", ""],
  ["2127", "3.00 X 8.00", ""], ["2128", "3.00 X 13.25", ""], ["2129", "6.25 X 18.00", ""], ["2130", "1.6875 X 11.00", ""],
  ["2131", "6.25 X 17.00", ""], ["2132", "5.00 X 11.00", ""], ["2133", "4.00 x 7.50", ""], ["2134", "4.00 x 3.25", ""],
  ["2135", "5.50 x 16.50", ""], ["2136", "2.50 x 3.50", ""], ["2137", "1.50 x 11.00", ""], ["2138", "2.375 x 6.875", ""],
  ["2139", "2.50 X 6.50", ""], ["2140", "3.50 X 2.25", ""], ["2141", "2.00 X 2.25", ""], ["2142", "1.70 X 11.25", ""],
  ["2143", "3.625 X 14.25", ""], ["2144", "2.25 X 6.125", ""], ["2145", "1.50 X 7.00", ""], ["2146", "3.00 X 13.75", ""],
  ["2147", "3.875 X 14.50", ""], ["2148", "0.25 X 1.75", ""], ["2149", "4.50 X 11.50", ""], ["2150", "4.125 X 10.75", ""],
  ["2151", "5.50 X 7.00", ""], ["2152", "2.625 X 8.25", ""], ["2153", "2.50 X 5.75", ""], ["2154", "3.375 x 3.75", "perf die"],
  ["2155", "1.75 X 7.50", ""], ["2156", "5.625 X 17.50", ""], ["2157", "5.375 X 11.1875", ""], ["2158", "3.25 X 9.50", ""],
  ["2159", "3.1875 X 9.50", ""], ["2160", "3.50 X 2.50", ""], ["2161", "3.20 X 9.50", ""], ["2162", "4.25 x 4.25", ""],
  ["2163", "4.25 x 10.875", ""], ["2164", "6.50 x 15.00", ""], ["2165", "3.00 x 3.00", ""], ["2166", "2.75 x 7.00", ""],
  ["2167", "2.40 x 6.00", ""], ["2168", "2.75 x 7.75", ""], ["2169", "2.50 x 2.00", ""], ["2170", "2.40 x 6.80", ""],
  ["2171", "2.00 x 4.50", ""], ["2172", "1.50 x 3.875", ""], ["2173", "2.25 x 6.75", ""], ["2174", "2.50 x 7.375", ""],
  ["2175", "2.25 x 11.25", ""], ["2176", "3.125 x 7.25", ""], ["2177", "1.10 x 2.36", ""], ["2178", "90mm x 110mm", ""],
  ["2179", "2.875 X 7.80", ""], ["2180", "2.625 x 7.50", ""], ["2181", "1.75 x 2.125", ""], ["2182", "1.00 x 6.50", ""],
  ["2183", "3.25 X 9.00", ""], ["2184", "3.25 X 9.25", ""], ["2185", "0.50 X 0.60", ""], ["2186", "1.625 X 11.25", ""]
];

function diesList() {
  var ss = diesSs_(), rd = diesRead_(ss);
  return { dies: rd.dies.map(diesPublic_), copies: rd.copies.map(diesPublicCopy_), lives: diesListLives_(ss),
    ltShiftHrs: DIES_CFG.LT_SHIFT_HRS, log: diesReadLog_(ss, 150), mfrTypes: diesMfrTypes_(), types: diesAllTypes_(),
    me: diesMe_(''), at: Date.now(), v: 3 };
}

/** Add (no id) or edit (with id) a die. Qty is not set here — it is In Stock (copies with status In). Returns diesList(). */
function diesSave(d, by) {
  d = d || {};
  var dieNo = diesClean_(d.dieNo);
  if (!dieNo) throw new Error('Die # is required.');
  var around = d.around === '' || d.around == null ? null : diesNum_(d.around);
  var across = d.across === '' || d.across == null ? null : diesNum_(d.across);
  if ((d.around !== '' && d.around != null && around == null) || (around != null && around < 0)) throw new Error('# Around must be a number.');
  if ((d.across !== '' && d.across != null && across == null) || (across != null && across < 0)) throw new Error('# Across must be a number.');
  return diesLocked_(function () {
    var ss = diesSs_(), sh = diesSheet_(ss), rd = diesRead_(ss), who = diesMe_(by), now = diesNow_();
    var cur = d.id ? rd.byId[d.id] : null;
    if (d.id && !cur) throw new Error('That die no longer exists — it may have been removed. Reload and try again.');
    var mt = diesCheckMfrType_(d.manufacturer, d.type, cur);
    var dupe = rd.dies.filter(function (x) { return diesKey_(x.dieNo) === diesKey_(dieNo) && (!cur || x.id !== cur.id); })[0];
    if (dupe) throw new Error('Die # ' + dieNo + ' is already in the list (' + dupe.code + ').');
    var code = diesClean_(d.code), alts = diesSplit_(d.altCodes);
    if (!code) code = (cur && cur.code) || diesNextCode_(rd.dies, dieNo);
    var seen = {};
    [code].concat(alts).forEach(function (c) {
      var k = diesKey_(c);
      if (seen[k]) throw new Error('Code ' + c + ' is listed twice.');
      seen[k] = 1;
      var owner = diesCodeOwner_(rd.dies, c, cur ? cur.id : null);
      if (owner) throw new Error('Code ' + c + ' is already used by die ' + owner.dieNo + '.');
      if (diesFindCopy_(rd.copies, c) && !(cur && diesKey_(cur.code) === k)) throw new Error('Code ' + c + ' is already used by a die copy.');
    });
    var rec = {
      id: cur ? cur.id : 'D' + Utilities.getUuid().replace(/-/g, '').slice(0, 8).toUpperCase(),
      code: code, altCodes: alts, dieNo: dieNo, size: diesClean_(d.size), around: around, across: across,
      manufacturer: mt.manufacturer, type: mt.type, location: diesClean_(d.location),
      copies: cur ? cur.copies : [],
      curFt: cur ? cur.curFt : 0, curHrs: cur ? cur.curHrs : 0, lastFt: cur ? cur.lastFt : null, lastHrs: cur ? cur.lastHrs : null, lastDays: cur ? cur.lastDays : null,
      lastSrc: cur ? cur.lastSrc : '', avgFt: cur ? cur.avgFt : null, avgHrs: cur ? cur.avgHrs : null, avgDays: cur ? cur.avgDays : null, lives: cur ? cur.lives : 0,
      notes: String(d.notes == null ? '' : d.notes).trim(), source: cur ? cur.source : (d.via === 'scan' ? 'Scan' : 'Manual'),
      updated: now.stamp, updatedBy: who
    };
    diesCount_(rec);
    var row = diesRow_(rd.header, rec);
    if (cur) sh.getRange(cur._row, 1, 1, row.length).setValues([row]); else sh.appendRow(row);
    var via = d.via === 'scan' ? 'scan' : 'manual';
    if (!cur) diesLog_(ss, now, 'add', rec, '', '', '', who, via, 'Die added' + (via === 'scan' ? ' from an unknown scanned code' : ''));
    else {
      var ch = diesDiff_(cur, rec);
      if (ch.length) diesLog_(ss, now, 'edit', rec, '', '', '', who, via, ch.join('; '));
    }
    return diesList();
  });
}

/** Save just Manufacturer + Type from a row dropdown. Changing the manufacturer clears an invalid type. Returns diesList(). */
function diesSetMfrType(id, manufacturer, type, by) {
  return diesLocked_(function () {
    var ss = diesSs_(), rd = diesRead_(ss), cur = rd.byId[id], who = diesMe_(by), now = diesNow_();
    if (!cur) throw new Error('That die no longer exists — it may have been removed. Reload and try again.');
    var mt = diesCheckMfrType_(manufacturer, type, cur);
    if (diesKey_(mt.manufacturer) === diesKey_(cur.manufacturer) && diesKey_(mt.type) === diesKey_(cur.type)) return diesList();
    var rec = diesCloneDie_(cur);
    rec.manufacturer = mt.manufacturer; rec.type = mt.type; rec.updated = now.stamp; rec.updatedBy = who;
    diesCount_(rec);
    var row = diesRow_(rd.header, rec);
    diesSheet_(ss).getRange(cur._row, 1, 1, row.length).setValues([row]);
    diesLog_(ss, now, 'edit', rec, '', '', '', who, 'manual', diesDiff_(cur, rec).join('; '));
    return diesList();
  });
}

/** Remove a die (and its copy rows). History stays in the Die Log and Die Lives. Returns diesList(). */
function diesDelete(id, by) {
  return diesLocked_(function () {
    var ss = diesSs_(), rd = diesRead_(ss), cur = rd.byId[id];
    if (!cur) throw new Error('That die no longer exists.');
    diesDeleteCopyRows_(ss, cur.copies);
    diesSheet_(ss).deleteRow(cur._row);
    diesLog_(ss, diesNow_(), 'delete', cur, '', '', '', diesMe_(by), 'manual',
      'Die removed' + (cur.qty ? ' (' + cur.qty + ' scanned in)' : '') + (cur.registered ? ' · ' + cur.registered + ' cop' + (cur.registered === 1 ? 'y' : 'ies') + ' unregistered' : ''));
    return diesList();
  });
}

/**
 * Scanner entry point. A copy code is looked up (or registered, following the new-print rule) and does
 * not change status unless action is 'inuse' or 'instock'. machine is optional (stored as last machine).
 * A plain DIE-<die#> (or alt code) looks the die up — the page offers "Add a new copy" and status buttons.
 * action: '' / 'lookup' (default), 'inuse' (Move to In Use), 'instock' (Move to In Stock).
 * Returns {found:false, code} or {found:true, die, copy?, action?, registered?, bare?, retired?, unchanged?}.
 */
/**
 * MIS (Dec 2026 process): one copy of each die is in use; backups (2nd / 3rd copies) carry QR labels.
 * Scanning a backup into use automatically retires the copy that was in use (its life is recorded).
 */
function diesScan(code, action, machine, opts) {
  var res = diesScanCore_(code, action, machine, opts);
  if (!res || res.action !== 'inuse' || res.unchanged || !res.die || !res.copy) return res;
  var ss = diesSs_(), d = diesRead_(ss).byId[res.die.id];
  if (!d) return res;
  // opts.replace: a copy id = retire just that one; 'none' = add as another in-use copy; missing = retire every other in-use copy
  var rep = opts && opts.replace;
  var others = rep === 'none' ? [] : (d.copies || []).filter(function (c) { return c.status === DIES_OUT && c.id !== res.copy.id && (!rep || c.id === rep); });
  var retired = [];
  others.forEach(function (c) {
    // Only lives that began with a scan into use count toward lifespan (dies already in use before this process have no known start)
    diesRetireCopy(d.id, { copyId: c.id, replaced: false, reason: 'Replaced by ' + res.copy.code, by: (opts && opts.by) || '', noLife: c.via !== 'scan' });
    retired.push(c.code);
  });
  if (retired.length) {
    res.replaced = retired;
    res.data = diesList();
    res.die = diesPublic_(diesRead_(diesSs_()).byId[d.id]);
  }
  return res;
}

function diesScanCore_(code, action, machine, opts) {
  var c = diesClean_(code);
  if (!c) throw new Error('Nothing was scanned.');
  opts = opts || {};
  var act = action ? String(action) : '';
  if (act === 'toggle' || act === 'in' || act === 'out') act = 'lookup';
  if (act && act !== 'lookup' && act !== 'inuse' && act !== 'instock') throw new Error('Scan action must be lookup, inuse, or instock (or blank to look up).');
  return diesLocked_(function () {
    var ss = diesSs_(), rd = diesRead_(ss), who = diesMe_(opts.by), now = diesNow_();
    var cp = diesFindCopy_(rd.copies, c), d, parsed, note = String(opts.note || '').trim();
    if (!cp) {
      d = diesCodeOwner_(rd.dies, c, null);
      parsed = diesParseCopyCode_(c);
      if (parsed) {
        var byNo = rd.dies.filter(function (x) { return diesKey_(x.dieNo) === diesKey_(parsed.dieNo); })[0];
        if (byNo) {
          var st = diesNewCopyStatus_(byNo.inUse, 0);
          cp = diesCreateCopy_(ss, byNo, parsed.n, who, now, 'scan', 'Registered by scan', st);
          d = diesRead_(ss).byId[byNo.id];
          diesWriteQty_(ss, d, now, who);
          d = diesRead_(ss).byId[byNo.id];
          diesLog_(ss, now, 'register', { id: d.id, code: cp.code, dieNo: d.dieNo }, diesClean_(machine) || '', '', cp.status, who, 'scan',
            'Registered ' + cp.code + ' as ' + diesStatusLabel_(cp.status) + ' · In stock ' + d.qty + ' · In use ' + d.inUse);
          var made = { found: true, registered: true, copy: diesPublicCopy_(cp), die: diesPublic_(d) };
          if (act === 'inuse' && cp.status === DIES_IN) {
            var mv = diesMoveCopy_(ss, d, cp, DIES_OUT, machine, who, now, 'scan', note);
            mv.found = true; mv.registered = true; mv.action = 'inuse'; mv.data = diesList();
            mv.die = diesPublic_(diesRead_(ss).byId[d.id]); mv.copy = diesPublicCopy_(diesReadCopies_(ss).all.filter(function (x) { return x.id === cp.id; })[0] || mv.copy);
            return mv;
          }
          if (act === 'instock' && cp.status === DIES_OUT) {
            var mv2 = diesMoveCopy_(ss, d, cp, DIES_IN, machine, who, now, 'scan', note);
            mv2.found = true; mv2.registered = true; mv2.action = 'instock'; mv2.data = diesList();
            mv2.die = diesPublic_(diesRead_(ss).byId[d.id]);
            return mv2;
          }
          made.data = diesList();
          made.die = diesPublic_(diesRead_(ss).byId[d.id]);
          return made;
        }
      }
      if (d) return { found: true, bare: true, die: diesPublic_(d) };
      return { found: false, code: c };
    }
    d = rd.byId[cp.dieId];
    if (!d) return { found: false, code: c };
    if (cp.status === DIES_RETIRED)
      return { found: true, retired: true, die: diesPublic_(d), copy: diesPublicCopy_(cp),
        msg: 'Copy ' + cp.code + ' was retired' + (cp.inService ? ' (in service ' + cp.inService + ')' : '') + ' — it is not in stock or in use and cannot be scanned back in.' };
    if (act === 'inuse' || act === 'instock') {
      var want = act === 'inuse' ? DIES_OUT : DIES_IN;
      var r = diesMoveCopy_(ss, d, cp, want, machine, who, now, 'scan', note);
      r.found = true; r.action = act;
      r.data = diesList();
      r.die = diesPublic_(diesRead_(ss).byId[d.id]);
      return r;
    }
    return { found: true, die: diesPublic_(d), copy: diesPublicCopy_(cp) };
  });
}

/**
 * Assign the next copy number for a die (DIE-<die#>-<n>) and return it so the page can offer to print its label.
 * New-print rule: if the die currently has 0 in use, the first new copy is In Use (Out); every other new copy
 * is In Stock (In). first-scanned and in-service are set at creation. opts.n (optional) creates that many.
 * Returns {ok, copies, die, data}.
 */
function diesAddCopy(id, opts) {
  opts = opts || {};
  var n = opts.n == null || opts.n === '' ? 1 : diesNum_(opts.n);
  if (n == null || n < 1 || n !== Math.floor(n)) throw new Error('How many new copies must be a whole number, 1 or more.');
  if (n > 50) throw new Error('Print at most 50 new copy labels at a time.');
  return diesLocked_(function () {
    var ss = diesSs_(), rd = diesRead_(ss), cur = rd.byId[id], who = diesMe_(opts.by), now = diesNow_();
    if (!cur) throw new Error('That die no longer exists.');
    var start = diesNextCopyNo_(cur.copies), made = [], inUse = cur.inUse || 0, via = opts.via === 'scan' ? 'scan' : 'manual';
    for (var i = 0; i < n; i++) {
      var st = diesNewCopyStatus_(inUse, i === 0 ? 0 : 1);
      if (st === DIES_OUT) inUse++;
      made.push(diesCreateCopy_(ss, cur, start + i, who, now, via, String(opts.note || '').trim() || 'New copy label', st));
    }
    var after = diesRead_(ss).byId[cur.id];
    diesWriteQty_(ss, after, now, who);
    after = diesRead_(ss).byId[cur.id];
    diesLog_(ss, now, 'addcopy', cur, '', '', '', who, via,
      (made.length === 1 ? 'Copy ' + made[0].code : made.length + ' copies (' + made[0].code + '–' + made[made.length - 1].code + ')') +
      ' added · In stock ' + after.qty + ' · In use ' + after.inUse);
    try {
      if (typeof dieOrdersOnCopiesPrinted_ === 'function') dieOrdersOnCopiesPrinted_(after, made, who, now);
    } catch (e) {}
    return { ok: true, copies: made.map(diesPublicCopy_), die: diesPublic_(after), data: diesList() };
  });
}

/**
 * v3.4: new copy labels for MANY dies in ONE call (Print labels with many / all dies).
 * One lock, one sheet read, batched writes (Die Copies rows, Dies Qty cells, Die Log rows), one diesList() at the end.
 * Same print rule as diesAddCopy: if a die has 0 In Use, its first new copy is In Use, the rest are In Stock.
 * ids: die ids. opts: {n: copies per die (1–50), by, onlyNew: skip dies that already have an active (non-retired) copy,
 *   reqId: client batch id — a repeated reqId (retry after a timeout) returns the first result and creates nothing}.
 * Returns {ok, copies, skipped:[die #], missing:[id], repeat, data}.
 */
function diesAddCopiesBulk(ids, opts) {
  opts = opts || {};
  var n = opts.n == null || opts.n === '' ? 1 : diesNum_(opts.n);
  if (n == null || n < 1 || n !== Math.floor(n)) throw new Error('How many new copies must be a whole number, 1 or more.');
  if (n > 50) throw new Error('Print at most 50 new copy labels per die at a time.');
  var seen = {}, list = [];
  (ids || []).forEach(function (x) { var k = diesClean_(x); if (k && !seen[k]) { seen[k] = 1; list.push(k); } });
  if (!list.length) throw new Error('No dies to make labels for.');
  if (list.length * n > 2000) throw new Error('That is more than 2000 labels — print in smaller groups.');
  var onlyNew = !!opts.onlyNew, reqId = diesClean_(opts.reqId).slice(0, 80);
  var cache = null, ckey = 'diesBulk:' + reqId;
  try { if (reqId) cache = CacheService.getScriptCache(); } catch (e) { cache = null; }
  var prior = function () {
    if (!cache) return null;
    var hit = null; try { hit = cache.get(ckey); } catch (e) { hit = null; }
    if (!hit) return null;
    var p = JSON.parse(hit);
    return { ok: true, repeat: true, copies: p.copies || [], skipped: p.skipped || [], missing: p.missing || [], data: diesList() };
  };
  var again = prior();
  if (again) return again;
  var res = diesLocked_(function () {
    var again2 = prior();
    if (again2) return again2;
    var ss = diesSs_(), rd = diesRead_(ss), who = diesMe_(opts.by), now = diesNow_(), via = 'manual';
    var note = String(opts.note || '').trim() || 'New copy label';
    var made = [], skipped = [], missing = [], per = [];
    list.forEach(function (id) {
      var cur = rd.byId[id];
      if (!cur) { missing.push(id); return; }
      if (onlyNew && (cur.registered || 0) > 0) { skipped.push(cur.dieNo); return; }
      var start = diesNextCopyNo_(cur.copies), inUse = cur.inUse || 0, mine = [];
      for (var i = 0; i < n; i++) {
        var st = diesNewCopyStatus_(inUse, i === 0 ? 0 : 1);
        if (st === DIES_OUT) inUse++;
        mine.push({ id: diesCpId_(), dieId: cur.id, code: diesCopyCode_(cur.dieNo, start + i), dieNo: cur.dieNo, n: start + i, status: st,
          firstScanned: now.stamp, lastScanned: now.stamp, lastMachine: '', inService: now.date, by: who, via: via, note: note });
      }
      per.push({ die: cur, copies: mine });
      made = made.concat(mine);
    });
    if (made.length) {
      // 1) Die Copies: one block write (text columns stay plain text so dates / codes aren't converted).
      var csh = diesCpSheet_(ss), chead = diesHeader_(csh), crow = csh.getLastRow() + 1;
      diesEnsureRows_(csh, crow + made.length - 1);
      var cix = diesIdx_(chead);
      ['copy id', 'code', 'die #', 'first scanned', 'last scanned', 'last machine', 'in service'].forEach(function (k) {
        if (cix[k] != null) csh.getRange(crow, cix[k] + 1, made.length, 1).setNumberFormat('@');
      });
      csh.getRange(crow, 1, made.length, chead.length).setValues(made.map(function (c) { return diesCpRow_(chead, c); }));
      // 2) Dies: Qty / Status / In Service / Updated / Updated By, one column write each.
      per.forEach(function (p) { p.die.copies = (p.die.copies || []).concat(p.copies); diesCount_(p.die); });
      var dsh = diesSheet_(ss), dhead = diesHeader_(dsh), dix = diesIdx_(dhead), last = dsh.getLastRow();
      var cols = { 'qty': function (d) { return d.qty; }, 'status': function (d) { return d.statusText; },
        'in service': function (d) { return (d.inService || []).join(', '); }, 'updated': function () { return now.stamp; }, 'updated by': function () { return who; } };
      if (last >= 2) Object.keys(cols).forEach(function (k) {
        if (dix[k] == null) return;
        var rg = dsh.getRange(2, dix[k] + 1, last - 1, 1), vals = rg.getValues(), touched = false;
        per.forEach(function (p) { var r = p.die._row; if (r >= 2 && r <= last) { vals[r - 2][0] = cols[k](p.die); touched = true; } });
        if (touched) rg.setValues(vals);
      });
      // 3) Die Log: one 'addcopy' row per die, one block write.
      var lsh = diesLogSheet_(ss), lhead = lsh.getRange(1, 1, 1, lsh.getLastColumn()).getValues()[0], lrow = lsh.getLastRow() + 1;
      diesEnsureRows_(lsh, lrow + per.length - 1);
      lsh.getRange(lrow, 1, per.length, lhead.length).setValues(per.map(function (p) {
        var m = p.copies, d = p.die;
        var map = { 'date': now.date, 'time': now.stamp, 'action': 'addcopy', 'die id': d.id || '', 'code': d.code || '', 'die #': d.dieNo || '',
          'machine': '', 'from': '', 'to': '', 'by': who, 'via': via,
          'note': (m.length === 1 ? 'Copy ' + m[0].code : m.length + ' copies (' + m[0].code + '–' + m[m.length - 1].code + ')') +
            ' added · In stock ' + d.qty + ' · In use ' + d.inUse + (list.length > 1 ? ' · bulk print' : '') };
        return lhead.map(function (hd) { var k = String(hd).trim().toLowerCase(); return k in map ? map[k] : ''; });
      }));
      // 4) Die Orders auto-receive, only for dies that have an open order (reads Die Orders once).
      try {
        if (typeof dieOrdersOnCopiesPrinted_ === 'function') {
          var openNo = null;
          if (typeof dieOrdersRead_ === 'function' && typeof dieOrdersIsOpen_ === 'function' && typeof dieOrdersKey_ === 'function') {
            openNo = {};
            dieOrdersRead_(dieOrdersSs_()).forEach(function (o) { if (dieOrdersIsOpen_(o)) openNo[dieOrdersKey_(o.dieNo)] = 1; });
          }
          per.forEach(function (p) {
            if (openNo && !openNo[dieOrdersKey_(p.die.dieNo)]) return;
            try { dieOrdersOnCopiesPrinted_(p.die, p.copies, who, now); } catch (e) {}
          });
        }
      } catch (e) {}
      SpreadsheetApp.flush();
    }
    var pub = made.map(diesPublicCopy_);
    if (cache) { try { cache.put(ckey, JSON.stringify({ copies: pub, skipped: skipped, missing: missing }), 21600); } catch (e) {} }
    return { ok: true, repeat: false, copies: pub, skipped: skipped, missing: missing, data: diesList() };
  });
  return res;
}
/** Make sure the sheet has at least `row` rows (setValues can't write past the last row; appendRow could). */
function diesEnsureRows_(sh, row) {
  var max = sh.getMaxRows();
  if (row > max) sh.insertRowsAfter(max, row - max);
}
/**
 * Read-only: copies created by the label printer (note "New copy label") that have never been scanned since,
 * grouped by day. Run from the editor to see what a stopped / frozen Print labels attempt already created.
 */
function diesCheckUnscannedNewCopies() {
  var ss = diesSs_(), rd = diesRead_(ss), byDay = {}, dies = {};
  rd.copies.forEach(function (c) {
    if (c.status === DIES_RETIRED || c.note !== 'New copy label' || c.lastMachine || c.firstScanned !== c.lastScanned) return;
    var day = String(c.firstScanned).slice(0, 10);
    (byDay[day] = byDay[day] || []).push(c.code);
    dies[c.dieId] = 1;
  });
  var noCopy = rd.dies.filter(function (d) { return !(d.registered > 0); }).map(function (d) { return d.dieNo; });
  var lines = ['Dies: ' + rd.dies.length + ' · with no copy yet: ' + noCopy.length + ' · copies total: ' + rd.copies.length];
  Object.keys(byDay).sort().forEach(function (k) {
    var codes = byDay[k].slice().sort();
    lines.push(k + ': ' + codes.length + ' new, never-scanned copies (' + diesRange_(codes) + ')');
  });
  lines.push('Dies with no copy yet: ' + diesRange_(noCopy));
  return diesOut_(lines.join('\n'));
}

/** Attach an extra code (e.g. an old barcode already on the die) to a die. Returns diesList(). */
function diesAddAltCode(id, code, by) {
  var c = diesClean_(code);
  if (!c) throw new Error('No code to add.');
  return diesLocked_(function () {
    var ss = diesSs_(), rd = diesRead_(ss), cur = rd.byId[id], who = diesMe_(by), now = diesNow_();
    if (!cur) throw new Error('That die no longer exists.');
    var owner = diesCodeOwner_(rd.dies, c, null);
    if (owner && owner.id === id) return diesList();
    if (owner) throw new Error('Code ' + c + ' is already used by die ' + owner.dieNo + '.');
    if (diesFindCopy_(rd.copies, c)) throw new Error('Code ' + c + ' is already used by a die copy.');
    var ix = diesIdx_(rd.header), sh = diesSheet_(ss);
    sh.getRange(cur._row, ix['alt codes'] + 1).setValue(cur.altCodes.concat([c]).join(', '));
    sh.getRange(cur._row, ix['updated'] + 1).setValue(now.stamp);
    sh.getRange(cur._row, ix['updated by'] + 1).setValue(who);
    diesLog_(ss, now, 'code', cur, '', '', '', who, 'scan', 'Scanned code ' + c + ' added to this die');
    return diesList();
  });
}

/**
 * Save the Manufacturer -> Type choices, e.g. {'Kocher & Beck':['Universal','3L'], 'Sinkotech':[]}.
 * Existing dies keep what they have; the lists only drive the dropdowns and the checks in diesSave / diesSetMfrType. Returns diesList().
 */
function diesSaveMfrTypes(map) {
  var clean = diesCleanMfrTypes_(map);
  if (!Object.keys(clean).length) throw new Error('Add at least one manufacturer.');
  PropertiesService.getScriptProperties().setProperty('DIES_MFR_TYPES', JSON.stringify(clean));
  return diesList();
}

/**
 * Add label dies from the Production Schedule LEGEND tab that aren't on the list yet.
 * Never changes or removes existing dies. New dies start at Qty 0; # Across comes from the Legend's
 * "6K Across" and # Around is 1 when the second number in Size is >= 8 inches. Returns {added, skipped, total, data}.
 */
function diesImportLegend(by) {
  var leg = diesReadLegend_();
  return diesLocked_(function () {
    var ss = diesSs_(), sh = diesSheet_(ss), rd = diesRead_(ss), who = diesMe_(by), now = diesNow_();
    var have = {}; rd.dies.forEach(function (d) { have[diesKey_(d.dieNo)] = d; });
    var added = [], sizeDiffs = [], rows = [], dies = rd.dies.slice(), unparsed = [];
    leg.dies.forEach(function (x) {
      var k = diesKey_(x.dieNo);
      if (have[k]) { if (x.size && have[k].size && diesKey_(x.size) !== diesKey_(have[k].size)) sizeDiffs.push(x.dieNo); return; }
      var code = diesNextCode_(dies, x.dieNo);
      var ar = diesAroundFromSize_(x.size);
      if (x.size && !ar.parsed) unparsed.push(x.dieNo + ' ("' + x.size + '")');
      var rec = { id: 'D' + Utilities.getUuid().replace(/-/g, '').slice(0, 8).toUpperCase(), code: code, altCodes: [], dieNo: x.dieNo,
        size: x.size, around: ar.around, across: x.across, qty: 0, copies: [], manufacturer: '', type: '', location: '',
        curFt: 0, curHrs: 0, lives: 0,
        notes: x.note ? 'Legend: ' + x.note : '', source: 'Legend', updated: now.stamp, updatedBy: who };
      diesCount_(rec); have[k] = rec; dies.push(rec); added.push(x.dieNo);
      rows.push(diesRow_(rd.header, rec));
    });
    if (rows.length) {
      var start = sh.getLastRow() + 1;
      sh.getRange(start, 1, rows.length, rd.header.length).setValues(rows);
      diesLog_(ss, now, 'import', { id: '', code: '', dieNo: '' }, '', '', '', who, 'manual',
        'Imported ' + rows.length + ' new die' + (rows.length === 1 ? '' : 's') + ' from the Legend (' + leg.source + '): ' + diesRange_(added));
    }
    return { added: added, skipped: leg.skipped, sizeDiffs: sizeDiffs, unparsedAround: unparsed, total: leg.dies.length, source: leg.source, data: diesList() };
  });
}

// ---------------------------------------------------------------- die life (v3, per-copy codes)

/**
 * Retire one copy (worn out / damaged). Records the completed life in "Die Lives" and the Die Log, marks the
 * copy Retired (dropped from Qty if it was In), resets the die's current-life counters and recomputes Last / Avg life.
 * opts: {copyId | copy (number) | copyCode, inService:'yyyy-MM-dd' (default: the copy's first scan-in),
 *   retired:'yyyy-MM-dd' (default today), ft, hrs (optional manual life footage / run hours),
 *   replaced: true (default; a new copy is created by the print rule and returned so a label can be printed) | false,
 *   reason, note, by}. Returns {ok, life, die, newCopy, data}.
 * Life footage / hours = the manual value if entered, else what Label Traxx accumulated since the last retire (if any).
 */
function diesRetireCopy(id, opts) {
  opts = opts || {};
  var mFt = opts.ft === '' || opts.ft == null ? null : diesNum_(opts.ft), mHrs = opts.hrs === '' || opts.hrs == null ? null : diesNum_(opts.hrs);
  if ((opts.ft !== '' && opts.ft != null && mFt == null) || (mFt != null && mFt < 0)) throw new Error('Footage must be a number.');
  if ((opts.hrs !== '' && opts.hrs != null && mHrs == null) || (mHrs != null && mHrs < 0)) throw new Error('Run hours must be a number.');
  var replaced = opts.replaced !== false;
  return diesLocked_(function () {
    var ss = diesSs_(), rd = diesRead_(ss), cur = rd.byId[id], who = diesMe_(opts.by), now = diesNow_();
    if (!cur) throw new Error('That die no longer exists.');
    var cp = diesPickRetireCopy_(cur, opts);
    if (!cp) throw new Error('No copy to retire — add or scan one in first.');
    if (cp.status === DIES_RETIRED) throw new Error('Copy ' + cp.code + ' is already retired.');
    var retired = diesDay_(opts.retired) || now.date;
    var start = opts.noLife ? '' : (diesDay_(opts.inService) || cp.inService || '');
    if (start && start > retired) throw new Error('In-service date is after the retire date.');
    var days = start ? diesDaysBetween_(start, retired) : null;
    var ltFt = !opts.noLife && cur.curFt > 0 ? cur.curFt : null, ltHrs = !opts.noLife && cur.curHrs > 0 ? cur.curHrs : null;
    var life = {
      id: 'L' + Utilities.getUuid().replace(/-/g, '').slice(0, 10).toUpperCase(), dieId: cur.id, code: cp.code, dieNo: cur.dieNo, copy: cp.n, copyCode: cp.code,
      inService: start, retired: retired, days: days,
      ft: mFt != null ? mFt : ltFt, ftSrc: mFt != null ? 'manual' : ltFt != null ? 'Label Traxx' : '',
      hrs: mHrs != null ? mHrs : ltHrs, hrsSrc: mHrs != null ? 'manual' : ltHrs != null ? 'Label Traxx' : '',
      ltFt: cur.curFt || 0, ltHrs: cur.curHrs || 0, manFt: mFt, manHrs: mHrs, replaced: replaced,
      reason: diesClean_(opts.reason), by: who, note: String(opts.note || '').trim(), at: now.stamp
    };
    var lsh = diesLifeSheet_(ss);
    lsh.appendRow(diesLifeRow_(diesHeader_(lsh), life));
    var wasIn = cp.status === DIES_IN;
    diesWriteCopy_(ss, { id: cp.id, dieId: cur.id, code: cp.code, dieNo: cur.dieNo, n: cp.n, status: DIES_RETIRED,
      firstScanned: cp.firstScanned, lastScanned: now.stamp, lastMachine: cp.lastMachine, inService: start || cp.inService,
      by: who, via: 'manual', note: 'Retired', _row: cp._row });
    var newCopy = null;
    if (replaced) {
      var afterRet = diesRead_(ss).byId[cur.id];
      var nxt = diesNextCopyNo_(diesRead_(ss).copies.filter(function (x) { return x.dieId === cur.id; }));
      var st = diesNewCopyStatus_(afterRet.inUse, 0);
      newCopy = diesCreateCopy_(ss, cur, nxt, who, now, 'manual', 'Replacement for ' + cp.code, st);
    }
    var rec = diesCloneDie_(diesRead_(ss).byId[cur.id]);
    rec.curFt = 0; rec.curHrs = 0; rec.updated = now.stamp; rec.updatedBy = who;
    diesLifeStats_(rec, diesReadLives_(ss)[cur.id] || []);
    diesCount_(rec);
    var row = diesRow_(diesRead_(ss).header, rec);
    diesSheet_(ss).getRange(rec._row, 1, 1, row.length).setValues([row]);
    diesLog_(ss, now, 'retire', { id: cur.id, code: cp.code, dieNo: cur.dieNo }, '', '', '', who, 'manual',
      'Copy ' + cp.code + ' retired' + (wasIn ? ' (was in stock, ' + cur.qty + ' → ' + rec.qty + ' in stock)' : ' (was in use, in use ' + cur.inUse + ' → ' + rec.inUse + ')') +
      (replaced && newCopy ? ' and replaced by ' + newCopy.code + ' (' + diesStatusLabel_(newCopy.status) + ')' : ' (not replaced)') +
      ' · ' + diesLifeText_(life) + (life.reason ? ' · ' + life.reason : '') + (life.note ? ' · ' + life.note : ''));
    return { ok: true, life: life, newCopy: newCopy ? diesPublicCopy_(newCopy) : null, die: diesPublic_(diesRead_(ss).byId[cur.id]), data: diesList() };
  });
}

/** Manual "Add usage" (footage and/or run hours on the die's current life). opts {ft, hrs, date, machine, note, by}. */
function diesAddUsage(id, opts) {
  opts = opts || {};
  var ft = diesNum_(opts.ft), hrs = diesNum_(opts.hrs);
  if ((ft == null || ft === 0) && (hrs == null || hrs === 0)) throw new Error('Enter footage and/or run hours.');
  if ((ft != null && ft < 0) || (hrs != null && hrs < 0)) throw new Error('Usage can\'t be negative.');
  return diesLocked_(function () {
    var ss = diesSs_(), cur = diesRead_(ss).byId[id], who = diesMe_(opts.by), now = diesNow_();
    if (!cur) throw new Error('That die no longer exists.');
    var u = { id: 'M' + Utilities.getUuid().replace(/-/g, '').slice(0, 10).toUpperCase(), date: diesDay_(opts.date) || now.date, dieId: cur.id, code: cur.code, dieNo: cur.dieNo,
      machine: diesClean_(opts.machine), ticket: '', ft: ft || 0, hrs: hrs || 0, source: 'manual', match: 'manual', by: who, note: String(opts.note || '').trim(), at: now.stamp };
    var ush = diesUseSheet_(ss); ush.appendRow(diesUseRow_(diesHeader_(ush), u));
    diesBumpLife_(ss, cur, u.ft, u.hrs, now, who);
    diesLog_(ss, now, 'usage', cur, u.machine, '', '', who, 'manual', 'Added ' + diesUsageText_(u.ft, u.hrs) + (u.note ? ' · ' + u.note : ''));
    return diesList();
  });
}

/**
 * Best-effort Label Traxx hook. rows: [{id (time card ID or run key — used to skip rows already applied), machine,
 *   start:'yyyy-MM-dd HH:mm' (shop time), ft (FootUsed), hrs, ticket, die (optional die # / DIE-<n> / DIE-<n>-<copy> if the export has one)}].
 * A row counts toward a die only when it names the die (or a copy). Machine + time matching is no longer used:
 * "scanned out" means out of inventory, not checked out to a press, so we cannot tell which die was on a machine.
 * Returns {applied, byDie, byMachine:0, ambiguous, unmatched, dupes}.
 */
function diesApplyUsage(rows, opts) {
  opts = opts || {};
  rows = (rows || []).filter(function (r) { return r && diesClean_(r.id); });
  return diesLocked_(function () {
    var ss = diesSs_(), rd = diesRead_(ss), who = diesMe_(opts.by || 'Label Traxx import'), now = diesNow_();
    var ush = diesUseSheet_(ss), uh = diesHeader_(ush), have = {}, uv = ush.getDataRange().getValues(), ui = diesIdx_(uh)['usage id'];
    for (var i = 1; i < uv.length; i++) have[diesKey_(uv[i][ui])] = 1;
    var res = { applied: 0, byDie: 0, byMachine: 0, ambiguous: 0, unmatched: 0, dupes: 0, ft: 0, hrs: 0 }, add = {}, out = [];
    rows.forEach(function (r) {
      var key = diesKey_(r.id);
      if (have[key]) { res.dupes++; return; }
      var ft = Math.max(0, diesNum_(r.ft) || 0), hrs = Math.max(0, diesNum_(r.hrs) || 0), d = null, how = '';
      if (diesClean_(r.die)) {
        var cp = diesFindCopy_(rd.copies, r.die);
        if (cp) d = rd.byId[cp.dieId];
        if (!d) d = diesCodeOwner_(rd.dies, r.die, null) || rd.dies.filter(function (x) { return diesKey_(x.dieNo) === diesKey_(r.die); })[0] || null;
        if (d) how = 'die field';
      }
      if (!d) { res.unmatched++; return; }
      have[key] = 1; res.byDie++; res.applied++; res.ft += ft; res.hrs += hrs;
      out.push(diesUseRow_(uh, { id: diesClean_(r.id), date: String(r.start || '').slice(0, 10), dieId: d.id, code: d.code, dieNo: d.dieNo, machine: diesClean_(r.machine),
        ticket: diesClean_(r.ticket), ft: ft, hrs: Math.round(hrs * 1000) / 1000, source: 'Label Traxx', match: how, by: who, note: '', at: now.stamp }));
      var a = add[d.id] = add[d.id] || { ft: 0, hrs: 0 }; a.ft += ft; a.hrs += hrs;
    });
    if (out.length) ush.getRange(ush.getLastRow() + 1, 1, out.length, uh.length).setValues(out);
    Object.keys(add).forEach(function (k) { diesBumpLife_(ss, rd.byId[k], add[k].ft, add[k].hrs, now, null); });
    if (out.length) diesLog_(ss, now, 'usage', { id: '', code: '', dieNo: '' }, '', '', '', who, 'manual',
      'Label Traxx: ' + res.applied + ' runs added to ' + Object.keys(add).length + ' dies (' + diesUsageText_(res.ft, res.hrs) + ')');
    res.ft = Math.round(res.ft); res.hrs = Math.round(res.hrs * 10) / 10;
    res.data = diesList();
    return res;
  });
}

// ---- life helpers
/** Recent completed lives (newest first) for the page. */
function diesListLives_(ss) {
  var by = diesReadLives_(ss), all = [];
  Object.keys(by).forEach(function (k) { by[k].forEach(function (l) { l.dieId = k; delete l._row; all.push(l); }); });
  return all.sort(function (a, b) { return String(b.retired).localeCompare(String(a.retired)); }).slice(0, 300);
}
function diesLifeSheet_(ss) { return diesMakeTab_(ss, DIES_CFG.LIFE_TAB, DIES_LIFE_COLS); }
function diesUseSheet_(ss) { return diesMakeTab_(ss, DIES_CFG.USE_TAB, DIES_USE_COLS); }
function diesCpSheet_(ss) { return diesMakeTab_(ss, DIES_CFG.CP_TAB, DIES_CP_COLS); }
function diesDay_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, DIES_CFG.TZ, 'yyyy-MM-dd');
  var m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(diesClean_(v));
  return m ? m[1] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2) : '';
}
function diesDaysBetween_(a, b) {
  var p = function (s) { var m = /^(\d{4})-(\d\d)-(\d\d)/.exec(s); return Date.UTC(+m[1], +m[2] - 1, +m[3]) / 86400000; };
  return Math.max(0, Math.round(p(b) - p(a)));
}
function diesUsageText_(ft, hrs) { return [ft ? Math.round(ft).toLocaleString('en-US') + ' ft' : '', hrs ? (Math.round(hrs * 10) / 10) + ' run hrs' : ''].filter(String).join(', ') || 'no usage'; }
function diesLifeText_(l) {
  return [l.days != null ? l.days + ' days in service' : 'in-service date unknown',
    l.ft != null ? Math.round(l.ft).toLocaleString('en-US') + ' ft (' + l.ftSrc + ')' : 'footage unknown',
    l.hrs != null ? (Math.round(l.hrs * 10) / 10) + ' run hrs (' + l.hrsSrc + ')' : ''].filter(String).join(', ');
}
function diesLifeRow_(header, l) {
  var map = { 'life id': l.id, 'die id': l.dieId, 'code': l.code, 'die #': l.dieNo, 'copy': l.copy, 'copy code': l.copyCode || l.code || '',
    'in service': l.inService || '', 'retired': l.retired,
    'days in service': l.days == null ? '' : l.days, 'life ft': l.ft == null ? '' : l.ft, 'ft source': l.ftSrc, 'life hrs': l.hrs == null ? '' : l.hrs, 'hrs source': l.hrsSrc,
    'label traxx ft': l.ltFt || 0, 'label traxx hrs': l.ltHrs || 0, 'manual ft': l.manFt == null ? '' : l.manFt, 'manual hrs': l.manHrs == null ? '' : l.manHrs,
    'replaced': l.replaced ? 'Yes' : 'No', 'reason': l.reason || '', 'by': l.by || '', 'note': l.note || '', 'recorded': l.at || '' };
  return header.map(function (hd) { var k = String(hd).trim().toLowerCase(); return k in map ? map[k] : ''; });
}
function diesUseRow_(header, u) {
  var map = { 'usage id': u.id, 'date': u.date, 'die id': u.dieId, 'code': u.code, 'die #': u.dieNo, 'machine': u.machine, 'ticket': u.ticket,
    'ft': u.ft, 'hrs': u.hrs, 'source': u.source, 'match': u.match, 'by': u.by, 'note': u.note, 'recorded': u.at };
  return header.map(function (hd) { var k = String(hd).trim().toLowerCase(); return k in map ? map[k] : ''; });
}
/** Completed lives by die id, oldest first. */
function diesReadLives_(ss) {
  var sh = ss.getSheetByName(DIES_CFG.LIFE_TAB), by = {};
  if (!sh || sh.getLastRow() < 2) return by;
  var vals = sh.getDataRange().getValues(), ix = diesIdx_(vals[0].map(String));
  var g = function (r, k) { var i = ix[k]; return i == null ? '' : r[i]; };
  for (var i = 1; i < vals.length; i++) {
    var r = vals[i], dieId = diesClean_(g(r, 'die id')); if (!dieId) continue;
    (by[dieId] = by[dieId] || []).push({ id: diesClean_(g(r, 'life id')), copy: diesNum_(g(r, 'copy')), code: diesClean_(g(r, 'code')), copyCode: diesClean_(g(r, 'copy code')),
      inService: diesDay_(g(r, 'in service')), retired: diesDay_(g(r, 'retired')),
      days: diesNum_(g(r, 'days in service')), ft: diesNum_(g(r, 'life ft')), ftSrc: diesClean_(g(r, 'ft source')), hrs: diesNum_(g(r, 'life hrs')), hrsSrc: diesClean_(g(r, 'hrs source')),
      replaced: /^y/i.test(String(g(r, 'replaced'))), reason: diesClean_(g(r, 'reason')), by: diesClean_(g(r, 'by')), note: diesClean_(g(r, 'note')), _row: i + 1 });
  }
  Object.keys(by).forEach(function (k) { by[k].sort(function (a, b) { return String(a.retired).localeCompare(String(b.retired)) || a._row - b._row; }); });
  return by;
}
/** Last / Avg life from the completed lives (averages only over lives where that measure is known). */
function diesLifeStats_(d, lives) {
  var avg = function (k) { var xs = lives.map(function (l) { return l[k]; }).filter(function (x) { return x != null; }); return xs.length ? xs.reduce(function (a, b) { return a + b; }, 0) / xs.length : null; };
  var last = lives[lives.length - 1] || null;
  d.lives = lives.length;
  d.lastFt = last ? last.ft : null; d.lastHrs = last ? last.hrs : null; d.lastDays = last ? last.days : null;
  d.lastSrc = last ? [last.ft != null ? 'ft: ' + last.ftSrc : '', last.hrs != null ? 'hrs: ' + last.hrsSrc : ''].filter(String).join(', ') : '';
  var r = function (x, n) { return x == null ? null : Math.round(x * n) / n; };
  d.avgFt = r(avg('ft'), 1); d.avgHrs = r(avg('hrs'), 10); d.avgDays = r(avg('days'), 10);
  return d;
}
function diesBumpLife_(ss, d, ft, hrs, now, who) {
  var rd = diesRead_(ss), x = rd.byId[d.id], sh = diesSheet_(ss), ix = diesIdx_(rd.header);
  if (!x) return;
  if (ix['current life ft'] != null) sh.getRange(x._row, ix['current life ft'] + 1).setValue(Math.round((x.curFt + (ft || 0)) * 10) / 10);
  if (ix['current life hrs'] != null) sh.getRange(x._row, ix['current life hrs'] + 1).setValue(Math.round((x.curHrs + (hrs || 0)) * 1000) / 1000);
}

// ---------------------------------------------------------------- one-time setup (run from the editor)

/** Create "Dies" + "Die Log" + "Die Copies" + life tabs, add any missing columns, and import the Legend's label dies once. Safe to re-run. */
function diesSetup() {
  var ss = diesSs_();
  diesSheet_(ss); diesLogSheet_(ss); diesCpSheet_(ss); diesLifeSheet_(ss); diesUseSheet_(ss);
  var n = diesRead_(ss).dies.length;
  if (n) {
    var fixed = diesBackfillCodes_(ss);
    return diesOut_('Dies tab already has ' + n + ' dies — not re-importing (use the dashboard\'s "Import new dies from Legend" for new ones).' +
      (fixed ? ' Gave ' + fixed + ' dies without a code a new code.' : ''));
  }
  var r = diesImportLegend('');
  return diesOut_('Imported ' + r.added.length + ' label dies from the ' + r.source + ' (' + diesRange_(r.added) + ').' +
    (r.skipped.length ? ' Skipped ' + r.skipped.length + ' Legend rows without a usable Die #: ' + r.skipped.slice(0, 10).join('; ') : ''));
}

/**
 * v2 -> v3 (per-copy scan in / out): creates "Die Copies", sets Qty to the number of copies currently
 * scanned in (0 for every existing die, since none have been scanned in yet), fills blank # Across cells
 * from the Legend's "6K Across", and sets blank # Around to 1 when the second number in Size is >= 8 inches.
 * Any leftover "Die Checkouts" rows (or v1 "Checked out" statuses) are REPORTED, not deleted.
 * Safe to re-run (a second run reports nothing to do, and does not overwrite Across / Around that already have a value).
 */
function diesMigrateV3() {
  var ss = diesSs_();
  return diesLocked_(function () {
    var sh0 = ss.getSheetByName(DIES_CFG.TAB), added = sh0 ? diesEnsureCols_(sh0, DIES_COLS) : [], cpNew = !ss.getSheetByName(DIES_CFG.CP_TAB);
    diesSheet_(ss); diesLogSheet_(ss); diesCpSheet_(ss); diesLifeSheet_(ss); diesUseSheet_(ss);
    var sh = diesSheet_(ss), rd = diesRead_(ss), ix = diesIdx_(rd.header), vals = sh.getDataRange().getValues();
    var qtySet = 0, qtyAlready = 0, acrossSet = 0, acrossHad = 0, acrossNone = 0, aroundSet = 0, aroundHad = 0, aroundBlank = 0, aroundFail = [];
    var v1Out = [], who = diesMe_('migration'), now = diesNow_();
    var byLeg = {}, legendErr = '';
    try {
      var leg = diesReadLegend_();
      leg.dies.forEach(function (x) { byLeg[diesKey_(x.dieNo)] = x; });
    } catch (e) { legendErr = String(e); }
    var coRep = diesReportCheckouts_(ss);
    rd.dies.forEach(function (d) {
      var row = vals[d._row - 1] || [];
      var rawQ = ix['qty'] != null ? row[ix['qty']] : '';
      var want = d.qty; // already the In-copy count (0 when the Copies tab is empty)
      var rawN = diesNum_(rawQ);
      if (rawN === want || (want === 0 && (rawQ === '' || rawQ == null))) qtyAlready++;
      else { sh.getRange(d._row, ix['qty'] + 1).setValue(want); qtySet++; }
      var st = diesClean_(ix['status'] != null ? row[ix['status']] : '');
      if (/^checked\s*out$/i.test(st)) v1Out.push(d.dieNo + ' (' + (diesClean_(ix['checked out to'] != null ? row[ix['checked out to']] : '') || '?') + ')');
      var to = diesClean_(ix['checked out to'] != null ? row[ix['checked out to']] : '');
      var byv = diesClean_(ix['checked out by'] != null ? row[ix['checked out by']] : '');
      var at = diesClean_(ix['checked out at'] != null ? row[ix['checked out at']] : '');
      if (to || byv || at || /^checked\s*out$/i.test(st) || / of /.test(st) || /^all (in|out)$/i.test(st) || /^in$|^out$/i.test(st)) {
        if (ix['status'] != null) sh.getRange(d._row, ix['status'] + 1).setValue(want ? want + ' in' : 'None in');
        if (ix['checked out to'] != null) sh.getRange(d._row, ix['checked out to'] + 1).setValue('');
        if (ix['checked out by'] != null) sh.getRange(d._row, ix['checked out by'] + 1).setValue('');
        if (ix['checked out at'] != null) sh.getRange(d._row, ix['checked out at'] + 1).setValue('');
      } else if (ix['status'] != null && st !== (want ? want + ' in' : 'None in')) {
        sh.getRange(d._row, ix['status'] + 1).setValue(want ? want + ' in' : 'None in');
      }
      var curAc = d.across, legD = byLeg[diesKey_(d.dieNo)];
      if (curAc != null) acrossHad++;
      else if (legD && legD.across != null) { sh.getRange(d._row, ix['# across'] + 1).setValue(legD.across); acrossSet++; }
      else acrossNone++;
      if (d.around != null) aroundHad++;
      else {
        var ar = diesAroundFromSize_(d.size);
        if (d.size && !ar.parsed) aroundFail.push(d.dieNo + ' ("' + d.size + '")');
        if (ar.around === 1) { sh.getRange(d._row, ix['# around'] + 1).setValue(1); aroundSet++; }
        else aroundBlank++;
      }
    });
    var n = diesRead_(ss).dies.length;
    var msg = 'Dies v3 migration: ' + (added.length ? 'columns added: ' + added.join(', ') : 'columns added: none') +
      '; "' + DIES_CFG.CP_TAB + '" tab ' + (cpNew ? 'created' : 'already there') +
      '; Qty set to In-copy count on ' + qtySet + ' dies (' + qtyAlready + ' already matched)' +
      '; Across filled from Legend 6K Across on ' + acrossSet + ' dies (' + acrossHad + ' already had a value, ' + acrossNone + ' had no Legend value' +
      (legendErr ? '; could not read the Legend: ' + legendErr : '') + ')' +
      '; Around set to 1 on ' + aroundSet + ' dies (second number in Size >= 8 in; ' + aroundBlank + ' left blank; ' + aroundHad + ' already had a value; unparseable sizes: ' +
      (aroundFail.length ? aroundFail.join(', ') : 'none') + ')' +
      '; "Die Checkouts" open rows: ' + (coRep.length ? coRep.length + ' (' + coRep.join('; ') + ') — LEFT IN PLACE, not deleted' : 'none') +
      '; v1 check-out statuses: ' + (v1Out.length ? v1Out.length + ' (' + v1Out.join(', ') + ') — reported only' : 'none') +
      '. ' + n + ' dies.';
    if (qtySet || acrossSet || aroundSet || coRep.length || v1Out.length)
      diesLog_(ss, now, 'migrate', { id: '', code: '', dieNo: '' }, '', '', '', who, 'manual', msg);
    return diesOut_(msg);
  });
}
/** Dry run of diesPatchIndex: reports whether the live page can be patched, changes nothing. */
function diesPreviewPatch() {
  var html = DriveApp.getFileById(DIES_CFG.INDEX_FILE_ID).getBlob().getDataAsString('UTF-8');
  var n = html.split('\n').length;
  if (diesHasVersion_(html)) return diesOut_('Live page already has the Dies add-on ' + DIES_CFG.VERSION + ' (' + n + ' lines) — nothing to do.');
  if (!diesHasSpareParts_(html)) return diesOut_('STOP: the live page does not have the Spare Parts v2 add-on, which Dies needs. Patch Spare Parts v2 first.');
  var base = diesStrip_(html), out = diesApplyPatch_(base, diesUi_());
  return diesOut_('OK: live page ' + n + ' lines, ' + (base === html ? 'no Dies add-on yet' : 'older Dies add-on found (will be replaced)') +
    ' -> patched ' + out.split('\n').length + ' lines.');
}

/** Back up the live page in Drive, then put the Dies UI in it (replacing any older Dies block). */
function diesPatchIndex() {
  var file = DriveApp.getFileById(DIES_CFG.INDEX_FILE_ID);
  var html = file.getBlob().getDataAsString('UTF-8');
  if (diesHasVersion_(html)) return diesOut_('Already patched with Dies ' + DIES_CFG.VERSION + ' — nothing changed.');
  if (!diesHasSpareParts_(html)) throw new Error('The live page does not have the Spare Parts v2 add-on, which Dies needs.');
  var out = diesApplyPatch_(diesStrip_(html), diesUi_());
  var stamp = Utilities.formatDate(new Date(), DIES_CFG.TZ, 'yyyy-MM-dd HHmm');
  var backup = file.makeCopy(file.getName().replace(/\.html$/i, '') + ' (backup ' + stamp + ' before dies ' + DIES_CFG.VERSION + ').html');
  file.setContent(out);
  return diesOut_('Patched: ' + html.split('\n').length + ' -> ' + out.split('\n').length + ' lines. Backup file id: ' + backup.getId());
}

function diesOut_(msg) { try { Logger.log(msg); } catch (e) {} return msg; }
function diesUi_() { return HtmlService.createHtmlOutputFromFile(DIES_CFG.UI_FILE).getContent(); }
function diesJsMarker_() { return '// ===== ' + DIES_CFG.MARK + ' js ' + DIES_CFG.VERSION + ' ====='; }
/** Dies reuses the Spare Parts add-on's QR / Code 128 / beep helpers, so that add-on (v2 or later) must be on the page. */
function diesHasSpareParts_(html) { return html.indexOf('SPARE-PARTS-ADDON js') >= 0 && html.indexOf('function spQrSvg(') >= 0; }
function diesHasVersion_(html) { return html.indexOf(diesJsMarker_()) >= 0; }

/** Pure: remove a Dies block inserted by any version of diesApplyPatch_ (other add-ons are left alone). */
function diesStrip_(html) {
  var cssMark = '/* ' + DIES_CFG.MARK + ' css */', cssEnd = '/* end ' + DIES_CFG.MARK + ' css */';
  var a = html.indexOf(cssMark), b = html.indexOf(cssEnd);
  if (a >= 0 && b > a) html = html.slice(0, a) + html.slice(b + cssEnd.length + 1);
  var endMark = '// ===== end ' + DIES_CFG.MARK + ' =====';
  var j0 = html.indexOf('\n// ===== ' + DIES_CFG.MARK + ' js'), j1 = html.indexOf(endMark);
  if (j0 >= 0 && j1 > j0) html = html.slice(0, j0) + html.slice(j1 + endMark.length);
  return html;
}

/** Pure: insert the Dies CSS right after the page's first <style> tag and its JS just before the final init(); call. */
function diesApplyPatch_(html, ui) {
  function between(s, open, close, useLast) {
    var a = s.indexOf(open); if (a < 0) return null; a += open.length;
    var b = useLast ? s.lastIndexOf(close) : s.indexOf(close, a); return b > a ? s.slice(a, b) : null;
  }
  var cssBlock = between(ui, '<style id="dies-css">', '</style>', false);
  var jsBlock = between(ui, '<script id="dies-js">', '</script>', true);
  if (cssBlock == null || jsBlock == null) throw new Error('DiesUI file is missing its <style id="dies-css"> or <script id="dies-js"> block.');
  if (html.indexOf(DIES_CFG.MARK) >= 0) throw new Error('Page still has a Dies block — strip it first.');
  // CSS goes right after the page's first <style> tag (not before </style>, where the Spare Parts block sits),
  // so re-patching either add-on never touches the other one's block.
  var sm = /<style[^>]*>\n?/.exec(html);
  if (!sm || html.indexOf('</style>') < sm.index) throw new Error('Live page has no <style> block — patch by hand.');
  var si = sm.index + sm[0].length;
  html = html.slice(0, si) + '/* ' + DIES_CFG.MARK + ' css */\n' + cssBlock.replace(/^\n+|\s+$/g, '') + '\n/* end ' + DIES_CFG.MARK + ' css */\n' + html.slice(si);
  var re = /\n[ \t]*init\(\);[ \t]*\r?\n/g, m, last = -1;
  while ((m = re.exec(html))) last = m.index;
  if (last < 0) throw new Error('Live page has no top-level "init();" line — patch by hand.');
  html = html.slice(0, last) + '\n' + diesJsMarker_() + '\n' + jsBlock.replace(/^\n+|\s+$/g, '') + '\n// ===== end ' + DIES_CFG.MARK + ' =====' + html.slice(last);
  return html;
}

// ---------------------------------------------------------------- Legend

/** Label dies from the LEGEND tab: rows under the "LABELS" header (column A) up to the next section header. */
function diesReadLegend_() {
  var vals, source = 'Production Schedule LEGEND tab';
  try {
    var sh = SpreadsheetApp.openById(DIES_CFG.LEGEND_ID).getSheetByName(DIES_CFG.LEGEND_TAB);
    if (!sh) throw new Error('no tab ' + DIES_CFG.LEGEND_TAB);
    vals = sh.getDataRange().getDisplayValues();
  } catch (e) {
    var fb = DIES_SEED_FALLBACK.map(function (r) { return { dieNo: r[0], size: r[1], note: r[2] || '', across: null }; });
    return { dies: fb, skipped: [], source: 'built-in Nov 18 snapshot (couldn\'t read the Legend: ' + e + ')' };
  }
  var p = diesParseLegend_(vals);
  return { dies: p.dies, skipped: p.skipped, source: source };
}

/** Pure parser (tested): finds "Die #", size, Notes and "6K Across" columns from the header row; skips rows with no Die #. */
function diesParseLegend_(vals) {
  var head = (vals[0] || []).map(function (v) { return String(v).trim().toLowerCase(); });
  var col = function (re, dflt) { for (var i = 0; i < head.length; i++) if (re.test(head[i])) return i; return dflt; };
  var cDie = col(/^die\s*#|^die\s*no|^die\s*number/, 2), cSize = col(/height\s*x\s*width|across\s*x\s*around|^size$/, 1), cNote = col(/^notes?$/, 12);
  var cAcross = col(/^6k\s*across$/, -1);
  var inLab = false, dies = [], skipped = [], seen = {};
  for (var r = 1; r < vals.length; r++) {
    var row = vals[r] || [], a = String(row[0] == null ? '' : row[0]).trim();
    if (a) { inLab = a.toUpperCase() === DIES_CFG.LEGEND_SECTION; continue; }
    if (!inLab) continue;
    var die = diesClean_(row[cDie]), size = diesClean_(row[cSize]), note = diesClean_(row[cNote]);
    if (!die && !size) continue;
    if (/height|across|around|width/i.test(size) && !/\d/.test(die)) continue;  // a repeated header row
    if (!/^[A-Za-z]{0,3}\d+[A-Za-z0-9-]*$/.test(die)) { skipped.push('row ' + (r + 1) + ': "' + (die || '(blank)') + '" ' + size); continue; }
    if (seen[diesKey_(die)]) { skipped.push('row ' + (r + 1) + ': duplicate Die # ' + die); continue; }
    seen[diesKey_(die)] = 1;
    var across = cAcross >= 0 ? diesNum_(row[cAcross]) : null;
    dies.push({ dieNo: die, size: size, note: note, across: across });
  }
  return { dies: dies, skipped: skipped };
}

function diesSs_() {
  var ss = DIES_CFG.DATA_SHEET_ID ? SpreadsheetApp.openById(DIES_CFG.DATA_SHEET_ID) : SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('Dies: no bound spreadsheet — set DIES_CFG.DATA_SHEET_ID.');
  return ss;
}
function diesMakeTab_(ss, name, cols) {
  var sh = ss.getSheetByName(name);
  if (!sh) sh = ss.insertSheet(name);
  if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, cols.length).setValues([cols]).setFontWeight('bold');
    sh.setFrozenRows(1);
    if (name !== DIES_CFG.LOG_TAB) diesTextFormat_(sh);
  }
  diesEnsureCols_(sh, cols);
  return sh;
}
function diesSheet_(ss) { return diesMakeTab_(ss, DIES_CFG.TAB, DIES_COLS); }
function diesLogSheet_(ss) { return diesMakeTab_(ss, DIES_CFG.LOG_TAB, DIES_LOG_COLS); }
function diesCoSheet_(ss) { return diesMakeTab_(ss, DIES_CFG.CO_TAB, DIES_CO_COLS); }
function diesHeader_(sh) { return sh.getRange(1, 1, 1, Math.max(1, sh.getLastColumn())).getValues()[0].map(String); }

/** Append any of cols missing from row 1 after the last header cell. Never moves or rewrites existing cells. */
function diesEnsureCols_(sh, cols) {
  var lastCol = Math.max(1, sh.getLastColumn());
  var header = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(function (v) { return String(v).trim().toLowerCase(); });
  while (lastCol > 1 && !header[lastCol - 1]) lastCol--;
  var added = [];
  cols.forEach(function (c) {
    if (header.indexOf(c.toLowerCase()) >= 0) return;
    lastCol++;
    sh.getRange(1, lastCol).setValue(c).setFontWeight('bold');
    header[lastCol - 1] = c.toLowerCase();
    added.push(c);
  });
  if (added.length && sh.getName() !== DIES_CFG.LOG_TAB) diesTextFormat_(sh);
  return added;
}
function diesTextFormat_(sh) {
  var lastCol = Math.max(1, sh.getLastColumn());
  var header = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(function (v) { return String(v).trim().toLowerCase(); });
  var rows = Math.max(sh.getMaxRows(), 2);
  DIES_TEXT_COLS.forEach(function (c) { var i = header.indexOf(c.toLowerCase()); if (i >= 0) sh.getRange(1, i + 1, rows, 1).setNumberFormat('@'); });
  if (sh.getName() !== DIES_CFG.TAB) ['code', 'die #', 'in service', 'retired', 'date', 'usage id', 'first scanned', 'last scanned', 'copy id', 'last machine'].forEach(function (c) { var i = header.indexOf(c); if (i >= 0) sh.getRange(1, i + 1, rows, 1).setNumberFormat('@'); });
}
function diesIdx_(header) { var ix = {}; header.forEach(function (hd, i) { ix[String(hd).trim().toLowerCase()] = i; }); return ix; }

function diesBackfillCodes_(ss) {
  return diesLocked_(function () {
    var rd = diesRead_(ss), ix = diesIdx_(rd.header), sh = diesSheet_(ss), n = 0;
    rd.dies.forEach(function (d) {
      if (d.code) return;
      d.code = diesNextCode_(rd.dies, d.dieNo);
      sh.getRange(d._row, ix['code'] + 1).setValue(d.code); n++;
    });
    return n;
  });
}

function diesReadLog_(ss, limit) {
  var sh = diesLogSheet_(ss), last = sh.getLastRow();
  if (last < 2) return [];
  var start = Math.max(2, last - limit + 1);
  var header = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0], ix = diesIdx_(header);
  var vals = sh.getRange(start, 1, last - start + 1, header.length).getValues();
  var g = function (r, k) { var i = ix[k.toLowerCase()]; var v = i == null ? '' : r[i]; return v instanceof Date ? Utilities.formatDate(v, DIES_CFG.TZ, k === 'Date' ? 'yyyy-MM-dd' : 'yyyy-MM-dd HH:mm') : String(v); };
  return vals.map(function (r) {
    return { date: g(r, 'Date'), time: g(r, 'Time'), action: g(r, 'Action'), dieId: g(r, 'Die ID'), code: g(r, 'Code'), dieNo: g(r, 'Die #'),
      machine: g(r, 'Machine'), from: g(r, 'From'), to: g(r, 'To'), by: g(r, 'By'), via: g(r, 'Via'), note: g(r, 'Note') };
  }).reverse();
}

function diesLog_(ss, now, action, d, machine, from, to, who, via, note) {
  var sh = diesLogSheet_(ss);
  var header = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
  var map = { 'date': now.date, 'time': now.stamp, 'action': action, 'die id': d.id || '', 'code': d.code || '', 'die #': d.dieNo || '',
    'machine': machine || '', 'from': from || '', 'to': to || '', 'by': who, 'via': via || '', 'note': note || '' };
  sh.appendRow(header.map(function (hd) { var k = String(hd).trim().toLowerCase(); return k in map ? map[k] : ''; }));
}

// ---- copies (v3)

function diesCopyCode_(dieNo, n) {
  var base = DIES_CFG.CODE_PREFIX + (diesKey_(dieNo).replace(/[^A-Z0-9-]+/g, '-').replace(/^-+|-+$/g, '') || 'X');
  return base + '-' + n;
}
/** Parse DIE-<die#>-<n>. Returns {dieNo, n, code} or null. */
function diesParseCopyCode_(code) {
  var c = diesKey_(code), m = /^DIE-(.+)-(\d+)$/.exec(c);
  return m ? { dieNo: m[1], n: +m[2], code: c } : null;
}
function diesFindCopy_(copies, code) {
  var k = diesKey_(code);
  if (!k) return null;
  for (var i = 0; i < (copies || []).length; i++) if (diesKey_(copies[i].code) === k) return copies[i];
  return null;
}
function diesNextCopyNo_(copies) {
  var max = 0;
  (copies || []).forEach(function (c) { if (c.n > max) max = c.n; });
  return max + 1;
}
function diesCpId_() { return 'P' + Utilities.getUuid().replace(/-/g, '').slice(0, 10).toUpperCase(); }
function diesCpRow_(header, c) {
  var map = { 'copy id': c.id, 'die id': c.dieId, 'code': c.code || '', 'die #': c.dieNo || '', 'copy': c.n, 'status': c.status || DIES_OUT,
    'first scanned': c.firstScanned || '', 'last scanned': c.lastScanned || '', 'last machine': c.lastMachine || '',
    'in service': c.inService || '', 'by': c.by || '', 'via': c.via || '', 'note': c.note || '' };
  return header.map(function (hd) { var k = String(hd).trim().toLowerCase(); return k in map ? map[k] : ''; });
}
function diesWriteCopy_(ss, c) {
  var sh = diesCpSheet_(ss), header = diesHeader_(sh), row = diesCpRow_(header, c);
  if (c._row) sh.getRange(c._row, 1, 1, row.length).setValues([row]);
  else { sh.appendRow(row); c._row = sh.getLastRow(); }
  return c;
}
/** status is In (In Stock) or Out (In Use). first-scanned and in-service are set at creation. */
function diesNewCopyStatus_(inUse, indexInBatch) { return (inUse === 0 && !indexInBatch) ? DIES_OUT : DIES_IN; }
function diesStatusLabel_(st) { return st === DIES_IN ? 'In Stock' : st === DIES_OUT ? 'In Use' : st === DIES_RETIRED ? 'Retired' : String(st || ''); }
function diesCreateCopy_(ss, die, n, who, now, via, note, status) {
  var st = status === DIES_IN ? DIES_IN : DIES_OUT;
  var c = { id: diesCpId_(), dieId: die.id, code: diesCopyCode_(die.dieNo, n), dieNo: die.dieNo, n: n, status: st,
    firstScanned: now.stamp, lastScanned: now.stamp, lastMachine: '', inService: now.date, by: who, via: via || 'manual', note: note || '' };
  return diesWriteCopy_(ss, c);
}
function diesDeleteCopyRows_(ss, copies) {
  var sh = diesCpSheet_(ss);
  (copies || []).filter(function (c) { return c._row; }).map(function (c) { return c._row; })
    .sort(function (a, b) { return b - a; }).forEach(function (r) { sh.deleteRow(r); });
}
function diesReadCopies_(ss) {
  var sh = ss.getSheetByName(DIES_CFG.CP_TAB), by = {}, all = [];
  if (!sh || sh.getLastRow() < 2) return { by: by, all: all };
  var vals = sh.getDataRange().getValues(), ix = diesIdx_((vals[0] || DIES_CP_COLS).map(String));
  var g = function (r, k) { var i = ix[k]; return i == null ? '' : r[i]; };
  for (var i = 1; i < vals.length; i++) {
    var r = vals[i], dieId = diesClean_(g(r, 'die id')), code = diesClean_(g(r, 'code'));
    if (!dieId && !code) continue;
    var st = diesClean_(g(r, 'status')) || DIES_OUT;
    if (!/^in$|^out$|^retired$/i.test(st)) st = DIES_OUT;
    else st = st.charAt(0).toUpperCase() + st.slice(1).toLowerCase();
    if (st === 'Retired') st = DIES_RETIRED;
    var c = { id: diesClean_(g(r, 'copy id')) || ('prow' + (i + 1)), dieId: dieId, code: code, dieNo: diesClean_(g(r, 'die #')),
      n: diesNum_(g(r, 'copy')) || (diesParseCopyCode_(code) ? diesParseCopyCode_(code).n : 0),
      status: st, firstScanned: diesStamp_(g(r, 'first scanned')), lastScanned: diesStamp_(g(r, 'last scanned')),
      lastMachine: diesClean_(g(r, 'last machine')), inService: diesDay_(g(r, 'in service')),
      by: diesClean_(g(r, 'by')), via: diesClean_(g(r, 'via')), note: diesClean_(g(r, 'note')), _row: i + 1 };
    all.push(c);
    (by[dieId] = by[dieId] || []).push(c);
  }
  Object.keys(by).forEach(function (k) { by[k].sort(function (a, b) { return (a.n || 0) - (b.n || 0) || a._row - b._row; }); });
  return { by: by, all: all };
}
/** Move a copy to In (In Stock) or Out (In Use). No-op if it is already there. Must not be retired. Qty is rewritten. */
function diesMoveCopy_(ss, die, cp, target, machine, who, now, via, note) {
  if (cp.status === DIES_RETIRED) throw new Error('Copy ' + cp.code + ' is retired and cannot be moved.');
  var next = target === DIES_IN ? DIES_IN : DIES_OUT;
  if (cp.status === next) {
    return { ok: true, unchanged: true, copy: diesPublicCopy_(cp), die: diesPublic_(die), from: cp.status, to: next,
      msg: cp.code + ' is already ' + diesStatusLabel_(next) + '.' };
  }
  var rec = { id: cp.id, dieId: die.id, code: cp.code, dieNo: die.dieNo, n: cp.n, status: next,
    firstScanned: cp.firstScanned || now.stamp, lastScanned: now.stamp,
    lastMachine: diesClean_(machine) || cp.lastMachine || '',
    inService: next === DIES_OUT ? ((via || 'scan') === 'scan' ? now.date : (cp.inService || now.date)) : cp.inService, // MIS: a scan into use starts a new life
    by: who, via: via || 'scan', note: note || '', _row: cp._row };
  diesWriteCopy_(ss, rec);
  var after = diesRead_(ss).byId[die.id];
  diesWriteQty_(ss, after, now, who);
  after = diesRead_(ss).byId[die.id];
  var act = next === DIES_OUT ? 'inuse' : 'instock';
  diesLog_(ss, now, act, { id: die.id, code: rec.code, dieNo: die.dieNo }, rec.lastMachine, cp.status, next, who, via || 'scan',
    'Moved ' + rec.code + ' to ' + diesStatusLabel_(next) + ' · In stock ' + die.qty + ' → ' + after.qty + ' · In use ' + die.inUse + ' → ' + after.inUse +
    (rec.lastMachine ? ' · ' + rec.lastMachine : '') + (note ? ' · ' + note : ''));
  return { ok: true, copy: diesPublicCopy_(rec), die: diesPublic_(after), from: cp.status, to: next };
}
function diesWriteQty_(ss, d, now, who) {
  var rd = diesRead_(ss), x = rd.byId[d.id], sh = diesSheet_(ss), ix = diesIdx_(rd.header);
  if (!x) return;
  var set = function (k, v) { if (ix[k] != null) sh.getRange(x._row, ix[k] + 1).setValue(v); };
  set('qty', x.qty); set('status', x.statusText); set('in service', (x.inService || []).join(', '));
  set('updated', now.stamp); set('updated by', who);
}
function diesPickRetireCopy_(d, opts) {
  var active = (d.copies || []).filter(function (c) { return c.status !== DIES_RETIRED; });
  if (!active.length) return null;
  if (opts.copyId) return active.filter(function (c) { return c.id === opts.copyId; })[0] || d.copies.filter(function (c) { return c.id === opts.copyId; })[0] || null;
  if (diesClean_(opts.copyCode)) return diesFindCopy_(d.copies, opts.copyCode);
  if (opts.copy != null && opts.copy !== '') {
    var n = Math.floor(diesNum_(opts.copy));
    return active.filter(function (c) { return c.n === n; })[0] || d.copies.filter(function (c) { return c.n === n; })[0] || null;
  }
  // Prefer the copy in service longest (earliest first-scan-in). Copies that have never been scanned in are last resort.
  var withDate = active.filter(function (c) { return c.inService; });
  var pool = withDate.length ? withDate : active;
  var best = pool[0];
  pool.forEach(function (c) { if ((c.inService || '') < (best.inService || '')) best = c; });
  return best;
}

/** Leftover v2 checkout rows, as "DIE-2001 → GM HS by hugh@… at 2026-11-18 12:40". Does not create or change the tab. */
function diesReportCheckouts_(ss) {
  var sh = ss.getSheetByName(DIES_CFG.CO_TAB), out = [];
  if (!sh || sh.getLastRow() < 2) return out;
  var vals = sh.getDataRange().getValues(), ix = diesIdx_((vals[0] || []).map(String));
  var g = function (r, k) { var i = ix[k]; return i == null ? '' : r[i]; };
  for (var i = 1; i < vals.length; i++) {
    var r = vals[i], code = diesClean_(g(r, 'code')) || diesClean_(g(r, 'die #')), mach = diesClean_(g(r, 'machine'));
    if (!code && !mach && !diesClean_(g(r, 'checkout id')) && !diesClean_(g(r, 'die id'))) continue;
    out.push((code || '?') + ' → ' + (mach || '?') +
      (diesClean_(g(r, 'by')) ? ' by ' + diesClean_(g(r, 'by')) : '') +
      (diesStamp_(g(r, 'at')) ? ' at ' + diesStamp_(g(r, 'at')) : ''));
  }
  return out;
}

function diesRead_(ss) {
  var sh = diesSheet_(ss), vals = sh.getDataRange().getValues();
  var header = (vals[0] || DIES_COLS).map(String), ix = diesIdx_(header);
  var g = function (r, k) { var i = ix[k.toLowerCase()]; return i == null ? '' : r[i]; };
  var cp = diesReadCopies_(ss), dies = [], byId = {}, copies = cp.all.slice();
  for (var i = 1; i < vals.length; i++) {
    var r = vals[i], dieNo = diesClean_(g(r, 'Die #'));
    if (!dieNo) continue;
    var d = {
      id: diesClean_(g(r, 'ID')) || ('row' + (i + 1)), code: diesClean_(g(r, 'Code')), altCodes: diesSplit_(g(r, 'Alt Codes')),
      dieNo: dieNo, size: diesClean_(g(r, 'Size')), around: diesNum_(g(r, '# Around')), across: diesNum_(g(r, '# Across')),
      manufacturer: diesClean_(g(r, 'Manufacturer')), type: diesClean_(g(r, 'Type')), location: diesClean_(g(r, 'Location')),
      notes: String(g(r, 'Notes') || '').trim(), source: diesClean_(g(r, 'Source')),
      updated: diesStamp_(g(r, 'Updated')), updatedBy: diesClean_(g(r, 'Updated By')), _row: i + 1,
      curFt: diesNum_(g(r, 'Current Life Ft')) || 0, curHrs: diesNum_(g(r, 'Current Life Hrs')) || 0,
      lastFt: diesNum_(g(r, 'Last Life Ft')), lastHrs: diesNum_(g(r, 'Last Life Hrs')), lastDays: diesNum_(g(r, 'Last Life Days')), lastSrc: diesClean_(g(r, 'Last Life Source')),
      avgFt: diesNum_(g(r, 'Avg Life Ft')), avgHrs: diesNum_(g(r, 'Avg Life Hrs')), avgDays: diesNum_(g(r, 'Avg Life Days')), lives: diesNum_(g(r, 'Lives Count')) || 0
    };
    d.copies = (cp.by[d.id] || []).slice();
    diesCount_(d);
    dies.push(d); byId[d.id] = d;
  }
  return { dies: dies, byId: byId, header: header, copies: copies };
}

/** Qty = In Stock (status In). inUse = In Use (status Out, including never-scanned copies). Retired counts in neither. */
function diesCount_(d) {
  d.copies = d.copies || [];
  d.registered = d.copies.filter(function (c) { return c.status !== DIES_RETIRED; }).length;
  d.qty = d.copies.filter(function (c) { return c.status === DIES_IN; }).length;
  d.inUse = d.copies.filter(function (c) { return c.status === DIES_OUT; }).length;
  d.inService = d.copies.filter(function (c) { return c.status === DIES_IN || c.status === DIES_OUT; }).map(function (c) { return c.inService || ''; });
  d.statusText = (!d.qty && !d.inUse) ? 'None in stock' : (d.qty + ' in stock · ' + d.inUse + ' in use');
  d.status = d.statusText; d.outTo = ''; d.outBy = ''; d.outAt = '';
  return d;
}
function diesNorm_(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]/g, ''); }
function diesRow_(header, d) {
  diesCount_(d);
  var map = { 'id': d.id, 'code': d.code || '', 'alt codes': (d.altCodes || []).join(', '), 'die #': d.dieNo, 'size': d.size || '',
    '# around': d.around == null ? '' : d.around, '# across': d.across == null ? '' : d.across, 'manufacturer': d.manufacturer || '',
    'type': d.type || '', 'location': d.location || '', 'status': d.statusText, 'checked out to': '',
    'checked out by': '', 'checked out at': '', 'notes': d.notes || '', 'source': d.source || '',
    'updated': d.updated || '', 'updated by': d.updatedBy || '', 'qty': d.qty || 0,
    'in service': (d.inService || []).map(function (s) { return s || '?'; }).join(', '),
    'current life ft': d.curFt || 0, 'current life hrs': d.curHrs || 0, 'last life ft': d.lastFt == null ? '' : d.lastFt, 'last life hrs': d.lastHrs == null ? '' : d.lastHrs,
    'last life days': d.lastDays == null ? '' : d.lastDays, 'last life source': d.lastSrc || '', 'avg life ft': d.avgFt == null ? '' : d.avgFt,
    'avg life hrs': d.avgHrs == null ? '' : d.avgHrs, 'avg life days': d.avgDays == null ? '' : d.avgDays, 'lives count': d.lives || 0 };
  return header.map(function (hd) { var k = String(hd).trim().toLowerCase(); return k in map ? map[k] : ''; });
}
function diesCloneDie_(d) {
  var o = {};
  Object.keys(d).forEach(function (k) { o[k] = d[k]; });
  o.copies = (d.copies || []).slice();
  return o;
}

// ---------------------------------------------------------------- size / around rule

/**
 * Parse one side of a size (inches or mm). Accepts 8, 8.25, 8.5", 3 1/2, 3-1/2, 1/2, 90mm.
 * Millimetres are converted to inches (/ 25.4) because the Around threshold of 8 is in inches.
 */
function diesParseMeasure_(s) {
  s = diesClean_(s).replace(/['"\u2033]+/g, '').replace(/\s*in(ch(es)?)?\s*$/i, '').trim();
  if (!s) return null;
  var mm = /mm$/i.test(s);
  if (mm) s = s.replace(/mm$/i, '').trim();
  var v = null, m;
  m = /^(\d+)\s*[-\s]\s*(\d+)\s*\/\s*(\d+)$/.exec(s);
  if (m) v = Number(m[1]) + (Number(m[2]) / Number(m[3]));
  else if ((m = /^(\d+)\s*\/\s*(\d+)$/.exec(s))) v = Number(m[1]) / Number(m[2]);
  else if (/^\d+(\.\d+)?$/.test(s)) v = Number(s);
  if (v == null || !isFinite(v)) return null;
  return mm ? v / 25.4 : v;
}
/** {first, second} in inches, or null if the size can't be parsed as two numbers around an x / x. */
function diesParseSize_(size) {
  var s = diesClean_(size);
  if (!s) return null;
  var parts = s.split(/\s*[xX\u00d7]\s*/);
  if (parts.length !== 2) return null;
  var a = diesParseMeasure_(parts[0]), b = diesParseMeasure_(parts[1]);
  if (a == null || b == null) return null;
  return { first: a, second: b };
}
/**
 * Around from Size: 1 if the second number is >= 8 inches, otherwise blank (null).
 * parsed:false when the size is non-empty but couldn't be read.
 */
function diesAroundFromSize_(size) {
  if (!diesClean_(size)) return { around: null, parsed: true, second: null };
  var p = diesParseSize_(size);
  if (!p) return { around: null, parsed: false, second: null };
  return { around: p.second >= 8 ? 1 : null, parsed: true, second: p.second };
}

// ---------------------------------------------------------------- helpers

function diesCleanMfrTypes_(map) {
  var out = {};
  if (!map || typeof map !== 'object' || Array.isArray(map)) return out;
  Object.keys(map).forEach(function (m) {
    var k = diesClean_(m); if (!k) return;
    out[k] = diesSplit_([].concat(map[m] || []).join('\n'));
  });
  return out;
}
/** Manufacturer -> Type choices (Script Property DIES_MFR_TYPES if saved from the page, else DIES_CFG.MFR_TYPES). */
function diesMfrTypes_() {
  try {
    var v = PropertiesService.getScriptProperties().getProperty('DIES_MFR_TYPES'), m = v ? diesCleanMfrTypes_(JSON.parse(v)) : null;
    if (m && Object.keys(m).length) return m;
  } catch (e) {}
  return diesCleanMfrTypes_(DIES_CFG.MFR_TYPES);
}
function diesAllTypes_() { var m = diesMfrTypes_(), out = []; Object.keys(m).forEach(function (k) { m[k].forEach(function (t) { if (out.indexOf(t) < 0) out.push(t); }); }); return out; }
/**
 * Manufacturer must be one in the list (or blank); Type must be one of that manufacturer's types; a manufacturer
 * with no types stores Type blank. Changing the manufacturer clears an invalid type. A die that already has a
 * value from before the list is allowed to keep it unchanged.
 */
function diesCheckMfrType_(mfr, type, cur) {
  var map = diesMfrTypes_(), m = diesClean_(mfr), t = diesClean_(type), names = Object.keys(map);
  var find = function (list, v) { for (var i = 0; i < list.length; i++) if (diesKey_(list[i]) === diesKey_(v)) return list[i]; return null; };
  var keepM = cur && m && diesKey_(cur.manufacturer) === diesKey_(m), keepT = cur && t && diesKey_(cur.type) === diesKey_(t) && keepM;
  var mm = m ? find(names, m) : '';
  if (m && mm == null) { if (!keepM) throw new Error('Manufacturer must be one of: ' + names.join(', ') + '.'); mm = cur.manufacturer; }
  var opts = mm && map[mm] ? map[mm] : [];
  if (!t) return { manufacturer: mm, type: '' };
  if (!mm) { if (keepT) return { manufacturer: '', type: cur.type }; throw new Error('Pick the manufacturer before the type.'); }
  if (!map[mm]) return { manufacturer: mm, type: keepT ? cur.type : '' };
  if (!opts.length) return { manufacturer: mm, type: '' };  // e.g. Sinkotech — Type stored blank
  var tt = find(opts, t);
  if (tt == null) { if (keepT) return { manufacturer: mm, type: cur.type }; throw new Error('Type for ' + mm + ' must be one of: ' + opts.join(', ') + '.'); }
  return { manufacturer: mm, type: tt };
}
function diesDiff_(a, b) {
  var F = [['code', 'Code'], ['dieNo', 'Die #'], ['size', 'Size'], ['around', '# Around'], ['across', '# Across'], ['manufacturer', 'Manufacturer'],
    ['type', 'Type'], ['location', 'Location'], ['notes', 'Notes']], out = [];
  F.forEach(function (f) {
    var x = a[f[0]] == null ? '' : String(a[f[0]]), y = b[f[0]] == null ? '' : String(b[f[0]]);
    if (x !== y) out.push(f[1] + ': ' + (x || '—') + ' → ' + (y || '—'));
  });
  if ((a.altCodes || []).join(', ') !== (b.altCodes || []).join(', ')) out.push('Alt codes: ' + ((b.altCodes || []).join(', ') || '—'));
  return out;
}
function diesNow_() {
  var d = new Date();
  return { date: Utilities.formatDate(d, DIES_CFG.TZ, 'yyyy-MM-dd'), stamp: Utilities.formatDate(d, DIES_CFG.TZ, 'yyyy-MM-dd HH:mm'), ms: d.getTime() };
}
function diesStamp_(v) { return v instanceof Date ? Utilities.formatDate(v, DIES_CFG.TZ, 'yyyy-MM-dd HH:mm') : diesClean_(v); }
function diesRange_(list) {
  if (!list.length) return 'none';
  return list.length <= 6 ? list.join(', ') : list.slice(0, 3).join(', ') + ' … ' + list.slice(-2).join(', ');
}
function diesMe_(fallback) { var e = ''; try { e = Session.getActiveUser().getEmail(); } catch (x) {} return e || String(fallback || ''); }
function diesLocked_(fn) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { return fn(); } finally { lock.releaseLock(); }
}
function diesNum_(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return isFinite(v) ? v : null;
  var s = String(v).replace(/,/g, '').trim();
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : null;
}
function diesClean_(v) { return v === null || v === undefined ? '' : String(v).replace(/[\u0000-\u001f\u007f]/g, '').trim(); }
function diesKey_(v) { return diesClean_(v).toUpperCase(); }
function diesSplit_(v) {
  var seen = {}, out = [];
  String(v == null ? '' : v).split(/[,;\n]+/).forEach(function (s) { var c = diesClean_(s), k = c.toUpperCase(); if (c && !seen[k]) { seen[k] = 1; out.push(c); } });
  return out;
}
function diesCodeOwner_(dies, code, exceptId) {
  var k = diesKey_(code);
  if (!k) return null;
  for (var i = 0; i < dies.length; i++) {
    var d = dies[i];
    if (exceptId && d.id === exceptId) continue;
    if (diesKey_(d.code) === k) return d;
    for (var j = 0; j < (d.altCodes || []).length; j++) if (diesKey_(d.altCodes[j]) === k) return d;
  }
  return null;
}
/** Default lookup code = DIE-<Die #> (e.g. DIE-2001). Falls back to DIE-<Die #>-D2, -D3… if taken (avoids colliding with copy codes). */
function diesNextCode_(dies, dieNo) {
  var base = DIES_CFG.CODE_PREFIX + (diesKey_(dieNo).replace(/[^A-Z0-9-]+/g, '-').replace(/^-+|-+$/g, '') || 'X');
  if (!diesCodeOwner_(dies, base, null)) return base;
  for (var n = 2; ; n++) if (!diesCodeOwner_(dies, base + '-D' + n, null)) return base + '-D' + n;
}
function diesPublicCopy_(c) {
  if (!c) return null;
  return { id: c.id, dieId: c.dieId, code: c.code, dieNo: c.dieNo, n: c.n, status: c.status,
    firstScanned: c.firstScanned || '', lastScanned: c.lastScanned || '', lastMachine: c.lastMachine || '',
    inService: c.inService || '', by: c.by || '', via: c.via || '', note: c.note || '' };
}
function diesPublic_(d) {
  var o = {};
  Object.keys(d).forEach(function (k) { if (k !== '_row') o[k] = d[k]; });
  o.copies = (d.copies || []).map(diesPublicCopy_);
  return o;
}