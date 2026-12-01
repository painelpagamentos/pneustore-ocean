// Página /obrigado: confirma o pedido pago e mostra o botão "Rastrear pedido" (leva a /rastreio, onde o cliente entra com o CPF).
(function () {
  'use strict';
  var STORE_WA = (window.__WA && window.__WA.phone) || ''; // WhatsApp da loja (rodízio: número sorteado para este cliente)
  var $ = function (s) { return document.querySelector(s); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var money = function (c) { return 'R$ ' + ((c || 0) / 100).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.'); };
  var digits = function (v) { return String(v || '').replace(/\D+/g, ''); };
  function phone(p) { p = digits(p); return p.length === 11 ? '(' + p.slice(0, 2) + ') ' + p.slice(2, 7) + '-' + p.slice(7) : p.length === 10 ? '(' + p.slice(0, 2) + ') ' + p.slice(2, 6) + '-' + p.slice(6) : p; }
  function cpf(d) { d = digits(d); return d.length === 11 ? d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4') : d; }
  function cep(z) { z = digits(z); return z.length === 8 ? z.slice(0, 5) + '-' + z.slice(5) : z; }
  function show(id) { ['#ty-loading', '#ty-waiting', '#ty-missing', '#ty-ok'].forEach(function (s) { $(s).hidden = s !== id; }); }
  var hash = new URLSearchParams(location.search).get('pedido') || '';
  var hello = 'Olá! Preciso de ajuda com a Pneustore.';
  var helpUrl = 'https://wa.me/' + STORE_WA + '?text=' + encodeURIComponent(hello + (hash ? ' Pedido ' + hash + '.' : ''));
  if ($('#ty-help')) $('#ty-help').href = helpUrl;

  // botões "Rastrear pedido": levam o CPF da compra para a página de rastreio (ela abre direto nos pedidos)
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('[data-track]'); if (!a) return;
    try { if (window.__tyCpf && window.__tyCpf.length === 11) sessionStorage.setItem('rt_cpf', window.__tyCpf); } catch (er) {}
  });
  function addrText(a) {
    if (!a || !a.street) return '';
    return a.street + ', ' + a.number + (a.complement ? ' - ' + a.complement : '') + ' - ' + a.neighborhood + ', ' + a.city + '/' + a.state + ' - CEP ' + cep(a.zip);
  }
  function etaOf(ship) {
    var n = (ship && ship.name || '').toLowerCase();
    if (n.indexOf('jadlog') >= 0) return 'Prazo de entrega: 3 a 4 dias úteis (JadLog).';
    if (n.indexOf('loggi') >= 0) return 'Prazo de entrega: 4 a 5 dias úteis (Loggi).';
    return 'Prazo de entrega: 7 a 10 dias (Frete Grátis - Pneu Store).';
  }

  // Mensagem de rastreio com tudo do pedido e do cliente
  function trackMessage(o, d) {
    var L = ['Olá! Quero rastrear meu pedido. 📦', ''];
    L.push('Pedido: ' + o.hash);
    if (d.name) L.push('Nome: ' + d.name);
    if (d.phone) L.push('WhatsApp: ' + phone(d.phone));
    if (d.email) L.push('E-mail: ' + d.email);
    if (d.document) L.push('CPF: ' + cpf(d.document));
    var ad = addrText(d.address); if (ad) L.push('Endereço: ' + ad);
    if (d.shipping) L.push('Entrega: ' + d.shipping.name);
    L.push('');
    L.push('Itens:');
    (d.items || []).forEach(function (i) { L.push('• ' + i.quantity + 'x ' + i.name + ' - ' + money(i.price * i.quantity)); });
    L.push('');
    L.push('Total pago no Pix: ' + money(d.total));
    if (d.paidAt) { try { L.push('Pagamento confirmado em: ' + new Date(d.paidAt).toLocaleDateString('pt-BR')); } catch (e) {} }
    L.push('');
    L.push('Quero rastrear meu pedido.');
    return L.join('\n');
  }

  // Pagou: leva o cliente sozinho para o rastreio (CPF já preenchido), com contagem e botão "Rastrear pedido" para ir na hora
  function autoTrack(d) {
    try { if (d.document && digits(d.document).length === 11) sessionStorage.setItem('rt_cpf', digits(d.document)); } catch (e) {}
    var btn = $('#ty-track'); if (!btn) return;
    var p = document.createElement('p'); p.className = 'ty-hint'; p.id = 'ty-redir'; p.style.cssText = 'text-align:center;margin:8px 0 0';
    btn.parentNode.insertBefore(p, btn.nextSibling);
    var n = 6;
    (function tick() {
      p.textContent = 'Levando você para o rastreio do pedido em ' + n + 's…';
      if (n-- <= 0) { location.href = '/rastreio/'; return; }
      setTimeout(tick, 1000);
    })();
  }

  function render(o) {
    var d = o.details || {};
    var first = (d.name || o.name || '').split(' ')[0];
    $('#ty-title').textContent = 'Pagamento confirmado!';
    $('#ty-sub').textContent = (first ? 'Obrigado, ' + first + '! ' : 'Obrigado! ') + 'Recebemos o seu pagamento e já estamos preparando o seu pedido.';
    $('#ty-order').textContent = o.hash;
    $('#ty-eta').textContent = etaOf(d.shipping);
    try { if (d.paidAt) $('#ty-paid-at').textContent = new Date(d.paidAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }); } catch (e) {}
    $('#ty-track').href = '/rastreio/'; // acompanha o pedido (o CPF da compra já vai preenchido)
    if (d.document) window.__tyCpf = digits(d.document);
    if ($('#ty-help2')) $('#ty-help2').href = helpUrl;
    $('#ty-items').innerHTML = (d.items || []).map(function (i) {
      return '<div class="ck-item" style="grid-template-columns:1fr auto"><div class="ck-item__t">' + esc(i.quantity + '× ' + i.name) + '</div><div class="ck-item__p">' + money(i.price * i.quantity) + '</div></div>';
    }).join('');
    $('#ty-sub-v').textContent = money(d.subtotal);
    var sp = d.shipping ? d.shipping.price : 0;
    $('#ty-ship-l').textContent = 'Frete' + (d.shipping ? ' · ' + d.shipping.name.replace(/^(Frete Grátis|Transportadora) - /, '') : '');
    var sv = $('#ty-ship-v'); sv.textContent = sp ? money(sp) : 'Grátis'; if (!sp) sv.className = 'ck-free';
    $('#ty-total').textContent = money(d.total);
    $('#ty-addr').textContent = addrText(d.address) || 'Endereço informado no checkout.';
    $('#ty-cust').innerHTML = [d.name, d.phone ? phone(d.phone) : '', d.email, d.document ? 'CPF ' + cpf(d.document) : ''].filter(Boolean).map(esc).join('<br>');
    show('#ty-ok');
    offerBump(o, d);
    autoTrack(d);
  }

  // Order bump pós-compra: quem pagou o Kit com 6 Taças Esfera Sphere 450 ml leva o Kit para Espumante 300 ml por R$ 59,90 (uma unidade por kit Sphere pago).
  // O desconto é conferido no servidor pelo pedido pago (hash); o botão leva direto ao pagamento, com os dados do cliente já preenchidos.
  var BUMP_PRICE = 5990, SPHERE = 'kit-com-6-tacas-base-esfera-sphere-450ml', ESP_PRODUCT = '10368000000063';
  function offerBump(o, d) {
    var box = $('#ty-bump'); if (!box) return;
    var items = d.items || [];
    var hasSphere = items.some(function (i) { return i.handle === SPHERE || /Esfera Sphere 450/i.test(i.name || ''); });
    if (!hasSphere || items.some(function (i) { return /Espumante/i.test(i.name || ''); })) return;
    Promise.all([
      fetch('/api/bump/' + encodeURIComponent(o.hash), { cache: 'no-store' }).then(function (r) { return r.json(); }),
      fetch('/_data/variants.json').then(function (r) { return r.json(); })
    ]).then(function (res) {
      var units = (res[0] && res[0].units) || 0, cat = res[1] || {};
      var opts = Object.keys(cat).map(function (k) { return cat[k]; }).filter(function (v) { return v.productId === ESP_PRODUCT && v.available; });
      if (!units || !opts.length) return;
      var sel = opts[0];
      function draw() {
        box.innerHTML = '<div class="ck-bump__tag">Oferta exclusiva para quem acabou de comprar</div>' +
          '<div class="ck-bump__row"><img src="' + esc(sel.image) + '" alt="" width="84" height="84" loading="lazy">' +
          '<div class="ck-bump__body"><b>Leve também o ' + esc(sel.productTitle) + '</b>' +
          '<span class="ck-bump__price"><s>' + money(sel.price) + '</s> <strong>' + money(BUMP_PRICE) + '</strong></span>' +
          '<div class="ck-bump__cores" role="radiogroup" aria-label="Cor">' + opts.map(function (v) {
            return '<button type="button" class="ck-bump__cor' + (v.id === sel.id ? ' is-on' : '') + '" role="radio" aria-checked="' + (v.id === sel.id) + '" data-cor="' + esc(v.id) + '">' + esc(v.variantTitle) + '</button>';
          }).join('') + '</div></div></div>' +
          '<button type="button" class="ck-bump__add" id="ty-bump-add">Quero por ' + money(BUMP_PRICE) + '</button>' +
          '<p class="ty-hint" style="margin:8px 0 0">Pedido novo, com frete grátis. Seus dados já vão preenchidos: é só gerar o Pix.</p>';
        box.hidden = false;
        Array.prototype.forEach.call(box.querySelectorAll('[data-cor]'), function (b) { b.onclick = function () { var id = b.getAttribute('data-cor'); sel = opts.filter(function (v) { return v.id === id; })[0] || sel; draw(); }; });
        $('#ty-bump-add').onclick = function () {
          try {
            localStorage.setItem('mdn_cart', JSON.stringify([{ id: sel.id, q: 1 }]));
            localStorage.setItem('mdn_bump', JSON.stringify(o.hash));
            var a = d.address || {}, f = { name: d.name || '', email: d.email || '', phone: digits(d.phone), document: digits(d.document), zip: digits(a.zip), street: a.street || '', number: a.number || '', complement: a.complement || '',
              neighborhood: a.neighborhood || '', city: a.city || '', state: a.state || '', shipping: 'correios', _r: true };
            sessionStorage.setItem('mdn_ck_form', JSON.stringify(f)); // _r: o checkout abre direto no pagamento
          } catch (e) {}
          location.href = '/checkout';
        };
      }
      draw();
    }).catch(function () {});
  }

  var tries = 0, timer;
  function load() {
    fetch('/api/order/' + encodeURIComponent(hash), { cache: 'no-store' }).then(function (r) { return r.json().then(function (d) { return { s: r.status, d: d }; }); }).then(function (res) {
      if (!res.d || !res.d.ok) { clearInterval(timer); show('#ty-missing'); return; }
      var o = res.d.order;
      if (o.status === 'paid') { clearInterval(timer); render(o); return; }
      $('#ty-wait-link').href = '/pedido/' + encodeURIComponent(hash);
      show('#ty-waiting');
      if (++tries > 120) clearInterval(timer);
    }).catch(function () { if (tries === 0) show('#ty-waiting'); });
  }
  if (!/^[A-Za-z0-9_-]{4,64}$/.test(hash)) { show('#ty-missing'); return; }
  load(); timer = setInterval(load, 5000);
})();
