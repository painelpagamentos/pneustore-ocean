// /velocidade/gravacoes — clientes ao vivo e replay das sessões gravadas (rrweb). Servidor: src/worker/rec.js
(function () {
  'use strict';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var money = function (c) { return 'R$ ' + ((c || 0) / 100).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.'); };
  var STEP = ['Etapa 1 · Identificação', 'Etapa 2 · Entrega', 'Etapa 3 · Pagamento', 'Pix gerado', 'Pago'];
  var MARK = { js_error: 'Erro de JS', field_error: 'Campo inválido', pay_error: 'Erro no Pix', receipt_error: 'Erro no comprovante', cep_error: 'CEP', rage_click: 'Cliques repetidos', mark: 'Marcação' };
  var S = { mode: 'live', day: '', onlyCk: false, rows: [], open: null, timer: null };

  function today() { return new Date(Date.now() - 3 * 36e5).toISOString().slice(0, 10); }
  function hm(ms) { return new Date(ms).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }); }
  function ago(ms) { var s = Math.round((Date.now() - ms) / 1000); return s < 60 ? s + ' s' : s < 3600 ? Math.round(s / 60) + ' min' : Math.round(s / 3600) + ' h'; }
  function dur(a, b) { var s = Math.max(0, Math.round((b - a) / 1000)); return s < 60 ? s + ' s' : Math.floor(s / 60) + ' min ' + (s % 60) + ' s'; }
  function api(path, opt) {
    var init = { credentials: 'same-origin', cache: 'no-store' };
    if (opt && opt.post) { init.method = 'POST'; init.headers = { 'Content-Type': 'application/json', 'x-admin': '1' }; init.body = '{}'; }
    return fetch(path, init).then(function (r) { if (r.status === 401) { location.href = '/velocidade'; throw new Error('401'); } return r.json(); });
  }
  function stage(r) {
    if (r.status === 'paid') return '<span class="a-badge b-paid">Pago</span>';
    if (r.step == null) return r.checkout ? '<span class="a-badge b-anon">No checkout (sem dados)</span>' : '<span class="a-badge b-anon">Navegando na loja</span>';
    return '<span class="a-badge ' + (r.step >= 3 ? 'b-pix' : 'b-active') + '">' + esc(STEP[r.step] || '') + '</span>';
  }
  function page(u) {
    if (!u) return '';
    if (u === '/') return 'Início';
    if (/^\/checkout/.test(u)) return 'Checkout';
    if (/^\/pedido\//.test(u)) return 'Pix / pedido';
    if (/^\/obrigado/.test(u)) return 'Obrigado';
    if (/^\/cart/.test(u)) return 'Carrinho';
    if (/^\/products\//.test(u)) return 'Produto: ' + decodeURIComponent(u.slice(10)).replace(/-/g, ' ').slice(0, 40);
    if (/^\/collections\//.test(u)) return 'Coleção: ' + decodeURIComponent(u.slice(13)).replace(/-/g, ' ').slice(0, 40);
    return u;
  }

  function shell() {
    var SH = window.AdminShell.mount({ active: 'gravacoes' });
    SH.setTitle('Ao vivo e gravações', 'Veja quem está na loja agora e reveja as sessões gravadas');
    SH.body.innerHTML = '<div class="r-bar">' +
      '<button class="a-tab" data-mode="live"><span class="a-livedot"></span>Ao vivo agora</button>' +
      '<button class="a-tab" data-mode="day">Gravações do dia</button>' +
      '<input type="date" class="a-in" id="r-day" value="' + today() + '">' +
      '<label class="r-chk"><input type="checkbox" id="r-ck"> Só quem entrou no checkout</label>' +
      '<span class="a-sub" id="r-info"></span></div>' +
      '<div class="r-grid"><div id="r-list"></div><div id="r-player" class="r-player"><div class="r-empty">Escolha uma sessão para assistir.<br><span class="a-sub">Os campos digitados pelo cliente aparecem mascarados (****) por privacidade.</span></div></div></div>';
    Array.prototype.forEach.call(document.querySelectorAll('[data-mode]'), function (b) { b.onclick = function () { S.mode = b.dataset.mode; load(); }; });
    $('#r-day').onchange = function () { S.mode = 'day'; load(); };
    $('#r-ck').onchange = function () { S.onlyCk = this.checked; load(); };
  }

  function load() {
    Array.prototype.forEach.call(document.querySelectorAll('[data-mode]'), function (b) { b.classList.toggle('on', b.dataset.mode === S.mode); });
    var dy = $('#r-day'); if (dy) dy.style.display = S.mode === 'live' ? 'none' : '';
    var q = S.mode === 'live' ? 'live=1&watch=1' : 'day=' + encodeURIComponent($('#r-day').value || today());
    return api('/velocidade/api/rec/sessions?' + q + (S.onlyCk ? '&checkout=1' : '')).then(function (d) {
      if (!d.ok) { $('#r-list').innerHTML = '<p class="adm-err">' + esc(d.error || 'Falha ao carregar') + '</p>'; return; }
      S.rows = d.rows; list();
    });
  }

  (function () { var st = document.createElement('style'); st.textContent = '.r-row{position:relative}.r-x{position:absolute;top:6px;right:6px;width:22px;height:22px;line-height:20px;text-align:center;border-radius:50%;font-size:17px;color:#888;background:#f1f1f1;z-index:2}.r-x:hover{background:#b42318;color:#fff}.r-row__top{padding-right:26px}'; document.head.appendChild(st); })();
  function list() {
    var live = S.rows.filter(function (r) { return r.live; }).length;
    $('#r-info').textContent = S.mode === 'live' ? live + ' pessoa(s) no site agora · ' + S.rows.filter(function (r) { return r.live && /^\/(checkout|pedido\/)/.test(r.url || ''); }).length + ' no checkout · atualiza sozinho' : S.rows.length + ' sessão(ões) gravada(s)';
    if (!S.rows.length) { $('#r-list').innerHTML = '<div class="r-none">' + (S.mode === 'live' ? 'Ninguém na loja neste momento.' : 'Nenhuma gravação neste dia.') + '</div>'; return; }
    $('#r-list').innerHTML = S.rows.map(function (r) {
      return '<button class="r-row' + (S.open === r.sid ? ' on' : '') + '" data-sid="' + esc(r.sid) + '">' +
        '<span class="r-x" data-x="' + esc(r.sid) + '" role="button" title="Fechar este cliente (apaga a gravação e some do Ao vivo)" aria-label="Fechar">×</span>' +
        '<div class="r-row__top"><b>' + (r.live ? '<span class="a-livedot"></span>' : '') + esc(r.name || 'Visitante') + '</b><span class="a-sub">' + (r.live ? 'agora' : 'há ' + ago(r.updated)) + '</span></div>' +
        '<div class="r-row__mid">' + stage(r) + (r.total ? ' <b>' + money(r.total) + '</b>' : '') + '</div>' +
        '<div class="a-sub">' + esc(page(r.url)) + '</div>' +
        '<div class="a-sub">' + esc(r.device || '') + (r.city ? ' · ' + esc(r.city) : '') + ' · ' + r.pages + ' pág. · ' + dur(r.started, r.updated) + (r.src ? ' · ' + esc(r.src) : '') + '</div></button>';
    }).join('');
    Array.prototype.forEach.call(document.querySelectorAll('.r-row'), function (b) { b.onclick = function () { openRec(b.dataset.sid); }; });
    Array.prototype.forEach.call(document.querySelectorAll('.r-x'), function (x) {
      x.onclick = function (e) {
        e.stopPropagation(); e.preventDefault();
        var sid = x.getAttribute('data-x');
        if (!confirm('Fechar este cliente? A gravação dele é apagada e ele some do Ao vivo (se o navegador dele continuar travado, o que ele enviar é ignorado por 12 horas).')) return;
        api('/velocidade/api/rec/' + sid + '/delete', { post: true }).then(function () {
          S.rows = S.rows.filter(function (r) { return r.sid !== sid; });
          if (S.open === sid) { closeRec(); S.open = null; var bx = $('#r-player'); if (bx) bx.innerHTML = '<div class="r-empty">Cliente fechado.</div>'; }
          list();
        }).catch(function () {});
      };
    });
  }

  // ------------------------------------------------ player
  // Duas telas diferentes:
  //  - AO VIVO: acompanha o cliente na hora, sem barra de controle (não faz sentido voltar/pausar quem está navegando agora);
  //  - GRAVAÇÃO: replay completo, com play/pausa, velocidade e linha do tempo.
  var P = null; // { sid, mode, player, last, poll }
  function closeRec() { if (P) { clearInterval(P.poll); try { P.player && P.player.$destroy && P.player.$destroy(); } catch (e) {} } P = null; }
  function fetchAll(sid, after, acc) {
    return api('/velocidade/api/rec/' + sid + '/events?after=' + after).then(function (d) {
      if (!d.ok) throw new Error('Gravação não encontrada (ela pode ter sido apagada pela limpeza automática).');
      acc.events = acc.events.concat(d.events); acc.last = d.last; acc.live = d.live;
      return d.more ? fetchAll(sid, d.last, acc) : acc;
    });
  }
  // ordena, corrige tamanhos de tela inválidos e começa na primeira "tela inicial" (sem ela o replay não consegue montar a página)
  function prepare(raw) {
    var evs = raw.map(function (e, i) { return { e: e, i: i }; }).sort(function (x, y) { return (x.e.timestamp - y.e.timestamp) || (x.i - y.i); }).map(function (x) { return x.e; });
    evs = fixSizes(evs);
    var k = -1;
    for (var i = 0; i < evs.length; i++) if (evs[i].type === 2) { k = i; break; }
    if (k < 0) return null;
    var m = -1;
    for (var j = k - 1; j >= 0 && j >= k - 6; j--) if (evs[j].type === 4) { m = j; break; }
    var out = evs.slice(m >= 0 ? m : k);
    if (m < 0) out.unshift({ type: 4, timestamp: evs[k].timestamp - 1, data: { href: '', width: (lastSize && lastSize.w) || 1280, height: (lastSize && lastSize.h) || 800 } });
    return out;
  }
  function stageSize(evs, stage) {
    var meta = evs.filter(function (e) { return e.type === 4 && e.data && e.data.width > 0 && e.data.height > 0; })[0];
    var ratio = Math.max(0.5, Math.min(2.4, meta ? meta.data.height / meta.data.width : 0.6));
    var maxW = Math.min(stage.clientWidth || 800, 1100), maxH = Math.max(320, Math.round(window.innerHeight * 0.72));
    return { w: maxW, h: Math.round(Math.min(maxH, maxW * ratio)) };
  }
  function openRec(sid, mode) {
    closeRec();
    var row = S.rows.filter(function (r) { return r.sid === sid; })[0] || {};
    mode = mode || (S.mode === 'live' && row.live ? 'live' : 'replay');
    S.open = sid; list();
    if (location.hash.slice(1) !== sid) history.replaceState(null, '', '#' + sid);
    var box = $('#r-player');
    box.innerHTML = '<div class="r-empty">' + (mode === 'live' ? 'Conectando ao cliente…' : 'Carregando gravação…') + '</div>';
    if (window.innerWidth <= 860) { try { box.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (e) {} } // no celular o player fica abaixo da lista
    var me = P = { sid: sid, mode: mode };
    var retryLater = function (msg) { box.innerHTML = '<div class="r-empty">' + msg + '</div>'; };
    Promise.all([fetchAll(sid, 0, { events: [], last: 0 }), api('/velocidade/api/rec/' + sid + '/marks').catch(function () { return {}; })]).then(function (res) {
      if (P !== me) return;
      var acc = res[0], marks = (res[1] && res[1].marks) || [];
      var evs = prepare(acc.events);
      if (!evs || evs.length < 2) {
        if (acc.live) { retryLater('O cliente acabou de entrar: a tela inicial ainda não chegou. Tentando de novo…'); setTimeout(function () { if (P === me) openRec(sid, mode); }, 3000); return; }
        retryLater('Esta gravação não guardou a tela inicial (o cliente saiu da página antes de ela ser enviada), então não dá para reproduzir.<br><span class="a-sub">' + (marks.length ? 'Os erros registrados dessa visita aparecem abaixo.' : 'Nenhum erro registrado nessa visita.') + '</span>' + marksHtml(marks) +
          '<p><a class="a-btn a-btn--sm" href="/velocidade#' + esc(sid) + '">Ver cliente</a></p>');
        return;
      }
      var live = mode === 'live' && acc.live;
      var last = evs[evs.length - 1].timestamp;
      box.innerHTML = '<div class="r-head"><div><b>' + esc(row.name || 'Visitante') + '</b> ' + (live ? '<span class="a-badge b-live"><span class="a-livedot"></span>AO VIVO</span>' : '<span class="a-badge b-anon">Gravação</span>') +
        '<div class="a-sub" id="r-sub">' + hm(evs[0].timestamp) + ' → ' + hm(last) + ' · ' + dur(evs[0].timestamp, last) + (live ? ' · acompanhando em tempo real' : '') + '</div></div>' +
        '<div class="r-head__act">' + (live ? '<button class="a-btn a-btn--sm" id="r-torec">Assistir a gravação desde o início</button>' : (acc.live ? '<button class="a-btn a-btn--sm a-btn--p" id="r-tolive">Acompanhar ao vivo</button>' : '')) +
        '<a class="a-btn a-btn--sm" href="/velocidade#' + esc(sid) + '" id="r-lead">Ver cliente</a><button class="a-btn a-btn--sm" id="r-del" style="color:#b42318">Apagar gravação</button></div></div>' +
        '<div id="r-stage"></div>' + (marks.length ? '<div class="a-sec"><h3>Erros e travamentos desta sessão</h3>' + marksHtml(marks) + (live ? '' : '<p class="a-sub">Clique num item para ir até o momento na gravação.</p>') + '</div>' : '');
      var stage = $('#r-stage');
      var Player = window.rrwebPlayer && (window.rrwebPlayer.default || window.rrwebPlayer.Player || window.rrwebPlayer);
      if (!Player) { retryLater('O reprodutor não carregou. Recarregue a página (Ctrl+F5).'); return; }
      var sz = stageSize(evs, stage);
      var props = { events: evs, width: sz.w, height: sz.h, autoPlay: !live, skipInactive: !live, showDebug: false, showWarning: false, mouseTail: { strokeStyle: '#e8467c' }, UNSAFE_replayCanvas: false, insertStyleRules: ['input,textarea{caret-color:transparent}'] };
      if (live) { props.showController = false; props.liveMode = true; }
      var build = function (virtual) {
        props.useVirtualDom = virtual;
        stage.innerHTML = '';
        return new Player({ target: stage, props: props });
      };
      try { me.player = build(true); }
      catch (e1) { // alguns navegadores/gravações falham no modo rápido: tenta o modo clássico
        try { me.player = build(false); } catch (e2) { retryLater('Não foi possível reproduzir esta gravação (' + esc(e2.message || e1.message || 'erro') + ').'); return; }
      }
      me.first = evs[0].timestamp; me.last = acc.last; me.live = live;
      // ao vivo: o que chegou até agora é aplicado na hora; o que chegar depois entra no instante em que chega (sem esperar o ritmo original da gravação)
      if (live) { me.base = evs[evs.length - 1].timestamp; me.wall0 = Date.now(); try { me.player.getReplayer().startLive(me.base); } catch (e) {} }
      var tl = $('#r-tolive'); if (tl) tl.onclick = function () { openRec(sid, 'live'); };
      var tr = $('#r-torec'); if (tr) tr.onclick = function () { openRec(sid, 'replay'); };
      $('#r-del').onclick = function () { if (confirm('Apagar a gravação deste cliente?')) api('/velocidade/api/rec/' + sid + '/delete', { post: true }).then(function () { closeRec(); S.open = null; box.innerHTML = '<div class="r-empty">Gravação apagada.</div>'; load(); }); };
      Array.prototype.forEach.call(box.querySelectorAll('.r-marks li'), function (li) { li.onclick = function () { if (live) return; try { me.player.goto(Math.max(0, +li.dataset.t - me.first - 3000), true); } catch (e) {} }; });
      // ao vivo: novas partes a cada 2 s; na gravação de quem ainda está na loja, as partes novas entram no fim sem interromper o replay
      me.poll = setInterval(function () {
        if (P !== me || document.hidden) return;
        api('/velocidade/api/rec/' + sid + '/events?after=' + me.last).then(function (d) {
          if (P !== me || !d.ok) return;
          me.last = d.last;
          var add = d.events.map(fixSize);
          if (me.live) {
            add.forEach(function (e, i) { try { var c = JSON.parse(JSON.stringify(e)); c.timestamp = me.base + (Date.now() - me.wall0) + i / 1000; me.player.getReplayer().addEvent(c); } catch (x) {} });
            if (add.length) { var el = $('#r-sub'); if (el) el.textContent = hm(me.first) + ' → ' + hm(add[add.length - 1].timestamp) + ' · acompanhando em tempo real'; }
            if (!d.live) { me.live = false; var b2 = box.querySelector('.b-live'); if (b2) b2.outerHTML = '<span class="a-badge b-anon">saiu da loja</span>'; var tr2 = $('#r-torec'); if (tr2) tr2.textContent = 'Assistir a gravação completa'; }
          } else add.forEach(function (e) { try { me.player.addEvent(e); } catch (x) {} });
        }).catch(function () {});
      }, 700);
    }).catch(function (err) { if (P === me) retryLater(esc(err.message)); });
  }
  function marksHtml(marks) {
    return '<ul class="r-marks">' + marks.map(function (m) {
      return '<li data-t="' + m.t + '"><span class="a-badge ' + (m.k === 'js_error' || m.k === 'pay_error' ? 'b-fail' : 'b-pix') + '">' + esc(MARK[m.k] || m.k) + '</span> ' + esc(m.x) + ' <span class="a-sub">' + hm(m.t) + ' · ' + esc(page(m.url)) + '</span></li>';
    }).join('') + '</ul>';
  }
  // página aberta em segundo plano/pré-carregada grava tamanho de tela 0 ou absurdo: usa um tamanho válido
  var lastSize = null;
  function fixSize(e) {
    var isMeta = e.type === 4, isResize = e.type === 3 && e.data && e.data.source === 4;
    if (!isMeta && !isResize) return e;
    var w = e.data.width, h = e.data.height;
    if (w >= 200 && w <= 4000 && h >= 200 && h <= 4000) { lastSize = { w: w, h: h }; return e; }
    var s = lastSize || { w: 1280, h: 800 };
    var c = JSON.parse(JSON.stringify(e)); c.data.width = s.w; c.data.height = s.h; return c;
  }
  function fixSizes(evs) { lastSize = null; return evs.map(fixSize); }

  shell();
  // /velocidade/gravacoes#<sid> (vindo do painel ou da auditoria): abre a gravação; se o cliente não está
  // ao vivo, mostra as gravações do dia em que ele esteve na loja
  load().then(function () {
    var h = location.hash.slice(1);
    if (!/^[a-f0-9]{16,64}$/.test(h)) return;
    if (S.rows.some(function (r) { return r.sid === h; })) return openRec(h, 'replay');
    S.mode = 'day';
    api('/velocidade/api/rec/sessions?sid=' + h).then(function (d) {
      var r = d.ok && d.rows[0];
      if (r) $('#r-day').value = new Date(r.updated - 3 * 36e5).toISOString().slice(0, 10);
      return load();
    }).then(function () { openRec(h, 'replay'); });
  });
  S.timer = setInterval(function () { if (!document.hidden && S.mode === 'live') load(); }, 3000);
})();
