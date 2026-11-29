// /velocidade/historico-etapas — Histórico de atualizações das etapas de envio (automáticas e manuais) + horários do cron.
// Servidor: src/worker/admin-ship-api.js > shipLogApi (GET /velocidade/api/ship/log)
(function () {
  'use strict';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  // data/hora de Brasília a partir de um ISO
  var fmt = function (iso) {
    var t = Date.parse(iso); if (!t) return '—';
    var d = new Date(t - 3 * 3600e3).toISOString();
    return d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(0, 4) + ' ' + d.slice(11, 16);
  };
  var ago = function (iso, now) {
    var s = Math.max(0, Math.round(((Date.parse(now) || Date.now()) - Date.parse(iso)) / 1000));
    if (!isFinite(s)) return '';
    if (s < 90) return 'agora há pouco';
    if (s < 3600) return 'há ' + Math.round(s / 60) + ' min';
    if (s < 86400) return 'há ' + Math.round(s / 3600) + ' h';
    return 'há ' + Math.round(s / 86400) + ' dia(s)';
  };
  function get() {
    return fetch('/velocidade/api/ship/log', { credentials: 'same-origin', cache: 'no-store' }).then(function (r) {
      if (r.status === 401) { location.href = '/velocidade'; throw new Error('401'); }
      return r.json();
    });
  }

  var CSS = '<style>' +
    '.sh{display:grid;gap:16px;max-width:1000px}' +
    '.sh-card{background:#fff;border:1px solid var(--line,#e6e6e6);border-radius:16px;padding:18px 20px}' +
    '.sh-card h2{margin:0 0 4px;font-size:1.05rem}.sh-sub{margin:0 0 12px;color:#6b6b6b;font-size:.88rem}' +
    '.sh-run{display:flex;gap:10px;align-items:center;flex-wrap:wrap;padding:10px 12px;border-radius:12px;background:#eef2f7;color:#37465b;font-size:.9rem;margin-bottom:12px}' +
    '.sh-run--ok{background:#e9f7ee;color:#14612c}.sh-run--warn{background:#fff6dc;color:#7a5200}' +
    '.sh-tab{width:100%;border-collapse:collapse;font-size:.9rem}' +
    '.sh-tab th{text-align:left;font-size:.74rem;text-transform:uppercase;letter-spacing:.04em;color:#777;padding:8px 10px;border-bottom:1px solid #eee}' +
    '.sh-tab td{padding:10px;border-bottom:1px solid #f1f1f1;vertical-align:top}' +
    '.sh-tab tr:last-child td{border-bottom:0}' +
    '.sh-pill{display:inline-block;padding:2px 9px;border-radius:999px;font-size:.72rem;font-weight:800;letter-spacing:.03em;text-transform:uppercase}' +
    '.sh-pill--auto{background:#e8efff;color:#1b4fb3}.sh-pill--man{background:#fff3d6;color:#8a5a00}' +
    '.sh-filter{display:flex;gap:8px;flex-wrap:wrap;margin:0 0 12px}' +
    '.sh-empty{padding:22px;text-align:center;color:#777}' +
    '@media(max-width:720px){.sh-tab th:nth-child(4),.sh-tab td:nth-child(4){display:none}}' +
    '</style>';

  var SH = window.AdminShell.mount({ active: 'rotina' });
  SH.setTitle('Rotina automática', 'Horários das atualizações de etapa e o que o sistema já fez');
  SH.setActions('<button class="a-btn" id="sh-refresh">↻ <span>Atualizar</span></button>');
  SH.body.innerHTML = '<p class="adm-loading">Carregando…</p>';

  var S = { d: null, f: 'all' };

  function runBox(d) {
    var r = d.lastRun;
    if (!r) return '<div class="sh-run sh-run--warn">A rotina automática ainda não registrou nenhuma execução. Ela roda a cada 10 minutos depois da publicação.</div>';
    var errs = r.errors ? ' · <b>' + r.errors + ' erro(s)</b>' : '';
    var bad = r.ok === false;
    return '<div class="sh-run ' + (bad || r.errors ? 'sh-run--warn' : 'sh-run--ok') + '">' +
      '<span><b>Última execução:</b> ' + esc(fmt(r.at)) + ' (' + esc(ago(r.at, d.now)) + ')</span>' +
      (bad ? '<span>' + esc(r.error || 'falhou') + '</span>' : '<span>' + (r.advanced || 0) + ' pedido(s) avançaram · ' + (r.skipped || 0) + ' sem mudança · ' + (r.candidates || 0) + ' na fila' + errs + '</span>') + '</div>';
  }

  function rulesTable(d) {
    return '<table class="sh-tab"><thead><tr><th>De</th><th>Para</th><th>Horário (Brasília)</th></tr></thead><tbody>' +
      d.rules.map(function (r) { return '<tr><td>' + esc(r.fromLabel) + '</td><td><b>' + esc(r.toLabel) + '</b></td><td>' + esc(r.at) + '</td></tr>'; }).join('') +
      '<tr><td>' + esc('Saiu para entrega') + '</td><td><b>Entregue</b></td><td>manual (pelo painel)</td></tr></tbody></table>';
  }

  function logTable(d) {
    var rows = d.log.filter(function (x) { return S.f === 'all' || (S.f === 'auto' ? x.auto : !x.auto); });
    if (!rows.length) return '<div class="sh-empty">Nenhuma atualização para mostrar' + (S.f === 'all' ? ' ainda.' : ' neste filtro.') + '</div>';
    return '<table class="sh-tab"><thead><tr><th>Quando</th><th>Pedido</th><th>Etapa</th><th>Origem</th></tr></thead><tbody>' + rows.map(function (x) {
      return '<tr><td>' + esc(fmt(x.at)) + '</td><td><b>#' + esc(x.ref) + '</b><br><small>' + esc(x.name || '') + '</small></td>' +
        '<td>' + esc(x.label) + (x.place ? '<br><small>' + esc(x.place) + '</small>' : '') + '</td>' +
        '<td>' + (x.auto ? '<span class="sh-pill sh-pill--auto">Automático</span>' : '<span class="sh-pill sh-pill--man">Manual</span>' + (x.note ? '<br><small>' + esc(x.note) + '</small>' : '')) + '</td></tr>';
    }).join('') + '</tbody></table>';
  }

  function draw() {
    var d = S.d;
    var cnt = function (f) { return d.log.filter(function (x) { return f === 'all' || (f === 'auto' ? x.auto : !x.auto); }).length; };
    var btn = function (k, t) { return '<button class="a-btn' + (S.f === k ? ' a-btn--g' : '') + '" data-f="' + k + '">' + t + ' ' + cnt(k) + '</button>'; };
    SH.body.innerHTML = CSS + '<div class="sh">' +
      '<div class="sh-card"><h2>Horários das etapas</h2><p class="sh-sub">O sistema avança as etapas dos pedidos pagos sozinho, nestes horários. Cada pedido espera o próximo horário depois de entrar numa etapa.</p>' + runBox(d) + rulesTable(d) + '</div>' +
      '<div class="sh-card"><h2>Últimas atualizações</h2><p class="sh-sub">As 300 mais recentes, de todos os pedidos pagos.</p>' +
      '<div class="sh-filter">' + btn('all', 'Todas') + btn('auto', 'Automáticas') + btn('man', 'Manuais') + '</div>' + logTable(d) + '</div></div>';
    Array.prototype.forEach.call(SH.body.querySelectorAll('[data-f]'), function (b) { b.onclick = function () { S.f = b.getAttribute('data-f'); draw(); }; });
  }

  function load() {
    var b = $('#sh-refresh'); if (b) b.disabled = true;
    get().then(function (d) {
      if (b) b.disabled = false;
      if (!d.ok) { SH.body.innerHTML = '<p class="adm-loading">' + esc(d.error || 'Não foi possível carregar.') + '</p>'; return; }
      S.d = d; draw();
    }).catch(function () { if (b) b.disabled = false; SH.body.innerHTML = '<p class="adm-loading">Falha de conexão. Tente atualizar.</p>'; });
  }
  var rb = $('#sh-refresh'); if (rb) rb.onclick = load;
  load();
})();
