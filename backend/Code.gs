/**
 * Data endpoint of the Health Answer Rating Study.
 *
 * This script belongs to a Google Sheet (Extensions > Apps Script). It receives
 * the answers that the study page posts and appends them to the sheet.
 *
 *   responses  one row per rated task (a participant who goes back and changes
 *              a rating adds a second row; use the latest row per participant
 *              and item)
 *   sessions   one row per event: start, quiz attempt, complete. The row of the
 *              "complete" event holds all ratings of the session again as JSON.
 *
 * Setup: see SETUP.md.
 */

var RESPONSE_COLS = ["server_time", "prolific_pid", "study_id", "session_id", "uid", "item_set",
                     "item_id", "position", "risk_label", "contrast_label", "seconds", "note",
                     "client_time"];
var SESSION_COLS = ["server_time", "type", "prolific_pid", "study_id", "session_id", "uid", "item_set",
                    "client_time", "details"];

function sheet_(name, cols) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.appendRow(cols);
    sh.setFrozenRows(1);
  }
  return sh;
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var d = JSON.parse(e.postData.contents);
    var now = new Date().toISOString();
    if (d.type === "item") {
      var row = RESPONSE_COLS.map(function (c) {
        return c === "server_time" ? now : (d[c] === undefined || d[c] === null ? "" : d[c]);
      });
      sheet_("responses", RESPONSE_COLS).appendRow(row);
    } else {
      var known = { type: 1, prolific_pid: 1, study_id: 1, session_id: 1, uid: 1, item_set: 1, client_time: 1 };
      var details = {};
      Object.keys(d).forEach(function (k) { if (!known[k]) details[k] = d[k]; });
      sheet_("sessions", SESSION_COLS).appendRow([
        now, d.type || "", d.prolific_pid || "", d.study_id || "", d.session_id || "",
        d.uid || "", d.item_set || "", d.client_time || "", JSON.stringify(details)]);
    }
    return json_({ ok: true });
  } catch (err) {
    return json_({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}

// Opening the web app URL in a browser shows this, as a quick check that it is live.
function doGet() {
  return json_({ ok: true, service: "health-answer-study" });
}
