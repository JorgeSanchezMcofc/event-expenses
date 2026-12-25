/* Event Expense Tracker front end. Static; all data comes from the Apps Script API. */
(function () {
  'use strict';

  var CFG = window.APP_CONFIG || {};
  var COLORS = { revenue: '#F04C57', expenditures: '#185097', profit: '#F2C14E' };
  // Status colors: Estimation yellow, Quote orange, Pending Approval purple, Approved green,
  // Invoiced blue, Paid dark green, Cancelled red. Same keys as the CSS classes .st-*.
  var STATUS_CLASS = { 'Estimation': 'st-estimation', 'Quote': 'st-quote', 'Pending Approval': 'st-pending',
    'Approved': 'st-approved', 'Invoiced': 'st-invoiced', 'Paid': 'st-paid', 'Cancelled': 'st-cancelled' };
  var BUCKETS = [
    { key: 'estimated', label: 'Estimated / Quoted', color: '#e0a800' },
    { key: 'approved', label: 'Approved', color: '#2e9e5b' },
    { key: 'invoiced', label: 'Invoiced', color: '#2f6fd0' },
    { key: 'paid', label: 'Paid', color: '#145c38' }
  ];
  // One hue per standard category, used as a small colored dot.
  var CATEGORY_COLOR = {
    'Venue': '#6d4c41', 'F&B': '#e65100', 'Décor': '#c2185b', 'Event Program': '#5e35b1', 'Event Support Services': '#00838f',
    'Entertainment': '#d81b60', 'Supplies': '#558b2f', 'Marketing': '#1565c0', 'Miscellaneous': '#757575',
    'Photography & Videography': '#6a1b9a', 'Audio/Visual & Technology': '#283593', 'Print Materials': '#ef6c00',
    'Ticketing & Registration': '#00695c', 'Speakers & Travel': '#ad1457', 'Other': '#9e9e9e'
  };
  var ICONS = {
    wallet: '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M16 12.5h2M3 10h18"/>',
    target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
    trend: '<path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/>',
    check: '<circle cx="12" cy="12" r="9"/><path d="M8 12l3 3 5-6"/>',
    alert: '<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5M12 16v.01"/>',
    ledger: '<path d="M4 4h12a4 4 0 0 1 4 4v12H8a4 4 0 0 1-4-4z"/><path d="M8 9h8M8 13h8"/>',
    hash: '<path d="M5 9h14M5 15h14M10 4L8 20M16 4l-2 16"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    dollar: '<path d="M12 3v18M16 7.5c0-1.9-1.8-3-4-3s-4 1.1-4 3 1.8 2.6 4 3 4 1.1 4 3-1.8 3-4 3-4-1.1-4-3"/>'
  };
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var TOKEN_KEY = 'eet_token';

  var state = {
    token: null,
    fy: null,
    fys: [],
    catalog: {},     // fy -> catalog response
    summary: {},     // fy -> summary response (all tracked events)
    booked: {},      // fy -> { rev, exp }: both sides of Budgets, for the report's Actual row
    event: sessionGet('eet_event') || '',
    charts: [],
    nav: 0
  };

  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var view = $('#view');

  /* ------------------------------------------------------------ utils */

  function esc(s) {
    return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function money(n, cents) {
    if (n === null || n === undefined || n === '') return '—';
    var v = Number(n);
    var s = Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: cents ? 2 : 0 });
    return v < 0 ? '($' + s + ')' : '$' + s;
  }
  function statusBadge(st) {
    if (!st) return '<span class="muted">—</span>';
    return '<span class="status ' + (STATUS_CLASS[st] || '') + '">' + (st === 'Paid' ? '✓ ' : '') + esc(st) + '</span>';
  }
  function catTag(cat) {
    if (!cat) return '<span class="muted">—</span>';
    return '<span class="cat"><i style="background:' + (CATEGORY_COLOR[cat] || '#9e9e9e') + '"></i>' + esc(cat) + '</span>';
  }
  function icon(name) { return '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">' + (ICONS[name] || '') + '</svg>'; }
  // Thin stacked bar of the four status buckets, e.g. under an estimate.
  function mixBar(est) {
    var total = BUCKETS.reduce(function (s, b) { return s + Math.max(0, est[b.key] || 0); }, 0);
    if (!total) return '';
    return '<div class="mix" title="' + esc(BUCKETS.filter(function (b) { return est[b.key]; }).map(function (b) { return b.label + ' ' + money(est[b.key]); }).join(' · ')) + '">' +
      BUCKETS.map(function (b) { var w = Math.max(0, est[b.key] || 0) / total * 100; return w ? '<span style="width:' + w.toFixed(2) + '%;background:' + b.color + '"></span>' : ''; }).join('') + '</div>';
  }
  // "2026-10" (or a date) → "Oct 2026"
  function periodLabel(p) {
    var m = /^(\d{4})-(\d{2})/.exec(p || '');
    return m ? MONTHS[+m[2] - 1] + ' ' + m[1] : String(p || '');
  }
  // "2026-12-10" → "Dec 10, 2026"
  function dayLabel(d) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d || '');
    return m ? MONTHS[+m[2] - 1] + ' ' + (+m[3]) + ', ' + m[1] : String(d || '');
  }
  /** What Finance has booked for an event so far this FY, from Beto's latest income statement. */
  function finLine(f, kind, estimate) {
    if (f === undefined) return ''; // API not updated yet
    if (!f) return '<div class="fin none">' + icon('ledger') + '<span>Finance: no statement yet for FY ' + esc(state.fy) + '</span></div>';
    var v = kind === 'revenue' ? f.revYtd : f.expYtd;
    var gap = estimate === undefined ? '' : ' · your estimate ' + money(estimate);
    return '<div class="fin">' + icon('ledger') + '<span>Finance booked <b>' + money(v) + '</b></span><span class="muted">as of ' + esc(periodLabel(f.period)) +
      (f.months ? ' (' + f.months + ' mo.)' : '') + gap + '</span></div>';
  }
  // Whether an event has an expense budget: from its sub-accounts, or (older FYs) the event total from Finance.
  function expKnown(e) {
    return e.expense.budgetKnown !== undefined ? e.expense.budgetKnown : e.lines.some(function (l) { return l.side === 'Expense' && l.budgetKnown; });
  }
  function budgetNote(x) {
    return x.budgetSource && x.budgetSource !== 'Catalog' ? '<div class="muted small">Event total from the ' + esc(x.budgetSource) + ' (no budget per sub-account this FY)</div>' : '';
  }
  function bucketDot(b) { return '<i class="dot" style="background:' + b.color + '"></i>'; }
  function moneyCell(n, cents) {
    // Cents get their own span so narrow screens can hide them (see .cents in styles.css).
    var txt = money(n, cents).replace(/(\.\d\d)(\)?)$/, '<span class="cents">$1</span>$2');
    return '<td class="num' + (Number(n) < 0 ? ' neg' : '') + '">' + txt + '</td>';
  }
  function sessionGet(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } }
  function sessionSet(k, v) { try { v === null ? sessionStorage.removeItem(k) : sessionStorage.setItem(k, v); } catch (e) { /* private mode */ } }
  function localGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function localSet(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } }
  function today() {
    var d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function fyOfDate(iso) {
    var m = /^(\d{4})-(\d{2})/.exec(iso || '');
    if (!m) return '';
    var y = +m[1], start = +m[2] >= 10 ? y : y - 1;
    return String(start % 100).padStart(2, '0') + '-' + String((start + 1) % 100).padStart(2, '0');
  }
  function toast(msg, ms) {
    var t = $('#toast');
    t.textContent = msg; t.hidden = false;
    clearTimeout(toast._t); toast._t = setTimeout(function () { t.hidden = true; }, ms || 3500);
  }
  function destroyCharts() { state.charts.forEach(function (c) { c.destroy(); }); state.charts = []; }
  function loading(msg) { view.innerHTML = '<div class="loading">' + esc(msg || 'Loading…') + '</div>'; }
  function showError(err) {
    if (!state.token) return; // already back on the sign-in screen
    view.innerHTML = '<div class="notice warn"><b>Could not load data.</b><br>' + esc(err.message || err) + '</div>';
  }

  /* ------------------------------------------------------------ auth */

  function tokenExp(tok) {
    try { return JSON.parse(atob(tok.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).exp * 1000; }
    catch (e) { return 0; }
  }
  function tokenValid(tok) { return !!tok && (CFG.devToken === tok || tokenExp(tok) > Date.now() + 60000); }

  function initAuth() {
    var saved = sessionGet(TOKEN_KEY);
    if (CFG.devToken) saved = CFG.devToken;
    if (tokenValid(saved)) { state.token = saved; return onSignedIn(); }
    showSignIn();
  }

  function showSignIn(msg) {
    state.token = null; sessionSet(TOKEN_KEY, null);
    $('#tabs').hidden = true; $('#signout').hidden = true;
    view.innerHTML = '<section class="signin"><h1>Sign in</h1><p>Use your McAllen Chamber Google account.</p>' +
      '<div id="gsi-button"></div><p class="muted" id="signin-msg">' + esc(msg || '') + '</p></section>';
    var tries = 0;
    (function waitGsi() {
      if (window.google && google.accounts && google.accounts.id) {
        google.accounts.id.initialize({ client_id: CFG.clientId, callback: onCredential, auto_select: true,
          login_hint: CFG.loginHint, itp_support: true });
        google.accounts.id.renderButton($('#gsi-button'), { theme: 'outline', size: 'large', text: 'signin_with', shape: 'pill' });
        google.accounts.id.prompt();
      } else if (tries++ < 50) setTimeout(waitGsi, 100);
      else $('#signin-msg').textContent = 'Google Sign-In did not load. Check your connection and reload.';
    })();
  }

  function onCredential(resp) {
    state.token = resp.credential;
    sessionSet(TOKEN_KEY, state.token);
    onSignedIn();
  }

  function signOut() {
    if (window.google && google.accounts && google.accounts.id) google.accounts.id.disableAutoSelect();
    state.catalog = {}; state.summary = {}; state.booked = {};
    showSignIn('Signed out.');
  }

  /* ------------------------------------------------------------ API */

  function api(action, params) {
    if (!tokenValid(state.token)) { showSignIn('Your sign-in expired. Please sign in again.'); return Promise.reject(new Error('Signed out')); }
    var body = Object.assign({}, params || {}, { action: action, token: state.token });
    return fetch(CFG.apiUrl, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body), redirect: 'follow' })
      .then(function (r) { if (!r.ok) throw new Error('Server returned ' + r.status); return r.json(); })
      .then(function (j) {
        if (!j.ok) {
          if (/not signed in|expired|invalid|not issued|access denied/i.test(j.error)) showSignIn(j.error);
          throw new Error(j.error);
        }
        return j.data;
      });
  }

  function getCatalog(fy) {
    if (state.catalog[fy]) return Promise.resolve(state.catalog[fy]);
    return api('catalog', { fy: fy }).then(function (c) { state.catalog[fy] = c; return c; });
  }
  function getSummary(fy, force) {
    if (!force && state.summary[fy]) return Promise.resolve(state.summary[fy]);
    return api('summary', { fy: fy }).then(function (s) { state.summary[fy] = s; return s; });
  }
  // What is already booked for every event: the Sage detail, or Finance YTD in years without it (same source as Budgets).
  function getBooked(fy) {
    if (state.booked[fy]) return Promise.resolve(state.booked[fy]);
    return Promise.all([api('budgets', { fy: fy, side: 'Revenue' }), api('budgets', { fy: fy, side: 'Expense' })])
      .then(function (r) { state.booked[fy] = { rev: r[0], exp: r[1] }; return state.booked[fy]; });
  }
  function invalidate(fy) { delete state.summary[fy]; delete state.booked[fy]; }

  /* ------------------------------------------------------------ shell */

  function onSignedIn() {
    $('#tabs').hidden = false; $('#signout').hidden = false;
    state.fy = localGet('eet_fy') || CFG.defaultFy || '26-27';
    loading();
    getCatalog(state.fy).then(function (c) {
      state.fys = c.fys.length ? c.fys : [state.fy];
      if (state.fys.indexOf(state.fy) < 0) state.fy = state.fys[0];
      var sel = $('#fy');
      sel.innerHTML = state.fys.map(function (f) { return '<option' + (f === state.fy ? ' selected' : '') + '>' + esc(f) + '</option>'; }).join('');
      route();
    }).catch(showError);
  }

  // Wide tables turn into one card per row on small screens (see .cards in styles.css);
  // each cell needs its column name to show as a label there.
  function labelTables() {
    view.querySelectorAll('.table-wrap.cards table').forEach(function (t) {
      if (t.dataset.labeled) return;
      t.dataset.labeled = '1';
      var heads = Array.prototype.map.call(t.querySelectorAll('thead th'), function (th) { return th.textContent.trim(); });
      t.querySelectorAll('tbody tr, tfoot tr').forEach(function (tr) {
        var lead = tr.querySelector('td.lead');
        Array.prototype.forEach.call(tr.children, function (td, i) {
          if (!td.hasAttribute('data-label')) td.setAttribute('data-label', heads[i] || '');
          if (!lead && i === 0 && !td.classList.contains('meter-col')) td.classList.add('lead');
        });
      });
    });
  }
  new MutationObserver(labelTables).observe(view, { childList: true, subtree: true });

  // The tab bar sticks right under the header, whatever height the header ends up.
  function stickTabs() { $('#tabs').style.top = $('.topbar').offsetHeight + 'px'; }
  window.addEventListener('resize', stickTabs);
  stickTabs();

  $('#fy').addEventListener('change', function (e) {
    state.fy = e.target.value; localSet('eet_fy', state.fy); route();
  });
  $('#signout').addEventListener('click', signOut);
  window.addEventListener('hashchange', route);

  function route() {
    if (!state.token) return;
    state.nav++;
    destroyCharts();
    var parts = (location.hash.replace(/^#\/?/, '') || 'lookup').split('/');
    var name = parts[0];
    document.querySelectorAll('#tabs a').forEach(function (a) { a.classList.toggle('active', a.dataset.route === name); });
    var screens = { lookup: renderLookup, add: renderAdd, dashboard: renderDashboard, budgets: renderBudgets, report: renderReport, missing: renderMissing, history: renderHistory };
    (screens[name] || renderLookup)(parts.slice(1));
    window.scrollTo(0, 0);
  }

  function setEvent(id) { state.event = id; sessionSet('eet_event', id); }

  function eventOptions(cat, opts) {
    opts = opts || {};
    var evs = cat.events.slice().filter(function (e) { return opts.all || e.track === 'Yes' || e.id === state.event; })
      .filter(function (e) { return !opts.withLines || e.expAcct || e.revAcct; });
    evs.sort(function (a, b) { return a.name.localeCompare(b.name); });
    return '<option value="">Choose an event…</option>' + evs.map(function (e) {
      return '<option value="' + esc(e.id) + '"' + (e.id === state.event ? ' selected' : '') + '>' + esc(e.name) + (e.track === 'No' ? ' (program)' : '') + '</option>';
    }).join('');
  }

  function categoriesFor(cat, eventId) {
    var have = {};
    cat.lines.forEach(function (l) { if (l.eventId === eventId && l.side === 'Expense' && l.cat !== 'Other') have[l.cat] = 1; });
    var list = cat.config.categories.filter(function (c) { return have[c]; });
    // "Other" lines always exist as a catch-all; show it last.
    if (cat.lines.some(function (l) { return l.eventId === eventId && l.side === 'Expense' && l.cat === 'Other'; })) list.push('Other');
    return list;
  }

  // Same rule as the API and the migration.
  function findLine(cat, eventId, category) {
    var own = cat.lines.filter(function (l) { return l.eventId === eventId && l.side === 'Expense'; });
    if (!own.length) return { line: null, why: 'This event has no expense lines for FY ' + cat.fy + '.' };
    var exact = own.filter(function (l) { return l.cat === category; });
    if (exact.length) {
      exact.sort(function (a, b) {
        var ea = a.label.toLowerCase() === category.toLowerCase() ? 0 : 1, eb = b.label.toLowerCase() === category.toLowerCase() ? 0 : 1;
        return ea - eb || a.sub.localeCompare(b.sub);
      });
      return { line: exact[0], why: '' };
    }
    var nonOther = own.filter(function (l) { return l.cat !== 'Other'; });
    if (nonOther.length === 1) return { line: nonOther[0], why: 'Single-line event.' };
    var other = own.filter(function (l) { return l.cat === 'Other'; });
    if (other.length) return { line: other[0], why: 'No ' + category + ' line, so it goes to Other.' };
    return { line: null, why: 'No matching sub-account.' };
  }

  function lineStats(summaryEvent, sub) {
    if (!summaryEvent) return null;
    return summaryEvent.lines.filter(function (l) { return l.side === 'Expense' && l.sub === sub; })[0] || null;
  }

  function summaryFor(sum, id) { return (sum.events || []).filter(function (e) { return e.eventId === id; })[0] || null; }

  function eventSummary(fy, id) {
    // The all-events summary skips Track=No events, so fetch those one by one.
    return getSummary(fy).then(function (s) {
      var hit = summaryFor(s, id);
      if (hit) return hit;
      return api('summary', { fy: fy, event: id }).then(function (one) { return one.events[0] || null; });
    });
  }

  /* ------------------------------------------------------------ 1. Lookup */

  function renderLookup() {
    var nav = state.nav; // async callbacks below stop if the user navigates away
    loading();
    getCatalog(state.fy).then(function (cat) { if (nav !== state.nav) return;
      view.innerHTML = '<div class="stack">' +
        '<h1>Account lookup <span class="muted" style="font-weight:400">FY ' + esc(state.fy) + '</span></h1>' +
        ((cat.chart || []).length ? '<section class="card acct-search"><label class="field"><span>Search any account (name or code)</span>' +
          '<input id="lk-acct" type="search" autocomplete="off" placeholder="e.g. Office Supplies, 50201.01 or 2070102"></label>' +
          '<div id="lk-acct-res"></div></section>' : '') +
        '<label class="field"><span>Event</span><select id="lk-event">' + eventOptions(cat, { all: true, withLines: true }) + '</select></label>' +
        '<div id="lk-body" class="stack"></div></div>';
      $('#lk-event').addEventListener('change', function (e) { setEvent(e.target.value); drawLookup(cat); });
      if ($('#lk-acct')) $('#lk-acct').addEventListener('input', function (e) { drawAcctSearch(cat.chart, e.target.value); });
      drawLookup(cat);
    }).catch(showError);
  }

  // Account search: match the account code (with or without the dot), its name, or a sub-account code or name.
  function drawAcctSearch(chart, q) {
    var box = $('#lk-acct-res');
    q = q.trim().toLowerCase().replace(/^@/, '');
    if (!q) { box.innerHTML = ''; return; }
    var digits = q.replace(/[^\d]/g, '');
    var isCode = /^[\d.\s]+$/.test(q);
    var subHit = function (sb) {
      return isCode ? sb.code && digits && sb.code.indexOf(digits) === 0 : sb.name.toLowerCase().indexOf(q) >= 0;
    };
    var hits = chart.map(function (a) {
      var acctHit = isCode ? a.acct.replace('.', '').indexOf(digits) === 0 || a.acct.indexOf(q) === 0 : a.name.toLowerCase().indexOf(q) >= 0;
      var subs = a.subs.filter(subHit);
      return { a: a, acctHit: acctHit, subs: subs };
    }).filter(function (h) { return h.acctHit || h.subs.length; });
    // Account matches first, then accounts found through one of their sub-accounts.
    hits.sort(function (x, y) { return (y.acctHit - x.acctHit) || x.a.acct.localeCompare(y.a.acct); });
    if (!hits.length) { box.innerHTML = '<p class="muted">No account matches "' + esc(q) + '".</p>'; return; }
    var MAX = 8;
    box.innerHTML = '<p class="muted small">' + hits.length + ' account' + (hits.length === 1 ? '' : 's') +
      (hits.length > MAX ? ', showing the first ' + MAX + '. Type more to narrow it down.' : '') + '</p>' +
      hits.slice(0, MAX).map(function (h) {
        var a = h.a, rev = a.acct.charAt(0) === '4';
        return '<div class="acct-hit' + (rev ? ' rev' : '') + '"><div class="acct-head"><b class="acct-code">' + esc(a.acct) + '</b> ' + esc(a.name) +
          ' <span class="badge">' + (rev ? 'Revenue' : 'Expense') + '</span></div>' +
          '<table class="acct-subs"><tbody>' + a.subs.map(function (sb) {
            return '<tr' + (h.subs.indexOf(sb) >= 0 ? ' class="hit"' : '') + '><td class="sub-code">' + (sb.code ? '@' + esc(sb.code) : '') + '</td><td>' + esc(sb.name) + '</td></tr>';
          }).join('') + '</tbody></table></div>';
      }).join('');
  }

  function drawLookup(cat, pickedCat) {
    var nav = state.nav; // async callbacks below stop if the user navigates away
    var body = $('#lk-body');
    var ev = cat.events.filter(function (e) { return e.id === state.event; })[0];
    if (!ev) { body.innerHTML = '<div class="empty">Pick an event to see its accounts.</div>'; return; }
    body.innerHTML = '<div class="loading">Loading budget…</div>';
    Promise.all([eventSummary(state.fy, ev.id), api('expenses', { fy: state.fy, event: ev.id })]).then(function (res) {
      if (nav !== state.nav) return;
      var s = res[0], rows = res[1];
      var exp = cat.lines.filter(function (l) { return l.eventId === ev.id && l.side === 'Expense'; });
      var cats = categoriesFor(cat, ev.id);
      var x = s ? s.expense : null, r = s ? s.revenue : null;
      var html = '<div class="big-codes">' +
        '<div class="code-box"><div class="k">Expense account</div><div class="v">' + esc(ev.expAcct || '—') + '</div>' +
        (x ? '<div class="total"><span class="k">' + (x.hasAdjusted ? 'Expense budget (adjusted)' : 'Expense budget') + '</span><b>' + money(x.target) + '</b>' +
          (x.hasAdjusted ? '<span class="muted">Finance: ' + money(x.budget) + '</span>' : '') + '</div>' +
          meter(x.est.total, x.target, 'expense', expKnown(s)) + budgetNote(x) +
          '<div class="muted small">' + BUCKETS.map(function (b) { return bucketDot(b) + esc(b.label) + ' ' + money(x.est[b.key]); }).join(' · ') + '</div>' +
          finLine(s.finance, 'expense', x.est.total) : '') + '</div>' +
        '<div class="code-box rev"><div class="k">Revenue account</div><div class="v">' + esc(ev.revAcct || '—') + '</div>' +
        (r ? '<div class="total"><span class="k">Revenue budget</span><b>' + money(r.budget) + '</b></div>' +
          meter(r.estimate, r.budget, 'revenue', r.budget > 0) +
          '<div class="muted small">From the event\'s revenue sheet' + (r.inkind ? ' · in-kind ' + money(r.inkind) : '') + '</div>' +
          finLine(s.finance, 'revenue') : '') + '</div></div>';
      if (ev.notes) html += '<p class="muted">' + esc(ev.notes) + '</p>';
      if (x && x.hasAdjusted && x.adjustmentNote) html += '<div class="notice">' + esc(x.adjustmentNote) + '</div>';
      if (cats.length) {
        html += '<div><h2>Pick a category</h2><div class="pills" id="lk-cats">' + cats.map(function (c) {
          return '<button class="pill' + (c === pickedCat ? ' active' : '') + '" data-cat="' + esc(c) + '"><i style="background:' + (CATEGORY_COLOR[c] || '#9e9e9e') + '"></i>' + esc(c) + '</button>';
        }).join('') + '</div></div><div id="lk-answer"></div>';
      }
      if (exp.length) {
        html += '<h2>All sub-accounts</h2><div class="table-wrap cards"><table class="lines"><thead><tr><th>Sub-account</th><th>Category</th><th class="hide-sm">Finance label</th>' +
          '<th class="num">Budget</th><th class="meter-col">Spent vs budget</th></tr></thead><tbody>' +
          exp.map(function (l) {
            var st = lineStats(s, l.sub);
            var target = st ? st.target : Number(l.adjusted !== '' ? l.adjusted : l.budget || 0);
            var spent = st ? st.est.total : 0;
            var known = l.budget !== '' || l.adjusted !== '';
            return '<tr class="click" data-sub="' + esc(l.sub) + '"><td><b>' + esc(l.sub) + '</b></td><td>' + catTag(l.cat) + '</td><td class="hide-sm">' + esc(l.label) + '</td>' +
              '<td class="num">' + (known ? money(target) : '<span class="muted">not set</span>') +
              (l.adjusted !== '' && l.adjusted !== null ? '<div><span class="badge adj">adjusted</span></div>' : '') + '</td>' +
              '<td class="meter-col">' + meter(spent, target, 'expense', known, true) + '</td></tr>';
          }).join('') + '</tbody></table></div>';
      } else {
        html += '<div class="empty">No expense sub-accounts for this event in FY ' + esc(state.fy) + '.</div>';
      }
      html += '<div class="row" style="align-items:center;margin-top:1.5rem"><h2 style="flex:1 1 auto;margin:0">Expenses <span class="muted" id="lk-count"></span></h2>' +
        '<div class="btn-row" style="flex:0 0 auto"><a class="btn secondary" href="#/add/' + encodeURIComponent(ev.id) + '">Add expense</a></div></div>' +
        '<div class="row"><label class="field"><span>Find (vendor, description, amount, ID)</span><input id="lk-q" type="search" placeholder="e.g. photographer or 500"></label>' +
        '<label class="field" style="flex:0 1 220px"><span>Sub-account</span><select id="lk-sub"><option value="">All</option>' +
        exp.map(function (l) { return '<option value="' + esc(l.sub) + '">' + esc(l.sub + ' · ' + l.cat) + '</option>'; }).join('') + '</select></label></div>' +
        '<div id="lk-exp"></div>';
      body.innerHTML = html;
      var drawExp = function () {
        var q = $('#lk-q').value.trim().toLowerCase(), sub = $('#lk-sub').value;
        var list = rows.filter(function (e) {
          if (sub && e.sub !== sub) return false;
          if (!q) return true;
          return [e.id, e.vendor, e.description, e.cat, e.notes, e.amount, money(e.amount, true)].join(' ').toLowerCase().indexOf(q) >= 0;
        }).sort(function (a, b) { return (b.date || '').localeCompare(a.date || ''); });
        $('#lk-count').textContent = '(' + list.length + ')';
        $('#lk-exp').innerHTML = expenseTable(list);
        bindEdit();
      };
      $('#lk-q').addEventListener('input', drawExp);
      $('#lk-sub').addEventListener('change', drawExp);
      body.querySelectorAll('tr[data-sub]').forEach(function (tr) {
        tr.addEventListener('click', function () {
          $('#lk-sub').value = tr.dataset.sub; drawExp();
          $('#lk-q').scrollIntoView({ behavior: 'smooth', block: 'center' });
        });
      });
      drawExp();
      body.querySelectorAll('[data-cat]').forEach(function (b) {
        b.addEventListener('click', function () {
          body.querySelectorAll('[data-cat]').forEach(function (y) { y.classList.toggle('active', y === b); });
          showAnswer(cat, ev, s, b.dataset.cat);
        });
      });
      if (pickedCat) showAnswer(cat, ev, s, pickedCat);
    }).catch(function (e) { body.innerHTML = '<div class="notice warn">' + esc(e.message) + '</div>'; });
  }

  /**
   * Fill bar against a budget line. Expenses: green while at or under budget, red once over.
   * Revenue: green once the goal is met, gold while short of it.
   */
  function meter(value, target, kind, known, compact) {
    value = Number(value || 0); target = Number(target || 0);
    if (!known) return '<div class="meter-cap muted">' + (value ? money(value, true) + ' · no budget set' : 'No budget set') + '</div>';
    if (!target && !value) return '<div class="meter-cap muted">$0 budgeted · nothing yet</div>';
    var over = value > target + 0.005;
    var scale = Math.max(target, value) * 1.1 || 1;
    var fill = Math.min(100, value / scale * 100), mark = target / scale * 100;
    var pct = target > 0 ? Math.round(value / target * 100) : (value > 0 ? 999 : 0);
    var cls = kind === 'revenue' ? (value >= target && target > 0 ? 'good' : 'short') : (over ? 'bad' : 'good');
    var cap;
    if (kind === 'revenue') cap = money(value) + ' of ' + money(target) + ' · ' + pct + '%' + (value < target ? ' · ' + money(target - value) + ' to go' : ' · goal met');
    else cap = money(value) + ' of ' + money(target) + ' · ' + (over ? '<b class="neg">' + money(value - target) + ' over</b>' : money(target - value) + ' left');
    return '<div class="meter ' + cls + (compact ? ' compact' : '') + '" role="img" aria-label="' + esc(cap.replace(/<[^>]+>/g, '')) + '">' +
      '<span class="fill" style="width:' + fill.toFixed(2) + '%"></span><i class="mark" style="left:' + mark.toFixed(2) + '%" title="Budget ' + esc(money(target)) + '"></i></div>' +
      '<div class="meter-cap">' + cap + '</div>';
  }

  function showAnswer(cat, ev, s, category) {
    var found = findLine(cat, ev.id, category);
    var box = $('#lk-answer');
    document.querySelectorAll('#lk-body tr[data-sub]').forEach(function (tr) { tr.classList.toggle('hl', !!found.line && tr.dataset.sub === found.line.sub); });
    if (!found.line) { box.innerHTML = '<div class="notice warn">' + esc(found.why) + '</div>'; return; }
    var l = found.line, st = lineStats(s, l.sub);
    var known = l.budget !== '' || l.adjusted !== '';
    var target = st ? st.target : Number(l.adjusted !== '' ? l.adjusted : l.budget || 0);
    box.innerHTML = '<div class="answer"><div class="muted">' + esc(ev.name) + ' · ' + esc(category) + '</div>' +
      '<div class="v">' + esc(l.acct) + ' · ' + esc(l.sub) + '</div>' +
      '<div class="meta"><div><span class="muted">Finance label</span><b>' + esc(l.label) + '</b></div>' +
      '<div><span class="muted">' + (l.adjusted !== '' ? 'Adjusted target' : 'Budget') + '</span><b>' + (known ? money(target) : 'not set') + '</b></div>' +
      (l.adjusted !== '' ? '<div><span class="muted">Official budget</span><b>' + money(l.budget) + '</b></div>' : '') +
      '<div><span class="muted">Remaining</span><b class="' + (st && st.remaining < 0 ? 'neg' : '') + '">' + (known && st ? money(st.remaining) : '—') + '</b></div></div>' +
      '<div style="margin-top:.6rem">' + meter(st ? st.est.total : 0, target, 'expense', known) + '</div>' +
      (found.why ? '<p class="muted" style="margin:.5rem 0 0">' + esc(found.why) + '</p>' : '') +
      '<div class="btn-row" style="margin-top:.75rem"><a class="btn" href="#/add/' + encodeURIComponent(ev.id) + '/' + encodeURIComponent(category) + '">Add expense here</a></div></div>';
  }

  /* ------------------------------------------------------------ 2. Add / edit expense */

  function renderAdd(args) {
    var nav = state.nav; // async callbacks below stop if the user navigates away
    var presetEvent = args[0] ? decodeURIComponent(args[0]) : '';
    var presetCat = args[1] ? decodeURIComponent(args[1]) : '';
    var editId = presetEvent === 'edit' ? presetCat : '';
    if (presetEvent && !editId) setEvent(presetEvent);
    loading();
    var editing = editId ? api('expenses', { fy: state.fy }).then(function (rows) {
      return rows.filter(function (r) { return r.id === editId; })[0] || null;
    }) : Promise.resolve(null);
    Promise.all([getCatalog(state.fy), editing]).then(function (res) { if (nav !== state.nav) return;
      var cat = res[0], x = res[1];
      if (x) setEvent(x.eventId);
      var cfg = cat.config;
      var opt = function (list, v, blank) {
        return (blank ? '<option value="">' + esc(blank) + '</option>' : '') + list.map(function (o) {
          return '<option' + (o === v ? ' selected' : '') + '>' + esc(o) + '</option>';
        }).join('');
      };
      view.innerHTML = '<form id="xf" class="stack" novalidate>' +
        '<h1>' + (x ? 'Edit ' + esc(x.id) : 'Add expense') + ' <span class="muted" style="font-weight:400">estimate</span></h1>' +
        '<div class="row"><label class="field"><span>Event</span><select name="eventId" required>' + eventOptions(cat, { all: true, withLines: true }) + '</select></label>' +
        '<label class="field"><span>Date</span><input type="date" name="date" required value="' + esc(x ? x.date : today()) + '"></label></div>' +
        '<div class="row"><label class="field"><span>Category</span><select name="cat"></select></label>' +
        '<label class="field"><span>Amount (estimate)</span><input type="number" name="amount" inputmode="decimal" step="0.01" min="0" value="' + esc(x ? x.amount : '') + '"></label></div>' +
        '<div class="card" id="xf-acct"></div>' +
        '<div class="row"><label class="field"><span>Vendor</span><input name="vendor" autocomplete="off" value="' + esc(x ? x.vendor : '') + '"></label>' +
        '<label class="field"><span>Description</span><input name="description" value="' + esc(x ? x.description : '') + '"></label></div>' +
        '<div class="row"><label class="field"><span>Status</span><select name="status">' + opt(cfg.statuses, x ? x.status : 'Estimation') + '</select></label>' +
        '<label class="field"><span>Payment type</span><select name="payType">' + opt(cfg.payTypes, x ? x.payType : '', '—') + '</select></label>' +
        '<label class="field"><span>PO #</span><input name="po" value="' + esc(x ? x.po : '') + '"></label></div>' +
        '<div class="row"><label class="check"><input type="checkbox" name="poDone"' + (x && x.poDone === true ? ' checked' : '') + '> PO processed</label>' +
        '<label class="check"><input type="checkbox" name="checkDone"' + (x && x.checkDone === true ? ' checked' : '') + '> Check processed</label></div>' +
        '<label class="field"><span>Notes</span><textarea name="notes">' + esc(x ? String(x.notes || '').replace(/\s*Review: [\s\S]*$/, '') : '') + '</textarea></label>' +
        '<div id="xf-warn"></div>' +
        '<div class="btn-row"><button class="btn" type="submit">' + (x ? 'Save changes' : 'Save expense') + '</button>' +
        (x && x.status !== 'Cancelled' ? '<button class="btn danger" type="button" id="xf-cancel">Cancel this expense</button>' : '') +
        '<a class="btn secondary" href="#/dashboard">Done</a></div><div id="xf-result"></div></form>';

      var f = $('#xf');
      var subOverride = x ? x.sub : '';
      var summaryEv = null;
      var fillCats = function (keep) {
        var cats = f.eventId.value ? categoriesFor(cat, f.eventId.value) : [];
        var cur = keep || f.cat.value;
        f.cat.innerHTML = '<option value="">Choose…</option>' + cats.map(function (c) { return '<option' + (c === cur ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('');
      };
      var refreshAcct = function () {
        var box = $('#xf-acct'), warn = $('#xf-warn');
        var evId = f.eventId.value, category = f.cat.value;
        var dateFy = fyOfDate(f.date.value);
        if (!evId) { box.innerHTML = '<span class="muted">Pick an event to see its accounts.</span>'; warn.innerHTML = ''; return; }
        if (dateFy && dateFy !== state.fy) {
          box.innerHTML = '<div class="notice warn">This date falls in FY ' + esc(dateFy) + '. Switch the FY selector to ' + esc(dateFy) + ' to see that year\'s accounts. It will be saved to FY ' + esc(dateFy) + '.</div>';
          warn.innerHTML = ''; return;
        }
        var ev = cat.events.filter(function (e) { return e.id === evId; })[0];
        var lines = cat.lines.filter(function (l) { return l.eventId === evId && l.side === 'Expense'; });
        var found = category ? findLine(cat, evId, category) : { line: null, why: '' };
        var chosenSub = subOverride || (found.line ? found.line.sub : '');
        box.innerHTML = '<div class="row" style="align-items:center"><div><div class="muted">Expense account</div><div style="font-size:1.6rem;font-weight:700;color:#185097">' + esc(ev.expAcct || '—') + '</div></div>' +
          '<label class="field"><span>Sub-account</span><select id="xf-sub"><option value="">' + (category ? 'Auto' : 'Pick a category first') + '</option>' +
          lines.map(function (l) { return '<option value="' + esc(l.sub) + '"' + (l.sub === chosenSub ? ' selected' : '') + '>' + esc(l.sub + ' · ' + l.label + ' (' + l.cat + ')') + '</option>'; }).join('') +
          '</select></label></div>' + (found.why && !subOverride ? '<p class="muted" style="margin:.4rem 0 0">' + esc(found.why) + '</p>' : '');
        $('#xf-sub').addEventListener('change', function (e) { subOverride = e.target.value; refreshAcct(); });
        // Over-budget preview
        warn.innerHTML = '';
        var amt = Number(f.amount.value || 0);
        if (!chosenSub || !summaryEv || f.status.value === 'Cancelled') return;
        var st = lineStats(summaryEv, chosenSub);
        var line = lines.filter(function (l) { return l.sub === chosenSub; })[0];
        if (!st || !line || (line.budget === '' && line.adjusted === '')) return;
        var already = st.est.total - (x && x.sub === chosenSub && x.status !== 'Cancelled' ? Number(x.amount || 0) : 0);
        var after = already + amt;
        var label = line.adjusted !== '' ? 'adjusted target' : 'budget';
        warn.innerHTML = after > st.target + 0.005
          ? '<div class="notice warn"><b>Over ' + label + '.</b> ' + esc(line.sub) + ' would be at ' + money(after, true) + ' against its ' + label + ' of ' + money(st.target) + ' (' + money(after - st.target, true) + ' over).</div>'
          : '<div class="notice ok">' + esc(line.sub) + ' stays within its ' + label + ': ' + money(after, true) + ' of ' + money(st.target) + ' (' + money(st.target - after, true) + ' left).</div>';
      };
      var loadSummary = function () {
        summaryEv = null;
        if (!f.eventId.value) return refreshAcct();
        eventSummary(state.fy, f.eventId.value).then(function (s) { if (nav !== state.nav) return; summaryEv = s; refreshAcct(); }).catch(function () { refreshAcct(); });
      };
      f.eventId.addEventListener('change', function () { setEvent(f.eventId.value); subOverride = ''; fillCats(); loadSummary(); });
      f.cat.addEventListener('change', function () { subOverride = ''; refreshAcct(); });
      ['amount', 'status', 'date'].forEach(function (n) { f[n].addEventListener('input', refreshAcct); f[n].addEventListener('change', refreshAcct); });
      var paintStatus = function () { f.status.className = 'status-select ' + (STATUS_CLASS[f.status.value] || ''); };
      f.status.addEventListener('change', paintStatus); paintStatus();
      fillCats(x ? x.cat : presetCat);
      loadSummary();

      var cancelBtn = $('#xf-cancel');
      if (cancelBtn) cancelBtn.addEventListener('click', function () {
        if (!confirm('Mark ' + x.id + ' as Cancelled? It stays in the Sheet but no longer counts.')) return;
        api('expense', { op: 'cancel', expense: { id: x.id } }).then(function () {
          invalidate(state.fy); toast(x.id + ' cancelled'); location.hash = '#/dashboard';
        }).catch(function (e) { toast(e.message, 6000); });
      });

      f.addEventListener('submit', function (e) {
        e.preventDefault();
        if (!f.eventId.value) return toast('Pick an event');
        if (!f.date.value) return toast('Pick a date');
        var payload = {
          eventId: f.eventId.value, date: f.date.value, vendor: f.vendor.value.trim(), description: f.description.value.trim(),
          cat: f.cat.value, amount: f.amount.value === '' ? '' : Number(f.amount.value), status: f.status.value,
          payType: f.payType.value, po: f.po.value.trim(), poDone: f.poDone.checked, checkDone: f.checkDone.checked, notes: f.notes.value.trim()
        };
        if (subOverride) payload.sub = subOverride;
        if (x) payload.id = x.id;
        var btn = f.querySelector('button[type=submit]'); btn.disabled = true; btn.textContent = 'Saving…';
        api('expense', { op: x ? 'update' : 'create', expense: payload }).then(function (res) {
          var saved = res.expense;
          invalidate(saved.fy);
          var msg = '<div class="notice ok"><b>Saved ' + esc(saved.id) + '</b> · ' + esc(saved.acct) + ' · ' + esc(saved.sub || 'no sub-account') +
            ' · ' + money(saved.amount, true) + ' · FY ' + esc(saved.fy) + (saved.review ? ' <span class="badge warn">needs review</span>' : '') + '</div>';
          res.warnings.forEach(function (w) { msg += '<div class="notice warn" style="margin-top:.5rem">' + esc(w) + '</div>'; });
          toast('Saved ' + saved.id);
          if (x) { $('#xf-result').innerHTML = msg; btn.disabled = false; btn.textContent = 'Save changes'; x = saved; return; }
          // Clear the form for the next entry but keep event, date and category.
          ['amount', 'vendor', 'description', 'po', 'notes'].forEach(function (n) { f[n].value = ''; });
          f.poDone.checked = false; f.checkDone.checked = false;
          btn.disabled = false; btn.textContent = 'Save expense';
          $('#xf-result').innerHTML = msg;
          loadSummary();
        }).catch(function (err) {
          btn.disabled = false; btn.textContent = x ? 'Save changes' : 'Save expense';
          $('#xf-result').innerHTML = '<div class="notice warn">' + esc(err.message) + '</div>';
        });
      });
    }).catch(showError);
  }

  /* ------------------------------------------------------------ 3. Dashboard */

  function renderDashboard(args) {
    var nav = state.nav; // async callbacks below stop if the user navigates away
    loading();
    var drill = args[0] ? decodeURIComponent(args[0]) : '';
    var sub = args[1] ? decodeURIComponent(args[1]) : '';
    getSummary(state.fy).then(function (s) { if (nav !== state.nav) return;
      if (drill) return drawDrill(s, drill, sub);
      var evs = s.events.slice().sort(function (a, b) { return b.expense.target - a.expense.target || a.name.localeCompare(b.name); });
      var tot = { budget: 0, target: 0, est: { estimated: 0, approved: 0, invoiced: 0, paid: 0, total: 0 } };
      evs.forEach(function (e) {
        tot.budget += e.expense.budget; tot.target += e.expense.target;
        Object.keys(tot.est).forEach(function (k) { tot.est[k] += e.expense.est[k]; });
      });
      var fin = s.finance, finTot = 0;
      if (fin) evs.forEach(function (e) { finTot += e.finance ? e.finance.expYtd : 0; });
      var overCount = evs.filter(function (e) {
        return expKnown(e) && e.expense.est.total > e.expense.target + 0.005;
      }).length;
      var pctAll = tot.target > 0 ? Math.round(tot.est.total / tot.target * 100) : 0;
      var html = '<div class="stack"><div class="page-head"><h1>Live dashboard <span class="muted" style="font-weight:400">FY ' + esc(state.fy) + '</span></h1>' +
        '<div class="btn-row"><button class="btn secondary" id="db-refresh">Refresh</button><button class="btn secondary" id="db-rev">Refresh revenue</button></div></div>' +
        '<div class="hero"><div class="card donut-card"><div class="donut"><canvas id="db-donut" aria-label="Estimate against target by status"></canvas>' +
        '<div class="center"><b class="' + (pctAll > 100 ? 'neg' : '') + '">' + pctAll + '%</b><span>of target</span></div></div>' +
        '<div class="legend">' + BUCKETS.map(function (b) { return '<span><i style="background:' + b.color + '"></i>' + esc(b.label) + ' <b>' + money(tot.est[b.key]) + '</b></span>'; }).join('') +
        '</div></div>' +
        '<div class="kpis">' +
        kpi('Budget (Finance)', money(tot.budget), '#185097', 'wallet') +
        kpi('Target', money(tot.target), '#5e35b1', 'target', 'with adjustments') +
        kpi('Estimate', money(tot.est.total), '#e0a800', 'trend', 'all statuses, not cancelled') +
        kpi('Remaining', '<span class="' + (tot.target - tot.est.total < 0 ? 'neg' : '') + '">' + money(tot.target - tot.est.total) + '</span>', tot.target - tot.est.total < 0 ? '#d83a3a' : '#2e9e5b', 'check') +
        kpi('Finance booked', fin ? money(finTot) : '—', '#0d2f5e', 'ledger', fin ? 'as of ' + esc(periodLabel(fin.period)) + ' (' + fin.months + ' mo.)' : (fin === null ? 'no statement yet for FY ' + esc(state.fy) : '')) +
        kpi('Events over budget', String(overCount), overCount ? '#d83a3a' : '#2e9e5b', 'alert', 'of ' + evs.length + ' tracked') + '</div></div>';
      if (!evs.length) html += '<div class="empty">No tracked events with a budget or expenses in FY ' + esc(state.fy) + '.</div>';
      html += '<div class="event-cards">' + evs.map(function (e) {
        var x = e.expense;
        var known = expKnown(e);
        var over = known && x.est.total > x.target + 0.005;
        var pct = known && x.target > 0 ? Math.round(x.est.total / x.target * 100) : null;
        return '<button class="event-card ' + (!known ? '' : over ? 'is-bad' : 'is-good') + '" data-ev="' + esc(e.eventId) + '"><h3><span>' + esc(e.name) +
          (x.hasAdjusted ? ' <span class="badge adj">adjusted</span>' : '') + '</span>' +
          '<span class="pct ' + (pct === null ? 'none' : over ? 'bad' : '') + '">' + (pct === null ? 'no budget' : pct + '%') + '</span></h3>' +
          '<div class="meter-label"><span>Expenses · ' + esc(e.expAcct) + '</span>' + (x.hasAdjusted ? '<span class="muted">Finance ' + money(x.budget) + '</span>' : '') + '</div>' +
          meter(x.est.total, x.target, 'expense', known) +
          '<div class="muted small">' + BUCKETS.filter(function (b) { return x.est[b.key]; }).map(function (b) { return bucketDot(b) + esc(b.label) + ' ' + money(x.est[b.key]); }).join(' · ') + '</div>' +
          (e.revenue.budget || e.revenue.estimate ? '<div class="meter-label" style="margin-top:.6rem"><span>Revenue · ' + esc(e.revAcct) + '</span></div>' +
            meter(e.revenue.estimate, e.revenue.budget, 'revenue', e.revenue.budget > 0, true) : '') +
          (fin && e.finance ? finLine(e.finance, 'expense') : '') +
          (e.prior && e.prior.expenditures !== null ? '<div class="prior">' + icon('clock').replace('class="ico"', 'class="ico" style="width:13px;height:13px;vertical-align:-2px"') +
            ' FY ' + esc(e.prior.fy) + ' actual: spent ' + money(e.prior.expenditures) + (e.prior.revenue !== null ? ' · raised ' + money(e.prior.revenue) : '') + '</div>' : '') +
          (e.reviewCount ? '<div style="margin-top:.4rem"><span class="badge warn">' + e.reviewCount + ' need review</span></div>' : '') + '</button>';
      }).join('') + '</div></div>';
      view.innerHTML = html;
      drawDonut($('#db-donut'), BUCKETS.map(function (b) { return { label: b.label, value: tot.est[b.key], color: b.color }; })
        .concat([{ label: 'Left', value: Math.max(0, tot.target - tot.est.total), color: '#e3e9f2' }]));
      view.querySelectorAll('[data-ev]').forEach(function (b) {
        b.addEventListener('click', function () { setEvent(b.dataset.ev); location.hash = '#/dashboard/' + encodeURIComponent(b.dataset.ev); });
      });
      $('#db-refresh').addEventListener('click', function () { invalidate(state.fy); route(); });
      $('#db-rev').addEventListener('click', refreshRevenue);
    }).catch(showError);
  }
  function kpi(k, v, color, ico, sub) {
    return '<div class="kpi"' + (color ? ' style="--kc:' + color + '"' : '') + '>' + (ico ? '<div class="chip">' + icon(ico) + '</div>' : '') +
      '<div><div class="k">' + esc(k) + '</div><div class="v">' + v + '</div>' + (sub ? '<div class="s">' + sub + '</div>' : '') + '</div></div>';
  }

  function drawDonut(canvas, parts) {
    if (!window.Chart || !canvas) return null;
    parts = parts.filter(function (p) { return p.value > 0; });
    if (!parts.length) parts = [{ label: 'Nothing yet', value: 1, color: '#e3e9f2' }];
    var chart = new Chart(canvas, {
      type: 'doughnut',
      data: { labels: parts.map(function (p) { return p.label; }),
        datasets: [{ data: parts.map(function (p) { return Math.round(p.value); }), backgroundColor: parts.map(function (p) { return p.color; }), borderColor: '#fff', borderWidth: 2, hoverOffset: 4 }] },
      options: { responsive: true, maintainAspectRatio: false, cutout: '72%', animation: { duration: 700 },
        plugins: { legend: { display: false }, tooltip: { callbacks: { label: function (c) { return c.label + ': ' + money(c.parsed); } } } } }
    });
    state.charts.push(chart);
    return chart;
  }

  function refreshRevenue() {
    toast('Reading revenue sheets…', 10000);
    api('refreshRevenue', {}).then(function (r) {
      state.summary = {}; state.booked = {};
      toast('Revenue refreshed: ' + r.rows + ' rows from ' + r.sheets + ' sheets' + (r.errors.length ? ' · ' + r.errors.length + ' error(s)' : ''), 6000);
      if (r.errors.length) console.warn(r.errors);
      route();
    }).catch(function (e) { toast(e.message, 6000); });
  }

  function drawDrill(s, eventId, sub) {
    var nav = state.nav; // async callbacks below stop if the user navigates away
    var e = summaryFor(s, eventId);
    if (!e) {
      return api('summary', { fy: state.fy, event: eventId }).then(function (one) {
        if (!one.events[0]) throw new Error('No data for ' + eventId);
        s = { events: s.events.concat(one.events) }; return drawDrill(s, eventId, sub);
      });
    }
    return api('expenses', { fy: state.fy, event: eventId }).then(function (rows) { if (nav !== state.nav) return;
      var x = e.expense;
      var html = '<div class="stack"><div class="crumbs"><button data-go="#/dashboard">Dashboard</button> › <button data-go="#/dashboard/' + esc(eventId) + '">' + esc(e.name) + '</button>' +
        (sub ? ' › <span>' + esc(sub) + '</span>' : '') + '</div>' +
        '<h1>' + esc(e.name) + '</h1>' +
        '<div class="kpis">' + kpi('Expense account', esc(e.expAcct || '—'), '#185097', 'hash') + kpi('Budget', money(x.budget), '#185097', 'wallet') +
        (x.hasAdjusted ? kpi('Adjusted target', money(x.target), '#5e35b1', 'target') : '') + kpi('Estimate', money(x.est.total), '#e0a800', 'trend') +
        kpi('Remaining', '<span class="' + (x.remaining < 0 ? 'neg' : '') + '">' + money(x.remaining) + '</span>', x.remaining < 0 ? '#d83a3a' : '#2e9e5b', 'check') +
        (e.finance !== undefined ? kpi('Finance booked', e.finance ? money(e.finance.expYtd) : '—', '#0d2f5e', 'ledger',
          e.finance ? 'as of ' + esc(periodLabel(e.finance.period)) + ' (' + e.finance.months + ' mo.)' : 'no statement yet') : '') + '</div>' +
        '<div class="drill-top"><div class="card"><div class="meter-label"><span>Spent vs budget</span></div>' +
        meter(x.est.total, x.target, 'expense', expKnown(e)) + budgetNote(x) +
        '<div class="muted small" style="margin-top:.5rem">' + BUCKETS.map(function (b) { return bucketDot(b) + esc(b.label) + ' ' + money(x.est[b.key]); }).join(' · ') + '</div>' +
        (e.revenue.budget || e.revenue.estimate ? '<div class="meter-label" style="margin-top:1rem"><span>Revenue · ' + esc(e.revAcct) + '</span></div>' +
          meter(e.revenue.estimate, e.revenue.budget, 'revenue', e.revenue.budget > 0) : '') +
        (e.finance !== undefined ? finLine(e.finance, 'expense', x.est.total) : '') + '</div>' +
        '<div class="card donut-card"><div class="donut"><canvas id="dr-donut" aria-label="Estimate by category"></canvas><div class="center"><b>' + money(x.est.total) + '</b><span>by category</span></div></div>' +
        '<div class="legend">' + e.categories.filter(function (c) { return c.estimate > 0; }).map(function (c) {
          return '<span><i style="background:' + (CATEGORY_COLOR[c.cat] || '#9e9e9e') + '"></i>' + esc(c.cat) + '</span>'; }).join('') + '</div></div></div>' +
        (x.hasAdjusted && x.adjustmentNote ? '<div class="notice">' + esc(x.adjustmentNote) + '</div>' : '');
      if (!sub) {
        var lines = e.lines.filter(function (l) { return l.side === 'Expense'; });
        // Status buckets show as a thin colored bar under each estimate, so the table fits without scrolling.
        html += '<div class="table-wrap cards"><table><thead><tr><th>Sub-account</th><th>Category</th><th class="num">' + (x.hasAdjusted ? 'Target' : 'Budget') + '</th>' +
          '<th class="num">Estimate</th><th class="num">Remaining</th><th class="meter-col">Spent vs budget</th></tr></thead><tbody>' +
          lines.map(function (l) {
            return '<tr class="click" data-sub="' + esc(l.sub || '-') + '"><td><b>' + esc(l.sub || '—') + '</b><div class="sub-line">' + esc(l.label) + '</div></td><td>' + catTag(l.cat) + '</td>' +
              (l.budgetKnown ? '<td class="num">' + money(l.target) + (l.adjusted !== null ? '<div class="sub-line">Finance ' + money(l.budget) + '</div>' : '') + '</td>' : '<td class="num muted">not set</td>') +
              '<td class="num">' + money(l.est.total) + mixBar(l.est) + '</td>' +
              (l.budgetKnown ? moneyCell(l.remaining) : '<td class="num muted">—</td>') +
              '<td class="meter-col">' + meter(l.est.total, l.target, 'expense', l.budgetKnown, true) + '</td></tr>';
          }).join('') + '</tbody></table></div>';
      }
      var list = rows.filter(function (r) { return !sub || (sub === '-' ? !r.sub : r.sub === sub); });
      html += '<h2>' + (sub ? 'Expenses on ' + esc(sub === '-' ? 'no sub-account' : sub) : 'All expenses') + ' (' + list.length + ')</h2>' + expenseTable(list) +
        '<div class="btn-row"><a class="btn" href="#/add/' + encodeURIComponent(eventId) + '">Add expense</a><a class="btn secondary" href="#/report/' + encodeURIComponent(eventId) + '">Event report</a></div></div>';
      view.innerHTML = html;
      drawDonut($('#dr-donut'), e.categories.map(function (c) { return { label: c.cat, value: c.estimate, color: CATEGORY_COLOR[c.cat] || '#9e9e9e' }; }));
      view.querySelectorAll('[data-go]').forEach(function (b) { b.addEventListener('click', function () { location.hash = b.dataset.go; }); });
      view.querySelectorAll('tr[data-sub]').forEach(function (tr) {
        tr.addEventListener('click', function () { location.hash = '#/dashboard/' + encodeURIComponent(eventId) + '/' + encodeURIComponent(tr.dataset.sub); });
      });
      bindEdit();
    });
  }

  function expenseTable(list, extraCols) {
    if (!list.length) return '<div class="empty">Nothing here.</div>';
    extraCols = extraCols || [];
    // ID sits under the date and the sub-account under the category, so the table fits without scrolling.
    return '<div class="table-wrap cards"><table><thead><tr><th>Date</th>' + (extraCols.indexOf('event') >= 0 ? '<th>Event</th>' : '') +
      '<th>Vendor / description</th><th>Category</th><th class="num">Estimate</th><th>Status</th><th>PO</th>' +
      (extraCols.indexOf('actual') >= 0 ? '<th class="num">Actual (phase 2)</th>' : '') + '<th></th></tr></thead><tbody>' +
      list.map(function (r) {
        return '<tr' + (r.status === 'Cancelled' ? ' class="cancelled"' : '') + '><td class="num">' + esc(r.date || '—') + '<div class="sub-line">' + esc(r.id) + '</div>' +
          (r.review === true ? '<span class="badge warn">review</span>' : '') + '</td>' +
          (extraCols.indexOf('event') >= 0 ? '<td>' + esc(r.eventName || r.eventId) + '</td>' : '') +
          '<td class="lead wrap-any"><b>' + esc(r.vendor || '—') + '</b><div class="sub-line">' + esc(r.description) + '</div>' + (r.review === true && r.notes ? '<div class="sub-line">' + esc(r.notes) + '</div>' : '') + '</td>' +
          '<td>' + catTag(r.cat) + '<div class="sub-line">Sub ' + esc(r.sub || '—') + '</div></td>' + '<td class="num amt">' + money(r.amount, true) + '</td><td>' + statusBadge(r.status) + '</td>' +
          '<td>' + (r.po ? esc(r.po) : (r.poDone === true ? '✓' : '—')) + '</td>' +
          (extraCols.indexOf('actual') >= 0 ? '<td class="num muted">—</td>' : '') +
          '<td data-label=""><button class="link" data-edit="' + esc(r.id) + '" data-fy="' + esc(r.fy) + '">Edit</button></td></tr>';
      }).join('') + '</tbody></table></div>';
  }
  function bindEdit() {
    view.querySelectorAll('[data-edit]').forEach(function (b) {
      b.addEventListener('click', function (ev) {
        ev.stopPropagation();
        if (b.dataset.fy && b.dataset.fy !== state.fy) { state.fy = b.dataset.fy; $('#fy').value = state.fy; }
        location.hash = '#/add/edit/' + encodeURIComponent(b.dataset.edit);
      });
    });
  }

  /* ------------------------------------------------------------ Budgets: All / Revenues / Expenses / Events & programs */

  var SIDE_INFO = {
    Revenue: { key: 'revenue', plural: 'Revenues', pending: 'Pending to collect', color: '#F04C57', est: 'Blanca\'s revenue sheets' },
    Expense: { key: 'expense', plural: 'Expenses', pending: 'Pending to spend', color: '#185097', est: 'your estimates in the app (not cancelled)' }
  };
  function budgetsAsOf(d, side) {
    return 'Estimate = ' + SIDE_INFO[side].est + '. ' + (d.actuals ? 'Actual = Sage detail through ' + esc(d.actuals.through) + ' (' + d.actuals.rows + ' lines).'
      : d.finance ? 'Actual = Finance YTD as of ' + esc(periodLabel(d.finance.period)) + ' (' + d.finance.months + ' mo.); per sub-account actuals need the Sage detail.'
      : 'No actuals yet for FY ' + esc(state.fy) + '.');
  }
  // Progress bar for Budgets: a budget with no actuals yet is still a budget.
  function budgetMeter(actual, budget, kind, compact) {
    if (budget === null || budget === undefined) return meter(actual || 0, 0, kind, false, compact);
    if (actual === null || actual === undefined) return '<div class="meter-cap muted">Budget ' + money(budget) + ' · no actuals yet</div>';
    return meter(actual, budget, kind, true, compact);
  }
  function pendingOf(b, a) { return b === null || a === null || a === undefined ? null : round2(b - a); }
  function dashCell() { return '<td class="num muted">—</td>'; }

  // Every account on one side: Budget | Estimate | Actual | Pending | Progress, with a total row.
  function budgetAccountsTable(d, side, href) {
    var info = SIDE_INFO[side], list = d.accounts;
    if (!list.length) return '<div class="empty">No ' + info.plural.toLowerCase() + ' accounts in FY ' + esc(state.fy) + '.</div>';
    var sum = function (k) { return list.reduce(function (t, a) { return t + (a[k] || 0); }, 0); };
    var hasActual = !!(d.actuals || d.finance);
    return '<div class="table-wrap cards"><table><thead><tr><th>Account</th><th class="num">Budget</th><th class="num">Estimate</th><th class="num">Actual</th><th class="num">' + info.pending + '</th><th class="meter-col">Progress</th></tr></thead><tbody>' +
      list.map(function (a) {
        var p = pendingOf(a.budget, a.actual);
        return '<tr class="click" data-go="' + href(a) + '"><td><b>' + esc(a.acct || '—') + '</b><div class="sub-line">' + esc(a.name) + (a.track === 'Yes' ? '' : ' · program') + '</div></td>' +
          (a.budget === null ? '<td class="num muted">not set</td>' : '<td class="num">' + money(a.budget) + (a.budgetSource !== 'Catalog' ? '<div class="sub-line">from Finance</div>' : '') + '</td>') +
          moneyCell(a.estimate || 0) + (a.actual === null ? dashCell() : moneyCell(a.actual)) + (p === null ? dashCell() : moneyCell(p)) +
          '<td class="meter-col">' + budgetMeter(a.actual, a.budget, info.key, true) + '</td></tr>';
      }).join('') + '</tbody><tfoot><tr><td>Total</td>' + moneyCell(sum('budget')) + moneyCell(sum('estimate')) +
      (hasActual ? moneyCell(sum('actual')) + moneyCell(sum('budget') - sum('actual')) : dashCell() + dashCell()) + '<td></td></tr></tfoot></table></div>';
  }

  // One account's sub-accounts: Budget | Estimate | Actual | Pending.
  function budgetSubsTable(a, side) {
    var info = SIDE_INFO[side];
    if (!a.subs.length) return '<div class="empty">No sub-accounts in the Catalog for this account.</div>';
    return '<div class="table-wrap cards"><table><thead><tr><th>Sub-account</th><th>Category</th><th class="num">Budget</th><th class="num">Estimate</th><th class="num">Actual</th><th class="num">' + info.pending + '</th></tr></thead><tbody>' +
      a.subs.map(function (x) {
        var px = pendingOf(x.budget, x.actual);
        return '<tr' + (x.sub ? '' : ' class="flag"') + '><td><b>' + esc(x.sub || '—') + '</b><div class="sub-line">' + esc(x.label) + '</div></td><td>' + (side === 'Expense' ? catTag(x.cat) : esc(x.cat)) + '</td>' +
          (x.budget === null ? '<td class="num muted">' + (x.sub ? 'not set' : '—') + '</td>' : '<td class="num">' + money(x.budget) + (x.adjusted ? '<div class="sub-line">Finance ' + money(x.official) + '</div>' : '') + '</td>') +
          moneyCell(x.estimate || 0) + (x.actual === null ? '<td class="num muted" title="Per sub-account actuals need the Sage detail">needs Sage</td>' : moneyCell(x.actual)) +
          (px === null ? dashCell() : moneyCell(px)) + '</tr>';
      }).join('') + '</tbody></table></div>' +
      (a.actualSource === 'Sage' ? '<p class="muted small" style="margin:0">Actual per sub-account comes from the @code in each Sage description. Lines with a missing or invalid code show as "Not coded in Sage".</p>' : '');
  }

  // Budget / Actual meter and KPIs for one account.
  function budgetAccountBlock(a, d, side) {
    var info = SIDE_INFO[side], p = pendingOf(a.budget, a.actual);
    return '<div class="kpis">' + kpi(side + ' account', esc(a.acct || '—'), info.color, 'hash') +
      kpi('Budget', a.budget === null ? 'not set' : money(a.budget), '#5e35b1', 'wallet', a.budgetSource !== 'Catalog' ? 'from the Finance statement' : (a.adjusted ? 'with adjustments' : '')) +
      kpi('Estimate', money(a.estimate || 0), '#e0a800', 'trend', side === 'Revenue' ? 'Blanca\'s revenue sheet' : 'your estimates in the app') +
      kpi('Actual', a.actual === null ? '—' : money(a.actual), '#0d2f5e', 'ledger', a.actualSource === 'Sage' ? 'Sage, through ' + esc(d.actuals.through) : a.actualSource ? 'Finance YTD, ' + esc(periodLabel(d.finance.period)) : 'no actuals yet') +
      kpi(info.pending, p === null ? '—' : '<span class="' + (p < 0 ? 'neg' : '') + '">' + money(p) + '</span>', p !== null && p < 0 ? '#d83a3a' : '#2e9e5b', 'check') + '</div>' +
      '<div class="card">' + budgetMeter(a.actual, a.budget, info.key) + '<p class="muted small" style="margin:.4rem 0 0">' + budgetsAsOf(d, side) + '</p></div>';
  }

  function renderBudgets(args) {
    var nav = state.nav; // async callbacks below stop if the user navigates away
    var view_ = args[0] || '';
    var pick = args[1] ? decodeURIComponent(args[1]) : '';
    var choice = function (href, title, sub, color, ico) {
      return '<a class="choice" href="' + href + '" style="--kc:' + color + '"><span class="chip">' + icon(ico) + '</span><b>' + title + '</b><span class="muted">' + sub + '</span></a>';
    };
    if (!view_) {
      view.innerHTML = '<div class="stack"><h1>Budgets <span class="muted" style="font-weight:400">FY ' + esc(state.fy) + '</span></h1>' +
        '<p class="muted" style="margin:0">What do you want to see?</p><div class="choices four">' +
        choice('#/budgets/all', 'All', 'Every revenue and expense account, with totals', '#0d2f5e', 'ledger') +
        choice('#/budgets/revenue', 'Revenues', 'Every revenue account and what has come in', '#F04C57', 'trend') +
        choice('#/budgets/expense', 'Expenses', 'Every expense account and what is left to spend', '#185097', 'wallet') +
        choice('#/budgets/compare', 'Events & programs', 'One event or program: revenue vs expenses', '#5e35b1', 'target') + '</div></div>';
      return;
    }
    if (view_ === 'compare') return renderCompare(pick);
    var crumb = function (label, parts) {
      return '<div class="crumbs"><button data-go="#/budgets">Budgets</button> › ' + parts.map(function (p, i) {
        return i < parts.length - 1 ? '<button data-go="' + p[1] + '">' + esc(p[0]) + '</button>' : '<span>' + esc(p[0]) + '</span>';
      }).join(' › ') + '</div>';
    };
    loading();
    if (view_ === 'all') {
      Promise.all([api('budgets', { fy: state.fy, side: 'Revenue' }), api('budgets', { fy: state.fy, side: 'Expense' })]).then(function (res) {
        if (nav !== state.nav) return;
        var rev = res[0], exp = res[1];
        var tot = function (d, k) { return d.accounts.reduce(function (t, a) { return t + (a[k] || 0); }, 0); };
        var netB = tot(rev, 'budget') - tot(exp, 'budget'), netA = tot(rev, 'actual') - tot(exp, 'actual');
        view.innerHTML = '<div class="stack">' + crumb('', [['All', '']]) +
          '<h1>All budgets <span class="muted" style="font-weight:400">FY ' + esc(state.fy) + '</span></h1>' +
          '<div class="kpis">' + kpi('Revenue budget', money(tot(rev, 'budget')), '#F04C57', 'trend', 'actual ' + money(tot(rev, 'actual'))) +
          kpi('Expense budget', money(tot(exp, 'budget')), '#185097', 'wallet', 'actual ' + money(tot(exp, 'actual'))) +
          kpi('Net budget', '<span class="' + (netB < 0 ? 'neg' : '') + '">' + money(netB) + '</span>', '#5e35b1', 'target', 'revenue − expenses') +
          kpi('Net actual', '<span class="' + (netA < 0 ? 'neg' : '') + '">' + money(netA) + '</span>', netA < 0 ? '#d83a3a' : '#2e9e5b', 'check', 'so far') + '</div>' +
          '<h2>Revenues</h2><p class="muted small" style="margin:0">' + budgetsAsOf(rev, 'Revenue') + '</p>' +
          budgetAccountsTable(rev, 'Revenue', function (a) { return '#/budgets/revenue/' + encodeURIComponent(a.eventId); }) +
          '<h2>Expenses</h2><p class="muted small" style="margin:0">' + budgetsAsOf(exp, 'Expense') + '</p>' +
          budgetAccountsTable(exp, 'Expense', function (a) { return '#/budgets/expense/' + encodeURIComponent(a.eventId); }) + '</div>';
        bindGo();
      }).catch(showError);
      return;
    }
    var side = view_ === 'revenue' ? 'Revenue' : 'Expense', info = SIDE_INFO[side];
    api('budgets', { fy: state.fy, side: side }).then(function (d) { if (nav !== state.nav) return;
      if (!pick) {
        view.innerHTML = '<div class="stack">' + crumb('', [[info.plural, '']]) +
          '<h1>' + info.plural + ' <span class="muted" style="font-weight:400">FY ' + esc(state.fy) + '</span></h1>' +
          '<p class="muted small" style="margin:0">' + budgetsAsOf(d, side) + '</p>' +
          budgetAccountsTable(d, side, function (a) { return '#/budgets/' + info.key + '/' + encodeURIComponent(a.eventId); }) + '</div>';
        bindGo(); return;
      }
      var a = d.accounts.filter(function (x) { return x.eventId === pick; })[0];
      var head = crumb('', [[info.plural, '#/budgets/' + info.key], [a ? a.name : pick, '']]);
      if (!a) { view.innerHTML = '<div class="stack">' + head + '<div class="empty">No ' + side.toLowerCase() + ' account for ' + esc(pick) + ' in FY ' + esc(state.fy) + '.</div></div>'; bindGo(); return; }
      view.innerHTML = '<div class="stack">' + head + '<h1>' + esc(a.name) + '</h1>' + budgetAccountBlock(a, d, side) + '<h2>Sub-accounts</h2>' + budgetSubsTable(a, side) + '</div>';
      bindGo();
    }).catch(showError);
  }

  /* Budgets → one event or program: revenue and expenses side by side, everything on one page */
  function renderCompare(pick) {
    var nav = state.nav; // async callbacks below stop if the user navigates away
    var base = '#/budgets/compare';
    loading();
    Promise.all([api('budgets', { fy: state.fy, side: 'Revenue' }), api('budgets', { fy: state.fy, side: 'Expense' })]).then(function (res) {
      if (nav !== state.nav) return;
      var rev = res[0], exp = res[1], byId = {};
      var add = function (list, key) {
        list.accounts.forEach(function (a) {
          var o = byId[a.eventId] || (byId[a.eventId] = { eventId: a.eventId, name: a.name, track: a.track, rev: null, exp: null });
          o[key] = a;
        });
      };
      add(rev, 'rev'); add(exp, 'exp');
      var num = function (a, k) { return a && a[k] !== null && a[k] !== undefined ? a[k] : 0; };
      var has = function (a, k) { return !!a && a[k] !== null && a[k] !== undefined; };
      var net = function (o, k) { return has(o.rev, k) || has(o.exp, k) ? round2(num(o.rev, k) - num(o.exp, k)) : null; };
      var actualNote = function (d) { return d.actuals ? 'Sage through ' + esc(d.actuals.through) : d.finance ? 'Finance YTD ' + esc(periodLabel(d.finance.period)) : 'no actuals yet'; };
      var crumbs = '<div class="crumbs"><button data-go="#/budgets">Budgets</button> › ' + (pick ? '<button data-go="' + base + '">Events &amp; programs</button> › <span>' +
        esc((byId[pick] || { name: pick }).name) + '</span>' : '<span>Events &amp; programs</span>') + '</div>';
      var html = '<div class="stack">' + crumbs;
      if (!pick) {
        var list = Object.keys(byId).map(function (k) { return byId[k]; })
          .filter(function (o) { return num(o.rev, 'budget') || num(o.exp, 'budget') || num(o.rev, 'estimate') || num(o.exp, 'estimate') || num(o.rev, 'actual') || num(o.exp, 'actual'); })
          .sort(function (a, b) { return (b.track === 'Yes') - (a.track === 'Yes') || a.name.localeCompare(b.name); });
        html += '<h1>Events &amp; programs <span class="muted" style="font-weight:400">FY ' + esc(state.fy) + '</span></h1>' +
          '<p class="muted small" style="margin:0">Net = revenue minus expenses. Pick one to see both sides.</p>' +
          (list.length ? '<div class="table-wrap cards"><table><thead><tr><th>Event or program</th><th class="num">Net budget</th><th class="num">Net estimate</th><th class="num">Net actual</th></tr></thead><tbody>' +
            list.map(function (o) {
              var nb = net(o, 'budget'), ne = net(o, 'estimate'), na = net(o, 'actual');
              return '<tr class="click" data-go="' + base + '/' + encodeURIComponent(o.eventId) + '"><td><b>' + esc(o.name) + '</b><div class="sub-line">' + (o.track === 'Yes' ? 'Event' : 'Program') + '</div></td>' +
                (nb === null ? dashCell() : moneyCell(nb)) + (ne === null ? dashCell() : moneyCell(ne)) + (na === null ? dashCell() : moneyCell(na)) + '</tr>';
            }).join('') + '</tbody></table></div>' : '<div class="empty">No events or programs with budgets in FY ' + esc(state.fy) + '.</div>') + '</div>';
        view.innerHTML = html; bindGo(); return;
      }
      var o = byId[pick];
      if (!o) { html += '<div class="empty">No budget lines for ' + esc(pick) + ' in FY ' + esc(state.fy) + '.</div></div>'; view.innerHTML = html; bindGo(); return; }
      var cell = function (a, k) { return has(a, k) ? moneyCell(a[k]) : dashCell(); };
      var rows = [['Budget', 'budget'], ['Estimate', 'estimate'], ['Actual', 'actual']];
      var nb = net(o, 'budget'), na = net(o, 'actual');
      html += '<h1>' + esc(o.name) + ' <span class="muted" style="font-weight:400">' + (o.track === 'Yes' ? 'Event' : 'Program') + '</span></h1>' +
        '<div class="kpis">' +
        kpi('Revenue budget', has(o.rev, 'budget') ? money(o.rev.budget) : '—', '#F04C57', 'trend', o.rev ? 'Account ' + esc(o.rev.acct) : 'no revenue account') +
        kpi('Expense budget', has(o.exp, 'budget') ? money(o.exp.budget) : '—', '#185097', 'wallet', o.exp ? 'Account ' + esc(o.exp.acct) : 'no expense account') +
        kpi('Net budget', nb === null ? '—' : '<span class="' + (nb < 0 ? 'neg' : '') + '">' + money(nb) + '</span>', '#5e35b1', 'target', 'revenue − expenses') +
        kpi('Net actual', na === null ? '—' : '<span class="' + (na < 0 ? 'neg' : '') + '">' + money(na) + '</span>', na !== null && na < 0 ? '#d83a3a' : '#2e9e5b', 'check', 'so far') + '</div>' +
        '<div class="table-wrap cards"><table><thead><tr><th></th><th class="num">Revenue</th><th class="num">Expenses</th><th class="num">Net</th></tr></thead><tbody>' +
        rows.map(function (r) {
          var n = net(o, r[1]);
          return '<tr><td><b>' + r[0] + '</b>' + (r[1] === 'estimate' ? '<div class="sub-line">Blanca\'s sheet · your app estimates</div>' : r[1] === 'actual' ? '<div class="sub-line">Rev: ' + actualNote(rev) + ' · Exp: ' + actualNote(exp) + '</div>' : '') + '</td>' +
            cell(o.rev, r[1]) + cell(o.exp, r[1]) + (n === null ? dashCell() : moneyCell(n)) + '</tr>';
        }).join('') + '</tbody></table></div>' +
        '<div class="card"><div class="meter-label"><span>Revenue · ' + esc(o.rev ? o.rev.acct : '—') + '</span></div>' +
        (o.rev ? budgetMeter(o.rev.actual, o.rev.budget, 'revenue') : '<div class="meter-cap muted">No revenue account</div>') +
        '<div class="meter-label" style="margin-top:1rem"><span>Expenses · ' + esc(o.exp ? o.exp.acct : '—') + '</span></div>' +
        (o.exp ? budgetMeter(o.exp.actual, o.exp.budget, 'expense') : '<div class="meter-cap muted">No expense account</div>') + '</div>' +
        (o.rev ? '<h2>Revenue sub-accounts · ' + esc(o.rev.acct) + '</h2>' + budgetSubsTable(o.rev, 'Revenue') : '') +
        (o.exp ? '<h2>Expense sub-accounts · ' + esc(o.exp.acct) + '</h2>' + budgetSubsTable(o.exp, 'Expense') : '') + '</div>';
      view.innerHTML = html; bindGo();
    }).catch(showError);
  }
  function round2(n) { return Math.round(n * 100) / 100; }
  function bindGo() {
    view.querySelectorAll('[data-go]').forEach(function (el) { el.addEventListener('click', function () { location.hash = el.dataset.go; }); });
  }

  /* ------------------------------------------------------------ 4. Event report */

  function renderReport(args) {
    var nav = state.nav; // async callbacks below stop if the user navigates away
    if (args[0]) setEvent(decodeURIComponent(args[0]));
    loading();
    getCatalog(state.fy).then(function (cat) { if (nav !== state.nav) return;
      view.innerHTML = '<div class="stack"><div class="row no-print"><label class="field"><span>Event</span><select id="rp-event">' + eventOptions(cat, { withLines: true }) + '</select></label>' +
        '<div class="btn-row" style="flex:0 0 auto"><button class="btn" id="rp-pdf" disabled>Download PDF</button><button class="btn secondary" id="rp-csv" disabled>Download CSV</button></div></div>' +
        '<div id="rp-body"></div></div>';
      $('#rp-event').addEventListener('change', function (e) { setEvent(e.target.value); drawReport(); });
      drawReport();
    }).catch(showError);
  }

  // The report's Actual row, or null when that FY has no Sage detail and no Finance statement.
  // A side with no account of its own keeps the tracker's number, and the footnote says so.
  function actualRow(booked, e) {
    if (!booked) return null;
    var own = function (d) { return d.accounts.filter(function (a) { return a.eventId === e.eventId && a.actual !== null; })[0]; };
    var rev = own(booked.rev), exp = own(booked.exp);
    if (!rev && !exp) return null;
    var through = [booked.rev, booked.exp].map(function (d) { return d.actuals ? d.actuals.through : ''; }).sort()[1];
    var fin = booked.rev.finance || booked.exp.finance;
    return { label: 'ACTUAL FY ' + state.fy, rev: rev ? rev.actual : e.revenue.estimate, exp: exp ? exp.actual : e.expense.est.total,
      source: through ? 'Sage through ' + dayLabel(through) : 'Finance YTD, ' + periodLabel(fin && fin.period),
      noAcct: !rev && e.revenue.estimate ? 'revenue' : !exp && e.expense.est.total ? 'expense' : '' };
  }

  function drawReport() {
    var nav = state.nav; // async callbacks below stop if the user navigates away
    destroyCharts();
    var body = $('#rp-body');
    if (!state.event) { body.innerHTML = '<div class="empty">Pick an event.</div>'; return; }
    body.innerHTML = '<div class="loading">Building report…</div>';
    var booked = getBooked(state.fy).catch(function () { return null; }); // without it the report just has no Actual row
    Promise.all([eventSummary(state.fy, state.event), booked]).then(function (res) { if (nav !== state.nav) return;
      var e = res[0];
      if (!e) { body.innerHTML = '<div class="empty">No data for this event in FY ' + esc(state.fy) + '.</div>'; return; }
      var x = e.expense, r = e.revenue, actual = actualRow(res[1], e);
      var rows = [
        { label: 'FY ' + e.prior.fy + ' ACTUAL', rev: e.prior.revenue, exp: e.prior.expenditures },
        { label: 'BUDGET FY ' + state.fy, rev: r.budget, exp: x.target },
        { label: 'ESTIMATE FY ' + state.fy, rev: r.estimate, exp: x.est.total }
      ];
      if (actual) rows.push(actual);
      rows.forEach(function (o) { o.profit = o.rev === null || o.exp === null ? null : o.rev - o.exp; });
      var revRows = e.revenueCategories.slice().sort(function (a, b) { return b.budget - a.budget || b.estimate - a.estimate; });
      var expRows = e.categories.slice().sort(function (a, b) { return b.budget - a.budget || b.estimate - a.estimate; });
      var sum = function (arr, k) { return arr.reduce(function (s, o) { return s + (o[k] || 0); }, 0); };
      var adj = x.hasAdjusted;
      var head = '<div class="report-head"><div><div class="report-title">' + esc(e.name) + '</div>' +
        (e.attendees ? '<div class="report-sub">Attendees: ' + esc(e.attendees) + '</div>' : '') +
        (e.date ? '<div class="report-sub" style="font-size:1rem">' + esc(e.date) + '</div>' : '') + '</div>' +
        '<div class="muted" style="text-align:right">FY ' + esc(state.fy) + '<br>Expense ' + esc(e.expAcct || '—') + ' · Revenue ' + esc(e.revAcct || '—') + '</div></div>';
      var summary = '<div><div class="table-wrap"><table class="summary-table"><thead><tr><th></th><th class="num">Revenue</th><th class="num">Expenditures</th><th class="num">Profit</th></tr></thead><tbody>' +
        rows.map(function (o) { return '<tr><td>' + esc(o.label) + (o.source ? '<div class="sub-line">' + esc(o.source) + '</div>' : '') + '</td>' + moneyCell(o.rev) + moneyCell(o.exp) + moneyCell(o.profit) + '</tr>'; }).join('') + '</tbody></table></div>' +
        (adj ? '<p class="muted" style="font-size:.85rem;margin:.5rem 0 0">Budget expenditures use the adjusted target (' + money(x.target) + '); Finance\'s official budget is ' + money(x.budget) + '.</p>' : '') + '</div>';
      var revTable = '<div class="rt revenue"><div class="cap">REVENUE</div><div class="table-wrap" style="border-radius:0 var(--radius) var(--radius) var(--radius)"><table><thead><tr><th>Description</th><th class="num">Budget</th><th class="num">Estimate</th><th class="num">Difference</th></tr></thead><tbody>' +
        (revRows.length ? revRows.map(function (o) { return '<tr><td>' + esc(o.cat.toUpperCase()) + '</td>' + moneyCell(o.budget, true) + moneyCell(o.estimate, true) + moneyCell(o.estimate - o.budget, true) + '</tr>'; }).join('')
          : '<tr><td colspan="4" class="muted">No revenue lines</td></tr>') +
        '</tbody><tfoot><tr><td>TOTAL</td>' + moneyCell(sum(revRows, 'budget'), true) + moneyCell(sum(revRows, 'estimate'), true) + moneyCell(sum(revRows, 'estimate') - sum(revRows, 'budget'), true) + '</tr></tfoot></table></div></div>';
      var expTable = '<div class="rt expense"><div class="cap">EXPENDITURES</div><div class="table-wrap" style="border-radius:0 var(--radius) var(--radius) var(--radius)"><table><thead><tr><th>Description</th><th class="num">Budget</th>' +
        (adj ? '<th class="num">Adjusted target</th>' : '') + '<th class="num">Estimate</th><th class="num">Difference</th></tr></thead><tbody>' +
        (expRows.length ? expRows.map(function (o) {
          return '<tr><td>' + esc(o.cat.toUpperCase()) + '</td>' + moneyCell(o.budget, true) + (adj ? moneyCell(o.target, true) : '') + moneyCell(o.estimate, true) +
            moneyCell(o.estimate - (adj ? o.target : o.budget), true) + '</tr>';
        }).join('') : '<tr><td colspan="' + (adj ? 5 : 4) + '" class="muted">No expense lines</td></tr>') +
        '</tbody><tfoot><tr><td>TOTAL</td>' + moneyCell(sum(expRows, 'budget'), true) + (adj ? moneyCell(sum(expRows, 'target'), true) : '') + moneyCell(sum(expRows, 'estimate'), true) +
        moneyCell(sum(expRows, 'estimate') - sum(expRows, adj ? 'target' : 'budget'), true) + '</tr></tfoot></table></div>' +
        (adj && x.adjustmentNote ? '<div class="adj-note notice"><b>Adjusted target:</b> ' + esc(x.adjustmentNote) + '</div>' : '') + '</div>';
      body.innerHTML = '<div class="report" id="report">' + head + '<div class="report-grid">' + summary + '<div class="chart-box"><canvas id="rp-chart" aria-label="Revenue, expenditures and profit"></canvas></div></div>' +
        revTable + expTable + '<p class="muted" style="font-size:.8rem;margin-top:1rem">Estimates exclude cancelled items. Revenue estimate comes from the event\'s revenue sheet. ' +
        (actual ? 'Actual is what Finance has booked so far, so it can still change. ' : '') +
        (actual && actual.noAcct ? 'This event has no ' + actual.noAcct + ' account in Sage, so its actual ' + actual.noAcct + ' is the tracker\'s. ' : '') + 'Generated ' + esc(new Date().toLocaleString()) + '.</p></div>';
      drawGroupedChart($('#rp-chart'), rows.map(function (o) { return o.label; }), rows, actual ? 12 : 0);
      var pdf = $('#rp-pdf'), csv = $('#rp-csv');
      pdf.disabled = false; csv.disabled = false;
      pdf.onclick = function () { downloadPdf(e); };
      csv.onclick = function () { downloadCsv(e, rows, revRows, expRows, adj); };
    }).catch(function (err) { body.innerHTML = '<div class="notice warn">' + esc(err.message) + '</div>'; });
  }

  // padRight keeps the last bar's label from being cut off on phones when there are four groups.
  function drawGroupedChart(canvas, labels, rows, padRight) {
    if (!window.Chart) return;
    var ds = function (label, key, color) {
      return { label: label, data: rows.map(function (o) { return o[key] === null ? null : Math.round(o[key]); }), backgroundColor: color, borderRadius: 3, maxBarThickness: 46 };
    };
    var chart = new Chart(canvas, {
      type: 'bar',
      data: { labels: labels, datasets: [ds('REVENUE', 'rev', COLORS.revenue), ds('EXPENDITURES', 'exp', COLORS.expenditures), ds('PROFIT', 'profit', COLORS.profit)] },
      options: {
        responsive: true, maintainAspectRatio: false, animation: false, layout: { padding: { right: padRight || 0 } },
        plugins: { legend: { position: 'bottom', labels: { font: { family: 'Roboto' }, boxWidth: 14 } },
          tooltip: { callbacks: { label: function (c) { return c.dataset.label + ': ' + money(c.parsed.y); } } } },
        scales: { y: { beginAtZero: true, ticks: { callback: function (v) { return money(v); }, font: { family: 'Roboto' } }, grid: { color: '#eef1f5' } },
          x: { ticks: { font: { family: 'Roboto' } }, grid: { display: false } } }
      },
      plugins: [{ id: 'labels', afterDatasetsDraw: function (c) {
        var ctx = c.ctx; ctx.save(); ctx.font = '500 11px Roboto, Arial'; ctx.fillStyle = '#1d2433'; ctx.textAlign = 'center';
        c.data.datasets.forEach(function (d, i) {
          c.getDatasetMeta(i).data.forEach(function (bar, j) {
            var v = d.data[j]; if (v === null || v === undefined) return;
            var txt = Math.abs(v) >= 1000 ? (v < 0 ? '-' : '') + '$' + (Math.abs(v) / 1000).toFixed(Math.abs(v) >= 100000 ? 0 : 1) + 'k' : money(v);
            ctx.fillText(txt, bar.x, v >= 0 ? bar.y - 4 : bar.y + 12);
          });
        });
        ctx.restore();
      } }]
    });
    state.charts.push(chart);
    return chart;
  }

  function slug(s) { return String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); }

  function downloadPdf(e) {
    if (!window.html2pdf) return toast('PDF library did not load');
    // Render an off-screen copy at a fixed width so the page layout (centering, scroll) can't crop it.
    var src = $('#report');
    var holder = document.createElement('div');
    // html2pdf lays the copy out in a box as wide as the printable page (8.5in - 0.8in margins).
    holder.style.cssText = 'position:fixed;left:-10000px;top:0;width:7.7in;background:#fff;';
    var copy = src.cloneNode(true);
    copy.removeAttribute('id');
    copy.style.border = '0';
    copy.style.padding = '0';
    copy.style.width = '7.7in';
    copy.classList.add('pdf');
    // A cloned <canvas> is blank; swap in a picture of the chart.
    var live = src.querySelector('canvas'), dead = copy.querySelector('canvas');
    if (live && dead) {
      var img = new Image();
      img.src = live.toDataURL('image/png', 1);
      img.style.cssText = 'width:100%;height:100%;object-fit:contain;';
      dead.parentNode.replaceChild(img, dead);
    }
    holder.appendChild(copy);
    document.body.appendChild(holder);
    toast('Preparing PDF…', 8000);
    html2pdf().set({
      margin: [0.4, 0.4, 0.5, 0.4], filename: slug(e.name) + '-fy' + state.fy + '-report.pdf',
      image: { type: 'jpeg', quality: 0.96 },
      html2canvas: { scale: 2, useCORS: true, scrollX: 0, scrollY: 0 },
      jsPDF: { unit: 'in', format: 'letter', orientation: 'portrait' }, pagebreak: { mode: ['css', 'legacy'], before: '.rt.expense', avoid: ['tr'] }
    }).from(copy).save().then(function () { holder.remove(); toast('PDF downloaded'); }, function (err) { holder.remove(); toast('PDF failed: ' + err, 6000); });
  }

  function downloadCsv(e, rows, revRows, expRows, adj) {
    var q = function (v) { v = v === null || v === undefined ? '' : String(v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    var n = function (v) { return v === null || v === undefined ? '' : (Math.round(v * 100) / 100).toFixed(2); };
    var out = [['Event', e.name], ['FY', state.fy], ['Expense account', e.expAcct], ['Revenue account', e.revAcct], ['Attendees', e.attendees], []];
    out.push(['Summary', 'Revenue', 'Expenditures', 'Profit']);
    rows.forEach(function (o) { out.push([o.label + (o.source ? ' (' + o.source + ')' : ''), n(o.rev), n(o.exp), n(o.profit)]); });
    out.push([], ['Revenue', 'Budget', 'Estimate', 'Difference']);
    revRows.forEach(function (o) { out.push([o.cat, n(o.budget), n(o.estimate), n(o.estimate - o.budget)]); });
    out.push([], adj ? ['Expenditures', 'Budget', 'Adjusted target', 'Estimate', 'Difference'] : ['Expenditures', 'Budget', 'Estimate', 'Difference']);
    expRows.forEach(function (o) {
      out.push(adj ? [o.cat, n(o.budget), n(o.target), n(o.estimate), n(o.estimate - o.target)] : [o.cat, n(o.budget), n(o.estimate), n(o.estimate - o.budget)]);
    });
    out.push([], ['Sub-account', 'Category', 'Finance label', 'Budget', 'Target', 'Estimated/Quoted', 'Approved', 'Invoiced', 'Paid', 'Remaining']);
    e.lines.filter(function (l) { return l.side === 'Expense'; }).forEach(function (l) {
      out.push([l.sub, l.cat, l.label, n(l.budget), n(l.target), n(l.est.estimated), n(l.est.approved), n(l.est.invoiced), n(l.est.paid), n(l.remaining)]);
    });
    if (adj && e.expense.adjustmentNote) out.push([], ['Adjustment note', e.expense.adjustmentNote]);
    var blob = new Blob(['﻿' + out.map(function (r) { return r.map(q).join(','); }).join('\r\n')], { type: 'text/csv;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = slug(e.name) + '-fy' + state.fy + '-report.csv';
    document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  /* ------------------------------------------------------------ 5. What's missing */

  function renderMissing() {
    var nav = state.nav; // async callbacks below stop if the user navigates away
    loading();
    api('reconcile', { fy: state.fy }).then(function (r) { if (nav !== state.nav) return;
      var section = function (title, help, body, count) {
        return '<section class="stack"><h2>' + esc(title) + ' <span class="badge' + (count ? ' warn' : '') + '">' + count + '</span></h2><p class="muted" style="margin:0">' + esc(help) + '</p>' + body + '</section>';
      };
      var over = r.overBudget.length ? '<div class="table-wrap cards"><table><thead><tr><th>Event</th><th>Sub-account</th><th>Category</th><th class="num">Target</th><th class="num">Estimate</th><th class="num">Over by</th><th class="num">Actual (phase 2)</th></tr></thead><tbody>' +
        r.overBudget.map(function (o) {
          return '<tr class="click" data-go="#/dashboard/' + esc(o.eventId) + '/' + esc(o.sub) + '"><td>' + esc(o.eventName) + '</td><td><b>' + esc(o.sub) + '</b><div class="muted">' + esc(o.label) + '</div></td><td>' + esc(o.cat) + '</td>' +
            moneyCell(o.target) + moneyCell(o.estimate, true) + '<td class="num neg">' + money(o.over, true) + '</td><td class="num muted">—</td></tr>';
        }).join('') + '</tbody></table></div>' : '<div class="empty">No line is over its budget.</div>';
      view.innerHTML = '<div class="stack"><h1>What\'s missing · FY ' + esc(state.fy) + '</h1>' +
        section('Approved without a PO', 'Approved items with no PO number and PO Processed unchecked.', expenseTable(r.approvedNoPo, ['event', 'actual']), r.approvedNoPo.length) +
        section('Invoiced, not paid', 'Status is Invoiced.', expenseTable(r.invoicedNotPaid, ['event', 'actual']), r.invoicedNotPaid.length) +
        section('Needs review', 'Missing category, amount, date or sub-account. Rows with no date show under every FY.', expenseTable(r.needsReview, ['event', 'actual']), r.needsReview.length) +
        section('Lines over budget', 'Estimate (not cancelled) above the line\'s budget or adjusted target. Lines with no budget amount are skipped.', over, r.overBudget.length) + '</div>';
      view.querySelectorAll('[data-go]').forEach(function (tr) { tr.addEventListener('click', function () { location.hash = tr.dataset.go; }); });
      bindEdit();
    }).catch(showError);
  }

  /* ------------------------------------------------------------ 6. History */

  function renderHistory(args) {
    var nav = state.nav; // async callbacks below stop if the user navigates away
    if (args[0]) setEvent(decodeURIComponent(args[0]));
    loading();
    getCatalog(state.fy).then(function (cat) { if (nav !== state.nav) return;
      view.innerHTML = '<div class="stack"><h1>History</h1><div class="row"><label class="field"><span>Event</span><select id="hs-event">' + eventOptions(cat, { all: true }) + '</select></label>' +
        '<label class="field" style="flex:0 1 160px"><span>Years</span><select id="hs-n"><option>3</option><option>4</option><option selected>5</option><option value="99">All</option></select></label></div><div id="hs-body"></div></div>';
      $('#hs-event').addEventListener('change', function (e) { setEvent(e.target.value); drawHistory(); });
      $('#hs-n').addEventListener('change', drawHistory);
      drawHistory();
    }).catch(showError);
  }

  function drawHistory() {
    var nav = state.nav; // async callbacks below stop if the user navigates away
    destroyCharts();
    var body = $('#hs-body');
    if (!state.event) { body.innerHTML = '<div class="empty">Pick an event.</div>'; return; }
    body.innerHTML = '<div class="loading">Loading…</div>';
    api('history', { event: state.event }).then(function (rows) { if (nav !== state.nav) return;
      // One row per FY: Actual wins, then Estimate; Budget shown alongside.
      var byFy = {};
      rows.forEach(function (h) { (byFy[h.fy] = byFy[h.fy] || {})[h.type] = h; });
      var fys = Object.keys(byFy).sort();
      var n = Number($('#hs-n').value);
      fys = fys.slice(-n);
      if (!fys.length) { body.innerHTML = '<div class="empty">No history for this event yet.</div>'; return; }
      var pick = fys.map(function (fy) {
        var g = byFy[fy], main = g.Actual || g.Estimate || null;
        return { fy: fy, type: main ? main.type : '—', rev: main ? main.revenue : null, exp: main ? main.expenditures : null,
          profit: main ? main.revenue - main.expenditures : null, budget: g.Budget || null, source: main ? main.source : (g.Budget ? g.Budget.source : '') };
      });
      body.innerHTML = '<div class="chart-box" style="height:320px"><canvas id="hs-chart"></canvas></div>' +
        '<div class="table-wrap cards"><table><thead><tr><th>FY</th><th>Type</th><th class="num">Revenue</th><th class="num">Expenditures</th><th class="num">Profit</th>' +
        '<th class="num">Budget rev.</th><th class="num">Budget exp.</th><th>Source</th></tr></thead><tbody>' +
        pick.map(function (o) {
          return '<tr><td><b>' + esc(o.fy) + '</b></td><td>' + esc(o.type) + '</td>' + moneyCell(o.rev) + moneyCell(o.exp) + moneyCell(o.profit) +
            (o.budget ? moneyCell(o.budget.revenue) + moneyCell(o.budget.expenditures) : '<td class="num muted">—</td><td class="num muted">—</td>') +
            '<td class="muted" style="font-size:.82rem">' + esc(o.source) + '</td></tr>';
        }).join('') + '</tbody></table></div>';
      drawGroupedChart($('#hs-chart'), pick.map(function (o) { return 'FY ' + o.fy + (o.type === 'Estimate' ? ' (est.)' : ''); }), pick);
    }).catch(function (e) { body.innerHTML = '<div class="notice warn">' + esc(e.message) + '</div>'; });
  }

  /* ------------------------------------------------------------ start */
  initAuth();
})();
