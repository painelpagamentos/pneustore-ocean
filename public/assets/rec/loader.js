// Carrega a gravação da visita (rrweb, ~77 KB) só quando ela é usada: sempre no carrinho/checkout e,
// nas demais páginas, só se o painel estiver com "gravar o site inteiro". Assim a loja não baixa nem roda o gravador à toa.
(function () {
  'use strict';
  if (window.__ceRecLoader || /^\/(admin|velocidade)/.test(location.pathname)) return;
  // iPhone/iPad (Safari ou qualquer navegador do iOS): sem gravação. No iOS o gravador acompanha cada rolagem e cada mudança
  // da página e faz a tela pular/recarregar durante a rolagem. (iPad novo se identifica como Mac: por isso o teste de toque.)
  var ios = /iP(hone|ad|od)/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  if (ios) return;
  window.__ceRecLoader = 1;
  var critical = /^\/(carrinho|cart|checkout|pedido\/|obrigado)/.test(location.pathname);
  function load() {
    var a = document.createElement('script'); a.src = '/assets/rec/record.min.js?v=1'; a.async = true;
    a.onload = function () { var b = document.createElement('script'); b.src = '/assets/rec/rec.js?v=7'; b.async = true; document.head.appendChild(b); };
    document.head.appendChild(a);
  }
  function later(f) { (window.requestIdleCallback || function (g) { setTimeout(g, 400); })(f, { timeout: 800 }); }
  if (critical) { later(load); return; }
  var mode = null;
  try { var c = JSON.parse(sessionStorage.getItem('ce_rec_mode') || 'null'); if (c && Date.now() - c.at < 600000) mode = c.mode; } catch (e) {}
  if (mode) { if (mode === 'all') later(load); return; }
  later(function () {
    fetch('/api/rec/cfg').then(function (r) { return r.json(); }).then(function (d) {
      try { sessionStorage.setItem('ce_rec_mode', JSON.stringify({ mode: d.mode, at: Date.now() })); } catch (e) {}
      if (d.mode === 'all') load();
    }).catch(function () {});
  });
})();
