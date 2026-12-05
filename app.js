/* Rapide Meta Ads Dashboard */
(function () {
  'use strict';

  /* ======================================================================
     CONFIG: paste your Apps Script Web app URL (ends in /exec)
     ====================================================================== */
  var CONFIG = {
    WEB_APP_URL: 'https://script.google.com/macros/s/AKfycbwN5YHyiLQe7qsQmE9wLDbkkGQp93hsVvdXKOporM8iua_kHD_-ar3CNy5TlxnjX_2m/exec',
    TIMEOUT_MS: 30000
  };

  var TOKEN_KEY = 'rapide_dashboard_token';
  var SETTINGS_KEY = 'rapide_dashboard_settings';
  var REDUCE_MOTION = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  var COLORS = { orange: '#f29900', blue: '#3b82f6', vermilion: '#e8501b', gray: '#8a8f99' };

  /* ======================================================================
     Small helpers
     ====================================================================== */
  function $(s, el) { return (el || document).querySelector(s); }
  function el(tag, cls, html) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (html != null) n.innerHTML = html;
    return n;
  }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function loadSettings() {
    try {
      var o = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
      return { points: !!o.points, dark: !!o.dark };
    } catch (e) { return { points: false, dark: false }; }
  }
  function saveSettings() {
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings)); } catch (e) { /* storage unavailable */ }
  }
  function applyTheme() {
    document.documentElement.setAttribute('data-theme', state.settings.dark ? 'dark' : 'light');
  }
  /** Colors Chart.js needs in JS (CSS variables can't reach the canvas) */
  function theme() {
    return state.settings.dark
      ? { tick: '#8f8c83', label: '#f3f2ec', grid: '#2a292d', axis: '#2a292d', tipBg: '#232325', tipTitle: '#f3f2ec', tipBody: '#bdbab1', tipBorder: '#3e3d3c', pt: '#161617' }
      : { tick: '#737373', label: '#171717', grid: '#eeeeee', axis: '#d4d4d4', tipBg: '#171717', tipTitle: '#ffffff', tipBody: '#e5e5e5', tipBorder: 'rgba(0,0,0,0)', pt: '#ffffff' };
  }
  function store(op, val) {
    try {
      if (op === 'get') return sessionStorage.getItem(TOKEN_KEY);
      if (op === 'set') sessionStorage.setItem(TOKEN_KEY, val);
      if (op === 'del') sessionStorage.removeItem(TOKEN_KEY);
    } catch (e) { /* storage unavailable */ }
    return null;
  }

  /* ---------- Dates are handled as whole days since 1970-01-01 (UTC) ---------- */
  var DAY = 86400000;
  function dayOf(iso) {
    var p = iso.split('-');
    return Math.round(Date.UTC(+p[0], +p[1] - 1, +p[2]) / DAY);
  }
  function isoOf(d) { return new Date(d * DAY).toISOString().slice(0, 10); }
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function parts(d) {
    var t = new Date(d * DAY);
    return { y: t.getUTCFullYear(), m: t.getUTCMonth(), d: t.getUTCDate() };
  }
  function fmtShort(d) { var p = parts(d); return MON[p.m] + ' ' + p.d; }
  function fmtLong(d) { var p = parts(d); return MON[p.m] + ' ' + p.d + ', ' + p.y; }
  function fmtSpan(s, e) {
    if (s === e) return fmtLong(s);
    var a = parts(s), b = parts(e);
    return a.y === b.y ? fmtShort(s) + ' to ' + fmtLong(e) : fmtLong(s) + ' to ' + fmtLong(e);
  }
  function monthStart(d) { var p = parts(d); return Math.round(Date.UTC(p.y, p.m, 1) / DAY); }
  function monthEnd(d) { var p = parts(d); return Math.round(Date.UTC(p.y, p.m + 1, 0) / DAY); }
  function addMonths(d, n) {
    var p = parts(d);
    var last = new Date(Date.UTC(p.y, p.m + n + 1, 0)).getUTCDate();
    return Math.round(Date.UTC(p.y, p.m + n, Math.min(p.d, last)) / DAY);
  }

  /* ======================================================================
     Metrics
     pol: +1 higher is better, -1 lower is better, 0 neutral
     ====================================================================== */
  var RAW = ['cost', 'impressions', 'clicks', 'pageViews', 'getEstimate', 'addToCart',
             'checkout', 'bookings', 'freeBookings', 'convValue'];

  var M = {
    cost:         { label: 'Cost',          fmt: 'money', pol: 0 },
    cpm:          { label: 'CPM',           fmt: 'money', pol: -1 },
    impressions:  { label: 'Impressions',   fmt: 'int',   pol: 1 },
    clicks:       { label: 'Clicks',        fmt: 'int',   pol: 1 },
    convValue:    { label: 'Conv. Value',   fmt: 'money', pol: 1 },
    roas:         { label: 'ROAS',          fmt: 'x',     pol: 1 },
    pageViews:    { label: 'Page Views',    fmt: 'int',   pol: 1 },
    getEstimate:  { label: 'Get Estimate',  fmt: 'int',   pol: 1 },
    addToCart:    { label: 'Add to Cart',   fmt: 'int',   pol: 1 },
    checkout:     { label: 'Checkout',      fmt: 'int',   pol: 1 },
    bookings:     { label: 'Bookings',      fmt: 'int',   pol: 1 },
    cpb:          { label: 'Cost per Booking', fmt: 'money', pol: -1 },
    totalBookings: { label: 'Total Bookings', fmt: 'int', pol: 1 },
    freeBookings: { label: 'Free Bookings', fmt: 'int',   pol: 1 },
    r1:  { label: 'Page View to Estimate',     fmt: 'pct', pol: 1 },
    r2:  { label: 'Estimate to Cart',   fmt: 'pct', pol: 1 },
    r3:  { label: 'Cart to Checkout',       fmt: 'pct', pol: 1 },
    r4:  { label: 'Checkout to Booking',           fmt: 'pct', pol: 1 },
    cvr: { label: 'Overall CVR',                   fmt: 'pct', pol: 1, tip: 'Bookings divided by page views' },
    ctr: { label: 'CTR',           fmt: 'pct',   pol: 1 },
    cpc: { label: 'Cost/Click',    fmt: 'money', pol: -1 }
  };

  var CARD_ORDER = ['cost', 'cpm', 'impressions', 'clicks', 'convValue', 'roas',
                    'pageViews', 'getEstimate', 'addToCart', 'checkout', 'bookings', 'cpb',
                    'freeBookings', 'r1', 'r2', 'r3', 'r4', 'cvr'];

  function div(a, b) { return b > 0 ? a / b : null; }

  function zero() {
    var t = {};
    RAW.forEach(function (k) { t[k] = 0; });
    return t;
  }
  function addInto(t, r) { RAW.forEach(function (k) { t[k] += r[k] || 0; }); }

  /** Raw sums -> every metric the dashboard shows */
  function derive(t) {
    var d = {};
    RAW.forEach(function (k) { d[k] = t[k]; });
    d.cpm = div(t.cost * 1000, t.impressions);
    d.ctr = div(t.clicks, t.impressions);
    d.cpc = div(t.cost, t.clicks);
    d.cpb = div(t.cost, t.bookings);
    d.totalBookings = t.bookings + t.freeBookings;
    d.roas = div(t.convValue, t.cost);
    d.r1 = div(t.getEstimate, t.pageViews);
    d.r2 = div(t.addToCart, t.getEstimate);
    d.r3 = div(t.checkout, t.addToCart);
    d.r4 = div(t.bookings, t.checkout);
    d.cvr = div(t.bookings, t.pageViews);
    return d;
  }

  /* ---------- Number formatting ---------- */
  function scaled(v, dec) {
    var a = Math.abs(v), unit = '', n = v;
    if (a >= 1e6) { n = v / 1e6; unit = 'M'; }
    else if (a >= 1e3) { n = v / 1e3; unit = 'K'; }
    var d = unit ? (Math.abs(n) < 10 ? 2 : 1) : dec;
    return (Math.round((n + (n < 0 ? -1e-9 : 1e-9)) * Math.pow(10, d)) / Math.pow(10, d)).toFixed(d) + unit;
  }
  function fmtVal(type, v) {
    if (v == null || !isFinite(v)) return '–';
    switch (type) {
      case 'money': return v === 0 ? '₱0' : '₱' + scaled(v, Math.abs(v) < 100 ? 2 : 0);
      case 'int':   return scaled(v, 0);
      case 'pct':   return (v * 100).toFixed(1) + '%';
      case 'x':     return v.toFixed(2) + 'x';
    }
    return String(v);
  }
  function fmtFull(type, v) {
    if (v == null || !isFinite(v)) return 'No data';
    switch (type) {
      case 'money': return '₱' + v.toLocaleString('en-US', { maximumFractionDigits: 2 });
      case 'int':   return v.toLocaleString('en-US', { maximumFractionDigits: 2 });
      case 'pct':   return (v * 100).toFixed(2) + '%';
      case 'x':     return v.toFixed(2) + 'x';
    }
    return String(v);
  }
  function fmtAbsDelta(type, diff) {
    var a = Math.abs(diff);
    if (type === 'pct') return (a * 100).toFixed(1) + ' pts';
    return fmtVal(type, a);
  }

  /** Compare two values. Returns null when there is nothing to compare. */
  function delta(m, cur, prev) {
    if (cur == null || prev == null) return null;
    var diff = cur - prev;
    var pct = prev !== 0 ? diff / Math.abs(prev) : null;
    var dir = Math.abs(diff) < 1e-9 ? 0 : (diff > 0 ? 1 : -1);
    var good = dir === 0 || m.pol === 0 ? 0 : (dir === m.pol ? 1 : -1);
    return { diff: diff, pct: pct, dir: dir, good: good };
  }
  function pctText(p) {
    if (p == null) return '';
    return (p > 0 ? '+' : p < 0 ? '−' : '') + Math.abs(p * 100).toFixed(1) + '%';
  }

  /* ======================================================================
     State
     ====================================================================== */
  var state = {
    rows: [],
    dataMin: 0,
    dataMax: 0,
    campaign: '',
    adGroup: '',
    rangePreset: 'last30',
    rangeCustom: null,
    cmpMode: 'off',
    cmpCustom: null,
    chartView: {},
    chartSel: {},
    settings: loadSettings(),
    bdBy: 'campaign',
    bdMetric: 'cost',
    bdSort: { key: 'cost', dir: -1 },
    token: null,
    charts: {},
    bdChart: null
  };

  /* ======================================================================
     API
     ====================================================================== */
  function ApiError(kind, message, detail) {
    this.kind = kind;       // 'config' | 'network' | 'token' | 'server'
    this.message = message;
    this.detail = detail || '';
  }

  function fetchData(token, action, timeoutMs) {
    if (!CONFIG.WEB_APP_URL || CONFIG.WEB_APP_URL.indexOf('PASTE_') === 0) {
      return Promise.reject(new ApiError('config', 'The dashboard has no data source yet.',
        'Set WEB_APP_URL at the top of app.js to your Apps Script Web app URL.'));
    }
    var ctrl = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); }, timeoutMs || CONFIG.TIMEOUT_MS);

    return fetch(CONFIG.WEB_APP_URL, {
      method: 'POST',
      // text/plain avoids a CORS preflight, which Apps Script can't answer
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(action ? { token: token, action: action } : { token: token }),
      redirect: 'follow',
      signal: ctrl.signal
    }).then(function (res) {
      clearTimeout(timer);
      return res.text().then(function (text) {
        var json;
        try { json = JSON.parse(text); } catch (e) {
          throw new ApiError('network', 'The server replied, but not with data.',
            'Check that the web app is deployed with access set to "Anyone" and the URL is the /exec link (HTTP ' + res.status + ').');
        }
        if (json && json.ok) return json;
        if (json && json.code === 'INVALID_TOKEN') throw new ApiError('token', 'That token is not correct.', 'Check it and try again.');
        if (json && json.code === 'NOT_CONFIGURED') throw new ApiError('server', 'The server has no token set.', json.message || '');
        throw new ApiError('server', 'The server could not load the data.', (json && json.message) || 'Unknown server error.');
      });
    }, function (err) {
      clearTimeout(timer);
      if (err && err.name === 'AbortError') {
        throw new ApiError('network', 'Could not connect: the request timed out.', 'Check your internet connection and try again.');
      }
      throw new ApiError('network', 'Could not connect to the data source.', 'Check your internet connection and that the web app URL is correct, then try again.');
    });
  }

  /* ======================================================================
     Sign in
     ====================================================================== */
  function showLoginError(err) {
    var box = $('#loginError');
    box.className = 'login-error ' + (err.kind === 'token' ? 'token' : err.kind === 'network' ? 'network' : 'server');
    $('#loginErrorTitle').textContent = err.kind === 'token' ? 'Wrong token' :
      err.kind === 'network' ? 'Connection problem' :
      err.kind === 'config' ? 'Setup needed' : 'Server error';
    $('#loginErrorBody').textContent = err.message + (err.detail ? ' ' + err.detail : '');
    box.hidden = false;
  }

  function connect(token) {
    var btn = $('#loginBtn');
    btn.disabled = true;
    btn.textContent = 'Connecting…';
    $('#loginError').hidden = true;

    return fetchData(token).then(function (json) {
      state.token = token;
      store('set', token);
      loadRows(json);
      $('#login').hidden = true;
      $('#app').hidden = false;
      $('#token').value = '';
      initUI();
      render();
    }).catch(function (err) {
      if (!(err instanceof ApiError)) {
        console.error(err);
        err = new ApiError('server', 'Something went wrong while building the dashboard.', String(err && err.message || err));
      }
      if (err.kind === 'token') store('del');
      showLoginError(err);
      $('#login').hidden = false;
      $('#app').hidden = true;
    }).then(function () {
      btn.disabled = false;
      btn.textContent = 'Connect';
    });
  }

  function refresh() {
    var b = $('#refresh');
    b.disabled = true;
    b.textContent = 'Refreshing…';
    $('#banner').hidden = true;
    fetchData(state.token).then(function (json) {
      loadRows(json);
      syncFilterOptions();
      render();
    }).catch(function (err) {
      if (err.kind === 'token') { signOut('The token is no longer valid. Sign in again.'); return; }
      var bn = $('#banner');
      bn.className = 'banner error';
      bn.textContent = (err.kind === 'network' ? 'Could not refresh: ' : 'Refresh failed: ') + err.message + ' Showing the last loaded data.';
      bn.hidden = false;
    }).then(function () {
      b.disabled = false;
      b.textContent = 'Refresh';
    });
  }

  function updateFromAds() {
    var b = $('#updateBtn');
    b.disabled = true;
    b.textContent = 'Updating…';
    $('#banner').hidden = true;
    fetchData(state.token, 'sync', 120000).then(function (json) {
      loadRows(json);
      syncFilterOptions();
      render();
      var s = json.sync || {};
      var bn = $('#banner');
      bn.className = 'banner success';
      bn.textContent = 'Daily tab updated: ' + (s.added || 0) + ' new row' + (s.added === 1 ? '' : 's') +
        ' added, ' + (s.updated || 0) + ' updated, ' + (s.unchanged || 0) + ' unchanged.';
      if (s.skipped) {
        bn.className = 'banner';
        bn.textContent += ' Skipped ' + s.skipped + ' row' + (s.skipped === 1 ? '' : 's') +
          ' with names Daily does not use (' + (s.skippedNames || []).join('; ') + '). Add them to the alias list in Code.gs.';
      }
      bn.hidden = false;
    }).catch(function (err) {
      if (err.kind === 'token') { signOut('The token is no longer valid. Sign in again.'); return; }
      var bn = $('#banner');
      bn.className = 'banner error';
      bn.textContent = 'Update failed: ' + err.message + (err.detail ? ' ' + err.detail : '');
      bn.hidden = false;
    }).then(function () {
      b.disabled = false;
      b.textContent = 'Update';
    });
  }

  function signOut(msg) {
    store('del');
    state.token = null;
    $('#app').hidden = true;
    $('#login').hidden = false;
    if (msg) showLoginError(new ApiError('token', msg, ''));
    $('#token').focus();
  }

  /* ======================================================================
     Data
     ====================================================================== */
  function loadRows(json) {
    var rows = (json.rows || []).map(function (r) {
      var o = { day: dayOf(String(r.date).slice(0, 10)), campaign: r.campaign || '', adGroup: r.adGroup || '' };
      RAW.forEach(function (k) { o[k] = Number(r[k]) || 0; });
      return o;
    }).filter(function (r) { return isFinite(r.day); });
    state.rows = rows;
    state.debug = json.debug || '';
    if (rows.length) {
      state.dataMin = Math.min.apply(null, rows.map(function (r) { return r.day; }));
      state.dataMax = Math.max.apply(null, rows.map(function (r) { return r.day; }));
    } else {
      state.dataMin = state.dataMax = dayOf(new Date().toISOString().slice(0, 10));
    }
    var t = new Date(json.updatedAt || Date.now());
    $('#updated').textContent = 'Updated ' + t.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  }

  function filteredRows() {
    return state.rows.filter(function (r) {
      return (!state.campaign || r.campaign === state.campaign) &&
             (!state.adGroup || r.adGroup === state.adGroup);
    });
  }

  function dayMapOf(rows) {
    var map = {};
    rows.forEach(function (r) {
      var t = map[r.day] || (map[r.day] = zero());
      addInto(t, r);
    });
    return map;
  }
  function sumRange(map, s, e) {
    var t = zero();
    for (var d = s; d <= e; d++) if (map[d]) addInto(t, map[d]);
    return t;
  }

  /* ---------- Ranges ---------- */
  function resolveRange() {
    var max = state.dataMax, min = state.dataMin, p = state.rangePreset;
    switch (p) {
      case 'last7':  return { s: max - 6, e: max };
      case 'last14': return { s: max - 13, e: max };
      case 'last30': return { s: max - 29, e: max };
      case 'last90': return { s: max - 89, e: max };
      case 'thisMonth': return { s: monthStart(max), e: max };
      case 'lastMonth':
        var prev = monthStart(max) - 1;
        return { s: monthStart(prev), e: prev };
      case 'all': return { s: min, e: max };
    }
    var c = state.rangeCustom || { s: max - 29, e: max };
    return c.s <= c.e ? c : { s: c.e, e: c.s };
  }

  function resolveCompare(range) {
    switch (state.cmpMode) {
      case 'wow': return { s: range.s - 7, e: range.e - 7 };
      case 'mom': return { s: addMonths(range.s, -1), e: addMonths(range.e, -1) };
      case 'custom':
        var c = state.cmpCustom;
        if (!c) {
          var len = range.e - range.s;
          c = { s: range.s - len - 1, e: range.s - 1 };
          state.cmpCustom = c;
        }
        return c.s <= c.e ? c : { s: c.e, e: c.s };
    }
    return null;
  }

  /* ======================================================================
     UI wiring
     ====================================================================== */
  var uiReady = false;

  function initUI() {
    if (uiReady) { syncFilterOptions(); syncInputs(); return; }
    uiReady = true;

    buildCards();
    buildChartCards();
    buildBdMetricOptions();
    syncFilterOptions();
    syncInputs();
    ['#fCampaign', '#fAdGroup', '#fRange', '#fCompare', '#bdMetric'].forEach(function (q) { skinSelect($(q)); });

    $('#fCampaign').addEventListener('change', function (e) {
      state.campaign = e.target.value;
      syncFilterOptions();
      render();
    });
    $('#fAdGroup').addEventListener('change', function (e) { state.adGroup = e.target.value; render(); });

    $('#fRange').addEventListener('change', function (e) {
      state.rangePreset = e.target.value;
      if (state.rangePreset === 'custom' && !state.rangeCustom) {
        var cur = resolveRange();
        state.rangeCustom = { s: cur.s, e: cur.e };
      }
      syncInputs();
      render();
    });
    function bindDate(id, obj, key) {
      $(id).addEventListener('change', function (e) {
        if (!e.target.value) return;
        state[obj] = state[obj] || { s: state.dataMin, e: state.dataMax };
        state[obj][key] = dayOf(e.target.value);
        render();
      });
    }
    bindDate('#rStart', 'rangeCustom', 's');
    bindDate('#rEnd', 'rangeCustom', 'e');
    bindDate('#cStart', 'cmpCustom', 's');
    bindDate('#cEnd', 'cmpCustom', 'e');

    $('#fCompare').addEventListener('change', function (e) {
      state.cmpMode = e.target.value;
      if (state.cmpMode === 'custom') state.cmpCustom = null;
      syncInputs();
      render();
    });

    $('#refresh').addEventListener('click', refresh);
    $('#updateBtn').addEventListener('click', updateFromAds);
    $('#signout').addEventListener('click', function () { signOut(); });

    $('#bdBy').addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (!b) return;
      state.bdBy = b.dataset.v;
      renderBreakdown();
    });
    $('#bdMetric').addEventListener('change', function (e) { state.bdMetric = e.target.value; renderBreakdown(); });
  }

  function syncFilterOptions() {
    var camps = uniq(state.rows.map(function (r) { return r.campaign; }));
    if (state.campaign && camps.indexOf(state.campaign) < 0) state.campaign = '';
    fillSelect($('#fCampaign'), camps, 'All campaigns', state.campaign);

    var groups = uniq(state.rows.filter(function (r) { return !state.campaign || r.campaign === state.campaign; })
      .map(function (r) { return r.adGroup; }));
    if (state.adGroup && groups.indexOf(state.adGroup) < 0) state.adGroup = '';
    fillSelect($('#fAdGroup'), groups, 'All ad groups', state.adGroup);
  }
  function uniq(a) {
    return a.filter(function (v, i) { return v && a.indexOf(v) === i; }).sort();
  }
  function fillSelect(sel, items, allLabel, value) {
    sel.innerHTML = '';
    var o = el('option'); o.value = ''; o.textContent = allLabel; sel.appendChild(o);
    items.forEach(function (v) { var x = el('option'); x.value = v; x.textContent = v; sel.appendChild(x); });
    sel.value = value;
  }

  function syncInputs() {
    $('#fRange').value = state.rangePreset;
    $('#fCompare').value = state.cmpMode;
    $('#rangeCustom').hidden = state.rangePreset !== 'custom';
    $('#cmpCustom').hidden = state.cmpMode !== 'custom';
    var r = resolveRange();
    $('#rStart').value = isoOf(r.s);
    $('#rEnd').value = isoOf(r.e);
    var c = resolveCompare(r);
    if (c && state.cmpMode === 'custom') { $('#cStart').value = isoOf(c.s); $('#cEnd').value = isoOf(c.e); }
  }

  /* ======================================================================
     Rendering
     ====================================================================== */
  var ctx = null; // computed once per render

  function render() {
    if (!state.rows.length) {
      var bn = $('#banner');
      bn.className = 'banner';
      bn.textContent = 'The Daily tab returned no rows. ' + (state.debug || '');
      bn.hidden = false;
    }
    var rows = filteredRows();
    var range = resolveRange();
    var cmp = resolveCompare(range);
    ctx = { rows: rows, map: dayMapOf(rows), range: range, cmp: cmp };

    // keep the date inputs showing the resolved range when a preset is used
    $('#rStart').value = isoOf(range.s);
    $('#rEnd').value = isoOf(range.e);
    if (cmp && state.cmpMode === 'custom') { $('#cStart').value = isoOf(cmp.s); $('#cEnd').value = isoOf(cmp.e); }

    var note = fmtSpan(range.s, range.e);
    if (cmp) note += '   compared with   ' + fmtSpan(cmp.s, cmp.e);
    $('#rangeNote').textContent = note;

    var cur = sumRange(ctx.map, range.s, range.e);
    var hasData = RAW.some(function (k) { return cur[k] > 0; });
    var bn2 = $('#banner');
    if (state.rows.length && !hasData) {
      bn2.className = 'banner';
      bn2.textContent = 'No data matches these filters in this date range.';
      bn2.hidden = false;
    } else if (state.rows.length && bn2.className.indexOf('error') < 0) {
      bn2.hidden = true;
    }

    renderCards();
    renderCharts();
    renderBreakdown();
  }

  /* ---------- Scorecards ---------- */
  function buildCards() {
    var wrap = $('#cards');
    wrap.innerHTML = '';
    CARD_ORDER.forEach(function (k) {
      var c = el('div', 'card');
      c.id = 'card-' + k;
      c.innerHTML = '<div class="label">' + esc(M[k].label) + '</div><div class="value"></div><div class="delta" hidden></div><div class="prev" hidden></div>';
      if (M[k].tip) c.title = M[k].tip;
      wrap.appendChild(c);
    });
  }

  function renderCards() {
    var cur = derive(sumRange(ctx.map, ctx.range.s, ctx.range.e));
    var prev = ctx.cmp ? derive(sumRange(ctx.map, ctx.cmp.s, ctx.cmp.e)) : null;
    $('#cards').classList.toggle('cmp', !!prev);

    CARD_ORDER.forEach(function (k) {
      var m = M[k], card = $('#card-' + k);
      var v = $('.value', card), d = $('.delta', card), p = $('.prev', card);
      v.textContent = fmtVal(m.fmt, cur[k]);
      v.title = fmtFull(m.fmt, cur[k]);

      if (!prev) { d.hidden = true; p.hidden = true; return; }

      var dl = delta(m, cur[k], prev[k]);
      d.hidden = false; p.hidden = false;
      p.textContent = 'vs ' + fmtVal(m.fmt, prev[k]);
      p.title = fmtFull(m.fmt, prev[k]);

      if (!dl) { d.className = 'delta'; d.textContent = '–'; return; }
      d.className = 'delta' + (dl.good > 0 ? ' up' : dl.good < 0 ? ' down' : '');
      var arrow = dl.dir > 0 ? '▲' : dl.dir < 0 ? '▼' : '–';
      d.innerHTML = arrow + ' ' + esc(fmtAbsDelta(m.fmt, dl.diff)) +
        (dl.pct != null ? '<span class="pct">' + esc(pctText(dl.pct)) + '</span>' : '');
    });
  }

  /* ---------- Chart cards ----------
     pick 'multi': chips toggle metrics (max 2, first picked = left axis, second = right axis)
     pick 'mode' : chips choose one view
     def = what the chart shows until you change it                                  */
  var CHARTS = [
    { id: 'spend', title: 'Spending', pick: 'multi', max: 2, def: ['cost'], metrics: [
      { key: 'cost',     label: 'Spend',            type: 'line', color: COLORS.vermilion },
      { key: 'bookings', label: 'Bookings',         type: 'bar',  color: COLORS.blue },
      { key: 'cpb',      label: 'Cost per booking', type: 'line', color: COLORS.orange }] },
    { id: 'bks', title: 'Bookings', pick: 'mode', def: 'total', modes: [
      { id: 'total', label: 'Total', series: [
        { key: 'totalBookings', label: 'Total bookings', type: 'bar', color: COLORS.blue }] },
      { id: 'paid', label: 'Paid', series: [
        { key: 'bookings', label: 'Paid bookings', type: 'bar', color: COLORS.blue }] },
      { id: 'stack', label: 'Paid + Free', stacked: true, series: [
        { key: 'bookings',     label: 'Paid bookings', type: 'bar', color: COLORS.blue },
        { key: 'freeBookings', label: 'Free bookings', type: 'bar', color: COLORS.orange }] }] },
    { id: 'traffic', title: 'Traffic Performance', pick: 'multi', max: 2, def: ['impressions'], metrics: [
      { key: 'impressions', label: 'Impressions', type: 'line', color: COLORS.orange },
      { key: 'cpm',         label: 'CPM',         type: 'bar',  color: COLORS.blue }] },
    { id: 'click', title: 'Click Performance', pick: 'multi', max: 2, def: ['clicks'], metrics: [
      { key: 'clicks', label: 'Click volume', type: 'line', color: COLORS.orange },
      { key: 'ctr',    label: 'CTR',          type: 'line', color: COLORS.vermilion },
      { key: 'cpc',    label: 'Cost/click',   type: 'bar',  color: COLORS.blue }] },
    { id: 'profit', title: 'Profitability', pick: 'multi', max: 2, def: ['convValue'], metrics: [
      { key: 'convValue', label: 'Conversion value', type: 'line', color: COLORS.orange },
      { key: 'roas',      label: 'ROAS',             type: 'bar',  color: COLORS.blue }] }
  ];

  /* ---------- Saved chart choices ----------
     CS.sel    chosen metrics / mode per built-in chart
     CS.view   detail level per chart: 'day' | 'week' | 'month' (missing = automatic)
     CS.all    charts switched to "All time"
     CS.type   bar / line overrides per chart and metric
     CS.custom the custom charts: { id, title, series: [{ key, type }], stacked } */
  var CHARTS_KEY = 'rapide_dashboard_charts';
  var LV = ['day', 'week', 'month'];
  var LNAME = { day: 'Daily', week: 'Weekly', month: 'Monthly' };
  var CUSTOM_COLORS = [COLORS.vermilion, COLORS.blue, COLORS.orange];
  var CUSTOM_SLOTS = 3;
  var CUSTOM_ORDER = CARD_ORDER.concat(['totalBookings', 'ctr', 'cpc']);
  var BAR_BY_DEFAULT = ['cost', 'impressions', 'clicks', 'pageViews', 'getEstimate', 'addToCart', 'checkout',
                        'bookings', 'freeBookings', 'totalBookings', 'convValue'];
  var GEAR_SVG = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>';

  function defaultType(k) { return BAR_BY_DEFAULT.indexOf(k) >= 0 ? 'bar' : 'line'; }
  function validCustom(c) {
    return !!(c && typeof c.id === 'string' && Array.isArray(c.series) && c.series.length &&
      c.series.every(function (s) { return s && M[s.key] && (s.type === 'bar' || s.type === 'line'); }));
  }
  function loadCharts() {
    var o = {};
    try { o = JSON.parse(localStorage.getItem(CHARTS_KEY) || '{}') || {}; } catch (e) { o = {}; }
    var cs = { sel: {}, view: {}, all: {}, type: {}, custom: [] };
    ['sel', 'view', 'all', 'type'].forEach(function (k) {
      if (o[k] && typeof o[k] === 'object' && !Array.isArray(o[k])) cs[k] = o[k];
    });
    if (Array.isArray(o.custom)) cs.custom = o.custom.filter(validCustom).slice(0, 24);
    return cs;
  }
  function saveCharts() {
    try { localStorage.setItem(CHARTS_KEY, JSON.stringify(CS)); } catch (e) { /* storage unavailable */ }
  }
  var CS = loadCharts();
  state.chartView = CS.view;
  state.chartSel = CS.sel;

  function customDef(c) { return { id: c.id, title: c.title, pick: 'custom', custom: true, cfg: c }; }
  function allDefs() { return CHARTS.concat(CS.custom.map(customDef)); }
  function findDef(id) { return allDefs().filter(function (d) { return d.id === id; })[0]; }

  /** Saved metric choice for a built-in chart, checked against what the chart offers */
  function normaliseSel(def) {
    var s = CS.sel[def.id];
    if (def.pick === 'mode') {
      CS.sel[def.id] = def.modes.some(function (m) { return m.id === s; }) ? s : def.def;
    } else {
      var keys = def.metrics.map(function (m) { return m.key; });
      s = Array.isArray(s) ? s.filter(function (k, i) { return keys.indexOf(k) >= 0 && s.indexOf(k) === i; }).slice(0, def.max) : [];
      CS.sel[def.id] = s.length ? s : def.def.slice();
    }
  }

  /* ---------- Detail level (drill up / drill down) ---------- */
  function rangeFor(def) { return CS.all[def.id] ? { s: state.dataMin, e: state.dataMax } : ctx.range; }
  function isManual(def) { return LV.indexOf(CS.view[def.id]) >= 0; }
  /** Automatic detail: daily up to ~2 months, weekly up to ~6.5 months, monthly beyond */
  function levelFor(def) {
    if (isManual(def)) return CS.view[def.id];
    var r = rangeFor(def), n = r.e - r.s + 1;
    return n <= 62 ? 'day' : n <= 200 ? 'week' : 'month';
  }
  function syncDrill(card, def) {
    var lv = levelFor(def), i = LV.indexOf(lv), manual = isManual(def), all = !!CS.all[def.id];
    var lab = $('.dlab', card), up = $('[data-d="up"]', card), down = $('[data-d="down"]', card);
    // levels: Daily > Weekly > Monthly > All time (all data, ignoring the date range)
    lab.textContent = all ? 'All time' : manual ? LNAME[lv] : 'Auto';
    lab.title = all || manual ? 'Back to automatic detail' : 'Automatic detail (' + LNAME[lv] + '), picked from the length of the date range';
    lab.classList.toggle('auto', !manual && !all);
    up.disabled = all;
    up.title = all ? 'Already at the broadest level' : lv === 'month' ? 'Drill up to All time' : 'Drill up to ' + LNAME[LV[i + 1]];
    down.disabled = !all && i <= 0;
    down.title = all ? 'Drill down to Monthly' : down.disabled ? 'Already at the finest level' : 'Drill down to ' + LNAME[LV[i - 1]];
  }

  /* ---------- Building the chart cards ---------- */
  function buildChartCard(def) {
    var card = el('div', 'chart-card');
    card.id = 'cc-' + def.id;
    var head = el('div', 'chart-head');

    var top = el('div', 'chart-title');
    top.appendChild(el('h3', null, esc(def.title)));
    var gear = el('button', 'gear', GEAR_SVG);
    gear.type = 'button';
    gear.title = 'Chart settings';
    gear.setAttribute('aria-label', 'Settings for ' + def.title);
    gear.setAttribute('aria-haspopup', 'dialog');
    gear.addEventListener('click', function () { openChartForm(def.id, gear); });
    top.appendChild(gear);
    head.appendChild(top);

    if (!def.custom) {
      normaliseSel(def);
      var chips = el('div', 'chips');
      chips.setAttribute('role', 'group');
      chips.setAttribute('aria-label', def.title + (def.pick === 'mode' ? ' view' : ' metrics'));
      if (def.pick === 'multi') chips.title = 'Pick up to ' + def.max + ' metrics';
      var items = def.pick === 'mode'
        ? def.modes.map(function (m) { return { k: m.id, l: m.label }; })
        : def.metrics.map(function (m) { return { k: m.key, l: m.label }; });
      items.forEach(function (it) {
        var b = el('button', 'chip', esc(it.l));
        b.type = 'button';
        b.dataset.k = it.k;
        chips.appendChild(b);
      });
      var syncChips = function () {
        var sel = CS.sel[def.id];
        Array.prototype.forEach.call(chips.children, function (b) {
          var on = def.pick === 'mode' ? sel === b.dataset.k : sel.indexOf(b.dataset.k) >= 0;
          b.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
      };
      chips.addEventListener('click', function (e) {
        var b = e.target.closest('button');
        if (!b) return;
        var k = b.dataset.k;
        if (def.pick === 'mode') {
          CS.sel[def.id] = k;
        } else {
          var sel = CS.sel[def.id], i = sel.indexOf(k);
          if (i >= 0) { if (sel.length > 1) sel.splice(i, 1); }          // always keep one
          else { sel.push(k); if (sel.length > def.max) sel.shift(); }   // a new pick replaces the oldest
        }
        saveCharts();
        syncChips();
        drawChart(def);
      });
      syncChips();
      head.appendChild(chips);
    }

    // drill: detail level, up (coarser), down (finer), all time
    var drill = el('div', 'drill',
      '<button type="button" class="dlab" data-d="auto"></button>' +
      '<button type="button" data-d="up" aria-label="Drill up">▲</button>' +
      '<button type="button" data-d="down" aria-label="Drill down">▼</button>');
    drill.setAttribute('role', 'group');
    drill.setAttribute('aria-label', def.title + ' detail level');
    drill.addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (!b || b.disabled) return;
      var d = b.dataset.d;
      if (d === 'auto') { delete CS.view[def.id]; delete CS.all[def.id]; }
      else if (CS.all[def.id]) {                       // from All time, only down is possible: back to Monthly
        delete CS.all[def.id]; CS.view[def.id] = 'month';
      } else {
        var i = LV.indexOf(levelFor(def)) + (d === 'up' ? 1 : -1);
        if (i >= LV.length) { CS.all[def.id] = true; CS.view[def.id] = 'month'; }   // past Monthly = All time
        else CS.view[def.id] = LV[Math.max(0, i)];
      }
      saveCharts();
      drawChart(def);
    });
    top.insertBefore(drill, gear);   // upper right, next to the settings gear

    card.appendChild(head);
    card.appendChild(el('div', 'legend'));
    var body = el('div', 'chart-body');
    body.appendChild(document.createElement('canvas'));
    card.appendChild(body);
    return card;
  }

  function buildChartCards() {
    var wrap = $('#charts');
    Object.keys(state.charts).forEach(function (k) { if (state.charts[k]) state.charts[k].destroy(); });
    state.charts = {};
    wrap.innerHTML = '';
    allDefs().forEach(function (def) { wrap.appendChild(buildChartCard(def)); });

    var add = el('div', 'chart-card soon');
    add.id = 'cc-custom';
    add.innerHTML =
      '<button type="button" class="plus" aria-label="Create a custom chart" aria-haspopup="dialog">' +
      '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg></button>' +
      '<h3>Custom chart</h3>' +
      '<p>Build your own bar, stacked bar, line or bar + line chart from any metrics.</p>';
    $('.plus', add).addEventListener('click', function () { openChartForm(null, this); });
    wrap.appendChild(add);
  }

  function renderCharts() { allDefs().forEach(drawChart); }

  /** Split [s,e] into day / week / month buckets */
  function makeBuckets(view, s, e) {
    var out = [], d;
    if (view === 'day') {
      for (d = s; d <= e; d++) out.push({ s: d, e: d, short: fmtShort(d), long: fmtLong(d) });
    } else if (view === 'week') {
      for (d = s; d <= e; d += 7) {
        var be = Math.min(d + 6, e);
        out.push({ s: d, e: be, short: fmtShort(d), long: 'Week of ' + fmtSpan(d, be) });
      }
    } else {
      for (d = monthStart(s); d <= e; d = monthEnd(d) + 1) {
        var bs = Math.max(d, s), be2 = Math.min(monthEnd(d), e), p = parts(d);
        out.push({ s: bs, e: be2, short: MON[p.m] + ' ' + p.y, long: MON[p.m] + ' ' + p.y + (bs !== d || be2 !== monthEnd(d) ? ' (' + fmtSpan(bs, be2) + ')' : '') });
      }
    }
    return out;
  }

  function bucketData(buckets) {
    return buckets.map(function (b) { return derive(sumRange(ctx.map, b.s, b.e)); });
  }

  function rgba(hex, a) {
    var n = parseInt(hex.slice(1), 16);
    return 'rgba(' + (n >> 16) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
  }

  function tickFmt(fmtType) {
    return function (v) {
      if (fmtType === 'pct') return Math.round(v * 1000) / 10 + '%';
      if (fmtType === 'x') return v + 'x';
      return fmtVal(fmtType, v).replace(/(\.\d*?)0+(?=[KM]?$)/, '$1').replace(/\.(?=[KM]?$)/, '');
    };
  }

  /** Stacked bars: only the topmost non-empty segment gets rounded top corners */
  function stackRadius(r) {
    return function (c) {
      var ch = c.chart, i = c.dataIndex, me = c.dataset, top = true;
      ch.data.datasets.forEach(function (d, j) {
        if (d !== me && d.stack === me.stack && d.order > me.order && ch.isDatasetVisible(j) && Number(d.data[i]) > 0) top = false;
      });
      return top ? { topLeft: r, topRight: r, bottomLeft: 0, bottomRight: 0 }
                 : { topLeft: 0, topRight: 0, bottomLeft: 0, bottomRight: 0 };
    };
  }

  function gradient(color, top, bottom) {
    return function (c) {
      var ch = c.chart, area = ch.chartArea;
      if (!area) return rgba(color, top);
      var g = ch.ctx.createLinearGradient(0, area.top, 0, area.bottom);
      g.addColorStop(0, rgba(color, top));
      g.addColorStop(1, rgba(color, bottom));
      return g;
    };
  }

  /** Metrics that share a kind of value (money, count, %, x) share an axis; the first different kind goes on the right */
  function assignAxes(list, stacked) {
    var first = list.length ? M[list[0].key].fmt : 'int';
    return list.map(function (s) {
      var o = {}; for (var k in s) o[k] = s[k];
      o.axis = stacked || M[s.key].fmt === first ? 'y' : 'y1';
      return o;
    });
  }

  /** The series currently on show for a chart, with bar/line choices and axes applied */
  function activeSeries(def) {
    var ov = CS.type[def.id] || {};
    function withType(s) {
      var o = {}; for (var k in s) o[k] = s[k];
      if (ov[s.key] === 'bar' || ov[s.key] === 'line') o.type = ov[s.key];
      return o;
    }
    if (def.pick === 'mode') {
      var mode = def.modes.filter(function (m) { return m.id === CS.sel[def.id]; })[0] || def.modes[0];
      return { stacked: !!mode.stacked, series: assignAxes(mode.series.map(mode.stacked ? function (s) { return s; } : withType), !!mode.stacked) };
    }
    if (def.pick === 'custom') {
      var cfg = def.cfg;
      var list = cfg.series.map(function (s, i) {
        return { key: s.key, label: M[s.key].label, type: s.type, color: CUSTOM_COLORS[i % CUSTOM_COLORS.length] };
      });
      return { stacked: !!cfg.stacked, series: assignAxes(list, !!cfg.stacked) };
    }
    var sel = CS.sel[def.id];
    var chosen = def.metrics.filter(function (m) { return sel.indexOf(m.key) >= 0; }).map(withType);
    return { stacked: false, series: assignAxes(chosen, false) };
  }

  function drawChart(def) {
    var card = $('#cc-' + def.id);
    if (!card) return;
    var canvas = $('canvas', card), body = $('.chart-body', card);
    var legend = $('.legend', card);
    var th = theme();

    if (state.charts[def.id]) { state.charts[def.id].destroy(); state.charts[def.id] = null; }
    var oldMsg = $('.empty', body); if (oldMsg) oldMsg.remove();

    if (typeof Chart === 'undefined') {
      body.appendChild(el('div', 'empty', 'Charts could not load. Check your connection and refresh the page.'));
      return;
    }
    if (!ctx) return;

    var all = !!CS.all[def.id];
    var level = levelFor(def);
    syncDrill(card, def);

    var act = activeSeries(def), series = act.series, stacked = act.stacked, solo = series.length === 1;
    var nBars = series.filter(function (s) { return s.type === 'bar'; }).length;

    var range = rangeFor(def);
    var cmp = all ? null : ctx.cmp;

    var cur = makeBuckets(level, range.s, range.e);
    var curD = bucketData(cur);
    var prev = null, prevD = null;
    if (cmp) {
      prev = makeBuckets(level, cmp.s, cmp.e);
      prevD = bucketData(prev);
    }

    // legend
    var lg = '';
    series.forEach(function (s) {
      lg += '<span><i class="' + (s.type === 'bar' ? 'bar' : '') + '" style="background:' + s.color + '"></i>' + esc(s.label) + '</span>';
    });
    if (cmp) lg += '<span><i class="ghost" style="background:' + COLORS.gray + '"></i>Comparison period</span>';
    else if (all) lg += '<span>All data, date range ignored</span>';
    legend.innerHTML = lg;

    var n = cur.length;
    var pts = !!state.settings.points;
    var datasets = [];

    series.forEach(function (s, i) {
      var m = M[s.key];
      var curVals = curD.map(function (d) { return d[s.key]; });
      var isBar = s.type === 'bar';

      var ds = {
        type: s.type,
        label: s.label,
        data: curVals,
        yAxisID: s.axis,
        order: isBar ? 2 + i : i,
        borderColor: s.color,
        backgroundColor: isBar ? rgba(s.color, 0.9) : (solo ? gradient(s.color, 0.28, 0) : s.color),
        borderWidth: isBar ? 0 : 2.5,
        borderCapStyle: 'round',
        borderJoinStyle: 'round',
        pointRadius: pts ? 3 : 0,
        pointHoverRadius: 5,
        pointHitRadius: 12,
        pointBackgroundColor: th.pt,
        pointBorderColor: s.color,
        pointBorderWidth: 2,
        tension: 0.4,
        cubicInterpolationMode: 'monotone',
        spanGaps: false,
        fill: !isBar && solo ? 'origin' : false,
        _fmt: m.fmt
      };
      if (isBar) {
        ds.borderRadius = stacked ? stackRadius(4) : 5;
        ds.borderSkipped = false;
        if (stacked) { ds.stack = 'cur'; ds.barPercentage = 0.7; ds.categoryPercentage = 0.9; ds.maxBarThickness = 26; }
        else if (nBars > 1) { ds.grouped = true; ds.barPercentage = 0.9; ds.categoryPercentage = 0.8; ds.maxBarThickness = 22; }   // bars sit side by side
        else { ds.grouped = false; ds.barPercentage = 0.55; ds.categoryPercentage = 0.9; ds.maxBarThickness = 28; }
      }
      datasets.push(ds);

      if (prevD) {
        var pv = [];
        for (var k = 0; k < n; k++) pv.push(prevD[k] ? prevD[k][s.key] : null);
        var g = {
          type: s.type,
          label: s.label + ' (comparison)',
          data: pv,
          yAxisID: s.axis,
          order: 10 + (isBar ? 2 + i : i),
          borderColor: rgba(s.color, 0.45),
          backgroundColor: rgba(s.color, 0.22),
          borderWidth: isBar ? 0 : 1.75,
          borderDash: isBar ? [] : [5, 4],
          pointRadius: 0,
          pointHoverRadius: 3,
          tension: 0.4,
          cubicInterpolationMode: 'monotone',
          spanGaps: false,
          fill: false,
          _fmt: m.fmt,
          _ghost: true
        };
        if (isBar) {
          g.borderRadius = stacked ? stackRadius(4) : 5;
          g.borderSkipped = false;
          if (stacked) { g.stack = 'prev'; g.barPercentage = 0.7; g.categoryPercentage = 0.9; g.maxBarThickness = 26; }
          else { g.grouped = false; g.barPercentage = 0.95; g.categoryPercentage = 0.9; g.maxBarThickness = 40; }
        }
        datasets.push(g);
      }
    });

    var axes = {};
    series.forEach(function (s) { if (!axes[s.axis]) axes[s.axis] = M[s.key].fmt; });

    var scales = {
      x: {
        stacked: stacked,
        grid: { display: false },
        ticks: { maxRotation: 0, autoSkip: true, maxTicksLimit: 7, color: th.tick, font: { size: 11 } },
        border: { color: th.axis }
      }
    };
    Object.keys(axes).forEach(function (a) {
      scales[a] = {
        stacked: stacked,
        position: a === 'y1' ? 'right' : 'left',
        beginAtZero: true,
        grid: { color: th.grid, drawOnChartArea: Object.keys(axes).length === 1 || a === 'y' },
        border: { display: false },
        ticks: { callback: tickFmt(axes[a]), color: th.tick, font: { size: 11 }, maxTicksLimit: 5 }
      };
    });

    state.charts[def.id] = new Chart(canvas, {
      data: { labels: cur.map(function (b) { return b.short; }), datasets: datasets },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: REDUCE_MOTION ? false : { duration: 900, easing: 'easeOutQuart' },
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: th.tipBg, titleColor: th.tipTitle, bodyColor: th.tipBody,
            borderColor: th.tipBorder, borderWidth: 1,
            padding: 12, cornerRadius: 10, boxPadding: 5, usePointStyle: true,
            callbacks: {
              title: function (items) { return items.length ? cur[items[0].dataIndex].long : ''; },
              afterTitle: function (items) {
                if (!prev || !items.length) return '';
                var p = prev[items[0].dataIndex];
                return p ? 'Comparison: ' + p.long : 'Comparison: no matching period';
              },
              label: function (c) { return c.dataset.label + ': ' + fmtVal(c.dataset._fmt, c.parsed.y); }
            }
          }
        },
        scales: scales
      }
    });
  }

  /* ---------- Chart settings popup: bar / line per metric, and custom charts ---------- */
  var cf = null;   // the open popup: { node, onKey, opener }

  function closeChartForm(restoreFocus) {
    if (!cf) return;
    closeDd();
    document.removeEventListener('keydown', cf.onKey);
    cf.node.remove();
    var opener = cf.opener;
    cf = null;
    if (restoreFocus && opener && document.body.contains(opener)) opener.focus();
  }

  function segHtml(i, type, label) {
    return '<span class="seg cf-seg" data-i="' + i + '" role="group" aria-label="' + esc(label) + ' drawn as">' +
      '<button type="button" data-ty="bar" aria-pressed="' + (type === 'bar') + '">Bar</button>' +
      '<button type="button" data-ty="line" aria-pressed="' + (type === 'line') + '">Line</button></span>';
  }
  /* Custom dropdown (replaces native selects).
     - Form dropdowns: value kept in a hidden input with the same id (reading .value / 'change' work as before).
     - Header and breakdown selects: skinSelect() keeps the real <select> hidden and mirrors it, so the rest of the app is untouched.
     The open list is moved to <body> while open, so no sticky header, blur or scrolling popup can clip or offset it. */
  var CHECK = '<svg class="ddk" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
  var CARET = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
  function ddOptions(opts, cur) {
    return opts.map(function (o) {
      return '<button type="button" role="option" class="ddo' + (o[0] === cur ? ' on' : '') + (o[0] === 'none' ? ' none' : '') + '" data-v="' + esc(o[0]) + '" aria-selected="' + (o[0] === cur) + '"><span>' + esc(o[1]) + '</span>' + CHECK + '</button>';
    }).join('');
  }
  function ddHtml(id, opts, val, label) {
    var cur = opts.filter(function (o) { return o[0] === val; })[0] || opts[0];
    return '<div class="dd">' +
      '<input type="hidden" id="' + id + '" value="' + esc(cur[0]) + '">' +
      '<button type="button" class="ddb" aria-haspopup="listbox" aria-expanded="false" aria-label="' + esc(label) + '"><span>' + esc(cur[1]) + '</span>' + CARET + '</button>' +
      '<div class="ddl" role="listbox">' + ddOptions(opts, cur[0]) + '</div></div>';
  }
  function listOf(d) { return d._l || (d._l = d.querySelector('.ddl')); }
  function closeDd(except) {
    Array.prototype.forEach.call(document.querySelectorAll('.dd.open'), function (d) {
      if (d === except) return;
      var l = listOf(d);
      d.classList.remove('open');
      l.classList.remove('open');
      d.querySelector('.ddb').setAttribute('aria-expanded', 'false');
      setTimeout(function () { if (!d.classList.contains('open')) { l.classList.remove('show'); if (l.parentNode === document.body) d.appendChild(l); } }, 220);
    });
  }
  /** Fixed-positioned list: opens upward when there is no room below, stays inside the screen */
  function placeDd(d) {
    var b = d.querySelector('.ddb'), l = listOf(d), r = b.getBoundingClientRect(), vw = window.innerWidth, vh = window.innerHeight;
    if (l.parentNode !== document.body) document.body.appendChild(l);
    l._dd = d;
    l.classList.add('show');
    var below = vh - r.bottom - 12, above = r.top - 12;
    var up = below < 200 && above > below, room = Math.max(120, Math.min(440, up ? above : below));
    l.style.minWidth = r.width + 'px';
    l.style.maxWidth = Math.min(440, vw - 24) + 'px';
    l.style.maxHeight = room + 'px';
    l.style.left = Math.max(12, Math.min(r.left, vw - Math.max(r.width, l.offsetWidth) - 12)) + 'px';
    if (up) { l.style.top = 'auto'; l.style.bottom = (vh - r.top + 6) + 'px'; }
    else { l.style.bottom = 'auto'; l.style.top = (r.bottom + 6) + 'px'; }
    l.classList.toggle('up', up);
  }
  var ddWired = false;
  function wireDd() {
    if (ddWired) return;
    ddWired = true;
    document.addEventListener('click', function (e) {
      var b = e.target.closest('.ddb'), o = e.target.closest('.ddo');
      if (b) {
        var d = b.parentNode;
        if (d.classList.contains('open')) { closeDd(); return; }   // clicking the button again closes it
        closeDd();
        d.classList.add('open');
        b.setAttribute('aria-expanded', 'true');
        {
          placeDd(d);
          var l = listOf(d);
          void l.offsetWidth;                       // let the browser see the closed state, so it fades in
          l.classList.add('open');
          var on = l.querySelector('.ddo.on');
          if (on) l.scrollTop = Math.max(0, on.offsetTop - l.clientHeight / 2 + on.offsetHeight / 2);
        }
        return;
      }
      if (o) {
        var lst = o.closest('.ddl'), dd = lst && lst._dd || o.closest('.dd');
        if (!dd) return;
        var sel = dd._sel, inp = sel || dd.querySelector('input'), changed = inp.value !== o.dataset.v;
        closeDd();
        dd.querySelector('.ddb').focus();
        if (sel) sel.value = o.dataset.v;          // mirrored select: its value setter refreshes the dropdown
        else {
          Array.prototype.forEach.call(lst.querySelectorAll('.ddo'), function (x) {
            var on = x === o; x.classList.toggle('on', on); x.setAttribute('aria-selected', on ? 'true' : 'false');
          });
          dd.querySelector('.ddb span').textContent = o.querySelector('span').textContent;
          inp.value = o.dataset.v;
        }
        if (changed) inp.dispatchEvent(new Event('change', { bubbles: true }));
        return;
      }
      closeDd();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !document.getElementById('chartModal')) closeDd();   // the chart form handles its own Esc
    });
    document.addEventListener('scroll', function (e) {
      if (e.target && e.target.closest && e.target.closest('.ddl')) return;        // scrolling inside the list itself
      closeDd();
    }, true);
    window.addEventListener('resize', function () { closeDd(); });
  }
  /** Give a native <select> the custom dropdown look; the select stays in the page (hidden) as the source of truth */
  function skinSelect(sel) {
    wireDd();
    if (sel._dd) { sel._dd.sync(); return; }
    var d = el('div', 'dd dd-sel');
    d.innerHTML = '<button type="button" class="ddb" aria-haspopup="listbox" aria-expanded="false"><span></span>' + CARET + '</button><div class="ddl" role="listbox"></div>';
    d._sel = sel;
    var lab = sel.closest('label');
    if (lab) d.querySelector('.ddb').setAttribute('aria-label', (lab.querySelector('span') || lab).textContent.trim());
    sel.classList.add('sel-hidden');
    sel.setAttribute('aria-hidden', 'true');
    sel.tabIndex = -1;
    sel.parentNode.insertBefore(d, sel.nextSibling);
    d.sync = function () {
      var opts = Array.prototype.map.call(sel.options, function (o) { return [o.value, o.textContent]; });
      var cur = sel.value, hit = opts.filter(function (o) { return o[0] === cur; })[0] || opts[0];
      d.querySelector('.ddb span').textContent = hit ? hit[1] : '';
      listOf(d).innerHTML = ddOptions(opts, hit ? hit[0] : '');
    };
    // programmatic `select.value = x` (used all over the app) refreshes the dropdown too
    var desc = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
    Object.defineProperty(sel, 'value', { configurable: true, get: function () { return desc.get.call(sel); }, set: function (v) { desc.set.call(sel, v); d.sync(); } });
    new MutationObserver(function () { d.sync(); }).observe(sel, { childList: true });
    sel._dd = d;
    d.sync();
  }

  function segValue(node, i) {
    var b = node.querySelector('.cf-seg[data-i="' + i + '"] button[aria-pressed="true"]');
    return b ? b.dataset.ty : 'line';
  }

  /** Series a built-in chart lets you restyle */
  function styleRows(def) {
    var out = [], seen = {};
    if (def.pick === 'mode') {
      def.modes.forEach(function (m) {
        if (m.stacked) return;
        m.series.forEach(function (s) { if (!seen[s.key]) { seen[s.key] = 1; out.push(s); } });
      });
    } else out = def.metrics;
    return out;
  }

  /** id = a chart's id, or null to make a new custom chart */
  function openChartForm(id, opener) {
    closeChartForm(false);
    var builtIn = CHARTS.filter(function (d) { return d.id === id; })[0] || null;
    var custom = CS.custom.filter(function (c) { return c.id === id; })[0] || null;
    var isNew = !builtIn && !custom;
    var h = '';

    if (builtIn) {
      var ov = CS.type[builtIn.id] || {};
      styleRows(builtIn).forEach(function (s, i) {
        h += '<div class="srow plain"><span class="srow-l">' + esc(s.label) + '</span>' + segHtml(i, ov[s.key] || s.type, s.label) + '</div>';
      });
      if (builtIn.pick === 'mode') h += '<p class="cf-hint">Paid + Free is always drawn as stacked bars.</p>';
    } else {
      var cfg = custom || { id: 'c' + Date.now().toString(36), title: 'Custom chart ' + (CS.custom.length + 1), series: [{ key: 'cost', type: 'bar' }], stacked: false };
      h += '<label class="cf-field"><span>Name</span><input type="text" id="cfName" maxlength="40" value="' + esc(cfg.title) + '"></label>';
      for (var i = 0; i < CUSTOM_SLOTS; i++) {
        var s = cfg.series[i], opts = [];
        if (i) opts.push(['none', 'None']);
        CUSTOM_ORDER.forEach(function (k) { opts.push([k, M[k].label]); });
        h += '<div class="srow"><span class="srow-n">Series ' + (i + 1) + '</span>' + ddHtml('cfm' + i, opts, s ? s.key : (i ? 'none' : 'cost'), 'Series ' + (i + 1) + ' metric') +
          segHtml(i, s ? s.type : 'line', 'Series ' + (i + 1)) + '</div>';
      }
      h += '<label class="setting cf-stack" for="cfStack"><span class="setting-text"><b>Stack bars</b><small id="cfStackNote"></small></span>' +
        '<span class="switch"><input type="checkbox" id="cfStack"' + (cfg.stacked ? ' checked' : '') + '><span class="track"></span></span></label>';
    }

    var title = builtIn ? builtIn.title + ' settings' : (isNew ? 'New custom chart' : 'Edit custom chart');
    var note = builtIn ? 'Choose whether each metric is drawn as a bar or a line.'
      : 'Pick up to three metrics and draw each as a bar or a line. The x axis is time; use ▲ ▼ on the chart to change the detail.';
    var node = el('div', 'modal');
    node.id = 'chartModal';
    node.innerHTML =
      '<div class="sheet cform" role="dialog" aria-modal="true" aria-labelledby="cfTitle">' +
      '<div class="sheet-head"><h2 id="cfTitle">' + esc(title) + '</h2>' +
      '<button type="button" class="ghost icon" id="cfClose" aria-label="Close"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>' +
      '<p class="cf-note">' + note + '</p>' + h +
      '<p class="cf-err" id="cfErr" role="alert" hidden></p>' +
      '<div class="cf-btns">' +
      (custom ? '<button type="button" class="ghost danger" id="cfDel">Delete chart</button>' : '') +
      (builtIn ? '<button type="button" class="ghost" id="cfReset">Reset</button>' : '') +
      '<span class="sp"></span><button type="button" class="ghost" id="cfCancel">Cancel</button>' +
      '<button type="button" class="ghost solid" id="cfSave">Save</button></div></div>';
    document.body.appendChild(node);

    function onKey(e) {
      if (e.key !== 'Escape') return;
      if (node.querySelector('.dd.open')) { closeDd(); return; }   // first Esc closes an open list
      closeChartForm(true);
    }
    cf = { node: node, onKey: onKey, opener: opener };
    document.addEventListener('keydown', onKey);
    node.addEventListener('mousedown', function (e) { if (e.target === node) closeChartForm(true); });
    wireDd();
    $('#cfClose', node).addEventListener('click', function () { closeChartForm(true); });
    $('#cfCancel', node).addEventListener('click', function () { closeChartForm(true); });
    node.addEventListener('click', function (e) {
      var b = e.target.closest('.cf-seg button');
      if (!b) return;
      Array.prototype.forEach.call(b.parentNode.children, function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
      if (!builtIn) refreshStack();
    });

    function showErr(msg) { var p = $('#cfErr', node); p.textContent = msg; p.hidden = !msg; }

    // what the custom form currently holds
    function chosen() {
      var out = [], seen = {};
      for (var i = 0; i < CUSTOM_SLOTS; i++) {
        var k = $('#cfm' + i, node).value;
        if (k === 'none' || !M[k] || seen[k]) continue;
        seen[k] = 1;
        out.push({ key: k, type: segValue(node, i) });
      }
      return out;
    }
    function canStack(list) {
      return list.length > 1 && list.every(function (s) { return s.type === 'bar'; }) &&
        list.every(function (s) { return M[s.key].fmt === M[list[0].key].fmt; });
    }
    function refreshStack() {
      var list = chosen(), ok = canStack(list), box = $('#cfStack', node);
      box.disabled = !ok;
      if (!ok) box.checked = false;
      $('#cfStackNote', node).textContent = ok ? 'Draw the bars on top of each other instead of side by side.'
        : 'Needs two or more bars that share a kind of value (all money, or all counts).';
      $('.cf-stack', node).classList.toggle('off', !ok);
    }

    if (builtIn) {
      $('#cfReset', node).addEventListener('click', function () {
        delete CS.type[builtIn.id]; saveCharts(); closeChartForm(true); drawChart(builtIn);
      });
      $('#cfSave', node).addEventListener('click', function () {
        var map = {};
        styleRows(builtIn).forEach(function (s, i) { var t = segValue(node, i); if (t !== s.type) map[s.key] = t; });
        if (Object.keys(map).length) CS.type[builtIn.id] = map; else delete CS.type[builtIn.id];
        saveCharts(); closeChartForm(true); drawChart(builtIn);
      });
    } else {
      for (var j = 0; j < CUSTOM_SLOTS; j++) {
        (function (j) {
          $('#cfm' + j, node).addEventListener('change', function (e) {
            if (e.target.value !== 'none') {   // start from the usual style for that metric
              Array.prototype.forEach.call($('.cf-seg[data-i="' + j + '"]', node).children, function (b) {
                b.setAttribute('aria-pressed', b.dataset.ty === defaultType(e.target.value) ? 'true' : 'false');
              });
            }
            showErr(''); refreshStack();
          });
        })(j);
      }
      refreshStack();
      if (custom) {
        var armed = false, del = $('#cfDel', node);
        del.addEventListener('click', function () {
          if (!armed) { armed = true; del.textContent = 'Click again to delete'; return; }
          CS.custom = CS.custom.filter(function (c) { return c.id !== custom.id; });
          ['sel', 'view', 'all', 'type'].forEach(function (k) { delete CS[k][custom.id]; });
          saveCharts(); closeChartForm(false); buildChartCards(); renderCharts();
        });
      }
      $('#cfSave', node).addEventListener('click', function () {
        var list = chosen();
        if (!list.length) { showErr('Pick at least one metric.'); return; }
        var kinds = []; list.forEach(function (s) { var f = M[s.key].fmt; if (kinds.indexOf(f) < 0) kinds.push(f); });
        if (kinds.length > 2) { showErr('A chart can show at most two kinds of values (for example money and counts). Remove one metric.'); return; }
        cfg.title = $('#cfName', node).value.trim() || 'Custom chart';
        cfg.series = list;
        cfg.stacked = !!($('#cfStack', node).checked && canStack(list));
        if (isNew) CS.custom.push(cfg);
        saveCharts(); closeChartForm(false); buildChartCards(); renderCharts();
      });
    }
    var first = $('#cfName', node) || $('.cf-seg button', node);
    if (first) first.focus();
  }

  /* ---------- Breakdown by campaign / ad group ---------- */
  var BD_COLS = ['cost', 'impressions', 'clicks', 'ctr', 'bookings', 'freeBookings', 'cpb', 'convValue', 'roas'];

  function buildBdMetricOptions() {
    var sel = $('#bdMetric');
    sel.innerHTML = '';
    BD_COLS.concat(['cpm']).forEach(function (k) {
      var o = el('option'); o.value = k; o.textContent = M[k].label; sel.appendChild(o);
    });
    sel.value = state.bdMetric;
  }

  function entityKey(r) {
    if (state.bdBy === 'campaign') return r.campaign;
    if (state.bdBy === 'adGroup') return r.adGroup;
    return r.campaign + ' › ' + r.adGroup;
  }

  function groupTotals(rows, s, e) {
    var g = {};
    rows.forEach(function (r) {
      if (r.day < s || r.day > e) return;
      var k = entityKey(r);
      addInto(g[k] || (g[k] = zero()), r);
    });
    return g;
  }

  function renderBreakdown() {
    Array.prototype.forEach.call($('#bdBy').children, function (b) {
      b.setAttribute('aria-pressed', b.dataset.v === state.bdBy ? 'true' : 'false');
    });
    $('#bdMetric').value = state.bdMetric;

    var rows = ctx.rows;
    var curG = groupTotals(rows, ctx.range.s, ctx.range.e);
    var prevG = ctx.cmp ? groupTotals(rows, ctx.cmp.s, ctx.cmp.e) : null;

    var names = Object.keys(curG);
    if (prevG) Object.keys(prevG).forEach(function (k) { if (names.indexOf(k) < 0) names.push(k); });

    var list = names.map(function (n) {
      return { name: n, cur: derive(curG[n] || zero()), prev: prevG ? derive(prevG[n] || zero()) : null };
    });

    var sk = state.bdSort.key, sd = state.bdSort.dir;
    list.sort(function (a, b) {
      if (sk === 'name') return sd * a.name.localeCompare(b.name);
      var x = a.cur[sk], y = b.cur[sk];
      if (x == null && y == null) return 0;
      if (x == null) return 1;
      if (y == null) return -1;
      return sd * (x - y);
    });

    /* table */
    var tot = derive(sumRange(ctx.map, ctx.range.s, ctx.range.e));
    var totPrev = ctx.cmp ? derive(sumRange(ctx.map, ctx.cmp.s, ctx.cmp.e)) : null;

    var html = '<thead><tr>';
    var nameLabel = state.bdBy === 'campaign' ? 'Campaign' : state.bdBy === 'adGroup' ? 'Ad group' : 'Campaign › Ad group';
    html += th('name', nameLabel);
    BD_COLS.forEach(function (k) { html += th(k, M[k].label); });
    html += '</tr></thead><tbody>';
    list.forEach(function (it) {
      html += '<tr><td>' + esc(it.name) + '</td>';
      BD_COLS.forEach(function (k) { html += '<td>' + cell(k, it.cur, it.prev) + '</td>'; });
      html += '</tr>';
    });
    html += '</tbody><tfoot><tr><td>Total</td>';
    BD_COLS.forEach(function (k) { html += '<td>' + cell(k, tot, totPrev) + '</td>'; });
    html += '</tr></tfoot>';
    var table = $('#bdTable');
    table.innerHTML = html;
    Array.prototype.forEach.call(table.querySelectorAll('th'), function (h) {
      h.addEventListener('click', function () {
        var key = h.dataset.k;
        state.bdSort = { key: key, dir: state.bdSort.key === key ? -state.bdSort.dir : (key === 'name' ? 1 : -1) };
        renderBreakdown();
      });
    });

    drawBdChart(list);
  }

  function th(k, label) {
    var active = state.bdSort.key === k;
    var arrow = active ? (state.bdSort.dir < 0 ? '▼' : '▲') : '';
    return '<th data-k="' + k + '" aria-sort="' + (active ? (state.bdSort.dir < 0 ? 'descending' : 'ascending') : 'none') + '">' +
      esc(label) + ' <span class="sort">' + arrow + '</span></th>';
  }

  function cell(k, cur, prev) {
    var m = M[k], h = esc(fmtVal(m.fmt, cur[k]));
    if (!prev) return h;
    var dl = delta(m, cur[k], prev[k]);
    var cls = dl ? (dl.good > 0 ? ' up' : dl.good < 0 ? ' down' : '') : '';
    var dtxt = !dl ? '–' : (dl.dir > 0 ? '▲ ' : dl.dir < 0 ? '▼ ' : '') + (dl.pct != null ? pctText(dl.pct) : fmtAbsDelta(m.fmt, dl.diff));
    return h + '<span class="cell-delta' + cls + '">' + esc(dtxt) + '</span><span class="cell-prev">vs ' + esc(fmtVal(m.fmt, prev[k])) + '</span>';
  }

  function drawBdChart(list) {
    var wrap = $('#bdChartWrap');
    var canvas = $('#bdChart');
    if (state.bdChart) { state.bdChart.destroy(); state.bdChart = null; }
    var old = $('.empty', wrap); if (old) old.remove();
    if (typeof Chart === 'undefined') return;

    var th = theme();
    var k = state.bdMetric, m = M[k];
    var cmpOn = !!ctx.cmp;
    var h = Math.max(160, list.length * (cmpOn ? 62 : 40) + 44);
    wrap.style.height = h + 'px';

    if (!list.length) { wrap.appendChild(el('div', 'empty', 'No campaigns or ad groups match these filters.')); return; }

    var ds = [{
      label: 'Selected period',
      data: list.map(function (x) { return x.cur[k]; }),
      backgroundColor: rgba(COLORS.blue, 0.9), borderRadius: 5, borderSkipped: false,
      barPercentage: 0.8, categoryPercentage: 0.8, maxBarThickness: 22
    }];
    if (cmpOn) ds.push({
      label: 'Comparison period',
      data: list.map(function (x) { return x.prev[k]; }),
      backgroundColor: rgba(COLORS.gray, 0.45), borderRadius: 5, borderSkipped: false,
      barPercentage: 0.8, categoryPercentage: 0.8, maxBarThickness: 22
    });

    state.bdChart = new Chart(canvas, {
      type: 'bar',
      data: { labels: list.map(function (x) { return x.name; }), datasets: ds },
      options: {
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        animation: REDUCE_MOTION ? false : { duration: 800, easing: 'easeOutQuart' },
        plugins: {
          legend: { display: cmpOn, position: 'top', align: 'end', labels: { boxWidth: 12, boxHeight: 12, color: th.tick, font: { size: 12 } } },
          tooltip: {
            backgroundColor: th.tipBg, titleColor: th.tipTitle, bodyColor: th.tipBody,
            borderColor: th.tipBorder, borderWidth: 1, padding: 12, cornerRadius: 10,
            callbacks: { label: function (c) { return c.dataset.label + ': ' + fmtVal(m.fmt, c.parsed.x); } }
          }
        },
        scales: {
          x: { beginAtZero: true, grid: { color: th.grid }, border: { display: false },
               ticks: { callback: tickFmt(m.fmt), color: th.tick, font: { size: 11 }, maxTicksLimit: 6 } },
          y: { grid: { display: false }, ticks: { color: th.label, font: { size: 12 } } }
        }
      }
    });
  }

  /* ======================================================================
     Boot
     ====================================================================== */
  function initSettings() {
    var modal = $('#settingsModal'), opener = $('#settingsBtn');
    var pts = $('#setPoints'), dark = $('#setDark');
    pts.checked = state.settings.points;
    dark.checked = state.settings.dark;

    function open() {
      modal.hidden = false;
      opener.setAttribute('aria-expanded', 'true');
      $('#stClose').focus();
    }
    function close() {
      modal.hidden = true;
      opener.setAttribute('aria-expanded', 'false');
      opener.focus();
    }
    opener.addEventListener('click', open);
    $('#stClose').addEventListener('click', close);
    modal.addEventListener('mousedown', function (e) { if (e.target === modal) close(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !modal.hidden) close(); });

    pts.addEventListener('change', function () {
      state.settings.points = pts.checked;
      saveSettings();
      if (ctx) renderCharts();
    });
    dark.addEventListener('change', function () {
      state.settings.dark = dark.checked;
      saveSettings();
      applyTheme();
      if (ctx) { renderCharts(); renderBreakdown(); }
    });
  }

  function boot() {
    applyTheme();
    initSettings();
    $('#loginForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var t = $('#token').value.trim();
      if (!t) {
        showLoginError(new ApiError('token', 'Enter your access token first.', ''));
        $('#loginErrorTitle').textContent = 'Token needed';
        return;
      }
      connect(t);
    });
    $('#toggleToken').addEventListener('click', function () {
      var i = $('#token'), show = i.type === 'password';
      i.type = show ? 'text' : 'password';
      this.textContent = show ? 'Hide' : 'Show';
      this.setAttribute('aria-pressed', show ? 'true' : 'false');
    });

    var saved = store('get');
    if (saved) connect(saved);
  }

  boot();
})();
