/* Pneustore: menu, carrosséis, buscador por medida, listagem com filtros, busca, produto e carrinho (gaveta).
   Contrato com o checkout: localStorage mdn_cart = [{id, q}] ; "Finalizar compra" -> /checkout + mdnUtmQuery() */
(function () {
  'use strict';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var brl = function (c) { return 'R$ ' + (c / 100).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.'); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var norm = function (s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); };
  var ICO = {
    cmp: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7 9h11l-3-3M17 15H6l3 3"/></svg>',
    cart: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="20" r="1.3"/><circle cx="18" cy="20" r="1.3"/><path d="M2 3h3l2.6 12.4a1 1 0 0 0 1 .8h9.7a1 1 0 0 0 1-.8L21 7H6"/></svg>',
    trash: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>',
    plus: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
    minus: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M5 12h14"/></svg>'
  };
  var INM = { e: '/img/s/images/icons/inmetro/resistencia-ao-rolamento.svg', w: '/img/s/images/icons/inmetro/aderencia-pista-molhada.svg', n: '/img/s/images/icons/inmetro/ruido-externo-2.png' };
  // fotos: sem arrastar e sem menu do botão direito (dificulta copiar as imagens)
  document.addEventListener('contextmenu', function (e) { if (e.target && e.target.tagName === 'IMG') e.preventDefault(); });
  document.addEventListener('dragstart', function (e) { if (e.target && e.target.tagName === 'IMG') e.preventDefault(); });
  var toast = function (t) { var e = $('#toast'); if (!e) return; e.textContent = t; e.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(function () { e.classList.remove('on'); }, 2500); };

  // ---------- índice de produtos ----------
  // navegador controlado por robô (Selenium/Puppeteer/Playwright avisam navigator.webdriver): não recebe o catálogo completo
  var ROBO = !!navigator.webdriver && !/^(localhost|127.0.0.1)$/.test(location.hostname);
  var idx; var loadIdx = function () { if (ROBO) return Promise.resolve([]); return idx ? Promise.resolve(idx) : fetch('/products-index.json').then(function (r) { return r.json(); }).then(function (j) { idx = j; return j; }); };

  // ---------- carrinho ----------
  var getCart = function () { try { var c = JSON.parse(localStorage.getItem('mdn_cart') || '[]'); return Array.isArray(c) ? c.filter(function (l) { return l && l.id && l.q > 0; }) : []; } catch (e) { return []; } };
  var setCart = function (c) { try { localStorage.setItem('mdn_cart', JSON.stringify(c)); } catch (e) { } count(c); if (window.mdnNotifyCart) window.mdnNotifyCart(c); };
  var count = function (c) { var n = (c || getCart()).reduce(function (a, l) { return a + (l.q || 0); }, 0); $$('[data-count]').forEach(function (e) { e.textContent = n; }); };
  count();
  var V; var loadV = function () { return V ? Promise.resolve(V) : fetch('/_data/variants.json').then(function (r) { return r.json(); }).then(function (j) { V = j; return j; }); };
  var shade = $('#shade-cart'), drawer = $('#drawer');
  var openCart = function () { drawCart(); if (drawer) { drawer.classList.add('on'); shade.classList.add('on'); } };
  var closeCart = function () { if (drawer) { drawer.classList.remove('on'); shade.classList.remove('on'); } };
  var ckHref = function () { return '/checkout' + (window.mdnUtmQuery ? window.mdnUtmQuery() : ''); };
  function drawCart() {
    var b = $('#dr-b'), f = $('#dr-f'), root = $('#cart-root');
    Promise.all([loadV(), loadIdx()]).then(function (r) {
      var Vv = r[0], ix = {}; r[1].forEach(function (x) { ix[x.i] = x; });
      var c = getCart().filter(function (l) { return Vv[l.id] && Vv[l.id].available; });
      var tot = 0;
      var html = c.map(function (l) {
        var v = Vv[l.id], x = ix[l.id] || {}; tot += v.price * l.q;
        var off = v.compare > v.price ? Math.round((1 - v.price / v.compare) * 100) : 0;
        return '<div class="ci"><a class="im" href="/' + esc(v.handle) + '"><img src="' + esc(v.image) + '" alt=""></a><div class="tx">' + (x.bi ? '<img class="blogo" src="' + esc(x.bi) + '" alt="">' : '') + '<h3>' + esc(v.productTitle) + '</h3><p class="sku">' + esc(v.sku) + '</p><button class="rm" data-rm="' + esc(l.id) + '" aria-label="Remover">' + ICO.trash + '</button></div>' +
          '<div class="bt"><div class="qty"><button data-dq="-1" data-id="' + esc(l.id) + '" aria-label="Diminuir quantidade">' + ICO.minus + '</button><span>' + l.q + '</span><button data-dq="1" data-id="' + esc(l.id) + '" aria-label="Aumentar quantidade">' + ICO.plus + '</button></div>' +
          '<div class="pr">' + (v.compare > v.price ? '<div class="o">' + brl(v.compare * l.q) + '</div>' : '') + '<div class="v">' + (off ? '<em>' + off + '% OFF no PIX</em>' : '') + '<b>' + brl(v.price * l.q) + '</b></div>'  + '</div></div></div>';
      }).join('');
      if (!c.length) html = '<p class="dr-empty">Seu carrinho está vazio.</p>';
      var cpn = window.mdnCoupon && window.mdnCoupon.get(), disc = 0;
      if (cpn) { c.forEach(function (l) { disc += (Vv[l.id].price - window.mdnCoupon.price(Vv[l.id].price)) * l.q; }); tot -= disc; }
      var foot = c.length ? (cpn ? '<div class="tot" style="font-size:13px;color:#17603f"><span>Cupom ' + esc(cpn.code) + '</span><b>- ' + brl(disc) + '</b></div>' : '') + '<div class="tot"><span>Total</span><b>' + brl(tot) + ' <span>no PIX</span></b></div>' + '<p class="n">Pagamento à vista no Pix, com aprovação na hora</p>' + '<button type="button" class="btn o" data-close-cart>Continuar comprando</button><a class="btn f" href="' + ckHref() + '">Finalizar compra</a>'
        : '<button type="button" class="btn o" data-close-cart>Continuar comprando</button>';
      if (b) { b.innerHTML = html; f.innerHTML = foot; }
      if (root) root.innerHTML = '<div class="drawer on" style="position:static;transform:none;box-shadow:none;width:100%;max-width:520px">' + '<div class="dr-b">' + html + '</div><div class="dr-f">' + foot.replace('data-close-cart', 'onclick="location.href=\'/\'"') + '</div></div>';
    });
  }
  var add = function (id, q) {
    var c = getCart(), l = c.filter(function (x) { return String(x.id) === String(id); })[0];
    if (l) l.q = Math.min(99, l.q + q); else c.push({ id: String(id), q: q });
    setCart(c); openCart();
  };
  if ($('#cart-root')) drawCart();

  document.addEventListener('click', function (e) {
    var t = e.target.closest ? e.target : e.target.parentNode;
    var a;
    if ((a = t.closest('[data-add]'))) { e.preventDefault(); var qi = a.dataset.qtyInput && $(a.dataset.qtyInput); add(a.dataset.add, qi ? Math.max(1, Math.min(99, parseInt(qi.value, 10) || 1)) : 1); return; }
    if ((a = t.closest('[data-cart]'))) { openCart(); return; }
    if (t.closest('[data-close-cart]') || t === shade) { closeCart(); return; }
    if ((a = t.closest('[data-rm]'))) { setCart(getCart().filter(function (x) { return String(x.id) !== a.dataset.rm; })); drawCart(); return; }
    if ((a = t.closest('[data-dq]'))) { var c = getCart(); c.forEach(function (x) { if (String(x.id) === a.dataset.id) x.q = Math.max(1, Math.min(99, x.q + parseInt(a.dataset.dq, 10))); }); setCart(c); drawCart(); return; }
    if ((a = t.closest('[data-q]'))) { var i = $('#qty'); if (i) i.value = Math.max(1, Math.min(99, (parseInt(i.value, 10) || 1) + parseInt(a.dataset.q, 10))); return; }
    if ((a = t.closest('[data-side]'))) { $('#side').classList.add('on'); $('#shade').classList.add('on'); return; }
    if (t.closest('[data-close]') || t.id === 'shade') { $('#side').classList.remove('on'); $('#shade').classList.remove('on'); return; }
    if ((a = t.closest('[data-sub]'))) { var s = $('#sub-' + a.dataset.sub); if (s) s.classList.toggle('on'); return; }
    if ((a = t.closest('[data-cep]'))) { cep(); return; }
    // menu do topo (abre no clique também, para toque)
    if ((a = t.closest('.nav-it[data-drop]>button'))) { var it = a.parentNode, was = it.classList.contains('open'); $$('.nav-it.open').forEach(function (x) { x.classList.remove('open'); }); if (!was) it.classList.add('open'); return; }
    // card de produto: tocar em qualquer parte do card abre o produto (menos nos botões, como Comprar)
    if ((a = t.closest('.card, .lc')) && !t.closest('a, button, input, select, label')) { var link = a.querySelector('a[href]'); if (link) { location.href = link.getAttribute('href'); return; } }
    if (!t.closest('.nav-it')) $$('.nav-it.open').forEach(function (x) { x.classList.remove('open'); });
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') { closeCart(); $$('.nav-it.open').forEach(function (x) { x.classList.remove('open'); }); } });
  $$('.nav-it[data-drop]').forEach(function (it) {
    var tm; it.addEventListener('mouseenter', function () { clearTimeout(tm); $$('.nav-it.open').forEach(function (x) { if (x !== it) x.classList.remove('open'); }); it.classList.add('open'); });
    it.addEventListener('mouseleave', function () { tm = setTimeout(function () { it.classList.remove('open'); }, 150); });
  });

  // ---------- CEP (guardado no navegador; o frete é calculado no checkout) ----------
  var showCep = function () { var v = ''; try { v = localStorage.getItem('ps_cep') || ''; } catch (e) { } $$('[data-cep] span').forEach(function (s) { s.textContent = v ? 'CEP ' + v : 'Insira seu CEP'; }); };
  function cep() {
    var box = $('#cepbox');
    if (!box) {
      box = document.createElement('div'); box.id = 'cepbox';
      box.style.cssText = 'position:fixed;top:120px;left:50%;transform:translateX(-50%);background:#fff;border-radius:8px;box-shadow:0 6px 16px rgba(0,0,0,.18);padding:16px;z-index:3000;width:300px;font-size:14px';
      box.innerHTML = '<b style="display:block;margin-bottom:8px">Informe seu CEP</b><input class="inp" id="cepin" inputmode="numeric" maxlength="9" placeholder="00000-000"><p style="font-size:12px;color:rgba(0,0,0,.45);margin:6px 0 10px">O frete e o prazo aparecem no checkout.</p><div style="display:flex;gap:8px"><button class="btn" id="cepok" style="flex:1;height:36px;font-size:14px">Salvar</button><button class="btn btn-o" id="cepx" style="height:36px">Fechar</button></div>';
      document.body.appendChild(box);
      $('#cepin').addEventListener('input', function () { var d = this.value.replace(/\D/g, '').slice(0, 8); this.value = d.length > 5 ? d.slice(0, 5) + '-' + d.slice(5) : d; });
      $('#cepok').onclick = function () { var v = $('#cepin').value; if (v.replace(/\D/g, '').length === 8) { try { localStorage.setItem('ps_cep', v); } catch (e) { } showCep(); box.remove(); } else toast('CEP inválido'); };
      $('#cepx').onclick = function () { box.remove(); };
    }
  }
  showCep();

  // ---------- carrosséis ----------
  var hero = $('[data-hero]');
  if (hero) {
    var tr = $('.hero-track', hero), n = tr.children.length, k = 0, timer;
    var go = function (d) { k = (k + d + n) % n; tr.style.transform = 'translateX(' + (-100 * k) + '%)'; };
    var seen = true, touching = false;
    try { new IntersectionObserver(function (es) { seen = es[0].isIntersecting; }).observe(hero); } catch (e) { }
    var auto = function () { clearInterval(timer); timer = setInterval(function () { if (seen && !touching && !document.hidden) go(1); }, 5000); };
    $('.arr.l', hero).onclick = function () { go(-1); auto(); }; $('.arr.r', hero).onclick = function () { go(1); auto(); };
    var sx, sy; hero.addEventListener('touchstart', function (e) { touching = true; sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
    hero.addEventListener('touchend', function (e) { touching = false; var dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy; if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.5) { go(dx < 0 ? 1 : -1); auto(); } }, { passive: true });
    auto();
  }
  $$('[data-car]').forEach(function (car) {
    var vp = $('.car-vp', car), tr = $('.car-tr', car), pv = $('.pv', car), nx = $('.nx', car), x = 0;
    var max = function () { return Math.max(0, tr.scrollWidth - vp.clientWidth); };
    var upd = function () { pv.hidden = x <= 0; nx.hidden = x >= max() - 2; tr.style.transform = 'translateX(' + (-x) + 'px)'; };
    nx.onclick = function () { x = Math.min(max(), x + vp.clientWidth); upd(); };
    pv.onclick = function () { x = Math.max(0, x - vp.clientWidth); upd(); };
    var sx, sy; vp.addEventListener('touchstart', function (e) { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
    vp.addEventListener('touchend', function (e) { var dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy; if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.5) (dx < 0 ? nx : pv).onclick(); }, { passive: true });
    // no celular a barra de endereço some/aparece durante a rolagem e dispara "resize" só de altura: ignora, só refaz se a LARGURA mudar
    var lastW = window.innerWidth; window.addEventListener('resize', function () { if (window.innerWidth === lastW) return; lastW = window.innerWidth; x = Math.min(x, max()); upd(); });
    upd();
  });

  // ---------- buscador por medida ----------
  var TYPE = { carros: function (c) { return c.indexOf('/pneus/pneus-de-carro') === 0 && c.indexOf('vans') < 0; }, vans: function (c) { return c.indexOf('vans-e-utilitarios') > -1; }, caminhao: function (c) { return c.indexOf('caminhao') > -1; }, moto: function (c) { return /moto/.test(c); }, trator: function (c) { return /agricola|trator/.test(c); }, otr: function (c) { return /otr/.test(c); }, bicicleta: function (c) { return /bicicleta/.test(c); } };
  var fd = $('#finder');
  if (fd) {
    var form = $('[data-fpane="medida"]', fd), W = form.elements.w, P = form.elements.p, R = form.elements.r, typ = 'carros';
    $$('[data-ft]', fd).forEach(function (b) { b.onclick = function () { $$('[data-ft]', fd).forEach(function (x) { x.classList.toggle('on', x === b); }); $$('[data-fpane]', fd).forEach(function (p) { p.hidden = p.dataset.fpane !== b.dataset.ft; }); }; });
    var num = function (a, b) { return parseFloat(String(a).replace(',', '.')) - parseFloat(String(b).replace(',', '.')); };
    var fill = function (sel, label, vals) { var cur = sel.value; sel.innerHTML = '<option value="">' + label + '</option>' + vals.map(function (v) { return '<option' + (String(v) === cur ? ' selected' : '') + '>' + esc(v) + '</option>'; }).join(''); sel.classList.toggle('ph', !sel.value); };
    var uniq = function (ix, k) { var s = {}; ix.forEach(function (x) { if (x[k]) s[x[k]] = 1; }); return Object.keys(s).sort(num); };
    var refresh = function () {
      loadIdx().then(function (ix) {
        var base = ix.filter(function (x) { return TYPE[typ](x.c); });
        fill(W, 'Largura', uniq(base, 'wd'));
        var b2 = base.filter(function (x) { return !W.value || x.wd === W.value; }); fill(P, 'Perfil', uniq(b2, 'pf'));
        var b3 = b2.filter(function (x) { return !P.value || x.pf === P.value; }); fill(R, 'Aro', uniq(b3, 'rm'));
      });
    };
    $$('[data-type]', fd).forEach(function (b) { b.onclick = function () { typ = b.dataset.type; form.elements.tipo.value = typ; $$('[data-type]', fd).forEach(function (x) { x.classList.toggle('on', x === b); }); W.value = P.value = R.value = ''; refresh(); }; });
    W.onchange = function () { P.value = ''; R.value = ''; refresh(); }; P.onchange = function () { R.value = ''; refresh(); }; R.onchange = function () { R.classList.toggle('ph', !R.value); };
    var once = function () { refresh(); fd.removeEventListener('pointerenter', once); };
    fd.addEventListener('pointerenter', once); W.addEventListener('focus', once); setTimeout(refresh, 1500);
  }

  // ---------- listagem / busca ----------
  var plp = $('[data-plp]');
  if (plp) {
    var scope = JSON.parse(plp.dataset.plp || '{}'), list = $('[data-list]', plp), pag = $('[data-pag]', plp), sortSel = $('[data-sort]', plp);
    var qs = new URLSearchParams(location.search), page = Math.max(1, parseInt(qs.get('page'), 10) || 1), per = 10;
    var sel = {}; ['marca', 'preco', 'medida', 'terreno', 'aro', 'peso', 'vel', 'rft'].forEach(function (k) { sel[k] = qs.getAll(k); });
    var fship = $('[data-fship]', plp);
    if (qs.get('sortBy')) sortSel.value = { Relevance: 'rel', LowerPrice: 'asc', HigherPrice: 'desc', A_Z: 'az', Z_A: 'za' }[qs.get('sortBy')] || 'rel';
    var PR = [[0, 30000, 'Até R$ 300'], [30000, 50000, 'R$ 300 a R$ 500'], [50000, 80000, 'R$ 500 a R$ 800'], [80000, 150000, 'R$ 800 a R$ 1.500'], [150000, 1e12, 'Acima de R$ 1.500']];
    var KEY = { marca: function (x) { return x.b; }, medida: function (x) { return x.wd && x.pf ? x.wd + '/' + x.pf + 'R' + x.rm : ''; }, terreno: function (x) { return x.tr; }, aro: function (x) { return x.rm; }, peso: function (x) { return x.ld; }, vel: function (x) { return x.vl; }, rft: function (x) { return x.rf; }, preco: function (x) { for (var i = 0; i < PR.length; i++) if (x.p >= PR[i][0] && x.p < PR[i][1]) return PR[i][2]; return ''; } };
    var inScope = function (x) {
      if (scope.cat && x.c.indexOf(scope.cat) !== 0) return false;
      if (scope.brand && x.b !== scope.brand) return false;
      if (scope.promo && !(x.r > x.p)) return false;
      if (scope.search) {
        var q = norm(qs.get('q') || ''), terms = q.replace(/[^a-z0-9/ ]/g, ' ').split(/\s+/).filter(Boolean);
        var h = norm(x.t + ' ' + x.b + ' ' + x.wd + '/' + x.pf + 'r' + x.rm + ' ' + x.wd + x.pf + x.rm + ' ' + x.i);
        if (terms.length && !terms.every(function (t) { return h.indexOf(t) > -1; })) return false;
        if (qs.get('w') && x.wd !== qs.get('w')) return false; if (qs.get('p') && x.pf !== qs.get('p')) return false; if (qs.get('r') && x.rm !== qs.get('r')) return false;
        if (qs.get('tipo') && TYPE[qs.get('tipo')] && !TYPE[qs.get('tipo')](x.c)) return false;
      }
      return true;
    };
    var pass = function (x, skip) { if (fship.checked && !x.fs) return false; for (var k in sel) { if (k === skip || !sel[k].length) continue; if (sel[k].indexOf(KEY[k](x)) < 0) return false; } return true; };
    var inm = function (x) { return (x.e || x.w || x.nz) ? '<div class="inm">' + (x.e ? '<span class="e ' + esc(x.e) + '"><img src="' + INM.e + '" alt=""><i>' + esc(x.e) + '</i></span>' : '') + (x.w ? '<span class="w ' + esc(x.w) + '"><img src="' + INM.w + '" alt=""><i>' + esc(x.w) + '</i></span>' : '') + (x.nz ? '<span class="n"><img src="' + INM.n + '" alt=""><i>' + esc(x.nz) + ' db</i></span>' : '') + '</div>' : ''; };
    var stars = function (x) { return '<span class="stars"><i class="bg">★★★★★<b style="width:' + Math.round((x.rt || 0) / 5 * 100) + '%">★★★★★</b></i><span>(' + (x.rc || 0) + ')</span></span>'; };
    var lc = function (x) {
      return '<article class="lc"><div class="li"><a href="/' + esc(x.s) + '">' + (!x.tg && x.se ? '<img class="seal" src="' + esc(x.se) + '" alt="" loading="lazy">' : '') + '<img src="' + esc(x.im) + '" alt="' + esc(x.t) + '" width="100" height="120" loading="lazy"></a>' + inm(x) + '</div>' +
        '<div class="lb">' + (x.tg ? '<span class="ptag inl">' + esc(x.tg) + '</span>' : '') + (x.bi ? '<img class="blogo" src="' + esc(x.bi) + '" alt="' + esc(x.b) + '" loading="lazy">' : '<span class="blogo" style="font-weight:700;font-size:14px">' + esc(x.b) + '</span>') + '<a href="/' + esc(x.s) + '"><h3>' + esc(x.t) + '</h3></a><div class="lid"><span>ID: ' + esc(x.i) + '</span>' + stars(x) + '</div>' +
        '<div>' + (x.r > x.p ? '<span class="old">' + brl(x.r) + '</span>' : '') + '<div class="prc">' + (x.kq > 1 ? '<span class="kitq">' + x.kq + ' por</span>' : '') + '<b>' + brl(x.p) + '</b><span>à vista no Pix</span></div>' + (x.kq > 1 ? '<span class="inst">Jogo com ' + x.kq + ' pneus (' + brl(x.ku) + ' cada)</span>' : '') + '</div></div>' +
        '<div class="la"><span class="cmp" title="Comparar">' + ICO.cmp + '</span><button type="button" class="btn btn-s buy" data-add="' + esc(x.i) + '">' + ICO.cart + 'Comprar</button></div></article>';
    };
    var base = [];
    var facets = function () {
      $$('[data-f]', plp).forEach(function (box) {
        var k = box.dataset.f, cnt = {};
        base.forEach(function (x) { if (!pass(x, k)) return; var v = KEY[k](x); if (v) cnt[v] = (cnt[v] || 0) + 1; });
        var keys = Object.keys(cnt);
        if (k === 'preco') keys = PR.map(function (p) { return p[2]; }).filter(function (v) { return cnt[v]; });
        else if (k === 'marca' || k === 'terreno' || k === 'rft' || k === 'medida') keys.sort(function (a, b) { return a.localeCompare(b, 'pt', { numeric: true }); });
        else keys.sort(function (a, b) { return parseFloat(a) - parseFloat(b) || a.localeCompare(b); });
        box.style.display = keys.length ? '' : 'none';
        $('.fc', box).innerHTML = keys.map(function (v) { return '<label><input type="checkbox" value="' + esc(v) + '"' + (sel[k].indexOf(v) > -1 ? ' checked' : '') + '>' + esc(v) + ' <small>(' + cnt[v] + ')</small></label>'; }).join('');
      });
    };
    var draw = function (scroll) {
      var r = base.filter(function (x) { return pass(x); });
      var s = sortSel.value;
      r.sort(function (a, b) { return s === 'asc' ? a.p - b.p : s === 'desc' ? b.p - a.p : s === 'rate' ? (b.rt - a.rt) || (b.rc - a.rc) : s === 'az' ? a.t.localeCompare(b.t) : s === 'za' ? b.t.localeCompare(a.t) : ((b.kq ? 1 : 0) - (a.kq ? 1 : 0)) || a.k - b.k; }); // relevância: promoção (jogo de 4) primeiro
      var pages = Math.max(1, Math.ceil(r.length / per)); page = Math.min(page, pages);
      $('[data-count-items]', plp).textContent = r.length + ' Itens(s) encontrado(s)';
      list.innerHTML = r.slice((page - 1) * per, page * per).map(lc).join('') || '<p class="empty">Nenhum produto encontrado para esses filtros. Fale com a gente pelo WhatsApp que procuramos para você.</p>';
      var b = function (p, lbl, dis, on) { return '<button type="button" data-pg="' + p + '"' + (dis ? ' disabled' : '') + (on ? ' class="on"' : '') + '>' + lbl + '</button>'; };
      var h = '<span class="tot">Total ' + r.length + ' itens</span>' + b(page - 1, '‹', page <= 1);
      var nums = [1]; for (var i = Math.max(2, page - 2); i <= Math.min(pages - 1, page + 2); i++) nums.push(i); if (pages > 1) nums.push(pages);
      var last = 0; nums.forEach(function (p) { if (p - last > 1) h += '<span>•••</span>'; h += b(p, p, false, p === page); last = p; });
      h += b(page + 1, '›', page >= pages) + '<span class="sel" style="height:32px;width:110px;margin-left:8px"><select data-per aria-label="Itens por página"><option' + (per === 10 ? ' selected' : '') + ' value="10">10 / página</option><option' + (per === 20 ? ' selected' : '') + ' value="20">20 / página</option><option' + (per === 50 ? ' selected' : '') + ' value="50">50 / página</option></select></span>';
      pag.innerHTML = r.length ? h : '';
      if (scroll) window.scrollTo({ top: plp.offsetTop - 10, behavior: 'smooth' });
    };
    loadIdx().then(function (ix) {
      base = ix.filter(inScope);
      if (scope.search) { var t = qs.get('q') || [qs.get('w'), qs.get('p'), qs.get('r')].filter(Boolean).join(' / '); var h1 = $('h1', plp); if (t && h1) h1.textContent = 'Resultado da busca: ' + t; }
      facets(); draw();
    });
    plp.addEventListener('change', function (e) {
      var t = e.target;
      if (t.matches('[data-f] input')) { var k = t.closest('[data-f]').dataset.f; sel[k] = $$('input:checked', t.closest('[data-f]')).map(function (i) { return i.value; }); page = 1; facets(); draw(); }
      else if (t === fship) { page = 1; facets(); draw(); }
      else if (t === sortSel) { page = 1; draw(); }
      else if (t.matches('[data-per]')) { per = parseInt(t.value, 10); page = 1; draw(true); }
    });
    plp.addEventListener('click', function (e) {
      var b = e.target.closest('[data-pg]'); if (b && !b.disabled) { page = parseInt(b.dataset.pg, 10); draw(true); return; }
      var fb = e.target.closest('.fbox>button'); if (fb) { fb.parentNode.classList.toggle('open'); return; }
      if (e.target.closest('[data-open-filters]')) { $('#plp-side').classList.add('on'); $('#plp-side>div').style.display = 'flex'; return; }
      if (e.target.closest('[data-close-filters]')) { $('#plp-side').classList.remove('on'); }
    });
  }

  // ---------- produto ----------
  var pdp = $('[data-pdp]');
  if (pdp) {
    var main = $('#pimg'), th = $$('.thumbs button.t', pdp), all = th.map(function (b) { return b.dataset.img; }), cur = 0;
    var show = function (i) { cur = (i + all.length) % all.length; main.src = all[cur]; th.forEach(function (b, k) { b.classList.toggle('on', k === cur); }); };
    th.forEach(function (b, k) { b.onclick = function () { show(k); }; });
    $$('[data-step]', pdp).forEach(function (b) { b.onclick = function () { show(cur + parseInt(b.dataset.step, 10)); }; });
    $$('.thumbs .up,.thumbs .dn', pdp).forEach(function (b) { b.onclick = function () { show(cur + (b.classList.contains('up') ? -1 : 1)); }; });
    var tab = function (k) { $$('.ptabs [data-tab]').forEach(function (b) { b.classList.toggle('on', b.dataset.tab === k); }); $$('.ptabs .tp').forEach(function (p) { p.classList.toggle('on', p.id === 'tab-' + k); }); };
    $$('.ptabs [data-tab]').forEach(function (b) { b.onclick = function () { tab(b.dataset.tab); }; });
    $$('[data-tab-go]').forEach(function (b) { b.onclick = function () { tab(b.dataset.tabGo); $('#ptabs').scrollIntoView({ behavior: 'smooth' }); }; });
  }

  // ---------- opiniões do produto: "Ver mais" mostra as próximas 5 ----------
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-op-more]'); if (!b) return;
    var box = b.closest('[data-op]'), hid = box.querySelectorAll('.op-item[hidden]');
    for (var i = 0; i < hid.length && i < 5; i++) hid[i].hidden = false;
    if (hid.length <= 5) b.remove();
  });

  // ---------- newsletter ----------
  var nf = $('#news');
  if (nf) nf.addEventListener('submit', function (e) {
    e.preventDefault();
    var d = { name: nf.elements.nome.value, email: nf.elements.email.value, stage: 'newsletter' };
    fetch('/api/lead', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(d) }).catch(function () { });
    nf.outerHTML = '<p class="ok">Obrigado! Você vai receber nossas ofertas no seu e-mail.</p>';
  });
})();
