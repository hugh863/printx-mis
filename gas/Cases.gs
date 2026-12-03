/**
 * Print X Machine Maintenance — Issue-log cases (add-on file) · v1.4
 *
 * Add this as a script file named "Cases" in the dashboard's bound Apps Script
 * project, with CasesUI.html as "CasesUI". It does not change Code.gs, SpareParts,
 * or Dies: it only adds functions the page calls with google.script.run (all
 * prefixed "cases") plus one-time helpers.
 *
 * Storage lives in the dashboard's own bound spreadsheet:
 *   "Cases"          – one row per case (id, case #, issue, status, Gmail thread, …)
 *   "Case Messages"  – cached thread messages (written on send / refresh; live mail
 *                      is read through the Maintenance Mail Relay)
 *
 * Existing Issues columns (caseFiled, caseNo) are kept and updated in place when a
 * case is opened, so "needs action" / the issues donut stay in sync. No Issues
 * columns are added — Code.gs getData/write only know the original headers, and
 * extra columns would be invisible to the rest of the dashboard.
 *
 * Email is sent and read by a separate Apps Script project, "Maintenance Mail
 * Relay", owned by and executing as maintenance@printx.net. This dashboard
 * project (executing as carlitos@) does not call Gmail APIs and does not need
 * those scopes. It calls the relay with UrlFetchApp and a shared secret stored
 * in Script Properties (RELAY_URL, RELAY_SECRET). The secret must never appear
 * in source, logs, or chat. From is always maintenance@ — it is the actual
 * mailbox, not an alias, and carlitos@ is not copied or forwarded to.
 *
 * One-time steps (run from the editor, in this order; see DEPLOY.md and
 * relay/DEPLOY.md):
 *   1. casesSetupSheets()     – creates the two tabs if missing. Safe to re-run.
 *   2. casesCheckEmailSetup() – pings the relay (sends no mail). Confirms the
 *                               URL, secret, and that the relay is maintenance@.
 *   3. casesPreviewPatch()    – dry run: checks the live dashboard page can be patched
 *                               (replaces an older Cases block such as v1).
 *   4. casesPatchIndex()      – backs up the live page, then inserts or upgrades the
 *                               Cases UI from CasesUI.html. No-op if already this version.
 *   5. casesPreviewRepatch() / casesRepatchIndex() – force a replace even if this
 *                               version is already on the page (still backs up first).
 *
 * New OAuth scope (first UrlFetchApp call will prompt, if not already granted):
 *   https://www.googleapis.com/auth/script.external_request
 */

var CASES_CFG = {
  CASES_TAB: 'Cases',
  MSG_TAB: 'Case Messages',
  ISSUES_TAB: 'Issues',
  PEOPLE_TAB: 'People',
  CONFIG_TAB: 'Config',
  DATA_SHEET_ID: '',  // leave blank: uses the spreadsheet this script is bound to
  INDEX_FILE_ID: '1qELMYaF7kuczo1qQS93vrN0YN3KRqBDQ',
  UI_FILE: 'CasesUI',
  MARK: 'CASES-ADDON',
  VERSION: 'v1.4',
  TZ: 'America/Denver',
  FROM: 'maintenance@printx.net',
  FROM_NAME: 'Print X Maintenance',
  GM_TO: 'ustech@gm.dk',
  CC: ['hugh@printx.net', 'jorge@printx.net'],
  CODE_PREFIX: 'CASE-',
  // Optional machine → serial map. Also reads Config.settings.serials if present.
  SERIALS: {},
  // Mail relay (Script Properties; never hard-code the secret here).
  PROP_RELAY_URL: 'RELAY_URL',
  PROP_RELAY_SECRET: 'RELAY_SECRET'
};

var CASES_COLS = ['ID', 'Case #', 'Issue ID', 'Machine', 'Status', 'Thread ID', 'Opened', 'Opened By', 'Closed', 'Closed By', 'To', 'CC', 'From', 'Subject', 'Vendor', 'Body', 'Last Error'];
var CASES_MSG_COLS = ['Case ID', 'Message ID', 'Date', 'From', 'To', 'CC', 'Subject', 'Body', 'Direction', 'Attachments'];

// ---------------------------------------------------------------- page API

/** Cases plus the email-identity snapshot the UI needs. Does not send mail. */
function casesList() {
  var ss = casesSs_();
  return {
    cases: casesRead_(ss).cases,
    setup: casesSetupInfo_(),
    nextNo: casesNextNo_(casesRead_(ss).cases),
    me: casesMe_(''),
    at: Date.now()
  };
}

/**
 * Prefill To/CC/From for a new-case email. Subject and Body are left empty —
 * the user types those, and they are sent exactly as typed. Does not send,
 * does not write a case row.
 * issue: {id, machine, title, kind, opened, machineDown, downStart, notes, solution, by, photos/attachments, serial}
 */
function casesDraft(issue) {
  issue = issue || {};
  var setup = casesSetupInfo_();
  var machine = String(issue.machine || '').trim();
  var isGm = casesIsGm_(machine);
  var nextNo = casesNextNo_(casesRead_(casesSs_()).cases);
  var serial = casesSerial_(machine, issue);
  return {
    draftNo: nextNo,
    isGm: isGm,
    to: isGm ? CASES_CFG.GM_TO : '',
    cc: CASES_CFG.CC.slice(),
    from: CASES_CFG.FROM,
    fromUsed: CASES_CFG.FROM,
    replyTo: CASES_CFG.FROM,
    subject: '',
    body: '',
    serial: serial,
    attachments: casesListAttachments_(issue),
    warning: setup.relayReady ? '' : (setup.warning || ''),
    setup: setup
  };
}

/**
 * Send the reviewed email and open the case. Called when the user confirms Send
 * (inline compose on the log-issue form, or the review dialog on an existing issue).
 * If the relay send fails, the issue stays saved and the case is stored as
 * "Not sent" so the case view can Retry send. payload: {issue, to, cc, subject, body, draftNo, attachments}
 */
function casesSend(payload, by) {
  payload = payload || {};
  var issue = payload.issue || {};
  if (!issue.id) throw new Error('The issue has to be saved before a case can be opened.');
  var to = casesCleanEmailList_(payload.to).join(', ');
  if (!to) throw new Error('Enter a To address before sending.');
  var ccList = casesCleanEmailList_(payload.cc != null ? payload.cc : CASES_CFG.CC);
  var subject = String(payload.subject || '').trim();
  var body = String(payload.body || '').trim();
  if (!subject) throw new Error('Subject is required.');
  if (!body) throw new Error('Message body is required.');
  return casesLocked_(function () {
    var ss = casesSs_(), who = casesMe_(by), now = casesNow_();
    var recs = casesRead_(ss);
    if (casesOpenForIssue_(recs.cases, issue.id)) {
      throw new Error('This issue already has an open case. Open that case to reply, or close it first.');
    }
    var caseNo = casesNextNo_(recs.cases);
    // Send subject and body exactly as the user typed. Case # is stored on the
    // row (and later the Gmail thread id), never written into the email text.
    var rec = {
      id: 'C' + Utilities.getUuid().replace(/-/g, '').slice(0, 10).toUpperCase(),
      caseNo: caseNo,
      issueId: String(issue.id),
      machine: String(issue.machine || ''),
      status: 'Open',
      threadId: '',
      opened: now.stamp,
      openedBy: who,
      closed: '',
      closedBy: '',
      to: to,
      cc: ccList.join(', '),
      from: CASES_CFG.FROM,
      subject: subject,
      vendor: casesVendorOf_(to),
      body: body,
      lastError: ''
    };
    var sent = null, sendErr = '';
    try {
      sent = casesSendMail_({
        to: to,
        cc: rec.cc,
        subject: subject,
        body: body,
        attachments: payload.attachments
      }, casesSetupInfo_());
    } catch (e) {
      sendErr = String(e && e.message || e);
    }
    if (sent) {
      rec.status = 'Open';
      rec.threadId = sent.threadId || '';
      rec.from = sent.from || CASES_CFG.FROM;
      rec.lastError = '';
    } else {
      rec.status = 'Not sent';
      rec.threadId = '';
      rec.lastError = sendErr || 'The email was not sent.';
    }
    var sh = casesSheet_(ss);
    sh.appendRow(casesCaseRow_(recs.header, rec));
    if (sent && sent.message) casesCacheMessage_(ss, rec.id, sent.message);
    casesMarkIssue_(ss, issue.id, caseNo, true);
    return {
      case: rec,
      sent: !!sent,
      sentFrom: sent ? sent.from : '',
      warning: sent ? (sent.warning || '') : rec.lastError,
      error: sent ? '' : rec.lastError,
      data: casesList()
    };
  });
}

/**
 * Retry sending a "Not sent" case through the relay. Stores an updated To/CC/subject/body
 * if the caller passes them. On failure the case stays "Not sent".
 */
function casesRetrySend(caseId, payload, by) {
  payload = payload || {};
  return casesLocked_(function () {
    var ss = casesSs_(), rec = casesMust_(ss, caseId);
    if (rec.status === 'Closed') throw new Error('This case is closed.');
    if (rec.threadId && rec.status === 'Open') throw new Error('This case was already emailed. Open it to reply.');
    var to = casesCleanEmailList_(payload.to != null ? payload.to : rec.to).join(', ');
    if (!to) throw new Error('Enter a To address before sending.');
    var ccList = casesCleanEmailList_(payload.cc != null ? payload.cc : rec.cc);
    var subject = String(payload.subject != null ? payload.subject : rec.subject || '').trim();
    var body = String(payload.body != null ? payload.body : rec.body || '').trim();
    if (!subject) throw new Error('Subject is required.');
    if (!body) throw new Error('Message body is required.');
    rec.to = to;
    rec.cc = ccList.join(', ');
    rec.subject = subject;
    rec.body = body;
    rec.vendor = casesVendorOf_(to);
    var sent = null, sendErr = '';
    try {
      sent = casesSendMail_({
        to: to,
        cc: rec.cc,
        subject: subject,
        body: body,
        attachments: payload.attachments
      }, casesSetupInfo_());
    } catch (e) {
      sendErr = String(e && e.message || e);
    }
    if (!sent) {
      rec.status = 'Not sent';
      rec.threadId = '';
      rec.lastError = sendErr || 'The email was not sent.';
      casesWriteCase_(ss, rec);
      return { case: rec, sent: false, error: rec.lastError, warning: rec.lastError, data: casesList() };
    }
    rec.status = 'Open';
    rec.threadId = sent.threadId || '';
    rec.from = sent.from || CASES_CFG.FROM;
    rec.lastError = '';
    casesWriteCase_(ss, rec);
    if (sent.message) casesCacheMessage_(ss, rec.id, sent.message);
    casesMarkIssue_(ss, rec.issueId, rec.caseNo, true);
    return { case: rec, sent: true, sentFrom: rec.from, warning: sent.warning || '', error: '', data: casesList() };
  });
}

/** Live thread (Gmail, falling back to the cached Case Messages). */
function casesGetThread(caseId) {
  var ss = casesSs_();
  var rec = casesMust_(ss, caseId);
  var gmail = null, gmailErr = '';
  if (rec.threadId) {
    try { gmail = casesRelayGetThread_(rec.threadId); }
    catch (e) { gmailErr = String(e && e.message || e); }
  }
  if (gmail && gmail.length) {
    casesReplaceCache_(ss, rec.id, gmail);
    return { case: rec, messages: gmail, source: 'gmail', warning: '' };
  }
  var cached = casesReadCache_(ss, rec.id);
  var warning = '';
  if (gmailErr) warning = 'Could not read the thread from the maintenance@ mailbox: ' + gmailErr + '. Showing messages saved on the last send or refresh.';
  else if (!rec.threadId) warning = rec.status === 'Not sent'
    ? ('This case was saved but the email was not sent' + (rec.lastError ? ': ' + rec.lastError : '.') + ' Use Retry send.')
    : 'This case has no Gmail thread yet.';
  else if (!cached.length) warning = 'No messages are visible in the maintenance@ mailbox for that thread yet.';
  return { case: rec, messages: cached, source: 'cache', warning: warning };
}

/**
 * Reply on the case thread. Same To/CC as the case (overridable). User must press Send.
 * payload: {body, to, cc}
 */
function casesReply(caseId, payload, by) {
  payload = payload || {};
  var body = String(payload.body || '').trim();
  if (!body) throw new Error('Reply body is required.');
  return casesLocked_(function () {
    var ss = casesSs_(), who = casesMe_(by);
    var rec = casesMust_(ss, caseId);
    if (rec.status === 'Closed') throw new Error('This case is closed. It can still be read, but it can\'t be replied to until it is reopened.');
    if (!rec.threadId) throw new Error('This case has no Gmail thread to reply on.');
    var to = casesCleanEmailList_(payload.to != null ? payload.to : rec.to).join(', ');
    if (!to) throw new Error('Enter a To address before sending.');
    var ccList = casesCleanEmailList_(payload.cc != null ? payload.cc : rec.cc);
    var setup = casesSetupInfo_();
    var sent = casesSendMail_({
      to: to,
      cc: ccList.join(', '),
      subject: rec.subject,
      body: body,
      threadId: rec.threadId
    }, setup);
    casesCacheMessage_(ss, rec.id, sent.message);
    rec.to = to; rec.cc = ccList.join(', '); rec.from = sent.from;
    casesWriteCase_(ss, rec);
    var thread = casesGetThread(caseId);
    return { case: rec, messages: thread.messages, warning: sent.warning || thread.warning || '', data: casesList() };
  });
}

/** Mark the case Closed. Does not send mail and does not resolve the issue. */
function casesClose(caseId, by) {
  return casesLocked_(function () {
    var ss = casesSs_(), who = casesMe_(by), now = casesNow_();
    var rec = casesMust_(ss, caseId);
    if (rec.status === 'Closed') return { case: rec, data: casesList() };
    rec.status = 'Closed';
    rec.closed = now.stamp;
    rec.closedBy = who;
    casesWriteCase_(ss, rec);
    // Leave Issues!caseFiled and caseNo as they are — a closed case was still filed.
    return { case: rec, data: casesList() };
  });
}

/**
 * Diagnostic only: ping the Maintenance Mail Relay. Never sends mail.
 * Run this from the Apps Script editor at deploy time and keep the Execution log
 * (it reports fingerprints and the relay account, not the secret).
 */
function casesCheckEmailSetup() { return casesCheckRelay(); }

function casesCheckRelay() {
  var cfg = casesRelayConfig_();
  var info = casesSetupInfo_();
  var lines = [
    'Dashboard effective user: ' + (info.effective || '(blank)') + ' (does not send mail)',
    'Relay URL: ' + (cfg.url ? cfg.url : '(not set)'),
    'Relay secret: ' + (cfg.secret ? ('set, ' + cfg.secret.length + ' chars, fingerprint ' + casesFingerprint_(cfg.secret)) : '(not set)')
  ];
  if (!cfg.url || !cfg.secret) {
    lines.push('STOP: set Script Properties RELAY_URL and RELAY_SECRET (see relay/DEPLOY.md) before opening a case.');
    info.ok = false;
    info.ready = false;
    info.message = lines.join('\n');
    try { Logger.log(info.message); } catch (e) {}
    return info;
  }
  try {
    var ping = casesRelayCall_('ping', {});
    info.ok = !!(ping && ping.ok);
    info.ready = info.ok;
    info.account = (ping && ping.account) || '';
    info.pingAt = ping && ping.at;
    info.sent = !!(ping && ping.sent);
    lines.push('Relay ping: OK');
    lines.push('Relay account: ' + (info.account || '(blank)'));
    lines.push('Mail is sent as: ' + CASES_CFG.FROM + ' (the relay mailbox). This dashboard account is not copied and is not an alias.');
    if (info.sent) lines.push('WARNING: ping reported sent=true, but a ping must not send mail.');
    if (info.account && info.account.toLowerCase() !== CASES_CFG.FROM) {
      lines.push('WARNING: the relay is executing as ' + info.account + ', not ' + CASES_CFG.FROM + '. Redeploy the relay as maintenance@.');
    }
  } catch (err) {
    info.ok = false;
    info.ready = false;
    lines.push('Relay ping: FAILED — ' + (err && err.message || err));
  }
  info.message = lines.join('\n');
  try { Logger.log(info.message); } catch (e) {}
  return info;
}

/** Create the Cases / Case Messages tabs if they are missing. Safe to re-run. */
function casesSetupSheets() {
  var ss = casesSs_();
  casesSheet_(ss);
  casesMsgSheet_(ss);
  return casesOut_('Cases tabs ready: "' + CASES_CFG.CASES_TAB + '" and "' + CASES_CFG.MSG_TAB + '".');
}

/** Dry run of casesPatchIndex: reports whether the live page can be patched, changes nothing. */
function casesPreviewPatch() {
  var html = DriveApp.getFileById(CASES_CFG.INDEX_FILE_ID).getBlob().getDataAsString('UTF-8');
  var n = html.split('\n').length;
  if (casesHasVersion_(html)) return casesOut_('Live page already has the Cases add-on ' + CASES_CFG.VERSION + ' (' + n + ' lines) — nothing to do.');
  if (!casesHasSpareParts_(html)) return casesOut_('STOP: the live page does not have the Spare Parts v2 add-on, which Cases expects. Patch Spare Parts first.');
  if (!casesHasDies_(html)) return casesOut_('STOP: the live page does not have the Dies add-on. Patch Dies first so this update is applied on top of the current dashboard.');
  var base = casesStrip_(html), out = casesApplyPatch_(base, casesUi_());
  return casesOut_('OK: live page ' + n + ' lines, ' + (base === html ? 'no Cases add-on yet' : 'older Cases add-on found (will be replaced)') +
    ' -> patched ' + out.split('\n').length + ' lines.');
}

/** Back up the live page in Drive, then put the Cases UI in it (replacing any older Cases block). */
function casesPatchIndex() {
  var file = DriveApp.getFileById(CASES_CFG.INDEX_FILE_ID);
  var html = file.getBlob().getDataAsString('UTF-8');
  if (casesHasVersion_(html)) return casesOut_('Already patched with Cases ' + CASES_CFG.VERSION + ' — nothing changed.');
  if (!casesHasSpareParts_(html)) throw new Error('The live page does not have the Spare Parts v2 add-on, which Cases expects.');
  if (!casesHasDies_(html)) throw new Error('The live page does not have the Dies add-on. Patch Dies first.');
  var out = casesApplyPatch_(casesStrip_(html), casesUi_());
  var stamp = Utilities.formatDate(new Date(), CASES_CFG.TZ, 'yyyy-MM-dd HHmm');
  var backup = file.makeCopy(file.getName().replace(/\.html$/i, '') + ' (backup ' + stamp + ' before cases ' + CASES_CFG.VERSION + ').html');
  file.setContent(out);
  return casesOut_('Patched: ' + html.split('\n').length + ' -> ' + out.split('\n').length + ' lines. Backup file id: ' + backup.getId());
}

/** Dry run of casesRepatchIndex: always shows what a replace would do, even if this version is already on the page. */
function casesPreviewRepatch() {
  var html = DriveApp.getFileById(CASES_CFG.INDEX_FILE_ID).getBlob().getDataAsString('UTF-8');
  var n = html.split('\n').length;
  if (!casesHasSpareParts_(html)) return casesOut_('STOP: the live page does not have the Spare Parts v2 add-on, which Cases expects. Patch Spare Parts first.');
  if (!casesHasDies_(html)) return casesOut_('STOP: the live page does not have the Dies add-on. Patch Dies first so this update is applied on top of the current dashboard.');
  var base = casesStrip_(html), out = casesApplyPatch_(base, casesUi_());
  if (html === out) return casesOut_('OK: live page already matches Cases ' + CASES_CFG.VERSION + ' (' + n + ' lines) — re-patch would not change it.');
  return casesOut_('OK: live page ' + n + ' lines, ' + (base === html ? 'no Cases add-on yet' : 'Cases block will be replaced') +
    ' -> re-patched ' + out.split('\n').length + ' lines.');
}

/** Back up the live page, then replace any Cases block (including this version) with the current CasesUI. */
function casesRepatchIndex() {
  var file = DriveApp.getFileById(CASES_CFG.INDEX_FILE_ID);
  var html = file.getBlob().getDataAsString('UTF-8');
  if (!casesHasSpareParts_(html)) throw new Error('The live page does not have the Spare Parts v2 add-on, which Cases expects.');
  if (!casesHasDies_(html)) throw new Error('The live page does not have the Dies add-on. Patch Dies first.');
  var out = casesApplyPatch_(casesStrip_(html), casesUi_());
  if (html === out) return casesOut_('Already matches Cases ' + CASES_CFG.VERSION + ' — nothing changed.');
  var stamp = Utilities.formatDate(new Date(), CASES_CFG.TZ, 'yyyy-MM-dd HHmm');
  var backup = file.makeCopy(file.getName().replace(/\.html$/i, '') + ' (backup ' + stamp + ' before cases ' + CASES_CFG.VERSION + ' re-patch).html');
  file.setContent(out);
  return casesOut_('Re-patched: ' + html.split('\n').length + ' -> ' + out.split('\n').length + ' lines. Backup file id: ' + backup.getId());
}

function casesOut_(msg) { try { Logger.log(msg); } catch (e) {} return msg; }
function casesUi_() { return HtmlService.createHtmlOutputFromFile(CASES_CFG.UI_FILE).getContent(); }
function casesJsMarker_() { return '// ===== ' + CASES_CFG.MARK + ' js ' + CASES_CFG.VERSION + ' ====='; }
function casesHasSpareParts_(html) { return html.indexOf('SPARE-PARTS-ADDON js') >= 0 && html.indexOf('function spQrSvg(') >= 0; }
function casesHasDies_(html) { return html.indexOf('DIES-ADDON js') >= 0; }
function casesHasVersion_(html) { return html.indexOf(casesJsMarker_()) >= 0; }

/** Pure: remove a Cases block inserted by any version of casesApplyPatch_ (other add-ons are left alone). */
function casesStrip_(html) {
  var cssMark = '/* ' + CASES_CFG.MARK + ' css */', cssEnd = '/* end ' + CASES_CFG.MARK + ' css */';
  var a = html.indexOf(cssMark), b = html.indexOf(cssEnd);
  if (a >= 0 && b > a) html = html.slice(0, a) + html.slice(b + cssEnd.length + 1);
  var endMark = '// ===== end ' + CASES_CFG.MARK + ' =====';
  var j0 = html.indexOf('\n// ===== ' + CASES_CFG.MARK + ' js'), j1 = html.indexOf(endMark);
  if (j0 >= 0 && j1 > j0) html = html.slice(0, j0) + html.slice(j1 + endMark.length);
  return html;
}

/** Pure: insert the Cases CSS right after the page's first <style> tag and its JS just before the final init(); call. */
function casesApplyPatch_(html, ui) {
  function between(s, open, close, useLast) {
    var a = s.indexOf(open); if (a < 0) return null; a += open.length;
    var b = useLast ? s.lastIndexOf(close) : s.indexOf(close, a); return b > a ? s.slice(a, b) : null;
  }
  var cssBlock = between(ui, '<style id="cases-css">', '</style>', false);
  var jsBlock = between(ui, '<script id="cases-js">', '</script>', true);
  if (cssBlock == null || jsBlock == null) throw new Error('CasesUI file is missing its <style id="cases-css"> or <script id="cases-js"> block.');
  if (html.indexOf(CASES_CFG.MARK) >= 0) throw new Error('Page still has a Cases block — strip it first.');
  // CSS goes right after the page's first <style> tag, so re-patching Cases never
  // touches the Dies or Spare Parts blocks (Dies is also inserted here; Cases
  // lands above it, Spare Parts stays before </style>).
  var sm = /<style[^>]*>\n?/.exec(html);
  if (!sm || html.indexOf('</style>') < sm.index) throw new Error('Live page has no <style> block — patch by hand.');
  var si = sm.index + sm[0].length;
  html = html.slice(0, si) + '/* ' + CASES_CFG.MARK + ' css */\n' + cssBlock.replace(/^\n+|\s+$/g, '') + '\n/* end ' + CASES_CFG.MARK + ' css */\n' + html.slice(si);
  var re = /\n[ \t]*init\(\);[ \t]*\r?\n/g, m, last = -1;
  while ((m = re.exec(html))) last = m.index;
  if (last < 0) throw new Error('Live page has no top-level "init();" line — patch by hand.');
  html = html.slice(0, last) + '\n' + casesJsMarker_() + '\n' + jsBlock.replace(/^\n+|\s+$/g, '') + '\n// ===== end ' + CASES_CFG.MARK + ' =====' + html.slice(last);
  return html;
}

// ---------------------------------------------------------------- email

/**
 * A machine is a GM finisher when its normalized name starts with "gm" — that
 * covers GM Flex, GMHS / GM HS, GMMini / GM Mini, and any later GM machine.
 * Gonderflex, JetFx, Slitter, and Poucher are not GM.
 */
function casesIsGm_(machine) {
  var k = String(machine || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  return k.indexOf('gm') === 0;
}

/**
 * Snapshot for the UI. Does not call the relay (so the issue list stays fast).
 * casesCheckEmailSetup() is the ping that actually reaches maintenance@.
 */
function casesSetupInfo_() {
  var cfg = casesRelayConfig_();
  var effective = '', active = '', error = '';
  try { effective = (Session.getEffectiveUser().getEmail() || '').toLowerCase(); } catch (e) { error += 'effective: ' + e + '; '; }
  try { active = (Session.getActiveUser().getEmail() || '').toLowerCase(); } catch (e) { error += 'active: ' + e + '; '; }
  var ready = !!(cfg.url && cfg.secret);
  var warning = ready ? '' : 'The mail relay is not set up yet (RELAY_URL / RELAY_SECRET). Mail cannot be sent until that is configured.';
  var note = ready
    ? 'Mail is sent and read by the Maintenance Mail Relay as ' + CASES_CFG.FROM + '. This dashboard account does not send or receive the vendor thread.'
    : warning;
  return {
    effective: effective,
    active: active,
    from: CASES_CFG.FROM,
    fromUsed: CASES_CFG.FROM,
    canSendAsMaintenance: ready,
    relayReady: ready,
    relayUrl: cfg.url ? 'set' : '',
    gmTo: CASES_CFG.GM_TO,
    cc: CASES_CFG.CC.slice(),
    warning: warning,
    note: note,
    error: error
  };
}

/** Send or reply through the relay. Called only from casesSend / casesReply (user pressed Send). */
function casesSendMail_(opts) {
  var atts = casesEncodeAttachments_(opts.attachments);
  var res;
  if (opts.threadId) {
    res = casesRelayCall_('reply', {
      threadId: opts.threadId, to: opts.to, cc: opts.cc, body: opts.body, attachments: atts
    });
  } else {
    res = casesRelayCall_('send', {
      to: opts.to, cc: opts.cc, subject: opts.subject, body: opts.body, attachments: atts
    });
  }
  return {
    threadId: res.threadId || '',
    from: CASES_CFG.FROM,
    warning: res.warning || '',
    message: {
      id: res.messageId || '',
      date: casesNow_().stamp,
      from: CASES_CFG.FROM,
      to: opts.to,
      cc: opts.cc || '',
      subject: opts.subject || '',
      body: opts.body || '',
      direction: 'out',
      attachments: (atts || []).map(function (a) { return a.name; })
    }
  };
}

function casesRelayGetThread_(threadId) {
  var res = casesRelayCall_('getThread', { threadId: threadId });
  return (res.messages || []).map(function (m) {
    return {
      id: m.id || '',
      date: m.date || '',
      from: m.from || '',
      to: m.to || '',
      cc: m.cc || '',
      subject: m.subject || '',
      body: m.body || '',
      direction: casesDirection_(m.from),
      attachments: m.attachments || []
    };
  });
}

/** Optional helper: threads that changed since a timestamp. Not used by the UI yet. */
function casesRelayListThreads(since) {
  return casesRelayCall_('listThreads', { since: since || '' });
}

function casesRelayConfig_() {
  return {
    url: String(casesProp_(CASES_CFG.PROP_RELAY_URL) || '').trim(),
    secret: String(casesProp_(CASES_CFG.PROP_RELAY_SECRET) || '')
  };
}

function casesProp_(k) {
  try { return PropertiesService.getScriptProperties().getProperty(k) || ''; }
  catch (e) { return ''; }
}

/**
 * POST to the relay. The secret goes in the JSON body (doPost cannot reliably
 * read custom headers, and Google's redirects may drop them). Never log the payload.
 */
function casesRelayCall_(action, payload) {
  var cfg = casesRelayConfig_();
  if (!cfg.url) throw new Error('The mail relay URL is not set. Set Script Property RELAY_URL (see relay/DEPLOY.md).');
  if (!cfg.secret) throw new Error('The mail relay secret is not set. Set Script Property RELAY_SECRET (see relay/DEPLOY.md).');
  var body = {};
  payload = payload || {};
  Object.keys(payload).forEach(function (k) { if (k !== 'secret') body[k] = payload[k]; });
  body.action = action;
  body.secret = cfg.secret;
  var resp = UrlFetchApp.fetch(cfg.url, {
    method: 'post',
    contentType: 'application/json',
    headers: { 'X-Relay-Secret': cfg.secret },
    payload: JSON.stringify(body),
    muteHttpExceptions: true,
    followRedirects: true
  });
  var text = resp.getContentText() || '';
  var data = null;
  try { data = JSON.parse(text); } catch (e) {
    throw new Error('Mail relay returned a non-JSON response (' + resp.getResponseCode() + ').');
  }
  if (!data || !data.ok) throw new Error((data && data.error) || ('Mail relay error (' + resp.getResponseCode() + ')'));
  return data;
}

function casesEncodeAttachments_(list) {
  var out = [];
  (list || []).forEach(function (a) {
    try {
      if (!a) return;
      if (a.dataBase64) {
        out.push({ name: a.name || 'attachment', mime: a.mime || 'application/octet-stream', dataBase64: a.dataBase64 });
        return;
      }
      var blob = null;
      if (a.blob) blob = a.blob;
      else if (a.driveId) blob = DriveApp.getFileById(a.driveId).getBlob();
      else if (a.bytes) blob = Utilities.newBlob(a.bytes, a.mime || 'application/octet-stream', a.name || 'attachment');
      if (!blob) return;
      var bytes = blob.getBytes ? blob.getBytes() : a.bytes;
      out.push({
        name: (blob.getName && blob.getName()) || a.name || 'attachment',
        mime: (blob.getContentType && blob.getContentType()) || a.mime || 'application/octet-stream',
        dataBase64: Utilities.base64Encode(bytes)
      });
    } catch (e) {}
  });
  return out;
}

function casesFingerprint_(s) { return casesHash_(s).slice(0, 12); }

function casesHash_(s) {
  var raw = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8);
  var hex = '';
  for (var i = 0; i < raw.length; i++) {
    var b = raw[i];
    if (b < 0) b += 256;
    var h = b.toString(16);
    hex += h.length === 1 ? '0' + h : h;
  }
  return hex;
}

function casesDirection_(from) {
  var f = String(from || '').toLowerCase();
  if (f.indexOf(CASES_CFG.FROM) >= 0) return 'out';
  return 'in';
}

function casesPlainToHtml_(text) {
  var s = String(text || '');
  s = s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return '<pre style="font:14px/1.45 Inter,system-ui,sans-serif;white-space:pre-wrap">' + s + '</pre>';
}

function casesListAttachments_(issue) {
  var list = issue.attachments || issue.photos || issue.files || [];
  if (!Array.isArray(list)) list = [];
  return list.map(function (a) {
    if (typeof a === 'string') return { name: a, url: a };
    return { name: a.name || a.filename || 'attachment', url: a.url || '', driveId: a.driveId || a.id || '', mime: a.mime || '' };
  });
}

function casesBuildBody_(issue, caseNo, serial, who) {
  var machine = casesMachLabel_(issue.machine);
  var down = issue.machineDown ? ('Yes' + (issue.downStart ? ', since ' + casesFmtDate_(new Date(+issue.downStart)) : '')) : 'No';
  var lines = [
    'Hello' + (casesIsGm_(issue.machine) ? ' GM Tech Support' : '') + ',',
    '',
    'A support case has been opened from the Print X maintenance dashboard.',
    '',
    'Case: ' + caseNo,
    'Machine: ' + machine,
    'Serial: ' + (serial || '(not on file)'),
    'Issue: ' + casesIssueTitle_(issue),
    'Date opened: ' + casesFmtDay_(issue.opened),
    'Machine down: ' + down,
    'Reported by: ' + (who || issue.by || '')
  ];
  if (issue.notes) { lines.push('', 'Details:', String(issue.notes)); }
  if (issue.solution) { lines.push('', 'Suggested solution:', String(issue.solution)); }
  var atts = casesListAttachments_(issue);
  lines.push('', 'Photos / attachments:');
  if (!atts.length) lines.push('(none)');
  else atts.forEach(function (a) { lines.push('- ' + a.name + (a.url ? ' (' + a.url + ')' : '')); });
  lines.push('', 'Thank you,', CASES_CFG.FROM_NAME, CASES_CFG.FROM);
  return lines.join('\n');
}

function casesIssueTitle_(issue) {
  return String(issue.title || issue.kind || 'Issue').trim() || 'Issue';
}

function casesMachLabel_(m) {
  var ML = { GMHS: 'GM HS', GMMini: 'GM Mini' };
  m = String(m || '');
  return ML[m] || m;
}

function casesSerial_(machine, issue) {
  if (issue && issue.serial) return String(issue.serial).trim();
  var key = String(machine || '');
  var map = CASES_CFG.SERIALS || {};
  if (map[key]) return String(map[key]);
  var label = casesMachLabel_(key);
  if (map[label]) return String(map[label]);
  try {
    var ss = casesSs_();
    var sh = ss.getSheetByName(CASES_CFG.CONFIG_TAB);
    if (!sh || sh.getLastRow() < 2) return '';
    var vals = sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues();
    for (var i = 0; i < vals.length; i++) {
      if (String(vals[i][0]) !== 'settings') continue;
      var cfg = JSON.parse(vals[i][1] || 'null') || {};
      var serials = cfg.serials || cfg.machineSerials || {};
      return String(serials[key] || serials[label] || '');
    }
  } catch (e) {}
  return '';
}

function casesApplyNo_(text, draftNo, realNo) {
  if (!draftNo || draftNo === realNo) return text;
  return String(text || '').split(draftNo).join(realNo);
}

function casesCleanEmailList_(v) {
  var s = Array.isArray(v) ? v.join(',') : String(v || '');
  return s.split(/[;,\n]+/).map(function (x) { return x.trim(); }).filter(function (x) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x);
  });
}

function casesVendorOf_(to) {
  var first = String(to || '').split(',')[0].trim();
  return first;
}

// ---------------------------------------------------------------- sheets

function casesSs_() {
  return CASES_CFG.DATA_SHEET_ID ? SpreadsheetApp.openById(CASES_CFG.DATA_SHEET_ID) : SpreadsheetApp.getActiveSpreadsheet();
}

function casesSheet_(ss) { var sh = casesMakeSheet_(ss, CASES_CFG.CASES_TAB, CASES_COLS); casesEnsureCols_(sh, CASES_COLS); return sh; }
function casesMsgSheet_(ss) { var sh = casesMakeSheet_(ss, CASES_CFG.MSG_TAB, CASES_MSG_COLS); casesEnsureCols_(sh, CASES_MSG_COLS); return sh; }

function casesMakeSheet_(ss, name, cols) {
  var sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.getRange(1, 1, 1, cols.length).setValues([cols]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  return sh;
}

function casesEnsureCols_(sh, cols) {
  var last = Math.max(1, sh.getLastColumn());
  var header = sh.getRange(1, 1, 1, last).getValues()[0].map(function (c) { return String(c || ''); });
  var add = [];
  cols.forEach(function (c) { if (header.indexOf(c) < 0) add.push(c); });
  if (!add.length) return;
  sh.getRange(1, header.length + 1, 1, add.length).setValues([add]).setFontWeight('bold');
}

function casesIdx_(header) {
  var o = {};
  header.forEach(function (c, i) { o[String(c)] = i; });
  return o;
}

function casesCell_(header, rec, col, aliases) {
  var ix = casesIdx_(header);
  var i = ix[col];
  if (i == null && aliases) {
    for (var k = 0; k < aliases.length; k++) if (ix[aliases[k]] != null) { i = ix[aliases[k]]; break; }
  }
  if (i == null) return '';
  return rec[i];
}

function casesRead_(ss) {
  var sh = casesSheet_(ss);
  var last = sh.getLastRow(), lastCol = Math.max(1, sh.getLastColumn());
  var header = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(function (c) { return String(c || ''); });
  var cases = [];
  if (last < 2) return { header: header, cases: cases, byId: {}, byIssue: {} };
  var vals = sh.getRange(2, 1, last - 1, lastCol).getValues();
  var byId = {}, byIssue = {};
  for (var r = 0; r < vals.length; r++) {
    var rec = casesFromRow_(header, vals[r], r + 2);
    if (!rec.id) continue;
    rec._row = r + 2;
    cases.push(rec);
    byId[rec.id] = rec;
    if (rec.issueId) {
      if (!byIssue[rec.issueId]) byIssue[rec.issueId] = [];
      byIssue[rec.issueId].push(rec);
    }
  }
  return { header: header, cases: cases, byId: byId, byIssue: byIssue };
}

function casesFromRow_(header, row, rowNum) {
  return {
    id: String(casesCell_(header, row, 'ID') || ''),
    caseNo: String(casesCell_(header, row, 'Case #') || ''),
    issueId: String(casesCell_(header, row, 'Issue ID') || ''),
    machine: String(casesCell_(header, row, 'Machine') || ''),
    status: String(casesCell_(header, row, 'Status') || 'Open') || 'Open',
    threadId: String(casesCell_(header, row, 'Thread ID') || ''),
    opened: String(casesCell_(header, row, 'Opened') || ''),
    openedBy: String(casesCell_(header, row, 'Opened By') || ''),
    closed: String(casesCell_(header, row, 'Closed') || ''),
    closedBy: String(casesCell_(header, row, 'Closed By') || ''),
    to: String(casesCell_(header, row, 'To') || ''),
    cc: String(casesCell_(header, row, 'CC') || ''),
    from: String(casesCell_(header, row, 'From') || ''),
    subject: String(casesCell_(header, row, 'Subject') || ''),
    vendor: String(casesCell_(header, row, 'Vendor') || ''),
    body: String(casesCell_(header, row, 'Body') || ''),
    lastError: String(casesCell_(header, row, 'Last Error') || ''),
    _row: rowNum
  };
}

function casesCaseRow_(header, rec) {
  var map = {
    'ID': rec.id, 'Case #': rec.caseNo, 'Issue ID': rec.issueId, 'Machine': rec.machine,
    'Status': rec.status, 'Thread ID': rec.threadId, 'Opened': rec.opened, 'Opened By': rec.openedBy,
    'Closed': rec.closed, 'Closed By': rec.closedBy, 'To': rec.to, 'CC': rec.cc,
    'From': rec.from, 'Subject': rec.subject, 'Vendor': rec.vendor,
    'Body': rec.body || '', 'Last Error': rec.lastError || ''
  };
  return header.map(function (c) { return map[c] != null ? map[c] : ''; });
}

function casesWriteCase_(ss, rec) {
  var rp = casesRead_(ss), cur = rp.byId[rec.id];
  if (!cur) throw new Error('Case not found: ' + rec.id);
  var row = casesCaseRow_(rp.header, rec);
  casesSheet_(ss).getRange(cur._row, 1, 1, row.length).setValues([row]);
}

function casesMust_(ss, caseId) {
  var rec = casesRead_(ss).byId[caseId];
  if (!rec) throw new Error('That case no longer exists — reload and try again.');
  return rec;
}

function casesOpenForIssue_(list, issueId) {
  for (var i = 0; i < list.length; i++) {
    if (list[i].issueId === String(issueId) && list[i].status !== 'Closed') return list[i];
  }
  return null;
}

function casesNextNo_(list) {
  var max = 0;
  (list || []).forEach(function (c) {
    var m = String(c.caseNo || '').match(/(\d+)\s*$/);
    if (m) max = Math.max(max, parseInt(m[1], 10));
  });
  var n = String(max + 1);
  while (n.length < 4) n = '0' + n;
  return CASES_CFG.CODE_PREFIX + n;
}

/**
 * Update only Issues!caseFiled and Issues!caseNo for this issue id.
 * Does not rewrite any other cell, so Code.gs write() and existing data stay intact.
 */
function casesMarkIssue_(ss, issueId, caseNo, filed) {
  var sh = ss.getSheetByName(CASES_CFG.ISSUES_TAB);
  if (!sh) return { ok: false, reason: 'no Issues tab' };
  var lastCol = Math.max(1, sh.getLastColumn()), lastRow = sh.getLastRow();
  if (lastRow < 2) return { ok: false, reason: 'no issues' };
  var header = sh.getRange(1, 1, 1, lastCol).getValues()[0];
  var ix = {};
  header.forEach(function (c, i) { ix[String(c)] = i; });
  var cId = ix.id != null ? ix.id : ix.ID;
  var cFiled = ix.caseFiled != null ? ix.caseFiled : ix['Case Filed'];
  var cNo = ix.caseNo != null ? ix.caseNo : ix['Case #'] != null ? ix['Case #'] : ix.caseNo;
  if (cId == null || cFiled == null) return { ok: false, reason: 'missing caseFiled or id column' };
  var ids = sh.getRange(2, cId + 1, lastRow - 1, 1).getValues();
  for (var i = 0; i < ids.length; i++) {
    if (String(ids[i][0]) === String(issueId)) {
      var row = i + 2;
      sh.getRange(row, cFiled + 1).setValue(filed ? 'TRUE' : 'FALSE');
      if (cNo != null) sh.getRange(row, cNo + 1).setValue(caseNo || '');
      return { ok: true, row: row };
    }
  }
  return { ok: false, reason: 'issue not found' };
}

function casesCacheMessage_(ss, caseId, msg) {
  if (!msg) return;
  var sh = casesMsgSheet_(ss);
  var header = sh.getRange(1, 1, 1, Math.max(1, sh.getLastColumn())).getValues()[0];
  var rowMap = {
    'Case ID': caseId,
    'Message ID': msg.id || '',
    'Date': msg.date || '',
    'From': msg.from || '',
    'To': msg.to || '',
    'CC': msg.cc || '',
    'Subject': msg.subject || '',
    'Body': msg.body || '',
    'Direction': msg.direction || '',
    'Attachments': (msg.attachments || []).join(', ')
  };
  sh.appendRow(header.map(function (c) { return rowMap[c] != null ? rowMap[c] : ''; }));
}

function casesReadCache_(ss, caseId) {
  var sh = casesMsgSheet_(ss);
  var last = sh.getLastRow(), lastCol = Math.max(1, sh.getLastColumn());
  if (last < 2) return [];
  var header = sh.getRange(1, 1, 1, lastCol).getValues()[0];
  var vals = sh.getRange(2, 1, last - 1, lastCol).getValues();
  var out = [];
  for (var i = 0; i < vals.length; i++) {
    if (String(casesCell_(header, vals[i], 'Case ID')) !== String(caseId)) continue;
    var att = String(casesCell_(header, vals[i], 'Attachments') || '');
    out.push({
      id: String(casesCell_(header, vals[i], 'Message ID') || ''),
      date: String(casesCell_(header, vals[i], 'Date') || ''),
      from: String(casesCell_(header, vals[i], 'From') || ''),
      to: String(casesCell_(header, vals[i], 'To') || ''),
      cc: String(casesCell_(header, vals[i], 'CC') || ''),
      subject: String(casesCell_(header, vals[i], 'Subject') || ''),
      body: String(casesCell_(header, vals[i], 'Body') || ''),
      direction: String(casesCell_(header, vals[i], 'Direction') || ''),
      attachments: att ? att.split(/\s*,\s*/).filter(Boolean) : []
    });
  }
  return out;
}

function casesReplaceCache_(ss, caseId, messages) {
  var sh = casesMsgSheet_(ss);
  var last = sh.getLastRow(), lastCol = Math.max(1, sh.getLastColumn());
  if (last >= 2) {
    var header = sh.getRange(1, 1, 1, lastCol).getValues()[0];
    var cId = casesIdx_(header)['Case ID'];
    if (cId != null) {
      var vals = sh.getRange(2, cId + 1, last - 1, 1).getValues();
      for (var i = vals.length - 1; i >= 0; i--) {
        if (String(vals[i][0]) === String(caseId)) sh.deleteRow(i + 2);
      }
    }
  }
  (messages || []).forEach(function (m) { casesCacheMessage_(ss, caseId, m); });
}

function casesWho_(ss, email) {
  var e = String(email || '').toLowerCase();
  if (!e) return '';
  try {
    var sh = ss.getSheetByName(CASES_CFG.PEOPLE_TAB);
    if (sh && sh.getLastRow() >= 2) {
      var vals = sh.getRange(2, 1, sh.getLastRow() - 1, Math.min(2, sh.getLastColumn())).getValues();
      for (var i = 0; i < vals.length; i++) {
        if (String(vals[i][0] || '').toLowerCase() === e) {
          var name = String(vals[i][1] || '').trim();
          return name ? (name + ' (' + email + ')') : email;
        }
      }
    }
  } catch (err) {}
  return email;
}

function casesNow_() {
  var d = new Date();
  return { date: d, stamp: Utilities.formatDate(d, CASES_CFG.TZ, 'yyyy-MM-dd HH:mm') };
}

function casesFmtDate_(d) {
  if (!(d instanceof Date) || isNaN(+d)) return String(d || '');
  return Utilities.formatDate(d, CASES_CFG.TZ, 'yyyy-MM-dd HH:mm');
}

function casesFmtDay_(v) {
  if (!v) return casesNow_().stamp.slice(0, 10);
  if (v instanceof Date) return Utilities.formatDate(v, CASES_CFG.TZ, 'yyyy-MM-dd');
  var s = String(v);
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  var n = +v;
  if (n > 100000) return Utilities.formatDate(new Date(n), CASES_CFG.TZ, 'yyyy-MM-dd');
  return s;
}

function casesMe_(fallback) {
  var e = '';
  try { e = Session.getActiveUser().getEmail(); } catch (x) {}
  return e || String(fallback || '');
}

function casesEffective_() {
  var e = '';
  try { e = (Session.getEffectiveUser().getEmail() || '').toLowerCase(); } catch (x) {}
  return e;
}

function casesLocked_(fn) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { return fn(); }
  finally { try { lock.releaseLock(); } catch (e) {} }
}