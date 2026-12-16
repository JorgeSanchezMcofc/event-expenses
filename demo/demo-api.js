// Demo mode: runs the real apps-script/Code.gs in the browser against the made-up data in
// demo-data.js, and answers the app's API calls from it. No Google sign-in, no network calls
// for data, nothing saved: every reload starts from the same demo data.
(function () {
  var API = 'demo://api';
  window.APP_CONFIG = { apiUrl: API, clientId: 'demo', defaultFy: '26-27', devToken: 'demo' };

  function Range(sheet, row, col, nr, nc) { this.sheet = sheet; this.row = row; this.col = col; this.nr = nr; this.nc = nc; }
  Range.prototype.getValues = function () {
    var out = [];
    for (var r = 0; r < this.nr; r++) {
      var src = this.sheet.rows[this.row - 1 + r] || [], line = [];
      for (var c = 0; c < this.nc; c++) { var v = src[this.col - 1 + c]; line.push(v === undefined || v === null ? '' : v); }
      out.push(line);
    }
    return out;
  };
  Range.prototype.setValues = function (vals) {
    var self = this;
    vals.forEach(function (line, r) {
      var idx = self.row - 1 + r;
      while (self.sheet.rows.length <= idx) self.sheet.rows.push([]);
      line.forEach(function (v, c) { self.sheet.rows[idx][self.col - 1 + c] = v; });
    });
    return this;
  };
  Range.prototype.setValue = function (v) { return this.setValues([[v]]); };
  Range.prototype.clearContent = function () {
    var blank = []; for (var i = 0; i < this.nr; i++) blank.push(new Array(this.nc).fill(''));
    return this.setValues(blank);
  };
  function Sheet(name, rows) { this.name = name; this.rows = rows; }
  Sheet.prototype.getLastRow = function () {
    for (var i = this.rows.length - 1; i >= 0; i--) {
      if ((this.rows[i] || []).some(function (v) { return v !== '' && v !== null && v !== undefined; })) return i + 1;
    }
    return 0;
  };
  Sheet.prototype.getRange = function (r, c, nr, nc) { return new Range(this, r, c, nr || 1, nc || 1); };
  Sheet.prototype.getDataRange = function () {
    return new Range(this, 1, 1, this.getLastRow(), Math.max.apply(null, this.rows.map(function (r) { return r.length; })));
  };

  var sheets = {};
  Object.keys(window.DEMO_SHEET).forEach(function (k) { sheets[k] = new Sheet(k, window.DEMO_SHEET[k]); });
  var ss = { getSheetByName: function (n) { return sheets[n] || null; } };
  var pad = function (n) { return String(n).padStart(2, '0'); };

  var stubs = {
    SpreadsheetApp: {
      getActiveSpreadsheet: function () { return ss; },
      openById: function () { throw new Error('Not available in the demo'); }
    },
    PropertiesService: { getScriptProperties: function () { return { getProperty: function (k) { return { CLIENT_ID: 'demo', ALLOWED_EMAIL: 'demo@example.com' }[k]; } }; } },
    CacheService: { getScriptCache: function () { return { get: function () { return null; }, put: function () {} }; } },
    LockService: { getScriptLock: function () { return { waitLock: function () {}, releaseLock: function () {} }; } },
    Session: { getScriptTimeZone: function () { return 'America/Chicago'; } },
    Utilities: {
      formatDate: function (d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); },
      base64EncodeWebSafe: function () { return 'demo'; },
      computeDigest: function () { return []; },
      DigestAlgorithm: { SHA_256: 'sha256' }
    },
    // Code.gs checks the sign-in token with Google; in the demo every call is the demo user.
    UrlFetchApp: {
      fetch: function () {
        var info = { aud: 'demo', iss: 'https://accounts.google.com', email: 'demo@example.com', email_verified: 'true', exp: String(Math.floor(Date.now() / 1000) + 3600) };
        return { getResponseCode: function () { return 200; }, getContentText: function () { return JSON.stringify(info); } };
      }
    },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: function (s) { return { text: s, setMimeType: function () { return this; } }; } }
  };

  var ready = fetch('../apps-script/Code.gs').then(function (r) {
    if (!r.ok) throw new Error('Could not load the demo engine');
    return r.text();
  }).then(function (code) {
    var names = Object.keys(stubs);
    var make = new Function(names.join(','), code + '\nreturn { doPost: doPost };');
    return make.apply(null, names.map(function (n) { return stubs[n]; }));
  });

  var realFetch = window.fetch.bind(window);
  window.fetch = function (url, opts) {
    if (url !== API) return realFetch(url, opts);
    return ready.then(function (gas) {
      var out = gas.doPost({ postData: { contents: (opts && opts.body) || '{}' } }).text;
      return new Response(out, { status: 200, headers: { 'Content-Type': 'application/json' } });
    });
  };
})();
