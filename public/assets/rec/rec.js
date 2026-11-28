// Gravação da sessão (rrweb) para o painel /admin: ao vivo, replay e auditoria do checkout.
// Privacidade: tudo o que o cliente digita é mascarado (maskAllInputs) e nada de senha/cartão é gravado.
// Usa o mesmo id do checkout (mdn_sid) para ligar a gravação ao cliente.
(function () {
  if (window.__ybRec || !window.rrwebRecord || !window.rrwebRecord.record || !window.fetch || !window.JSON) return;
  window.__ybRec = 1;
  if (navigator.webdriver || /bot|crawl|spider|lighthouse|headless/i.test(navigator.userAgent)) return;
  var rec = window.rrwebRecord.record;

  // página pré-carregada/aberta em segundo plano (largura 0): só começa a gravar quando o cliente a vê
  if (window.innerWidth && window.innerHeight) start();
  else {
    var wait = function () {
      if (!window.innerWidth || !window.innerHeight) return;
      document.removeEventListener('visibilitychange', wait); window.removeEventListener('resize', wait);
      start();
    };
    document.addEventListener('visibilitychange', wait);
    window.addEventListener('resize', wait);
  }

  function start() {
    function ls(k, v) { try { if (v === undefined) return JSON.parse(localStorage.getItem(k)); localStorage.setItem(k, JSON.stringify(v)); } catch (e) { return null; } }
    var sid = ls('mdn_sid');
    if (!sid || !/^[a-f0-9]{16,64}$/.test(sid)) {
      var a = new Uint8Array(16); (window.crypto || window.msCrypto).getRandomValues(a);
      sid = Array.prototype.map.call(a, function (x) { return ('0' + x.toString(16)).slice(-2); }).join('');
      ls('mdn_sid', sid);
    }
    var pv = Math.random().toString(36).slice(2, 10);
    var q = new URLSearchParams(location.search);
    var src = q.get('utm_source') || (document.referrer && document.referrer.indexOf(location.host) < 0 ? document.referrer.replace(/^https?:\/\//, '').split('/')[0] : '');
    var buf = [], marks = [], stopped = false, sending = false, lastSend = Date.now();

    var stop = rec({
      emit: function (e) { buf.push(e); if (e.type === 2) setTimeout(function () { flush(); }, 350); else if (buf.length > 400) flush(); },
      maskAllInputs: true,
      maskTextSelector: '[data-rec-mask]',
      blockSelector: '[data-rec-block]',
      sampling: { mousemove: 80, scroll: 150, media: 800, input: 'last' },
      slimDOMOptions: 'all',
      recordCanvas: false,
      collectFonts: false,
      inlineStylesheet: true
    });

    // marcações para a auditoria (aparecem também na linha do tempo da gravação)
    var seen = {};
    function mark(k, x) {
      x = String(x || '').replace(/\s+/g, ' ').trim().slice(0, 300);
      // o mesmo aviso repetido em seguida (ex.: clicou 5x em "continuar" com o CPF errado) conta uma vez
      var id = k + '|' + x, now = Date.now();
      if (seen[id] && now - seen[id] < 4000) return;
      seen[id] = now;
      marks.push({ t: now, k: k, x: x, u: location.pathname });
      try { rec.addCustomEvent('mark', { k: k, x: x }); } catch (e) {}
    }
    window.ybMark = mark;
    window.addEventListener('yb:mark', function (e) { var d = e.detail || {}; mark(d.k || 'mark', d.x); });
    // erros de JS do próprio site; ignora rede instável, bloqueador de anúncios e scripts de terceiros
    var NOISE = /failed to fetch|load failed|networkerror|network error|script error|aborted|cancelad|resizeobserver|_autofillcallbackhandler/i; // _AutofillCallbackHandler: preenchimento automático do navegador do celular (não é erro do site)
    var errCount = 0;
    window.addEventListener('error', function (e) {
      if (!e.message || NOISE.test(e.message) || ++errCount > 15) return; // sem mensagem = imagem/script que não carregou
      if (e.filename && e.filename.indexOf(location.origin) !== 0) return;
      mark('js_error', e.message + (e.filename ? ' @ ' + e.filename.replace(location.origin, '').split('?')[0] + ':' + e.lineno : ''));
    });
    window.addEventListener('unhandledrejection', function (e) {
      var r = e.reason, msg = String(r && r.message || r || '');
      if (r && r.stack && String(r.stack).indexOf(location.origin) < 0) return; // erro dentro de script de terceiros (pixels, etc.): não é do site
      if (!msg || NOISE.test(msg) || ++errCount > 15) return;
      mark('js_error', 'Promise: ' + msg);
    });
    // cliques repetidos no mesmo lugar (cliente irritado / botão que não responde)
    var clicks = [];
    document.addEventListener('click', function (e) {
      var now = Date.now(); clicks = clicks.filter(function (c) { return now - c.t < 1200; });
      clicks.push({ t: now, x: e.clientX, y: e.clientY });
      var near = clicks.filter(function (c) { return Math.abs(c.x - e.clientX) < 30 && Math.abs(c.y - e.clientY) < 30; });
      if (near.length === 4) {
        var el = (e.target.closest && e.target.closest('button,a,label,[role=button]')) || e.target;
        mark('rage_click', String(el.innerText || el.getAttribute('aria-label') || el.tagName || '').trim().slice(0, 60) + ' (' + location.pathname + ')');
      }
    }, true);

    function payload() {
      var b = JSON.stringify({ sid: sid, pv: pv, u: location.pathname, ti: document.title, src: src, ev: buf, mk: marks });
      buf = []; marks = [];
      return b;
    }
    // pedaço que não chegou (rede ou banco instável) é reenviado: sem ele a gravação perderia a tela inicial e ficaria em branco
    var retry = null, retryN = 0;
    function done(r) { sending = false; if (r && r.headers) fast = r.headers.get('x-watch') === '1';  if (r && r.ok) { retry = null; retryN = 0; } else if (retry && ++retryN >= 8) { retry = null; retryN = 0; } if (r && r.headers && r.headers.get('x-rec') === 'off') { stopped = true; try { stop && stop(); } catch (e) {} } }
    function post(body, keep) {
      var ctl = window.AbortController ? new AbortController() : null, to = ctl ? setTimeout(function () { try { ctl.abort(); } catch (e) {} }, 20000) : 0;
      var init = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body, keepalive: !!keep && body.length < 60000 };
      if (ctl) init.signal = ctl.signal;
      return fetch('/api/rec', init).then(function (r) { clearTimeout(to); return r; }, function (e) { clearTimeout(to); throw e; });
    }
    // saindo da página: manda o pedaço pendente e o que sobrou, em partes pequenas (o navegador só aceita ~60 KB por envio nesse momento)
    function sendFinal() {
      var parts = [];
      if (retry) { parts.push(retry); retry = null; }
      if (buf.length || marks.length) {
        var all = buf, mk = marks; buf = []; marks = [];
        var cur = [], size = 0;
        var pack = function (ev, m) { parts.push(JSON.stringify({ sid: sid, pv: pv, u: location.pathname, ti: document.title, src: src, ev: ev, mk: m })); };
        all.forEach(function (e) {
          var n = JSON.stringify(e).length;
          if (cur.length && size + n > 45000) { pack(cur, []); cur = []; size = 0; }
          cur.push(e); size += n;
        });
        pack(cur, mk);
      } else if (!parts.length) parts.push(JSON.stringify({ sid: sid, pv: pv, u: location.pathname, ti: document.title, src: src, ev: [], mk: [] }));
      parts.forEach(function (body) {
        if (body.length < 60000 && navigator.sendBeacon) { try { if (navigator.sendBeacon('/api/rec', new Blob([body], { type: 'application/json' }))) return; } catch (e) {} }
        try { post(body, true).catch(function () {}); } catch (e) {}
      });
    }
    function flush(final) {
      if (stopped) return;
      if (final) { sendFinal(); return; }
      if (!buf.length && !marks.length && !retry) return;
      if (sending) return;
      lastSend = Date.now();
      var body = retry || payload();
      retry = body;
      sending = true;
      if (!window.CompressionStream) { post(body, false).then(done, done); return; }
      new Response(new Blob([body]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer().then(function (gz) {
        var ctl = window.AbortController ? new AbortController() : null, to = ctl ? setTimeout(function () { try { ctl.abort(); } catch (e) {} }, 20000) : 0;
        var init = { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: gz };
        if (ctl) init.signal = ctl.signal;
        return fetch('/api/rec?enc=gzip', init).then(function (r) { clearTimeout(to); return r; }, function (e) { clearTimeout(to); throw e; });
      }).then(done, done);
    }
    // Envio: a cada 3 s; MAIS RÁPIDO (a cada 0,4 s) enquanto o painel está assistindo este cliente ao vivo (o servidor avisa em "x-watch").
    // Sinal de "ainda estou aqui" a cada ~12 s, inclusive com a aba em segundo plano (senão o cliente sumia do Ao vivo).
    var fast = false, lastHb = Date.now();
    function beat() {
      lastHb = Date.now();
      try { post(JSON.stringify({ sid: sid, pv: pv, u: location.pathname, ti: document.title, src: src, ev: [], mk: [] }), false).then(function (r) { if (r && r.headers) fast = r.headers.get('x-watch') === '1'; }, function () {}); } catch (e) {}
    }
    setInterval(function () {
      var now = Date.now();
      if (document.hidden) { if (now - lastHb > 12000) beat(); return; }
      if (buf.length || marks.length || retry) { if (fast || now - lastSend >= 3000) flush(); }
      else if (now - lastHb > 12000) beat();
    }, 400);
    document.addEventListener('visibilitychange', function () { if (document.hidden) flush(true); });
    window.addEventListener('pagehide', function () { flush(true); });
  }
})();
