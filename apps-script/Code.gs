/**
 * Ally Pally Predictor: Apps Script backend.
 *
 * One-off setup:
 *   1. Run setup() once from the editor. It creates the Google Sheet, the group code and the scorer key,
 *      and prints all three in the execution log.
 *   2. Deploy > New deployment > Web app. Execute as: Me. Who has access: Anyone.
 *   3. Paste the /exec URL into config.js in the GitHub repo.
 *
 * Script properties (Project Settings > Script properties): SHEET_ID, JOIN_CODE, ADMIN_KEY.
 * Change JOIN_CODE or ADMIN_KEY there any time.
 */

var ROUNDS = 7;
var WIN = [0, 3, 3, 4, 4, 5, 6, 7];
var DEFAULT_LOCKS = {
  pre: '2026-12-11T19:00:00Z',
  '1': '2026-12-11T19:00:00Z',
  '2': '2026-12-20T12:30:00Z',
  '3': '2026-12-27T12:30:00Z',
  '4': '2026-12-29T19:00:00Z',
  '5': '2027-01-01T12:30:00Z',
  '6': '2027-01-02T19:30:00Z',
  '7': '2027-01-03T20:00:00Z'
};
var PLAYER_COLS = ['id', 'name', 'pinHash', 'salt', 'token', 'pre', 'tb', 'roll', 'updated', 'created'];

/* ------------------------------------------------------------------ setup */

function setup() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('SHEET_ID');
  var ss;
  if (id) ss = SpreadsheetApp.openById(id);
  else {
    ss = SpreadsheetApp.create('Ally Pally Predictor data');
    props.setProperty('SHEET_ID', ss.getId());
  }
  ensureSheets_(ss);
  if (!props.getProperty('JOIN_CODE')) props.setProperty('JOIN_CODE', randomCode_(6));
  if (!props.getProperty('ADMIN_KEY')) props.setProperty('ADMIN_KEY', randomCode_(10));
  Logger.log('Sheet: ' + ss.getUrl());
  Logger.log('Group code (give to friends): ' + props.getProperty('JOIN_CODE'));
  Logger.log('Scorer key (keep to yourself): ' + props.getProperty('ADMIN_KEY'));
}

function ensureSheets_(ss) {
  var p = ss.getSheetByName('Players');
  if (!p) {
    p = ss.getSheets().length === 1 && ss.getSheets()[0].getLastRow() === 0 ? ss.getSheets()[0].setName('Players') : ss.insertSheet('Players');
    p.getRange(1, 1, 1, PLAYER_COLS.length).setValues([PLAYER_COLS]).setFontWeight('bold');
    p.setFrozenRows(1);
  }
  p.getRange('A:J').setNumberFormat('@');
  var st = ss.getSheetByName('State');
  if (!st) {
    st = ss.insertSheet('State');
    st.getRange(1, 1, 3, 2).setNumberFormat('@').setValues([['key', 'json'], ['results', '{"w":{},"s":{}}'], ['locks', '{}']]).setFontWeight('normal');
    st.getRange(1, 1, 1, 2).setFontWeight('bold');
  }
  st.getRange('A:B').setNumberFormat('@');
}

function randomCode_(n) {
  var chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', s = '';
  for (var i = 0; i < n; i++) s += chars.charAt(Math.floor(Math.random() * chars.length));
  return s;
}

/* --------------------------------------------------------------- web app */

function doGet() {
  return json_({ ok: true, data: { app: 'ally-pally-predictor' } });
}

function doPost(e) {
  try {
    var req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var fn = ACTIONS[req.action];
    if (!fn) throw err_('Unknown action.', 'BAD_REQUEST');
    return json_({ ok: true, data: fn(req) });
  } catch (x) {
    return json_({ ok: false, error: x.userMessage || 'Server error: ' + x.message, code: x.code || 'SERVER' });
  }
}

var ACTIONS = {
  join: function (q) {
    var props = PropertiesService.getScriptProperties();
    if (norm_(q.code) !== norm_(props.getProperty('JOIN_CODE'))) throw err_("That group code isn't right.", 'VALIDATION');
    var name = cleanName_(q.name), pin = cleanPin_(q.pin);
    return withLock_(function () {
      var db = players_();
      if (db.rows.some(function (r) { return norm_(r.name) === norm_(name); })) throw err_('That name is taken. Sign in instead, or add a surname.', 'VALIDATION');
      var salt = Utilities.getUuid(), token = Utilities.getUuid(), now = new Date().toISOString();
      var row = { id: 'p' + Utilities.getUuid().replace(/-/g, '').slice(0, 10), name: name, pinHash: hash_(salt, pin), salt: salt, token: token, pre: '{}', tb: '', roll: '{}', updated: now, created: now };
      var rng = db.sheet.getRange(db.sheet.getLastRow() + 1, 1, 1, PLAYER_COLS.length);
      rng.setNumberFormat('@').setValues([PLAYER_COLS.map(function (c) { return row[c]; })]);
      return { token: token };
    });
  },

  login: function (q) {
    var name = cleanName_(q.name), pin = String(q.pin || '');
    var cache = CacheService.getScriptCache(), ck = 'fail:' + norm_(name), fails = Number(cache.get(ck) || 0);
    if (fails >= 8) throw err_('Too many wrong PINs. Wait 10 minutes, or ask the scorer to reset it.', 'RATE');
    var r = players_().rows.filter(function (x) { return norm_(x.name) === norm_(name); })[0];
    if (!r || hash_(r.salt, pin) !== r.pinHash) {
      cache.put(ck, String(fails + 1), 600);
      throw err_("Name or PIN doesn't match.", 'VALIDATION');
    }
    cache.remove(ck);
    return { token: r.token };
  },

  load: function (q) {
    return snapshot_(auth_(q.token).id);
  },

  save: function (q) {
    var meId = auth_(q.token).id;
    return withLock_(function () {
      var db = players_(), r = db.rows.filter(function (x) { return x.id === meId; })[0];
      if (!r) throw err_('Your account was removed. Join again.', 'AUTH');
      var res = getState_('results'), locks = locks_(), now = Date.now();
      var pre = parse_(r.pre), roll = parse_(r.roll), tb = r.tb || '';
      if (now < lockAt_(locks, 'pre')) {
        if (q.pre) pre = cleanPre_(q.pre);
        if ('tb' in q) tb = validScore_(7, q.tb) ? q.tb : '';
      }
      if (q.roll) {
        var inRoll = q.roll;
        for (var rd = 1; rd <= ROUNDS; rd++) {
          if (now >= lockAt_(locks, String(rd))) continue; // locked: keep what's stored
          Object.keys(roll).forEach(function (k) { if (k.split('-')[0] === String(rd)) delete roll[k]; });
          for (var i = 0; i < cnt_(rd); i++) {
            var k = rd + '-' + i, p = inRoll[k];
            if (!p || !isInt_(p.w)) continue;
            var a = actual_(rd, i, res);
            if (a[0] == null || a[1] == null || a.indexOf(p.w) < 0) continue;
            roll[k] = { w: p.w, s: validScore_(rd, p.s) ? p.s : '' };
          }
        }
      }
      if ('name' in q && q.name) {
        var nn = cleanName_(q.name);
        if (db.rows.some(function (x) { return x.id !== meId && norm_(x.name) === norm_(nn); })) throw err_('Someone already uses that name.', 'VALIDATION');
        r.name = nn;
      }
      r.pre = JSON.stringify(pre); r.roll = JSON.stringify(roll); r.tb = tb; r.updated = new Date().toISOString();
      writeRow_(db, r);
      return snapshot_(meId);
    });
  },

  admin: function (q) {
    admin_(q.adminKey);
    return { ok: true };
  },

  setResults: function (q) {
    admin_(q.adminKey);
    return withLock_(function () {
      setState_('results', cleanResults_(q.results || {}));
      return snapshot_(tokenId_(q.token));
    });
  },

  setLocks: function (q) {
    admin_(q.adminKey);
    var out = {};
    Object.keys(DEFAULT_LOCKS).forEach(function (k) {
      var v = q.locks && q.locks[k];
      if (v && !isNaN(new Date(v).getTime())) out[k] = new Date(v).toISOString();
    });
    if (out['1']) out.pre = out['1'];
    return withLock_(function () { setState_('locks', out); return snapshot_(tokenId_(q.token)); });
  },

  resetPin: function (q) {
    admin_(q.adminKey);
    var pin = cleanPin_(q.pin);
    return withLock_(function () {
      var db = players_(), r = db.rows.filter(function (x) { return x.id === q.playerId; })[0];
      if (!r) throw err_('Player not found.', 'VALIDATION');
      r.salt = Utilities.getUuid(); r.pinHash = hash_(r.salt, pin); r.token = Utilities.getUuid();
      writeRow_(db, r);
      return { ok: true };
    });
  },

  removePlayer: function (q) {
    admin_(q.adminKey);
    return withLock_(function () {
      var db = players_(), r = db.rows.filter(function (x) { return x.id === q.playerId; })[0];
      if (r) db.sheet.deleteRow(r._row);
      return snapshot_(tokenId_(q.token));
    });
  }
};

/* ------------------------------------------------------------- snapshot */

// Everything the app needs. Other people's picks are only sent once the relevant lock has passed.
function snapshot_(meId) {
  var locks = locks_(), now = Date.now(), res = getState_('results');
  var preOpen = now >= lockAt_(locks, 'pre');
  var players = players_().rows.map(function (r) {
    var pre = parse_(r.pre), roll = parse_(r.roll), mine = r.id === meId;
    var out = { id: r.id, name: r.name, updated: r.updated, preN: Object.keys(pre).length, rollN: Object.keys(roll).length };
    if (mine || preOpen) { out.pre = pre; out.tb = r.tb || ''; }
    var vis = {};
    Object.keys(roll).forEach(function (k) { if (mine || now >= lockAt_(locks, k.split('-')[0])) vis[k] = roll[k]; });
    out.roll = vis;
    return out;
  });
  var fullLocks = {};
  Object.keys(DEFAULT_LOCKS).forEach(function (k) { fullLocks[k] = new Date(lockAt_(locks, k)).toISOString(); });
  return { meId: meId, players: players, results: res, locks: fullLocks, serverTime: new Date().toISOString() };
}

/* -------------------------------------------------------------- bracket */

function cnt_(r) { return 64 >> (r - 1); }
function isInt_(v) { return typeof v === 'number' && v % 1 === 0 && v >= 0 && v < 128; }
function actual_(r, i, res) {
  return r === 1 ? [2 * i, 2 * i + 1] : [res.w[(r - 1) + '-' + 2 * i], res.w[(r - 1) + '-' + (2 * i + 1)]];
}
function validScore_(r, s) {
  var m = /^(\d+)-(\d+)$/.exec(String(s || ''));
  return !!m && Number(m[1]) === WIN[r] && Number(m[2]) < WIN[r];
}
function cleanPre_(pre) {
  var out = {};
  for (var r = 1; r <= ROUNDS; r++) for (var i = 0; i < cnt_(r); i++) {
    var k = r + '-' + i, v = pre[k];
    if (!isInt_(v)) continue;
    var pl = r === 1 ? [2 * i, 2 * i + 1] : [out[(r - 1) + '-' + 2 * i], out[(r - 1) + '-' + (2 * i + 1)]];
    if (pl.indexOf(v) >= 0) out[k] = v;
  }
  return out;
}
function cleanResults_(inp) {
  var out = { w: {}, s: {} }, w = inp.w || {}, s = inp.s || {};
  for (var r = 1; r <= ROUNDS; r++) for (var i = 0; i < cnt_(r); i++) {
    var k = r + '-' + i, v = w[k];
    if (!isInt_(v)) continue;
    var a = actual_(r, i, out);
    if (a[0] == null || a[1] == null || a.indexOf(v) < 0) continue;
    out.w[k] = v;
    out.s[k] = validScore_(r, s[k]) ? s[k] : '';
  }
  return out;
}

/* --------------------------------------------------------------- storage */

function ss_() {
  var id = PropertiesService.getScriptProperties().getProperty('SHEET_ID');
  if (!id) throw err_('The backend is not set up yet. Run setup() in Apps Script.', 'SETUP');
  return SpreadsheetApp.openById(id);
}
function players_() {
  var sheet = ss_().getSheetByName('Players');
  var vals = sheet.getDataRange().getValues(), head = vals[0], rows = [];
  for (var j = 1; j < vals.length; j++) {
    if (!vals[j][0]) continue;
    var o = { _row: j + 1 };
    head.forEach(function (h, c) { o[h] = vals[j][c] instanceof Date ? vals[j][c].toISOString() : String(vals[j][c]); });
    rows.push(o);
  }
  return { sheet: sheet, head: head, rows: rows };
}
function writeRow_(db, r) {
  db.sheet.getRange(r._row, 1, 1, db.head.length).setValues([db.head.map(function (h) { return r[h] == null ? '' : r[h]; })]);
}
function stateSheet_() { return ss_().getSheetByName('State'); }
function getState_(key) {
  var vals = stateSheet_().getDataRange().getValues();
  for (var j = 1; j < vals.length; j++) if (vals[j][0] === key) {
    var v = parse_(vals[j][1]);
    if (key === 'results') { v.w = v.w || {}; v.s = v.s || {}; }
    return v;
  }
  return key === 'results' ? { w: {}, s: {} } : {};
}
function setState_(key, obj) {
  var sh = stateSheet_(), vals = sh.getDataRange().getValues();
  for (var j = 1; j < vals.length; j++) if (vals[j][0] === key) { sh.getRange(j + 1, 2).setNumberFormat('@').setValue(JSON.stringify(obj)); return; }
  sh.getRange(sh.getLastRow() + 1, 1, 1, 2).setNumberFormat('@').setValues([[key, JSON.stringify(obj)]]);
}
function locks_() { return getState_('locks'); }
function lockAt_(locks, key) { return new Date(locks[key] || DEFAULT_LOCKS[key]).getTime(); }

/* --------------------------------------------------------------- helpers */

function auth_(token) {
  if (!token) throw err_('Sign in first.', 'AUTH');
  var r = players_().rows.filter(function (x) { return x.token === token; })[0];
  if (!r) throw err_('You were signed out. Sign in again.', 'AUTH');
  return r;
}
function tokenId_(token) {
  if (!token) return null;
  var r = players_().rows.filter(function (x) { return x.token === token; })[0];
  return r ? r.id : null;
}
function admin_(key) {
  var real = PropertiesService.getScriptProperties().getProperty('ADMIN_KEY');
  if (!real || String(key || '') !== real) throw err_("That scorer key isn't right.", 'ADMIN');
}
function withLock_(fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) throw err_('Busy right now. Try again in a few seconds.', 'BUSY');
  try { return fn(); } finally { lock.releaseLock(); }
}
function hash_(salt, pin) {
  var b = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, salt + ':' + pin, Utilities.Charset.UTF_8);
  return b.map(function (x) { return ((x + 256) % 256).toString(16).padStart(2, '0'); }).join('');
}
function cleanName_(n) {
  var s = String(n || '').replace(/\s+/g, ' ').trim();
  if (!s || s.length > 24) throw err_('Names need 1 to 24 characters.', 'VALIDATION');
  return s;
}
function cleanPin_(p) {
  var s = String(p || '');
  if (!/^\d{4}$/.test(s)) throw err_('PINs are 4 digits.', 'VALIDATION');
  return s;
}
function norm_(s) { return String(s || '').trim().toLowerCase(); }
function parse_(s) { try { return JSON.parse(s || '{}') || {}; } catch (e) { return {}; } }
function err_(msg, code) { var e = new Error(msg); e.userMessage = msg; e.code = code; return e; }
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
