/**
 * Rapide - Google Ads -> Google Sheet importer
 *
 * Paste this into Google Ads: Tools > Bulk actions > Scripts > + New script.
 * Writes to the "Ads Import" tab (same A-Q layout as the Daily tab, newest on top).
 *
 * - Re-pulls the last DAYS_BACK days on every run (catches late conversions).
 * - Older rows are left untouched.
 * - Free Booking (column N) is manual: this script never fills it, and it
 *   preserves whatever you typed there when it refreshes a row.
 */

var CONFIG = {
  SHEET_URL: 'https://docs.google.com/spreadsheets/d/1BI9fYVt7XZkKmk3fEXUNkDBbPBbioiG2cgnSWVBVFuU/edit',
  TAB_NAME: 'Ads Import',
  DAYS_BACK: 14,               // use 90 for the first backfill run, then set back to 14
  ROUND_CONVERSIONS: true,     // attribution gives decimals; true = whole numbers

  // Google Ads campaign name -> name you want in the sheet
  CAMPAIGN_RENAMES: {
    'Broad Audience Sales PMax': 'Performance Max',
    'Broad Audience Sales Search': 'Search'
  },
  // Google Ads ad group name -> name used in the Daily tab
  AD_GROUP_RENAMES: {
    '1 - Broad Service Focus': '1 - Broad',
    '2 - Specific Service Focus': '2 - Specific'
  },
  PMAX_AD_GROUP_LABEL: '1 - Broad',   // PMax has no ad groups, so this label is used

  // Conversion action name in Google Ads (exact) -> sheet column
  // Free Booking is intentionally left out (entered manually).
  CONVERSIONS: {
    'Page view': 'pageView',
    'Get Estimate (GTM)': 'getEstimate',
    'Add to Cart (GTM)': 'addToCart',
    'Checkout (GTM)': 'checkout',
    'Purchase (GTM)': 'purchase'
  },
  VALUE_ACTION: 'Purchase (GTM)'  // whose value goes into Conv. Value
};

var HEADERS = ['Week','Date','Cost','Impressions','CPM','Clicks','CTR','Cost/Click',
  'Page View','Get Estimate','Add to Cart','Checkout','Purchase','Free Booking',
  'Conv. Value','Campaign','Ad Group'];

function main() {
  var ss = SpreadsheetApp.openByUrl(CONFIG.SHEET_URL);
  var sheet = ss.getSheetByName(CONFIG.TAB_NAME) || ss.insertSheet(CONFIG.TAB_NAME);
  var tz = AdsApp.currentAccount().getTimeZone();
  var sheetTz = ss.getSpreadsheetTimeZone();

  var end = new Date();
  var start = new Date(end.getTime() - CONFIG.DAYS_BACK * 86400000);
  var startStr = Utilities.formatDate(start, tz, 'yyyy-MM-dd');
  var endStr = Utilities.formatDate(end, tz, 'yyyy-MM-dd');

  var map = {};
  function get(date, camp, ag) {
    var k = date + '|' + camp + '|' + ag;
    if (!map[k]) map[k] = { date: date, campaign: camp, adGroup: ag, cost: 0, impr: 0, clicks: 0,
      pageView: 0, getEstimate: 0, addToCart: 0, checkout: 0, purchase: 0, value: 0 };
    return map[k];
  }
  function camp(n) { return CONFIG.CAMPAIGN_RENAMES[n] || n; }
  function adg(n) { return CONFIG.AD_GROUP_RENAMES[n] || n; }
  var range = "segments.date BETWEEN '" + startStr + "' AND '" + endStr + "'";

  // 1) Performance metrics: ad-group level (non-PMax) and campaign level (PMax)
  run("SELECT segments.date, campaign.name, ad_group.name, metrics.cost_micros, metrics.impressions, metrics.clicks " +
      "FROM ad_group WHERE " + range + " AND campaign.advertising_channel_type != 'PERFORMANCE_MAX'",
    function (r) { addPerf(get(r.segments.date, camp(r.campaign.name), adg(r.adGroup.name)), r); });
  run("SELECT segments.date, campaign.name, metrics.cost_micros, metrics.impressions, metrics.clicks " +
      "FROM campaign WHERE " + range + " AND campaign.advertising_channel_type = 'PERFORMANCE_MAX'",
    function (r) { addPerf(get(r.segments.date, camp(r.campaign.name), CONFIG.PMAX_AD_GROUP_LABEL), r); });

  // 2) Conversions by action name (must be a separate query; Google disallows mixing it with cost/clicks)
  run("SELECT segments.date, campaign.name, ad_group.name, segments.conversion_action_name, " +
      "metrics.all_conversions, metrics.all_conversions_value " +
      "FROM ad_group WHERE " + range + " AND campaign.advertising_channel_type != 'PERFORMANCE_MAX'",
    function (r) { addConv(get(r.segments.date, camp(r.campaign.name), adg(r.adGroup.name)), r); });
  run("SELECT segments.date, campaign.name, segments.conversion_action_name, " +
      "metrics.all_conversions, metrics.all_conversions_value " +
      "FROM campaign WHERE " + range + " AND campaign.advertising_channel_type = 'PERFORMANCE_MAX'",
    function (r) { addConv(get(r.segments.date, camp(r.campaign.name), CONFIG.PMAX_AD_GROUP_LABEL), r); });

  function addPerf(o, r) {
    o.cost += r.metrics.costMicros / 1e6;
    o.impr += Number(r.metrics.impressions);
    o.clicks += Number(r.metrics.clicks);
  }
  function addConv(o, r) {
    var name = r.segments.conversionActionName;
    var col = CONFIG.CONVERSIONS[name];
    if (col) o[col] += Number(r.metrics.allConversions);
    if (name === CONFIG.VALUE_ACTION) o.value += Number(r.metrics.allConversionsValue);
  }
  function run(q, fn) {
    var it = AdsApp.search(q);
    while (it.hasNext()) fn(it.next());
  }

  // 3) Read existing rows: keep older ones, remember manual Free Booking values in the refresh window
  var kept = [];
  var manualFree = {};   // key -> value typed in column N
  var manualRows = {};   // key -> [campaign, adGroup, date], for rows that may not exist in Ads data
  if (sheet.getLastRow() > 1) {
    sheet.getRange(2, 1, sheet.getLastRow() - 1, 17).getValues().forEach(function (row) {
      var d = row[1];
      var ds = Object.prototype.toString.call(d) === '[object Date]'
        ? Utilities.formatDate(d, sheetTz, 'yyyy-MM-dd') : String(d).slice(0, 10);
      if (!ds) return;
      row[15] = camp(String(row[15]).trim());
      row[16] = adg(String(row[16]).trim());
      if (ds < startStr) {
        row[1] = ds;
        kept.push(row);
      } else {
        var key = ds + '|' + row[15] + '|' + row[16];
        if (row[13] !== '' && row[13] !== null) {
          manualFree[key] = row[13];
          manualRows[key] = { date: ds, campaign: row[15], adGroup: row[16] };
        }
      }
    });
  }

  // 4) Build refreshed rows
  var rc = function (n) { return CONFIG.ROUND_CONVERSIONS ? Math.round(n) : Math.round(n * 100) / 100; };
  var used = {};
  var newRows = [];
  Object.keys(map).forEach(function (k) {
    var o = map[k];
    if (!o.impr && !o.cost && !o.clicks) return;
    used[k] = true;
    var free = manualFree[k] !== undefined ? manualFree[k] : '';   // never auto-filled
    newRows.push([
      isoWeek(o.date), o.date, round2(o.cost), o.impr,
      o.impr ? round2(o.cost / o.impr * 1000) : 0,
      o.clicks, o.impr ? o.clicks / o.impr : 0, o.clicks ? round2(o.cost / o.clicks) : 0,
      rc(o.pageView), rc(o.getEstimate), rc(o.addToCart), rc(o.checkout), rc(o.purchase), free,
      round2(o.value), o.campaign, o.adGroup
    ]);
  });

  // Keep manual Free Booking entries even if Ads returned nothing for that day/ad group
  Object.keys(manualRows).forEach(function (k) {
    if (used[k]) return;
    var m = manualRows[k];
    newRows.push([isoWeek(m.date), m.date, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, manualFree[k], 0, m.campaign, m.adGroup]);
  });

  var all = newRows.concat(kept);
  all.sort(function (a, b) {
    if (a[1] !== b[1]) return a[1] < b[1] ? 1 : -1;       // newest date first
    return a[15] < b[15] ? -1 : 1;                        // then campaign A-Z
  });

  // 5) Write
  sheet.clearContents();
  sheet.getRange(1, 1, 1, 17).setValues([HEADERS]).setFontWeight('bold');
  sheet.setFrozenRows(1);
  if (all.length) {
    sheet.getRange(2, 1, all.length, 17).setValues(all);
    sheet.getRange(2, 2, all.length, 1).setNumberFormat('mmm d ddd');
    sheet.getRange(2, 3, all.length, 1).setNumberFormat('"₱"#,##0.00');
    sheet.getRange(2, 4, all.length, 1).setNumberFormat('#,##0');
    sheet.getRange(2, 5, all.length, 1).setNumberFormat('"₱"#,##0.00');
    sheet.getRange(2, 7, all.length, 1).setNumberFormat('0.00%');
    sheet.getRange(2, 8, all.length, 1).setNumberFormat('"₱"#,##0.00');
    sheet.getRange(2, 15, all.length, 1).setNumberFormat('"₱"#,##0.00');
  }
  Logger.log('Wrote ' + all.length + ' rows (' + newRows.length + ' refreshed).');
}

function round2(n) { return Math.round(n * 100) / 100; }

function isoWeek(s) {
  var p = s.split('-');
  var d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2]));
  var day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  var y0 = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil(((d - y0) / 86400000 + 1) / 7);
}
