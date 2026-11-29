// /velocidade/order-bump — o order bump em 3 blocos simples: a oferta (foto, preço, liga/desliga), como ela está vendendo (adesão com barra de progresso)
// e a conversão do checkout antes e depois dele. Detalhes (dia a dia, gateways, data de início) ficam recolhidos no fim.
// Servidor: src/worker/bump.js > bumpView
(function () {
  'use strict';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var money = function (c) { return 'R$ ' + ((c || 0) / 100).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.'); };
  var pct = function (v) { return v == null ? '—' : String(v).replace('.', ',') + '%'; };
  var pp = function (v) { return (v > 0 ? '+' : '') + String(Math.round(v * 10) / 10).replace('.', ',') + ' p.p.'; };
  var fmtDay = function (d) { var p = String(d).split('-'); return p[2] + '/' + p[1]; };
  var fmtFull = function (d) { var p = String(d).split('-'); return p[2] + '/' + p[1] + '/' + p[0]; };
  var GOAL = 10; // meta de adesão (%): 10 em cada 100 compradores do kit Sphere levam o espumante
  function get() { return fetch('/velocidade/api/bump', { credentials: 'same-origin', cache: 'no-store' }).then(function (r) { if (r.status === 401) { location.href = '/velocidade'; throw new Error('401'); } return r.json(); }); }
  function post(body) { return fetch('/velocidade/api/bump', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'x-admin': '1' }, body: JSON.stringify(body) }).then(function (r) { return r.json(); }); }

  var CSS = '<style>' +
    '.bp{display:grid;gap:16px;max-width:980px}' +
    '.bp-card{background:#fff;border:1px solid var(--line,#e6e6e6);border-radius:16px;padding:18px 20px}' +
    '.bp-card h2{margin:0 0 4px;font-size:1.05rem}.bp-sub{margin:0;color:#6b6b6b;font-size:.88rem}' +
    '.bp-hero{display:flex;gap:18px;align-items:center;flex-wrap:wrap}' +
    '.bp-photo{width:108px;height:108px;border-radius:14px;object-fit:cover;background:#f1ece4;flex:none;box-shadow:0 2px 8px rgba(0,0,0,.12)}' +
    '.bp-hero__body{flex:1;min-width:220px}' +
    '.bp-name{font-weight:800;font-size:1.05rem;line-height:1.25;margin:4px 0}' +
    '.bp-price s{color:#999;margin-right:6px}.bp-price b{font-size:1.35rem;color:#4e008e}' +
    '.bp-pill{display:inline-block;padding:3px 10px;border-radius:999px;font-size:.74rem;font-weight:800;letter-spacing:.03em;text-transform:uppercase}' +
    '.bp-pill--on{background:#e3f6e8;color:#14612c}.bp-pill--off{background:#fde8e6;color:#9a1c12}.bp-pill--part{background:#fff3d6;color:#8a5a00}' +
    '.bp-switches{display:grid;gap:8px;min-width:250px;flex:1}' +
    '.bp-sw{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 12px;border:1px solid #eee;border-radius:12px;background:#fafafa}' +
    '.bp-sw b{display:block;font-size:.9rem}.bp-sw small{color:#777;font-size:.78rem}' +
    '.bp-tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px;margin-top:14px}' +
    '.bp-tile{border:1px solid #eee;border-radius:14px;padding:14px;background:#fff}' +
    '.bp-tile small{display:block;color:#777;font-size:.78rem;text-transform:uppercase;letter-spacing:.04em;font-weight:700}' +
    '.bp-tile strong{display:block;font-size:1.7rem;margin:4px 0 2px}.bp-tile span{color:#777;font-size:.82rem}' +
    '.bp-bar{height:14px;border-radius:999px;background:#eee;overflow:hidden;position:relative;margin:10px 0 6px}' +
    '.bp-bar i{display:block;height:100%;border-radius:999px;background:linear-gradient(90deg,#c9a23a,#1a7f37);transition:width .6s}' +
    '.bp-bar em{position:absolute;top:-2px;bottom:-2px;width:2px;background:#333;opacity:.55}' +
    '.bp-goal{display:flex;justify-content:space-between;color:#777;font-size:.78rem}' +
    '.bp-verdict{display:flex;gap:10px;align-items:flex-start;padding:12px 14px;border-radius:12px;margin:12px 0 4px;font-size:.92rem;line-height:1.35}' +
    '.bp-verdict--ok{background:#e9f7ee;color:#14612c}.bp-verdict--warn{background:#fff6dc;color:#7a5200}.bp-verdict--bad{background:#fdebe9;color:#8d1d14}.bp-verdict--info{background:#eef2f7;color:#37465b}' +
    '.bp-vs{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-top:12px}' +
    '.bp-col{border:1px solid #eee;border-radius:14px;padding:14px;background:#fff}' +
    '.bp-col--after{border-color:#c9a23a;background:#fffaf0}' +
    '.bp-col h3{margin:0;font-size:.8rem;text-transform:uppercase;letter-spacing:.05em;color:#777}' +
    '.bp-big{font-size:2.1rem;font-weight:800;margin:4px 0}.bp-col small{color:#777}' +
    '.bp-delta{display:inline-block;padding:2px 8px;border-radius:8px;font-weight:800;font-size:.8rem;margin-left:6px}' +
    '.bp-up{background:#e3f6e8;color:#14612c}.bp-down{background:#fde8e6;color:#9a1c12}.bp-flat{background:#eee;color:#555}' +
    '.bp-rows{display:grid;gap:8px;margin-top:14px}' +
    '.bp-row{display:grid;grid-template-columns:1.3fr 1fr 1fr 90px;gap:8px;align-items:center;padding:9px 12px;border:1px solid #f0f0f0;border-radius:10px;font-size:.9rem}' +
    '.bp-row b{font-size:.88rem}.bp-row--head{border:0;color:#888;font-size:.74rem;text-transform:uppercase;letter-spacing:.05em;padding:0 12px}' +
    '.bp-more{border:1px dashed #d8d8d8;border-radius:14px;padding:4px 16px;background:#fcfcfc}' +
    '.bp-more summary{cursor:pointer;padding:12px 0;font-weight:800;list-style:none}.bp-more summary::-webkit-details-marker{display:none}' +
    '.bp-more summary:after{content:"＋";float:right;color:#888}.bp-more[open] summary:after{content:"－"}' +
    '.bp-more table{width:100%;border-collapse:collapse;font-size:.84rem;margin:6px 0 16px}.bp-more th{text-align:left;color:#888;font-size:.72rem;text-transform:uppercase;padding:6px 8px;border-bottom:1px solid #eee}.bp-more td{padding:7px 8px;border-bottom:1px solid #f4f4f4}' +
    '.bp-empty{padding:26px 10px;text-align:center;color:#666}.bp-empty b{display:block;font-size:1.02rem;color:#222;margin-bottom:6px}' +
    '.bp-lab{font-style:normal;display:none;color:#888;font-size:.74rem;text-transform:uppercase;letter-spacing:.04em;margin-right:6px}' +
    '@media(max-width:640px){.bp-vs{grid-template-columns:1fr}.bp-row{grid-template-columns:1fr 1fr auto}.bp-row b{grid-column:1/-1}.bp-lab{display:inline}.bp-row--head{display:none}.bp-photo{width:84px;height:84px}}' +
    '</style>';

  function sw(id, title, sub, on) {
    return '<div class="bp-sw"><div><b>' + title + '</b><small>' + sub + '</small></div><label class="ad-switch" title="Ligar/desligar"><input type="checkbox" id="' + id + '"' + (on ? ' checked' : '') + '><span></span></label></div>';
  }
  function delta(v, higherBetter) {
    if (v == null || Math.abs(v) < 0.05) return '<span class="bp-delta bp-flat">igual</span>';
    var good = higherBetter ? v > 0 : v < 0;
    return '<span class="bp-delta ' + (good ? 'bp-up' : 'bp-down') + '">' + pp(v) + '</span>';
  }
  function perDay(x) { return x && x.days ? Math.round(x.paid / x.days * 10) / 10 : null; }

  // frase única, em português simples, sobre o que importa: o checkout piorou depois do order bump?
  function verdict(d) {
    var a = d.after, b = d.before;
    if (!d.since) return ['info', 'Ainda não há vendas do order bump. Quando entrar a primeira venda, o painel passa a comparar o checkout antes e depois sozinho.'];
    if (a.days < 2 || a.ident < 150) return ['info', 'Poucos dados depois do início (' + a.days + (a.days === 1 ? ' dia' : ' dias') + ' e ' + a.ident + ' clientes). Espere mais alguns dias para tirar conclusão.'];
    if (!b || b.ident < 50 || a.convCheckout == null || b.convCheckout == null) return ['info', 'Não há dados suficientes antes do order bump para comparar.'];
    var dv = a.convCheckout - b.convCheckout;
    if (dv <= -3) return ['bad', 'A conversão do checkout caiu ' + pp(dv).replace('-', '') + ' depois do order bump. Vale olhar o card, o preço ou o gateway (veja o último bloco).'];
    if (dv <= -1.5) return ['warn', 'A conversão do checkout caiu um pouco (' + pp(dv).replace('-', '') + '). Acompanhe mais alguns dias.'];
    return ['ok', 'O order bump não derrubou o checkout: a conversão ficou em ' + pct(a.convCheckout) + ' (antes ' + pct(b.convCheckout) + ').'];
  }

  function render(d) {
    var cfg = d.cfg || { checkout: true, post: true }, t = d.total, h = '';
    var state = cfg.checkout && cfg.post ? ['on', 'Ligado'] : (!cfg.checkout && !cfg.post ? ['off', 'Desligado'] : ['part', 'Parcial']);

    // 1) a oferta
    h += '<div class="bp-card"><div class="bp-hero">' +
      '<img class="bp-photo" src="/media/espumante-300ml-verde.webp" alt="Kit com 6 Taças para Espumante" width="108" height="108">' +
      '<div class="bp-hero__body"><span class="bp-pill bp-pill--' + state[0] + '">' + state[1] + '</span>' +
      '<div class="bp-name">Kit com 6 Taças para Espumante Base Esfera 300 ml</div>' +
      '<div class="bp-price"><s>R$ 89,90</s><b>R$ 59,90</b></div>' +
      '<p class="bp-sub">Oferecido a quem leva o Kit Sphere 450 ml. Desconto de R$ 30 por kit.</p></div>' +
      '<div class="bp-switches">' +
      sw('b-sw-checkout', 'No checkout', 'Card antes de pagar', cfg.checkout) +
      sw('b-sw-post', 'Depois de pagar', 'Oferta na página de obrigado', cfg.post) +
      '</div></div></div>';

    // 2) como está vendendo (adesão com barra de progresso)
    var ad = t.adesao == null ? 0 : t.adesao, w = Math.max(2, Math.min(100, ad / GOAL * 100));
    h += '<div class="bp-card"><h2>Como está vendendo</h2><p class="bp-sub">' + (d.since ? 'Desde ' + fmtFull(d.since) + (d.auto ? ' (primeira venda do order bump)' : '') : 'Últimos 45 dias') + '</p>' +
      '<div class="bp-tiles">' +
      '<div class="bp-tile"><small>Vendas do order bump</small><strong>' + t.bump_orders + '</strong><span>' + t.bump_units + ' kit' + (t.bump_units === 1 ? '' : 's') + ' de espumante</span></div>' +
      '<div class="bp-tile"><small>Receita extra</small><strong>' + money(t.bump_cents) + '</strong><span>ticket com bump: ' + (t.ticketBump ? money(t.ticketBump) : '—') + '</span></div>' +
      '<div class="bp-tile"><small>Kit Sphere pagos</small><strong>' + t.sphere_paid + '</strong><span>quem poderia levar o bump</span></div></div>' +
      '<div style="margin-top:18px"><b>Adesão: ' + pct(t.adesao) + '</b> <span class="bp-sub">de cada 100 pedidos com o kit Sphere, ' + Math.round(ad) + ' levaram o espumante</span>' +
      '<div class="bp-bar"><i style="width:' + w + '%"></i><em style="left:100%;margin-left:-2px"></em></div>' +
      '<div class="bp-goal"><span>0%</span><span>' + (ad >= GOAL ? '✅ meta de ' + GOAL + '% batida' : 'meta: ' + GOAL + '% (faltam ' + (Math.round((GOAL - ad) * 10) / 10).toString().replace('.', ',') + ' p.p.)') + '</span></div></div></div>';

    // 3) antes e depois
    var v = verdict(d);
    h += '<div class="bp-card"><h2>Checkout: antes e depois do order bump</h2><p class="bp-sub">Conversão do checkout = pedidos pagos ÷ clientes que se identificaram.</p>' +
      '<div class="bp-verdict bp-verdict--' + v[0] + '"><span>' + (v[0] === 'ok' ? '✅' : v[0] === 'bad' ? '⚠️' : v[0] === 'warn' ? '🟡' : 'ℹ️') + '</span><span>' + esc(v[1]) + '</span></div>';
    if (d.before && d.after) {
      var b = d.before, a = d.after, dc = (a.convCheckout != null && b.convCheckout != null) ? a.convCheckout - b.convCheckout : null;
      h += '<div class="bp-vs"><div class="bp-col"><h3>Antes · 7 dias</h3><div class="bp-big">' + pct(b.convCheckout) + '</div><small>' + b.paid + ' pagos de ' + b.ident + ' clientes</small></div>' +
        '<div class="bp-col bp-col--after"><h3>Depois · ' + a.days + (a.days === 1 ? ' dia' : ' dias') + '</h3><div class="bp-big">' + pct(a.convCheckout) + (dc != null ? delta(dc, true) : '') + '</div><small>' + a.paid + ' pagos de ' + a.ident + ' clientes</small></div></div>' +
        '<div class="bp-rows"><div class="bp-row bp-row--head"><span></span><span>Antes</span><span>Depois</span><span>Diferença</span></div>' +
        row('Pix → pago', pct(b.convPix), pct(a.convPix), (a.convPix != null && b.convPix != null) ? delta(a.convPix - b.convPix, true) : '') +
        row('Pedidos pagos por dia', perDay(b) == null ? '—' : String(perDay(b)).replace('.', ','), perDay(a) == null ? '—' : String(perDay(a)).replace('.', ','), '') +
        row('Ticket médio', b.ticket ? money(b.ticket) : '—', a.ticket ? money(a.ticket) : '—', '') + '</div>';
    } else {
      h += '<div class="bp-empty"><b>Sem comparação ainda</b>Informe quando o order bump começou (em "Detalhes", no fim da página) ou espere a primeira venda dele.</div>';
    }
    h += '</div>';

    // 4) detalhes recolhidos
    h += '<details class="bp-more"><summary>Detalhes: data de início, dia a dia e gateways</summary>' +
      '<p class="bp-sub" style="margin:0 0 8px">Início do order bump: ' + (d.since ? '<b>' + fmtFull(d.since) + '</b>' + (d.auto ? ' (automático, pela primeira venda)' : '') : 'ainda não definido') + '. O painel compara os 7 dias antes dela com o período depois.</p>' +
      '<div class="r-bar" style="margin-bottom:12px"><input type="date" class="a-in" id="b-since" value="' + esc(d.since || '') + '" max="' + esc(d.today) + '"> <button class="a-btn a-btn--sm" id="b-save">Salvar data</button> <button class="a-btn a-btn--sm" id="b-today">Começou hoje</button>' +
      (d.since && !d.auto ? ' <button class="a-btn a-btn--sm" id="b-clear">Voltar para automático</button>' : '') + '</div>' +
      '<h3 style="font-size:.95rem;margin:14px 0 4px">Dia a dia (14 dias)</h3><div style="overflow-x:auto"><table><thead><tr><th>Dia</th><th>Identificaram</th><th>Pagos</th><th>Conversão</th><th>Kits Sphere pagos</th><th>Com bump</th><th>Adesão</th><th>Receita do bump</th></tr></thead><tbody>' +
      d.days.slice().reverse().map(function (r) {
        return '<tr><td>' + fmtDay(r.day) + (d.since && r.day === d.since ? ' <span class="bp-pill bp-pill--part">início</span>' : '') + '</td><td>' + r.ident + '</td><td>' + r.paid + '</td><td>' + pct(r.convCheckout) + '</td><td>' + r.sphere_paid + '</td><td>' + r.bump_orders + '</td><td>' + pct(r.adesao) + '</td><td>' + (r.bump_cents ? money(r.bump_cents) : '—') + '</td></tr>';
      }).join('') + '</tbody></table></div>';
    var GWN = { pz: 'Pixzy', bk: 'BuckPay', lg: 'Legacy', ip: 'Iron Pay', iv: 'InvictusPay', ap: 'AssetPay', au: 'Aura', fs: 'Unipay v1', up: 'Unipay v2', vp: 'Vaultic', df: 'DeFlow', ig: 'InfiniGate', pixzy: 'Pixzy', buckpay: 'BuckPay', legacy: 'Legacy', ironpay: 'Iron Pay', invictus: 'InvictusPay', assetpay: 'AssetPay', aura: 'Aura', fastsoft: 'Unipay v1', unipay: 'Unipay v2', vaultic: 'Vaultic', deflow: 'DeFlow', infinigate: 'InfiniGate' };
    if (d.gateways && d.gateways.length) {
      h += '<h3 style="font-size:.95rem;margin:14px 0 4px">Pix → pago por gateway (7 dias)</h3><p class="bp-sub" style="margin:0 0 6px">Se a conversão cair de repente, olhe aqui antes de culpar o order bump: trocar de gateway muda quantos Pix são pagos.</p><div style="overflow-x:auto"><table><thead><tr><th>Dia</th><th>Gateway</th><th>Pix gerados</th><th>Pagos</th><th>Pix → pago</th></tr></thead><tbody>' +
        d.gateways.slice().reverse().map(function (r) { return '<tr><td>' + fmtDay(r.day) + '</td><td>' + esc(GWN[r.gw] || r.gw || '—') + '</td><td>' + r.pix + '</td><td>' + r.paid + '</td><td>' + pct(r.conv) + '</td></tr>'; }).join('') + '</tbody></table></div>';
    }
    h += '</details>';

    $('#b-body').innerHTML = CSS + '<div class="bp">' + h + '</div>';

    function saveCfg() {
      var c = { checkout: $('#b-sw-checkout').checked, post: $('#b-sw-post').checked };
      post({ cfg: c }).then(function (x) { if (x && x.ok) load(true); else { alert((x && x.error) || 'Não foi possível salvar.'); load(); } }).catch(function () { alert('Falha de conexão.'); load(); });
    }
    $('#b-sw-checkout').onchange = saveCfg; $('#b-sw-post').onchange = saveCfg;
    var save = function (day) { post({ since: day }).then(function (x) { if (x && x.ok) load(); else alert((x && x.error) || 'Não foi possível salvar.'); }); };
    $('#b-save').onclick = function () { var vv = $('#b-since').value; if (vv) save(vv); };
    $('#b-today').onclick = function () { save(d.today); };
    var c = $('#b-clear'); if (c) c.onclick = function () { save(''); };
  }
  function row(label, b, a, diff) { return '<div class="bp-row"><b>' + label + '</b><span><i class="bp-lab">Antes</i>' + b + '</span><span><i class="bp-lab">Depois</i>' + a + '</span><span>' + (diff || '') + '</span></div>'; }

  function load(keepScroll) {
    var y = window.scrollY;
    if (!keepScroll) $('#b-body').innerHTML = '<p class="adm-loading">Carregando…</p>';
    get().then(function (d) { if (!d.ok) { $('#b-body').innerHTML = '<p class="adm-err">' + esc(d.error || 'Falha ao carregar') + '</p>'; return; } render(d); if (keepScroll) window.scrollTo(0, y); })
      .catch(function () { $('#b-body').innerHTML = '<p class="adm-err">Falha de conexão.</p>'; });
  }

  var SH = window.AdminShell.mount({ active: 'bump' });
  SH.setTitle('Order bump', 'A oferta, como ela está vendendo e se o checkout piorou');
  SH.body.innerHTML = '<div class="r-bar"><button class="a-btn a-btn--sm" id="b-reload">↻ Atualizar</button></div><div id="b-body"><p class="adm-loading">Carregando…</p></div>';
  $('#b-reload').onclick = function () { load(); };
  load();
})();
