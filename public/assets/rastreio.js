/* Rastreio por etapas no site. POST /api/rastreio */
(function () {
  var root = document.getElementById('rastreio-app');
  if (!root) return;
  var KEY = 'rt_cpf';
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&', '<': '<', '>': '>', '"': '"', "'": '&#39;' }[c]; }); };
  var digits = function (s) { return String(s || '').replace(/\D/g, '').slice(0, 11); };
  var mask = function (s) { var d = digits(s); return d.replace(/^(\d{3})(\d)/, '$1.$2').replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3').replace(/\.(\d{3})(\d)/, '.$1-$2'); };
  var cpfOk = function (c) {
    if (c.length !== 11 || /^(\d)\1+$/.test(c)) return false;
    for (var t = 9; t < 11; t++) { var s = 0; for (var i = 0; i < t; i++) s += Number(c[i]) * (t + 1 - i); var d = ((s * 10) % 11) % 10; if (d !== Number(c[t])) return false; }
    return true;
  };
  var store = { get: function () { try { return sessionStorage.getItem(KEY) || ''; } catch (e) { return ''; } }, set: function (v) { try { v ? sessionStorage.setItem(KEY, v) : sessionStorage.removeItem(KEY); } catch (e) {} } };
  var ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';
  var BRL = function (c) { return 'R$ ' + (Number(c || 0) / 100).toFixed(2).replace('.', ','); };

  function shell(inner) {
    root.innerHTML = '<div class="rt"><div class="rt-hero"><h1>Rastrear pedido</h1><p>Entre com o CPF usado na compra para acompanhar o seu pedido.</p></div>' +
      '<div class="rt-notice">' + ICON + '<div><b>Acompanhe cada etapa</b> do seu pedido: da confirmação do pagamento até a entrega, com data, hora e cidade de cada etapa.</div></div>' + inner + '</div>';
  }

  function loginView(msg) {
    shell('<form class="rt-card rt-login" id="rt-form" novalidate><h2>Entrar</h2><p>Digite o CPF informado na compra.</p>' +
      '<div class="rt-row"><input class="rt-input" id="rt-cpf" inputmode="numeric" autocomplete="off" placeholder="000.000.000-00" maxlength="14" aria-label="CPF" required>' +
      '<button class="rt-btn" type="submit" id="rt-go">Entrar</button></div><p class="rt-err" id="rt-err" role="alert">' + esc(msg || '') + '</p></form>');
    var inp = document.getElementById('rt-cpf');
    inp.addEventListener('input', function () { inp.value = mask(inp.value); });
    document.getElementById('rt-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var c = digits(inp.value), err = document.getElementById('rt-err');
      if (!cpfOk(c)) { err.textContent = 'CPF inválido. Confira os números e tente de novo.'; return; }
      lookup(c);
    });
    setTimeout(function () { try { inp.focus({ preventScroll: true }); } catch (e) {} }, 50);
  }

  // Visual de transportadora: cabeçalho com a situação atual e, embaixo, o rastro com data e hora de cada etapa (mais recente em cima)
  function trackHtml(o) {
    var ev = o.events || [];
    if (!ev.length) return '';
    return '<ol class="rt-trk" aria-label="Rastreamento do pedido">' + ev.map(function (e) {
      return '<li class="rt-trk-item' + (e.current ? ' is-current' : '') + '">' +
        '<div class="rt-trk-when"><b>' + esc(e.date || '') + '</b><span>' + esc(e.time || '') + '</span></div>' +
        '<div class="rt-trk-dot"></div>' +
        '<div class="rt-trk-what"><b>' + esc(e.label) + '</b>' + (e.place ? '<span class="rt-trk-place">' + esc(e.place) + '</span>' : '') + (e.desc ? '<p>' + esc(e.desc) + '</p>' : '') + '</div></li>';
    }).join('') + '</ol>';
  }

  function orderHtml(o) {
    var items = (o.items || []).map(function (i) {
      return '<li>' + (i.image ? '<img src="' + esc(i.image) + '" alt="" loading="lazy" width="56" height="56">' : '') + '<span>' + esc(i.title) + (i.qty > 1 ? ' <b>x ' + i.qty + '</b>' : '') + '</span></li>';
    }).join('');
    var cur = (o.events || []).filter(function (e) { return e.current; })[0] || {};
    var done = o.stage === 'delivered';
    return '<article class="rt-card rt-pkg">' +
      '<div class="rt-pkg-head' + (done ? ' is-done' : '') + '"><div><small>Situação atual</small><strong>' + esc(cur.label || o.stageLabel || 'Pedido confirmado') + '</strong>' +
      (cur.place ? '<span>' + esc(cur.place) + '</span>' : '') + '</div>' +
      '<div class="rt-pkg-ref"><small>Pedido</small><b>#' + esc(o.ref) + '</b><span>' + esc(o.date) + (o.total ? ' · ' + BRL(o.total) : '') + '</span></div></div>' +
      (items ? '<ul class="rt-items">' + items + '</ul>' : '') +
      '<h3 class="rt-trk-h">Rastreamento</h3>' + trackHtml(o) + '</article>';
  }

  function receiptHtml() {
    return '<form class="rt-card rt-rcpt" id="rt-rcpt" novalidate><h2>Ja pagou? Envie o comprovante</h2>' +
      '<p>Anexe o print ou o PDF do comprovante de pagamento do Pix.</p>' +
      '<label class="rt-file"><input type="file" id="rt-file" accept="image/jpeg,image/png,image/webp,application/pdf"><span id="rt-file-name">Escolher print ou PDF</span></label>' +
      '<button class="rt-btn" type="submit" id="rt-send">Enviar comprovante</button><p class="rt-msg" id="rt-msg" role="status" hidden></p></form>';
  }
  function readB64(blob) {
    return new Promise(function (res, rej) { var r = new FileReader(); r.onload = function () { res(String(r.result).replace(/^data:[^,]*,/, '')); }; r.onerror = rej; r.readAsDataURL(blob); });
  }
  function shrinkImage(file) {
    return new Promise(function (resolve) {
      if (!/^image\/(jpeg|png|webp)$/.test(file.type)) { resolve(file); return; }
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        var k = Math.min(1, 1500 / Math.max(img.naturalWidth, img.naturalHeight));
        var c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
        var x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        c.toBlob(function (b) { resolve(b && b.size < file.size ? b : file); }, 'image/jpeg', 0.8);
      };
      img.onerror = function () { URL.revokeObjectURL(url); resolve(file); };
      img.src = url;
    });
  }
  function bindReceipt() {
    var form = document.getElementById('rt-rcpt'); if (!form) return;
    var inp = document.getElementById('rt-file'), nm = document.getElementById('rt-file-name'), msg = document.getElementById('rt-msg'), btn = document.getElementById('rt-send');
    var say = function (t, ok) { msg.textContent = t; msg.hidden = !t; msg.className = 'rt-msg' + (ok ? ' is-ok' : ' is-err'); };
    inp.addEventListener('change', function () { nm.textContent = inp.files[0] ? inp.files[0].name : 'Escolher print ou PDF'; });
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var f = inp.files[0];
      if (!f) { say('Selecione o print ou o PDF do comprovante.'); return; }
      if (f.size > 15 * 1024 * 1024) { say('Arquivo muito grande.'); return; }
      if (!/^(image\/(jpeg|png|webp)|application\/pdf)$/.test(f.type)) { say('Formato não aceito.'); return; }
      btn.disabled = true; btn.textContent = 'Enviando…'; say('');
      shrinkImage(f).then(function (blob) {
        return readB64(blob).then(function (b64) {
          return fetch('/api/rastreio/comprovante', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ cpf: store.get(), name: f.name, type: blob.type || f.type, b64: b64 }) });
        });
      }).then(function (r) { return r.json().catch(function () { return {}; }); }).then(function (d) {
        say(d.message || d.error || 'Não foi possível enviar.', d.ok);
        if (d.ok) { inp.value = ''; nm.textContent = 'Escolher print ou PDF'; }
      }).catch(function () { say('Sem conexão.'); }).then(function () { btn.disabled = false; btn.textContent = 'Enviar comprovante'; });
    });
  }

  function ordersView(list) {
    shell('<div class="rt-bar"><h2>Seus pedidos</h2><button class="rt-link" id="rt-out" type="button">Sair</button></div>' +
      (list.length ? list.map(orderHtml).join('') : '<div class="rt-card rt-empty"><p><b>Não encontramos pedidos pagos para este CPF.</b></p></div>' + receiptHtml()) + '<div id="rt-help"></div>');
    helpRef = list.length ? String(list[0].ref || '') : '';
    if (!list.length) bindReceipt();
    paintHelp();
    document.getElementById('rt-out').onclick = function () { store.set(''); loginView(); };
  }

  function lookup(cpf) {
    var btn = document.getElementById('rt-go'); if (btn) btn.disabled = true;
    fetch('/api/rastreio', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ cpf: cpf }) })
      .then(function (r) { return r.json().catch(function () { return { ok: false }; }).then(function (j) { return { s: r.status, j: j }; }); })
      .then(function (x) {
        if (x.j && x.j.ok) { store.set(cpf); ordersView(x.j.orders || []); return; }
        store.set('');
        loginView(x.s === 429 ? 'Muitas tentativas. Aguarde alguns minutos.' : (x.j && x.j.error) || 'Não foi possível consultar agora.');
      })
      .catch(function () { loginView('Sem conexão. Tente de novo.'); });
  }

  // "Problemas com o pedido?": só aparece se houver WhatsApp ligado no painel (/api/wa devolve o número; vazio = sem botão)
  var helpPhone = '', helpRef = '';
  function paintHelp() {
    var slot = document.getElementById('rt-help'); if (!slot) return;
    if (!helpPhone) { slot.innerHTML = ''; return; }
    var txt = 'Olá! Estou com um problema no meu pedido' + (helpRef ? ' (#' + helpRef + ')' : '') + '.';
    slot.innerHTML = '<a class="rt-help" id="rt-help-btn" href="https://wa.me/' + esc(helpPhone) + '?text=' + encodeURIComponent(txt) + '" target="_blank" rel="noopener">Problemas com o pedido?</a>';
  }
  fetch('/api/wa', { credentials: 'same-origin', cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (d) {
    helpPhone = d && d.phone ? String(d.phone).replace(/\D/g, '') : ''; paintHelp();
  }).catch(function () {});

  var saved = store.get();
  if (saved && cpfOk(saved)) { shell('<div class="rt-card rt-empty"><p>Carregando seus pedidos…</p></div>'); lookup(saved); } else loginView();
})();
