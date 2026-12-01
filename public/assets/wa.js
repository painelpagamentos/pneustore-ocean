// Rodízio de WhatsApp: troca o número de todos os links wa.me do site pelo número deste cliente (sorteado no servidor e mantido por cookie).
(function () {
  'use strict';
  var K = 'wa_sel', phone = '';
  try { phone = sessionStorage.getItem(K) || ''; } catch (e) {}
  function apply() {
    if (!phone) return; window.__WA = { phone: phone };
    var as = document.querySelectorAll('a[href*="wa.me/"],a[href*="api.whatsapp.com/send"]');
    for (var i = 0; i < as.length; i++) {
      var h = as[i].getAttribute('href'), n = h.replace(/(wa\.me\/)\d*/, '$1' + phone).replace(/(phone=)\d+/, '$1' + phone);
      if (n !== h) as[i].setAttribute('href', n);
    }
    // texto visível: troca o número antigo (e qualquer telefone dentro de link wa.me) pelo número atual, formatado
    var f = phone.replace(/^55/, ''), fmt = f.length === 11 ? '(' + f.slice(0, 2) + ') ' + f.slice(2, 7) + '-' + f.slice(7) : f.length === 10 ? '(' + f.slice(0, 2) + ') ' + f.slice(2, 6) + '-' + f.slice(6) : '';
    if (fmt) {
      var PH = /\(\d{2}\)\s?9?\d{4}-\d{4}/, OLD = /\(16\) 99764-8401/g, w = document.createTreeWalker(document.body || document.documentElement, NodeFilter.SHOW_TEXT), n;
      while ((n = w.nextNode())) {
        var v = n.nodeValue, p = n.parentNode, inWa = p && p.closest && p.closest('a[href*="wa.me/"],a[href*="api.whatsapp.com/send"]');
        if (!v || v.indexOf('-') < 0 || !p || /^(SCRIPT|STYLE|TEXTAREA)$/.test(p.nodeName)) continue;
        var nv = inWa ? v.replace(PH, fmt) : v.replace(OLD, fmt);
        if (nv !== v) n.nodeValue = nv;
      }
    }
    var ps = document.querySelectorAll('[data-support-phone]');
    for (var j = 0; j < ps.length; j++) if (ps[j].getAttribute('data-support-phone') !== phone) ps[j].setAttribute('data-support-phone', phone);
  }
  var raf = 0, sched = function () { if (!raf) raf = requestAnimationFrame(function () { raf = 0; apply(); }); };
  apply();
  document.addEventListener('DOMContentLoaded', apply);
  try { new MutationObserver(sched).observe(document.documentElement, { childList: true, subtree: true }); } catch (e) {}
  fetch('/api/wa', { credentials: 'same-origin', cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (d) {
    if (d && d.phone) { phone = String(d.phone); try { sessionStorage.setItem(K, phone); } catch (e) {} apply(); }
  }).catch(function () {});
})();
