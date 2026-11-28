/* Site da Pneustore: buscador por medida, filtros, busca, carrinho (localStorage mdn_cart = [{id, q}]) */
(function () {
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var brl = function (c) { return 'R$ ' + (c / 100).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.'); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var getCart = function () { try { var c = JSON.parse(localStorage.getItem('mdn_cart') || '[]'); return Array.isArray(c) ? c : []; } catch (e) { return []; } };
  var setCart = function (c) { try { localStorage.setItem('mdn_cart', JSON.stringify(c)); } catch (e) { } count(c); if (window.mdnNotifyCart) window.mdnNotifyCart(c); };
  var count = function (c) { var n = (c || getCart()).reduce(function (a, l) { return a + (l.q || 0); }, 0); var e = $('#cart-count'); if (e) e.textContent = n; };
  var idx; var loadIdx = function () { return idx ? Promise.resolve(idx) : fetch('/products-index.json').then(function (r) { return r.json(); }).then(function (j) { idx = j; return j; }); };
  count();

  // adicionar ao carrinho
  document.addEventListener('click', function (e) {
    var q = e.target.closest && e.target.closest('[data-q]');
    if (q) { var i = $('#qty'); if (i) i.value = Math.max(1, Math.min(99, (parseInt(i.value, 10) || 1) + parseInt(q.dataset.q, 10))); return; }
    var b = e.target.closest && e.target.closest('[data-add]'); if (!b) return;
    var qi = b.dataset.qtyInput && $(b.dataset.qtyInput), n = qi ? Math.max(1, Math.min(99, parseInt(qi.value, 10) || 1)) : 1;
    var c = getCart(), l = c.filter(function (x) { return String(x.id) === b.dataset.add; })[0];
    if (l) l.q = Math.min(99, l.q + n); else c.push({ id: b.dataset.add, q: n });
    setCart(c); location.href = '/carrinho/';
  });
  var go = $('#cep-go'); if (go) go.onclick = function () { $('#cep-out').textContent = 'O frete é calculado no checkout, depois que você informa o endereço.'; };

  // buscador por medida (home e /pneus/)
  var f = $('#finder');
  if (f) loadIdx().then(function (ix) {
    var W = $('#f-w'), P = $('#f-p'), R = $('#f-r'), uniq = function (k, flt) { return Array.from(new Set(ix.filter(flt || function () { return true; }).map(function (x) { return x[k]; }))).sort(function (a, b) { return a - b; }); };
    var fill = function (s, vals, cur) { var keep = cur || s.value; s.innerHTML = '<option value="">—</option>' + vals.map(function (v) { return '<option' + (String(v) === String(keep) ? ' selected' : '') + '>' + v + '</option>'; }).join(''); };
    var prm = new URLSearchParams(location.search);
    var refresh = function () { fill(W, uniq('w'), W.value || prm.get('w')); var w = W.value; fill(P, uniq('pf', function (x) { return !w || String(x.w) === w; }), P.value || prm.get('p')); var p = P.value; fill(R, uniq('r', function (x) { return (!w || String(x.w) === w) && (!p || String(x.pf) === p); }), R.value || prm.get('r')); };
    refresh(); W.onchange = function () { P.value = ''; R.value = ''; prm = new URLSearchParams(); refresh(); }; P.onchange = function () { R.value = ''; refresh(); };
  });

  // catálogo com filtros
  var xg = $('#x-grid');
  if (xg) loadIdx().then(function (ix) {
    var prm = new URLSearchParams(location.search), B = $('#x-b'), T = $('#x-t'), O = $('#x-o');
    if (prm.get('t')) T.value = prm.get('t'); if (prm.get('b')) B.value = prm.get('b');
    var draw = function () {
      var r = ix.filter(function (x) { return (!prm.get('w') || String(x.w) === prm.get('w')) && (!prm.get('p') || String(x.pf) === prm.get('p')) && (!prm.get('r') || String(x.r) === prm.get('r')) && (!B.value || x.b === B.value) && (!T.value || x.t === T.value); });
      if (O.value) r.sort(function (a, b) { return O.value === 'a' ? a.p - b.p : b.p - a.p; });
      $('#x-count').textContent = r.length + ' produto' + (r.length === 1 ? '' : 's');
      xg.innerHTML = r.map(cardHtml).join('') || '<p>Nenhum pneu encontrado para esses filtros. Fale com a gente pelo WhatsApp que procuramos para você.</p>';
    };
    B.onchange = T.onchange = O.onchange = draw; draw();
  });
  function cardHtml(x) {
    return '<article class="card"><a class="c-img" href="/produto/' + x.s + '/"><img src="' + x.im + '" alt="' + esc(x.ti) + '" loading="lazy" width="320" height="320"></a><div class="c-body"><span class="c-brand">' + esc(x.b) + '</span><h3><a href="/produto/' + x.s + '/">' + esc(x.m) + '</a></h3><p class="c-med">' + esc(x.md) + (x.li ? ' · ' + esc(x.li + x.sp) : '') + '</p><div class="c-price">' + (x.rg ? '<s>' + brl(x.rg) + '</s>' : '') + '<b>' + brl(x.p) + '</b></div>' + (x.st ? '<button class="btn btn-sm" data-add="' + x.i + '">Comprar</button>' : '<span class="out">Indisponível</span>') + '</div></article>';
  }

  // busca
  var sg = $('#s-grid');
  if (sg) loadIdx().then(function (ix) {
    var q = (new URLSearchParams(location.search).get('q') || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').trim(), terms = q.split(/\s+/).filter(Boolean);
    var r = ix.filter(function (x) { var h = (x.ti + ' ' + x.w + ' ' + x.pf + ' r' + x.r + ' ' + x.w + x.pf + x.r + ' ' + x.t).toLowerCase(); return terms.every(function (t) { return h.indexOf(t) > -1; }); });
    $('#s-count').textContent = terms.length ? r.length + ' resultado(s) para "' + q + '"' : 'Digite o que procura.';
    sg.innerHTML = r.map(cardHtml).join('');
  });

  // carrinho
  var root = $('#cart-root');
  if (root) fetch('/_data/variants.json').then(function (r) { return r.json(); }).then(function (V) {
    var draw = function () {
      var c = getCart().filter(function (l) { return V[l.id] && V[l.id].available; }); localStorage.setItem('mdn_cart', JSON.stringify(c)); count(c);
      if (!c.length) { root.innerHTML = '<p>Seu carrinho está vazio.</p><p><a class="btn" href="/pneus/">Ver pneus</a></p>'; return; }
      var sub = 0;
      root.innerHTML = c.map(function (l) { var v = V[l.id]; sub += v.price * l.q; return '<div class="cl"><img src="' + v.image + '" alt="" width="72" height="72"><div class="cl-i"><a href="/produto/' + v.handle + '/">' + esc(v.productTitle) + '</a><small>' + brl(v.price) + ' cada</small></div><div class="qty"><button data-c="-1" data-id="' + l.id + '">−</button><span>' + l.q + '</span><button data-c="1" data-id="' + l.id + '">+</button></div><b>' + brl(v.price * l.q) + '</b><button class="rm" data-id="' + l.id + '" aria-label="Remover">×</button></div>'; }).join('') +
        '<div class="cart-sum"><span>Subtotal</span><b>' + brl(sub) + '</b></div><p class="count">Frete calculado no checkout. Pagamento por Pix.</p><a class="btn btn-lg" id="go-ck" href="/checkout">Finalizar compra</a>';
      $('#go-ck').href = '/checkout' + (window.mdnUtmQuery ? window.mdnUtmQuery() : '');
    };
    root.addEventListener('click', function (e) {
      var t = e.target; if (!t.dataset || !t.dataset.id) return; var c = getCart(), l = c.filter(function (x) { return String(x.id) === t.dataset.id; })[0]; if (!l) return;
      if (t.dataset.c) l.q = Math.max(1, Math.min(99, l.q + parseInt(t.dataset.c, 10))); else c = c.filter(function (x) { return x !== l; });
      setCart(c); draw();
    });
    draw();
  });
})();
