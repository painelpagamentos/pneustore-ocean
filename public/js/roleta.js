// ROTA PREMIADA: roleta que abre na home. O servidor decide o prêmio (POST /api/roleta/spin); aqui só desenhamos a roda e animamos.
(function () {
  'use strict';
  if (location.pathname !== '/' && location.pathname !== '/index.html') return;
  if (/bot|crawl|spider|headless/i.test(navigator.userAgent) || navigator.webdriver) return;
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var CLOSED = 'rp_closed';
  try { if (sessionStorage.getItem(CLOSED)) return; } catch (e) { }

  var COLORS = ['#4e008e', '#ff9f1c', '#8d8d8d', '#17603f', '#7a1fd1', '#e4572e', '#c9183a'];
  var TEXTC = ['#fff', '#2b1a00', '#fff', '#fff', '#fff', '#fff', '#fff'];
  var SHORT = { d35: '35%\nOFF', tera: 'VW Tera\n0 KM', none: 'Não ganhou\nnada', cg: 'Honda CG\n160 0 KM', d70: '70%\nOFF', fuel: 'Vale\nR$ 250', d90: '90%\nOFF' };
  var S = null, busy = false, rot = 0, root;

  function css() {
    var s = document.createElement('style');
    s.textContent = '#rp{position:fixed;inset:0;z-index:2000;display:flex;align-items:center;justify-content:center;padding:12px;background:rgba(20,0,40,.72);font-family:Arial,Helvetica,sans-serif}' +
      '#rp .rp-box{position:relative;width:100%;max-width:420px;max-height:96vh;overflow:auto;border-radius:18px;background:linear-gradient(180deg,#4e008e,#2c0052);color:#fff;text-align:center;padding:18px 16px 20px;box-shadow:0 12px 40px rgba(0,0,0,.5)}' +
      '#rp .rp-x{position:absolute;right:10px;top:8px;width:34px;height:34px;border:0;border-radius:50%;background:rgba(255,255,255,.16);color:#fff;font-size:20px;line-height:1;cursor:pointer}' +
      '#rp h2{margin:2px 28px 2px;font-size:26px;letter-spacing:.06em;font-weight:900;color:#ffd24a;text-shadow:0 2px 0 rgba(0,0,0,.3)}' +
      '#rp .rp-sub{margin:0 0 10px;font-size:14px;opacity:.95}' +
      '#rp .rp-wheelwrap{position:relative;width:min(80vw,330px);aspect-ratio:1;margin:6px auto 12px}' +
      '#rp .rp-pt{position:absolute;left:50%;top:-6px;transform:translateX(-50%);z-index:3;width:0;height:0;border-left:15px solid transparent;border-right:15px solid transparent;border-top:28px solid #ffd24a;filter:drop-shadow(0 2px 2px rgba(0,0,0,.5))}' +
      '#rp svg{width:100%;height:100%;display:block;border-radius:50%;border:6px solid #ffd24a;box-shadow:0 0 0 4px rgba(0,0,0,.25),0 8px 22px rgba(0,0,0,.45);box-sizing:border-box}' +
      '#rp .rp-wheel{transform-origin:50% 50%;transition:transform 5.2s cubic-bezier(.12,.62,.08,1)}' +
      '#rp .rp-hub{position:absolute;left:50%;top:50%;width:19%;aspect-ratio:1;transform:translate(-50%,-50%);border-radius:50%;background:#ffd24a;border:4px solid #fff;z-index:2;box-shadow:0 2px 8px rgba(0,0,0,.4)}' +
      '#rp .rp-btn{display:block;width:100%;max-width:300px;margin:6px auto 0;padding:14px 16px;border:0;border-radius:12px;background:#ffd24a;color:#2b1a00;font:900 18px Arial,sans-serif;letter-spacing:.04em;text-transform:uppercase;cursor:pointer;box-shadow:0 4px 0 #b78d00}' +
      '#rp .rp-btn:disabled{opacity:.6;cursor:default}#rp .rp-btn.sec{background:rgba(255,255,255,.14);color:#fff;box-shadow:none;font-size:14px;text-transform:none;font-weight:700}' +
      '#rp .rp-res{margin:4px 0 0}#rp .rp-res h3{margin:6px 0 6px;font-size:22px;color:#ffd24a}#rp .rp-res p{margin:0 0 10px;font-size:15px;line-height:1.4}' +
      '#rp .rp-cpn{display:inline-block;margin:4px 0 10px;padding:10px 20px;border:2px dashed #ffd24a;border-radius:10px;background:rgba(255,255,255,.1);font:900 28px Arial,sans-serif;letter-spacing:.06em;color:#fff}' +
      '#rp .rp-small{font-size:12px;opacity:.85;margin-top:8px}' +
      '@media(max-height:640px){#rp h2{font-size:21px}#rp .rp-wheelwrap{width:min(62vw,250px)}}';
    document.head.appendChild(s);
  }

  function polar(cx, cy, r, deg) { var a = (deg - 90) * Math.PI / 180; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; }
  function wheelSvg() {
    var n = S.slices.length, step = 360 / n, out = '<svg viewBox="0 0 200 200" aria-hidden="true"><g class="rp-wheel" id="rp-wheel">';
    S.slices.forEach(function (sl, i) {
      var a0 = i * step, a1 = (i + 1) * step, p0 = polar(100, 100, 100, a0), p1 = polar(100, 100, 100, a1), mid = a0 + step / 2;
      out += '<path d="M100 100 L' + p0[0].toFixed(2) + ' ' + p0[1].toFixed(2) + ' A100 100 0 0 1 ' + p1[0].toFixed(2) + ' ' + p1[1].toFixed(2) + ' Z" fill="' + COLORS[i % COLORS.length] + '" stroke="#fff" stroke-width="1.2"/>';
      var lines = (SHORT[sl.id] || sl.label).split('\n'), tp = polar(100, 100, 63, mid);
      out += '<g transform="translate(' + tp[0].toFixed(2) + ' ' + tp[1].toFixed(2) + ') rotate(' + (mid - 90 + (mid > 180 ? 180 : 0)).toFixed(2) + ')"><text text-anchor="middle" fill="' + TEXTC[i % TEXTC.length] + '" font-family="Arial,sans-serif" font-weight="800" font-size="' + (lines[0].length > 8 ? 9.2 : 12.5) + '">';
      lines.forEach(function (ln, k) { out += '<tspan x="0" dy="' + (k === 0 ? (lines.length > 1 ? -2 : 4) : 11) + '">' + esc(ln) + '</tspan>'; });
      out += '</text></g>';
    });
    return out + '</g></svg>';
  }

  function open() {
    css();
    root = document.createElement('div'); root.id = 'rp'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-label', 'Rota Premiada');
    root.innerHTML = '<div class="rp-box"><button class="rp-x" type="button" aria-label="Fechar">×</button>' +
      '<h2>ROTA PREMIADA</h2><p class="rp-sub" id="rp-sub"></p>' +
      '<div class="rp-wheelwrap"><div class="rp-pt"></div>' + wheelSvg() + '<div class="rp-hub"></div></div>' +
      '<div id="rp-act"></div><div class="rp-res" id="rp-res"></div></div>';
    document.body.appendChild(root);
    document.documentElement.style.overflow = 'hidden';
    root.querySelector('.rp-x').onclick = close;
    ready();
  }
  function close() {
    try { sessionStorage.setItem(CLOSED, '1'); } catch (e) { }
    if (root) root.remove(); document.documentElement.style.overflow = '';
  }
  function $(s) { return root.querySelector(s); }
  function ready() {
    var first = S.spins === 0;
    $('#rp-sub').textContent = first ? 'Gire a roleta e concorra a prêmios e descontos! Você tem 2 giros.' : 'Você ainda tem 1 giro. Tente novamente!';
    $('#rp-res').innerHTML = '';
    $('#rp-act').innerHTML = '<button class="rp-btn" id="rp-go" type="button">' + (first ? 'Girar agora' : 'Tentar novamente') + '</button>';
    $('#rp-go').onclick = spin;
  }

  function spin() {
    if (busy) return; busy = true;
    var b = $('#rp-go'); b.disabled = true; b.textContent = 'Girando…';
    fetch('/api/roleta/spin', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: '{}' })
      .then(function (r) { return r.json().catch(function () { return { ok: false }; }); })
      .then(function (d) {
        if (!d || !d.ok) { busy = false; $('#rp-res').innerHTML = '<p>' + esc((d && d.error) || 'Não foi possível girar agora. Tente novamente.') + '</p>'; if (d && d.done) $('#rp-act').innerHTML = '<button class="rp-btn sec" type="button" id="rp-ok">Fechar</button>', $('#rp-ok').onclick = close; else b.disabled = false, b.textContent = 'Girar agora'; return; }
        animate(d);
      }).catch(function () { busy = false; b.disabled = false; b.textContent = 'Girar agora'; $('#rp-res').innerHTML = '<p>Sem conexão. Tente de novo.</p>'; });
  }

  function animate(d) {
    var n = S.slices.length, step = 360 / n, w = $('#rp-wheel');
    var jitter = (Math.random() - 0.5) * step * 0.6; // para em qualquer ponto da fatia, não sempre no meio
    var target = 360 - (d.prize.index * step + step / 2 + jitter); // fatia sob o ponteiro (topo)
    var base = Math.ceil(rot / 360) * 360;
    rot = base + 360 * 6 + ((target % 360) + 360) % 360;
    w.style.transform = 'rotate(' + rot + 'deg)';
    var done = false, fin = function () { if (done) return; done = true; busy = false; S.spins = d.spin; result(d); };
    w.addEventListener('transitionend', fin, { once: true });
    setTimeout(fin, 5600);
  }

  function result(d) {
    var p = d.prize, res = $('#rp-res'), act = $('#rp-act'), h;
    $('#rp-sub').textContent = d.spin === 1 ? 'Quase! Você ainda tem 1 giro.' : 'Resultado do seu 2º giro';
    if (d.spin === 1) {
      h = '<h3>Não foi dessa vez!</h3><p>Você ainda tem <b>1 giro</b>. Tente novamente!</p>';
      res.innerHTML = h; act.innerHTML = '<button class="rp-btn" id="rp-again" type="button">Tentar novamente</button>';
      $('#rp-again').onclick = function () { ready(); }; return;
    }
    if (p.type === 'discount' && d.coupon) {
      try { window.mdnCoupon && window.mdnCoupon.set({ token: d.coupon.token, code: d.coupon.code, pct: d.coupon.percent, exp: d.coupon.exp }); } catch (e) { }
      res.innerHTML = '<h3>Parabéns! Você ganhou ' + p.percent + '% de desconto!</h3><div class="rp-cpn">' + esc(d.coupon.code) + '</div><p>Seu cupom já está <b>aplicado em todo o site</b>. É só escolher os pneus e finalizar a compra.</p><p class="rp-small">Cupom válido por tempo limitado.</p>';
      act.innerHTML = '<button class="rp-btn" id="rp-use" type="button">Usar meu cupom</button>';
      $('#rp-use').onclick = close; return;
    }
    if (p.type === 'item') {
      res.innerHTML = '<h3>Parabéns! Você ganhou: ' + esc(p.label) + '!</h3><p>' + esc(d.itemMsg || S.itemMsg || '') + '</p>';
      act.innerHTML = '<button class="rp-btn sec" id="rp-ok" type="button">Fechar</button>';
      fetch('/api/wa', { credentials: 'same-origin', cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (w) {
        if (w && w.phone) act.innerHTML = '<a class="rp-btn" style="text-decoration:none;box-sizing:border-box" target="_blank" rel="noopener" href="https://wa.me/' + String(w.phone).replace(/\D/g, '') + '?text=' + encodeURIComponent('Olá! Ganhei na Rota Premiada: ' + p.label + '. Quero resgatar o meu prêmio.') + '">Falar no WhatsApp</a><button class="rp-btn sec" id="rp-ok" type="button">Fechar</button>';
        var ok = $('#rp-ok'); if (ok) ok.onclick = close;
      }).catch(function () { });
      $('#rp-ok').onclick = close; return;
    }
    res.innerHTML = '<h3>Não foi dessa vez!</h3><p>Mas continue por aqui: temos ofertas especiais em pneus com pagamento no Pix.</p>';
    act.innerHTML = '<button class="rp-btn sec" id="rp-ok" type="button">Ver ofertas</button>'; $('#rp-ok').onclick = close;
  }

  function start() {
    fetch('/api/roleta', { credentials: 'same-origin', cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (d) {
      if (!d || !d.ok || !d.enabled || d.spins >= d.maxSpins || d.coupon) return;
      if (window.mdnCoupon && window.mdnCoupon.get()) return;
      S = d; setTimeout(open, 900);
    }).catch(function () { });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
