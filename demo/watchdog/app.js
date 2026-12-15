'use strict';
/* Watchdog admin page. No dependencies, no inline scripts or styles (the server sends a strict CSP).
   Everything is built with DOM calls, never innerHTML, so nothing from /status or the logs can inject markup. */

const $ = (s) => document.querySelector(s);

function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style') Object.assign(el.style, v);
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v);
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return el;
}
function mount(sel, ...nodes) { const el = $(sel); el.replaceChildren(...nodes.flat().filter(Boolean)); }

// ---------- formatting ----------------------------------------------------------------------------------------------
function dur(s) {
  if (s == null) return '?';
  s = Math.round(s);
  if (s < 90) return s + ' s';
  if (s < 5400) return Math.round(s / 60) + ' min';
  if (s < 172800) return (s / 3600).toFixed(1).replace(/\.0$/, '') + ' h';
  return Math.round(s / 86400) + ' d';
}
const when = (epoch) => (epoch == null ? '—' : new Date(epoch * 1000).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }));
const clock = (epoch) => (epoch == null ? '—' : new Date(epoch * 1000).toLocaleTimeString());
const nice = (k) => String(k).replace(/_/g, ' ');
const empty = (text) => h('p', { class: 'empty' }, text);

// ---------- auth + fetch --------------------------------------------------------------------------------------------
function token() { return sessionStorage.getItem('wdToken') || ''; }
let tailnetLogin = null;     // set when Tailscale Serve already identified the owner: no token needed
const unlocked = () => !!token() || !!tailnetLogin;
function api(url, opts, interactive) {
  opts = opts || {};
  const t = token();
  if (!t && !tailnetLogin) { if (interactive) showUnlock(); return Promise.reject(new Error('no token')); }
  if (t) opts.headers = Object.assign({}, opts.headers, { Authorization: 'Bearer ' + t });
  return fetch(url, opts).then((r) => {
    if (r.status === 401) { sessionStorage.removeItem('wdToken'); if (!t) tailnetLogin = null; renderAuth(); }
    return r;
  });
}

// Detail the page can only read with the token: history, the full incident list, the Watchdog Pi's health, settings.
const X = { history: null, incidents: null, self: null, settings: null, actions: null, actionlog: null, sources: null };
function detail(url) {
  return api(url, {}, false).then((r) => (r.ok ? r.json() : null)).catch(() => null);
}
function renderAuth() {
  mount('#auth', tailnetLogin && !token()
    ? [h('span', { class: 'ok', title: 'Tailscale identified you, no token needed' }, 'unlocked via Tailscale')]
    : token()
    ? [h('span', { class: 'ok' }, 'unlocked'), h('button', { onclick: lock }, 'Lock')]
    : [h('span', {}, 'read-only'), h('button', { onclick: showUnlock }, 'Unlock')]);
}
function showUnlock() { $('#unlock').hidden = false; $('#unlock-msg').textContent = ''; $('#unlock-token').focus(); }
function lock() {
  sessionStorage.removeItem('wdToken');
  Object.keys(X).forEach((k) => { X[k] = null; });
  logLines = []; pendingAction = null;
  renderAuth(); if (D) render(); showTab();
}
function unlockSubmit(e) {
  e.preventDefault();
  const t = $('#unlock-token').value.trim();
  if (!t) return;
  fetch('/self', { headers: { Authorization: 'Bearer ' + t } }).then((r) => {
    if (r.status !== 200) { $('#unlock-msg').textContent = r.status === 401 ? 'That token was refused.' : 'Could not unlock (HTTP ' + r.status + ').'; return; }
    sessionStorage.setItem('wdToken', t);
    $('#unlock-token').value = ''; $('#unlock').hidden = true;
    renderAuth(); loadDetails();
  }).catch(() => { $('#unlock-msg').textContent = 'Could not reach the Watchdog.'; });
}
const currentTab = () => (TABS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'overview');
function loadHistory() {
  if (!unlocked()) return Promise.resolve();
  return detail('/history?hours=' + $('#hist-hours').value).then((j) => { X.history = j; if (D) { renderChecks(); renderTrend(); } });
}
function loadIncidents() {
  if (!unlocked()) return Promise.resolve();
  return detail('/incidents?n=300').then((j) => { X.incidents = j && j.incidents; if (D) renderIncidents(); });
}
function loadSystem() {
  if (!unlocked()) return Promise.resolve();
  return Promise.all([detail('/self'), detail('/settings')]).then(([a, b]) => { X.self = a; X.settings = b && b.settings; if (D) renderSystem(); });
}
function loadActions() {
  if (!unlocked()) return Promise.resolve();
  return Promise.all([detail('/actions'), detail('/actions/log?n=30')]).then(([a, l]) => {
    X.actions = a && a.actions; X.actionlog = l && l.entries; if (D) { renderControls(); renderActionLog(); }
  });
}
function loadSources() {
  if (!unlocked() || X.sources) return Promise.resolve();
  return detail('/logs/sources').then((j) => {
    X.sources = j && j.sources;
    if (X.sources) { const sel = $('#log-source'), keep = sel.value; sel.replaceChildren(...X.sources.map((n) => h('option', { value: n }, n))); sel.value = X.sources.includes(keep) ? keep : 'watchdog'; }
  });
}
function loadDetails() {
  const t = currentTab();
  loadHistory();
  if (t === 'incidents') loadIncidents();
  if (t === 'system') loadSystem();
  if (t === 'controls') loadActions();
  if (t === 'logs') { loadSources(); fetchLogs(false); }
}

// ---------- state + polling -----------------------------------------------------------------------------------------
let D = null;            // last /status
let fetchedAt = 0;       // browser time of the last good /status
let lastError = null;
let fastTimer = null;    // quick re-polling while a manual action runs

function refresh() {
  return fetch('/status', { cache: 'no-store' })
    .then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
    .then((d) => { D = d; fetchedAt = Date.now(); lastError = null; })
    .catch((e) => { lastError = e.message || String(e); })
    .then(render);
}

// ---------- verdict -------------------------------------------------------------------------------------------------
const CHECK_LABELS = [
  ['internet', 'Internet'], ['lan', 'LAN'], ['tailscale', 'Tailscale'], ['api', 'API'], ['shelly', 'Shelly plug'],
  ['cloudflare', 'Cloudflare'], ['prefect', 'Prefect'], ['ssh_tailscale', 'SSH (Tailscale)'], ['ssh_lan', 'SSH (LAN)'],
];

function staleStreams(d) {
  const s = (d.data && d.data.streams) || {};
  return Object.keys(s).filter((k) => s[k].age_s != null && s[k].limit_h && s[k].age_s > s[k].limit_h * 3600);
}

function verdict(d) {
  const checkAge = d.last_check_at ? (Date.now() - Date.parse(d.last_check_at)) / 1000 : null;
  const inc = d.incidents && d.incidents.open;
  const failing = CHECK_LABELS.filter(([k]) => (d.checks && d.checks[k] ? d.checks[k].ok : d[k + '_ok']) === false).map((x) => x[1]);
  const reasons = [];
  if (failing.length) reasons.push(failing.join(', ') + ' failing');
  const stale = staleStreams(d);
  if (stale.length) reasons.push('data overdue: ' + stale.map(nice).join(', '));
  const host = d.host || {};
  if (host.storage_trouble) reasons.push('host storage trouble');
  if (host.overloaded) reasons.push('host overloaded');
  if (d.xcheck && d.xcheck.disagreements && d.xcheck.disagreements.length) reasons.push('host monitor disagrees');
  const badCert = (d.certs || []).filter((c) => c.status && c.status !== 'ok');
  if (badCert.length) reasons.push('certificate ' + badCert[0].status);
  if (lastError) reasons.push('page cannot reach the Watchdog');
  if (checkAge != null && checkAge > 300) reasons.push('last check ' + dur(checkAge) + ' ago, the loop may be stuck');
  if (d.maintenance_mode) return { cls: 'warn', title: 'Maintenance mode', sub: 'The Watchdog is counting nothing and recovering nothing' + (d.maintenance_until ? ' until ' + clock(d.maintenance_until) : '') + '.' };
  if (inc) return { cls: 'fail', title: 'Incident open', sub: 'Since ' + when(inc.start) + (inc.signals && inc.signals.length ? ' · ' + inc.signals.join(', ') : '') };
  if (reasons.length) return { cls: 'warn', title: 'Degraded', sub: reasons.join(' · ') };
  return { cls: 'ok', title: 'All healthy', sub: 'Last check ' + (checkAge == null ? 'unknown' : dur(checkAge) + ' ago') + '.' };
}

// ---------- widgets -------------------------------------------------------------------------------------------------
function bar(pct, cls) {
  const p = pct == null ? 0 : Math.max(0, Math.min(100, pct));
  return h('div', { class: 'bar ' + (cls || '') }, h('i', { style: { width: p + '%' } }));
}
function meter(label, pct, text, warnAt, failAt) {
  const cls = pct == null ? 'none' : pct >= failAt ? 'fail' : pct >= warnAt ? 'warn' : '';
  return h('div', { class: 'row' }, h('span', { class: 'lbl' }, label), bar(pct, cls), h('span', { class: 'val' }, text));
}
const badge = (text, cls) => h('span', { class: 'badge ' + (cls || '') }, text);
const chip = (text, cls) => h('span', { class: 'chip ' + (cls || '') }, text);
const kv = (pairs) => h('div', { class: 'kv' }, pairs.map(([k, v]) => h('span', {}, h('b', {}, k), v)));
const modeCls = (m) => (m === 'live' ? 'ok' : m ? 'warn' : '');

// ---------- render: chrome ------------------------------------------------------------------------------------------
function render() {
  if (!D) {
    $('#banner').className = 'banner ' + (lastError ? 'fail' : '');
    mount('#banner', h('div', { class: 'title' }, lastError ? 'Watchdog unreachable' : 'Loading…'), lastError ? h('div', { class: 'sub' }, lastError) : null);
    return;
  }
  const v = verdict(D);
  $('#banner').className = 'banner ' + v.cls;
  mount('#banner', h('div', { class: 'title' }, v.title), h('div', { class: 'sub' }, v.sub));
  mount('#badges',
    badge('actions: ' + (D.action_mode || '?'), modeCls(D.action_mode)),
    D.approvals && badge('approvals: ' + D.approvals.mode, modeCls(D.approvals.mode)),
    D.container_recovery && badge('container recovery: ' + D.container_recovery.mode, modeCls(D.container_recovery.mode)));
  mount('#foot', 'Refreshes every 10 s while this tab is visible · last update ' + new Date(fetchedAt).toLocaleTimeString() +
    (lastError ? ' · last attempt failed: ' + lastError : ''));
  renderChecks(); renderHost(); renderTrend(); renderData(); renderCerts();
  renderIncidents(); renderRecovery(); renderControls(); renderSystem(); renderActionLog();
  const running = !!(D.last_action && D.last_action.running);
  if (wasRunning && !running) loadActions();
  wasRunning = running;
  if (running && !fastTimer) fastTimer = setTimeout(() => { fastTimer = null; refresh(); }, 2000);
}

// ---------- render: overview ----------------------------------------------------------------------------------------
// One 15-bar-per-hour-style strip per check, rebuilt from the recorded changes: red if it failed at any point in the bin.
function timeline(hs, key, bins) {
  const ev = hs.events.filter((e) => e.s === key && typeof e.ok === 'boolean').sort((x, y) => x.t - y.t);
  const start = hs.start, end = hs.now, w = (end - start) / bins;
  const stateAt = (t) => { let st; for (const e of ev) { if (e.t <= t) st = e.ok; else break; } return st; };
  const cells = [];
  for (let i = 0; i < bins; i++) {
    const b0 = start + i * w, b1 = b0 + w;
    let known = stateAt(b0) !== undefined, fail = stateAt(b0) === false;
    for (const e of ev) if (e.t > b0 && e.t <= b1) { known = true; if (!e.ok) fail = true; }
    cells.push(!known ? 'none' : fail ? 'fail' : 'ok');
  }
  let cur, t = start, failS = 0, knownS = 0;
  const close = (to) => { if (cur !== undefined) { knownS += to - t; if (cur === false) failS += to - t; } };
  for (const e of ev) { if (e.t < start) { cur = e.ok; continue; } close(e.t); t = e.t; cur = e.ok; }
  close(end);
  return { cells, up: knownS > 0 ? 100 * (1 - failS / knownS) : null, binS: w };
}
const winLabel = (hours) => (hours >= 48 ? Math.round(hours / 24) + ' d' : hours + ' h');

function renderChecks() {
  const hs = X.history, BINS = 96;
  $('#hist-note').textContent = hs ? '' : unlocked() ? 'Loading history…' : 'Unlock to see history and uptime.';
  mount('#checks', CHECK_LABELS.map(([k, label]) => {
    const c = (D.checks && D.checks[k]) || { ok: D[k + '_ok'], detail: D[k + '_detail'] };
    const cls = c.ok === true ? 'ok' : c.ok === false ? 'fail' : '';
    const tl = hs ? timeline(hs, k, BINS) : null;
    return h('div', { class: 'tile ' + cls },
      h('div', { class: 'name' }, (c.ok === true ? '✓ ' : c.ok === false ? '✗ ' : '? ') + label),
      c.detail ? h('div', { class: 'det' }, c.detail) : null,
      tl ? h('div', { class: 'strip', title: 'Each bar is ' + dur(tl.binS) + '. Red means it failed at some point in that time.' }, tl.cells.map((x) => h('i', { class: x }))) : null,
      tl ? h('div', { class: 'up' }, (tl.up == null ? 'no history' : tl.up.toFixed(tl.up >= 99.95 ? 0 : 1) + '% up') + ' · ' + winLabel(hs.hours)) : null);
  }));
}

function renderHost() {
  const x = D.host || {};
  if (!x.known) return mount('#host', empty('The host monitor has not been read yet.'));
  const m = x.metrics || {};
  const loadPct = m.load1 != null && m.cpus ? (m.load1 / m.cpus) * 100 : null;
  mount('#host',
    kv([['source', x.source || '?'], ['report', x.report_state || '?'], ['ready', String(x.ready)],
        ['polled', x.polled_at ? dur(Date.now() / 1000 - x.polled_at) + ' ago' : '?']]),
    meter('CPU load', loadPct, m.load1 != null ? m.load1 + ' of ' + m.cpus + ' cores' : '?', 70, 100),
    meter('Memory', m.mem_pct, m.mem_pct != null ? m.mem_pct.toFixed(0) + '%' : '?', 80, 92),
    meter('Swap', m.swap_pct, m.swap_pct != null ? m.swap_pct.toFixed(0) + '%' : '?', 30, 70),
    (x.storage_trouble || x.overloaded || (x.crashed_checks || []).length) ? h('div', {},
      x.storage_trouble && chip('storage trouble', 'fail'), x.overloaded && chip('overloaded', 'fail'),
      (x.crashed_checks || []).map((c) => chip('monitor check crashed: ' + c, 'warn'))) : null,
    (x.alert_keys || []).length ? h('div', {}, h('span', { class: 'muted' }, 'Host monitor alerts: '), x.alert_keys.map((k) => chip(k, 'warn'))) : null);
}

function renderTrend() {
  const sr = X.history && X.history.series;
  if (!sr || sr.t.length < 2) return mount('#trend');
  const NS = 'http://www.w3.org/2000/svg', t0 = sr.t[0], span = sr.t[sr.t.length - 1] - t0 || 1;
  const line = (vals, cls) => {
    const pts = vals.map((v, i) => (v == null ? null : ((sr.t[i] - t0) / span * 300).toFixed(1) + ',' + (39 - Math.min(v, 100) / 100 * 38).toFixed(1))).filter(Boolean);
    const el = document.createElementNS(NS, 'polyline');
    el.setAttribute('points', pts.join(' ')); el.setAttribute('class', cls);
    return el;
  };
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 300 40'); svg.setAttribute('preserveAspectRatio', 'none'); svg.setAttribute('class', 'spark');
  svg.append(line(sr.load_pct, 'l'), line(sr.mem_pct, 'm'));
  mount('#trend', h('div', { class: 'legend' }, h('b', { class: 'l' }), 'CPU load', h('b', { class: 'm' }), 'memory', ' · last ' + dur(span) + ', kept in memory only'), svg);
}

function renderData() {
  const s = (D.data && D.data.streams) || null;
  if (!D.data || !D.data.known || !s) return mount('#data', empty('Data freshness is unknown (the TravelNet API could not be read).'));
  mount('#data', Object.keys(s).map((k) => {
    const { age_s, limit_h } = s[k];
    if (age_s == null) return meter(nice(k), null, 'no data', 0, 0);
    const ratio = limit_h ? age_s / (limit_h * 3600) : 0;
    return meter(nice(k), ratio * 100, dur(age_s) + (limit_h ? ' of ' + dur(limit_h * 3600) : ''), 75, 100);
  }), h('p', { class: 'note' }, 'Each bar is the age of the newest record against the allowed gap for that stream.'));
}

function renderCerts() {
  const certs = D.certs || [];
  if (!certs.length) return mount('#certs', empty('No certificates are tracked.'));
  const cls = { ok: 'ok', warn: 'warn', critical: 'fail', expired: 'fail' };
  mount('#certs', certs.map((c) => h('div', { class: 'row' },
    h('span', { class: 'lbl' }, c.name), h('span', { class: cls[c.status] || 'muted' }, c.status),
    h('span', { class: 'muted' }, c.days_remaining != null ? c.days_remaining + ' days left (expires ' + c.expiry_date + ')' : ''))));
}

// ---------- render: incidents ---------------------------------------------------------------------------------------
function incidentCard(i, open) {
  return h('div', { class: 'inc' },
    h('div', { class: 'when' }, when(i.start) + (open ? ' · still open' : ' · lasted ' + (i.duration_s != null ? dur(i.duration_s) : 'unknown time'))),
    h('div', {}, (i.signals || []).map((s) => chip(s, 'fail')), (i.host || []).map((s) => chip(nice(s), 'warn')),
      i.max_failures ? chip('worst streak: ' + i.max_failures + ' failed cycles') : null,
      i.restarted ? chip('Watchdog restarted mid-incident') : null, i.clock_suspect ? chip('clock jumped, duration unreliable', 'warn') : null),
    (i.actions || []).length
      ? h('div', { class: 'note' }, 'What was done: ', (i.actions || []).map((a) => clock(a.at) + ' ' + a.action).join(' · '))
      : h('div', { class: 'note' }, 'No action was taken.'));
}
function renderIncidents() {
  const inc = D.incidents || {};
  mount('#incident-open', inc.open ? h('div', { class: 'card' }, h('h2', {}, 'Open incident'), incidentCard(inc.open, true)) : null);
  const list = X.incidents || inc.recent || [];
  const sel = $('#incident-filter');
  const signals = [...new Set(list.flatMap((i) => i.signals || []))].sort();
  if (signals.join() !== [...sel.options].slice(1).map((o) => o.value).join()) {
    const keep = sel.value;
    sel.replaceChildren(h('option', { value: '' }, 'all signals'), ...signals.map((n) => h('option', { value: n }, n)));
    sel.value = signals.includes(keep) ? keep : '';
  }
  $('#incident-note').textContent = X.incidents ? list.length + ' recorded, newest first' : unlocked() ? 'Loading…' : 'Showing the latest ' + list.length + '. Unlock to see them all.';
  const shown = sel.value ? list.filter((i) => (i.signals || []).includes(sel.value)) : list;
  const durs = shown.map((i) => i.duration_s).filter((x) => x != null);
  const week = shown.filter((i) => i.start > Date.now() / 1000 - 7 * 86400).length;
  const by = {};
  list.forEach((i) => (i.signals || []).forEach((n) => { by[n] = (by[n] || 0) + 1; }));
  mount('#incident-summary', list.length ? [
    kv([['shown', shown.length], ['last 7 days', week],
        ['longest', durs.length ? dur(Math.max(...durs)) : '—'], ['average', durs.length ? dur(durs.reduce((a, b) => a + b, 0) / durs.length) : '—']]),
    h('div', {}, h('span', { class: 'muted' }, 'Most often failing: '), Object.keys(by).sort((a, b) => by[b] - by[a]).map((n) => chip(n + ' × ' + by[n]))),
  ] : null);
  mount('#incident-list', shown.length ? shown.map((i) => incidentCard(i, false)) : empty(list.length ? 'No incident matches.' : 'No incidents recorded.'));
}

// ---------- render: recovery ----------------------------------------------------------------------------------------
function renderRecovery() {
  const x = D.xcheck;
  if (!x || !x.available) mount('#xcheck', empty('The cross-check has not run yet.'));
  else mount('#xcheck',
    kv([['report usable', x.report_usable ? 'yes' : 'no'], ['probed', x.probed_at ? dur(Date.now() / 1000 - x.probed_at) + ' ago' : '?']]),
    h('div', {}, h('span', { class: 'muted' }, 'Problems the Watchdog sees directly: '),
      (x.seen || []).length ? x.seen.map((k) => chip(k, 'warn')) : chip('none')),
    (x.disagreements || []).length
      ? h('div', {}, h('span', { class: 'muted' }, 'The host monitor does not list: '), x.disagreements.map((k) => chip(k, 'fail')))
      : h('p', { class: 'note' }, 'The Watchdog and the host monitor agree.'));

  const co = D.coordinator;
  if (!co) mount('#coord', empty('The coordinator is not reporting.'));
  else mount('#coord',
    h('p', { class: 'note' }, co.mode === 'live' ? 'Live: one action at a time, and automatic actions wait while the host settles after one.'
      : 'Shadow: it only counts what it would have held back; nothing is delayed.'),
    co.in_flight ? h('p', { class: 'warn' }, 'In flight: ' + co.in_flight.actor + ' ' + co.in_flight.action + (co.in_flight.target ? ' ' + co.in_flight.target : '')) : h('p', { class: 'muted' }, 'Nothing is running.'),
    co.settling ? h('p', {}, 'Settling after ' + co.settling.after + ': ' + dur(co.settling.seconds_left) + ' left') : null,
    kv(Object.entries(co.counts || {}).map(([k, v]) => [nice(k), v])),
    (co.recent || []).length ? [...co.recent].reverse().map((e) => h('div', { class: 'row' },
      h('span', { class: 'lbl' }, e.actor), h('span', {}, e.action + (e.target ? ' ' + e.target : '')),
      h('span', { class: e.ok === true ? 'ok' : e.ok === false ? 'fail' : 'warn' }, e.ok === true ? 'ok' : e.ok === false ? 'failed' : 'running'),
      h('span', { class: 'muted' }, dur(e.ago_s) + ' ago'))) : empty('No recent actions.'));

  const c = D.container_recovery;
  if (!c) mount('#containers', empty('Container recovery is not reporting.'));
  else {
    const down = Object.keys(c.tracking || {}), restarts = c.restarts || {};
    mount('#containers',
      h('p', { class: 'note' }, c.mode === 'live' ? 'Live: a container that stays down is restarted through the gate.'
        : 'Shadow: decisions are logged, nothing is restarted.'),
      down.length ? down.map((k) => h('div', { class: 'row' }, h('span', { class: 'lbl' }, k), h('span', { class: 'fail' }, 'down ' + dur(c.tracking[k].down_for_s))))
        : h('p', { class: 'ok' }, 'Every tracked container is up.'),
      Object.keys(restarts).length ? h('div', {}, h('span', { class: 'muted' }, 'Restarts in the window: '),
        Object.keys(restarts).map((k) => chip(k + ' × ' + restarts[k]))) : null);
  }

  const a = D.approvals;
  if (!a) mount('#approvals', empty('Approvals are not reporting.'));
  else mount('#approvals',
    h('p', { class: 'note' }, a.mode === 'live' ? 'Live: proposals are sent to your phone and approved with a one-time signed link.'
      : 'Shadow: proposals are logged only.'),
    (a.pending || []).length ? a.pending.map((p) => h('div', { class: 'row' },
      h('span', { class: 'lbl' }, p.action + (p.target ? ' ' + p.target : '')),
      h('span', { class: p.status === 'pending' ? 'warn' : 'muted' }, p.status),
      h('span', { class: 'muted' }, p.status === 'pending' ? 'expires in ' + dur(p.expires_in_s) : '')))
      : empty('No proposals are open.'));

  const la = D.last_action;
  mount('#last-action', !la || !la.name ? empty('No manual action since the Watchdog started.') : h('div', {},
    h('div', {}, la.name + ' ', la.running ? h('span', { class: 'warn' }, 'running…')
      : la.success ? h('span', { class: 'ok' }, '✓ succeeded') : h('span', { class: 'fail' }, '✗ failed')),
    h('div', { class: 'note' }, 'Started ' + clock(la.started_at) + (la.running ? '' : ' · finished ' + clock(la.finished_at))),
    la.detail ? h('div', { class: 'note' }, la.detail) : null));
}

// ---------- render + behaviour: controls ----------------------------------------------------------------------------
const ACTION_FALLBACK = [
  { key: 'restart-docker', label: 'Restart Docker stack', risk: 'production', description: '' },
  { key: 'rebuild-docker', label: 'Rebuild Docker stack', risk: 'production', description: '' },
  { key: 'reboot-travelnet', label: 'Reboot TravelNet Pi', risk: 'production', description: '' },
  { key: 'power-cycle', label: 'Power cycle TravelNet Pi', risk: 'production', description: '' },
  { key: 'wake-pc', label: 'Wake the PC', risk: 'pc', description: '' },
  { key: 'shutdown-pc', label: 'Shut down the PC', risk: 'pc', description: '' },
];
let pendingAction = null;     // the action whose confirmation panel is open
let wasRunning = false;

function renderControls() {
  const on = D.maintenance_mode;
  const left = on && D.maintenance_until ? Math.max(0, Math.round(D.maintenance_until - Date.now() / 1000)) : 0;
  mount('#maint',
    h('p', {}, on ? h('span', { class: 'warn' }, 'ACTIVE') : h('span', { class: 'muted' }, 'Inactive'),
      on ? ' · ' + (D.maintenance_forced ? 'forced · ' : '') + 'expires in ' + dur(left) : ''),
    h('p', { class: 'note' }, 'A 10-minute window in which the Watchdog counts nothing and recovers nothing. Use it before any work on the TravelNet Pi.'),
    h('div', { class: 'toolbar' },
      on ? [h('button', { onclick: () => maint('POST', '/maintenance') }, 'Renew 10 min'), h('button', { onclick: () => maint('DELETE', '/maintenance') }, 'Clear')]
         : [h('button', { onclick: () => maint('POST', '/maintenance') }, 'Enable (10 min)'),
            h('button', { onclick: () => maint('POST', '/maintenance?force=1') }, 'Force enable')]));

  const la = D.last_action, busy = !!(la && la.running), isUnlocked = unlocked();
  $('#action-note').textContent = 'These run for real against the live system, whatever the Watchdog\'s own actions mode is (now: ' + (D.action_mode || '?') +
    '). One action at a time. Every request, including refused ones, is kept in the history below.';
  mount('#action-running', busy ? h('div', { class: 'running' }, 'Running: ' + la.name + ' for ' + dur(Date.now() / 1000 - la.started_at) + '…') : null);
  mount('#actions', (X.actions || ACTION_FALLBACK).map((a) => {
    const cool = a.cooldown_left_s || 0;
    const b = h('button', { onclick: () => openConfirm(a) }, 'Run…');
    b.disabled = busy || cool > 0 || !isUnlocked;
    return h('div', { class: 'act ' + a.risk },
      h('div', { class: 't' }, a.label),
      a.description ? h('div', { class: 'd' }, a.description) : h('div', { class: 'd' }),
      h('div', {}, chip(a.risk === 'production' ? 'changes the TravelNet Pi' : 'compute PC only', a.risk === 'production' ? 'fail' : ''),
        cool > 0 ? chip('available again in ' + dur(cool), 'warn') : null),
      b);
  }));
  if (!isUnlocked) $('#action-note').textContent += ' Unlock to run anything.';
}

function openConfirm(a) { pendingAction = a; renderConfirm(); }
function closeConfirm() { pendingAction = null; renderConfirm(); }
function renderConfirm(message) {
  const a = pendingAction;
  if (!a) return mount('#confirm', message ? h('p', { class: 'note' }, message) : null);
  const prod = a.risk === 'production';
  const go = h('button', { class: prod ? 'danger' : '', onclick: () => runAction(a) }, 'Run now');
  const input = h('input', { type: 'text', autocomplete: 'off', placeholder: a.key, 'aria-label': 'Type ' + a.key + ' to confirm' });
  go.disabled = prod;
  input.addEventListener('input', () => { go.disabled = input.value.trim() !== a.key; });
  mount('#confirm', h('div', { class: 'confirm ' + a.risk },
    h('h3', {}, a.label),
    h('p', { class: 'note' }, a.description),
    prod ? h('p', { class: 'warn' }, 'This changes the live TravelNet system. If you are about to do planned work, enable maintenance mode first.') : null,
    prod ? [h('label', {}, 'Type ', h('b', {}, a.key), ' to confirm'), input] : null,
    h('div', { class: 'btns' }, go, h('button', { onclick: closeConfirm }, 'Cancel'))));
  if (prod) input.focus();
}
function runAction(a) {
  api('/action/' + a.key + '?confirm=yes', { method: 'POST' }, true)
    .then((r) => r.json().then((j) => ({ ok: r.ok, j })))
    .then(({ ok, j }) => {
      pendingAction = null;
      renderConfirm(ok ? a.label + ' started.' : (j.error || 'The Watchdog refused the request.') + (j.retry_after_seconds ? ' (try again in ' + dur(j.retry_after_seconds) + ')' : ''));
      refresh().then(loadActions);
    }).catch(() => renderConfirm('Could not reach the Watchdog, or the token was refused.'));
}
function maint(method, url) { api(url, { method }, true).then(() => refresh().then(loadActions)).catch(() => {}); }

function renderActionLog() {
  const list = X.actionlog;
  if (!list) return mount('#action-log', empty(unlocked() ? 'Loading…' : 'Unlock to see what has been done from this page.'));
  if (!list.length) return mount('#action-log', empty('Nothing has been done from this page yet.'));
  const cls = { ok: 'ok', failed: 'fail', refused: 'warn', started: 'muted', on: 'warn', forced: 'warn', off: 'ok' };
  mount('#action-log', h('div', { class: 'alog' }, list.map((e) => h('div', { class: 'row' },
    h('span', { class: 'lbl' }, when(e.t)),
    h('span', {}, e.event === 'maintenance' ? 'maintenance' : e.name),
    h('span', { class: cls[e.status] || 'muted' }, e.status),
    e.detail ? h('span', { class: 'muted' }, e.detail) : null,
    e.duration_s != null ? h('span', { class: 'muted' }, dur(e.duration_s)) : null,
    (e.ip || e.via) ? h('span', { class: 'ip', title: e.via || '' }, e.via && e.via !== 'token' ? e.via.replace('tailscale:', '') : e.ip) : null))));
}

// ---------- render: system -------------------------------------------------------------------------------------------------
function renderSystem() {
  const s = X.self;
  if (!s) {
    const note = empty(unlocked() ? 'Loading…' : 'Unlock to see the Watchdog Pi’s own health and settings.');
    mount('#self', note); mount('#settings', empty(unlocked() ? 'Loading…' : 'Unlock to see the settings.'));
    return;
  }
  const gb = (b) => (b / 1e9).toFixed(1) + ' GB';
  const th = s.throttled;
  const off = s.now - Date.now() / 1000;
  mount('#self',
    kv([['version', s.version || '?'], ['Python', s.python], ['Pi up', dur(s.uptime_s)], ['Watchdog up', dur(s.process_uptime_s)], ['cores', s.cpus]]),
    meter('CPU load', s.load && s.cpus ? s.load[0] / s.cpus * 100 : null, s.load ? s.load.join(' / ') : '?', 70, 100),
    meter('Memory', s.mem_pct, s.mem_pct != null ? s.mem_pct + '%' : '?', 80, 92),
    meter('Swap', s.swap_pct, s.swap_pct != null ? s.swap_pct + '%' : '?', 30, 70),
    meter('SD card used', s.disk && s.disk.used_pct, s.disk ? gb(s.disk.free_b) + ' free of ' + gb(s.disk.total_b) : '?', 80, 90),
    meter('Temperature', s.temp_c, s.temp_c != null ? s.temp_c + ' °C' : '?', 70, 80),
    h('div', {},
      !th ? chip('power: unknown', 'warn')
        : (th.undervoltage_now || th.throttled_now || th.freq_capped_now || th.temp_limit_now)
          ? [th.undervoltage_now && chip('under-voltage now', 'fail'), th.throttled_now && chip('throttled now', 'fail'),
             th.freq_capped_now && chip('frequency capped now', 'fail'), th.temp_limit_now && chip('temperature limit now', 'fail')]
          : th.undervoltage_occurred || th.throttled_occurred ? chip('under-voltage or throttling since boot (' + th.raw + ')', 'warn') : chip('power OK (' + th.raw + ')'),
      chip(s.ntp_synced === true ? 'clock synced' : s.ntp_synced === false ? 'clock NOT synced' : 'clock sync unknown', s.ntp_synced === false ? 'warn' : ''),
      Math.abs(off) > 120 ? chip('clock differs from this browser by ' + dur(Math.abs(off)), 'warn') : null));
  const st = X.settings || {};
  mount('#settings', Object.keys(st).length
    ? h('dl', { class: 'settings' }, Object.keys(st).flatMap((k) => [h('dt', {}, k), h('dd', {}, typeof st[k] === 'object' && st[k] !== null ? JSON.stringify(st[k]) : String(st[k]))]))
    : empty('No settings returned.'));
}

// ---------- logs ----------------------------------------------------------------------------------------------------
let logLines = [];
function filteredLog() {
  const level = $('#log-level').value, find = $('#log-find').value.toLowerCase();
  return logLines.filter((l) => (level === 'all' || (level === 'error' ? /ERROR|CRITICAL/.test(l) : /WARNING|ERROR|CRITICAL/.test(l)))
    && (!find || l.toLowerCase().includes(find)));
}
function renderLogs() {
  const pre = $('#log-pre'), rows = filteredLog();
  pre.classList.toggle('nowrap', !$('#log-wrap').checked);
  $('#log-count').textContent = logLines.length ? rows.length + ' of ' + logLines.length + ' lines' : '';
  pre.replaceChildren(...(rows.length ? rows.map((l) => h('div', { class: /ERROR|CRITICAL/.test(l) ? 'le' : /WARNING/.test(l) ? 'lw' : '' }, l))
    : [h('span', { class: 'muted' }, logLines.length ? 'No lines match.' : 'No log lines yet. Press Refresh and enter the control token to read the log.')]));
  if ($('#log-follow').checked) pre.scrollTop = pre.scrollHeight;
}
function fetchLogs(interactive) {
  const src = $('#log-source').value, n = Number($('#log-n').value);
  const req = src === 'watchdog'
    ? api('/logs?n=' + n, {}, interactive).then((r) => r.json()).then((d) => d.lines || [])
    : api('/logs/' + encodeURIComponent(src), {}, interactive).then((r) => (r.ok ? r.text() : '')).then((t) => t.split('\n').filter(Boolean).slice(-n));
  return req.then((lines) => { logLines = lines; renderLogs(); }).catch(() => {});
}
let logTimer = null;
function logAuto() {
  clearInterval(logTimer);
  if ($('#log-auto').checked) logTimer = setInterval(() => { if (!document.hidden) fetchLogs(false); }, 10000);
}
function logDownload() {
  const url = URL.createObjectURL(new Blob([filteredLog().join('\n') + '\n'], { type: 'text/plain' }));
  const a = h('a', { href: url, download: $('#log-source').value + '.log' });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---------- tabs + boot ---------------------------------------------------------------------------------------------
const TABS = ['overview', 'incidents', 'recovery', 'controls', 'system', 'logs'];
function showTab() {
  const t = TABS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'overview';
  TABS.forEach((n) => { $('#tab-' + n).hidden = n !== t; });
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === t));
  if (t === 'logs') { loadSources(); fetchLogs(false); }
  if (t === 'incidents') loadIncidents();
  if (t === 'system') loadSystem();
  if (t === 'controls') loadActions();
}
document.querySelectorAll('#tabs button').forEach((b) => b.addEventListener('click', () => { location.hash = b.dataset.tab; }));
window.addEventListener('hashchange', showTab);
$('#log-refresh').addEventListener('click', () => fetchLogs(true));
['log-n', 'log-source'].forEach((id) => $('#' + id).addEventListener('change', () => fetchLogs(true)));
['log-follow', 'log-wrap'].forEach((id) => $('#' + id).addEventListener('change', renderLogs));
$('#log-download').addEventListener('click', logDownload);
['log-level', 'log-find'].forEach((id) => $('#' + id).addEventListener('input', renderLogs));
$('#log-auto').addEventListener('change', logAuto);
document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });

$('#unlock').addEventListener('submit', unlockSubmit);
$('#unlock-cancel').addEventListener('click', () => { $('#unlock').hidden = true; });
$('#hist-hours').addEventListener('change', () => { X.history = null; if (D) { renderChecks(); renderTrend(); } loadHistory(); });
$('#incident-filter').addEventListener('change', () => { if (D) renderIncidents(); });
setInterval(() => {            // the heavier detail changes slowly: once a minute is plenty
  if (document.hidden || !unlocked()) return;
  loadHistory();
  const t = currentTab();
  if (t === 'incidents') loadIncidents();
  if (t === 'system') loadSystem();
  if (t === 'controls') loadActions();
}, 60000);

// If Tailscale Serve already told the Watchdog who is calling and it is the owner, no token is needed.
fetch('/whoami', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null)
  .then((j) => { tailnetLogin = j && j.tailscale ? j.login : null; })
  .then(() => { renderAuth(); showTab(); loadHistory(); refresh(); });
setInterval(() => { if (!document.hidden) refresh(); }, 10000);
