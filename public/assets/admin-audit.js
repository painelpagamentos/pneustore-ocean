// /velocidade/auditoria — o que aconteceu no checkout no dia: funil, onde travam/saem, falhas e conferências.
// Servidor: src/worker/rec.js > auditDay
(function () {
  'use strict';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var money = function (c) { return 'R$ ' + ((c || 0) / 100).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.'); };
  var pct = function (v) { return v == null ? '—' : String(v).replace('.', ',') + '%'; };
  var MARK = { js_error: 'Erro de JavaScript', field_error: 'Campo inválido', pay_error: 'Erro ao gerar o Pix', receipt_error: 'Erro no comprovante', cep_error: 'CEP', rage_click: 'Cliques repetidos', mark: 'Marcação' };
  var LEVEL = { error: ['Falha', 'b-fail'], warn: ['Atenção', 'b-pix'], info: ['Info', 'b-anon'], ok: ['Tudo certo', 'b-paid'] };

  function today() { return new Date(Date.now() - 3 * 36e5).toISOString().slice(0, 10); }
  function shift(day, n) { var d = new Date(day + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
  function dur(ms) { if (ms == null) return '—'; var s = Math.round(ms / 1000); return s < 60 ? s + ' s' : Math.floor(s / 60) + ' min ' + (s % 60 ? (s % 60) + ' s' : ''); }
  function fmtPhone(p) { p = String(p || '').replace(/\D/g, ''); return p.length === 11 ? '(' + p.slice(0, 2) + ') ' + p.slice(2, 7) + '-' + p.slice(7) : p; }
  function api(path) { return fetch(path, { credentials: 'same-origin', cache: 'no-store' }).then(function (r) { if (r.status === 401) { location.href = '/velocidade'; throw new Error('401'); } return r.json(); }); }

  var day = (location.hash.slice(1).match(/^\d{4}-\d{2}-\d{2}$/) || [today()])[0];

  function shell() {
    var SH = window.AdminShell.mount({ active: 'auditoria' });
    SH.setTitle('Auditoria do checkout', 'Onde os clientes travam e quais erros apareceram no dia');
    SH.body.innerHTML = '<div class="r-bar"><button class="a-btn a-btn--sm" id="u-prev">← Dia anterior</button><input type="date" class="a-in" id="u-day"><button class="a-btn a-btn--sm" id="u-next">Próximo dia →</button><button class="a-btn a-btn--sm" id="u-today">Hoje</button><button class="a-btn a-btn--sm" id="u-reload">↻ Atualizar</button><span class="a-sub">Horário de Brasília</span></div>' +
      '<div id="u-body"><p class="adm-loading">Carregando…</p></div>';
    $('#u-prev').onclick = function () { go(shift(day, -1)); };
    $('#u-next').onclick = function () { go(shift(day, 1)); };
    $('#u-today').onclick = function () { go(today()); };
    $('#u-reload').onclick = function () { go(day); };
    $('#u-day').onchange = function () { if (this.value) go(this.value); };
  }
  function go(d) { day = d; history.replaceState(null, '', '#' + d); load(); }

  function load() {
    $('#u-day').value = day;
    $('#u-next').disabled = day >= today();
    $('#u-body').innerHTML = '<p class="adm-loading">Carregando…</p>';
    api('/velocidade/api/audit?day=' + day).then(function (d) {
      if (!d.ok) { $('#u-body').innerHTML = '<p class="adm-err">' + esc(d.error || 'Falha ao carregar') + '</p>'; return; }
      render(d);
    }).catch(function () { $('#u-body').innerHTML = '<p class="adm-err">Falha de conexão.</p>'; });
  }

  function stat(label, value, sub, cls) { return '<div class="a-stat ' + (cls || '') + '" style="cursor:default"><small>' + label + '</small><b>' + value + '</b><span>' + (sub || '') + '</span></div>'; }

  function render(d) {
    var t = d.totals, f = d.funnel, max = Math.max(1, f[0].n);
    var h = '';

    // 1. conclusões
    h += '<div class="a-sec u-alerts"><h2>Resumo do dia</h2><ul>' + d.alerts.map(function (a) {
      var l = LEVEL[a.level] || LEVEL.info; return '<li><span class="a-badge ' + l[1] + '">' + l[0] + '</span> ' + esc(a.text) + '</li>';
    }).join('') + '</ul></div>';

    // 2. números
    h += '<div class="a-stats">' +
      stat('Visitas gravadas', t.visits, t.visitsMobile + ' no celular · ' + t.pageviews + ' páginas') +
      stat('Abriram o checkout', t.checkouts, t.visits ? pct(Math.round(t.checkouts / t.visits * 1000) / 10) + ' das visitas' : '') +
      stat('Pix gerados', t.pix, money(t.pixValue), 'a-stat--y') +
      stat('Pagos', t.paid, money(t.paidValue), 'a-stat--g') +
      stat('Conversão do checkout', pct(t.conversion), 'pagos ÷ abriram o checkout', 'a-stat--b') +
      stat('Pix → pago', pct(t.pixConversion), t.pixWaiting + ' aguardando · ' + t.pixExpired + ' expirados', t.pixConversion < 40 && t.pix >= 5 ? 'a-stat--r' : '') +
      '</div>';

    // 3. funil
    h += '<div class="a-sec"><h2>Funil: onde os clientes travam ou saem</h2><table class="a-tbl u-funnel"><thead><tr><th>Etapa</th><th style="width:38%">Clientes</th><th>Passaram da anterior</th><th>Pararam aqui</th><th>Tempo até chegar (mediana)</th></tr></thead><tbody>' +
      f.map(function (s, i) {
        var lost = i < f.length - 1 ? s.exits : 0;
        return '<tr' + (lost ? ' class="u-click" data-i="' + i + '"' : '') + '><td><b>' + esc(s.label) + '</b></td>' +
          '<td><div class="u-bar"><span style="width:' + Math.round(s.n / max * 100) + '%"></span><em>' + s.n + ' · ' + pct(s.pctOfStart) + '</em></div></td>' +
          '<td>' + (i ? pct(s.pctOfPrev) : '—') + '</td>' +
          '<td>' + (i === f.length - 1 ? '—' : lost ? '<b class="u-lost">' + lost + '</b> <span class="a-sub">ver quem ▸</span>' : '0') + '</td>' +
          '<td>' + (i ? dur(s.medianMs) : '—') + '</td></tr>' +
          (lost ? '<tr class="u-people" id="u-p' + i + '" hidden><td colspan="5">' + people(s.people) + '</td></tr>' : '');
      }).join('') + '</tbody></table><p class="a-sub">"Pararam aqui" = clientes cuja última etapa no dia foi essa (não chegaram na seguinte nem pagaram). Clique na linha para ver quem são, abrir a gravação ou o cliente no painel.</p></div>';

    // 4. horários
    var hmax = Math.max(1, Math.max.apply(null, d.hours.map(function (x) { return x.open; })));
    h += '<div class="a-sec"><h2>Movimento por hora</h2><div class="u-hours">' + d.hours.map(function (x, i) {
      return '<div title="' + i + 'h · ' + x.open + ' checkouts · ' + x.pix + ' Pix · ' + x.paid + ' pagos"><span class="o" style="height:' + Math.round(x.open / hmax * 100) + '%"></span><span class="p" style="height:' + Math.round(x.paid / hmax * 100) + '%"></span><small>' + (i % 3 === 0 ? i + 'h' : '') + '</small></div>';
    }).join('') + '</div><p class="a-sub"><span class="u-key o"></span> abriram o checkout &nbsp; <span class="u-key p"></span> pagaram</p></div>';

    // 5. conferências
    h += '<div class="a-sec"><h2>Conferência dos pedidos pagos</h2>' +
      check('Venda registrada na UTMify', t.paid, d.missingUtm, 'Sem registro na UTMify') + '</div>';

    // 6. gateways
    h += '<div class="a-sec"><h2>Falhas dos gateways ao gerar o Pix</h2>' + (d.gateways.length ? '<table class="a-tbl"><thead><tr><th>Gateway e erro</th><th>Vezes</th></tr></thead><tbody>' +
      d.gateways.map(function (g) { return '<tr><td>' + esc(g.k) + '</td><td><b>' + g.n + '</b></td></tr>'; }).join('') + '</tbody></table>' : '<p class="a-sub">✓ Nenhuma falha de gateway.</p>') + '</div>';

    // 7. erros no navegador
    h += '<div class="a-sec"><h2>Erros e travamentos no navegador dos clientes</h2>' + (d.marks.length ? '<table class="a-tbl"><thead><tr><th>Tipo</th><th>Detalhe</th><th>Vezes</th><th>Clientes</th><th></th></tr></thead><tbody>' +
      d.marks.map(function (m) {
        return '<tr><td><span class="a-badge ' + (m.k === 'js_error' || m.k === 'pay_error' ? 'b-fail' : 'b-pix') + '">' + esc(MARK[m.k] || m.k) + '</span></td><td>' + esc(m.x) + '<div class="a-sub">' + esc(m.url || '') + '</div></td><td><b>' + m.n + '</b></td><td>' + m.people + '</td><td><a class="a-btn a-btn--sm" href="/velocidade/gravacoes#' + esc(m.sid) + '">▶ Ver um caso</a></td></tr>';
      }).join('') + '</tbody></table><p class="a-sub">Campos inválidos e cliques repetidos mostram onde o cliente se confunde; erros de JavaScript e do Pix indicam algo quebrado.</p>' : '<p class="a-sub">✓ Nenhum erro registrado.</p>') + '</div>';

    $('#u-body').innerHTML = h;
    Array.prototype.forEach.call(document.querySelectorAll('.u-click'), function (tr) {
      tr.onclick = function () { var p = $('#u-p' + tr.dataset.i); p.hidden = !p.hidden; tr.classList.toggle('on', !p.hidden); };
    });
  }

  function people(list) {
    if (!list.length) return '';
    return '<div class="u-plist">' + list.map(function (p) {
      return '<div><b>' + esc(p.name || 'Sem nome') + '</b> <span class="a-sub">' + esc(fmtPhone(p.phone)) + (p.total ? ' · ' + money(p.total) : '') + (p.gateway ? ' · ' + esc(p.gateway) : '') + '</span>' +
        '<span class="u-pact"><a class="a-btn a-btn--sm" href="/velocidade/gravacoes#' + esc(p.sid) + '">▶ Gravação</a><a class="a-btn a-btn--sm" href="/velocidade#' + esc(p.sid) + '">Cliente</a></span></div>';
    }).join('') + '</div>';
  }
  function check(label, total, missing, missLabel) {
    var ok = total - missing.length;
    return '<div class="u-check"><span class="a-badge ' + (missing.length ? 'b-fail' : 'b-paid') + '">' + (missing.length ? '✗' : '✓') + '</span> <b>' + label + ':</b> ' + ok + ' de ' + total +
      (missing.length ? '<div class="u-plist">' + missing.map(function (o) { return '<div>' + esc(missLabel) + ': <b>' + esc(o.hash) + '</b> · ' + esc(o.name) + ' · ' + money(o.total) + ' <span class="u-pact"><a class="a-btn a-btn--sm" href="/velocidade#' + esc(o.sid) + '">Cliente</a></span></div>'; }).join('') + '</div>' : '') + '</div>';
  }

  shell(); load();
})();
