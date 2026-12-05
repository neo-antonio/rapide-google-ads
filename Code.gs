/**
 * Rapide Meta Ads Dashboard - data API
 *
 * Reads the "Daily" tab of the spreadsheet this script is attached to and
 * returns it as JSON, but only when the caller sends the correct token.
 *
 * The "Ads Import" tab is filled automatically by the Google Ads Script
 * (GoogleAdsScript.js). When the dashboard sends { action: 'sync' } (the
 * Update button), this script copies Ads Import into Daily: existing rows
 * (same Date + Campaign + Ad Group) are refreshed, new dates get new rows
 * inserted in date order. Free Booking in Daily is never touched.
 *
 * SETUP
 * 1. Open the spreadsheet > Extensions > Apps Script, paste this file in.
 * 2. Project Settings (gear icon) > Script properties > Add script property:
 *      DASHBOARD_TOKEN = <the password you want to use>
 *    (Optional) SPREADSHEET_ID = <id>, only if this script is NOT attached to the sheet.
 * 3. Deploy > New deployment > type "Web app"
 *      Execute as: Me
 *      Who has access: Anyone
 *    Copy the Web app URL into WEB_APP_URL at the top of app.js.
 * 4. After editing this file later, use Deploy > Manage deployments > Edit >
 *    New version, otherwise the live URL keeps running the old code.
 *
 * RESPONSES (always JSON)
 *   { ok: true, updatedAt, rows: [...] }
 *   { ok: false, code: 'INVALID_TOKEN' }        wrong or missing token
 *   { ok: false, code: 'NOT_CONFIGURED', ... }  DASHBOARD_TOKEN property not set
 *   { ok: false, code: 'SERVER_ERROR', message } sheet missing, columns renamed, etc.
 */

var SHEET_NAME = 'Daily';            // what the dashboard reads
var SOURCE_SHEET_NAME = 'Ads Import'; // filled by the Google Ads Script; copied into Daily by Update
var TOKEN_PROPERTY = 'DASHBOARD_TOKEN';
var SPREADSHEET_ID_PROPERTY = 'SPREADSHEET_ID';

// Sheet column header -> key sent to the dashboard
var COLUMNS = {
  'Date': 'date',
  'Campaign': 'campaign',
  'Ad Group': 'adGroup',
  'Cost': 'cost',
  'Impressions': 'impressions',
  'Clicks': 'clicks',
  'Page View': 'pageViews',
  'Get Estimate': 'getEstimate',
  'Add to Cart': 'addToCart',
  'Checkout': 'checkout',
  'Purchase': 'bookings',
  'Free Booking': 'freeBookings',
  'Conv. Value': 'convValue'
};

/** Opening the URL in a browser just confirms the deployment is alive. */
function doGet() {
  return respond_({ ok: true, service: 'rapide-dashboard', message: 'Online. Send a POST request with a token.' });
}

function doPost(e) {
  try {
    var expected = PropertiesService.getScriptProperties().getProperty(TOKEN_PROPERTY);
    if (!expected) {
      return respond_({
        ok: false,
        code: 'NOT_CONFIGURED',
        message: 'No token is set on the server. Add a ' + TOKEN_PROPERTY + ' script property.'
      });
    }

    var body;
    try {
      body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    } catch (err) {
      return respond_({ ok: false, code: 'BAD_REQUEST', message: 'Request body must be JSON.' });
    }

    if (!safeEqual_(String(body.token || ''), String(expected))) {
      return respond_({ ok: false, code: 'INVALID_TOKEN' });
    }

    var syncResult = null;
    if (body.action === 'sync') syncResult = syncFromAds_();

    var result = readDaily_();
    var payload = { ok: true, updatedAt: new Date().toISOString(), rows: result.rows };
    if (syncResult) payload.sync = syncResult;
    if (!result.rows.length) payload.debug = result.debug; // explains an empty result
    return respond_(payload);
  } catch (err) {
    return respond_({ ok: false, code: 'SERVER_ERROR', message: String((err && err.message) || err) });
  }
}

function readDaily_() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty(SPREADSHEET_ID_PROPERTY);
  var ss = id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('No spreadsheet found. Attach this script to the sheet or set SPREADSHEET_ID.');

  var sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) throw new Error('Tab "' + SHEET_NAME + '" was not found.');

  var values = sheet.getDataRange().getValues();
  if (values.length < 2) return { rows: [], debug: 'The "' + SHEET_NAME + '" tab has no data rows below the header.' };

  // Map header names to column positions (trimmed, case-insensitive)
  var headerIndex = {};
  values[0].forEach(function (h, i) {
    headerIndex[String(h).trim().toLowerCase()] = i;
  });

  var cols = [];
  var missing = [];
  Object.keys(COLUMNS).forEach(function (header) {
    var idx = headerIndex[header.toLowerCase()];
    if (idx === undefined) missing.push(header);
    else cols.push({ idx: idx, key: COLUMNS[header] });
  });
  if (missing.length) throw new Error('Missing column(s) in "' + SHEET_NAME + '": ' + missing.join(', '));

  var tz = ss.getSpreadsheetTimeZone();
  var rows = [];
  var skippedNoDate = 0;
  var sample = [];

  for (var r = 1; r < values.length; r++) {
    var row = values[r];
    var out = {};
    cols.forEach(function (c) { out[c.key] = row[c.idx]; });

    var date = toIsoDate_(out.date, tz);
    if (!date) {
      skippedNoDate++;
      if (sample.length < 2 && String(out.date).trim() !== '') {
        sample.push('"' + out.date + '" (' + typeof out.date + ')');
      }
      continue; // skips blank / footer rows
    }

    out.date = date;
    out.campaign = String(out.campaign || '').trim() || '(no campaign)';
    out.adGroup = String(out.adGroup || '').trim();
    ['cost', 'impressions', 'clicks', 'pageViews', 'getEstimate', 'addToCart',
     'checkout', 'bookings', 'freeBookings', 'convValue'].forEach(function (k) {
      var n = Number(out[k]);
      out[k] = isFinite(n) ? n : 0;   // blank Free Booking cells become 0
    });
    rows.push(out);
  }
  var debug = rows.length ? '' :
    'Read ' + (values.length - 1) + ' row(s) from "' + SHEET_NAME + '" but none had a readable Date. ' +
    'Skipped ' + skippedNoDate + '. Date cells seen: ' + (sample.length ? sample.join(', ') : 'none (column looks empty)') + '.';
  return { rows: rows, debug: debug };
}

function toIsoDate_(v, tz) {
  // instanceof Date can be false for values from getValues(), so check the type tag instead
  if (Object.prototype.toString.call(v) === '[object Date]' && !isNaN(v.getTime())) {
    return Utilities.formatDate(v, tz, 'yyyy-MM-dd');
  }
  // Plain number: treat as a spreadsheet date serial (days since 1899-12-30)
  if (typeof v === 'number' && v > 20000 && v < 80000) {
    return Utilities.formatDate(new Date(Math.round((v - 25569) * 86400000)), 'UTC', 'yyyy-MM-dd');
  }
  if (typeof v === 'string' && v.trim()) {
    var t = v.trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(t)) return t.slice(0, 10);
    var parsed = new Date(t); // handles "10/20/2026", "Oct 20, 2026", etc.
    if (!isNaN(parsed)) return Utilities.formatDate(parsed, tz, 'yyyy-MM-dd');
  }
  return null;
}

/* ======================================================================
   Update button: copy "Ads Import" -> "Daily"
   ====================================================================== */

// Sheet layout (A-Q): Week, Date, Cost, Impressions, CPM, Clicks, CTR, Cost/Click,
// Page View, Get Estimate, Add to Cart, Checkout, Purchase, Free Booking,
// Conv. Value, Campaign, Ad Group
var NCOLS = 17;
var COL_DATE = 1, COL_FREE = 13, COL_CAMPAIGN = 15, COL_ADGROUP = 16;

function syncFromAds_() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new Error('Another update is running. Try again in a moment.');
  try {
    var props = PropertiesService.getScriptProperties();
    var id = props.getProperty(SPREADSHEET_ID_PROPERTY);
    var ss = id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
    if (!ss) throw new Error('No spreadsheet found.');
    var tz = ss.getSpreadsheetTimeZone();

    var src = ss.getSheetByName(SOURCE_SHEET_NAME);
    if (!src) throw new Error('Tab "' + SOURCE_SHEET_NAME + '" was not found. Run the Google Ads script first.');
    var dst = ss.getSheetByName(SHEET_NAME);
    if (!dst) throw new Error('Tab "' + SHEET_NAME + '" was not found.');

    // 1) Source rows
    var srcRows = [];
    if (src.getLastRow() > 1) {
      src.getRange(2, 1, src.getLastRow() - 1, NCOLS).getValues().forEach(function (row) {
        var d = toIsoDate_(row[COL_DATE], tz);
        if (!d) return;
        row[COL_DATE] = d;
        srcRows.push(row);
      });
    }
    if (!srcRows.length) return { added: 0, updated: 0, unchanged: 0 };

    // 2) Current Daily rows
    var nDst = Math.max(dst.getLastRow() - 1, 0);
    var dstVals = nDst ? dst.getRange(2, 1, nDst, NCOLS).getValues() : [];
    var dstFormulas = nDst ? dst.getRange(2, 1, nDst, NCOLS).getFormulas() : [];
    var dstDates = dstVals.map(function (r) { return toIsoDate_(r[COL_DATE], tz); });
    var dstKey = {};
    dstVals.forEach(function (r, i) {
      if (dstDates[i]) dstKey[keyOf_(dstDates[i], r[COL_CAMPAIGN], r[COL_ADGROUP])] = i;
    });

    // 3) Refresh matching rows, collect new ones
    var updated = 0, unchanged = 0;
    var toAdd = [];
    var dirty = false;
    srcRows.forEach(function (row) {
      var k = keyOf_(row[COL_DATE], row[COL_CAMPAIGN], row[COL_ADGROUP]);
      var i = dstKey[k];
      if (i === undefined) { toAdd.push(row); return; }

      var cur = dstVals[i], changed = false;
      for (var c = 0; c < NCOLS; c++) {
        if (c === COL_DATE || c === COL_FREE || c === COL_CAMPAIGN || c === COL_ADGROUP) continue;
        if (dstFormulas[i][c]) continue;                    // keep formulas
        var a = Number(cur[c]), b = Number(row[c]);
        if (Math.abs((isFinite(a) ? a : 0) - (isFinite(b) ? b : 0)) > 0.0049) {
          cur[c] = row[c];
          changed = true;
        }
      }
      if (changed) { updated++; dirty = true; } else unchanged++;
    });

    if (dirty && nDst) {
      // write back only the values; cells that hold formulas are re-written with their formula
      var out = dstVals.map(function (r, i) {
        return r.map(function (v, c) { return dstFormulas[i][c] ? dstFormulas[i][c] : v; });
      });
      dst.getRange(2, 1, nDst, NCOLS).setValues(out);
    }

    // 4) Insert new rows in date order (newest first), without touching Free Booking
    if (toAdd.length) {
      toAdd.sort(function (a, b) {
        if (a[COL_DATE] !== b[COL_DATE]) return a[COL_DATE] < b[COL_DATE] ? 1 : -1;
        var ka = a[COL_CAMPAIGN] + '|' + a[COL_ADGROUP], kb = b[COL_CAMPAIGN] + '|' + b[COL_ADGROUP];
        return ka < kb ? -1 : ka > kb ? 1 : 0;
      });

      // position (0-based, in the original Daily list) before which each new row goes
      var groups = {};
      toAdd.forEach(function (row) {
        var pos = nDst;
        for (var i = 0; i < nDst; i++) {
          var d = dstDates[i];
          if (!d) continue;
          if (d < row[COL_DATE] ||
              (d === row[COL_DATE] &&
               (String(dstVals[i][COL_CAMPAIGN]) + '|' + String(dstVals[i][COL_ADGROUP])) >
               (row[COL_CAMPAIGN] + '|' + row[COL_ADGROUP]))) { pos = i; break; }
        }
        (groups[pos] = groups[pos] || []).push(row);
      });

      // go bottom-to-top so earlier positions stay valid
      Object.keys(groups).map(Number).sort(function (a, b) { return b - a; }).forEach(function (pos) {
        var rows = groups[pos];
        var n = rows.length;
        var atEnd = pos >= nDst;
        var firstRow = pos + 2;                        // sheet row of the insertion point
        var fmtSrc = atEnd ? (nDst ? nDst + 1 : null) : firstRow;

        if (atEnd) dst.insertRowsAfter(Math.max(dst.getLastRow(), 1), n);
        else dst.insertRowsBefore(firstRow, n);

        var target = dst.getRange(atEnd ? Math.max(dst.getLastRow() - n + 1, 2) : firstRow, 1, n, NCOLS);
        if (fmtSrc) {
          var srcRowNow = atEnd ? fmtSrc : fmtSrc + n;  // the old row got pushed down by n
          dst.getRange(srcRowNow, 1, 1, NCOLS).copyTo(target, SpreadsheetApp.CopyPasteType.PASTE_FORMAT, false);
        }
        target.setValues(rows.map(function (r) {
          var copy = r.slice();
          copy[COL_FREE] = '';                         // Free Booking is manual
          return copy;
        }));
      });
    }

    SpreadsheetApp.flush();
    return { added: toAdd.length, updated: updated, unchanged: unchanged };
  } finally {
    lock.releaseLock();
  }
}

function keyOf_(date, campaign, adGroup) {
  return date + '|' + String(campaign || '').trim() + '|' + String(adGroup || '').trim();
}

/** Compares strings without bailing out at the first mismatch. */
function safeEqual_(a, b) {
  if (a.length !== b.length) return false;
  var diff = 0;
  for (var i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function respond_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/** Run this from the editor (select testRead > Run) to see what the script reads. */
function testRead() {
  var r = readDaily_();
  Logger.log(r.rows.length + ' rows');
  Logger.log(r.debug);
  Logger.log(JSON.stringify(r.rows.slice(0, 2)));
}
