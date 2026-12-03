// /velocidade/roleta — ROTA PREMIADA: liga/desliga, validade do cupom e chance de cada prêmio no 2º giro. O 1º giro sempre cai em "Não ganhou nada".
// Servidor: server/roleta.js (roletaView / setRoletaCfg)
(function () {
  'use strict';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var D = null;
  function api(body) {
    return fetch('/velocidade/api/roleta', { method: body ? 'POST' : 'GET', credentials: 'same-origin', cache: 'no-store', headers: body ? { 'Content-Type': 'application/json', 'x-admin': '1' } : {}, body: body ? JSON.stringify(body) : undefined })
      .then(function (r) { if (r.status === 401) { location.href = '/velocidade'; throw new Error('401'); } return r.json(); });
  }
  var CSS = '<style>.rl{display:grid;gap:16px;max-width:900px}.rl-card{background:#fff;border:1px solid #e6e6e6;border-radius:16px;padding:18px 20px}.rl-card h2{margin:0 0 4px;font-size:1.05rem}.rl-sub{margin:0 0 12px;color:#6b6b6b;font-size:.88rem}' +
    '.rl-row{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:10px 0;border-top:1px solid #f0f0f0}.rl-row:first-of-type{border-top:0}' +
    '.rl-row b{font-size:.95rem}.rl-row small{display:block;color:#777;font-size:.78rem}.rl-in{width:90px;padding:8px 10px;border:1px solid #ccc;border-radius:8px;font:inherit;text-align:right}' +
    '.rl-pct{min-width:64px;text-align:right;font-weight:800;color:#4e008e}.rl-tag{display:inline-block;padding:2px 8px;border-radius:999px;font-size:.72rem;font-weight:800;margin-left:6px;background:#eee;color:#555}' +
    '.rl-tag.d{background:#e9f7ef;color:#17603f}.rl-tag.i{background:#fff3d6;color:#8a5a00}.rl-ta{width:100%;min-height:64px;padding:8px 10px;border:1px solid #ccc;border-radius:8px;font:inherit}' +
    '.rl-msg{font-size:.88rem;margin:8px 0 0}.rl-msg.ok{color:#17603f}.rl-msg.err{color:#b42318}.rl-warn{padding:10px 12px;border-radius:10px;background:#fff6dc;color:#7a5200;font-size:.88rem;margin:0 0 10px}' +
    '.rl-stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px}.rl-st{border:1px solid #eee;border-radius:12px;padding:12px}.rl-st small{display:block;color:#777;font-size:.74rem;text-transform:uppercase;font-weight:700}.rl-st strong{font-size:1.5rem}</style>';

  function pctOf(id) {
    var sum = 0, v = {};
    D.slices.forEach(function (s) { var x = parseFloat(String(($('#c-' + s.id) || {}).value || '0').replace(',', '.')); v[s.id] = isFinite(x) && x > 0 ? x : 0; sum += v[s.id]; });
    return { sum: sum, v: v };
  }
  function paint() {
    var p = pctOf();
    D.slices.forEach(function (s) { var el = $('#p-' + s.id); if (el) el.textContent = p.sum > 0 ? (Math.round(p.v[s.id] / p.sum * 1000) / 10).toString().replace('.', ',') + '%' : '0%'; });
    var w = $('#rl-warn'); if (w) w.hidden = p.sum > 0;
  }
  function render() {
    var c = D.cfg, st = D.stats;
    var rows = D.slices.map(function (s) {
      var tag = s.type === 'discount' ? '<span class="rl-tag d">cupom ' + s.percent + '%OFF</span>' : s.type === 'item' ? '<span class="rl-tag i">prêmio (WhatsApp)</span>' : '<span class="rl-tag">sem prêmio</span>';
      return '<div class="rl-row"><div><b>' + esc(s.label) + '</b>' + tag + '<small>Ganhou ' + (st.prizes[s.id] || 0) + (st.prizes[s.id] === 1 ? ' vez' : ' vezes') + ' no 2º giro</small></div>' +
        '<div style="display:flex;align-items:center;gap:10px"><input class="rl-in" id="c-' + s.id + '" inputmode="decimal" value="' + String(c.chances[s.id]).replace('.', ',') + '" aria-label="Chance de ' + esc(s.label) + '"><span class="rl-pct" id="p-' + s.id + '"></span></div></div>';
    }).join('');
    $('#rl-body').innerHTML = CSS + '<div class="rl">' +
      '<div class="rl-card"><div class="rl-row" style="border:0;padding:0"><div><h2>ROTA PREMIADA</h2><p class="rl-sub" style="margin:0">A roleta abre para o cliente que entra na home. 2 giros: o 1º cai sempre em "Não ganhou nada"; o 2º sorteia pelas chances abaixo.</p></div>' +
      '<label style="display:flex;align-items:center;gap:8px;font-weight:700"><input type="checkbox" id="rl-on"' + (c.enabled ? ' checked' : '') + '> Roleta ligada</label></div></div>' +
      '<div class="rl-card"><h2>Chance de cada prêmio (2º giro)</h2><p class="rl-sub">Digite um peso para cada prêmio. O sistema soma tudo e mostra a porcentagem real ao lado. Ex.: 50, 30 e 20 viram 50%, 30% e 20%. Peso 0 = nunca sai.</p>' +
      '<p class="rl-warn" id="rl-warn" hidden>Todos os pesos estão em 0: o 2º giro vai cair sempre em "Não ganhou nada".</p>' + rows + '</div>' +
      '<div class="rl-card"><h2>Cupom e mensagens</h2><div class="rl-row" style="border:0"><div><b>Validade do cupom (horas)</b><small>Vale para o cliente comprar em todo o site, no carrinho e no checkout (ex.: 90%OFF).</small></div><input class="rl-in" id="rl-hours" inputmode="numeric" value="' + c.validHours + '"></div>' +
      '<div style="margin-top:6px"><b style="font-size:.95rem">Mensagem para quem ganha carro, moto ou vale-combustível</b><small style="display:block;color:#777;font-size:.78rem;margin-bottom:6px">Aparece na tela do prêmio. Se houver WhatsApp ligado no painel, o cliente ganha um botão para falar com você.</small><textarea class="rl-ta" id="rl-msg" maxlength="300">' + esc(c.itemMsg) + '</textarea></div>' +
      '<div style="margin-top:14px"><button class="a-btn a-btn--g" id="rl-save" type="button">Salvar</button><p class="rl-msg" id="rl-fb" role="status"></p></div></div>' +
      '<div class="rl-card"><h2>Resultados</h2><div class="rl-stats"><div class="rl-st"><small>Visitantes que giraram</small><strong>' + st.players + '</strong></div><div class="rl-st"><small>1º giros</small><strong>' + st.spin1 + '</strong></div>' +
      '<div class="rl-st"><small>2º giros</small><strong>' + D.slices.reduce(function (a, s) { return a + (st.prizes[s.id] || 0); }, 0) + '</strong></div></div></div></div>';
    D.slices.forEach(function (s) { $('#c-' + s.id).addEventListener('input', paint); });
    paint();
    $('#rl-save').onclick = function () {
      var chances = {}; D.slices.forEach(function (s) { chances[s.id] = $('#c-' + s.id).value; });
      var b = this, fb = $('#rl-fb'); b.disabled = true; fb.textContent = '';
      api({ enabled: $('#rl-on').checked, validHours: $('#rl-hours').value, chances: chances, itemMsg: $('#rl-msg').value }).then(function (r) {
        b.disabled = false;
        if (r.ok) { D = r; fb.className = 'rl-msg ok'; fb.textContent = 'Salvo. Já vale para os próximos giros.'; paint(); } else { fb.className = 'rl-msg err'; fb.textContent = r.error || 'Não foi possível salvar.'; }
      }).catch(function () { b.disabled = false; fb.className = 'rl-msg err'; fb.textContent = 'Falha de conexão.'; });
    };
  }
  var SH = window.AdminShell.mount({ active: 'roleta' });
  SH.setTitle('Roleta', 'ROTA PREMIADA: chances dos prêmios, cupom e resultados');
  SH.body.innerHTML = '<div id="rl-body"><p class="adm-loading">Carregando…</p></div>';
  api().then(function (d) { D = d; render(); }).catch(function () { $('#rl-body').innerHTML = '<p class="adm-err">Falha de conexão.</p>'; });
})();
