/* Ally Pally Predictor: draw, scoring, API client and views. */
(function () {
'use strict';

/* ------------------------------------------------------------ the draw */
// Bracket order as drawn on 30 Nov 2026. "seed|player A|player B". Winners of matches 1+2 meet in Round 2, and so on.
const DRAW = ["1|Luke Littler|Christian Kist","|Maik Kuivenhoven|Adam Sevada","32|Joe Cullen|Tommy Morris","|Scott Williams|Jeffrey de Zwaan","16|Chris Dobey|Cor Dekker","|Ian White|Kam Weng Cheng","17|Kevin Doets|Dawid Herberg","|Connor Scutt|Carl Wilson","8|James Wade|Beau Greaves","|Gabriel Clemens|Mal Cuming","25|Cameron Menzies|Jack Drayton","|Jeffrey de Graaf|David Fidler","9|Nathan Aspinall|Jimmy van Schie","|Callan Rydz|Kaya Baysal","24|Rob Cross|Derek Coulson","|Ricardo Pietreczko|Daniel Klose",
"4|Luke Humphries|Owen Bates","|Bradley Brooks|Paul Krohne","29|William O'Connor|Lihao Wen","|Ritchie Edhouse|Darius Labanauskas","13|Josh Rock|Adam Gawlas","|James Hurrell|Charlie Manby","20|Jermaine Wattimena|Jesus Salate","|Ricky Evans|Darryl Pilgrim","5|Jonny Clayton|Joe Hunt","|Cristo Reyes|Archie Self","28|Andrew Gilding|Lok Yin Lee","|Kim Huybrechts|Haruki Muramatsu","12|Martin Schindler|Mario Vandenbogaerde","|Karel Sedlacek|David Munyua","21|Krzysztof Ratajski|Jim Long","|Sebastian Bialecki|Christian Perez",
"2|Gian van Veen|Fred Krueger","|Peter Wright|Henry Coates","31|Daryl Gurney|Andras Borbely","|Mensur Suljovic|Stef Kosters","15|Danny Noppert|Brayden Hall","|Justin Hood|Daniel Larsson","18|Gary Anderson|Jurjen van der Velde","|Michael Smith|Brody Klinge","7|Ross Smith|Rusty-Jake Rodriguez","|Rob Owen|David Cameron","26|Niels Zonneveld|Gary Mawson","|Madars Razma|Paolo Nebrida","10|Stephen Bunting|Motomu Sakai","|Lukas Wenig|Vicky Pruim","23|Dirk van Duijvenbode|Rudie van Staden","|Raymond van Barneveld|Gemma Hayter",
"3|Gerwyn Price|Raymond Smith","|Alan Soutar|Alexander Merkx","30|Niko Springer|Tom Bissell","|Brendan Dolan|Ryuta Arihara","14|Ryan Searle|Tom Sykes","|Mickey Mansell|Cam Crabtree","19|Luke Woodhouse|Ben Robb","|Richard Veenstra|Man Lok Leung","6|Michael van Gerwen|Jose Marques","|Keane Barry|Fallon Sherrock","27|Ryan Joyce|Leon Weber","|Mike De Decker|Nitin Kumar","11|Wessel Nijman|Jamai van den Herik","|Max Hopp|Greg Ritchie","22|Damon Heta|Anton Ostlund","|Dave Chisnall|Lisa Ashton"];
const P = [], SEED = {};
DRAW.forEach((s, i) => { const [sd, a, b] = s.split('|'); P.push(a, b); if (sd) SEED[2 * i] = +sd; });
const RN = ['', 'Round 1', 'Round 2', 'Round 3', 'Round 4', 'Quarter-finals', 'Semi-finals', 'Final'];
const RS = ['', 'R1', 'R2', 'R3', 'R4', 'QF', 'SF', 'Final'];
const WIN = [0, 3, 3, 4, 4, 5, 6, 7], PTS = [0, 1, 2, 3, 5, 8, 13, 21], BON = [0, 1, 1, 2, 2, 3, 5, 8];
const DEF_LOCKS = { pre: '2026-12-11T19:00:00Z', 1: '2026-12-11T19:00:00Z', 2: '2026-12-20T12:30:00Z', 3: '2026-12-27T12:30:00Z', 4: '2026-12-29T19:00:00Z', 5: '2027-01-01T12:30:00Z', 6: '2027-01-02T19:30:00Z', 7: '2027-01-03T20:00:00Z' };
const CNT = r => 64 >> (r - 1), K = (r, i) => r + '-' + i;
const clone = o => JSON.parse(JSON.stringify(o || {}));
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const scoreOpts = r => { const w = WIN[r], o = []; for (let l = 0; l < w; l++) o.push(w + '-' + l); return o; };
const fmt = ms => new Date(ms).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const $ = id => document.getElementById(id);

/* --------------------------------------------------------------- state */
const CFG = window.PREDICTOR_CONFIG || {};
const LIVE = !!CFG.apiUrl;
const LS = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
  del(k) { try { localStorage.removeItem(k); } catch (e) {} }
};
const S = { token: LS.get('app.token', ''), adminKey: LS.get('app.admin', ''), meId: null, players: [], results: { w: {}, s: {}, a: {}, t: {} }, times: {}, live: {}, sync: {}, locks: {}, loaded: false, error: '', skew: 0 };
let mine = { name: '', pre: {}, roll: {}, tb: '' };
let saveState = '';
const view = { player: null, pq: '', tab: 'picks', mode: 'pre', round: 1, tmode: 'all', viewing: null, auth: 'join', resetFor: null };

const now = () => Date.now() + S.skew;
const lockAt = key => new Date(S.locks[key] || DEF_LOCKS[key]).getTime();
const isLocked = key => now() >= lockAt(key);
// Round-by-round picks lock match by match (mirrors rollLock_ in Code.gs).
function rollLock(k) {
  const r = +k.split('-')[0];
  if (S.results.w[k] != null || S.live[k]) return 0;
  if (!(S.sync && S.sync.on)) return lockAt(r);
  if (S.times[k]) return new Date(S.times[k]).getTime();
  return r < 7 ? lockAt(r + 1) : lockAt(7) + 6 * 36e5;
}
const rollLocked = k => now() >= rollLock(k);
const fmtShort = ms => fmt(ms);
const fmtTime = ms => new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const isAdmin = () => !!S.adminKey;

/* ------------------------------------------------------------- bracket */
const actual = (r, i, res = S.results) => r === 1 ? [2 * i, 2 * i + 1] : [res.w[K(r - 1, 2 * i)], res.w[K(r - 1, 2 * i + 1)]];
const predicted = (e, r, i) => r === 1 ? [2 * i, 2 * i + 1] : [e.pre[K(r - 1, 2 * i)], e.pre[K(r - 1, 2 * i + 1)]];
function validatePre(e) { for (let r = 1; r <= 7; r++) for (let i = 0; i < CNT(r); i++) { const k = K(r, i), v = e.pre[k]; if (v != null && !predicted(e, r, i).includes(v)) delete e.pre[k]; } }
function validateRes(res) { for (let r = 1; r <= 7; r++) for (let i = 0; i < CNT(r); i++) { const k = K(r, i), v = res.w[k]; if (v != null && !actual(r, i, res).includes(v)) { delete res.w[k]; delete res.s[k]; } } }
function deadSet(res = S.results) { const d = new Set(); for (let r = 1; r <= 7; r++) for (let i = 0; i < CNT(r); i++) { const w = res.w[K(r, i)]; if (w == null) continue; actual(r, i, res).forEach(p => { if (p != null && p !== w) d.add(p); }); } return d; }
const norm = e => Object.assign({ name: '', pre: {}, roll: {}, tb: '' }, e || {}, { pre: (e && e.pre) || {}, roll: (e && e.roll) || {} });
const entryOf = id => id === S.meId ? mine : norm(S.players.find(p => p.id === id));
const nameOf = id => (entryOf(id).name || '').trim() || 'Someone';

function score(e, dead, res = S.results) {
  const o = { pre: 0, preC: 0, left: 0, tb: false, roll: 0, rollC: 0, ex: 0 };
  for (let r = 1; r <= 7; r++) for (let i = 0; i < CNT(r); i++) {
    const k = K(r, i), v = e.pre[k]; if (v == null) continue; const w = res.w[k];
    if (w != null) { if (v === w) { o.pre += PTS[r]; o.preC++; } } else if (!dead.has(v)) o.left += PTS[r];
  }
  o.tb = !!(e.tb && res.s['7-0'] && e.tb === res.s['7-0']);
  for (const k in e.roll) {
    const [r, i] = k.split('-').map(Number), p = e.roll[k], w = res.w[k];
    if (w == null || !p || !actual(r, i, res).includes(p.w)) continue;
    if (p.w === w) { o.roll += PTS[r]; o.rollC++; if (p.s && p.s === res.s[k]) { o.roll += BON[r]; o.ex++; } }
  }
  o.total = o.pre + o.roll; return o;
}

/* ----------------------------------------------------------------- API */
async function api(action, params) {
  if (!LIVE) return demo(action, params || {});
  const ctrl = new AbortController(), t = setTimeout(() => ctrl.abort(), 30000);
  let res;
  try {
    res = await fetch(CFG.apiUrl, {
      method: 'POST', redirect: 'follow',
      // text/plain keeps this a "simple" request so the browser skips the CORS preflight Apps Script can't answer
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(Object.assign({ action }, S.token ? { token: S.token } : {}, params || {})),
      signal: ctrl.signal
    });
  } catch (e) {
    throw Object.assign(new Error(e.name === 'AbortError' ? 'The server took too long. Try again.' : "Can't reach the server. Check your connection."), { code: 'NETWORK' });
  } finally { clearTimeout(t); }
  let body;
  try { body = await res.json(); } catch (e) { throw Object.assign(new Error('Unexpected reply from the server. Check the web app is deployed with access set to Anyone.'), { code: 'BAD' }); }
  if (!body.ok) {
    if (body.code === 'AUTH') signOut();
    throw Object.assign(new Error(body.error || 'Something went wrong.'), { code: body.code });
  }
  return body.data;
}

// Demo mode: one player, saved in this browser, same rules as the server.
function demo(action, q) {
  const d = LS.get('app.demo', { name: 'You', pre: {}, tb: '', roll: {}, results: { w: {}, s: {} }, locks: {} });
  const snap = () => ({ meId: 'me', players: [{ id: 'me', name: d.name, pre: d.pre, tb: d.tb, roll: d.roll }], results: d.results, locks: Object.assign({}, DEF_LOCKS, d.locks), serverTime: new Date().toISOString() });
  if (action === 'save') {
    if (Date.now() < lockAt('pre')) { if (q.pre) d.pre = q.pre; if ('tb' in q) d.tb = q.tb; }
    if (q.roll) d.roll = q.roll;
    if (q.name) d.name = q.name;
  } else if (action === 'setResults') d.results = q.results;
  else if (action === 'setLocks') { d.locks = q.locks; if (q.locks[1]) d.locks.pre = q.locks[1]; }
  LS.set('app.demo', d);
  return Promise.resolve(action === 'admin' ? { ok: true } : snap());
}

function apply(data) {
  S.meId = data.meId; S.players = data.players || []; S.locks = data.locks || {};
  const R = data.results || {};
  S.results = { w: R.w || {}, s: R.s || {}, a: R.a || {}, t: R.t || {} };
  S.times = data.times || {}; S.live = data.live || {};
  S.sync = data.sync || {};
  if (data.serverTime) S.skew = new Date(data.serverTime).getTime() - Date.now();
  if (!meSave.dirty) mine = clone(norm(S.players.find(p => p.id === S.meId)));
  S.loaded = true; S.error = '';
}

/* ---------------------------------------------------------------- saving */
function saver(send, label) {
  let t = null, busy = false, ver = 0, saved = 0;
  async function run() {
    if (busy || ver === saved) return;
    busy = true; const v = ver;
    try {
      const data = await send();
      saved = v;
      if (ver === saved) { apply(data); setSave('Saved'); softRender(); }
    } catch (e) { saved = ver; setSave(e.message); if (label === 'results') refresh(); }
    busy = false;
    if (ver !== saved) { clearTimeout(t); t = setTimeout(run, 400); }
  }
  return { get dirty() { return ver !== saved || busy; }, touch() { ver++; setSave('Saving…'); clearTimeout(t); t = setTimeout(run, 700); }, flush() { clearTimeout(t); return run(); } };
}
function setSave(s) { saveState = s; const el = $('ss'); if (el) el.textContent = s; }
const meSave = saver(() => api('save', { pre: mine.pre, tb: mine.tb, roll: mine.roll, name: (mine.name || '').trim() || undefined }), 'me');
const resSave = saver(() => api('setResults', { adminKey: S.adminKey, results: { w: S.results.w, s: S.results.s } }), 'results');

async function refresh() {
  if ((LIVE && !S.token) || meSave.dirty || resSave.dirty) return;
  try { apply(await api('load')); } catch (e) { S.error = e.message; }
  softRender();
}
function softRender() { const a = document.activeElement; if (!a || !['nick', 'np'].includes(a.id)) render(); }
function signOut() { S.token = ''; S.meId = null; S.players = []; S.loaded = false; LS.del('app.token'); render(); }

/* ----------------------------------------------------------------- views */
const DART = '<svg class="dart" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 21l9-9" stroke="#f1f7f2" stroke-width="2" stroke-linecap="round"/><path d="M12 12l3.2-3.2" stroke="#f0283f" stroke-width="3.4" stroke-linecap="round"/><path d="M15.5 8.5l2.2-2.2M17 4l3 3M16 3.5l4.5 4.5" stroke="#f5c04a" stroke-width="1.6" stroke-linecap="round"/></svg>';
const CUP = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8 20h8"/></svg>';

function rail(e, mode) {
  let h = '<div class="rail">';
  for (let r = 1; r <= 7; r++) {
    let n = 0, t = CNT(r);
    for (let i = 0; i < CNT(r); i++) {
      const k = K(r, i);
      if (mode === 'pre') { if (e.pre[k] != null) n++; } else if (mode === 'roll') { if (e.roll[k]) n++; } else if (S.results.w[k] != null) n++;
    }
    if (mode === 'roll') { t = 0; for (let i = 0; i < CNT(r); i++) { const a = actual(r, i); if (a[0] != null && a[1] != null) t++; } }
    const pc = t ? Math.round(n / t * 100) : 0;
    h += `<button data-act="round" data-v="${r}" class="${view.round === r ? 'on' : ''} ${t && n === t ? 'full' : ''}" aria-label="${RN[r]}, ${n} of ${t}"><span class="ring" style="--p:${pc}"><i>${t ? n : '–'}</i></span><b>${RS[r]}</b></button>`;
  }
  return h + '</div>';
}
// How the group picked one match. kind 'pre' = bracket entry, 'roll' = round by round. Only once picks are visible.
function backing(k, kind) {
  if (kind === 'pre' ? !isLocked('pre') : !rollLocked(k)) return null;
  const c = {}; let total = 0;
  S.players.forEach(pl => { const e = entryOf(pl.id), v = kind === 'pre' ? e.pre[k] : (e.roll[k] || {}).w; if (v != null) { c[v] = (c[v] || 0) + 1; total++; } });
  return total >= 2 ? { c, total } : null;
}
function card(r, i, pl, o) {
  const k = K(r, i), w = S.results.w[k], s = S.results.s[k], acts = actual(r, i);
  const [ws, ls] = (s || '').split('-');
  const lv = w == null && S.live[k] ? S.live[k] : null;
  const back = o.backing ? backing(k, o.backing) : null;
  let head;
  if (w != null) {
    const shock = back && back.total >= 3 && (back.c[w] || 0) / back.total <= 0.34;
    head = shock ? `<span class="shock">Shock result: ${back.c[w] || 0} of ${back.total} backed it</span>` : `<span>${S.results.a && S.results.a[k] ? '<span class="feed">Result from live feed</span>' : 'Result'}</span>`;
  } else if (lv) head = `<span class="livep"><i></i>Live, updated ${fmtTime(new Date(lv.at).getTime())}</span>`;
  else head = `<span>${o.hint || ''}</span>`;
  let rows = pl.map(p => {
    if (p == null) return '<div class="pl tbd"><span class="sd"></span><span class="nm">To be decided</span></div>';
    const inMatch = acts.includes(p), lost = w != null && p !== w && inMatch, out = o.dead && o.dead.has(p) && !lost && p !== w;
    const cls = ['pl']; if (o.pick === p) cls.push('on'); if (w != null && p === w) cls.push('won'); if (lost) cls.push('lost'); if (out) cls.push('out');
    if (view.flash === k + ':' + p) cls.push('hit');
    let tail = '';
    if (w != null && s && inMatch) tail += `<span class="sets">${p === w ? ws : ls}</span>`;
    else if (lv && inMatch) tail += `<span class="sets live">${p === lv.h ? lv.hs : lv.as}</span>`;
    return `<button class="${cls.join(' ')}" data-act="${o.act}" data-r="${r}" data-i="${i}" data-p="${p}" ${o.dis ? 'disabled' : ''}>${DART}<span class="sd">${SEED[p] || ''}</span><span class="nmw"><span class="nm">${esc(P[p])}</span>${back ? `<span class="cnt">${back.c[p] || 0} of ${back.total} ${o.backing === 'pre' ? 'backed' : 'picked'}</span>` : ''}</span>${tail}</button>`;
  }).join('');
  if (o.scores && o.pick != null) {
    if (o.dis) rows += o.score ? `<div class="sc"><span>${o.label}</span><b class="chip on" style="display:grid;place-items:center">${esc(o.score)}</b></div>` : '';
    else rows += `<div class="sc"><span>${o.label}</span>${scoreOpts(r).map(x => `<button class="chip ${o.score === x ? 'on' : ''}" data-act="${o.sact}" data-r="${r}" data-i="${i}" data-s="${x}">${x}</button>`).join('')}</div>`;
  }
  // points go in the header, so the set scores in the rows stay lined up
  let badge = '';
  if (o.mark && o.pick != null) {
    if (w != null) { const n = PTS[r] + (o.score && o.score === s ? BON[r] : 0); badge = o.pick === w ? `<span class="pts ok">+${n} pt${n === 1 ? '' : 's'}</span>` : '<span class="pts no">0 pts</span>'; }
    else if (o.dead && o.dead.has(o.pick)) badge = '<span class="pts no">Pick out</span>';
  }
  return `<div class="m" id="m-${k}"><div class="mh">${head}<span class="mr">${badge || o.right || ''}</span></div>${rows}</div>`;
}
function grid(r, fn) {
  let h = '<div class="ml">'; const per = CNT(r) / 4;
  for (let i = 0; i < CNT(r); i++) { if (r <= 4 && i % per === 0) h += `<div class="qh">Quarter ${i / per + 1}</div>`; h += fn(i); }
  return h + '</div>';
}

function authView() {
  const j = view.auth === 'join';
  return `<div class="auth"><div class="seg"><button data-act="auth" data-v="join" class="${j ? 'on' : ''}"><b>Join</b><small>First time here</small></button><button data-act="auth" data-v="login" class="${j ? '' : 'on'}"><b>Sign in</b><small>On a new phone</small></button></div>
  ${S.error ? `<div class="note err">${esc(S.error)}</div>` : ''}
  <form id="authf">${j ? '<label class="fld"><span>Group code</span><input name="code" autocomplete="off" autocapitalize="characters" required></label>' : ''}
  <label class="fld"><span>Your name</span><input name="name" maxlength="24" autocomplete="nickname" required></label>
  <label class="fld"><span>4-digit PIN${j ? ', for signing in on another phone' : ''}</span><input name="pin" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" autocomplete="${j ? 'new-password' : 'current-password'}" required></label>
  <button class="btn pri" type="submit">${j ? 'Join the game' : 'Sign in'}</button></form>
  <p class="sub" style="margin-top:14px">${j ? 'The group code comes from whoever sent you the link.' : 'Forgotten your PIN? The scorer can reset it.'}</p></div>`;
}

/* ---------- shared helpers for order of play and picks ---------- */
const dayKeyOf = ms => new Date(ms).toLocaleDateString('en-CA', { timeZone: 'Europe/London' });
const todayKey = () => dayKeyOf(now());
const startOf = k => S.times[k] ? new Date(S.times[k]).getTime() : (S.results.t[k] ? new Date(S.results.t[k]).getTime() : null);
function dayLabel(d, long) {
  const s = new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', long ? { weekday: 'long', day: 'numeric', month: 'long' } : { weekday: 'short', day: 'numeric' });
  return d === todayKey() ? (long ? 'Today, ' + s : 'Today') : s;
}
const surname = p => P[p].split(' ').slice(1).join(' ') || P[p];
// every match whose two players are known
function knownKeys(r) {
  const out = [];
  for (let rr = r || 1; rr <= (r || 7); rr++) for (let i = 0; i < CNT(rr); i++) { const a = actual(rr, i); if (a[0] != null && a[1] != null) out.push(K(rr, i)); }
  return out;
}
const byStart = (a, b) => (startOf(a) ?? 9e15) - (startOf(b) ?? 9e15);
// what one person picked for match k, and what it earned once there's a result
function pickInfo(e, k) {
  const [r, i] = k.split('-').map(Number), w = S.results.w[k], s = S.results.s[k], acts = actual(r, i);
  const rp = e.roll[k] && acts.includes(e.roll[k].w) ? e.roll[k] : null;
  const o = { b: e.pre[k], bIn: acts.includes(e.pre[k]), r: rp, bPts: null, rPts: null };
  if (w != null) {
    if (o.b != null) o.bPts = o.b === w ? PTS[r] : 0;
    if (rp) o.rPts = rp.w === w ? PTS[r] + (rp.s && rp.s === s ? BON[r] : 0) : 0;
  }
  return o;
}
// things the signed-in player still needs to do
function todo() {
  const out = [];
  if (!isLocked('pre')) {
    const n = Object.keys(mine.pre).length;
    let fr = 7; for (let r = 1; r <= 7; r++) { let c = 0; for (let i = 0; i < CNT(r); i++) if (mine.pre[K(r, i)] != null) c++; if (c < CNT(r)) { fr = r; break; } }
    if (n < 127) out.push({ msg: `<b>Your bracket isn't finished:</b> ${n} of 127 matches picked, all the way to the final. It locks ${fmt(lockAt('pre'))}.`, mode: 'pre', r: fr, btn: 'Carry on picking' });
    else if (!mine.tb) out.push({ msg: '<b>One more thing:</b> pick the set score of the final as your tie-break.', mode: 'pre', r: 7, btn: 'Pick it' });
  }
  const open = knownKeys().filter(k => !rollLocked(k) && !mine.roll[k]).sort(byStart);
  if (open.length) {
    const f = open[0], fs = S.times[f] ? new Date(S.times[f]).getTime() : null;
    out.push({ msg: `<b>${open.length} round-by-round match${open.length > 1 ? 'es' : ''} to pick.</b> ${fs ? 'The next one starts ' + fmt(fs) + '.' : 'Pick them before they start.'}`, mode: 'roll', r: +f.split('-')[0], k: f, btn: 'Pick now' });
  }
  const noScore = knownKeys().filter(k => !rollLocked(k) && mine.roll[k] && !mine.roll[k].s).sort(byStart);
  if (noScore.length) out.push({ msg: `${noScore.length} round-by-round pick${noScore.length > 1 ? 's have' : ' has'} no set score yet. The exact score earns bonus points.`, mode: 'roll', r: +noScore[0].split('-')[0], k: noScore[0], btn: 'Add scores' });
  return out;
}
// tab badge: open matches with a known start time (all open ones if the feed is off)
const openToPick = () => knownKeys().filter(k => !rollLocked(k) && !mine.roll[k] && (!(S.sync && S.sync.on) || S.times[k])).length;

function bracketRace() {
  const dead = deadSet();
  const rows = S.players.map(p => {
    const e = entryOf(p.id), s = score(e, dead); let alive = 0;
    for (const k in e.pre) if (S.results.w[k] == null && !dead.has(e.pre[k])) alive++;
    return { id: p.id, name: nameOf(p.id), s, alive, champ: e.pre['7-0'] };
  }).sort((a, b) => b.s.pre - a.s.pre || (b.s.pre + b.s.left) - (a.s.pre + a.s.left) || a.name.localeCompare(b.name));
  let h = `<section class="race"><h3>Bracket race</h3><p class="sub">Points so far, picks still alive, and the most each bracket can still score. Tap a name to see their whole bracket.</p><div class="scroll"><table class="tbl race-t"><thead><tr><th>Name</th><th class="n">Pts</th><th class="n">Alive</th><th class="n">Max</th><th>Champion</th></tr></thead><tbody>`;
  rows.forEach(x => {
    const ch = x.champ == null ? '<span class="muted">None</span>' : `<span class="${dead.has(x.champ) ? 'gone' : 'ok'}">${esc(surname(x.champ))}</span>`;
    h += `<tr data-act="tree" data-id="${esc(x.id)}"${x.id === S.meId ? ' class="me"' : ''}><td><span class="tlink">${esc(x.name)}</span></td><td class="n big">${x.s.pre}</td><td class="n">${x.alive}</td><td class="n">${x.s.pre + x.s.left}</td><td>${ch}</td></tr>`;
  });
  return h + '</tbody></table></div></section>';
}

function picksView() {
  const vid = view.viewing, e = vid ? entryOf(vid) : mine, m = view.mode, r = view.round;
  let h = '';
  if (!LIVE) h += '<div class="note">Demo mode: picks save in this browser only. Add the Apps Script URL to config.js to play for real.</div>';
  if (S.error) h += `<div class="note err">${esc(S.error)}</div>`;
  if (vid) h += `<div class="note row"><span>Viewing <b>${esc(nameOf(vid))}</b>'s picks</span><button class="btn" data-act="back">Back to mine</button></div>`;
  else {
    if (!LS.get('app.intro', 0)) h += `<div class="intro"><h3>You have two entries</h3><p><b>Before it starts:</b> pick every match of the whole tournament, Round 1 to the final, before the first dart.</p><p><b>Round by round:</b> pick the real matches again, with a set score, as each round's players are known. Each match locks when it starts.</p><button class="btn" data-act="intro">Got it</button></div>`;
    todo().forEach(t => { h += `<div class="todo"><p>${t.msg}</p><button class="btn pri" data-act="todo" data-mode="${t.mode}" data-r="${t.r}" data-k="${t.k || ''}">${t.btn}</button></div>`; });
  }
  h += `<div class="seg">${[['pre', 'Before it starts', isLocked('pre') ? 'Whole bracket, locked' : 'Whole bracket, locks ' + fmt(lockAt('pre'))], ['roll', 'Round by round', 'Real matches, with set scores']].map(([v, a, b]) => `<button data-act="mode" data-v="${v}" class="${m === v ? 'on' : ''}"><b>${a}</b><small>${b}</small></button>`).join('')}</div>`;
  if (m === 'pre') {
    const champ = e.pre['7-0'], locked = isLocked('pre');
    if (locked && !vid && S.players.length > 1) h += bracketRace();
    if (champ != null && !(vid && !locked)) h += `<div class="champ">${CUP}<div><small>${vid ? 'Their' : 'Your'} champion</small><b>${esc(P[champ])}</b></div><button class="btn" data-act="tree" data-id="${esc(vid || S.meId)}">See the whole bracket</button></div>`;
    h += rail(e, m) + `<h2>${RN[r]}</h2>`;
    const dis = locked || !!vid, dead = deadSet();
    h += `<p class="sub">${locked ? 'Bracket locked. Struck-through names are already out.' : 'Pick a winner in every match. Later rounds fill from your own picks.'} <b>${PTS[r]} point${PTS[r] > 1 ? 's' : ''}</b> per correct winner.</p>`;
    if (vid && !locked) return h + `<p class="empty">Hidden until picks lock on ${fmt(lockAt('pre'))}.</p>`;
    if (!dis) h += `<div class="tools"><button class="btn" data-act="seeds">Fill blanks with the seeds</button><button class="btn" data-act="clearr">Clear ${RS[r]}</button></div>`;
    h += grid(r, i => card(r, i, predicted(e, r, i), { act: 'pick', pick: e.pre[K(r, i)], dis, mark: true, dead }));
    if (r === 7) h += `<label class="fld tb"><span>Tie-break: set score of the final</span><select id="tb" ${dis ? 'disabled' : ''}><option value="">Pick a score</option>${scoreOpts(7).map(x => `<option ${e.tb === x ? 'selected' : ''}>${x}</option>`).join('')}</select></label>`;
    return h;
  }
  const feed = S.sync && S.sync.on;
  h += rail(e, m) + `<h2>${RN[r]}</h2>`;
  h += `<p class="sub">${feed ? 'In order of play. Each match locks when it starts.' : (isLocked(r) ? 'Locked.' : `Locks ${fmt(lockAt(r))}.`)} <b>${PTS[r]}</b> for the winner, <b>+${BON[r]}</b> for the exact set score (best of ${2 * WIN[r] - 1}).${vid ? ' Their picks show as each match starts.' : ''}</p>`;
  const keys = knownKeys(r);
  let waiting = 0; for (let i = 0; i < CNT(r); i++) { const a = actual(r, i); if (a[0] == null || a[1] == null) waiting++; }
  if (!keys.length) return h + `<p class="empty">${RN[r]} matchups appear here as ${RN[r - 1]} results come in.</p>`;
  const done = keys.filter(k => S.results.w[k] != null).sort(byStart);
  const live = keys.filter(k => S.results.w[k] == null && S.live[k]);
  const next = keys.filter(k => S.results.w[k] == null && !S.live[k] && S.times[k]).sort(byStart);
  const later = keys.filter(k => S.results.w[k] == null && !S.live[k] && !S.times[k]);
  const one = k => {
    const [rr, i] = k.split('-').map(Number), p = e.roll[k] || {}, shut = rollLocked(k), st = startOf(k);
    const hint = shut ? (vid && !p.w ? 'No pick' : 'Locked') : S.times[k] ? 'Locks at the start' : feed ? 'Open until it starts' : 'Locks ' + fmt(lockAt(rr));
    return card(rr, i, actual(rr, i), { act: 'rpick', pick: p.w, score: p.s, dis: !!vid || shut, mark: true, scores: true, sact: 'rscore', label: 'Set score', hint, backing: 'roll', right: st && S.times[k] ? fmt(st) : '' });
  };
  [['Live now', live], ['Coming up', next], ['Not scheduled yet', later], ['Finished', done]].forEach(([t, ks]) => {
    if (!ks.length) return;
    h += `<div class="ml"><div class="qh">${t}</div>${ks.map(one).join('')}</div>`;
  });
  if (waiting) h += `<p class="sub" style="margin-top:14px">${waiting} more ${RN[r]} match${waiting > 1 ? 'es' : ''} waiting on ${RN[r - 1]} results.</p>`;
  return h;
}

/* ---------- Players: search, a player's tournament, and how the group backed them ---------- */
const normTxt = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
// a player's route through the draw: one entry per round they reached
function playerPath(p) {
  const i1 = Math.floor(p / 2), out = [];
  for (let r = 1; r <= 7; r++) {
    const idx = i1 >> (r - 1), k = K(r, idx), a = actual(r, idx);
    if (r > 1 && !a.includes(p)) break;
    const w = S.results.w[k], opp = a.find(x => x !== p);
    const st = w == null ? (S.live[k] ? 'live' : 'next') : w === p ? 'won' : 'lost';
    let oppLabel = opp != null ? P[opp] : '';
    if (opp == null && r > 1) { const other = (idx * 2 + 1) === (i1 >> (r - 2)) ? idx * 2 : idx * 2 + 1, fa = actual(r - 1, other); oppLabel = fa[0] != null && fa[1] != null ? `Winner of ${surname(fa[0])} v ${surname(fa[1])}` : 'To be decided'; }
    out.push({ r, k, opp, oppLabel, st, w, s: S.results.s[k], start: startOf(k) });
    if (st !== 'won') break;
  }
  return out;
}
function playerStatus(p) {
  const path = playerPath(p), last = path[path.length - 1];
  if (last.st === 'won' && last.r === 7) return { out: false, txt: 'World champion', cls: 'champ-s' };
  if (last.st === 'lost') return { out: true, txt: `Out in ${RN[last.r]}`, cls: 'out-s' };
  if (last.st === 'live') return { out: false, txt: `Playing now, ${RN[last.r]}`, cls: 'live-s' };
  return { out: false, txt: `Still in, ${RN[last.r]} next`, cls: 'in-s' };
}
// how one person backed player p in their bracket
function backedBy(e, p) {
  const i1 = Math.floor(p / 2), dead = deadSet(), isOut = dead.has(p);
  let far = 0, won = 0, lost = 0, left = 0;
  for (let r = 1; r <= 7; r++) {
    const k = K(r, i1 >> (r - 1)); if (e.pre[k] !== p) continue;
    far = r; const w = S.results.w[k];
    if (w === p) won += PTS[r]; else if (w != null || isOut) lost += PTS[r]; else left += PTS[r];
  }
  return { far, won, lost, left };
}
const farLabel = r => r === 7 ? 'Win the title' : r === 6 ? 'Reach the final' : `Reach ${RN[r + 1].replace('Quarter-finals', 'the quarters').replace('Semi-finals', 'the semis')}`;

function playersView() {
  const sel = view.player;
  let h = `<h2>Players</h2><div class="psearch"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg><input id="pq" type="search" placeholder="Search all 128 players" autocomplete="off" value="${esc(view.pq || '')}"></div>`;
  if (sel == null) return h + `<div id="plist">${playerList()}</div>`;
  return h + `<div id="plist">${view.pq ? playerList() : ''}</div>` + playerProfile(sel);
}
function playerList() {
  const q = normTxt(view.pq || '').trim();
  let ids = P.map((_, i) => i);
  if (q) ids = ids.filter(i => normTxt(P[i]).includes(q));
  else ids = ids.filter(i => SEED[i]).sort((a, b) => SEED[a] - SEED[b]);
  if (!ids.length) return '<p class="empty">No player with that name in the draw.</p>';
  const locked = isLocked('pre');
  return `${q ? '' : '<p class="sub">The 32 seeds. Type to find anyone else.</p>'}<div class="plr">` + ids.slice(0, 40).map(i => {
    const st = playerStatus(i), n = locked ? S.players.filter(pl => backedBy(entryOf(pl.id), i).far > 0).length : 0;
    return `<button class="pli" data-act="player" data-p="${i}"><span class="sd">${SEED[i] || ''}</span><span class="pn"><b>${esc(P[i])}</b><small class="${st.cls}">${st.txt}</small></span>${locked && S.players.length ? `<span class="pb">${n}/${S.players.length}<small>backed</small></span>` : ''}</button>`;
  }).join('') + '</div>';
}
function playerProfile(p) {
  const path = playerPath(p), st = playerStatus(p), locked = isLocked('pre');
  let h = `<section class="pprof"><button class="btn sm" data-act="player" data-p="">All players</button>
    <div class="phead"><span class="sd big">${SEED[p] || ''}</span><div><h2>${esc(P[p])}</h2><span class="${st.cls}">${st.txt}</span></div></div>`;
  h += '<h3>Their tournament</h3><div class="path">';
  path.forEach(m => {
    const res = m.st === 'won' ? `<b class="ok">Won ${esc(m.s || '')}</b>` : m.st === 'lost' ? `<b class="no">Lost ${esc((m.s || '').split('-').reverse().join('-'))}</b>` : m.st === 'live' ? `<span class="livep"><i></i>Live ${S.live[m.k].h === p ? S.live[m.k].hs + '-' + S.live[m.k].as : S.live[m.k].as + '-' + S.live[m.k].hs}</span>` : m.start ? `Starts ${fmt(m.start)}` : 'Not scheduled yet';
    const mine_ = mine.roll[m.k], open = m.st === 'next' && m.opp != null && !rollLocked(m.k);
    h += `<div class="pm ${m.st}"><span class="pr1">${RN[m.r]}</span><span class="pr2">v ${m.opp != null ? `<button class="plink" data-act="player" data-p="${m.opp}">${esc(P[m.opp])}</button>` : esc(m.oppLabel)}</span><span class="pr3">${res}</span>${open && !mine_ ? `<button class="btn sm" data-act="gopick" data-k="${m.k}">Pick it</button>` : ''}</div>`;
  });
  h += '</div>';
  if (!locked) return h + '<p class="sub">Who backed them shows once the brackets lock.</p></section>';
  const rows = S.players.map(pl => ({ id: pl.id, name: pl.id === S.meId ? 'You' : nameOf(pl.id), b: backedBy(entryOf(pl.id), p) }))
    .sort((a, b) => b.b.far - a.b.far || a.name.localeCompare(b.name));
  const n = rows.filter(x => x.b.far).length, champs = rows.filter(x => x.b.far === 7).length;
  h += `<h3>Who backed them</h3><p class="sub">${n} of ${rows.length} had ${esc(surname(p))} winning at least one match in their bracket${champs ? `, and ${champs} picked them as champion` : ''}.</p>`;
  h += `<div class="scroll"><table class="tbl bk"><thead><tr><th>Name</th><th>Bracket had them</th><th class="n">Won</th><th class="n">${st.out ? 'Lost' : 'At stake'}</th></tr></thead><tbody>`;
  rows.forEach(x => {
    const b = x.b;
    h += `<tr${x.id === S.meId ? ' class="me"' : ''}><td>${esc(x.name)}</td><td>${b.far ? farLabel(b.far) : '<span class="muted">Not at all</span>'}</td><td class="n">${b.won ? '+' + b.won : '0'}</td><td class="n ${st.out && b.lost ? 'lostv' : ''}">${st.out ? (b.lost ? '-' + b.lost : '0') : b.left}</td></tr>`;
  });
  h += '</tbody></table></div>';
  const rk = path.filter(m => m.opp != null && (rollLocked(m.k) || m.st !== 'next'));
  if (rk.length) {
    h += '<h3>Round by round</h3><div class="scroll"><table class="tbl bk"><thead><tr><th>Name</th>' + rk.map(m => `<th>${RS[m.r]}</th>`).join('') + '</tr></thead><tbody>';
    rows.forEach(x => {
      const e = entryOf(x.id);
      h += `<tr${x.id === S.meId ? ' class="me"' : ''}><td>${esc(x.name)}</td>` + rk.map(m => {
        const rp = e.roll[m.k]; if (!rp) return '<td class="muted">None</td>';
        const forP = rp.w === p, right = m.w != null ? rp.w === m.w : null;
        return `<td class="${right == null ? '' : right ? 'ok' : 'no'}">${forP ? 'For' : 'Against'}${rp.s ? ' ' + esc(rp.s) : ''}</td>`;
      }).join('') + '</tr>';
    });
    h += '</tbody></table></div><p class="sub">"For" means they picked this player to win that match.</p>';
  }
  return h + '</section>';
}

/* ---------- Matches: order of play by day, with everyone's picks ---------- */
function matchCard(k) {
  const [r, i] = k.split('-').map(Number), a = actual(r, i), w = S.results.w[k], s = S.results.s[k], lv = w == null ? S.live[k] : null, st = startOf(k);
  const [ws, ls] = (s || '').split('-');
  let status = '';
  if (w != null) status = 'Finished';
  else if (lv) status = `<span class="livep"><i></i>Live, as of ${fmtTime(new Date(lv.at).getTime())}</span>`;
  else if (st && st > now()) status = 'Starts ' + fmtTime(st);
  else if (st) status = 'Under way';
  const rows = a.map(p => {
    const cls = ['pl', 'st']; if (w != null) cls.push(p === w ? 'won' : 'lost');
    const sets = w != null && s ? (p === w ? ws : ls) : lv ? (p === lv.h ? lv.hs : lv.as) : '';
    return `<div class="${cls.join(' ')}"><span class="sd">${SEED[p] || ''}</span><button class="nm plink" data-act="player" data-p="${p}">${esc(P[p])}</button>${sets !== '' ? `<span class="sets${lv ? ' live' : ''}">${sets}</span>` : ''}</div>`;
  }).join('');
  const open = !rollLocked(k) && w == null;
  const who = open ? [S.meId] : [S.meId, ...S.players.map(p => p.id).filter(id => id !== S.meId).sort((x, y) => nameOf(x).localeCompare(nameOf(y)))];
  let pk = `<table class="pk"><thead><tr><th></th><th>Bracket</th><th>Round by round</th><th class="n">Pts</th></tr></thead><tbody>`;
  who.forEach(id => {
    const e = entryOf(id), o = pickInfo(e, k);
    const mark = pts => pts == null ? '' : pts > 0 ? ' ok' : ' no';
    const bc = o.b == null ? '<span class="muted">None</span>' : o.bIn ? `<span class="${mark(o.bPts).trim()}">${esc(surname(o.b))}</span>` : `<span class="gone">${esc(surname(o.b))}</span>`;
    const rc = !o.r ? (id === S.meId && open ? `<button class="btn sm" data-act="gopick" data-k="${k}">Pick</button>` : '<span class="muted">None</span>') : `<span class="${mark(o.rPts).trim()}">${esc(surname(o.r.w))}${o.r.s ? ' ' + esc(o.r.s) : ''}</span>`;
    const tot = o.bPts == null && o.rPts == null ? '' : `+${(o.bPts || 0) + (o.rPts || 0)}`;
    pk += `<tr${id === S.meId ? ' class="me"' : ''}><td>${id === S.meId ? 'You' : esc(nameOf(id))}</td><td>${bc}</td><td>${rc}</td><td class="n">${tot}</td></tr>`;
  });
  pk += '</tbody></table>';
  if (open && S.players.length > 1) pk += '<p class="pkn">Everyone else\'s picks show when it starts.</p>';
  return `<article class="m mc" id="m-${k}"><div class="mh"><span><b>${st ? fmtTime(st) : ''}</b> ${RN[r]}</span><span>${status}</span></div>${rows}${pk}</article>`;
}

function matchesView() {
  if (view.edit && isAdmin()) return resultsEditView();
  const ed = isAdmin(), sy = S.sync || {};
  const keys = knownKeys().filter(k => startOf(k) != null);
  const days = [...new Set(keys.map(k => dayKeyOf(startOf(k))))].sort();
  const t = todayKey();
  const day = view.day && days.includes(view.day) ? view.day : days.includes(t) ? t : days[days.length - 1];
  let h = (S.error ? `<div class="note err">${esc(S.error)}</div>` : '') + (S.notice ? `<div class="note ok">${esc(S.notice)}</div>` : '');
  h += `<div class="row"><h2>Matches</h2>${ed ? '<button class="btn" data-act="edit">Edit results</button>' : ''}</div>`;
  h += `<p class="sub">${sy.on ? 'In order of play, from the live feed (updates every 30 minutes).' : 'In order of play.'} Under each match: what everyone picked and scored.</p>`;
  if (!days.length) return h + '<p class="empty">Matches appear here once they are scheduled for the day.</p>';
  h += '<div class="rail days">' + days.map(d => `<button data-act="day" data-v="${d}" class="${d === day ? 'on' : ''}"><b>${esc(dayLabel(d))}</b></button>`).join('') + '</div>';
  const list = keys.filter(k => dayKeyOf(startOf(k)) === day).sort(byStart);
  h += `<h2>${esc(dayLabel(day, true))}</h2>`;
  const doneKeys = list.filter(k => S.results.w[k] != null);
  if (doneKeys.length && S.players.length) {
    const rows = S.players.map(p => { const e = entryOf(p.id); let b = 0, r = 0; doneKeys.forEach(k => { const o = pickInfo(e, k); b += o.bPts || 0; r += o.rPts || 0; }); return { id: p.id, name: nameOf(p.id), b, r, t: b + r }; }).sort((x, y) => y.t - x.t || x.name.localeCompare(y.name));
    const top = Math.max(1, rows[0].t);
    h += `<section class="dayt"><h3>Points on the day</h3><p class="sub">${doneKeys.length} of ${list.length} match${list.length > 1 ? 'es' : ''} finished.</p>` + rows.map(x => `<div class="dr${x.id === S.meId ? ' me' : ''}"><span class="dn">${x.id === S.meId ? 'You' : esc(x.name)}</span><span class="bar"><i style="width:${Math.round(x.t / top * 100)}%"></i></span><span class="dv">+${x.t}</span><span class="dd">bracket ${x.b}, rolling ${x.r}</span></div>`).join('') + '</section>';
  }
  return h + '<div class="mlist">' + list.map(matchCard).join('') + '</div>';
}

// Scorer only: fix results by hand, round by round. Off unless the scorer opens it.
function resultsEditView() {
  const r = view.round, manual = Object.keys(S.results.w).filter(k => !S.results.a[k]).length;
  let h = (S.error ? `<div class="note err">${esc(S.error)}</div>` : '') + (S.notice ? `<div class="note ok">${esc(S.notice)}</div>` : '');
  h += `<div class="row"><h2>Edit results</h2><button class="btn pri" data-act="edit">Done</button></div>`;
  h += `<div class="note">Only for fixing the feed. Tap a winner, then the set score. Anything you set here overrides the feed until you hand it back.${manual ? ` <b>${manual} result${manual > 1 ? 's are' : ' is'} set by hand right now.</b>` : ''}</div>`;
  if (manual && S.sync && S.sync.on) h += `<p><button class="btn" data-act="resetmanual">Hand ${manual > 1 ? 'them' : 'it'} back to the feed</button></p>`;
  h += `<p class="ss" id="ss">${esc(saveState)}</p>` + rail(mine, 'res') + `<h2>${RN[r]}</h2>`;
  let any = false; for (let i = 0; i < CNT(r); i++) { const a = actual(r, i); if (a[0] != null || a[1] != null) any = true; }
  if (!any) return h + `<p class="empty">No ${RN[r]} matchups yet.</p>`;
  return h + grid(r, i => { const k = K(r, i), a = actual(r, i); return card(r, i, a, { act: 'res', pick: S.results.w[k], score: S.results.s[k], dis: a[0] == null || a[1] == null, scores: true, sact: 'ress', label: 'Sets', hint: S.results.w[k] != null ? (S.results.a[k] ? 'From the feed' : 'Set by hand') : '' }); });
}

function tableView() {
  const dead = deadSet();
  const rows = S.players.map(p => ({ id: p.id, name: nameOf(p.id), s: score(entryOf(p.id), dead), champ: entryOf(p.id).pre['7-0'], preN: p.id === S.meId ? Object.keys(mine.pre).length : p.preN }));
  const tm = view.tmode, pk = { all: x => [x.s.total, x.s.ex + (x.s.tb ? 1 : 0), x.s.preC + x.s.rollC], pre: x => [x.s.pre, x.s.tb ? 1 : 0, x.s.preC], roll: x => [x.s.roll, x.s.ex, x.s.rollC] }[tm];
  const val = x => ({ all: x.s.total, pre: x.s.pre, roll: x.s.roll })[tm];
  rows.sort((a, b) => { const A = pk(a), B = pk(b); for (let j = 0; j < 3; j++) if (A[j] !== B[j]) return B[j] - A[j]; return a.name.localeCompare(b.name); });
  const fin = S.results.w['7-0'];
  let h = `<h2>${fin != null ? 'Final table' : 'The table'}</h2><p class="sub">${fin != null ? `${esc(P[fin])} won the title ${esc(S.results.s['7-0'] || '')}. Closest predictor takes it.` : 'Combined score across both entries decides who was closest.'}</p>`;
  h += recap();
  h += `<div class="seg three">${[['all', 'Combined', 'Both entries'], ['pre', 'Bracket', 'Before it starts'], ['roll', 'Rolling', 'Round by round']].map(([v, a, b]) => `<button data-act="tmode" data-v="${v}" class="${tm === v ? 'on' : ''}"><b>${a}</b><small>${b}</small></button>`).join('')}</div>`;
  if (!rows.length) return h + '<p class="empty">No one has joined yet.</p>';
  if (rows.length >= 3 && val(rows[2]) > 0) {
    h += '<div class="podium">' + [1, 0, 2].map(j => `<button class="pod p${j + 1}" data-act="viewp" data-id="${esc(rows[j].id)}"><div class="who">${esc(rows[j].name)}</div><div class="blk"><b>${val(rows[j])}</b><small>${['1st', '2nd', '3rd'][j]}</small></div></button>`).join('') + '</div>';
  }
  const open = isLocked('pre');
  const head = { all: '<th class="n">Bracket</th><th class="n">Rolling</th><th class="n">Total</th>', pre: `<th class="hide-s">${open ? 'Champion pick' : 'Bracket'}</th><th class="n">Right</th><th class="n hide-s">Max</th><th class="n">Pts</th>`, roll: '<th class="n">Right</th><th class="n">Exact</th><th class="n">Pts</th>' }[tm];
  h += `<div class="scroll"><table class="tbl"><thead><tr><th></th><th>Name</th>${head}</tr></thead><tbody>`;
  rows.forEach((x, j) => {
    const s = x.s;
    const c = { all: `<td class="n">${s.pre}</td><td class="n">${s.roll}</td><td class="n big">${s.total}</td>`,
      pre: `<td class="hide-s">${open ? (x.champ != null ? esc(P[x.champ]) : '–') : `${x.preN || 0} of 127 picked`}</td><td class="n">${s.preC}</td><td class="n hide-s">${s.pre + s.left}</td><td class="n big">${s.pre}</td>`,
      roll: `<td class="n">${s.rollC}</td><td class="n">${s.ex}</td><td class="n big">${s.roll}</td>` }[tm];
    h += `<tr data-act="viewp" data-id="${esc(x.id)}" class="${j === 0 ? 'lead' : ''}"><td class="pos">${j + 1}</td><td>${esc(x.name)}${x.id === S.meId ? ' <span class="you">you</span>' : ''}</td>${c}</tr>`;
  });
  return h + '</tbody></table></div><p class="sub" style="margin-top:12px">Tap a name to see their picks. Picks stay hidden until each lock passes. Ties go to exact scores (or the final tie-break), then most correct winners.</p>';
}

// Round-up of the latest day with results: top scorer, biggest climber, shock of the day.
function recap() {
  const t = S.results.t || {}, keys = Object.keys(t).filter(k => S.results.w[k] != null);
  if (!keys.length || S.players.length < 2) return '';
  const dayOf = k => new Date(t[k]).toLocaleDateString('en-CA', { timeZone: 'Europe/London' });
  const day = keys.map(dayOf).sort().pop(), todays = keys.filter(k => dayOf(k) === day);
  const before = { w: Object.assign({}, S.results.w), s: Object.assign({}, S.results.s) };
  todays.forEach(k => { delete before.w[k]; delete before.s[k]; });
  const deadB = deadSet(before), deadA = deadSet();
  const rows = S.players.map(p => { const e = entryOf(p.id); return { id: p.id, name: nameOf(p.id), b: score(e, deadB, before).total, a: score(e, deadA).total }; });
  const rank = (x, f) => 1 + rows.filter(y => f(y) > f(x)).length;
  rows.forEach(x => { x.gain = x.a - x.b; x.climb = rank(x, y => y.b) - rank(x, y => y.a); });
  const lines = [];
  const top = Math.max(...rows.map(x => x.gain));
  if (top > 0) { const who = rows.filter(x => x.gain === top).map(x => x.name); lines.push(`<b>Top scorer:</b> ${esc(who.slice(0, 3).join(', '))} with +${top}`); }
  const up = Math.max(...rows.map(x => x.climb));
  if (up > 0) { const who = rows.filter(x => x.climb === up).map(x => x.name); lines.push(`<b>Biggest climber:</b> ${esc(who.slice(0, 3).join(', '))}, up ${up} place${up > 1 ? 's' : ''}`); }
  let shock = null;
  todays.forEach(k => {
    const w = S.results.w[k], [r, i] = k.split('-').map(Number), loser = actual(r, i).find(p => p !== w);
    const callers = S.players.filter(p => { const e = entryOf(p.id); return e.pre[k] === w || (e.roll[k] || {}).w === w; });
    if (!shock || callers.length < shock.callers.length) shock = { k, w, loser, callers };
  });
  if (shock && shock.callers.length / S.players.length <= 0.34) {
    const names = shock.callers.map(p => nameOf(p.id));
    lines.push(`<b>Shock of the day:</b> ${esc(P[shock.w])} beat ${esc(P[shock.loser])} ${esc(S.results.s[shock.k] || '')}. ${names.length ? 'Called by ' + esc(names.slice(0, 4).join(', ')) + '.' : 'Nobody saw it coming.'}`);
  }
  const label = new Date(day + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
  return `<div class="recap"><h3>${esc(label)}</h3><p class="sub">${todays.length} result${todays.length > 1 ? 's' : ''} in.</p>${lines.length ? '<ul>' + lines.map(l => `<li>${l}</li>`).join('') + '</ul>' : ''}</div>`;
}

function rulesView() {
  const ed = isAdmin(), sy = S.sync || {};
  let h = S.error ? `<div class="note err">${esc(S.error)}</div>` : '';
  if (S.notice) h += `<div class="note ok">${esc(S.notice)}</div>`;

  h += `<section class="box"><h2>You</h2>
  <div class="eb"><label class="fld"><span>Name on the table</span><input id="nick" maxlength="24" value="${esc(mine.name || '')}"></label><span class="ss" id="ss">${esc(saveState)}</span></div>
  ${LIVE && S.token ? '<button class="btn" data-act="signout">Sign out of this phone</button>' : ''}</section>`;

  h += `<section class="box"><h2>How it works</h2><div class="two">
  <div class="mini"><h3>Before it starts</h3><p>Pick the whole bracket, all 127 matches, before the first dart on ${fmt(lockAt('pre'))}. A busted pick stays busted.</p></div>
  <div class="mini"><h3>Round by round</h3><p>Once the real matchups are known, pick each winner and the set score. ${sy.on ? 'Each match locks when it starts.' : 'Each round locks when it starts.'}</p></div></div>
  <p class="sub" style="margin:12px 0 0">The table adds both entries together. Closest overall wins. Picks stay hidden until they lock.</p></section>`;

  h += `<section class="box"><h2>Points</h2><p class="sub">For each correct winner. The exact set score bonus is for the round-by-round entry and needs the right winner too.</p><div class="ptgrid">`;
  for (let r = 1; r <= 7; r++) {
    h += `<div class="pt ${r === 7 ? 'fin' : ''}"><div class="ptr">${RN[r]}</div><div class="ptb"><b>${PTS[r]}</b><span>pt${PTS[r] > 1 ? 's' : ''}</span></div><div class="ptx">+${BON[r]} exact score</div><div class="ptf">Best of ${2 * WIN[r] - 1} sets</div><div class="ptf">Starts ${fmt(lockAt(r))}</div></div>`;
  }
  h += `</div></section>`;

  h += `<section class="box"><h2>Live results feed</h2>`;
  if (!sy.on) h += `<div class="feedline"><span class="dot off"></span><span>Off. Results are entered by the scorer.</span></div>`;
  else h += `<div class="feedline"><span class="dot ${sy.ok ? '' : 'bad'}"></span><span>${sy.last ? 'Last checked ' + fmt(new Date(sy.last).getTime()) + '. ' : 'Not checked yet. '}${esc(sy.msg || '')}</span></div><p class="sub" style="margin:0">Checks every 30 minutes during play, so live scores can be up to half an hour behind.</p>`
    + (ed ? `<p class="sub">${sy.calls || 0} of 1,000 trial calls used.${sy.unmatched && sy.unmatched.length ? ` Names the feed used that didn't match the draw: ${sy.unmatched.map(esc).join(', ')}.` : ''}</p><button class="btn" data-act="syncnow">Check now</button>` : '');
  h += `</section>`;

  h += `<section class="box"><h2>Scorer</h2>`;
  if (!ed) h += `<p class="sub">Whoever runs the game enters the scorer key here to fix results, move start times and look after players.</p><form id="adminf" class="eb"><label class="fld"><span>Scorer key</span><input name="key" autocomplete="off" autocapitalize="characters"></label><button class="btn" type="submit">Unlock</button></form>`;
  else {
    const manual = Object.keys(S.results.w).filter(k => !S.results.a[k]).length;
    h += `<div class="srow"><span class="dot"></span><span>Scorer mode is on for <b>this phone</b>.</span><button class="btn" data-act="unadmin">Turn off</button></div>`;
    h += `<div class="sgrp"><h3>Results</h3><p class="sub">${manual ? `${manual} result${manual > 1 ? 's are' : ' is'} set by hand and won't be updated by the feed.` : 'All results are coming from the feed.'}</p><div class="acts">${manual && sy.on ? '<button class="btn" data-act="resetmanual">Hand back to the feed</button>' : ''}<button class="btn" data-act="goedit">Edit results by hand</button></div></div>`;
    h += `<div class="sgrp"><h3>Round start times</h3><p class="sub">Moving Round 1 also moves the bracket lock.</p><div class="lk">`;
    for (let r = 1; r <= 7; r++) {
      const d = new Date(lockAt(r)), p = n => String(n).padStart(2, '0'), loc = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
      h += `<label class="lkr"><span>${RN[r]}</span><input type="datetime-local" data-lock="${r}" value="${loc}"></label>`;
    }
    h += `</div></div>`;
    if (LIVE) {
      h += `<div class="sgrp"><h3>Players</h3><div class="plist">`;
      S.players.forEach(p => {
        const e = entryOf(p.id), nb = Object.keys(e.pre).length;
        h += `<div class="pp"><div class="pph"><b>${esc(p.name)}</b><span class="muted">${p.id === S.meId ? 'You. ' : ''}Bracket ${p.id === S.meId ? nb : (p.preN ?? nb)} of 127</span></div>`;
        if (view.resetFor === p.id) h += `<div class="acts"><input id="np" inputmode="numeric" maxlength="4" placeholder="New 4-digit PIN"><button class="btn pri" data-act="pinsave" data-id="${esc(p.id)}">Save PIN</button><button class="btn" data-act="pincancel">Cancel</button></div>`;
        else h += `<div class="acts"><button class="btn" data-act="pin" data-id="${esc(p.id)}">Reset PIN</button><button class="btn" data-act="fill" data-id="${esc(p.id)}">Copy bracket to Round 1</button>${nb < 127 ? `<button class="btn" data-act="fillseeds" data-id="${esc(p.id)}">Fill bracket gaps with seeds</button>` : ''}<button class="btn danger" data-act="remove" data-id="${esc(p.id)}">Remove</button></div>`;
        h += `</div>`;
      });
      h += `</div><p class="sub" style="margin-top:10px"><b>Copy bracket to Round 1</b> fills that player's empty round-by-round Round 1 picks from their bracket, all at 3-1.</p></div>`;
    }
  }
  h += `</section>`;
  return h + `<p class="sub">Draw as made on 30 November 2026. 128 players, all starting in Round 1.</p>`;
}

/* the board in the hero: a proper board (regulation proportions, number ring, blade wires) */
function boardSVG({ numbers = true, darts = 'bull', idp = '' }) {
  const ORDER = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];
  const c = 200, pt = (r, a) => [c + r * Math.cos(a), c + r * Math.sin(a)].map(v => v.toFixed(2)).join(' ');
  const sector = (r0, r1, a0, a1, fill) => `<path d="M${pt(r1, a0)}A${r1} ${r1} 0 0 1 ${pt(r1, a1)}L${pt(r0, a1)}A${r0} ${r0} 0 0 0 ${pt(r0, a0)}Z" fill="${fill}"/>`;
  const R = numbers ? 199 : 176, DBL = numbers ? 142 : 170, sc = DBL / 170;   // regulation proportions scaled to the double ring
  const r = x => x * sc;
  let g = `<circle cx="200" cy="200" r="${R}" fill="#151517"/><circle cx="200" cy="200" r="${R - 1.5}" fill="none" stroke="#2c2c30" stroke-width="3"/>`;
  ORDER.forEach((n, i) => {
    const a0 = (-99 + i * 18) * Math.PI / 180, a1 = a0 + 18 * Math.PI / 180, dark = i % 2 === 0;
    const single = dark ? '#141416' : '#efe7d2', ring = dark ? '#e3262f' : '#0f9a55';
    g += sector(r(160), r(170), a0, a1, ring) + sector(r(107), r(160), a0, a1, single) + sector(r(97), r(107), a0, a1, ring) + sector(r(16), r(97), a0, a1, single);
    if (numbers) {
      const am = (a0 + a1) / 2, [x, y] = pt(170, am).split(' ').map(Number), deg = am * 180 / Math.PI + 90;
      const flip = deg > 90 && deg < 270;   // keep numbers upright-ish like a real board
      g += `<text x="${x}" y="${y}" transform="rotate(${flip ? deg - 180 : deg} ${x} ${y})" fill="#cfcfd2" font-family="Archivo, Arial Narrow, sans-serif" font-stretch="75%" font-weight="700" font-size="25" text-anchor="middle" dominant-baseline="central">${n}</text>`;
    }
  });
  g += `<circle cx="200" cy="200" r="${r(16)}" fill="#0f9a55"/><circle cx="200" cy="200" r="${r(6.35)}" fill="#e3262f"/>`;
  // spider: silver ring wires and radial blade wires spiking past the double ring
  [6.35, 16, 97, 107, 160, 170].forEach(x => { g += `<circle cx="200" cy="200" r="${r(x)}" fill="none" stroke="#d9dadc" stroke-opacity=".75" stroke-width="${numbers ? 1 : 1.4}"/>`; });
  for (let i = 0; i < 20; i++) {
    const a = (-99 + i * 18) * Math.PI / 180, b = r(170) + (numbers ? 9 : 7), w = 1.9 * sc;
    // tapered blade: wide at the bull, a fine point beyond the double
    const perp = a + Math.PI / 2, ox = Math.cos(perp) * w / 2, oy = Math.sin(perp) * w / 2;
    const [x0, y0] = pt(r(16), a).split(' ').map(Number), [x1, y1] = pt(b, a).split(' ').map(Number);
    g += `<path d="M${(x0 + ox).toFixed(2)} ${(y0 + oy).toFixed(2)}L${x1.toFixed(2)} ${y1.toFixed(2)}L${(x0 - ox).toFixed(2)} ${(y0 - oy).toFixed(2)}Z" fill="#e4e5e8" fill-opacity=".85"/>`;
  }
  g += `<circle cx="200" cy="200" r="${R}" fill="url(#lit${idp})"/>`;
  if (darts === 'bull') g += `<g transform="translate(203 197) rotate(42) scale(${3.2 * sc + .4})"><path d="M0 0l0 -7" stroke="#e8e8e8" stroke-width="1.6" stroke-linecap="round"/><rect x="-3.2" y="-31" width="6.4" height="25" rx="3" fill="#24242b" stroke="#000" stroke-opacity=".35" stroke-width=".6"/><rect x="-3.2" y="-25" width="6.4" height="2.6" fill="#f5c04a"/><rect x="-3.2" y="-19" width="6.4" height="2.6" fill="#f5c04a"/><path d="M0 -31v-9" stroke="#bbb" stroke-width="2"/><path d="M0 -39l-11 -18h22z" fill="#f0283f"/><path d="M0 -39l0 -18" stroke="#9e1222" stroke-width="1.2"/></g>`;
  if (darts === 't20') [[-96, 102], [-90, 100], [-85, 102]].forEach(([deg, rr], j) => {
    const a = deg * Math.PI / 180, [x, y] = pt(r(rr), a).split(' ').map(Number);
    g += `<g transform="translate(${x} ${y}) rotate(${-30 + j * 14})"><path d="M0 0l-2 -6" stroke="#ddd" stroke-width="1.6"/><rect x="-3.2" y="-30" width="6.4" height="24" rx="3" fill="#2b2b33"/><rect x="-3.2" y="-26" width="6.4" height="3" fill="#f5c04a"/><path d="M0 -30v-10" stroke="#888" stroke-width="2"/><path d="M0 -40l-9 -16h18z" fill="#f0283f" opacity=".95"/></g>`;
  });
  return { defs: `<radialGradient id="lit${idp}" cx="35%" cy="30%" r="80%"><stop offset="0" stop-color="#fff" stop-opacity=".14"/><stop offset=".6" stop-color="#fff" stop-opacity="0"/></radialGradient>`, g };
}

function drawBoard() {
  const b = boardSVG({ numbers: true, darts: 'bull' });
  $('board').innerHTML = `<svg viewBox="0 0 400 400"><defs>${b.defs}</defs>${b.g}</svg>`;
}

function countdown() {
  const t0 = now(), el = $('cd');
  const fin = S.results.w['7-0'];
  if (fin != null) { el.innerHTML = `<span class="lbl">World champion</span><span class="msg">${esc(P[fin])}</span>`; return; }
  for (let r = 1; r <= 7; r++) {
    const t = lockAt(r);
    if (t > t0) {
      const d = t - t0, dd = Math.floor(d / 864e5), hh = Math.floor(d % 864e5 / 36e5), mm = Math.floor(d % 36e5 / 6e4);
      const p = n => String(n).padStart(2, '0');
      el.innerHTML = `<span class="lbl">${r === 1 ? 'Bracket<br>locks in' : RN[r].replace('Quarter-finals', 'Quarters') + '<br>starts in'}</span><span class="u"><b>${p(dd)}</b><small>days</small></span><span class="u"><b>${p(hh)}</b><small>hours</small></span><span class="u"><b>${p(mm)}</b><small>mins</small></span>`;
      return;
    }
  }
  el.innerHTML = '<span class="lbl">All picks</span><span class="msg">locked in</span>';
}

function render() {
  const signedIn = !LIVE || !!S.token;
  $('nav').hidden = !signedIn;
  document.body.classList.toggle('in', signedIn);
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.v === view.tab));
  if (!signedIn) $('app').innerHTML = authView();
  else if (!S.loaded) $('app').innerHTML = S.error ? `<div class="note err">${esc(S.error)}</div><button class="btn" data-act="retry">Try again</button>` : '<p class="empty">Loading…</p>';
  else {
    const fn = { picks: picksView, results: matchesView, players: playersView, table: tableView, rules: rulesView }[view.tab] || picksView;
    try { $('app').innerHTML = fn(); }
    catch (err) { console.error(err); $('app').innerHTML = `<div class="note err">This screen hit a problem: ${esc(err.message)}. Reloading usually fixes it.</div><button class="btn pri" onclick="location.reload()">Reload the app</button>`; }
  }
  const n = signedIn && S.loaded ? openToPick() : 0, bd = $('badge');
  if (bd) { bd.textContent = n > 99 ? '99+' : n; bd.hidden = !n; }
  if (view.scrollTo) { const el = $('m-' + view.scrollTo); view.scrollTo = null; if (el) setTimeout(() => el.scrollIntoView({ block: 'center' }), 30); }
  countdown();
}

/* ---------- bracket tree: one person's whole bracket, full screen, landscape ---------- */
const TR = { CW: 150, BW: 128, BH: 22, PITCH: 25, TOP: 34 };
TR.W = 12 * TR.CW + TR.BW; TR.H = TR.TOP + 32 * TR.PITCH + 10;
const tside = (r, i) => r === 7 ? 'C' : i < CNT(r) / 2 ? 'L' : 'R';
const tx = (r, i) => { const sd = tside(r, i); return sd === 'C' ? 6 * TR.CW : sd === 'L' ? (r - 1) * TR.CW : (12 - (r - 1)) * TR.CW; };
const tyCache = {};
function ty(r, i) {
  const k = K(r, i); if (tyCache[k] != null) return tyCache[k];
  return tyCache[k] = r === 1 ? TR.TOP + (i % 32) * TR.PITCH : (ty(r - 1, 2 * i) + ty(r - 1, 2 * i + 1)) / 2;
}
const TVIEWS = {
  all: [-12, 0, TR.W + 24, TR.H + 6],
  q1: [-8, TR.TOP - 30, 4 * TR.CW + TR.BW + 16, 16 * TR.PITCH + 34],
  q2: [-8, TR.TOP + 16 * TR.PITCH - 22, 4 * TR.CW + TR.BW + 16, 16 * TR.PITCH + 26],
  q3: [8 * TR.CW - 8, TR.TOP - 30, 4 * TR.CW + TR.BW + 16, 16 * TR.PITCH + 34],
  q4: [8 * TR.CW - 8, TR.TOP + 16 * TR.PITCH - 22, 4 * TR.CW + TR.BW + 16, 16 * TR.PITCH + 26],
  fin: [4 * TR.CW - 16, ty(5, 0) - 190, 4 * TR.CW + TR.BW + 32, 380]
};
const T = { id: null, vb: null, anim: 0, drag: null };

function slotState(e, k, dead) {
  const p = e.pre[k], w = S.results.w[k];
  if (p == null) return 'none';
  if (w != null) return p === w ? 'hit' : 'miss';
  return dead.has(p) ? 'dead' : 'alive';
}
function treeSVG(e) {
  const dead = deadSet();
  let lines = '', boxes = '';
  const head = (r, x) => `<text class="tcol" x="${x + TR.BW / 2}" y="16" text-anchor="middle">${RN[r]}</text>`;
  for (let r = 1; r <= 6; r++) { boxes += head(r, (r - 1) * TR.CW) + head(r, (12 - (r - 1)) * TR.CW); }
  boxes += `<text class="tcol fin" x="${6 * TR.CW + TR.BW / 2}" y="${ty(7, 0) - 46}" text-anchor="middle">Final</text>`;
  for (let r = 1; r <= 7; r++) for (let i = 0; i < CNT(r); i++) {
    const k = K(r, i), x = tx(r, i), y = ty(r, i), st = slotState(e, k, dead), p = e.pre[k], sd = tside(r, i);
    if (r > 1) [2 * i, 2 * i + 1].forEach(c => {
      const cx = tx(r - 1, c), cy = ty(r - 1, c), csd = tside(r - 1, c);
      const x1 = csd === 'L' ? cx + TR.BW : cx, x2 = csd === 'L' ? x : x + TR.BW, mx = (x1 + x2) / 2;
      lines += `<path class="tl" style="--d:${r}" d="M${x1} ${cy}H${mx}V${y}H${x2}"/>`;
    });
    const fin = r === 7, h = fin ? 40 : TR.BH, top = y - h / 2;
    const label = p == null ? 'No pick' : fin ? P[p] : surname(p);
    const pts = st === 'hit' ? `<text class="tp" x="${x + TR.BW - 6}" y="${y + 4}" text-anchor="end">+${PTS[r]}</text>` : '';
    const strike = st === 'miss' || st === 'dead' ? `<line class="ts" x1="${x + 8}" x2="${x + 8 + Math.min(TR.BW - 30, label.length * (fin ? 9 : 7.2))}" y1="${y}" y2="${y}"/>` : '';
    boxes += `<g class="tb ${st}${fin ? ' champ' : ''}" style="--d:${r}" data-k="${k}"><rect x="${x}" y="${top}" width="${TR.BW}" height="${h}" rx="${fin ? 10 : 5}"/>`
      + `<text class="tn" x="${x + 8}" y="${y + (fin ? 6 : 4.5)}">${esc(label)}</text>${strike}${pts}</g>`;
  }
  return `<svg id="tsvg" viewBox="${TVIEWS.all.join(' ')}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Bracket">${lines}${boxes}</svg>`;
}

function openTree(id) {
  T.id = id;
  let el = $('tree');
  if (!el) { el = document.createElement('div'); el.id = 'tree'; el.className = 'tree'; document.body.appendChild(el); }
  const e = entryOf(id), dead = deadSet(), s = score(e, dead);
  let alive = 0; for (const k in e.pre) if (S.results.w[k] == null && !dead.has(e.pre[k])) alive++;
  const champ = e.pre['7-0'];
  el.innerHTML = `<div class="tree-in" id="treeIn">
    <div class="tbar"><div class="tname"><b>${esc(id === S.meId ? 'Your bracket' : nameOf(id))}</b><span>${s.pre} pts, ${s.preC} right, ${alive} alive, max ${s.pre + s.left}${champ != null ? `. Champion: <i class="${dead.has(champ) ? 'gone' : 'ok'}">${esc(P[champ])}</i>` : ''}</span></div>
      <div class="tviews">${[['all', 'Whole'], ['q1', 'Q1'], ['q2', 'Q2'], ['q3', 'Q3'], ['q4', 'Q4'], ['fin', 'Finals']].map(([v, l]) => `<button data-tv="${v}" class="${v === 'all' ? 'on' : ''}">${l}</button>`).join('')}</div>
      <button class="tx" data-tclose aria-label="Close">✕</button></div>
    <div class="tlegend"><span class="hit">Right</span><span class="miss">Wrong</span><span class="dead">Out already</span><span class="alive">Still alive</span><span class="hint">Drag to move. Tap a match for details.</span></div>
    <div class="tstage" id="tstage">${treeSVG(e)}</div><div class="ttip" id="ttip" hidden></div></div>`;
  T.vb = TVIEWS.all.slice();
  el.hidden = false; document.body.classList.add('treeopen');
  fitTree();
  el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
}
function closeTree() { const el = $('tree'); if (el) { el.hidden = true; el.innerHTML = ''; } document.body.classList.remove('treeopen'); T.id = null; }
function rotated() { return innerHeight > innerWidth && innerWidth < 700; }
function fitTree() {
  const el = $('tree'); if (!el || el.hidden) return;
  el.style.setProperty('--W', innerWidth + 'px'); el.style.setProperty('--H', innerHeight + 'px');
  el.classList.toggle('rot', rotated());
}
function setVB(v) { T.vb = v; const s = $('tsvg'); if (s) s.setAttribute('viewBox', v.map(n => n.toFixed(1)).join(' ')); }
function glide(to) {
  cancelAnimationFrame(T.anim);
  const from = T.vb.slice(), t0 = performance.now(), dur = matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 520;
  const step = t => { const q = Math.min(1, (t - t0) / dur), e = q < .5 ? 2 * q * q : 1 - Math.pow(-2 * q + 2, 2) / 2;
    setVB(from.map((f, j) => f + (to[j] - f) * e)); if (q < 1) T.anim = requestAnimationFrame(step); };
  T.anim = requestAnimationFrame(step);
}
function treeTip(k) {
  const tip = $('ttip'); if (!tip) return;
  const [r, i] = k.split('-').map(Number), e = entryOf(T.id), p = e.pre[k], a = actual(r, i), w = S.results.w[k], s = S.results.s[k], dead = deadSet();
  const who = T.id === S.meId ? 'You' : nameOf(T.id);
  let h = `<b>${RN[r]}</b><span>${esc(who)} picked ${p == null ? 'nobody' : '<b>' + esc(P[p]) + '</b>'}.</span>`;
  if (w != null) { const l = a.find(x => x !== w); h += `<span>${esc(P[w])} beat ${esc(P[l])}${s ? ' ' + esc(s) : ''}. ${p === w ? `<i class="ok">+${PTS[r]}</i>` : '<i class="no">No points</i>'}</span>`; }
  else if (a[0] != null && a[1] != null) h += `<span>Real match: ${esc(P[a[0]])} v ${esc(P[a[1]])}. ${p != null && dead.has(p) ? '<i class="no">Their pick is already out.</i>' : `Worth ${PTS[r]} if right.`}</span>`;
  else h += `<span>${p != null && dead.has(p) ? '<i class="no">Their pick is already out.</i>' : `Players not decided yet. Worth ${PTS[r]} if right.`}</span>`;
  tip.innerHTML = h; tip.hidden = false;
}
document.addEventListener('click', ev => {
  if (ev.target.closest('[data-tclose]')) return closeTree();
  const v = ev.target.closest('[data-tv]');
  if (v) { document.querySelectorAll('[data-tv]').forEach(b => b.classList.toggle('on', b === v)); $('ttip').hidden = true; glide(TVIEWS[v.dataset.tv]); }
});
document.addEventListener('keydown', ev => { if (ev.key === 'Escape' && T.id) closeTree(); });
window.addEventListener('resize', fitTree);
document.addEventListener('pointerdown', ev => {
  const st = ev.target.closest('#tstage'); if (!st) return;
  T.drag = { x: ev.clientX, y: ev.clientY, vb: T.vb.slice(), moved: false, box: ev.target.closest('.tb') };
  st.setPointerCapture(ev.pointerId);
});
document.addEventListener('pointermove', ev => {
  if (!T.drag) return;
  let dx = ev.clientX - T.drag.x, dy = ev.clientY - T.drag.y;
  if (Math.abs(dx) + Math.abs(dy) > 6) T.drag.moved = true;
  if (!T.drag.moved) return;
  if ($('tree').classList.contains('rot')) [dx, dy] = [dy, -dx];
  const s = $('tsvg'), k = Math.max(T.drag.vb[2] / s.clientWidth, T.drag.vb[3] / s.clientHeight);
  const v = T.drag.vb;
  setVB([Math.min(TR.W - v[2] * .3, Math.max(-v[2] * .7, v[0] - dx * k)), Math.min(TR.H - v[3] * .3, Math.max(-v[3] * .7, v[1] - dy * k)), v[2], v[3]]);
});
document.addEventListener('pointerup', ev => {
  if (!T.drag) return;
  const moved = T.drag.moved, g = T.drag.box; T.drag = null;
  if (moved) return;
  if (g) treeTip(g.dataset.k); else { const tip = $('ttip'); if (tip) tip.hidden = true; }
});

/* ---------------------------------------------------------------- events */
document.addEventListener('click', async ev => {
  const b = ev.target.closest('[data-act]'); if (!b || b.disabled) return;
  const a = b.dataset.act, r = +b.dataset.r, i = +b.dataset.i, p = +b.dataset.p, k = K(r, i);
  if (a === 'tab') { view.tab = b.dataset.v; if (b.dataset.v === 'picks') view.viewing = null; }
  else if (a === 'auth') { view.auth = b.dataset.v; S.error = ''; }
  else if (a === 'mode') view.mode = b.dataset.v;
  else if (a === 'day') view.day = b.dataset.v;
  else if (a === 'player') { const v = b.dataset.p; view.player = v === '' ? null : +v; view.tab = 'players'; if (v !== '') view.pq = ''; window.scrollTo(0, 0); }
  else if (a === 'tree') { openTree(b.dataset.id); return; }
  else if (a === 'edit') { view.edit = !view.edit; S.error = ''; }
  else if (a === 'goedit') { view.tab = 'results'; view.edit = true; window.scrollTo(0, 0); }
  else if (a === 'intro') LS.set('app.intro', 1);
  else if (a === 'todo') { view.mode = b.dataset.mode; view.round = +b.dataset.r; view.scrollTo = b.dataset.k || null; if (!view.scrollTo) window.scrollTo(0, 0); }
  else if (a === 'gopick') { const kk = b.dataset.k; view.tab = 'picks'; view.viewing = null; view.mode = 'roll'; view.round = +kk.split('-')[0]; view.scrollTo = kk; }
  else if (a === 'resetmanual') {
    if (b.dataset.confirm !== '1') { b.dataset.confirm = '1'; b.textContent = 'Tap again to confirm'; return; }
    b.disabled = true; b.textContent = 'Re-checking with the feed…';
    try { const d = await api('resetManual', { adminKey: S.adminKey }); apply(d); okNote(`Handed ${d.cleared} result${d.cleared === 1 ? '' : 's'} back to the feed and re-checked those days.`); } catch (e) { alertNote(e.message); }
  }
  else if (a === 'round') view.round = +b.dataset.v;
  else if (a === 'tmode') view.tmode = b.dataset.v;
  else if (a === 'viewp') { view.viewing = b.dataset.id === S.meId ? null : b.dataset.id; view.tab = 'picks'; }
  else if (a === 'back') view.viewing = null;
  else if (a === 'retry') { S.error = ''; render(); return refresh(); }
  else if (a === 'pick') { if (mine.pre[k] === p) delete mine.pre[k]; else { mine.pre[k] = p; flash(k, p); } validatePre(mine); meSave.touch(); }
  else if (a === 'seeds') {
    const R = view.round;
    for (let j = 0; j < CNT(R); j++) {
      const kk = K(R, j); if (mine.pre[kk] != null) continue;
      const [x, y] = predicted(mine, R, j); if (x == null || y == null) continue;
      const sx = SEED[x], sy = SEED[y];
      if (sx && sy) mine.pre[kk] = sx < sy ? x : y; else if (sx) mine.pre[kk] = x; else if (sy) mine.pre[kk] = y;
    }
    meSave.touch();
  }
  else if (a === 'clearr') { for (let j = 0; j < CNT(view.round); j++) delete mine.pre[K(view.round, j)]; validatePre(mine); meSave.touch(); }
  else if (a === 'rpick') { const c = mine.roll[k]; if (c && c.w === p) delete mine.roll[k]; else { mine.roll[k] = { w: p, s: '' }; flash(k, p); } meSave.touch(); }
  else if (a === 'rscore') { const c = mine.roll[k]; if (!c) return; c.s = c.s === b.dataset.s ? '' : b.dataset.s; meSave.touch(); }
  else if (a === 'res') { if (S.results.w[k] === p) { delete S.results.w[k]; delete S.results.s[k]; } else { S.results.w[k] = p; S.results.s[k] = ''; } delete S.results.a[k]; S.results.t[k] = new Date().toISOString(); validateRes(S.results); resSave.touch(); }
  else if (a === 'ress') { S.results.s[k] = S.results.s[k] === b.dataset.s ? '' : b.dataset.s; delete S.results.a[k]; resSave.touch(); }
  else if (a === 'syncnow') {
    b.disabled = true; b.textContent = 'Checking…';
    try { apply(await api('syncNow', { adminKey: S.adminKey })); S.error = ''; } catch (e) { S.error = e.message; }
  }
  else if (a === 'unadmin') { S.adminKey = ''; LS.del('app.admin'); }
  else if (a === 'signout') { await meSave.flush(); signOut(); return; }
  else if (a === 'pin') view.resetFor = b.dataset.id;
  else if (a === 'pincancel') view.resetFor = null;
  else if (a === 'pinsave') {
    const pin = ($('np').value || '').trim();
    try { await api('resetPin', { adminKey: S.adminKey, playerId: b.dataset.id, pin }); view.resetFor = null; alertNote(`PIN reset. Tell them their new PIN is ${pin}.`); }
    catch (e) { alertNote(e.message); }
  }
  else if (a === 'fill') {
    if (b.dataset.confirm !== '1') { b.dataset.confirm = '1'; b.textContent = 'Tap again to fill'; return; }
    try {
      const d = await api('fillRolling', { adminKey: S.adminKey, playerId: b.dataset.id, round: 1, score: '3-1' });
      apply(d); okNote(`Filled ${d.filled} empty Round 1 pick${d.filled === 1 ? '' : 's'} for ${nameOf(b.dataset.id)} from their bracket, all 3-1.`);
    } catch (e) { alertNote(e.message); }
  }
  else if (a === 'fillseeds') {
    if (b.dataset.confirm !== '1') { b.dataset.confirm = '1'; b.textContent = 'Tap again to fill'; return; }
    try { const d = await api('fillSeeds', { adminKey: S.adminKey, playerId: b.dataset.id }); apply(d); okNote(`Filled ${d.filled} empty bracket pick${d.filled === 1 ? '' : 's'} for ${nameOf(b.dataset.id)}: higher seed wins, or the player higher up the draw if neither is seeded.`); } catch (e) { alertNote(e.message); }
  }
  else if (a === 'remove') {
    if (b.dataset.confirm !== '1') { b.dataset.confirm = '1'; b.textContent = 'Tap again to remove'; return; }
    try { apply(await api('removePlayer', { adminKey: S.adminKey, playerId: b.dataset.id })); } catch (e) { alertNote(e.message); }
  }
  else return;
  render();
});
function flash(k, p) { view.flash = k + ':' + p; setTimeout(() => { if (view.flash === k + ':' + p) view.flash = null; }, 400); }
function alertNote(msg) { S.error = msg; render(); setTimeout(() => { if (S.error === msg) { S.error = ''; } }, 8000); }
function okNote(msg) { S.notice = msg; render(); setTimeout(() => { if (S.notice === msg) { S.notice = ''; softRender(); } }, 8000); }

document.addEventListener('input', ev => {
  if (ev.target.id === 'pq') { view.pq = ev.target.value; const l = $('plist'); if (l) l.innerHTML = view.pq || view.player == null ? playerList() : ''; return; } if (ev.target.id === 'nick') { mine.name = ev.target.value.slice(0, 24); if (mine.name.trim()) meSave.touch(); } });
document.addEventListener('change', async ev => {
  const t = ev.target;
  if (t.id === 'tb') { mine.tb = t.value; meSave.touch(); }
  else if (t.dataset.lock && t.value) {
    const locks = {}; for (let r = 1; r <= 7; r++) locks[r] = new Date(lockAt(r)).toISOString();
    locks[t.dataset.lock] = new Date(t.value).toISOString();
    try { apply(await api('setLocks', { adminKey: S.adminKey, locks })); } catch (e) { S.error = e.message; }
    render();
  }
});
document.addEventListener('submit', async ev => {
  ev.preventDefault();
  const f = ev.target, fd = Object.fromEntries(new FormData(f));
  const btn = f.querySelector('button[type=submit]'); if (btn) btn.disabled = true;
  try {
    if (f.id === 'authf') {
      const d = await api(view.auth === 'join' ? 'join' : 'login', { code: fd.code, name: fd.name, pin: fd.pin });
      S.token = d.token; LS.set('app.token', d.token); S.error = ''; view.tab = 'picks'; render(); await refresh(); return;
    }
    if (f.id === 'adminf') {
      const key = String(fd.key || '').trim();
      await api('admin', { adminKey: key });
      S.adminKey = key; LS.set('app.admin', key); S.error = '';
    }
  } catch (e) { S.error = e.message; }
  if (btn) btn.disabled = false;
  render();
});

/* ------------------------------------------------------------------ start */
drawBoard();
render();
refresh();
setInterval(countdown, 30000);
setInterval(() => { if (document.visibilityState === 'visible') refresh(); }, 60000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refresh(); });
window.addEventListener('pagehide', () => { meSave.flush(); });
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
