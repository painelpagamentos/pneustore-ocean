// Cupom da ROTA PREMIADA (ex.: 90%OFF): fica guardado no navegador, vale em todo o site e é cobrado no Pix (o servidor confere o cupom).
// window.mdnCoupon.get() -> { token, code, pct, exp } ou null · price(centavos) -> preço unitário com o desconto (mesma conta do servidor)
(function () {
  'use strict';
  var K = 'mdn_coupon';
  function read() { try { return JSON.parse(localStorage.getItem(K) || 'null'); } catch (e) { return null; } }
  function get() { var c = read(); if (!c || !c.token || !(c.pct > 0 && c.pct < 100) || !(c.exp > Date.now())) return null; return c; }
  function set(c) { try { localStorage.setItem(K, JSON.stringify(c)); } catch (e) { } chip(); document.dispatchEvent(new CustomEvent('mdn-coupon')); }
  function clear() { try { localStorage.removeItem(K); } catch (e) { } chip(); document.dispatchEvent(new CustomEvent('mdn-coupon')); }
  function price(p) { var c = get(); return c ? Math.max(1, Math.round(p * (100 - c.pct) / 100)) : p; }
  window.mdnCoupon = { get: get, set: set, clear: clear, price: price };

  // etiqueta "Cupom ativo" nas páginas da loja (no checkout o cupom aparece no resumo do pedido)
  var skip = /^\/(checkout|obrigado|pedido|velocidade|recuperar|email)/.test(location.pathname);
  function chip() {
    var old = document.getElementById('mdn-cpn'); if (old) old.remove();
    var c = get(); if (!c || skip || !document.body) return;
    var d = document.createElement('div'); d.id = 'mdn-cpn';
    var left = Math.max(1, Math.round((c.exp - Date.now()) / 3600e3));
    d.innerHTML = '<b>Cupom ' + c.code + '</b><span>aplicado em todo o site · vale por mais ' + left + (left === 1 ? ' hora' : ' horas') + '</span>';
    document.body.appendChild(d);
  }
  var css = document.createElement('style');
  css.textContent = '#mdn-cpn{position:fixed;left:12px;bottom:12px;z-index:90;max-width:calc(100vw - 24px);display:flex;flex-direction:column;gap:1px;padding:9px 14px 9px 38px;border-radius:10px;background:#17603f;color:#fff;font:600 12px/1.25 Arial,sans-serif;box-shadow:0 4px 14px rgba(0,0,0,.28)}' +
    '#mdn-cpn:before{content:"%";position:absolute;left:10px;top:50%;transform:translateY(-50%);width:20px;height:20px;border-radius:50%;background:#fff;color:#17603f;font:800 13px/20px Arial,sans-serif;text-align:center}' +
    '#mdn-cpn b{font-size:13px;letter-spacing:.02em}#mdn-cpn span{font-weight:400;opacity:.92}';
  (document.head || document.documentElement).appendChild(css);
  function init() {
    chip();
    var c = get(); if (!c) { if (read()) clear(); return; }
    // confere com o servidor uma vez por sessão (cupom inválido ou vencido sai sozinho)
    var ck = 'mdn_cpn_ok:' + c.token; try { if (sessionStorage.getItem(ck)) return; } catch (e) { }
    fetch('/api/coupon?t=' + encodeURIComponent(c.token), { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (d) {
      if (d && d.ok) { try { sessionStorage.setItem(ck, '1'); } catch (e) { } } else clear();
    }).catch(function () { });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
