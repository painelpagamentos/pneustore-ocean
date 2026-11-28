/* Rastreamento da visita (mesmo esquema do checkout da Pneustore):
   - guarda as UTMs da campanha em localStorage "mdn_utms" (30 dias) e expõe window.mdnUtmQuery() para levar ao /checkout;
   - avisa o painel /admin quando o cliente coloca algo no carrinho (carrinho abandonado), mesmo que saia antes do checkout. */
(function () {
  'use strict';
  var UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'src', 'sck', 'fbclid', 'gclid', 'ttclid'];
  try {
    var q = new URLSearchParams(location.search), found = {}, any = false;
    // valores com variáveis do Meta não preenchidas ({{campaign.name}}...) não valem
    UTM_KEYS.forEach(function (k) { var v = q.get(k); if (v && !/\{\{|\}\}/.test(v)) { found[k] = v.slice(0, 300); any = true; } });
    var old = JSON.parse(localStorage.getItem('mdn_utms') || 'null');
    var fresh = old && old.at && Date.now() - old.at < 30 * 24 * 3600 * 1000;
    // visita sem campanha válida não apaga a campanha de um anúncio que o cliente já clicou antes
    if (any && !found.utm_campaign && fresh && old.utm_campaign) any = false;
    if (any) {
      if (fresh && old.utm_source === found.utm_source && old.utm_campaign === found.utm_campaign) found = Object.assign({}, old, found);
      found.at = Date.now(); localStorage.setItem('mdn_utms', JSON.stringify(found));
    } else if (old && !fresh) localStorage.removeItem('mdn_utms');
  } catch (e) { }

  window.mdnUtmQuery = function () {
    try {
      var u = JSON.parse(localStorage.getItem('mdn_utms') || 'null'); if (!u) return '';
      var p = new URLSearchParams(); UTM_KEYS.forEach(function (k) { if (u[k] && !/\{\{|\}\}/.test(u[k])) p.set(k, u[k]); });
      var s = p.toString(); return s ? '?' + s : '';
    } catch (e) { return ''; }
  };

  var cartTimer, cartSent = '';
  function leadSid() {
    try {
      var v = JSON.parse(localStorage.getItem('mdn_sid') || 'null');
      if (!v || !/^[a-f0-9]{16,64}$/.test(v)) {
        var a = new Uint8Array(16); (window.crypto || window.msCrypto).getRandomValues(a);
        v = Array.prototype.map.call(a, function (x) { return ('0' + x.toString(16)).slice(-2); }).join('');
        localStorage.setItem('mdn_sid', JSON.stringify(v));
      }
      return v;
    } catch (e) { return ''; }
  }
  window.mdnNotifyCart = function (lines) {
    clearTimeout(cartTimer);
    cartTimer = setTimeout(function () {
      try {
        if (/^\/(checkout|pedido|obrigado|admin)/.test(location.pathname)) return; // o checkout já envia o dele
        var items = (lines || []).filter(function (l) { return l && l.q > 0; }).map(function (l) { return { id: String(l.id), quantity: l.q }; });
        if (!items.length) return;
        var fp = JSON.stringify(items); if (fp === cartSent) return;
        var id = leadSid(); if (!id) return;
        var tr = {}; try { var u = JSON.parse(localStorage.getItem('mdn_utms') || 'null') || {}; ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'src', 'sck'].forEach(function (k) { if (u[k]) tr[k] = u[k]; }); } catch (e) { }
        var body = JSON.stringify({ sid: id, stage: 'cart', items: items, tracking: tr });
        cartSent = fp;
        if (navigator.sendBeacon) navigator.sendBeacon('/api/lead', new Blob([body], { type: 'application/json' }));
        else fetch('/api/lead', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body, keepalive: true });
      } catch (e) { }
    }, 2500);
  };
})();
