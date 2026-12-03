// Estrutura comum do painel /velocidade (menu lateral, barra superior e área de conteúdo).
// É a mesma nas lojas; só muda window.ADM = { name, logo, flags } definido pela página.
(function () {
  'use strict';
  var C = window.ADM || {};
  var F = C.flags || {};
  // cor da marca da loja (botões, abas, seleções)
  if (C.brand) { var rs = document.documentElement.style; rs.setProperty('--brand', C.brand); rs.setProperty('--b', C.brand); rs.setProperty('--bd', C.brandDark || C.brand); }
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };

  var I = {
    visao: '<path d="M3 12l9-8 9 8M5 10v10h5v-6h4v6h5V10"/>',
    pedidos: '<path d="M6 2h12l2 4v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6l2-4zM4 6h16M9 10a3 3 0 0 0 6 0"/>',
    abandonados: '<path d="M3 4h2l2.4 11h11l2-8H6.2M9 20a1 1 0 1 0 0 .01M17 20a1 1 0 1 0 0 .01"/>',
    gravacoes: '<circle cx="12" cy="12" r="9"/><path d="M10 8.5l5 3.5-5 3.5z"/>',
    auditoria: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
    roleta: '<circle cx="12" cy="12" r="9"/><path d="M12 3v9l6.4 6.4M12 12L5.6 18.4M12 12h9"/>',
    bump: '<path d="M12 3v18M7 8l5-5 5 5M5 21h14"/>',
    envios: '<path d="M3 7h11v9H3zM14 10h4l3 3v3h-7zM7 19a1.5 1.5 0 1 0 0-.01M17 19a1.5 1.5 0 1 0 0-.01"/>',
    rotina: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    entrega: '<path d="M12 21s7-6.2 7-11a7 7 0 1 0-14 0c0 4.8 7 11 7 11zM12 12a2 2 0 1 0 0-4 2 2 0 0 0 0 4"/>',
    atendimento: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/>',
    emails: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>',
    sistema: '<ellipse cx="12" cy="6" rx="8" ry="3"/><path d="M4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6"/>',
    envio: '<path d="M3 7h11v9H3zM14 10h4l3 3v3h-7zM7 19a1.5 1.5 0 1 0 0-.01M17 19a1.5 1.5 0 1 0 0-.01"/>',
    gateways: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20M6 15h4"/>',
    checkout: '<path d="M5 12l5 5L20 7"/>',
    importar: '<path d="M12 3v12M7 10l5 5 5-5M4 21h16"/>',
    config: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"/>',
    sair: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
    menu: '<path d="M4 6h16M4 12h16M4 18h16"/>'
  };
  var icon = function (k) { return '<svg class="adm-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (I[k] || '') + '</svg>'; };

  // [chave, rótulo, endereço, grupo, só aparece se a flag existir]
  var NAV = [
    ['visao', 'Visão geral', '/velocidade#visao', ''],
    ['pedidos', 'Pedidos', '/velocidade#pedidos', 'Vendas'],
    ['abandonados', 'Carrinhos abandonados', '/velocidade#abandonados', 'Vendas'],
    ['envios', 'Envios', '/velocidade#envios', 'Logística'],
    ['rotina', 'Rotina automática', '/velocidade/historico-etapas', 'Logística'],
    ['entrega', 'Formas de entrega', '/velocidade#entrega', 'Logística'],
    ['roleta', 'Roleta (Rota Premiada)', '/velocidade/roleta', 'Marketing'],
    ['bump', 'Order bump', '/velocidade/order-bump', 'Marketing', 'bump'], // só aparece se a loja ligar o recurso (flags.bump em ADM)
    ['gravacoes', 'Ao vivo e gravações', '/velocidade/gravacoes', 'Monitoramento'],
    ['auditoria', 'Auditoria do dia', '/velocidade/auditoria', 'Monitoramento'],
    ['gateways', 'Pagamentos', '/velocidade#gateways', 'Configurações'],
    ['atendimento', 'WhatsApp', '/velocidade#atendimento', 'Configurações'],
    ['emails', 'E-mails', '/velocidade#emails', 'Configurações'],
    ['sistema', 'Sistema e dados', '/velocidade#sistema', 'Configurações']
  ];

  function sidebar(active) {
    var out = '', group = '';
    NAV.forEach(function (n) {
      if (n[4] && !F[n[4]]) return;
      if (n[3] !== group) { group = n[3]; out += '<div class="adm-nav__group">' + esc(group) + '</div>'; }
      out += '<a class="adm-nav__item' + (n[0] === active ? ' on' : '') + '" data-view="' + n[0] + '" href="' + ((C.nav && C.nav[n[0]]) || n[2]) + '">' + icon(n[0]) + '<span>' + esc(n[1]) + '</span></a>';
    });
    return '<div class="adm-brand' + (C.logoPlate === false ? ' bare' : '') + '">' + (C.logo ? '<img src="' + esc(C.logo) + '" alt="' + esc(C.name || '') + '">' : '<b>' + esc(C.name || 'Painel') + '</b>') + '<small>Painel da loja</small></div>' +
      '<nav class="adm-nav">' + out + '</nav>' +
      '<div class="adm-side__foot"><a class="adm-nav__item" href="/" target="_blank" rel="noopener"><svg class="adm-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg><span>Ver a loja</span></a>' +
      '<a class="adm-nav__item" href="/velocidade/logout">' + icon('sair') + '<span>Sair</span></a></div>';
  }


  // Pessoas no site agora: contagem em tempo real (vem do gravador), mostrada no menu e na Visão geral
  var LIVE = { n: 0, ck: 0, ok: false };
  window.AdminLive = LIVE;
  function startLive(sh) {
    if (C.noLive || window.__admLiveTimer) return;
    var url = C.liveUrl || '/velocidade/api/rec/sessions?live=1';
    var headers = C.liveAuth ? { Authorization: 'Bearer ' + (function () { try { return sessionStorage.getItem(C.liveAuth) || ''; } catch (e) { return ''; } })() } : {};
    function tick() {
      if (document.hidden) return;
      fetch(url, { credentials: 'same-origin', cache: 'no-store', headers: headers }).then(function (r) { return r.json(); }).then(function (d) {
        var list = d.rows || d.sessions || [];
        list = list.filter(function (x) { return x.live !== false; });
        LIVE.n = list.length; LIVE.ck = list.filter(function (x) { return /^\/(checkout|pedido\/)/.test(x.url || x.last_url || ''); }).length; LIVE.ok = true;
        sh.badge('gravacoes', LIVE.n ? String(LIVE.n) : '', 'is-live');
        try { document.dispatchEvent(new CustomEvent('adm:live', { detail: LIVE })); } catch (e) {}
      }).catch(function () {});
    }
    tick(); window.__admLiveTimer = setInterval(tick, 10000);
  }

  // Monta o esqueleto dentro de #app e devolve { body, setTitle, setActions, setActive }
  function mount(opt) {
    opt = opt || {};
    var app = document.getElementById('app');
    app.innerHTML = '<div class="adm-shell"><aside class="adm-side" id="adm-side">' + sidebar(opt.active) + '</aside><div class="adm-scrim" id="adm-scrim"></div>' +
      '<div class="adm-main"><header class="adm-bar"><button type="button" class="adm-burger" id="adm-burger" aria-label="Abrir menu">' + icon('menu') + '</button>' +
      '<div class="adm-bar__title"><h1 id="adm-title">' + esc(opt.title || '') + '</h1><p id="adm-sub"></p></div><div class="adm-bar__act" id="adm-actions"></div></header>' +
      '<div class="adm-body" id="adm-body"></div></div></div>';
    var side = document.getElementById('adm-side'), scrim = document.getElementById('adm-scrim');
    var toggle = function (on) { side.classList.toggle('open', on); scrim.classList.toggle('open', on); };
    document.getElementById('adm-burger').onclick = function () { toggle(!side.classList.contains('open')); };
    scrim.onclick = function () { toggle(false); };
    side.addEventListener('click', function (e) { if (e.target.closest('a')) toggle(false); });
    var shell = {
      badge: function (k, t, cls) { Array.prototype.forEach.call(side.querySelectorAll('[data-view="' + k + '"]'), function (a) { var e = a.querySelector('.adm-nav__badge'); if (!t) { if (e) e.remove(); return; } if (!e) { e = document.createElement('em'); e.className = 'adm-nav__badge'; a.appendChild(e); } e.className = 'adm-nav__badge' + (cls ? ' ' + cls : ''); e.textContent = t; }); },
      body: document.getElementById('adm-body'),
      setTitle: function (t, s) { document.getElementById('adm-title').textContent = t || ''; document.getElementById('adm-sub').textContent = s || ''; document.title = (t ? t + ' · ' : '') + (C.name || 'Painel'); },
      setActions: function (html) { document.getElementById('adm-actions').innerHTML = html || ''; },
      setActive: function (k) { Array.prototype.forEach.call(side.querySelectorAll('[data-view]'), function (a) { a.classList.toggle('on', a.dataset.view === k); }); }
    };
    startLive(shell);
    return shell;
  }

  window.AdminShell = { mount: mount, icon: icon };
})();
