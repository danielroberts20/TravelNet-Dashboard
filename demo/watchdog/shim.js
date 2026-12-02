// Demo shim for the Watchdog page. It runs before the page's own script and answers every request the page makes
// from invented data, so the page works with no server at all. Nothing here reaches the network; unknown requests fail.
(function () {
  var ACTION_MS = window.__DEMO_ACTION_MS || 1500;
  var MAINT_SECS = 1800;
  var state = { maint: { active: false, until: null, forced: false }, last: null };
  try { sessionStorage.setItem('wdToken', 'demo'); } catch (e) { /* storage may be blocked; the shim ignores the token anyway */ }

  function now() { return Date.now() / 1000; }
  function day(offset) { return new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10); }
  function reply(body, status) {
    return Promise.resolve(new Response(JSON.stringify(body), { status: status || 200, headers: { 'Content-Type': 'application/json' } }));
  }

  function status() {
    return {
      internet_ok: true, internet_detail: '', lan_ok: true, lan_detail: '192.0.2.1 reachable',
      tailscale_ok: true, tailscale_detail: 'demo node online', api_ok: true, api_detail: '200 in 42 ms',
      shelly_ok: true, shelly_detail: '192.0.2.20 on', cloudflare_ok: true, cloudflare_detail: 'tunnel up',
      prefect_ok: true, prefect_failures: 0, ssh_tailscale_ok: true, ssh_lan_ok: true, ssh_detail: 'demo',
      consecutive_failures: 0, last_check_at: new Date(Date.now() - 20000).toISOString(),
      certs: [
        { name: 'demo.example.invalid', status: 'ok', days_remaining: 62, expiry_date: day(62) },
        { name: 'api.example.invalid', status: 'ok', days_remaining: 48, expiry_date: day(48) },
        { name: 'public.example.invalid', status: 'ok', days_remaining: 75, expiry_date: day(75) },
      ],
      maintenance_mode: state.maint.active, maintenance_until: state.maint.until, maintenance_forced: state.maint.forced,
      last_action: state.last,
    };
  }

  function logs(n) {
    n = Math.max(1, Math.min(parseInt(n, 10) || 50, 500));
    var lines = [], t = Date.now();
    for (var i = n - 1; i >= 0; i--) {
      var ts = new Date(t - i * 60000).toISOString().replace('T', ' ').slice(0, 19);
      var k = n - i;
      if (k % 53 === 0) lines.push(ts + ' ERROR demo: example error line (invented)');
      else if (k % 17 === 0) lines.push(ts + ' WARNING demo: example slow response (invented)');
      else lines.push(ts + ' INFO demo: all checks passed (invented)');
    }
    return { lines: lines };
  }

  var realFetch = window.fetch;
  window.fetch = function (url, opts) {
    var u = new URL(String(url), 'http://demo.invalid');
    var method = ((opts && opts.method) || 'GET').toUpperCase();
    var path = u.pathname;
    if (method === 'GET' && path === '/status') return reply(status());
    if (method === 'GET' && path === '/logs') return reply(logs(u.searchParams.get('n')));
    if (method === 'POST' && path === '/maintenance') {
      state.maint = { active: true, until: now() + MAINT_SECS, forced: u.searchParams.get('force') === '1' };
      return reply({ ok: true, demo: true });
    }
    if (method === 'DELETE' && path === '/maintenance') {
      state.maint = { active: false, until: null, forced: false };
      return reply({ ok: true, demo: true });
    }
    var m = path.match(/^\/action\/([a-z-]+)$/);
    if (method === 'POST' && m) {
      var started = now();
      state.last = { name: m[1], running: true, success: null, started_at: started, finished_at: null, detail: '' };
      var snapshot = state.last;
      setTimeout(function () {
        snapshot.running = false; snapshot.success = true; snapshot.finished_at = now();
        snapshot.detail = 'Demo: no action taken';
      }, ACTION_MS);
      return reply({ ok: true, demo: true });
    }
    return Promise.reject(new Error('demo: request not available (' + method + ' ' + path + ')'));
  };
  window.__demoRealFetch = realFetch;   // kept only so tests can assert it is never used
})();
