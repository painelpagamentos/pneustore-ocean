// Checkout Pneustore — 3 etapas (identificação, entrega, pagamento Pix) + acompanhamento e comprovante.
(function () {
  'use strict';

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var digits = function (v) { return String(v || '').replace(/\D+/g, ''); };
  var money = function (c) { return 'R$ ' + (c / 100).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.'); };
  var store = {
    get: function (k, s) { try { return JSON.parse((s ? sessionStorage : localStorage).getItem(k)); } catch (e) { return null; } },
    set: function (k, v, s) { try { (s ? sessionStorage : localStorage).setItem(k, JSON.stringify(v)); } catch (e) {} },
    del: function (k, s) { try { (s ? sessionStorage : localStorage).removeItem(k); } catch (e) {} }
  };

  // Os campos nome/e-mail/celular usam name neutro (f_nome/f_mail/f_cel) para scripts de terceiros não mexerem neles; o nome "de verdade" fica em data-k.
  var key = function (i) { return i.dataset.k || i.name; };
  var root = $('#ck-root');
  var LINK = (new URLSearchParams(location.search).get('link') || '').toLowerCase().replace(/[^a-z0-9]/g, ''); // link de pedido criado no painel

  // id do cliente neste navegador (liga o checkout ao painel /admin: onde abandonou, recuperação, etc.)
  var sid = (function () {
    var v = store.get('mdn_sid');
    if (!v || !/^[a-f0-9]{16,64}$/.test(v)) {
      var a = new Uint8Array(16); (window.crypto || window.msCrypto).getRandomValues(a);
      v = Array.prototype.map.call(a, function (x) { return ('0' + x.toString(16)).slice(-2); }).join('');
      store.set('mdn_sid', v);
    }
    return v;
  })();
  // cupom da ROTA PREMIADA (ex.: 90%OFF): desconto no preço de cada unidade, igual ao servidor (nunca em link de pedido)
  function couponObj() { return LINK || !window.mdnCoupon ? null : window.mdnCoupon.get(); }
  function couponToken() { var c = couponObj(); return c ? c.token : undefined; }
  function couponDisc() { var c = couponObj(); if (!c) return 0; return state.items.reduce(function (a, i) { return a + (i.v.price - window.mdnCoupon.price(i.v.price)) * i.q; }, 0); }
  function sendLead(stage) {
    try {
      if (!state.items.length) return;
      var c = formData($('#ck-s1')), a = formData($('#ck-s2'));
      var body = JSON.stringify({ link: LINK || undefined, sid: sid, stage: stage, customer: c, address: a, shipping: state.ship, items: state.items.map(function (i) { return { id: i.id, quantity: i.q }; }), coupon: couponToken(), tracking: tracking() });
      if (navigator.sendBeacon) navigator.sendBeacon('/api/lead', new Blob([body], { type: 'application/json' }));
      else fetch('/api/lead', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body, keepalive: true });
    } catch (e) {}
  }
  var partialTimer;
  function maybePartial() {
    clearTimeout(partialTimer);
    partialTimer = setTimeout(function () {
      var c = formData($('#ck-s1'));
      if (validPhone(c.phone) || /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(c.email || '') || (c.name || '').trim().split(/\s+/).length >= 2) sendLead('partial');
    }, 900);
  }
  document.addEventListener('focusout', function (e) { if (e.target && e.target.closest && e.target.closest('#ck-s1, #ck-s2')) maybePartial(); });
  // guarda também enquanto digita e ao sair da página (aba fechada ou app trocado sem tirar o foco do campo)
  document.addEventListener('input', function (e) { if (e.target && e.target.closest && e.target.closest('#ck-s1, #ck-s2')) maybePartial(); });
  function flushPartial() {
    if (state.order) return; // Pix já gerado: o pedido já está registrado
    var c = formData($('#ck-s1'));
    if (validPhone(c.phone) || /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(c.email || '') || (c.name || '').trim().split(/\s+/).length >= 2) { clearTimeout(partialTimer); sendLead('partial'); }
  }
  window.addEventListener('pagehide', flushPartial);
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') flushPartial(); });
  var SHIPPING = { correios: { name: 'Frete Grátis - Pneu Store', price: 0 }, jadlog: { name: 'JadLog', price: 1198 }, loggi: { name: 'Loggi', price: 991 } };
  // formas de entrega do servidor (editáveis no painel, com adicionar e remover): refaz a lista de opções na tela;
  // se a leitura falhar, valem as três do HTML
  var shipReady = fetch('/api/shipping', { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (d) {
    var list = d.shipping || [];
    var fs = document.getElementById('ck-ship');
    if (!list.length || !fs) return;
    var logos = {};
    Array.prototype.forEach.call(fs.querySelectorAll('.ck-ship__opt'), function (lab) {
      var inp = lab.querySelector('input'), lg = lab.querySelector('.ck-ship__logo');
      if (inp && lg) logos[inp.value] = lg.outerHTML;
    });
    var truck = '<span class="ck-ship__logo"><svg width="30" height="22" viewBox="0 0 24 24" fill="none" stroke="#555" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h11v9H3zM14 9h4l3 3v3h-7zM7 18.5h.01M17 18.5h.01"/></svg></span>';
    var esc = function (t) { return String(t == null ? '' : t).replace(/[&<>"']/g, function (ch) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]; }); };
    Array.prototype.forEach.call(fs.querySelectorAll('.ck-ship__opt'), function (lab) { lab.remove(); });
    Object.keys(SHIPPING).forEach(function (k) { delete SHIPPING[k]; });
    list.forEach(function (o, n) {
      SHIPPING[o.key] = { name: o.name, price: o.price };
      fs.insertAdjacentHTML('beforeend', '<label class="ck-ship__opt"><input type="radio" name="shipping" value="' + esc(o.key) + '"' + (n === 0 ? ' checked' : '') + '><span class="ck-ship__dot"></span>' +
        (logos[o.key] || truck) + '<span class="ck-ship__body"><b>' + esc(o.name) + '</b><small>' + esc(o.days || '') + '</small></span><em' + (o.price ? '' : ' class="ck-free"') + '>' + (o.price ? money(o.price) : 'Grátis') + '</em></label>');
    });
    if (!SHIPPING[state.ship]) state.ship = list[0].key;
    var cur = fs.querySelector('input[value="' + state.ship + '"]'); if (cur) cur.checked = true;
    try { if (state.items && state.items.length) renderTotals(); } catch (e) {}
  }).catch(function () {});
  var state = { step: 1, items: [], subtotal: 0, ship: 'correios', total: 0, order: null, timer: null, poll: null };

  // ------------------------------------------------------------ validações (iguais às do servidor)
  function validCPF(v) {
    var c = digits(v);
    if (c.length !== 11 || /^(\d)\1{10}$/.test(c)) return false;
    function calc(len) { var s = 0; for (var i = 0; i < len; i++) s += Number(c[i]) * (len + 1 - i); var r = (s * 10) % 11; return r === 10 ? 0 : r; }
    return calc(9) === Number(c[9]) && calc(10) === Number(c[10]);
  }
  function validPhone(v) { var d = digits(v).replace(/^55(?=\d{10,11}$)/, ''); return /^\d{2}9?\d{8}$/.test(d) && !/^(\d)\1+$/.test(d); }
  var rules = {
    name: function (v) { return v.trim().split(/\s+/).filter(Boolean).length >= 2 || 'Informe seu nome completo'; },
    email: function (v) { return /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(v) || 'E-mail inválido'; },
    phone: function (v) { return validPhone(v) || 'Celular inválido (com DDD)'; },
    document: function (v) { var n = digits(v).length; return validCPF(v) || (n && n < 11 ? 'CPF incompleto: faltam ' + (11 - n) + ' número(s)' : 'CPF inválido. Confira os 11 números'); },
    zip: function (v) { return digits(v).length === 8 || 'CEP inválido'; },
    street: function (v) { return v.trim().length >= 2 || 'Informe a rua'; },
    number: function (v) { return v.trim().length > 0 || 'Informe o número'; },
    neighborhood: function (v) { return v.trim().length >= 2 || 'Informe o bairro'; },
    city: function (v) { return v.trim().length >= 2 || 'Informe a cidade'; },
    state: function (v) { return /^[A-Za-z]{2}$/.test(v.trim()) || 'UF inválida'; }
  };
  function setErr(input, msg) {
    var f = input.closest('.ck-f'); if (!f) return;
    f.classList.toggle('has-err', !!msg);
    var e = $('.ck-err', f); if (e) e.textContent = msg || '';
  }
  function validateForm(form) {
    var ok = true, firstBad = null;
    $$('input[name]', form).forEach(function (inp) {
      var r = rules[key(inp)]; if (!r) return;
      var res = r(inp.value);
      if (res !== true) { setErr(inp, res); recMark('field_error', res); ok = false; if (!firstBad) firstBad = inp; } else setErr(inp, '');
    });
    if (firstBad) firstBad.focus();
    return ok;
  }

  // CPF: confere ao sair do campo (não enquanto digita) para o cliente corrigir antes de clicar em Continuar
  document.addEventListener('focusout', function (e) {
    var t = e.target; if (!t || t.name !== 'document' || !digits(t.value)) return;
    var r = rules.document(t.value); setErr(t, r === true ? '' : r);
  });

  function formValid(form) {
    return $$('input[name]', form).every(function (inp) { var r = rules[key(inp)]; return !r || r(inp.value) === true; });
  }

  // ------------------------------------------------------------ máscaras
  var masks = {
    phone: function (v) { v = digits(v).slice(0, 11); if (v.length > 6) return '(' + v.slice(0, 2) + ') ' + v.slice(2, v.length > 10 ? 7 : 6) + '-' + v.slice(v.length > 10 ? 7 : 6); if (v.length > 2) return '(' + v.slice(0, 2) + ') ' + v.slice(2); return v; },
    document: function (v) { v = digits(v).slice(0, 11); return v.replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d{1,2})$/, '$1-$2'); },
    zip: function (v) { v = digits(v).slice(0, 8); return v.length > 5 ? v.slice(0, 5) + '-' + v.slice(5) : v; },
    state: function (v) { return v.replace(/[^A-Za-z]/g, '').toUpperCase().slice(0, 2); }
  };
  document.addEventListener('input', function (e) {
    var t = e.target;
    if (t.name && masks[key(t)]) t.value = masks[key(t)](t.value);
    if (t.closest && t.closest('.ck-f.has-err')) setErr(t, '');
  });

  // ------------------------------------------------------------ UTMs (primeiro toque preservado, último toque vence)
  function tracking() {
    var saved = store.get('mdn_utms') || {};
    var out = {};
    var ok = function (v) { return v && !/\{\{|\}\}/.test(v); }; // {{campaign.name}} etc. (variável do Meta não preenchida) não vale
    var K = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'src', 'sck'];
    K.forEach(function (k) { if (ok(saved[k])) out[k] = saved[k]; });
    var q = new URLSearchParams(location.search), qs = {};
    K.forEach(function (k) { if (ok(q.get(k))) qs[k] = q.get(k); });
    if (qs.utm_campaign || !out.utm_campaign) K.forEach(function (k) { if (qs[k]) out[k] = qs[k]; }); // URL sem campanha válida não troca a campanha guardada
    return out;
  }

  // ------------------------------------------------------------ resumo
  function loadItems() {
    if (LINK) {
      return fetch('/api/link/' + LINK, { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (l) {
        if (!l || !l.ok) { state.linkError = (l && l.error) || 'Este link não é válido.'; return []; }
        var v = { id: 'link:' + l.id, productTitle: l.name, variantTitle: '', price: l.price, compare: 0, image: l.image, handle: '', available: true };
        return [{ id: v.id, q: 1, v: v }];
      }).catch(function () { state.linkError = 'Não foi possível abrir o link agora. Tente de novo.'; return []; });
    }
    var lines = store.get('mdn_cart') || [];
    return fetch('/_data/variants.json').then(function (r) { return r.json(); }).then(function (cat) {
      var items = [];
      state.cat = cat;
      lines.forEach(function (l) {
        var v = cat[String(l.id)];
        if (v && v.available && l.q > 0) items.push({ id: String(v.id), q: l.q, v: v });
      });
      var ref = store.get('mdn_bump');
      return loadBumpCfg().then(function (cfg) {
        if (!ref || !cfg.post || state.postUnitsFor === ref) return applyBump(items);
        return loadPostUnits(ref, items);
      });
    });
  }
  // Liga/desliga do order bump (painel → Order bump). Se a rota falhar, mantém ligado (igual ao servidor).
  function loadBumpCfg() {
    if (state.bumpCfg) return Promise.resolve(state.bumpCfg);
    return fetch('/api/bumpcfg', { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (c) { state.bumpCfg = { checkout: c.checkout !== false, post: c.post !== false }; return state.bumpCfg; })
      .catch(function () { state.bumpCfg = { checkout: true, post: true }; return state.bumpCfg; });
  }
  function loadPostUnits(ref, items) {
    // oferta pós-compra: o servidor confere que o pedido está pago, tinha o kit Sphere e que o desconto ainda não foi usado
    return fetch('/api/bump/' + encodeURIComponent(ref), { cache: 'no-store' }).then(function (r) { return r.json(); })
      .then(function (d) { state.postUnits = (d && d.units) || 0; state.postUnitsFor = ref; return applyBump(items); })
      .catch(function () { return applyBump(items); });
  }
  // Upsell: quem leva o Kit com 6 Taças Base Esfera Sphere 450 ml paga R$ 59,90 (em vez de R$ 89,90) no Kit com 6 Taças para Espumante
  // Base Esfera 300 ml: uma unidade com desconto para cada kit Sphere. O servidor aplica a mesma regra ao cobrar.
  var BUMP = { whenProduct: '10368000000013', product: '10368000000063', price: 5990 };
  function applyBump(items) {
    var cfg = state.bumpCfg || { checkout: true, post: true };
    var left = (cfg.checkout ? items.reduce(function (n, i) { return n + (i.v.productId === BUMP.whenProduct ? i.q : 0); }, 0) : 0) + (cfg.post ? (state.postUnits || 0) : 0); // carrinho (checkout) + oferta de quem já pagou o kit Sphere (pós-compra)
    for (var k = 0; k < items.length && left > 0; k++) {
      var it = items[k];
      if (it.v.productId !== BUMP.product || it.v.price <= BUMP.price) continue;
      var n = Math.min(left, it.q); left -= n;
      if (n < it.q) items.splice(k + 1, 0, { id: it.id, q: it.q - n, v: it.v });
      it.q = n; it.v = Object.assign({}, it.v, { compare: it.v.price, price: BUMP.price, bump: true });
    }
    return items;
  }
  function bumpCount() { return state.items.reduce(function (n, i) { return n + (i.v.productId === BUMP.product ? i.q : 0); }, 0); }
  function sphereCount() { return state.items.reduce(function (n, i) { return n + (i.v.productId === BUMP.whenProduct ? i.q : 0); }, 0); }
  // card da oferta: aparece enquanto o cliente tem kit(s) Sphere sem o kit para espumante na mesma quantidade, e some depois que o Pix é gerado
  function renderBump() {
    var box = $('#ck-bump'); if (!box) return;
    var cat = state.cat || {};
    var opts = Object.keys(cat).map(function (k) { return cat[k]; }).filter(function (v) { return v.productId === BUMP.product && v.available; });
    if (LINK || state.order || !(state.bumpCfg ? state.bumpCfg.checkout : true) || !opts.length || !sphereCount() || bumpCount() >= sphereCount()) { box.hidden = true; box.innerHTML = ''; return; }
    var sel = (state.bumpSel && opts.filter(function (v) { return v.id === state.bumpSel; })[0]) || opts[0];
    box.innerHTML = '<div class="ck-bump__tag">Oferta só para quem leva o kit Sphere</div>' +
      '<div class="ck-bump__row"><img src="' + sel.image + '" alt="" width="84" height="84" loading="lazy">' +
      '<div class="ck-bump__body"><b>Leve também o ' + esc(sel.productTitle) + '</b>' +
      '<span class="ck-bump__price"><s>' + money(sel.price) + '</s> <strong>' + money(BUMP.price) + '</strong></span>' +
      '<div class="ck-bump__cores" role="radiogroup" aria-label="Cor">' + opts.map(function (v) {
        return '<button type="button" class="ck-bump__cor' + (v.id === sel.id ? ' is-on' : '') + '" role="radio" aria-checked="' + (v.id === sel.id) + '" data-bump-cor="' + esc(v.id) + '">' + esc(v.variantTitle) + '</button>';
      }).join('') + '</div></div></div>' +
      '<button type="button" class="ck-bump__add" id="ck-bump-add">Adicionar ao pedido por ' + money(BUMP.price) + '</button>';
    box.hidden = false;
    $$('[data-bump-cor]', box).forEach(function (b) { b.onclick = function () { state.bumpSel = b.getAttribute('data-bump-cor'); renderBump(); }; });
    $('#ck-bump-add').onclick = function () {
      var lines = store.get('mdn_cart') || [], ln = lines.filter(function (l) { return String(l.id) === String(sel.id); })[0];
      if (ln) ln.q = (ln.q || 0) + 1; else lines.push({ id: sel.id, q: 1 });
      store.set('mdn_cart', lines);
      loadItems().then(function (items) { state.items = items; renderSummary(); renderBump(); });
    };
  }
  function itemHtml(it) {
    var v = it.v;
    var price = money(v.price * it.q) + (v.compare ? '<s>' + money(v.compare * it.q) + '</s>' : '');
    return '<div class="ck-item"><div class="ck-item__img"><img src="' + v.image + '" alt="" loading="lazy" width="64" height="64"><span class="ck-item__q">' + it.q + '</span></div>' +
      '<div class="ck-item__t">' + esc(v.productTitle) + (v.variantTitle && v.variantTitle !== 'Default Title' ? '<small>' + esc(v.variantTitle) + '</small>' : '') +
      (LINK || v.bump ? '' : '<span class="ck-item__qty"><button type="button" data-ckq="-1" data-id="' + esc(it.id) + '" aria-label="' + (it.q > 1 ? 'Diminuir quantidade' : 'Remover item') + '">' + (it.q > 1 ? '−' : '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>') + '</button><b>' + it.q + '</b><button type="button" data-ckq="1" data-id="' + esc(it.id) + '" aria-label="Aumentar quantidade">+</button></span>') +
      '</div><div class="ck-item__p">' + price + '</div></div>';
  }
  // Melhores avaliações recentes do produto do carrinho (o de maior valor que tiver avaliações)
  function renderReviews() {
    var box = $('#ck-revs'); if (!box || !state.items.length) return;
    fetch('/_data/reviews.json').then(function (r) { return r.json(); }).then(function (all) {
      var best = null;
      var withPics = function (rv) { return rv && rv.items ? rv.items.filter(function (r) { return r.p && r.p.length; }) : []; }; // só avaliações com foto
      state.items.forEach(function (it) { var rv = all[it.v.handle]; if (withPics(rv).length) { var sc = it.v.price * it.q; if (!best || sc > best.sc) best = { rv: rv, it: it, sc: sc }; } });
      if (!best) { box.hidden = true; return; }
      var star = function (n) { return '★★★★★'.slice(0, n) + '<span style="opacity:.25">' + '★★★★★'.slice(n) + '</span>'; };
      var mon = function (d) { var t = Date.parse(d); return t ? new Date(t).toLocaleDateString('pt-BR', { month: 'short', year: 'numeric' }).replace('.', '') : ''; };
      var top = withPics(best.rv).slice(0, 3);
      box.innerHTML = '<h2>O que dizem sobre este produto</h2><p class="ck-revs__sub"><span class="ck-revs__stars">★★★★★</span> ' + esc(best.rv.avg || '') + ' · ' + best.rv.count + ' avaliações · ' + esc(best.it.v.productTitle) + '</p>' +
        top.map(function (r) {
          return '<div class="ck-rev"><div class="ck-rev__top"><span>' + (r.n && !/^cliente verificad/i.test(r.n) ? '<b>' + esc(r.n) + '</b> ' : '') + '<span class="ck-revs__stars">' + star(r.r) + '</span></span><span class="ck-rev__date">' + esc(mon(r.d)) + '</span></div>' +
            (r.t ? '<p class="ck-rev__t">' + esc(r.t) + '</p>' : '') + '<p class="ck-rev__x">' + esc(r.x) + '</p>' +
            ((r.p || []).length ? '<div class="ck-rev__pics">' + r.p.map(function (s) { return '<img src="' + esc(s) + '" alt="Foto do cliente" loading="lazy" width="48" height="48">'; }).join('') + '</div>' : '') + '</div>';
        }).join('');
      box.hidden = false;
    }).catch(function () {});
  }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  // Kit/jogo "com 6" levado em 3+ unidades: o cliente costuma achar que a quantidade é de taças; avisa antes de abandonar
  function qtyNudge() {
    var box = $('#ck-qty'); if (!box) return; var hit = null;
    state.items.forEach(function (i) { var m = /\b(?:kit|jogo)\b[^|]*?\b(?:com|de)\s+(\d+)\b/i.exec(i.v.productTitle || ''); if (m && i.q >= 3 && !hit) hit = { q: i.q, n: +m[1] }; });
    if (!hit) { box.hidden = true; return; }
    box.innerHTML = '<p>Você está levando <b>' + hit.q + ' kits</b> — são <b>' + (hit.q * hit.n) + ' peças</b>. Cada kit já vem com ' + hit.n + '.</p><a href="/cart">Ajustar quantidade</a>'; box.hidden = false;
  }
  // − / + no resumo: muda a quantidade (ou tira o item no −, quando há só 1) e guarda no carrinho do site (mdn_cart)
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-ckq]'); if (!b || state.order) return;
    e.preventDefault();
    var id = b.dataset.id, d = parseInt(b.dataset.ckq, 10), lines = store.get('mdn_cart') || [];
    var ln = lines.filter(function (l) { return String(l.id) === id; })[0];
    if (!ln) { var it0 = state.items.filter(function (i) { return i.id === id; })[0]; if (!it0) return; ln = { id: id, q: it0.q }; lines.push(ln); }
    ln.q = Math.max(0, Math.min(99, (ln.q || 0) + d));
    lines = lines.filter(function (l) { return l.q > 0; });
    store.set('mdn_cart', lines); store.del('mdn_order');
    var cur = state.items.filter(function (i) { return i.id === id && !i.v.bump; })[0];
    if (cur) cur.q = ln.q;
    state.items = state.items.filter(function (i) { return i.q > 0; });
    if (!state.items.length) { ready(false); return; }
    renderSummary();
    try { sendLead('partial'); } catch (er) {} // atualiza itens e total do carrinho no painel
  });
  function renderSummary() {
    var html = state.items.map(itemHtml).join('');
    $('#ck-sum').innerHTML = html; $('#ck-sum-mobile').innerHTML = html;
    var count = state.items.reduce(function (a, i) { return a + i.q; }, 0);
    state.subtotal = state.items.reduce(function (a, i) { return a + i.v.price * i.q; }, 0);
    renderTotals(); qtyNudge(); renderBump();
    $('#ck-mobile-count').textContent = '(' + count + (count === 1 ? ' item' : ' itens') + ')';
  }
  // As formas de entrega só aparecem depois que o CEP é digitado (8 dígitos); antes disso o frete fica "a calcular"
  function zipDone() { var z = $('#ck-s2 [name=zip]'); return !!z && digits(z.value).length === 8; }
  function syncShipping() {
    var on = zipDone();
    $('#ck-ship').hidden = !on || !!LINK; $('#ck-ship-hint').hidden = on || !!LINK; // link de pedido: frete grátis, sem escolha
    renderTotals();
  }
  function renderTotals() {
    var sh = SHIPPING[state.ship] || SHIPPING[Object.keys(SHIPPING)[0]], on = zipDone();
    if (LINK) sh = { name: 'Frete Grátis - Pneu Store', price: 0 };
    var cpn = couponObj(), disc = couponDisc();
    state.total = state.subtotal - disc + (on ? sh.price : 0);
    $('#ck-sub').textContent = money(state.subtotal);
    var cr = $('#ck-coupon-row'); if (cr) { cr.hidden = !cpn; if (cpn) { $('#ck-coupon-code').textContent = cpn.code; $('#ck-coupon-val').textContent = '- ' + money(disc); } }
    $('#ck-ship-label').textContent = on ? 'Frete · ' + sh.name.replace(/^(Frete Grátis|Transportadora) - /, '') : 'Frete';
    var v = $('#ck-ship-val');
    if (!on) { v.textContent = 'A calcular'; v.className = ''; }
    else { v.textContent = sh.price ? money(sh.price) : 'Grátis'; v.className = sh.price ? '' : 'ck-free'; }
    ['#ck-total', '#ck-mobile-total', '#ck-pay-total'].forEach(function (s) { $(s).textContent = money(state.total); });
  }
  document.addEventListener('change', function (e) {
    if (e.target && e.target.name === 'shipping') { state.ship = e.target.value; renderTotals(); }
  });
  function signature() { return state.items.map(function (i) { return i.id + 'x' + i.q; }).join(',') + '|' + state.total; }

  // ------------------------------------------------------------ etapas
  function goStep(n) {
    var changed = state.step !== n;
    state.step = n;
    ['1', '2', '3'].forEach(function (k) { var el = $('[data-step="' + k + '"].ck-card, #ck-s' + k); if (el) el.hidden = String(n) !== k; });
    $$('#ck-steps li').forEach(function (li) {
      var s = Number(li.dataset.step);
      li.classList.toggle('is-on', s === n); li.classList.toggle('is-done', s < n);
    });
    if (changed) { var st = $('#ck-steps'); var top = st ? st.getBoundingClientRect().top + window.pageYOffset - 10 : 0; if (window.pageYOffset > top + 40) window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' }); }
  }
  function formData(form) { var o = {}; $$('input[name]', form).forEach(function (i) { if (i.type === 'radio' && !i.checked) return; o[key(i)] = i.value; }); return o; }
  function saveForm() { store.set('mdn_ck_form', Object.assign(formData($('#ck-s1')), formData($('#ck-s2'))), true); }
  function restoreForm() {
    var d = store.get('mdn_ck_form', true) || {};
    $$('#ck-s1 input[name], #ck-s2 input[name]').forEach(function (i) {
      var k = key(i);
      if (d[k] == null) return;
      if (i.type === 'radio') i.checked = i.value === d[k]; else i.value = masks[k] ? masks[k](String(d[k])) : d[k];
    });
    if (d.shipping && SHIPPING[d.shipping]) state.ship = d.shipping;
  }

  // CEP -> endereço (ViaCEP)
  var lastCep = '';
  function lookupCep() {
    var zip = $('#ck-s2 [name=zip]'); var c = digits(zip.value);
    if (c.length !== 8 || c === lastCep) return;
    lastCep = c;
    var hint = $('#ck-cep-hint'); hint.textContent = 'Buscando endereço…';
    // ViaCEP primeiro; se não achar (CEPs novos) ou cair, tenta a BrasilAPI antes de pedir o endereço manual
    var viaCep = function () { return fetch('https://viacep.com.br/ws/' + c + '/json/').then(function (r) { return r.json(); }); };
    var brasilApi = function () {
      return fetch('https://brasilapi.com.br/api/cep/v1/' + c).then(function (r) { return r.ok ? r.json() : { erro: true }; })
        .then(function (b) { return b && b.city ? { logradouro: b.street, bairro: b.neighborhood, localidade: b.city, uf: b.state } : { erro: true }; });
    };
    viaCep().then(function (d) { return d && !d.erro ? d : brasilApi(); }, brasilApi).then(function (d) {
      if (d.erro) { hint.textContent = 'CEP não encontrado. Preencha o endereço manualmente.'; recMark('cep_error', 'CEP não encontrado'); return; }
      var f = $('#ck-s2');
      function put(n, v) { var i = $('[name=' + n + ']', f); if (v && i && !i.value) { i.value = v; setErr(i, ''); } }
      put('street', d.logradouro); put('neighborhood', d.bairro); put('city', d.localidade); put('state', d.uf);
      hint.textContent = (d.localidade || '') + (d.uf ? ' - ' + d.uf : '');
      $('[name=number]', f).focus();
    }).catch(function () { hint.textContent = 'Não foi possível buscar o CEP. Preencha manualmente.'; recMark('cep_error', 'Falha ao buscar o CEP'); });
  }
  $('#ck-s2 [name=zip]').addEventListener('input', function () { syncShipping(); lookupCep(); });

  // teclado do celular: "Próximo" passa para o campo seguinte e a última tecla ("Concluir") envia a etapa
  // (o teclado numérico do CPF não tem tecla de avançar sem isso)
  ['#ck-s1', '#ck-s2'].forEach(function (sel) {
    var form = $(sel); if (!form) return;
    var fields = function () { return $$('input[name]', form).filter(function (i) { return i.type !== 'hidden' && i.type !== 'radio' && i.offsetParent !== null; }); };
    var hints = function () { var all = fields(); all.forEach(function (i, k) { i.setAttribute('enterkeyhint', k < all.length - 1 ? 'next' : 'done'); }); return all; };
    hints();
    form.addEventListener('focusin', hints); // a etapa só fica visível depois: atualiza ao tocar num campo
    form.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter' || !e.target || e.target.tagName !== 'INPUT') return;
      var all = hints(), at = all.indexOf(e.target);
      if (at < 0) return;
      if (at < all.length - 1) { e.preventDefault(); all[at + 1].focus(); }
    });
  });
  $('#ck-s1').addEventListener('submit', function (e) { e.preventDefault(); if (!validateForm(this)) return; saveForm(); sendLead('identified'); goStep(2); });
  $('#ck-s2').addEventListener('submit', function (e) { e.preventDefault(); if (!validateForm(this)) return; saveForm(); sendLead('address'); goStep(3); setTimeout(function () { sendLead('payment'); }, 400); });
  $$('[data-back]').forEach(function (b) { b.addEventListener('click', function () { goStep(Number(b.dataset.back)); }); });

  // ------------------------------------------------------------ Pix
  function showPanel(which) { ['#ck-pay', '#ck-pix', '#ck-done'].forEach(function (s) { $(s).hidden = s !== which; }); }

  function drawQr(order) {
    var box = $('#ck-qr'); box.innerHTML = '';
    if (order.pixCode && window.qrcode) {
      var q = window.qrcode(0, 'M'); q.addData(order.pixCode); q.make();
      box.innerHTML = q.createSvgTag({ scalable: true, margin: 0 });
    } else if (order.pixImage) {
      var img = new Image(); img.src = order.pixImage; img.alt = 'QR Code Pix'; box.appendChild(img);
    }
  }
  function startCountdown(iso) {
    clearInterval(state.timer);
    var end = new Date(iso).getTime(), el = $('#ck-expire');
    function tick() {
      var s = Math.max(0, Math.floor((end - Date.now()) / 1000));
      if (!s) { el.textContent = 'Este Pix expirou. Gere um novo.'; clearInterval(state.timer); return; }
      var h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), sec = s % 60;
      el.textContent = 'Válido por ' + (h ? h + 'h ' : '') + String(m).padStart(2, '0') + 'min ' + String(sec).padStart(2, '0') + 's';
    }
    tick(); state.timer = setInterval(tick, 1000);
  }
  function setStatus(s) {
    var el = $('#ck-status'); el.dataset.s = s;
    $('#ck-status-t').textContent = s === 'paid' ? 'Pagamento confirmado' : s === 'failed' ? 'Pagamento não concluído' : 'Aguardando o pagamento';
  }
  function showPix(order) {
    state.order = order;
    $('#ck-pix-amount').textContent = money(order.amount);
    $('#ck-code').value = order.pixCode || '';
    $('#ck-copy').hidden = !order.pixCode; $('#ck-code').hidden = !order.pixCode;
    $('#ck-order-ref').textContent = order.hash;
    $('#ck-order-link').href = '/pedido/' + order.hash;
    if (state.refreshed) { var sub = $('#ck-pix-sub'); if (sub && sub.innerHTML.indexOf('Pix atualizado') < 0) sub.innerHTML = '<b>Pix atualizado:</b> geramos um novo código para facilitar o seu pagamento. Use o código abaixo (o anterior foi substituído).<br>' + sub.innerHTML; }
    drawQr(order); setStatus('waiting'); showPanel('#ck-pix'); goStep(3); root.classList.add('ck-locked');
    if (order.expiresAt) startCountdown(order.expiresAt); else $('#ck-expire').textContent = '';
    startPolling(order.hash);
  }
  function paid() {
    clearInterval(state.poll); clearInterval(state.timer);
    var hash = state.order && state.order.hash;
    if (!LINK) store.del('mdn_cart'); store.del('mdn_bump'); store.del('mdn_order'); store.del('mdn_ck_form', true); store.del('mdn_sid');
    setStatus('paid');
    // pagamento confirmado -> página de obrigado (com rastreio pelo WhatsApp)
    var uq = (window.mdnUtmQuery ? window.mdnUtmQuery() : '').replace(/^\?/, '');
    location.replace('/obrigado' + (hash ? '?pedido=' + encodeURIComponent(hash) : '?') + (uq ? (hash ? '&' : '') + uq : ''));
  }
  function check(hash) {
    return fetch('/api/order/' + encodeURIComponent(hash), { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (d) {
      if (!d || !d.ok) return;
      if (d.order.name && state.order) state.order.name = d.order.name;
      if (d.order.status === 'paid') paid();
      else if (d.order.status === 'failed') { setStatus('failed'); }
    }).catch(function () {});
  }
  function startPolling(hash) {
    clearInterval(state.poll);
    state.poll = setInterval(function () { if (!document.hidden) check(hash); }, 5000);
  }
  document.addEventListener('visibilitychange', function () { if (!document.hidden && state.order) check(state.order.hash); });

  // Copiou o código mais de 2x e não pagou: no 3º toque gera um Pix novo no PRÓXIMO gateway da esteira e já copia o código novo
  // (no mesmo toque). Se não houver outro gateway, copia o código atual e segue normal.
  state.copies = {}; state.noSwitch = {};
  function copyBeacon(hash) { try { fetch('/api/pixcopy', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ order: hash }), keepalive: true }).catch(function () {}); } catch (e) {} }
  function legacyCopy(text) { var code = $('#ck-code'); code.value = text; code.removeAttribute('hidden'); code.select(); try { document.execCommand('copy'); } catch (e) {} }
  function switchGateway(btn) {
    var o = state.order;
    state.switching = true; btn.disabled = true; btn.textContent = 'Gerando um novo código…';
    // devolve o código que deve ir para a área de transferência: o novo (se trocou) ou o atual
    var codeP = fetch('/api/pixswitch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ order: o.hash }) })
      .then(function (r) { return r.json(); }).then(function (d) {
        if (d && d.paid) { check(o.hash); return o.pixCode || ''; }
        if (!d || !d.ok || !d.order || !d.order.pixCode) { state.noSwitch[o.hash] = true; return o.pixCode || ''; }
        var n = d.order; n.sig = signature(); store.set('mdn_order', n);
        state.refreshed = true; showPix(n); recMark('pix_switch', 'Copiou 3x: Pix novo no próximo gateway');
        return n.pixCode;
      }).catch(function () { state.noSwitch[o.hash] = true; return o.pixCode || ''; });
    var finish = function (ok) {
      state.switching = false; btn.disabled = false;
      btn.textContent = ok ? (state.order !== o ? 'Novo código copiado!' : 'Código copiado!') : 'Copiar código Pix';
      if (ok && state.order) copyBeacon(state.order.hash);
      setTimeout(function () { btn.textContent = 'Copiar código Pix'; }, 3000);
    };
    // Safari/Chrome: ClipboardItem aceita uma promessa, então a cópia vale para o toque do cliente mesmo com a geração no meio
    if (window.ClipboardItem && navigator.clipboard && navigator.clipboard.write) {
      try {
        var item = new ClipboardItem({ 'text/plain': codeP.then(function (c) { return new Blob([c], { type: 'text/plain' }); }) });
        navigator.clipboard.write([item]).then(function () { finish(true); }, function () {
          codeP.then(function (c) { (navigator.clipboard.writeText ? navigator.clipboard.writeText(c) : Promise.reject()).then(function () { finish(true); }, function () { legacyCopy(c); finish(true); }); });
        });
        return;
      } catch (e) {}
    }
    codeP.then(function (c) {
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(c).then(function () { finish(true); }, function () { legacyCopy(c); finish(true); });
      else { legacyCopy(c); finish(true); }
    });
  }

  $('#ck-copy').addEventListener('click', function () {
    var code = $('#ck-code'), btn = this;
    if (state.switching) return;
    if (state.order && state.order.hash) {
      var h = state.order.hash; state.copies[h] = (state.copies[h] || 0) + 1;
      if (state.copies[h] > 2 && !state.noSwitch[h]) { switchGateway(btn); return; }
    }
    function done() { if (state.order && state.order.hash) copyBeacon(state.order.hash); btn.textContent = 'Código copiado!'; setTimeout(function () { btn.textContent = 'Copiar código Pix'; }, 2500); }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(code.value).then(done, function () { code.select(); document.execCommand('copy'); done(); });
    else { code.select(); document.execCommand('copy'); done(); }
  });

  // marcações para a auditoria do painel (erros que o cliente viu); a gravação (rec.js) escuta este evento
  function recMark(k, x) { try { window.dispatchEvent(new CustomEvent('yb:mark', { detail: { k: k, x: x } })); } catch (e) {} }
  function showPayErr(msg) { var e = $('#ck-pay-err'); e.textContent = msg; e.hidden = !msg; if (msg) recMark('pay_error', msg); }
  $('#ck-gen').addEventListener('click', function () {
    var btn = this;
    if (!$('#ck-terms').checked) { showPayErr('Aceite os termos para continuar.'); return; }
    showPayErr('');
    if (!validateForm($('#ck-s1'))) { goStep(1); return; }
    if (!validateForm($('#ck-s2'))) { goStep(2); return; }
    var c = formData($('#ck-s1')), a = formData($('#ck-s2'));
    btn.disabled = true; var label = btn.textContent; btn.textContent = 'Gerando Pix…';
    fetch('/api/pix', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customer: { name: c.name, email: c.email, phone: c.phone, document: c.document },
        sid: sid, link: LINK || undefined, shipping: state.ship,
        address: { zip: a.zip, street: a.street, number: a.number, complement: a.complement, neighborhood: a.neighborhood, city: a.city, state: a.state },
        items: state.items.map(function (i) { return { id: i.id, quantity: i.q }; }),
        bumpRef: store.get('mdn_bump') || undefined,
        coupon: couponToken(),
        tracking: tracking()
      })
    }).then(function (r) { return r.json().catch(function () { return { ok: false, error: 'Não foi possível gerar o Pix agora (erro ' + r.status + '). Tente novamente.' }; }).then(function (d) { return { ok: r.ok, d: d }; }); }).then(function (res) {
      if (res.ok && res.d.ok) {
        var o = res.d.order; o.sig = signature();
        store.set('mdn_order', o);
        showPix(o);
      } else {
        var errs = res.d && res.d.errors;
        if (errs) {
          var step = 2;
          Object.keys(errs).forEach(function (k) {
            var inp = $('[data-k=' + k + '], [name=' + k + ']'); if (inp) { setErr(inp, errs[k]); if (inp.closest('#ck-s1')) step = 1; }
          });
          goStep(step);
        }
        showPayErr((res.d && res.d.error) || 'Não foi possível gerar o Pix. Tente novamente.');
      }
    }).catch(function () { showPayErr('Falha de conexão. Verifique sua internet e tente novamente.'); })
      .then(function () { btn.disabled = false; btn.textContent = label; });
  });

  // ------------------------------------------------------------ comprovante
  // O arquivo vai em base64 (JSON). Imagens grandes são reduzidas aqui no navegador (máx. 1600 px, JPEG): comprovante é só para leitura
  // e assim o envio é rápido, mesmo no celular. PDF precisa ter até 2 MB.
  var fileInput = $('#ck-receipt-form [name=file]');
  fileInput.addEventListener('change', function () { $('#ck-file-name').textContent = fileInput.files[0] ? fileInput.files[0].name : 'Escolher arquivo'; });
  function readB64(blob) {
    return new Promise(function (res, rej) { var r = new FileReader(); r.onload = function () { res(String(r.result).replace(/^data:[^,]*,/, '')); }; r.onerror = rej; r.readAsDataURL(blob); });
  }
  function shrinkImage(file) {
    return new Promise(function (resolve) {
      if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 700 * 1024) { resolve(file); return; }
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        var max = 1600, w = img.naturalWidth, h = img.naturalHeight, k = Math.min(1, max / Math.max(w, h));
        var c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k);
        var x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        c.toBlob(function (b) { resolve(b && b.size < file.size ? b : file); }, 'image/jpeg', 0.82);
      };
      img.onerror = function () { URL.revokeObjectURL(url); resolve(file); };
      img.src = url;
    });
  }
  $('#ck-receipt-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var msg = $('#ck-receipt-msg'), btn = $('#ck-receipt-send'), note = this.note.value || '';
    function say(t, ok) { msg.textContent = t; msg.hidden = !t; msg.classList.toggle('is-ok', !!ok); if (t && !ok) recMark('receipt_error', t); }
    var f = fileInput.files[0];
    if (!f) { say('Selecione o arquivo do comprovante.'); return; }
    if (f.size > 12 * 1024 * 1024) { say('Arquivo muito grande (máximo 12 MB).'); return; }
    if (f.type === 'application/pdf' && f.size > 2 * 1024 * 1024) { say('PDF muito grande (máximo 2 MB). Envie uma foto ou print do comprovante.'); return; }
    btn.disabled = true; btn.textContent = 'Enviando…'; say('');
    shrinkImage(f).then(function (blob) {
      return readB64(blob).then(function (b64) {
        return fetch('/api/receipt', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ order: state.order.hash, note: note, type: blob.type || f.type, b64: b64 }) });
      });
    }).then(function (r) { return r.json(); }).then(function (d) {
      say(d.message || d.error || 'Não foi possível enviar.', d.ok);
      if (d.ok && d.alreadyPaid) check(state.order.hash);
      if (d.ok) { fileInput.value = ''; $('#ck-file-name').textContent = 'Escolher arquivo'; }
    }).catch(function () { say('Falha de conexão. Tente novamente.'); }).then(function () { btn.disabled = false; btn.textContent = 'Enviar comprovante'; });
  });

  // ------------------------------------------------------------ início
  function ready(hasItems) {
    root.dataset.state = 'ready';
    $('#ck-empty').hidden = hasItems; $('#ck-grid').hidden = !hasItems;
    $('#ck-steps').hidden = !hasItems;
  }
  function init() {
    try { if (!location.search && window.mdnUtmQuery) { var uq = window.mdnUtmQuery(); if (uq) history.replaceState(null, '', location.pathname + uq); } } catch (e) {}
    var m = location.pathname.match(/^\/pedido\/([A-Za-z0-9_-]+)$/);
    if (m) { // acompanhar pedido existente
      ready(true);
      $('#ck-s1').hidden = true; $('#ck-s2').hidden = true; $('#ck-mobile-sum').hidden = true; $('.ck-side').hidden = true;
      $('.ck-grid').style.gridTemplateColumns = '1fr'; $('#ck-steps').hidden = true;
      $('#ck-s3').hidden = false;
      fetch('/api/order/' + encodeURIComponent(m[1]), { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (d) {
        if (!d.ok) { $('#ck-pay').innerHTML = '<h1>Pedido não encontrado</h1><p class="ck-sub">Confira o código ou fale com a gente pelo WhatsApp.</p><a class="ck-btn" href="/">Voltar à loja</a>'; return; }
        var o = d.order; state.order = o;
        if (o.status === 'paid') { paid(); return; }
        showPix(o);
        if (o.status === 'failed') setStatus('failed');
      }).catch(function () { $('#ck-pay').innerHTML = '<h1>Não foi possível carregar</h1><p class="ck-sub">Tente novamente em instantes.</p>'; });
      return;
    }
    loadItems().then(function (items) {
      state.items = items;
      if (!items.length) { if (state.linkError) { $('#ck-empty h1').textContent = 'Link indisponível'; $('#ck-empty p').textContent = state.linkError; var lb = $('#ck-empty a'); if (lb) lb.hidden = true; } ready(false); return; }
      ready(true); restoreForm(); renderSummary(); syncShipping(); sendLead('view'); renderReviews();
      var saved = store.get('mdn_order');
      if (saved && saved.sig === signature() && saved.expiresAt && new Date(saved.expiresAt) > new Date()) {
        // se o gateway foi trocado no painel depois deste Pix, gera um Pix novo no gateway atual (o cliente que não conseguia pagar volta e já vê o novo)
        var keep = function () { showPix(saved); check(saved.hash); };
        fetch('/api/pixstate/' + encodeURIComponent(saved.hash), { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (d) {
          if (!(d && d.stale)) { keep(); return; }
          // quem fechou a aba e voltou não tem mais o formulário: preenche com os dados que o pedido já guardou
          var put = function (sel, v) { var i = $(sel); if (i && v != null && v !== '' && !i.value) { i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); } };
          var cu = d.customer || {}, ad = d.address || {};
          put('#ck-s1 [data-k=name]', cu.name); put('#ck-s1 [data-k=email]', cu.email); put('#ck-s1 [data-k=phone]', cu.phone); put('#ck-s1 [name=document]', cu.document);
          put('#ck-s2 [name=zip]', ad.zip); put('#ck-s2 [name=street]', ad.street); put('#ck-s2 [name=number]', ad.number); put('#ck-s2 [name=complement]', ad.complement);
          put('#ck-s2 [name=neighborhood]', ad.neighborhood); put('#ck-s2 [name=city]', ad.city); put('#ck-s2 [name=state]', ad.state);
          if (!formValid($('#ck-s1')) || !formValid($('#ck-s2'))) { keep(); return; }
          store.del('mdn_order'); state.refreshed = true;
          $('#ck-terms').checked = true; goStep(3); $('#ck-gen').click();
        }).catch(keep);
      }
      else if ((store.get('mdn_ck_form', true) || {})._r && formValid($('#ck-s1')) && formValid($('#ck-s2'))) { store.del('mdn_ck_form', true); saveForm(); goStep(3); sendLead('payment'); }
      else goStep(1);
    }).catch(function () { ready(false); });
  }
  init();
})();
