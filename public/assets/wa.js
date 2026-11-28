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
