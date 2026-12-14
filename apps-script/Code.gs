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
        var inRoll = q.roll, ctx = lockCtx_();
        for (var rd = 1; rd <= ROUNDS; rd++) for (var i = 0; i < cnt_(rd); i++) {
          var k = rd + '-' + i;
          if (now >= rollLock_(k, ctx)) continue;              // this match has started: keep what's stored
          delete roll[k];
          var p = inRoll[k];
          if (!p || !isInt_(p.w)) continue;
          var a = actual_(rd, i, res);
          if (a[0] == null || a[1] == null || a.indexOf(p.w) < 0) continue;
          roll[k] = { w: p.w, s: validScore_(rd, p.s) ? p.s : '' };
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
      var old = getState_('results'), next = cleanResults_(q.results || {}), stamp = new Date().toISOString();
      next.a = {}; next.t = {};
      Object.keys(next.w).forEach(function (k) {
        var same = next.w[k] === old.w[k] && next.s[k] === old.s[k];
        if (same && old.a[k]) next.a[k] = 1;
        next.t[k] = (next.w[k] === old.w[k] && old.t[k]) || stamp;
      });
      setState_('results', next);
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

  syncNow: function (q) {
    admin_(q.adminKey);
    syncResults(true);
    return snapshot_(tokenId_(q.token));
  },

  // Scorer fix-up: fill a player's empty round-by-round picks for one round from their bracket, all with one set score.
  // Only matches where their bracket pick is in the real matchup; picks they made themselves are kept.
  fillRolling: function (q) {
    admin_(q.adminKey);
    var rd = Number(q.round || 1), sc = String(q.score || (WIN[rd] + '-1'));
    if (!(rd >= 1 && rd <= ROUNDS)) throw err_('Pick a round from 1 to 7.', 'VALIDATION');
    if (!validScore_(rd, sc)) throw err_('That set score is not possible in ' + (rd < 7 ? 'round ' + rd : 'the final') + '.', 'VALIDATION');
    return withLock_(function () {
      var db = players_(), r = db.rows.filter(function (x) { return x.id === q.playerId; })[0];
      if (!r) throw err_('Player not found.', 'VALIDATION');
      var pre = parse_(r.pre), roll = parse_(r.roll), res = getState_('results'), filled = 0;
      for (var i = 0; i < cnt_(rd); i++) {
        var k = rd + '-' + i, p = pre[k], a = actual_(rd, i, res);
        if (roll[k] || p == null || a[0] == null || a[1] == null || a.indexOf(p) < 0) continue;
        roll[k] = { w: p, s: sc }; filled++;
      }
      r.roll = JSON.stringify(roll); r.updated = new Date().toISOString();
      writeRow_(db, r);
      var out = snapshot_(tokenId_(q.token));
      out.filled = filled;
      return out;
    });
  },

  // Scorer fix-up: drop results typed in by hand so the feed can fill them again, then re-check those days.
  resetManual: function (q) {
    admin_(q.adminKey);
    var cleared = 0, dates = {};
    withLock_(function () {
      var res = getState_('results'), times = getState_('times');
      Object.keys(res.w).forEach(function (k) {
        if (res.a[k]) return;
        var t = times[k] || res.t[k];
        if (t) dates[Utilities.formatDate(new Date(t), 'Europe/London', 'yyyy-MM-dd')] = 1;
        delete res.w[k]; delete res.s[k]; delete res.t[k]; cleared++;
      });
      var clean = cleanResults_(res);
      clean.a = {}; clean.t = {};
      Object.keys(clean.w).forEach(function (k) { if (res.a[k]) clean.a[k] = 1; if (res.t[k]) clean.t[k] = res.t[k]; });
      setState_('results', clean);
    });
    var ds = Object.keys(dates).sort();
    if (cleared && ds.length && PropertiesService.getScriptProperties().getProperty('SPORTRADAR_KEY')) syncResults(true, ds);
    var out = snapshot_(tokenId_(q.token));
    out.cleared = cleared;
    return out;
  },

  // Scorer fix-up: fill the empty rounds of a player's bracket by a fixed rule (no hindsight):
  // the higher seed wins; two unseeded players, the one higher up the draw. Only from their own earlier picks.
  fillSeeds: function (q) {
    admin_(q.adminKey);
    return withLock_(function () {
      var db = players_(), r = db.rows.filter(function (x) { return x.id === q.playerId; })[0];
      if (!r) throw err_('Player not found.', 'VALIDATION');
      var pre = parse_(r.pre), filled = 0;
      for (var rd = 2; rd <= ROUNDS; rd++) for (var i = 0; i < cnt_(rd); i++) {
        var k = rd + '-' + i; if (pre[k] != null) continue;
        var a = pre[(rd - 1) + '-' + 2 * i], b = pre[(rd - 1) + '-' + (2 * i + 1)];
        if (a == null || b == null) continue;
        var sa = SEEDS[a] || 99, sb = SEEDS[b] || 99;
        pre[k] = sa < sb ? a : sb < sa ? b : Math.min(a, b);
        filled++;
      }
      r.pre = JSON.stringify(cleanPre_(pre)); r.updated = new Date().toISOString();
      writeRow_(db, r);
      var out = snapshot_(tokenId_(q.token));
      out.filled = filled;
      return out;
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
  var locks = locks_(), now = Date.now(), ctx = lockCtx_(), res = ctx.res;
  var preOpen = now >= lockAt_(locks, 'pre');
  var players = players_().rows.map(function (r) {
    var pre = parse_(r.pre), roll = parse_(r.roll), mine = r.id === meId;
    var out = { id: r.id, name: r.name, updated: r.updated, preN: Object.keys(pre).length, rollN: Object.keys(roll).length };
    if (mine || preOpen) { out.pre = pre; out.tb = r.tb || ''; }
    var vis = {};
    Object.keys(roll).forEach(function (k) { if (mine || now >= rollLock_(k, ctx)) vis[k] = roll[k]; });
    out.roll = vis;
    return out;
  });
  var fullLocks = {};
  Object.keys(DEFAULT_LOCKS).forEach(function (k) { fullLocks[k] = new Date(lockAt_(locks, k)).toISOString(); });
  var sync = getState_('sync');
  return { meId: meId, players: players, results: res, locks: fullLocks, times: ctx.times, live: ctx.live, sync: { on: !!PropertiesService.getScriptProperties().getProperty('SPORTRADAR_KEY'), last: sync.last || '', ok: sync.ok !== false, msg: sync.msg || '', calls: sync.calls || 0, unmatched: sync.unmatched || [] }, serverTime: new Date().toISOString() };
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
    if (key === 'results') { v.w = v.w || {}; v.s = v.s || {}; v.a = v.a || {}; v.t = v.t || {}; }
    return v;
  }
  return key === 'results' ? { w: {}, s: {}, a: {}, t: {} } : {};
}
function setState_(key, obj) {
  var sh = stateSheet_(), vals = sh.getDataRange().getValues();
  for (var j = 1; j < vals.length; j++) if (vals[j][0] === key) { sh.getRange(j + 1, 2).setNumberFormat('@').setValue(JSON.stringify(obj)); return; }
  sh.getRange(sh.getLastRow() + 1, 1, 1, 2).setNumberFormat('@').setValues([[key, JSON.stringify(obj)]]);
}
function locks_() { return getState_('locks'); }
function lockAt_(locks, key) { return new Date(locks[key] || DEFAULT_LOCKS[key]).getTime(); }

// Round-by-round picks lock match by match. With the results feed on, a match locks at its scheduled start
// (from the feed), or as soon as it is live or has a result. Until the feed knows its start time it stays
// open, but never past the next round's lock. With the feed off, every match locks with its round.
function lockCtx_() {
  return { locks: locks_(), res: getState_('results'), times: getState_('times'), live: getState_('live'),
           feed: !!PropertiesService.getScriptProperties().getProperty('SPORTRADAR_KEY') };
}
function rollLock_(k, c) {
  var r = Number(k.split('-')[0]);
  if (c.res.w[k] != null || c.live[k]) return 0;
  if (!c.feed) return lockAt_(c.locks, String(r));
  if (c.times[k]) return new Date(c.times[k]).getTime();
  return r < ROUNDS ? lockAt_(c.locks, String(r + 1)) : lockAt_(c.locks, '7') + 6 * 36e5;
}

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

/* ------------------------------------------------------ automatic results */
/*
 * Pulls finished matches from Sportradar's Darts API (official PDC data) and fills in results.
 * Setup: add a script property SPORTRADAR_KEY with your trial key, then run installSyncTrigger() once.
 * Results you type in yourself always win; the feed only fills gaps and updates its own entries.
 */

// Bracket order, same as js/app.js. Index = player id.
var PLAYERS = ["Luke Littler","Christian Kist","Maik Kuivenhoven","Adam Sevada","Joe Cullen","Tommy Morris","Scott Williams","Jeffrey de Zwaan","Chris Dobey","Cor Dekker","Ian White","Kam Weng Cheng","Kevin Doets","Dawid Herberg","Connor Scutt","Carl Wilson","James Wade","Beau Greaves","Gabriel Clemens","Mal Cuming","Cameron Menzies","Jack Drayton","Jeffrey de Graaf","David Fidler","Nathan Aspinall","Jimmy van Schie","Callan Rydz","Kaya Baysal","Rob Cross","Derek Coulson","Ricardo Pietreczko","Daniel Klose",
"Luke Humphries","Owen Bates","Bradley Brooks","Paul Krohne","William O'Connor","Lihao Wen","Ritchie Edhouse","Darius Labanauskas","Josh Rock","Adam Gawlas","James Hurrell","Charlie Manby","Jermaine Wattimena","Jesus Salate","Ricky Evans","Darryl Pilgrim","Jonny Clayton","Joe Hunt","Cristo Reyes","Archie Self","Andrew Gilding","Lok Yin Lee","Kim Huybrechts","Haruki Muramatsu","Martin Schindler","Mario Vandenbogaerde","Karel Sedlacek","David Munyua","Krzysztof Ratajski","Jim Long","Sebastian Bialecki","Christian Perez",
"Gian van Veen","Fred Krueger","Peter Wright","Henry Coates","Daryl Gurney","Andras Borbely","Mensur Suljovic","Stef Kosters","Danny Noppert","Brayden Hall","Justin Hood","Daniel Larsson","Gary Anderson","Jurjen van der Velde","Michael Smith","Brody Klinge","Ross Smith","Rusty-Jake Rodriguez","Rob Owen","David Cameron","Niels Zonneveld","Gary Mawson","Madars Razma","Paolo Nebrida","Stephen Bunting","Motomu Sakai","Lukas Wenig","Vicky Pruim","Dirk van Duijvenbode","Rudie van Staden","Raymond van Barneveld","Gemma Hayter",
"Gerwyn Price","Raymond Smith","Alan Soutar","Alexander Merkx","Niko Springer","Tom Bissell","Brendan Dolan","Ryuta Arihara","Ryan Searle","Tom Sykes","Mickey Mansell","Cam Crabtree","Luke Woodhouse","Ben Robb","Richard Veenstra","Man Lok Leung","Michael van Gerwen","Jose Marques","Keane Barry","Fallon Sherrock","Ryan Joyce","Leon Weber","Mike De Decker","Nitin Kumar","Wessel Nijman","Jamai van den Herik","Max Hopp","Greg Ritchie","Damon Heta","Anton Ostlund","Dave Chisnall","Lisa Ashton"];
// Seed numbers by player id (bracket order), for the fill-with-seeds fix-up.
var SEEDS = { 0: 1, 4: 32, 8: 16, 12: 17, 16: 8, 20: 25, 24: 9, 28: 24, 32: 4, 36: 29, 40: 13, 44: 20, 48: 5, 52: 28, 56: 12, 60: 21,
  64: 2, 68: 31, 72: 15, 76: 18, 80: 7, 84: 26, 88: 10, 92: 23, 96: 3, 100: 30, 104: 14, 108: 19, 112: 6, 116: 27, 120: 11, 124: 22 };
var SR_BASE = 'https://api.sportradar.com/darts/trial/v2/en';
var SR_CALL_CAP = 950;                       // trial allows 1,000 calls per rolling 30 days
var SYNC_FROM = '2026-12-11T00:00:00Z', SYNC_TO = '2027-01-04T06:00:00Z';

function installSyncTrigger() {
  removeSyncTrigger();
  ScriptApp.newTrigger('syncResults').timeBased().everyMinutes(30).create();
  Logger.log('Automatic results switched on: checks every 30 minutes during play.');
  syncResults(true);
  Logger.log('First check: ' + JSON.stringify(getState_('sync')));
}
function removeSyncTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'syncResults') ScriptApp.deleteTrigger(t); });
}

// Called by the trigger (no argument) or by "Check now" / installSyncTrigger (force = true).
function syncResults(force, onlyDates) {
  force = force === true || !!onlyDates;
  var props = PropertiesService.getScriptProperties(), key = props.getProperty('SPORTRADAR_KEY');
  var sync = getState_('sync');
  var done = function (ok, msg, extra) {
    var out = { last: new Date().toISOString(), ok: ok, msg: msg, calls: sync.calls || 0, unmatched: (extra && extra.unmatched) || sync.unmatched || [] };
    withLock_(function () { setState_('sync', out); });
    return out;
  };
  if (!key) return done(false, 'No Sportradar key. Add SPORTRADAR_KEY in Script properties.');
  var now = new Date();
  if (!force && (now < new Date(SYNC_FROM) || now > new Date(SYNC_TO))) return sync;
  var hour = Number(Utilities.formatDate(now, 'Europe/London', 'H')), min = Number(Utilities.formatDate(now, 'Europe/London', 'm'));
  var dates = [];
  var day = function (offset) { return Utilities.formatDate(new Date(now.getTime() + offset * 864e5), 'Europe/London', 'yyyy-MM-dd'); };
  if (onlyDates) dates = onlyDates.slice(0, 3);             // re-check specific days (scorer fix-up)
  else if (hour >= 12) dates.push(day(0));                  // afternoon and evening sessions
  else if (hour < 2) dates.push(day(-1));                                 // late finishes
  else if (hour === 10 && min < 30) dates.push(day(-1), day(0));          // morning sweep: last night, plus today's start times
  else if (force) dates.push(day(0), day(-1));
  if (!dates.length) return sync;
  if ((sync.calls || 0) + dates.length > SR_CALL_CAP) return done(false, 'Stopped to stay inside the trial limit (' + sync.calls + ' calls used). Enter results by hand.');

  var events = [];
  for (var d = 0; d < dates.length; d++) {
    sync.calls = (sync.calls || 0) + 1;
    var resp = UrlFetchApp.fetch(SR_BASE + '/schedules/' + dates[d] + '/summaries.json?api_key=' + encodeURIComponent(key), { headers: { 'x-api-key': key }, muteHttpExceptions: true });
    var code = resp.getResponseCode();
    if (code !== 200) return done(false, 'Sportradar answered ' + code + (code === 403 ? ': key invalid, trial ended or limit reached.' : '.'));
    var body = parse_(resp.getContentText());
    events = events.concat(body.summaries || []);
    if (d < dates.length - 1) Utilities.sleep(1100);        // trial allows 1 call per second
  }
  var applied = applySummaries_(events);
  var msg = applied.added ? applied.added + ' result' + (applied.added > 1 ? 's' : '') + ' added or updated.' : 'Checked. No new results.';
  return done(true, msg, { unmatched: applied.unmatched });
}

function applySummaries_(events) {
  var aliases = parse_(PropertiesService.getScriptProperties().getProperty('SR_ALIASES'));
  var unmatched = {}, evs = [], nowIso = new Date().toISOString();
  events.forEach(function (ev) {
    var se = ev.sport_event || {}, st = ev.sport_event_status || {}, ctx = se.sport_event_context || {};
    var comp = ((ctx.competition && ctx.competition.name) || '') + ' ' + ((ctx.season && ctx.season.name) || '');
    if (!/world championship/i.test(comp) || /women|youth|junior|senior|wdf|bdo/i.test(comp)) return;
    var cs = se.competitors || [], home = null, away = null;
    if (cs.length < 2) return;                                // players not decided yet
    cs.forEach(function (c) {
      var idx = findPlayer_(c.name, aliases);
      if (idx == null) unmatched[c.name] = 1;
      if (c.qualifier === 'home') home = { id: c.id, idx: idx }; else away = { id: c.id, idx: idx };
    });
    if (!home || !away || home.idx == null || away.idx == null) return;
    var hs = Number(st.home_score || 0), as = Number(st.away_score || 0);
    var fin = ['closed', 'ended'].indexOf(st.status) >= 0 && !!st.winner_id, homeWon = st.winner_id === home.id;
    evs.push({ a: home.idx, b: away.idx, start: se.start_time || '', fin: fin, live: st.status === 'live',
               hs: hs, as: as, w: homeWon ? home.idx : away.idx, s: homeWon ? hs + '-' + as : as + '-' + hs });
  });
  var added = 0;
  withLock_(function () {
    var res = getState_('results'), times = getState_('times'), live = {};
    var slot = function (m) {
      for (var r = 1; r <= ROUNDS; r++) for (var i = 0; i < cnt_(r); i++) {
        var pl = actual_(r, i, res);
        if ((pl[0] === m.a && pl[1] === m.b) || (pl[0] === m.b && pl[1] === m.a)) return { k: r + '-' + i, r: r };
      }
      return null;
    };
    for (var pass = 0; pass < ROUNDS; pass++) {             // repeat so a new R1 result can unlock its R2 match
      var changed = false;
      evs.forEach(function (m) {
        var hit = slot(m); if (!hit) return;
        var k = hit.k;
        if (m.start) times[k] = m.start;
        if (m.live && res.w[k] == null) live[k] = { h: m.a, hs: m.hs, as: m.as, at: nowIso };
        if (!m.fin) return;
        if (res.w[k] != null && !res.a[k]) return;            // typed in by hand: leave it
        var sc = validScore_(hit.r, m.s) ? m.s : '';
        if (res.w[k] !== m.w || res.s[k] !== sc) {
          res.w[k] = m.w; res.s[k] = sc; res.a[k] = 1; res.t[k] = m.start || nowIso; added++; changed = true;
        }
      });
      if (!changed) break;
    }
    var clean = cleanResults_(res);
    clean.a = {}; clean.t = {};
    Object.keys(clean.w).forEach(function (k) { if (res.a[k]) clean.a[k] = 1; if (res.t[k]) clean.t[k] = res.t[k]; delete live[k]; });
    setState_('results', clean);
    setState_('times', times);
    setState_('live', live);
  });
  return { added: added, unmatched: Object.keys(unmatched).slice(0, 20) };
}

// "Littler, Luke" -> "luke littler"; accents, apostrophes and hyphens ignored.
function normName_(s) {
  s = String(s || '');
  if (s.indexOf(',') > 0) { var parts = s.split(','); s = parts.slice(1).join(' ') + ' ' + parts[0]; }
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/['’.]/g, '').replace(/[^a-z]+/g, ' ').trim();
}
function findPlayer_(apiName, aliases) {
  if (aliases[apiName]) { var ai = PLAYERS.indexOf(aliases[apiName]); if (ai >= 0) return ai; }
  var n = normName_(apiName), sorted = n.split(' ').sort().join(' ');
  for (var i = 0; i < PLAYERS.length; i++) if (normName_(PLAYERS[i]) === n) return i;
  for (var j = 0; j < PLAYERS.length; j++) if (normName_(PLAYERS[j]).split(' ').sort().join(' ') === sorted) return j;
  var last = n.split(' ').pop(), hits = [];
  for (var k = 0; k < PLAYERS.length; k++) if (normName_(PLAYERS[k]).split(' ').pop() === last) hits.push(k);
  return hits.length === 1 ? hits[0] : null;
}
