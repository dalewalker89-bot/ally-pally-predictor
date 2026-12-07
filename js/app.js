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
const S = { token: LS.get('app.token', ''), adminKey: LS.get('app.admin', ''), meId: null, players: [], results: { w: {}, s: {} }, locks: {}, loaded: false, error: '', skew: 0 };
let mine = { name: '', pre: {}, roll: {}, tb: '' };
let saveState = '';
const view = { tab: 'picks', mode: 'pre', round: 1, tmode: 'all', viewing: null, auth: 'join', resetFor: null };

const now = () => Date.now() + S.skew;
const lockAt = key => new Date(S.locks[key] || DEF_LOCKS[key]).getTime();
const isLocked = key => now() >= lockAt(key);
const isAdmin = () => !!S.adminKey;

/* ------------------------------------------------------------- bracket */
const actual = (r, i, res = S.results) => r === 1 ? [2 * i, 2 * i + 1] : [res.w[K(r - 1, 2 * i)], res.w[K(r - 1, 2 * i + 1)]];
const predicted = (e, r, i) => r === 1 ? [2 * i, 2 * i + 1] : [e.pre[K(r - 1, 2 * i)], e.pre[K(r - 1, 2 * i + 1)]];
function validatePre(e) { for (let r = 1; r <= 7; r++) for (let i = 0; i < CNT(r); i++) { const k = K(r, i), v = e.pre[k]; if (v != null && !predicted(e, r, i).includes(v)) delete e.pre[k]; } }
function validateRes(res) { for (let r = 1; r <= 7; r++) for (let i = 0; i < CNT(r); i++) { const k = K(r, i), v = res.w[k]; if (v != null && !actual(r, i, res).includes(v)) { delete res.w[k]; delete res.s[k]; } } }
function deadSet() { const d = new Set(); for (let r = 1; r <= 7; r++) for (let i = 0; i < CNT(r); i++) { const w = S.results.w[K(r, i)]; if (w == null) continue; actual(r, i).forEach(p => { if (p != null && p !== w) d.add(p); }); } return d; }
const norm = e => Object.assign({ name: '', pre: {}, roll: {}, tb: '' }, e || {}, { pre: (e && e.pre) || {}, roll: (e && e.roll) || {} });
const entryOf = id => id === S.meId ? mine : norm(S.players.find(p => p.id === id));
const nameOf = id => (entryOf(id).name || '').trim() || 'Someone';

function score(e, dead) {
  const o = { pre: 0, preC: 0, left: 0, tb: false, roll: 0, rollC: 0, ex: 0 };
  for (let r = 1; r <= 7; r++) for (let i = 0; i < CNT(r); i++) {
    const k = K(r, i), v = e.pre[k]; if (v == null) continue; const w = S.results.w[k];
    if (w != null) { if (v === w) { o.pre += PTS[r]; o.preC++; } } else if (!dead.has(v)) o.left += PTS[r];
  }
  o.tb = !!(e.tb && S.results.s['7-0'] && e.tb === S.results.s['7-0']);
  for (const k in e.roll) {
    const [r, i] = k.split('-').map(Number), p = e.roll[k], w = S.results.w[k];
    if (w == null || !p || !actual(r, i).includes(p.w)) continue;
    if (p.w === w) { o.roll += PTS[r]; o.rollC++; if (p.s && p.s === S.results.s[k]) { o.roll += BON[r]; o.ex++; } }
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
  S.results = { w: (data.results && data.results.w) || {}, s: (data.results && data.results.s) || {} };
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
const resSave = saver(() => api('setResults', { adminKey: S.adminKey, results: S.results }), 'results');

async function refresh() {
  if ((LIVE && !S.token) || meSave.dirty || resSave.dirty) return;
  try { apply(await api('load')); } catch (e) { S.error = e.message; }
  softRender();
}
function softRender() { const a = document.activeElement; if (!a || !['nick', 'np'].includes(a.id)) render(); }
function signOut() { S.token = ''; S.meId = null; S.players = []; S.loaded = false; LS.del('app.token'); render(); }

/* ----------------------------------------------------------------- views */
function chips(e, mode) {
  let h = '<div class="rc">';
  for (let r = 1; r <= 7; r++) {
    let n = 0, t = CNT(r);
    for (let i = 0; i < CNT(r); i++) {
      const k = K(r, i);
      if (mode === 'pre') { if (e.pre[k] != null) n++; } else if (mode === 'roll') { if (e.roll[k]) n++; } else if (S.results.w[k] != null) n++;
    }
    if (mode === 'roll') { t = 0; for (let i = 0; i < CNT(r); i++) { const a = actual(r, i); if (a[0] != null && a[1] != null) t++; } }
    h += `<button data-act="round" data-v="${r}" class="${view.round === r ? 'on' : ''} ${t && n === t ? 'full' : ''}"><b>${RS[r]}</b><small>${t ? n + '/' + t : '–'}</small></button>`;
  }
  return h + '</div>';
}
function card(r, i, pl, o) {
  const k = K(r, i), w = S.results.w[k], s = S.results.s[k], acts = actual(r, i);
  const head = w != null ? `<span>${esc(P[w])} won${s ? ' ' + esc(s) : ''}</span>` : '<span></span>';
  let rows = pl.map(p => {
    if (p == null) return '<div class="pl tbd"><span class="sd"></span><span class="nm">To be decided</span></div>';
    const lost = w != null && p !== w && acts.includes(p), out = o.dead && o.dead.has(p) && !lost && p !== w;
    const cls = ['pl']; if (o.pick === p) cls.push('on'); if (w != null && p === w) cls.push('won'); if (lost) cls.push('lost'); if (out) cls.push('out');
    let mk = '';
    if (o.pick === p && o.mark) {
      if (w != null) mk = p === w ? `<span class="mk ok">+${PTS[r] + (o.score && o.score === s ? BON[r] : 0)}</span>` : '<span class="mk no">✗</span>';
      else if (out) mk = '<span class="mk no">✗</span>';
    }
    return `<button class="${cls.join(' ')}" data-act="${o.act}" data-r="${r}" data-i="${i}" data-p="${p}" ${o.dis ? 'disabled' : ''}><span class="sd">${SEED[p] || ''}</span><span class="nm">${esc(P[p])}</span>${mk}</button>`;
  }).join('');
  if (o.scores && o.pick != null) {
    if (o.dis) rows += o.score ? `<div class="sc"><span>${o.label}:</span><b class="num">${esc(o.score)}</b></div>` : '';
    else rows += `<div class="sc"><span>${o.label}</span>${scoreOpts(r).map(x => `<button class="chip ${o.score === x ? 'on' : ''}" data-act="${o.sact}" data-r="${r}" data-i="${i}" data-s="${x}">${x}</button>`).join('')}</div>`;
  }
  return `<div class="m"><div class="mh">${head}<span>${r < 5 ? 'Match ' + (i + 1) : ''}</span></div>${rows}</div>`;
}
function grid(r, fn) {
  let h = '<div class="ml">'; const per = CNT(r) / 4;
  for (let i = 0; i < CNT(r); i++) { if (r <= 4 && i % per === 0) h += `<div class="qh">Quarter ${i / per + 1}</div>`; h += fn(i); }
  return h + '</div>';
}

function authView() {
  const j = view.auth === 'join';
  return `<div class="auth"><div class="seg"><button data-act="auth" data-v="join" class="${j ? 'on' : ''}"><b>Join</b><small>First time</small></button><button data-act="auth" data-v="login" class="${j ? '' : 'on'}"><b>Sign in</b><small>Been here before</small></button></div>
  ${S.error ? `<div class="note err">${esc(S.error)}</div>` : ''}
  <form id="authf">${j ? '<label class="fld"><span>Group code</span><input name="code" autocomplete="off" autocapitalize="characters" required></label>' : ''}
  <label class="fld"><span>Your name</span><input name="name" maxlength="24" autocomplete="nickname" required></label>
  <label class="fld"><span>4-digit PIN${j ? ' (you\'ll use it to sign in on another phone)' : ''}</span><input name="pin" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" autocomplete="${j ? 'new-password' : 'current-password'}" required></label>
  <button class="btn pri" type="submit">${j ? 'Join the game' : 'Sign in'}</button></form>
  <p class="sub" style="margin-top:14px">${j ? 'Get the group code from whoever sent you this link.' : 'Forgot your PIN? The scorer can reset it.'}</p></div>`;
}

function picksView() {
  const vid = view.viewing, e = vid ? entryOf(vid) : mine, m = view.mode, r = view.round;
  let h = '';
  if (!LIVE) h += '<div class="note">Demo mode: picks save in this browser only. Add the Apps Script URL to config.js to play for real.</div>';
  if (S.error) h += `<div class="note err">${esc(S.error)}</div>`;
  h += vid ? `<div class="note row"><span>Viewing <b>${esc(nameOf(vid))}</b>'s picks</span><button class="btn" data-act="back">Back to mine</button></div>`
    : `<div class="eb"><label class="fld"><span>Name on the table</span><input id="nick" maxlength="24" value="${esc(mine.name || '')}"></label><span class="ss" id="ss">${esc(saveState)}</span></div>`;
  h += `<div class="seg">${[['pre', 'Before it starts', isLocked('pre') ? 'Locked' : 'Locks ' + fmt(lockAt('pre'))], ['roll', 'Round by round', 'Pick each round as it comes']].map(([v, a, b]) => `<button data-act="mode" data-v="${v}" class="${m === v ? 'on' : ''}"><b>${a}</b><small>${b}</small></button>`).join('')}</div>`;
  h += chips(e, m);
  const key = m === 'pre' ? 'pre' : r, locked = isLocked(key), dis = locked || !!vid, dead = deadSet();
  h += `<h2>${RN[r]}</h2>`;
  if (m === 'pre') {
    const champ = e.pre['7-0'];
    h += `<p class="sub">${locked ? 'Bracket locked.' : 'Pick a winner in every match. Your later rounds fill from your own picks.'}${champ != null ? ` Champion pick: <b>${esc(P[champ])}</b>.` : ''} ${PTS[r]} point${PTS[r] > 1 ? 's' : ''} per correct winner.</p>`;
    if (vid && !locked) return h + `<p class="empty">Hidden until picks lock on ${fmt(lockAt('pre'))}.</p>`;
    if (!dis) h += `<div class="tools"><button class="btn" data-act="seeds">Fill blanks: seeds win</button><button class="btn" data-act="clearr">Clear ${RS[r]}</button></div>`;
    h += grid(r, i => card(r, i, predicted(e, r, i), { act: 'pick', pick: e.pre[K(r, i)], dis, mark: true, dead }));
    if (r === 7) h += `<label class="fld tb"><span>Tie-break: set score of the final</span><select id="tb" ${dis ? 'disabled' : ''}><option value="">Pick a score</option>${scoreOpts(7).map(x => `<option ${e.tb === x ? 'selected' : ''}>${x}</option>`).join('')}</select></label>`;
  } else {
    h += `<p class="sub">${locked ? 'Locked.' : `Locks ${fmt(lockAt(r))}.`} Matchups use the real results. ${PTS[r]} for the winner, +${BON[r]} for the exact set score (best of ${2 * WIN[r] - 1}).</p>`;
    if (vid && !locked) return h + `<p class="empty">Hidden until ${RN[r]} picks lock on ${fmt(lockAt(r))}.</p>`;
    let any = false; for (let i = 0; i < CNT(r); i++) { const a = actual(r, i); if (a[0] != null || a[1] != null) any = true; }
    if (!any) return h + `<p class="empty">${RN[r]} matchups appear here as ${RN[r - 1]} results come in.</p>`;
    h += grid(r, i => { const p = e.roll[K(r, i)] || {}, a = actual(r, i), ok = a[0] != null && a[1] != null;
      return card(r, i, a, { act: 'rpick', pick: p.w, score: p.s, dis: dis || !ok, mark: true, scores: true, sact: 'rscore', label: 'Set score' }); });
  }
  return h;
}

function resultsView() {
  const r = view.round, ed = isAdmin();
  let h = `<h2>Results</h2><p class="sub">${ed ? 'Scorer mode: tap the winner, then the set score. Everyone sees it on their next refresh.' : 'Entered by the scorer as matches finish.'}</p>`;
  if (ed) h += `<p class="ss" id="ss">${esc(saveState)}</p>`;
  h += chips(mine, 'res') + `<h2>${RN[r]}</h2>`;
  let any = false; for (let i = 0; i < CNT(r); i++) { const a = actual(r, i); if (a[0] != null || a[1] != null) any = true; }
  if (!any) return h + `<p class="empty">No ${RN[r]} matchups yet.</p>`;
  return h + grid(r, i => { const k = K(r, i), a = actual(r, i); return card(r, i, a, { act: 'res', pick: S.results.w[k], score: S.results.s[k], dis: !ed || a[0] == null || a[1] == null, scores: ed, sact: 'ress', label: 'Sets' }); });
}

function tableView() {
  const dead = deadSet();
  const rows = S.players.map(p => ({ id: p.id, name: nameOf(p.id), s: score(entryOf(p.id), dead), champ: entryOf(p.id).pre['7-0'], preN: p.id === S.meId ? Object.keys(mine.pre).length : p.preN }));
  const tm = view.tmode, pk = { all: x => [x.s.total, x.s.ex + (x.s.tb ? 1 : 0), x.s.preC + x.s.rollC], pre: x => [x.s.pre, x.s.tb ? 1 : 0, x.s.preC], roll: x => [x.s.roll, x.s.ex, x.s.rollC] }[tm];
  rows.sort((a, b) => { const A = pk(a), B = pk(b); for (let j = 0; j < 3; j++) if (A[j] !== B[j]) return B[j] - A[j]; return a.name.localeCompare(b.name); });
  let h = '';
  const fin = S.results.w['7-0'];
  if (rows.length && rows[0].s.total > 0) h += `<div class="win">${fin != null ? 'Closest of the lot' : 'Leading right now'}<b>${esc(rows[0].name)} · ${rows[0].s.total} pts</b>${fin != null ? `${esc(P[fin])} won the title ${esc(S.results.s['7-0'] || '')}.` : 'Combined score across both entries.'}</div>`;
  h += `<div class="seg">${[['all', 'Combined', 'Both entries'], ['pre', 'Before it starts', 'Full bracket'], ['roll', 'Round by round', 'Each round']].map(([v, a, b]) => `<button data-act="tmode" data-v="${v}" class="${tm === v ? 'on' : ''}"><b>${a}</b><small>${b}</small></button>`).join('')}</div>`;
  if (!rows.length) return h + '<p class="empty">No one has joined yet.</p>';
  const open = isLocked('pre');
  const head = { all: '<th class="n">Before</th><th class="n">Rolling</th><th class="n">Total</th>', pre: `<th class="hide-s">${open ? 'Champion' : 'Bracket'}</th><th class="n">Right</th><th class="n hide-s">Max</th><th class="n">Pts</th>`, roll: '<th class="n">Right</th><th class="n">Exact</th><th class="n">Pts</th>' }[tm];
  h += `<div class="scroll"><table class="tbl"><thead><tr><th></th><th>Name</th>${head}</tr></thead><tbody>`;
  rows.forEach((x, j) => {
    const s = x.s;
    const c = { all: `<td class="n">${s.pre}</td><td class="n">${s.roll}</td><td class="n big">${s.total}</td>`,
      pre: `<td class="hide-s">${open ? (x.champ != null ? esc(P[x.champ]) : '–') : `${x.preN || 0}/127 picked`}</td><td class="n">${s.preC}</td><td class="n hide-s">${s.pre + s.left}</td><td class="n big">${s.pre}</td>`,
      roll: `<td class="n">${s.rollC}</td><td class="n">${s.ex}</td><td class="n big">${s.roll}</td>` }[tm];
    h += `<tr data-act="viewp" data-id="${esc(x.id)}" class="${j === 0 ? 'lead' : ''}"><td class="pos">${j + 1}</td><td>${esc(x.name)}${x.id === S.meId ? ' <small style="color:var(--mut)">(you)</small>' : ''}</td>${c}</tr>`;
  });
  return h + '</tbody></table></div><p class="sub" style="margin-top:10px">Tap a name to see their picks. Picks stay hidden until each lock passes. Ties go to exact scores (or the final tie-break), then most correct winners.</p>';
}

function rulesView() {
  const ed = isAdmin();
  let h = S.error ? `<div class="note err">${esc(S.error)}</div>` : '';
  h += `<div class="prose"><h2>Two entries each</h2><ul>
<li><b>Before it starts:</b> predict the whole bracket, all 127 matches, before the first dart on ${fmt(lockAt('pre'))}. A busted pick stays busted.</li>
<li><b>Round by round:</b> once the real matchups for a round are known, pick each winner and the set score. Each round locks when it starts.</li>
<li>The table shows each entry and a combined total, so the closest predictor overall wins.</li></ul><h2>Points</h2></div>
<div class="scroll"><table class="rt"><thead><tr><th>Round</th><th>Format</th><th class="n">Winner</th><th class="n">Exact score</th><th>Picks lock</th></tr></thead><tbody>`;
  for (let r = 1; r <= 7; r++) {
    const d = new Date(lockAt(r)), p = n => String(n).padStart(2, '0'), loc = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
    h += `<tr><td>${RN[r]}</td><td>Best of ${2 * WIN[r] - 1} sets</td><td class="n">${PTS[r]}</td><td class="n">+${BON[r]}</td><td class="lk">${ed ? `<input type="datetime-local" data-lock="${r}" value="${loc}" aria-label="${RN[r]} lock time">` : fmt(d)}</td></tr>`;
  }
  h += `</tbody></table></div><p class="sub prose">Exact-score bonus is for the round-by-round entry only and needs the right winner. The server enforces every lock, so picks can't change after a round starts.</p>`;
  h += `<div class="box"><h2>Scorer</h2>`;
  if (!ed) h += `<p class="sub">Enter the scorer key to type in results, move lock times and reset PINs.</p><form id="adminf" class="eb"><label class="fld"><span>Scorer key</span><input name="key" autocomplete="off" autocapitalize="characters"></label><button class="btn" type="submit">Unlock</button></form>`;
  else {
    h += `<p class="sub">Scorer mode is on for this device. Lock times above are editable. Moving Round 1 also moves the before-it-starts lock.</p>`;
    if (LIVE) h += S.players.map(p => `<div class="pr"><span>${esc(p.name)}</span>${view.resetFor === p.id ? `<input id="np" inputmode="numeric" maxlength="4" placeholder="New PIN"><button class="btn pri" data-act="pinsave" data-id="${esc(p.id)}">Save PIN</button><button class="btn" data-act="pincancel">Cancel</button>` : `<button class="btn" data-act="pin" data-id="${esc(p.id)}">Reset PIN</button><button class="btn" data-act="remove" data-id="${esc(p.id)}">Remove</button>`}</div>`).join('');
    h += `<p><button class="btn" data-act="unadmin">Turn off scorer mode</button></p>`;
  }
  h += `</div>`;
  if (LIVE && S.token) h += `<p><button class="btn" data-act="signout">Sign out</button></p>`;
  return h + `<p class="sub">Draw as made on 30 November 2026. 128 players, all starting in Round 1.</p>`;
}

function countdown() {
  const t0 = now(); let lbl = 'All picks locked', when = '';
  for (let r = 1; r <= 7; r++) {
    const t = lockAt(r);
    if (t > t0) {
      const d = t - t0, dd = Math.floor(d / 864e5), hh = Math.floor(d % 864e5 / 36e5), mm = Math.floor(d % 36e5 / 6e4);
      when = dd ? `${dd}d ${hh}h` : hh ? `${hh}h ${mm}m` : `${mm}m`; lbl = (r === 1 ? 'Bracket + R1' : RS[r]) + ' picks lock in'; break;
    }
  }
  $('cd').innerHTML = when ? `${esc(lbl)}<b>${when}</b>` : esc(lbl);
  $('cdm').textContent = when ? `${lbl} ${when}` : lbl;
}

function render() {
  const signedIn = !LIVE || !!S.token;
  $('nav').hidden = !signedIn;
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
  else if (a === 'pick') { if (mine.pre[k] === p) delete mine.pre[k]; else mine.pre[k] = p; validatePre(mine); meSave.touch(); }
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
  else if (a === 'rpick') { const c = mine.roll[k]; if (c && c.w === p) delete mine.roll[k]; else mine.roll[k] = { w: p, s: '' }; meSave.touch(); }
  else if (a === 'rscore') { const c = mine.roll[k]; if (!c) return; c.s = c.s === b.dataset.s ? '' : b.dataset.s; meSave.touch(); }
  else if (a === 'res') { if (S.results.w[k] === p) { delete S.results.w[k]; delete S.results.s[k]; } else { S.results.w[k] = p; S.results.s[k] = ''; } validateRes(S.results); resSave.touch(); }
  else if (a === 'ress') { S.results.s[k] = S.results.s[k] === b.dataset.s ? '' : b.dataset.s; resSave.touch(); }
  else if (a === 'unadmin') { S.adminKey = ''; LS.del('app.admin'); }
  else if (a === 'signout') { await meSave.flush(); signOut(); return; }
  else if (a === 'pin') view.resetFor = b.dataset.id;
  else if (a === 'pincancel') view.resetFor = null;
  else if (a === 'pinsave') {
    const pin = ($('np').value || '').trim();
    try { await api('resetPin', { adminKey: S.adminKey, playerId: b.dataset.id, pin }); view.resetFor = null; alertNote(`PIN reset. Tell them their new PIN is ${pin}.`); }
    catch (e) { alertNote(e.message); }
  }
  else if (a === 'remove') {
    if (b.dataset.confirm !== '1') { b.dataset.confirm = '1'; b.textContent = 'Tap again to remove'; return; }
    try { apply(await api('removePlayer', { adminKey: S.adminKey, playerId: b.dataset.id })); } catch (e) { alertNote(e.message); }
  }
  else return;
  render();
});
function alertNote(msg) { S.error = msg; render(); setTimeout(() => { if (S.error === msg) { S.error = ''; } }, 8000); }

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
render();
refresh();
setInterval(countdown, 30000);
setInterval(() => { if (document.visibilityState === 'visible') refresh(); }, 60000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refresh(); });
window.addEventListener('pagehide', () => { meSave.flush(); });
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
