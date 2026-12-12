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
const view = { tab: 'picks', mode: 'pre', round: 1, tmode: 'all', viewing: null, auth: 'join', resetFor: null };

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
    if (o.pick === p && o.mark) {
      if (w != null) tail += p === w ? `<span class="pts ok">+${PTS[r] + (o.score && o.score === s ? BON[r] : 0)}</span>` : '<span class="pts no">0</span>';
      else if (out) tail += '<span class="pts no">Out</span>';
    }
    if (tail && !tail.startsWith('<span class="sets"')) tail = tail.replace('<span class="pts', '<span style="margin-left:auto" class="pts');
    return `<button class="${cls.join(' ')}" data-act="${o.act}" data-r="${r}" data-i="${i}" data-p="${p}" ${o.dis ? 'disabled' : ''}>${DART}<span class="sd">${SEED[p] || ''}</span><span class="nmw"><span class="nm">${esc(P[p])}</span>${back ? `<span class="cnt">${back.c[p] || 0} of ${back.total} ${o.backing === 'pre' ? 'backed' : 'picked'}</span>` : ''}</span>${tail}</button>`;
  }).join('');
  if (o.scores && o.pick != null) {
    if (o.dis) rows += o.score ? `<div class="sc"><span>${o.label}</span><b class="chip on" style="display:grid;place-items:center">${esc(o.score)}</b></div>` : '';
    else rows += `<div class="sc"><span>${o.label}</span>${scoreOpts(r).map(x => `<button class="chip ${o.score === x ? 'on' : ''}" data-act="${o.sact}" data-r="${r}" data-i="${i}" data-s="${x}">${x}</button>`).join('')}</div>`;
  }
  return `<div class="m"><div class="mh">${head}<span>${r < 5 ? 'Match ' + (i + 1) : RN[r].replace(/s$/, '')}</span></div>${rows}</div>`;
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

function picksView() {
  const vid = view.viewing, e = vid ? entryOf(vid) : mine, m = view.mode, r = view.round;
  let h = '';
  if (!LIVE) h += '<div class="note">Demo mode: picks save in this browser only. Add the Apps Script URL to config.js to play for real.</div>';
  if (S.error) h += `<div class="note err">${esc(S.error)}</div>`;
  h += vid ? `<div class="note row"><span>Viewing <b>${esc(nameOf(vid))}</b>'s picks</span><button class="btn" data-act="back">Back to mine</button></div>`
    : '';
  h += `<div class="seg">${[['pre', 'Before it starts', isLocked('pre') ? 'Locked' : 'Locks ' + fmt(lockAt('pre'))], ['roll', 'Round by round', 'Pick each round as it comes']].map(([v, a, b]) => `<button data-act="mode" data-v="${v}" class="${m === v ? 'on' : ''}"><b>${a}</b><small>${b}</small></button>`).join('')}</div>`;
  const champ = e.pre['7-0'];
  if (m === 'pre' && champ != null && !(vid && !isLocked('pre'))) h += `<div class="champ">${CUP}<div><small>${vid ? 'Their' : 'Your'} champion</small><b>${esc(P[champ])}</b></div></div>`;
  h += rail(e, m);
  const key = m === 'pre' ? 'pre' : r, locked = isLocked(key), dis = locked || !!vid, dead = deadSet();
  h += `<h2>${RN[r]}</h2>`;
  if (m === 'pre') {
    h += `<p class="sub">${locked ? 'Bracket locked.' : 'Pick a winner in every match. Later rounds fill from your own picks.'} <b>${PTS[r]} point${PTS[r] > 1 ? 's' : ''}</b> per correct winner.</p>`;
    if (vid && !locked) return h + `<p class="empty">Hidden until picks lock on ${fmt(lockAt('pre'))}.</p>`;
    if (!dis) h += `<div class="tools"><button class="btn" data-act="seeds">Fill blanks with the seeds</button><button class="btn" data-act="clearr">Clear ${RS[r]}</button></div>`;
    h += grid(r, i => card(r, i, predicted(e, r, i), { act: 'pick', pick: e.pre[K(r, i)], dis, mark: true, dead }));
    if (r === 7) h += `<label class="fld tb"><span>Tie-break: set score of the final</span><select id="tb" ${dis ? 'disabled' : ''}><option value="">Pick a score</option>${scoreOpts(7).map(x => `<option ${e.tb === x ? 'selected' : ''}>${x}</option>`).join('')}</select></label>`;
  } else {
    const feed = S.sync && S.sync.on;
    h += `<p class="sub">${feed ? 'Each match locks when it starts.' : (locked ? 'Locked.' : `Locks ${fmt(lockAt(r))}.`)} Real matchups only. <b>${PTS[r]}</b> for the winner, <b>+${BON[r]}</b> for the exact set score (best of ${2 * WIN[r] - 1}).${vid ? ' Their picks show as each match starts.' : ''}</p>`;
    let any = false; for (let i = 0; i < CNT(r); i++) { const a = actual(r, i); if (a[0] != null || a[1] != null) any = true; }
    if (!any) return h + `<p class="empty">${RN[r]} matchups appear here as ${RN[r - 1]} results come in.</p>`;
    h += grid(r, i => {
      const k = K(r, i), p = e.roll[k] || {}, a = actual(r, i), ok = a[0] != null && a[1] != null, shut = rollLocked(k);
      const hint = !ok ? '' : shut ? (vid && !p.w ? 'No pick' : 'Locked') : S.times[k] ? 'Locks ' + fmtShort(new Date(S.times[k]).getTime()) : feed ? 'Open until it starts' : 'Locks ' + fmtShort(lockAt(r));
      return card(r, i, a, { act: 'rpick', pick: p.w, score: p.s, dis: !!vid || shut || !ok, mark: true, scores: true, sact: 'rscore', label: 'Set score', hint, backing: 'roll' });
    });
  }
  return h;
}

function resultsView() {
  const r = view.round, ed = isAdmin(), sy = S.sync || {};
  let h = `<h2>Results</h2><p class="sub">${sy.on ? 'Results and live scores arrive from the feed every 30 minutes during play.' : 'Entered by the scorer as matches finish.'}${isLocked('pre') ? ' Under each player: how many of the group backed them in their bracket.' : ''}${ed ? ' Scorer mode: tap a winner, then the set score, to add or correct one by hand. Your entries always win over the feed.' : ''}</p>`;
  if (ed) h += `<p class="ss" id="ss">${esc(saveState)}</p>`;
  h += rail(mine, 'res') + `<h2>${RN[r]}</h2>`;
  let any = false; for (let i = 0; i < CNT(r); i++) { const a = actual(r, i); if (a[0] != null || a[1] != null) any = true; }
  if (!any) return h + `<p class="empty">No ${RN[r]} matchups yet.</p>`;
  return h + grid(r, i => { const k = K(r, i), a = actual(r, i); return card(r, i, a, { act: 'res', pick: S.results.w[k], score: S.results.s[k], dis: !ed || a[0] == null || a[1] == null, scores: ed, sact: 'ress', label: 'Sets', backing: 'pre', hint: S.times[k] && S.results.w[k] == null ? fmtShort(new Date(S.times[k]).getTime()) : '' }); });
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
  if (!ed) h += `<p class="sub">Enter the scorer key to fix results, move start times and reset PINs.</p><form id="adminf" class="eb"><label class="fld"><span>Scorer key</span><input name="key" autocomplete="off" autocapitalize="characters"></label><button class="btn" type="submit">Unlock</button></form>`;
  else {
    h += `<p class="sub">Scorer mode is on for this phone. Moving Round 1 also moves the bracket lock.</p><h3>Round start times</h3><div class="lk">`;
    for (let r = 1; r <= 7; r++) {
      const d = new Date(lockAt(r)), p = n => String(n).padStart(2, '0'), loc = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
      h += `<label class="lkr"><span>${RN[r]}</span><input type="datetime-local" data-lock="${r}" value="${loc}"></label>`;
    }
    h += `</div>`;
    if (LIVE) h += `<h3>Players</h3>` + S.players.map(p => `<div class="pr"><span>${esc(p.name)}</span>${view.resetFor === p.id ? `<input id="np" inputmode="numeric" maxlength="4" placeholder="New PIN"><button class="btn pri" data-act="pinsave" data-id="${esc(p.id)}">Save PIN</button><button class="btn" data-act="pincancel">Cancel</button>` : `<button class="btn" data-act="pin" data-id="${esc(p.id)}">Reset PIN</button><button class="btn" data-act="fill" data-id="${esc(p.id)}">Fill Round 1 from bracket (3-1)</button><button class="btn" data-act="remove" data-id="${esc(p.id)}">Remove</button>`}</div>`).join('');
    h += `<p style="margin-top:14px"><button class="btn" data-act="unadmin">Turn off scorer mode</button></p>`;
  }
  h += `</section>`;
  return h + `<p class="sub">Draw as made on 30 November 2026. 128 players, all starting in Round 1.</p>`;
}

/* the board in the hero, drawn to proper proportions */
function drawBoard() {
  const ORDER = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];
  const c = 200, pt = (r, a) => [c + r * Math.cos(a), c + r * Math.sin(a)].map(v => v.toFixed(2)).join(' ');
  const sector = (r0, r1, a0, a1, fill) => `<path d="M${pt(r1, a0)}A${r1} ${r1} 0 0 1 ${pt(r1, a1)}L${pt(r0, a1)}A${r0} ${r0} 0 0 0 ${pt(r0, a0)}Z" fill="${fill}"/>`;
  let s = `<svg viewBox="0 0 400 400"><defs><radialGradient id="lit" cx="35%" cy="30%" r="80%"><stop offset="0" stop-color="#fff" stop-opacity=".18"/><stop offset=".6" stop-color="#fff" stop-opacity="0"/></radialGradient></defs><circle cx="200" cy="200" r="199" fill="#0c120e"/><circle cx="200" cy="200" r="199" fill="none" stroke="#2b3f33" stroke-width="2"/>`;
  ORDER.forEach((n, i) => {
    const a0 = (-90 - 9 + i * 18) * Math.PI / 180, a1 = a0 + 18 * Math.PI / 180, dark = i % 2 === 0;
    const single = dark ? '#18121c' : '#ead9a8', ring = dark ? '#d8263a' : '#14935a';
    s += sector(160, 170, a0, a1, ring) + sector(107, 160, a0, a1, single) + sector(97, 107, a0, a1, ring) + sector(16, 97, a0, a1, single);
    const [x, y] = pt(184, (a0 + a1) / 2).split(' ');
    s += `<text x="${x}" y="${y}" fill="#f1f7f2" font-family="Archivo, Arial Narrow, sans-serif" font-stretch="62%" font-weight="800" font-size="22" text-anchor="middle" dominant-baseline="central">${n}</text>`;
  });
  s += '<circle cx="200" cy="200" r="16" fill="#14935a"/><circle cx="200" cy="200" r="6.4" fill="#d8263a"/>';
  [6.4, 16, 97, 107, 160, 170].forEach(r => { s += `<circle cx="200" cy="200" r="${r}" fill="none" stroke="#cfc6b4" stroke-opacity=".55" stroke-width=".8"/>`; });
  for (let i = 0; i < 20; i++) { const a = (-99 + i * 18) * Math.PI / 180; s += `<path d="M${pt(16, a)}L${pt(170, a)}" stroke="#cfc6b4" stroke-opacity=".55" stroke-width=".8"/>`; }
  s += '<circle cx="200" cy="200" r="199" fill="url(#lit)"/>';
  // three darts in the treble 20
  [[-96, 104], [-90, 101], [-85, 103]].forEach(([deg, r], j) => {
    const a = deg * Math.PI / 180, [x, y] = pt(r, a).split(' ').map(Number);
    s += `<g transform="translate(${x} ${y}) rotate(${-30 + j * 14})"><path d="M0 0l-2 -6" stroke="#ddd" stroke-width="1.6"/><rect x="-3.2" y="-30" width="6.4" height="24" rx="3" fill="#2b2b33"/><rect x="-3.2" y="-26" width="6.4" height="3" fill="#f5c04a"/><path d="M0 -30v-10" stroke="#888" stroke-width="2"/><path d="M0 -40l-9 -16h18z" fill="#f0283f" opacity=".95"/></g>`;
  });
  $('board').innerHTML = s + '</svg>';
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
  else $('app').innerHTML = { picks: picksView, results: resultsView, table: tableView, rules: rulesView }[view.tab]();
  countdown();
}

/* ---------------------------------------------------------------- events */
document.addEventListener('click', async ev => {
  const b = ev.target.closest('[data-act]'); if (!b || b.disabled) return;
  const a = b.dataset.act, r = +b.dataset.r, i = +b.dataset.i, p = +b.dataset.p, k = K(r, i);
  if (a === 'tab') { view.tab = b.dataset.v; if (b.dataset.v === 'picks') view.viewing = null; }
  else if (a === 'auth') { view.auth = b.dataset.v; S.error = ''; }
  else if (a === 'mode') view.mode = b.dataset.v;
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

document.addEventListener('input', ev => { if (ev.target.id === 'nick') { mine.name = ev.target.value.slice(0, 24); if (mine.name.trim()) meSave.touch(); } });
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
