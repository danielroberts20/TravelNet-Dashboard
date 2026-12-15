// Demo shim for the Watchdog admin page. It runs before the page's own script and answers every request the page makes
// from invented data, so the page works with no server at all. Nothing here reaches the network; unknown requests fail.
// All names, addresses and numbers are made up (example.invalid and 192.0.2.x are reserved for documentation).
(function () {
  var ACTION_MS = window.__DEMO_ACTION_MS || 1500;
  var MAINT_SECS = 600;
  var state = { maint: { active: false, until: null, forced: false }, last: null, log: [], cooldown: {} };
  try { sessionStorage.setItem('wdToken', 'demo'); } catch (e) { /* storage may be blocked; the shim ignores the token */ }

  function now() { return Date.now() / 1000; }
  function day(offset) { return new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10); }
  function reply(body, status) {
    return Promise.resolve(new Response(JSON.stringify(body), { status: status || 200, headers: { 'Content-Type': 'application/json' } }));
  }
  function text(body) { return Promise.resolve(new Response(body, { status: 200, headers: { 'Content-Type': 'text/plain' } })); }
  function wave(i, period, lo, hi) { return Math.round((lo + (hi - lo) * (0.5 + 0.5 * Math.sin(i / period))) * 10) / 10; }

  var CHECKS = ['internet', 'lan', 'tailscale', 'api', 'shelly', 'cloudflare', 'prefect', 'ssh_tailscale', 'ssh_lan'];
  var DETAIL = {
    lan: '192.0.2.1 reachable', tailscale: 'demo node online', api: '200 in 42 ms', shelly: '192.0.2.20 on',
    cloudflare: 'tunnel up', ssh_tailscale: 'demo', ssh_lan: 'demo',
  };

  function status() {
    var t = now(), s = {
      last_check_at: new Date(Date.now() - 20000).toISOString(), consecutive_failures: 0, prefect_failures: 0,
      certs: [
        { name: 'demo.example.invalid', status: 'ok', days_remaining: 62, expiry_date: day(62) },
        { name: 'api.example.invalid', status: 'ok', days_remaining: 48, expiry_date: day(48) },
        { name: 'public.example.invalid', status: 'ok', days_remaining: 75, expiry_date: day(75) },
      ],
      maintenance_mode: state.maint.active, maintenance_until: state.maint.until, maintenance_forced: state.maint.forced,
      last_action: state.last, action_mode: 'live', checks: {},
      host: {
        known: true, source: 'demo monitor', report_state: 'fresh', ready: true, polled_at: t - 45,
        metrics: { load1: 0.62, cpus: 4, mem_pct: 41, swap_pct: 3 }, storage_trouble: false, overloaded: false,
        crashed_checks: [], alert_keys: [],
      },
      data: {
        known: true, streams: {
          location: { age_s: 540, limit_h: 2 }, health: { age_s: 14400, limit_h: 30 },
          transactions: { age_s: 86400, limit_h: 72 }, weather: { age_s: 21600, limit_h: 30 },
        },
      },
      incidents: {
        open: null, recent: [
          { start: t - 3 * 86400, duration_s: 780, signals: ['api'], host: [], max_failures: 4, restarted: false, clock_suspect: false,
            actions: [{ at: t - 3 * 86400 + 420, action: 'restart-container demo-api' }] },
          { start: t - 9 * 86400, duration_s: 240, signals: ['internet', 'cloudflare'], host: [], max_failures: 3, restarted: false,
            clock_suspect: false, actions: [] },
        ],
      },
      xcheck: { available: true, report_usable: true, probed_at: t - 120, seen: [], disagreements: [] },
      coordinator: { mode: 'live', in_flight: null, settling: null, counts: { allowed: 12, held_back: 0 },
        recent: [{ actor: 'container-recovery', action: 'restart-container', target: 'demo-api', ok: true, ago_s: 3 * 86400 - 420 }] },
      container_recovery: { mode: 'live', tracking: {}, restarts: { 'demo-api': 1 } },
      approvals: { mode: 'live', pending: [] },
    };
    CHECKS.forEach(function (k) {
      s[k + '_ok'] = true; s[k + '_detail'] = DETAIL[k] || '';
      s.checks[k] = { ok: true, detail: DETAIL[k] || '' };
    });
    s.timestamp = s.last_check_at;
    return s;
  }

  // Check history: all up, with one short invented API outage 3 days back (if the window reaches that far).
  function history(hours) {
    hours = Math.max(1, Math.min(parseFloat(hours) || 24, 336));
    var t = now(), start = t - hours * 3600, events = [], series = { t: [], load_pct: [], mem_pct: [] };
    CHECKS.forEach(function (k) { events.push({ t: start - 60, s: k, ok: true }); });
    var down = t - 3 * 86400;
    if (down > start) { events.push({ t: down, s: 'api', ok: false }); events.push({ t: down + 780, s: 'api', ok: true }); }
    events.sort(function (a, b) { return a.t - b.t; });
    for (var i = 0; i < 120; i++) {
      series.t.push(start + (t - start) * i / 119);
      series.load_pct.push(wave(i, 9, 8, 30));
      series.mem_pct.push(wave(i, 17, 34, 46));
    }
    return { now: t, start: start, hours: hours, events: events, series: series };
  }

  function incidents(n) {
    var t = now();
    return { incidents: [
      { start: t - 3 * 86400, duration_s: 780, signals: ['api'], host: [], max_failures: 4, restarted: false, clock_suspect: false,
        actions: [{ at: t - 3 * 86400 + 420, action: 'restart-container demo-api' }] },
      { start: t - 9 * 86400, duration_s: 240, signals: ['internet', 'cloudflare'], host: [], max_failures: 3, restarted: false,
        clock_suspect: false, actions: [] },
      { start: t - 21 * 86400, duration_s: 5400, signals: ['api', 'prefect'], host: ['overloaded'], max_failures: 11, restarted: true,
        clock_suspect: false, actions: [{ at: t - 21 * 86400 + 900, action: 'restart-docker' }] },
    ].slice(0, Math.max(1, parseInt(n, 10) || 100)) };
  }

  function self() {
    return {
      now: now(), process_uptime_s: 5 * 86400 + 3600, python: '3.13.0 (demo)', uptime_s: 12 * 86400, load: [0.18, 0.15, 0.12], cpus: 4,
      mem_pct: 24.5, swap_pct: 0.0, disk: { free_b: 9.4e9, total_b: 15.0e9, used_pct: 37.3 }, temp_c: 46.2,
      throttled: { raw: '0x0', undervoltage_now: false, freq_capped_now: false, throttled_now: false, temp_limit_now: false,
        undervoltage_occurred: false, throttled_occurred: false },
      ntp_synced: true, version: 'demo',
    };
  }

  var ACTIONS = [
    { key: 'restart-docker', label: 'Restart Docker stack', risk: 'production', cooldown_s: 600,
      description: 'Demo: restarts the invented stack. Nothing runs here.' },
    { key: 'rebuild-docker', label: 'Rebuild Docker stack', risk: 'production', cooldown_s: 900,
      description: 'Demo: rebuilds the invented stack. Nothing runs here.' },
    { key: 'reboot-travelnet', label: 'Reboot TravelNet Pi', risk: 'production', cooldown_s: 900,
      description: 'Demo: a graceful reboot of an invented machine. Nothing runs here.' },
    { key: 'power-cycle', label: 'Power cycle TravelNet Pi', risk: 'production', cooldown_s: 1800,
      description: 'Demo: switches an invented smart plug off and on. Nothing runs here.' },
    { key: 'wake-pc', label: 'Wake the PC', risk: 'pc', cooldown_s: 60, description: 'Demo: sends no packet.' },
    { key: 'shutdown-pc', label: 'Shut down the PC', risk: 'pc', cooldown_s: 60, description: 'Demo: shuts nothing down.' },
  ];
  function actions() {
    var t = now();
    return { running: !!(state.last && state.last.running), actions: ACTIONS.map(function (a) {
      var left = Math.max(0, Math.round(a.cooldown_s - (t - (state.cooldown[a.key] || 0))));
      return { key: a.key, label: a.label, risk: a.risk, description: a.description, cooldown_s: a.cooldown_s, cooldown_left_s: left };
    }) };
  }

  var SETTINGS = {
    ACTION_MODE: 'live', SSH_TRANSPORT: 'gate', APPROVALS: 'live', COORDINATOR: 'live', CONTAINER_RECOVERY: 'live',
    CHECK_INTERVAL_SECONDS: 60, FAILURE_THRESHOLD_LADDER: [3, 6, 12], RECOVERY_COOLDOWN_SECONDS: 600,
    CERT_WARN_DAYS: 21, CERT_CRITICAL_DAYS: 7, DATA_STALE_HOURS: 30, CONTAINER_RESTART_BUDGET: 3,
  };

  function logs(n) {
    n = Math.max(1, Math.min(parseInt(n, 10) || 50, 500));
    var lines = [], t = Date.now();
    for (var i = n - 1; i >= 0; i--) {
      var ts = new Date(t - i * 60000).toISOString().replace('T', ' ').slice(0, 19), k = n - i;
      if (k % 53 === 0) lines.push(ts + ' ERROR demo: example error line (invented)');
      else if (k % 17 === 0) lines.push(ts + ' WARNING demo: example slow response (invented)');
      else lines.push(ts + ' INFO demo: all checks passed (invented)');
    }
    return lines;
  }

  function audit(entry) { entry.t = now(); entry.via = 'demo'; state.log.unshift(entry); }

  var realFetch = window.fetch;
  window.fetch = function (url, opts) {
    var u = new URL(String(url), 'http://demo.invalid');
    var method = ((opts && opts.method) || 'GET').toUpperCase();
    var path = u.pathname, q = u.searchParams;
    if (method === 'GET') {
      if (path === '/status') return reply(status());
      if (path === '/whoami') return reply({ tailscale: false, login: null });
      if (path === '/self') return reply(self());
      if (path === '/history') return reply(history(q.get('hours')));
      if (path === '/incidents') return reply(incidents(q.get('n')));
      if (path === '/settings') return reply({ settings: SETTINGS });
      if (path === '/actions') return reply(actions());
      if (path === '/actions/log') return reply({ entries: state.log.slice(0, parseInt(q.get('n'), 10) || 50) });
      if (path === '/logs/sources') return reply({ sources: ['watchdog', 'demo-api', 'demo-dashboard'] });
      if (path === '/logs') return reply({ lines: logs(q.get('n')), file: 'watchdog.log' });
      var lm = path.match(/^\/logs\/([a-z-]+)$/);
      if (lm) return text(logs(200).join('\n'));
    }
    if (method === 'POST' && path === '/maintenance') {
      state.maint = { active: true, until: now() + MAINT_SECS, forced: q.get('force') === '1' };
      audit({ event: 'maintenance', status: state.maint.forced ? 'forced' : 'on', detail: 'Demo: simulated' });
      return reply({ ok: true, demo: true });
    }
    if (method === 'DELETE' && path === '/maintenance') {
      state.maint = { active: false, until: null, forced: false };
      audit({ event: 'maintenance', status: 'off', detail: 'Demo: simulated' });
      return reply({ ok: true, demo: true });
    }
    var m = path.match(/^\/action\/([a-z-]+)$/);
    if (method === 'POST' && m) {
      var known = ACTIONS.filter(function (a) { return a.key === m[1]; })[0];
      if (!known) return reply({ error: 'Unknown action' }, 404);
      if (!(state.last && state.last.running)) {
        var started = now(), snapshot = { name: m[1], running: true, success: null, started_at: started, finished_at: null, detail: '' };
        state.last = snapshot; state.cooldown[m[1]] = started;
        setTimeout(function () {
          snapshot.running = false; snapshot.success = true; snapshot.finished_at = now(); snapshot.detail = 'Demo: no action taken';
          audit({ event: 'action', name: m[1], status: 'ok', detail: 'Demo: no action taken', duration_s: snapshot.finished_at - started });
        }, ACTION_MS);
        return reply({ ok: true, demo: true });
      }
      return reply({ error: 'Another action is already running.' }, 409);
    }
    return Promise.reject(new Error('demo: request not available (' + method + ' ' + path + ')'));
  };
  window.__demoRealFetch = realFetch;   // kept only so tests can assert it is never used
})();
