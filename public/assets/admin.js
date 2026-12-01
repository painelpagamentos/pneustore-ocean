// Painel /velocidade (cliente). Os dados vêm de /velocidade/api/*, protegidos por cookie de sessão.
(function () {
  'use strict';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var app = $('#app');
  var C = window.ADM || {}, FL = C.flags || {};
  var S = { rows: [], stats: {}, steps: [], tab: 'todos', q: '', has: '', from: '', to: '', gw: '', us: '', rcpt: '', trk: '', fopen: false, view: 'visao', timer: null };

  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var money = function (c) { return 'R$ ' + ((c || 0) / 100).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.'); };
  var digits = function (v) { return String(v || '').replace(/\D+/g, ''); };
  function fmtPhone(p) { p = digits(p); if (p.length === 11) return '(' + p.slice(0, 2) + ') ' + p.slice(2, 7) + '-' + p.slice(7); if (p.length === 10) return '(' + p.slice(0, 2) + ') ' + p.slice(2, 6) + '-' + p.slice(6); return p; }
  function fmtCpf(d) { d = digits(d); return d.length === 11 ? d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4') : d; }
  function fmtDate(iso) { if (!iso) return ''; var d = new Date(iso); return d.toLocaleDateString('pt-BR') + ' ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }); }
  function ago(iso) {
    var s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
    if (s < 90) return 'agora'; if (s < 3600) return Math.round(s / 60) + ' min'; if (s < 86400) return Math.round(s / 3600) + ' h'; return Math.round(s / 86400) + ' d';
  }
  function toast(t) { var e = document.createElement('div'); e.className = 'a-toast'; e.textContent = t; document.body.appendChild(e); setTimeout(function () { e.remove(); }, 2600); }
  function copy(text, msg) {
    function done() { toast(msg || 'Copiado!'); }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, fallback); else fallback();
    function fallback() { var t = document.createElement('textarea'); t.value = text; document.body.appendChild(t); t.select(); try { document.execCommand('copy'); } catch (e) {} t.remove(); done(); }
  }
  function api(path, opt) {
    opt = opt || {};
    var init = { method: opt.body ? 'POST' : 'GET', headers: { 'x-admin': '1' }, credentials: 'same-origin' };
    if (opt.body) { init.headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(opt.body); }
    return fetch(path, init).then(function (r) { if (r.status === 401) { location.reload(); throw new Error('401'); } return r.json(); });
  }

  var CATS = {
    paid: ['Pago', 'b-paid'], pix_waiting: ['Aguardando Pix', 'b-pix_waiting'], pix_expired: ['Pix expirado', 'b-pix_expired'],
    abandoned: ['Abandonado', 'b-abandoned'], active: ['Em andamento', 'b-active'], anonymous: ['Sem dados', 'b-anonymous'],
    refunded: ['Reembolsado', 'b-refunded'], failed: ['Recusado/expirado', 'b-failed'], recovered: ['Recuperado', 'b-paid']
  };
  var badge = function (cat) { var c = CATS[cat] || [cat, '']; return '<span class="a-badge ' + c[1] + '">' + c[0] + '</span>'; };
  // gateway do pedido (pedidos antigos, sem o campo, são da Iron Pay; Pixzy = pz_, Invictus = iv_, Legacy = lg_, FastSoft = fs_)
  var GW = { ironpay: 'Iron Pay', pixzy: 'Pixzy', invictus: 'InvictusPay', legacy: 'Legacy', assetpay: 'AssetPay', buckpay: 'BuckPay', fastsoft: 'Unipay v1', unipay: 'Unipay v2', aura: 'Aura', vaultic: 'Vaultic', deflow: 'DeFlow', infinigate: 'InfiniGate' };
  var gwOf = function (r) { return r.g || (r.h ? (/^pz_/.test(r.h) ? 'pixzy' : /^iv_/.test(r.h) ? 'invictus' : /^lg_/.test(r.h) ? 'legacy' : /^ap_/.test(r.h) ? 'assetpay' : /^bk_/.test(r.h) ? 'buckpay' : /^fs_/.test(r.h) ? 'fastsoft' : /^up_/.test(r.h) ? 'unipay' : /^vp_/.test(r.h) ? 'vaultic' : /^df_/.test(r.h) ? 'deflow' : /^ig_/.test(r.h) ? 'infinigate' : /^au_/.test(r.h) ? 'aura' : 'ironpay') : ''); };
  var GW_KEYS = (C.gateways && C.gateways.length) ? C.gateways : Object.keys(GW);
  var gwTag = function (r) { var g = gwOf(r); return g ? ' <span class="a-badge b-gw">' + esc(GW[g] || g) + '</span>' : ''; };
  var stageOf = function (r) { return r.cat === 'paid' || r.cat === 'refunded' ? 'Pedido concluído' : (S.steps[r.st] || ''); };

  // ------------------------------------------------------------ lista
  var TABS = [
    ['todos', 'Todos'], ['paid', 'Pagos'], ['pix_waiting', 'Aguardando Pix'], ['pix_expired', 'Pix expirado'], ['abandoned', 'Abandonados'],
    ['receipt', 'Com comprovante'], ['recovered', 'Recuperados'], ['active', 'Em andamento'], ['anonymous', 'Sem dados'], ['other', 'Reembolso/recusado'],
    ['toship', 'A enviar'], ['transit', 'Em trânsito'], ['delivery', 'Em entrega'], ['delivered', 'Entregues']
  ];
  // Dia (no fuso do navegador) em que o registro conta: pagos no dia do pagamento (faturamento); os demais no dia em que o cliente entrou
  function dayKey(iso) {
    var d = new Date(iso); if (isNaN(d)) return '';
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  }
  // (pago sem "pago em" ainda: usa o dia em que entrou, nunca a última atividade, que muda se o cliente reacessar)
  // Quando o registro "acontece": pago = no dia do pagamento; com Pix gerado = no momento do ÚLTIMO Pix gerado (quem entrou há dias e só hoje gerou o Pix
  // aparece em Hoje, "há segundos"); os demais = quando o cliente entrou.
  function whenOf(r) { return r.cat === 'paid' ? (r.pd || r.c || r.u) : (r.h && r.pg ? r.pg : (r.c || r.u)); }
  function rowDay(r) { return dayKey(whenOf(r)); }
  function shiftDay(n) { var d = new Date(); d.setDate(d.getDate() + n); return dayKey(d.toISOString()); }
  function fmtDay(k) { var p = k.split('-'); return p[2] + '/' + p[1] + '/' + p[0]; }
  // períodos prontos: Hoje, últimos 7 dias e últimos 30 dias (o padrão é 30); o resto é "Personalizado"
  var monthStart = function () { var d = new Date(); d.setDate(1); return dayKey(d.toISOString()); };
  var PRESETS = [['Hoje', function () { return shiftDay(0); }], ['Ontem', function () { return shiftDay(-1); }, function () { return shiftDay(-1); }], ['Últimos 7 dias', function () { return shiftDay(-6); }], ['Últimos 30 dias', function () { return shiftDay(-29); }], ['Esse mês', monthStart], ['Máximo', function () { return ''; }, function () { return ''; }]];
  S.from = shiftDay(-29); S.to = shiftDay(0);
  function presetOf() {
    var to = S.to || S.from;
    for (var i = 0; i < PRESETS.length; i++) if (S.from === PRESETS[i][1]() && to === (PRESETS[i][2] || function () { return shiftDay(0); })()) return i;
    return -1;
  }
  function periodLabel() {
    if (!S.from) return 'Todo o período';
    var p = presetOf(), to = S.to || S.from;
    if (p >= 0) return PRESETS[p][0];
    return S.from === to ? fmtDay(S.from) : fmtDay(S.from) + ' a ' + fmtDay(to);
  }
  function inPeriod(r) {
    if (!S.from) return true;
    var k = rowDay(r), to = S.to || S.from;
    return !!k && k >= S.from && k <= to;
  }
  // Os cartões do topo refletem só o período escolhido
  function periodStats() {
    var rows = S.rows.filter(inPeriod), st = { paid: 0, paidValue: 0, pixWaiting: 0, pixWaitingValue: 0, pixExpired: 0, pixExpiredValue: 0, abandoned: 0, abandonedValue: 0, active: 0, anonymous: 0, receipts: 0, withData: 0 };
    rows.forEach(function (r) {
      var v = r.tt || 0;
      if (r.cat === 'paid') { st.paid++; st.paidValue += v; }
      else if (r.cat === 'pix_waiting') { st.pixWaiting++; st.pixWaitingValue += v; }
      else if (r.cat === 'pix_expired') { st.pixExpired++; st.pixExpiredValue += v; }
      else if (r.cat === 'abandoned') { st.abandoned++; st.abandonedValue += v; }
      else if (r.cat === 'active') st.active++;
      if (r.cat === 'anonymous') st.anonymous++; else st.withData++;
      if ((r.r || 0) > 0 && r.cat !== 'paid') st.receipts++;
    });
    st.conversion = st.withData ? Math.round(st.paid / st.withData * 1000) / 10 : 0;
    return st;
  }
  // Faturamento por dia (pedidos pagos), do mais recente para o mais antigo
  function dayPanel() {
    var by = {};
    S.rows.forEach(function (r) { if (r.cat !== 'paid') return; var k = rowDay(r); if (!k) return; var a = by[k] = by[k] || { n: 0, v: 0 }; a.n++; a.v += r.tt || 0; });
    var keys = Object.keys(by).sort().reverse().slice(0, 14);
    if (!keys.length) return '';
    return '<div class="a-gw"><h2>Faturamento por dia</h2><table class="a-tbl"><thead><tr><th>Dia</th><th>Pedidos pagos</th><th>Faturamento</th><th>Ticket médio</th></tr></thead><tbody>' +
      keys.map(function (k) {
        var a = by[k], on = S.from === k && (S.to || S.from) === k;
        return '<tr' + (on ? ' style="background:#f2faf6"' : '') + '><td data-l="Dia"><button class="a-btn a-btn--sm" data-day="' + k + '">' + fmtDay(k) + (k === shiftDay(0) ? ' (hoje)' : '') + '</button></td><td data-l="Pedidos pagos">' + a.n + '</td><td data-l="Faturamento"><b>' + money(a.v) + '</b></td><td data-l="Ticket médio">' + money(Math.round(a.v / a.n)) + '</td></tr>';
      }).join('') + '</tbody></table></div>';
  }
  function matchTab(r) {
    if (S.view === 'envios') return r.cat === 'paid' && (S.tab === 'todos' || stageGroup(r) === S.tab);
    switch (S.tab) {
      // Pedidos = só quem gerou o pagamento (Pix); carrinho sem Pix fica em Carrinhos abandonados
      case 'todos': return r.cat === 'paid' || r.cat === 'pix_waiting' || r.cat === 'pix_expired' || r.cat === 'refunded' || r.cat === 'failed';
      case 'receipt': return (r.r || 0) > 0;
      case 'other': return r.cat === 'refunded' || r.cat === 'failed';
      default: return r.cat === S.tab;
    }
  }
  function matchQ(r) {
    if (!S.q) return true;
    var q = S.q.toLowerCase().trim(), qd = digits(S.q);
    if (r._hay === undefined) { r._hay = [r.n, r.e, r.h, r.us, r.uc, r.tc].join(' ').toLowerCase(); r._ph = digits(r.p); } // monta uma vez por linha
    return r._hay.indexOf(q) >= 0 || (qd && r._ph.indexOf(qd) >= 0);
  }
  // ordem fixa: mais recentes primeiro pelo horário em que o cliente entrou (não muda com novas atividades)
  // filtro dos carrinhos abandonados: só quem informou o nome / só quem deixou contato (telefone ou e-mail)
  function matchHas(r) {
    if (!S.has) return true;
    if (S.has === 'nome') return !!String(r.n || '').trim();
    return digits(r.p).length >= 10 || /@/.test(String(r.e || ''));
  }
  // todos os filtros da barra (período, busca e os do painel "Filtros"); a contagem das abas ignora só a busca
  function passFilters(r, skipQ) {
    return inPeriod(r) && (skipQ || matchQ(r)) && matchHas(r) && (!S.gw || gwOf(r) === S.gw) && (!S.us || (r.us || 'direto') === S.us) && (!S.rcpt || (S.rcpt === '1' ? (r.r || 0) > 0 : !(r.r || 0))) && (!S.trk || (S.trk === '1' ? !!r.tc : !r.tc)) && (!S.cli || (S.cli === '1' ? !!r.tk : !r.tk));
  }
  function visible() { return S.rows.filter(function (r) { return matchTab(r) && passFilters(r); }).sort(function (a, b) { return String(whenOf(b)).localeCompare(String(whenOf(a))); }); }
  function count(tab) {
    var keep = S.tab; S.tab = tab; var n = S.rows.filter(function (r) { return matchTab(r) && passFilters(r, true); }).length; S.tab = keep; return n;
  }

  // Conversão por gateway: Pix gerado -> pago (respeita o filtro de período)
  function gwPanel() {
    var agg = {};
    S.rows.forEach(function (r) {
      var g = gwOf(r); if (!g || !inPeriod(r)) return;
      var a = agg[g] = agg[g] || { gen: 0, paid: 0, paidV: 0, wait: 0, exp: 0, genV: 0, fail: 0 };
      a.gen++; a.genV += r.tt || 0;
      if (r.cat === 'paid') { a.paid++; a.paidV += r.tt || 0; }
      else if (r.cat === 'pix_waiting') a.wait++;
      else if (r.cat === 'pix_expired' || r.cat === 'failed') a.exp++;
    });
    S.rows.forEach(function (r) { if (!r.gf || !inPeriod(r)) return; r.gf.split(',').forEach(function (k) { var a = agg[k] = agg[k] || { gen: 0, paid: 0, paidV: 0, wait: 0, exp: 0, genV: 0, fail: 0 }; a.fail++; }); });
    var keys = Object.keys(agg).sort(function (x, y) { return agg[y].gen - agg[x].gen; });
    if (!keys.length) return '<div class="a-gw"><h2>Conversão por gateway</h2><div class="a-empty">Ainda não há Pix gerados neste período.</div></div>';
    var rate = function (a) { return a.gen > 0 ? a.paid / a.gen * 100 : 0; };
    var best = keys.reduce(function (b, k) { return agg[k].gen >= 10 && rate(agg[k]) > (b ? rate(agg[b]) : -1) ? k : b; }, null);
    return '<div class="a-gw"><h2>Conversão por gateway</h2><table class="a-tbl"><thead><tr><th>Gateway</th><th>Pix gerados</th><th>Pagos</th><th>Conversão</th><th>Valor pago</th><th>Ticket médio</th><th>Não pagos</th><th>Aguardando</th><th>Erros (passou p/ próximo)</th></tr></thead><tbody>' +
      keys.map(function (k) {
        var a = agg[k];
        return '<tr><td data-l="Gateway"><b>' + esc(GW[k] || k) + '</b>' + (k === best ? ' <span class="a-badge b-paid">melhor</span>' : '') + '</td><td data-l="Pix gerados">' + a.gen + '</td><td data-l="Pagos">' + a.paid + '</td>' +
          '<td data-l="Conversão"><b>' + rate(a).toFixed(1).replace('.', ',') + '%</b></td><td data-l="Valor pago">' + money(a.paidV) + '</td><td data-l="Ticket médio">' + (a.paid ? money(Math.round(a.paidV / a.paid)) : '—') + '</td>' +
          '<td data-l="Não pagos">' + a.exp + '</td><td data-l="Aguardando">' + a.wait + '</td><td data-l="Erros">' + a.fail + '</td></tr>';
      }).join('') + '</tbody></table><p class="a-sub" style="margin:6px 2px 0">Conversão = pagos ÷ Pix gerados (inclui os ainda aguardando, então sobe conforme o tempo passa). O selo "melhor" só aparece com 10+ Pix no gateway; compare com volume parecido.</p></div>';
  }

  // ------------------------------------------------------------ gateways de pagamento (mesma página nas lojas)
  function settingsPage(box) {
    box.innerHTML = '<div class="adm-loading">Carregando…</div>';
    api('/velocidade/api/settings').then(function (d) {
      if (!d.ok) { box.innerHTML = '<div class="a-empty">Não foi possível abrir as configurações.</div>'; return; }
      var gws = d.gateways, label = {};
      gws.forEach(function (g) { label[g.key] = g.label; });
      var ok = function (b) { return b ? '<span class="ad-ok">configurado</span>' : '<span class="ad-no">falta configurar</span>'; };
      box.innerHTML = '<div class="a-card" style="max-width:760px"><div class="a-sec"><h3>Gateway de pagamento</h3>' +
        '<p class="a-sub" style="margin-top:0">Arraste para definir a ordem e use a chave para ativar ou desativar. O Pix é gerado no 1º gateway ativo; se ele der erro, o sistema tenta o próximo automaticamente. Gateways sem chave configurada são pulados.</p>' +
        '<ul class="ad-flow" id="ad-gw-flow">' + gws.map(function (g) {
          var on = g.enabled && g.configured;
          return '<li class="ad-flow-item' + (on ? '' : ' is-off') + '" data-gw="' + esc(g.key) + '">' +
            '<span class="ad-flow-handle" title="Arraste para mudar a ordem" aria-hidden="true">⋮⋮</span><span class="ad-flow-pos"></span>' +
            '<span class="ad-flow-name"><strong>' + esc(g.label) + '</strong>' + (g.configured ? '<small class="ad-ok">chave configurada · mín. ' + money(g.minAmount) + '</small>' : '<small class="ad-no">falta configurar a chave (será pulado)</small>') + '</span>' +
            '<span class="ad-flow-move"><button type="button" data-move="-1" aria-label="Subir">▲</button><button type="button" data-move="1" aria-label="Descer">▼</button></span>' +
            '<button type="button" class="a-btn a-btn--sm" data-gw-test="' + esc(g.key) + '" title="Gera um Pix de R$ 89,90 neste gateway para você pagar e conferir"' + (g.configured ? '' : ' disabled') + '>Testar</button>' +
            '<label class="ad-switch" title="Ativar/desativar"><input type="checkbox" data-gw-on' + (g.enabled ? ' checked' : '') + (g.configured ? '' : ' disabled') + '><span></span></label></li>';
        }).join('') + '</ul><p class="ad-flow-preview" id="ad-flow-preview"></p>' +
        '<p class="a-sub">Os Pix já gerados continuam no gateway de origem.</p>' +
        '<p>' + gws.map(function (g) { return esc(g.label) + ': ' + ok(g.configured); }).join(' · ') + '</p>' +
        '<p class="a-sub">' + esc(C.gwHelp || '') + '</p></div>' +
        '<div class="a-act"><button class="a-btn a-btn--g" id="g-save">Salvar</button></div></div>';
      setupFlow($('#ad-gw-flow', box), label, box);
      Array.prototype.forEach.call(box.querySelectorAll('[data-gw-test]'), function (b) { b.onclick = function (e) { e.stopPropagation(); testGateway(b.getAttribute('data-gw-test'), label[b.getAttribute('data-gw-test')] || b.getAttribute('data-gw-test'), b); }; });
      $('#g-save', box).onclick = function (e) {
        var rows = Array.prototype.slice.call(box.querySelectorAll('#ad-gw-flow [data-gw]'));
        var body = { mode: 'order', order: rows.map(function (li) { return li.getAttribute('data-gw'); }), gateways: {} };
        var any = false;
        gws.forEach(function (g) { var li = box.querySelector('[data-gw="' + g.key + '"]'); var on = li.querySelector('[data-gw-on]').checked; if (on && g.configured) any = true; body.gateways[g.key] = { enabled: on, weight: g.weight }; });
        if (!any) { toast('Ative pelo menos um gateway no fluxo.'); return; }
        var b = e.target; b.disabled = true;
        api('/velocidade/api/settings', { body: body }).then(function (r) {
          b.disabled = false; toast(r.ok ? 'Configuração salva. Já vale para os próximos Pix.' : (r.error || 'Não foi possível salvar'));
        }).catch(function () { b.disabled = false; });
      };
    }).catch(function () { box.innerHTML = '<div class="a-empty">Falha de conexão.</div>'; });
  }

  // Testar um gateway: faz o fluxo do checkout e gera um pedido de teste de R$ 89,90; mostra o código Pix para copiar e acompanha se foi pago
  var testTimer = null;
  function testGateway(key, label, btn) {
    var tdoc = '', tamt = '';
    if (key === 'deflow') {
      tdoc = prompt('DeFlow: o Pix precisa sair de uma conta do CPF informado.\nDigite o seu CPF (só números), de quem vai pagar o teste:', '');
      if (tdoc === null) return;
      tamt = prompt('Valor do teste em reais. A primeira transação da conta DeFlow é limitada a R$ 30.', '10');
      if (tamt === null) return;
    } else {
      tamt = prompt('Teste · ' + label + '\nQual valor você quer gerar? (em reais, de 1,00 a 6.000,00)', '89,90');
      if (tamt === null) return;
    }
    var old = btn.textContent; btn.disabled = true; btn.textContent = 'Gerando…';
    api('/velocidade/api/gateway-test', { body: { gateway: key, document: tdoc, amount: tamt } }).then(function (r) {
      btn.disabled = false; btn.textContent = old;
      var m = document.createElement('div'); m.className = 'a-modal'; m.style.cssText = 'justify-content:center;align-items:center;z-index:70';
      var close = function () { clearInterval(testTimer); m.remove(); };
      if (!r.ok) {
        m.innerHTML = '<div class="a-card" style="max-width:520px;width:92%;margin:0"><h2>Teste · ' + esc(label) + '</h2><p class="a-err" style="color:#b42318"><b>Não gerou o Pix.</b><br>' + esc(r.error || 'Falha ao falar com o gateway.') + '</p><div class="a-act"><button class="a-btn" id="gt-close">Fechar</button></div></div>';
        document.body.appendChild(m); $('#gt-close', m).onclick = close; return;
      }
      var o = r.order || {};
      m.innerHTML = '<div class="a-card" style="max-width:560px;width:92%;margin:0"><h2>Teste · ' + esc(r.label || label) + '</h2>' +
        '<p class="a-sub" style="margin-top:0">Pedido de teste <b>' + money(o.amount || 8990) + '</b> · #' + esc(String(o.hash || '').replace(/^[a-z]{2}_/, '').slice(-8).toUpperCase()) + '. Pague este Pix pelo banco para conferir se cai normalmente.</p>' +
        '<textarea id="gt-code" readonly rows="5" style="width:100%;font:12px monospace;padding:8px;border:1px solid #ccc;border-radius:8px">' + esc(o.pixCode || '') + '</textarea>' +
        '<div class="a-act" style="margin:10px 0"><button class="a-btn a-btn--g" id="gt-copy">Copiar código Pix</button><button class="a-btn" id="gt-close">Fechar</button></div>' +
        '<p id="gt-state" style="font-weight:700;margin:6px 0">Aguardando pagamento…</p>' +
        '<p class="a-sub">É um pedido de teste: não envia e-mail ao cliente nem vai para a Utmify. Se pagar, ele aparece em Pedidos como "Teste Gateway".</p></div>';
      document.body.appendChild(m);
      $('#gt-close', m).onclick = close; $('#gt-copy', m).onclick = function () { copy(o.pixCode || '', 'Código Pix copiado'); };
      var code = $('#gt-code', m); code.onfocus = function () { code.select(); };
      var n = 0;
      clearInterval(testTimer);
      testTimer = setInterval(function () {
        if (++n > 240) { clearInterval(testTimer); return; }
        fetch('/api/order/' + encodeURIComponent(o.hash), { cache: 'no-store' }).then(function (x) { return x.json(); }).then(function (d) {
          var st = d && d.order && d.order.status, el = $('#gt-state', m); if (!el) return;
          if (st === 'paid') { el.textContent = '✓ PAGO! O gateway confirmou o pagamento.'; el.style.color = '#14733f'; clearInterval(testTimer); }
        }).catch(function () {});
      }, 5000);
    }).catch(function () { btn.disabled = false; btn.textContent = old; toast('Falha de conexão'); });
  }

  // fluxo dos gateways: arrastar e soltar (mouse e dedo), setas e chave liga/desliga
  function setupFlow(list, label, box) {
    if (!list) return;
    var all = function () { return Array.prototype.slice.call(list.querySelectorAll('[data-gw]')); };
    var renumber = function () {
      var n = 0, names = [];
      all().forEach(function (li) {
        var on = li.querySelector('[data-gw-on]').checked && !li.querySelector('[data-gw-on]').disabled;
        li.classList.toggle('is-off', !on);
        li.querySelector('.ad-flow-pos').textContent = on ? (++n) + 'º' : 'off';
        if (on) names.push(label[li.getAttribute('data-gw')]);
      });
      $('#ad-flow-preview', box).innerHTML = names.length ? 'Fluxo: <strong>' + names.map(esc).join(' → ') + '</strong>' : '<span class="ad-no">Nenhum gateway ativo: ative pelo menos um.</span>';
    };
    var dragging = null;
    list.addEventListener('pointerdown', function (e) {
      var li = e.target.closest('[data-gw]');
      if (!li || e.target.closest('button, label, input') || (e.pointerType === 'mouse' && e.button !== 0)) return;
      if (e.pointerType !== 'mouse' && !e.target.closest('.ad-flow-handle')) return; // no celular, arrasta pela alça (para não travar a rolagem)
      e.preventDefault();
      dragging = li; li.classList.add('is-dragging');
      try { list.setPointerCapture(e.pointerId); } catch (x) {}
    });
    list.addEventListener('pointermove', function (e) {
      if (!dragging) return;
      e.preventDefault();
      var items = all().filter(function (x) { return x !== dragging; }), before = null;
      for (var i = 0; i < items.length; i++) { var r = items[i].getBoundingClientRect(); if (e.clientY < r.top + r.height / 2) { before = items[i]; break; } }
      if (before) { if (dragging.nextSibling !== before) list.insertBefore(dragging, before); } else if (list.lastElementChild !== dragging) list.appendChild(dragging);
      renumber();
    });
    var drop = function () { if (!dragging) return; dragging.classList.remove('is-dragging'); dragging = null; renumber(); };
    list.addEventListener('pointerup', drop); list.addEventListener('pointercancel', drop);
    list.addEventListener('click', function (e) {
      var b = e.target.closest('[data-move]'); if (!b) return;
      var li = b.closest('[data-gw]'), dir = Number(b.getAttribute('data-move'));
      if (dir < 0 && li.previousElementSibling) list.insertBefore(li, li.previousElementSibling);
      if (dir > 0 && li.nextElementSibling) list.insertBefore(li.nextElementSibling, li);
      renumber();
    });
    list.addEventListener('change', renumber);
    renumber();
  }

  // ------------------------------------------------------------ páginas do painel
  var SH = null;
  var CONFIG_VIEWS = ['entrega', 'atendimento', 'emails', 'sistema'];
  var VIEWS = {
    visao: { title: 'Visão geral', sub: 'Resumo do período: vendas, Pix, carrinhos e logística' },
    pedidos: { title: 'Pedidos', sub: 'Clientes que geraram o pagamento (Pix)', tabs: ['todos', 'paid', 'pix_waiting', 'pix_expired', 'other'] },
    abandonados: { title: 'Carrinhos abandonados', sub: 'Clientes que não chegaram a gerar o pagamento', tabs: ['abandoned', 'active', 'anonymous', 'recovered'] },
    envios: { title: 'Envios', sub: 'Pedidos pagos e a etapa da entrega de cada um', tabs: ['todos', 'toship', 'transit', 'delivery', 'delivered'] },
    entrega: { title: 'Formas de entrega', sub: 'Opções, preços e prazos mostrados no checkout' },
    gateways: { title: 'Pagamentos', sub: 'Gateways Pix e a ordem de tentativa' },
    atendimento: { title: 'WhatsApp', sub: 'Números do rodízio de atendimento e da recuperação de carrinhos' },
    emails: { title: 'E-mails', sub: 'Mensagens automáticas para o cliente (Resend)' },
    sistema: { title: 'Sistema e dados', sub: 'Gravação das visitas, armazenamento e migração de dados' }
  };
  var tabLabel = function (k) { return (TABS.filter(function (t) { return t[0] === k; })[0] || [k, k])[1]; };
  function viewFromHash() {
    var h = location.hash.slice(1);
    if (h === 'config') h = 'sistema'; // endereço antigo
    return VIEWS[h] ? h : 'visao';
  }
  function go(view, tab) {
    if (tab === 'receipt') { S.rcpt = '1'; tab = 'todos'; }
    if (tab) S.tab = tab;
    if (location.hash.slice(1) === view) render(); else location.hash = view;
  }

  // período: um seletor só (em vez de uma fileira de botões) + datas quando for personalizado
  function periodBar() {
    var p = presetOf(), custom = p < 0 || S.showCustom;
    return '<label class="a-fld"><span>Período</span><select class="a-sel" id="a-period">' +
      PRESETS.map(function (q, k) { return '<option value="' + k + '"' + (p === k && !S.showCustom ? ' selected' : '') + '>' + q[0] + '</option>'; }).join('') +
      '<option value="custom"' + (custom ? ' selected' : '') + '>Personalizado…</option></select></label>' +
      (custom ? '<label class="a-fld"><span>De</span><input type="date" class="a-sel" id="a-from" value="' + esc(S.from) + '"></label><label class="a-fld"><span>Até</span><input type="date" class="a-sel" id="a-to" value="' + esc(S.to) + '"></label>' : '');
  }
  function bindPeriod() {
    var ps = $('#a-period');
    if (ps) ps.onchange = function () {
      if (ps.value === 'custom') { S.showCustom = true; render(); return; }
      S.showCustom = false; var pr = PRESETS[+ps.value]; S.from = pr[1](); S.to = (pr[2] || function () { return shiftDay(0); })(); render();
    };
    Array.prototype.forEach.call(SH.body.querySelectorAll('[data-day]'), function (b) { b.onclick = function () { S.showCustom = false; S.from = S.to = b.dataset.day; render(); }; });
    var f = $('#a-from'), t = $('#a-to');
    if (f) f.onchange = function (e) { S.from = e.target.value || shiftDay(-29); if (S.to && S.to < S.from) S.to = S.from; render(); };
    if (t) t.onchange = function (e) { S.to = e.target.value || shiftDay(0); if (S.to < S.from) S.from = S.to; render(); };
  }

  // ------------------------------------------------------------ filtros (um só lugar: botão "Filtros" com painel, e etiquetas dos filtros ativos)
  var FILTER_KEYS = ['gw', 'us', 'rcpt', 'has', 'trk', 'cli'];
  function originOptions() {
    var seen = {}; S.rows.forEach(function (r) { var k = r.us || 'direto'; seen[k] = (seen[k] || 0) + 1; });
    return Object.keys(seen).sort(function (a, b) { return seen[b] - seen[a]; }).slice(0, 20).map(function (k) { return [k, k]; });
  }
  function gatewayOptions() {
    return Object.keys(GW).filter(function (k) { return S.rows.some(function (r) { return gwOf(r) === k; }); }).map(function (k) { return [k, GW[k]]; });
  }
  // [chave do estado, rótulo, opções] de cada filtro que faz sentido na página
  function filterDefs(view) {
    var d = [];
    if (view === 'pedidos') d.push(['gw', 'Gateway', gatewayOptions()], ['rcpt', 'Comprovante', [['1', 'Com comprovante'], ['0', 'Sem comprovante']]]);
    if (view === 'pedidos' || view === 'abandonados') d.push(['us', 'Origem', originOptions()]);
    if (view === 'abandonados') d.push(['has', 'Contato', [['nome', 'Informou o nome'], ['contato', 'Deixou telefone ou e-mail']]]);
    if (view === 'envios') d.push(['gw', 'Gateway', gatewayOptions()], ['trk', 'Rastreio', [['1', 'Com código'], ['0', 'Sem código']]], ['cli', 'Cliente rastreou?', [['1', 'Já rastreou'], ['0', 'Nunca rastreou']]]);
    return d.filter(function (x) { return x[2].length; });
  }
  function toolbar(V) {
    var defs = filterDefs(S.view), act = defs.filter(function (x) { return S[x[0]]; });
    var label = function (x) { var o = x[2].filter(function (y) { return y[0] === S[x[0]]; })[0]; return o ? o[1] : S[x[0]]; };
    var ph = S.view === 'envios' ? 'Buscar por cliente, e-mail, telefone, nº do pedido ou código de rastreio' : 'Buscar por nome, telefone, e-mail ou nº do pedido';
    return '<div class="a-tb"><div class="a-tb__row"><input class="a-search" id="a-q" placeholder="' + ph + '" value="' + esc(S.q) + '">' + periodBar() +
      (defs.length ? '<button type="button" class="a-btn' + (S.fopen || act.length ? ' a-btn--on' : '') + '" id="a-fbtn">Filtros' + (act.length ? ' <i class="a-cnt">' + act.length + '</i>' : '') + '</button>' : '') + '</div>' +
      (defs.length && S.fopen ? '<div class="a-fpanel" id="a-fpanel">' + defs.map(function (x) {
        return '<label class="a-fld"><span>' + x[1] + '</span><select class="a-sel" data-f="' + x[0] + '"><option value="">Todos</option>' + x[2].map(function (o) { return '<option value="' + esc(o[0]) + '"' + (S[x[0]] === o[0] ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('') + '</select></label>';
      }).join('') + '</div>' : '') +
      (act.length ? '<div class="a-chips">' + act.map(function (x) { return '<button type="button" class="a-chip2" data-fx="' + x[0] + '" title="Remover filtro">' + x[1] + ': <b>' + esc(label(x)) + '</b> ✕</button>'; }).join('') + '<button type="button" class="a-link" id="a-fclear">Limpar filtros</button></div>' : '') +
      '<div class="a-tabs">' + V.tabs.map(function (k) { return '<button class="a-tab' + (S.tab === k ? ' on' : '') + '" data-tab="' + k + '">' + tabLabel(k) + '<i>' + count(k) + '</i></button>'; }).join('') + '</div></div>';
  }
  function bindToolbar(box) {
    Array.prototype.forEach.call(box.querySelectorAll('[data-tab]'), function (b) { b.onclick = function () { S.tab = b.dataset.tab; render(); }; });
    var qt, q = $('#a-q', box); if (q) q.oninput = function (e) { S.q = e.target.value; clearTimeout(qt); qt = setTimeout(function () { list(); }, 250); };
    var fb = $('#a-fbtn', box); if (fb) fb.onclick = function () { S.fopen = !S.fopen; render(); };
    Array.prototype.forEach.call(box.querySelectorAll('[data-f]'), function (s) { s.onchange = function () { S[s.dataset.f] = s.value; render(); }; });
    Array.prototype.forEach.call(box.querySelectorAll('[data-fx]'), function (b) { b.onclick = function () { S[b.dataset.fx] = ''; render(); }; });
    var fc = $('#a-fclear', box); if (fc) fc.onclick = function () { FILTER_KEYS.forEach(function (k) { S[k] = ''; }); render(); };
    bindPeriod();
  }
  // cada página mostra só as ações do seu assunto
  function topActions(view) {
    var refresh = '<button class="a-btn" id="a-refresh">↻ <span>Atualizar</span></button>';
    if (view === 'pedidos') return refresh + '<button class="a-btn" id="a-check">Verificar Pix pendentes</button><a class="a-btn" id="a-export" href="/velocidade/api/export/pedidos.csv" download>⬇ Exportar pedidos pagos</a>';
    if (view === 'envios') return refresh + '<button class="a-btn" id="a-ship-all">Avançar etapas dos pagos</button>';
    if (view === 'visao' || view === 'abandonados') return refresh;
    return '';
  }
  function bindTop() {
    var r = $('#a-refresh');
    if (r) r.onclick = function () {
      if (r.disabled) return;
      var t = r.querySelector('span'), old = t.textContent; r.disabled = true; t.textContent = 'Atualizando…';
      var n0 = (S.rows || []).length;
      load(true, true).then(function (ok) {
        var b = $('#a-refresh'); if (b) { b.disabled = false; var tt = b.querySelector('span'); if (tt) tt.textContent = 'Atualizar'; }
        if (ok) { var n1 = (S.rows || []).length, h = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }); toast('Atualizado às ' + h + (n1 > n0 ? ' · ' + (n1 - n0) + ' novo(s)' : ' · sem novidades')); }
        else toast('Não foi possível atualizar. Tente de novo.');
      });
    };
    var sa = $('#a-ship-all');
    if (sa) sa.onclick = function (e) {
      var b = e.target; if (b.disabled) return;
      if (!confirm('Avançar UMA etapa de envio em todos os pedidos pagos que ainda não foram entregues (até 80 por vez)? O cliente passa a ver a nova etapa em /rastreio.')) return;
      b.disabled = true; b.textContent = 'Avançando…';
      api('/velocidade/api/ship/advance', { body: { limit: 80 } }).then(function (r) {
        b.disabled = false; b.textContent = 'Avançar etapas dos pagos';
        if (!r.ok) { toast(r.error || 'Não foi possível avançar'); return; }
        toast(r.advanced + ' pedido(s) avançaram de etapa' + (r.skipped ? ' · ' + r.skipped + ' sem mudança (entregues)' : '') + (r.errors ? ' · ' + r.errors + ' erro(s)' : '')); load(true);
      }).catch(function () { b.disabled = false; b.textContent = 'Avançar etapas dos pagos'; toast('Falha de conexão'); });
    };
    var c = $('#a-check');
    if (c) c.onclick = function (e) {
      var b = e.target; if (b.disabled) return; b.disabled = true;
      // confere TODOS os Pix pendentes do período selecionado (hoje, 7 dias, mês, máximo...), em lotes de 25
      var hs = (S.rows || []).filter(function (r) { return r.s === 'pix' && r.h && inPeriod(r); }).map(function (r) { return r.h; });
      var total = hs.length, done = 0, paid = 0;
      if (!total) { b.disabled = false; b.textContent = 'Verificar Pix pendentes'; toast('Nenhum Pix pendente em ' + periodLabel()); return; }
      b.textContent = 'Verificando… 0/' + total;
      var step = function () {
        if (!hs.length) return Promise.resolve();
        var lot = hs.splice(0, 25);
        return api('/velocidade/api/refresh', { body: { hashes: lot } }).then(function (d) { done += lot.length; paid += (d && d.paid) || 0; b.textContent = 'Verificando… ' + done + '/' + total; return step(); });
      };
      step().then(function () { toast(done + ' Pix verificados em ' + periodLabel() + ' · ' + paid + ' pago(s)'); }, function () { toast((done ? done + ' verificados antes do erro. ' : '') + 'Não foi possível concluir.'); })
        .then(function () { b.disabled = false; b.textContent = 'Verificar Pix pendentes'; load(true); });
    };
  }

  function render() {
    if (!SH) SH = window.AdminShell.mount({ active: S.view });
    S.view = viewFromHash();
    var V = VIEWS[S.view];
    if (V.tabs && V.tabs.indexOf(S.tab) < 0) S.tab = V.tabs[0];
    SH.setActive(S.view);
    SH.setTitle(V.title, V.sub);
    // filtros que não existem nesta página não valem nela
    var okk = filterDefs(S.view).map(function (x) { return x[0]; });
    FILTER_KEYS.forEach(function (k) { if (okk.indexOf(k) < 0) S[k] = ''; });
    var isList = !!V.tabs;
    SH.setActions(topActions(S.view));
    bindTop();
    navBadge();
    // o aviso da migração do banco antigo aparece só em "Sistema e dados" (o menu mostra um ! enquanto estiver pendente)
    SH.body.innerHTML = S.view === 'sistema' ? ((FL.kvMigration ? migBanner() : '') + (S.legacy ? migrateBanner() : '')) : '';
    var mg = $('#a-migrate'); if (mg) mg.onclick = function () { runMigration(mg); };
    var box = document.createElement('div'); SH.body.appendChild(box);
    if (S.view === 'visao') renderOverview(box);
    else if (isList) renderList(box, V);
    else if (S.view === 'gateways') {
      var parts = ['gw'].concat(FL.import ? ['im'] : []).map(function () { var d = document.createElement('div'); box.appendChild(d); return d; });
      settingsPage(parts[0]);
      if (FL.import) renderImport(parts[1]);
    } else if (CONFIG_VIEWS.indexOf(S.view) >= 0) renderConfig(box, S.view);
  }

  document.addEventListener('adm:live', function (e) { var a = document.getElementById('a-livecount'), b = document.getElementById('a-liveck'); if (a) a.textContent = e.detail.n; if (b) b.textContent = e.detail.ck; });
  function renderOverview(box) {
    var st = periodStats(), sh = { toship: 0, transit: 0, delivery: 0, delivered: 0 };
    S.rows.forEach(function (r) { if (r.cat === 'paid' && inPeriod(r)) sh[stageGroup(r)]++; });
    var grp = function (title, link, cards) { return '<section class="a-sect a-sect--' + title.split(' ')[0].toLowerCase() + '"><div class="a-sect__h"><h2>' + title + '</h2>' + (link ? '<button type="button" class="a-link" data-go="' + link[0] + '">' + link[1] + ' →</button>' : '') + '</div><div class="a-stats">' + cards + '</div></section>'; };
    var lv = window.AdminLive || { n: 0, ck: 0 };
    box.innerHTML = '<div class="a-livecard"><span class="a-livedot"></span><b class="n" id="a-livecount">' + lv.n + '</b><span class="t"><b>pessoa(s) no site agora</b><small><span id="a-liveck">' + lv.ck + '</span> no checkout · atualiza sozinho</small></span><a href="/velocidade/gravacoes">Ver ao vivo →</a></div>' +
      '<div class="a-tb"><div class="a-tb__row">' + periodBar() + '</div></div>' +
      '<div class="a-card"><div class="a-card__head"><h2>Faturamento · ' + esc(periodLabel()) + '</h2></div><div class="a-revenue"><b>' + money(st.paidValue) + '</b>' +
      '<span class="a-sub">' + st.paid + ' pedido(s) pago(s)' + (st.paid ? ' · ticket médio ' + money(Math.round(st.paidValue / st.paid)) : '') + ' · contado no dia do pagamento</span></div></div>' +
      '<div class="a-sects">' + grp('Vendas', ['pedidos', 'Ver pedidos'],
        stat('Pagos', st.paid, money(st.paidValue), 'a-stat--g', 'paid') + stat('Conversão', st.conversion + '%', 'pagos / com dados', '', 'todos')) +
      grp('Pagamento Pix', ['pedidos', 'Ver pedidos'],
        stat('Aguardando Pix', st.pixWaiting, money(st.pixWaitingValue), 'a-stat--y', 'pix_waiting') +
        stat('Pix expirado', st.pixExpired, money(st.pixExpiredValue) + ' a recuperar', 'a-stat--r', 'pix_expired') +
        stat('Com comprovante', st.receipts, 'ainda não pagos', 'a-stat--b', 'receipt')) +
      grp('Carrinhos', ['abandonados', 'Ver carrinhos'],
        stat('Abandonados', st.abandoned, money(st.abandonedValue) + ' a recuperar', 'a-stat--r', 'abandoned') + stat('Em andamento', st.active, 'ainda navegando', '', 'active')) +
      grp('Logística (pedidos pagos no período)', ['envios', 'Ver envios'],
        stat('A enviar', sh.toship, 'confirmados, em separação ou embalados', 'a-stat--y', 'toship') + stat('Em trânsito', sh.transit, 'enviados ou a caminho', 'a-stat--b', 'transit') +
        stat('Em entrega', sh.delivery, 'na região do cliente', '', 'delivery') + stat('Entregues', sh.delivered, 'concluídos', 'a-stat--g', 'delivered')) +
      '</div>' + dayPanel() + gwPanel();
    bindPeriod();
    // cada cartão leva à página certa, já na aba do assunto
    var TARGET = { paid: 'pedidos', pix_waiting: 'pedidos', pix_expired: 'pedidos', abandoned: 'abandonados', receipt: 'pedidos', active: 'abandonados', todos: 'pedidos', toship: 'envios', transit: 'envios', delivery: 'envios', delivered: 'envios' };
    Array.prototype.forEach.call(box.querySelectorAll('[data-stat]'), function (b) { b.onclick = function () { go(TARGET[b.dataset.stat] || 'pedidos', b.dataset.stat); }; });
    Array.prototype.forEach.call(box.querySelectorAll('[data-go]'), function (b) { b.onclick = function () { go(b.dataset.go); }; });
  }

  // ------------------------------------------------------------ link de pedido (para mandar no WhatsApp)
  var LK = { name: '', amount: '', gw: 'auto', out: null, links: null }; // a tela recarrega a cada minuto: guarda o que foi digitado e o último link
  function linkCard(box) {
    var card = document.createElement('div'); card.className = 'a-card'; card.style.maxWidth = '760px';
    card.innerHTML = '<h2>Gerar link de pedido</h2>' +
      '<p class="a-sub" style="margin:0 0 12px">Informe o produto, o valor e o gateway. O sistema cria um link do checkout (com a logo da loja e frete grátis) para você mandar ao cliente no WhatsApp. O cliente abre, preenche os dados e paga o Pix.</p>' +
      '<div class="a-act" style="gap:8px;flex-wrap:wrap;margin-bottom:10px"><input class="a-sel" id="lk-name" placeholder="Nome do produto (ex.: Árvore Abeto 1,80 m)" style="flex:2;min-width:240px" maxlength="80">' +
        '<input class="a-sel" id="lk-amount" placeholder="Valor (R$)" inputmode="decimal" style="width:130px">' +
        '<select class="a-sel" id="lk-gw" title="Gateway"><option value="auto">Gateway: automático (esteira)</option></select>' +
        '<button class="a-btn a-btn--g" id="lk-go" type="button">Gerar link</button></div>' +
      '<div id="lk-out" hidden style="margin:6px 0 14px;padding:12px;border:1px solid #cfe6d8;background:#f2faf6;border-radius:10px"></div>' +
      '<div id="lk-list"></div>';
    box.insertBefore(card, box.firstChild);
    fold(card, 'links', 'Para mandar no WhatsApp');
    var gwNames = { ironpay: 'Iron Pay', pixzy: 'Pixzy', invictus: 'InvictusPay', legacy: 'Legacy', assetpay: 'AssetPay', buckpay: 'BuckPay', fastsoft: 'Unipay v1', unipay: 'Unipay v2', aura: 'Aura', vaultic: 'Vaultic', deflow: 'DeFlow', infinigate: 'InfiniGate' };
    api('/velocidade/api/settings').then(function (d) {
      if (!d.ok) return;
      d.gateways.filter(function (g) { return g.configured; }).forEach(function (g) { $('#lk-gw', card).insertAdjacentHTML('beforeend', '<option value="' + esc(g.key) + '">Só ' + esc(g.label) + '</option>'); });
      $('#lk-gw', card).value = LK.gw;
    }).catch(function () {});
    $('#lk-name', card).value = LK.name; $('#lk-amount', card).value = LK.amount;
    $('#lk-name', card).oninput = function (e) { LK.name = e.target.value; };
    $('#lk-amount', card).oninput = function (e) { LK.amount = e.target.value; };
    $('#lk-gw', card).onchange = function (e) { LK.gw = e.target.value; };
    var wa = function (url, name) { return 'https://wa.me/?text=' + encodeURIComponent('Olá! Segue o link para finalizar o seu pedido (' + name + '): ' + url); };
    function showOut(l) {
      LK.out = l;
      var url = location.origin + '/checkout?link=' + l.id, out = $('#lk-out', card);
      out.hidden = false;
      out.innerHTML = '<div style="font-weight:700;margin-bottom:6px">Link pronto: ' + esc(l.name) + ' · ' + money(l.amount) + '</div>' +
        '<div class="a-act" style="gap:8px;flex-wrap:wrap"><input class="a-sel" readonly value="' + esc(url) + '" style="flex:1;min-width:260px" onfocus="this.select()">' +
        '<button class="a-btn a-btn--g" type="button" id="lk-copy">Copiar link</button><a class="a-btn" target="_blank" rel="noopener" href="' + wa(url, l.name).replace(/"/g, '&quot;') + '">Mandar no WhatsApp</a></div>';
      $('#lk-copy', out).onclick = function () { copy(url, 'Link copiado'); };
    }
    function drawList(links) {
      LK.links = links;
      var box2 = $('#lk-list', card);
      if (!links || !links.length) { box2.innerHTML = ''; return; }
      box2.innerHTML = '<div class="a-sub" style="margin-bottom:6px">Links recentes</div>' + links.slice(0, 10).map(function (l) {
        var url = location.origin + '/checkout?link=' + l.id;
        return '<div class="a-act" style="gap:8px;align-items:center;margin-bottom:6px;flex-wrap:wrap"><span style="flex:1;min-width:200px"><b>' + esc(l.name) + '</b> · ' + money(l.amount) + ' · <span class="a-sub">' + esc(l.gateway === 'auto' ? 'automático' : (gwNames[l.gateway] || l.gateway)) + ' · ' + fmtDate(l.createdAt) + '</span></span>' +
          (l.paidAt ? '<span class="a-badge b-paid">Pago</span>' : '<span class="a-badge b-active">Aberto</span>') +
          '<button class="a-btn a-btn--sm" type="button" data-lk-copy="' + esc(url) + '">Copiar</button><a class="a-btn a-btn--sm" target="_blank" rel="noopener" href="' + wa(url, l.name).replace(/"/g, '&quot;') + '">WhatsApp</a>' +
          '<button class="a-btn a-btn--sm" type="button" data-lk-del="' + esc(l.id) + '" title="Apagar o link">✕</button></div>';
      }).join('');
    }
    $('#lk-list', card).addEventListener('click', function (e) {
      var c = e.target.closest('[data-lk-copy]'), x = e.target.closest('[data-lk-del]');
      if (c) copy(c.getAttribute('data-lk-copy'), 'Link copiado');
      if (x && confirm('Apagar este link? Quem já recebeu não conseguirá mais abrir.')) api('/velocidade/api/links', { body: { remove: x.getAttribute('data-lk-del') } }).then(function (r) { drawList(r.links); }).catch(function () {});
    });
    $('#lk-go', card).onclick = function () {
      var b = this; b.disabled = true;
      api('/velocidade/api/links', { body: { name: $('#lk-name', card).value, amount: $('#lk-amount', card).value, gateway: $('#lk-gw', card).value } }).then(function (r) {
        b.disabled = false;
        if (!r.ok) { toast(r.error || 'Não foi possível gerar o link'); return; }
        showOut(r.link); drawList(r.links); $('#lk-name', card).value = LK.name = ''; $('#lk-amount', card).value = LK.amount = '';
        var d = card.querySelector('details'); if (d) d.open = true;
      }).catch(function () { b.disabled = false; toast('Falha de conexão'); });
    };
    if (LK.out) showOut(LK.out);
    if (LK.links) drawList(LK.links);
    api('/velocidade/api/links').then(function (r) { if (r.ok) drawList(r.links); }).catch(function () {});
  }

  function renderList(box, V) {
    box.innerHTML = toolbar(V) + '<div id="a-list"></div>';
    bindToolbar(box);
    if (S.view === 'pedidos' && !box.querySelector('.a-card--fold')) { linkCard(box); var lc = box.querySelector('.a-card'); if (lc) lc.classList.add('a-card--fold'); }
    list();
  }

  // menu "⋯" com as ações menos usadas de cada linha (mantém a linha limpa)
  function moreMenu(r, phone) {
    var it = [];
    if (phone) it.push('<button type="button" data-cp="' + phone + '">Copiar WhatsApp</button>');
    if (phone && r.cat !== 'paid') it.push('<button type="button" data-cpl="' + r.sid + '">Copiar link do WhatsApp</button>');
    if (S.view !== 'abandonados' && (r.cat === 'abandoned' || r.cat === 'active')) it.push('<button type="button" data-ok="' + r.sid + '">Marcar como recuperado</button>');
    if (!it.length) return '';
    return '<details class="a-menu"><summary class="a-btn a-btn--sm" title="Mais ações" aria-label="Mais ações">⋯</summary><div class="a-menu__list">' + it.join('') + '</div></details>';
  }

  // menu "⋯": abre e fecha ao tocar no botão (controle explícito, sem depender do <details> nativo, que no celular às vezes não fechava);
  // fecha também ao tocar fora ou ao escolher uma ação
  document.addEventListener('click', function (e) {
    var t = e.target && e.target.closest ? e.target : null; if (!t) return;
    var sm = t.closest('.a-menu > summary');
    var abertos = document.querySelectorAll('details.a-menu[open]');
    if (sm) {
      e.preventDefault();
      var d = sm.parentNode, era = d.open;
      Array.prototype.forEach.call(abertos, function (x) { x.open = false; });
      d.open = !era;
      return;
    }
    var dentro = t.closest('.a-menu__list');
    Array.prototype.forEach.call(abertos, function (x) { if (!dentro || !x.contains(t) || t.closest('button')) x.open = false; });
  });
  var refOf = function (h) { return String(h || '').replace(/^[a-z]{2}_/, '').slice(-8).toUpperCase(); };

  // Pedidos e Carrinhos abandonados (mesma tabela, colunas de acordo com o assunto)
  function orderRows(rows) {
    var ab = S.view === 'abandonados';
    return '<div class="a-tblwrap"><table class="a-tbl"><thead><tr><th>Quando</th><th>Cliente</th><th>Situação</th><th>' + (ab ? 'Onde parou' : 'Pedido') + '</th>' + '' + '<th>Total</th><th>Origem</th>' + '<th>Ações</th></tr></thead><tbody>' +
      rows.map(function (r) {
        var phone = digits(r.p), g = gwOf(r), when = whenOf(r);
        return '<tr><td data-l="Quando"><b>' + ago(when) + '</b><div class="a-sub">' + fmtDate(when) + '</div></td>' +
          '<td data-l="Cliente"><div class="a-name">' + esc(r.n || 'Sem nome') + '</div>' + (phone ? '<div class="a-sub">' + esc(fmtPhone(phone)) + '</div>' : '') + (r.e ? '<div class="a-sub">' + esc(r.e) + '</div>' : '') + '</td>' +
          '<td data-l="Situação">' + badge(r.cat) + pixCopyTag(r) + ((r.r || 0) > 0 ? '<div class="a-sub">com comprovante</div>' : '') + '</td>' +
          (ab ? '<td data-l="Onde parou">' + esc(stageOf(r)) + '</td>'
              : '<td data-l="Pedido">' + (r.h ? '<b>#' + esc(refOf(r.h)) + '</b>' + (g ? '<div class="a-sub">' + esc(GW[g] || g) + '</div>' : '') : '<span class="a-sub">—</span>') + '</td>') +
          '<td data-l="Total"><b>' + (r.tt ? money(r.tt) : '—') + '</b><div class="a-sub">' + (r.k || 0) + ' item(ns)</div></td>' +
          ('<td data-l="Origem">' + esc(r.us || 'direto') + '<div class="a-sub">' + esc(r.d || '') + '</div></td>') +
          '<td data-l="Ações"><div class="a-act"><button class="a-btn a-btn--sm" data-open="' + r.sid + '">Ver pedido</button>' +
          ((r.r || 0) > 0 ? '<button class="a-btn a-btn--sm a-btn--p" data-open="' + r.sid + '" data-rcfocus="1" title="Abrir o pedido direto no comprovante">Comprovante</button>' : '') +
          (phone && r.cat !== 'paid' ? '<button class="a-btn a-btn--sm a-btn--g" data-rec="' + r.sid + '">Recuperar</button>' : '') +
          (ab && (r.cat === 'abandoned' || r.cat === 'active') ? '<button class="a-btn a-btn--sm" data-ok="' + r.sid + '" title="Marcar como recuperado sem abrir o pedido">✓ Recuperado</button>' : '') +
          moreMenu(r, phone) + '</div></td></tr>';
      }).join('') + '</tbody></table></div>';
  }

  // Envios: pedidos pagos e em que etapa da entrega estão
  function shipRows(rows) {
    return '<div class="a-tblwrap"><table class="a-tbl"><thead><tr><th>Pago em</th><th>Cliente</th><th>Destino</th><th>Etapa</th><th>Rastreio</th><th>Cliente rastreou?</th><th>Atualizado</th><th>Ações</th></tr></thead><tbody>' +
      rows.map(function (r) {
        var id = shipStageOf({ shipStage: r.ss, trackCode: r.tc }), idx = shipIdx(id), g = stageGroup(r), when = r.pd || r.c || r.u;
        return '<tr><td data-l="Pago em"><b>' + ago(when) + '</b><div class="a-sub">' + fmtDate(when) + '</div></td>' +
          '<td data-l="Cliente"><div class="a-name">' + esc(r.n || 'Sem nome') + '</div><div class="a-sub">' + (r.h ? 'Pedido #' + esc(refOf(r.h)) : '') + '</div></td>' +
          '<td data-l="Destino">' + (r.ct ? esc(r.ct) + (r.uf ? '/' + esc(r.uf) : '') : '<span class="a-sub">—</span>') + (r.sn ? '<div class="a-sub">' + esc(r.sn) + '</div>' : '') + '</td>' +
          '<td data-l="Etapa"><span class="a-st a-st--' + g + '">' + esc(SHIP_ST[idx][1]) + '</span><div class="a-prog" title="Etapa ' + (idx + 1) + ' de ' + SHIP_ST.length + '"><i style="width:' + Math.round((idx + 1) / SHIP_ST.length * 100) + '%"></i></div></td>' +
          '<td data-l="Rastreio">' + (r.tc ? '<span class="a-copy" data-cp-code="' + esc(r.tc) + '" title="Copiar código">' + esc(r.tc) + '</span>' : '<span class="a-sub">—</span>') + '</td>' +
          '<td data-l="Cliente rastreou?">' + (r.tk ? '<span class="a-st a-st--delivered">Já rastreou</span><div class="a-sub">' + ago(r.tk) + ((r.tn || 0) > 1 ? ' · ' + r.tn + ' vezes' : '') + '</div>' : '<span class="a-st a-st--toship">Nunca rastreou</span>') + '</td>' +
          '<td data-l="Atualizado">' + (r.sa ? '<b>' + ago(r.sa) + '</b><div class="a-sub">' + fmtDate(r.sa) + '</div>' : '<span class="a-sub">—</span>') + '</td>' +
          '<td data-l="Ações"><div class="a-act"><button class="a-btn a-btn--sm a-btn--p" data-ship-open="' + r.sid + '">Gerenciar envio</button>' +
          (idx < SHIP_ST.length - 1 ? '<button class="a-btn a-btn--sm" data-ship-next="' + r.sid + '" title="Avançar para: ' + esc(SHIP_ST[idx + 1][1]) + '">Avançar ▸</button>' : '') +
          '<button class="a-btn a-btn--sm" data-open="' + r.sid + '">Ver pedido</button></div></td></tr>';
      }).join('') + '</tbody></table></div>';
  }

  var PAGE = 100;
  function list(more) {
    var all = visible(), box = $('#a-list');
    if (!all.length) { box.innerHTML = '<div class="a-empty">' + (S.view === 'envios' ? 'Nenhum envio neste filtro.' : 'Nada por aqui ainda.') + '</div>'; return; }
    if (!more) S.shown = PAGE; else S.shown = (S.shown || PAGE) + PAGE;
    var rows = all.slice(0, S.shown);
    box.innerHTML = (S.view === 'envios' ? shipRows(rows) : orderRows(rows)) +
      '<div class="a-sub" style="text-align:center;margin:12px 0">Mostrando ' + rows.length + ' de ' + all.length + (all.length > rows.length ? ' · <button class="a-btn a-btn--sm" id="a-more">Mostrar mais ' + Math.min(PAGE, all.length - rows.length) + '</button>' : '') + '</div>';
    var mb = $('#a-more', box); if (mb) mb.onclick = function () { list(true); };
    Array.prototype.forEach.call(box.querySelectorAll('[data-open]'), function (b) { b.onclick = function () { S.focusRc = !!b.dataset.rcfocus; openLead(b.dataset.open); }; });
    Array.prototype.forEach.call(box.querySelectorAll('[data-rec]'), function (b) { b.onclick = function () { openLead(b.dataset.rec, true); }; });
    Array.prototype.forEach.call(box.querySelectorAll('[data-ship-open]'), function (b) { b.onclick = function () { openShip(b.dataset.shipOpen); }; });
    Array.prototype.forEach.call(box.querySelectorAll('[data-cp-code]'), function (b) { b.onclick = function () { copy(b.dataset.cpCode, 'Código copiado'); }; });
    // avançar uma etapa direto da lista
    Array.prototype.forEach.call(box.querySelectorAll('[data-ship-next]'), function (b) {
      b.onclick = function () {
        b.disabled = true;
        api('/velocidade/api/lead/' + b.dataset.shipNext + '/ship', { body: { next: true } }).then(function (r) {
          if (!r.ok) { b.disabled = false; toast(r.error || 'Não foi possível avançar'); return; }
          toast('Etapa: ' + r.label); load(true);
        }).catch(function () { b.disabled = false; toast('Falha de conexão'); });
      };
    });
    // marca como recuperado direto da lista (mesmo efeito do botão dentro do pedido)
    Array.prototype.forEach.call(box.querySelectorAll('[data-ok]'), function (b) {
      b.onclick = function () {
        b.disabled = true; b.textContent = 'Marcando…';
        api('/velocidade/api/lead/' + b.dataset.ok + '/event', { body: { k: 'recovered' } }).then(function (r) {
          if (!r.ok) { b.disabled = false; b.textContent = 'Marcar recuperado'; toast('Não foi possível marcar'); return; }
          toast('Marcado como recuperado'); load(true);
        }).catch(function () { b.disabled = false; b.textContent = 'Marcar recuperado'; toast('Falha de conexão'); });
      };
    });
    Array.prototype.forEach.call(box.querySelectorAll('[data-cp]'), function (b) { b.onclick = function () { copy('55' + b.dataset.cp, 'Número copiado: +55 ' + fmtPhone(b.dataset.cp)); }; });
    // link wa.me com a mensagem de recuperação pronta (busca os dados do cliente para montar o texto)
    Array.prototype.forEach.call(box.querySelectorAll('[data-cpl]'), function (b) {
      b.onclick = function () {
        b.disabled = true;
        api('/velocidade/api/lead/' + b.dataset.cpl).then(function (d) {
          if (!d.ok) { toast('Cliente não encontrado'); return; }
          copy(waLinkFor(d), 'Link do WhatsApp copiado com a mensagem pronta');
        }).catch(function () { toast('Não foi possível montar o link'); }).then(function () { b.disabled = false; });
      };
    });
  }

  // importar pedidos direto do gateway (lojas com D1)
  function renderImport(box) {
    var m = box;
    m.innerHTML = '<div class="a-card" style="max-width:760px"><h2>Importar pedidos do gateway</h2>' +
      '<div class="a-sec"><h3>Importar automaticamente</h3><p class="a-sub" style="margin:0 0 10px">Busca no Iron Pay e na InvictusPay os pedidos recentes que não estão aqui e cria a ficha de cada um com o que o gateway informa (cliente, itens, valor, situação). Não traz as UTMs nem a etapa em que o cliente parou. Pedidos que já estão no painel são ignorados.</p>' +
      '<div class="a-act"><select class="a-sel" id="i-days"><option value="3">Últimos 3 dias</option><option value="7" selected>Últimos 7 dias</option><option value="15">Últimos 15 dias</option><option value="30">Últimos 30 dias</option></select><button class="a-btn a-btn--g" id="i-auto">Importar</button></div></div>' +
      '<div class="a-sec"><h3>Importar por ID (Pixzy e outros)</h3><p class="a-sub" style="margin:0 0 10px">A Pixzy não tem listagem na API. Cole os IDs das transações (um por linha) copiados do painel do gateway: UUID = Pixzy, código de 26 letras/números = InvictusPay, código curto = Iron Pay.</p>' +
      '<textarea class="a-msg" id="i-ids" placeholder="019c7547-0433-7363-b8d8-704680370307"></textarea><div class="a-act" style="margin-top:8px"><button class="a-btn a-btn--g" id="i-byid">Importar estes IDs</button></div></div>' +
      '<div class="a-sec" id="i-out" hidden></div></div>';
    function run(body, btn) {
      var out = $('#i-out', m); btn.disabled = true; var t = btn.textContent; btn.textContent = 'Importando…'; out.hidden = true;
      api('/velocidade/api/import', { body: body }).then(function (r) {
        btn.disabled = false; btn.textContent = t;
        if (r.kvError) { out.innerHTML = '<h3>Não foi possível importar</h3><p style="color:#b42318"><b>O banco de dados (D1) recusou gravar.</b> Nada foi importado. Tente de novo em instantes; se persistir, veja os logs do Worker no Cloudflare.</p>'; out.hidden = false; return; }
        var h = '<h3>Resultado</h3><p><b>' + r.imported + '</b> pedido(s) importado(s) · ' + r.skipped + ' já estavam no painel' + (r.pending ? ' · <b>' + r.pending + ' ainda faltam</b> (clique de novo; cada clique importa um lote; repita até zerar)' : '') + '.</p>';
        if (r.unsupported && r.unsupported.length) h += '<p class="a-sub">Sem listagem automática: ' + esc(r.unsupported.join(', ')) + ' (use "Importar por ID").</p>';
        if (r.errors && r.errors.length) h += '<p class="a-sub" style="color:#b42318">' + r.errors.map(esc).join('<br>') + '</p>';
        out.innerHTML = h; out.hidden = false; if (r.imported) load(true);
      }).catch(function () { btn.disabled = false; btn.textContent = t; toast('Falhou. Tente de novo.'); });
    }
    $('#i-auto', m).onclick = function (e) { run({ days: $('#i-days', m).value }, e.target); };
    $('#i-byid', m).onclick = function (e) {
      var ids = $('#i-ids', m).value.split(/[\s,;]+/).filter(Boolean);
      if (!ids.length) { toast('Cole pelo menos um ID'); return; }
      run({ ids: ids }, e.target);
    };
  }


  // ------------------------------------------------------------ rodízio de WhatsApp (esteira: cada cliente novo vai para o próximo número da lista)
  function waCard(box) {
    api('/velocidade/api/whatsapp').then(function (d) {
      if (!d.ok) return;
      var card = document.createElement('div'); card.className = 'a-card'; card.style.maxWidth = '760px';
      // Máscara do WhatsApp: +55 (DD) 99999-9999 (celular) ou +55 (DD) 9999-9999 (fixo). Aceita colar com +55, espaços, parênteses ou traço;
      // o +55 já vem fixo, então o cliente só digita DDD e número.
      var maskWa = function (v) {
        var raw = String(v || '').trim(), d = raw.replace(/\D/g, '');
        if (raw.charAt(0) === '+') d = d.replace(/^55/, ''); else if (d.length > 11 && d.slice(0, 2) === '55') d = d.slice(2);
        d = d.slice(0, 11); if (!d) return '';
        if (d.length <= 2) return '+55 (' + d;
        var rest = d.slice(2), cut = d.length > 10 ? 5 : 4;
        return '+55 (' + d.slice(0, 2) + ') ' + (rest.length > cut ? rest.slice(0, cut) + '-' + rest.slice(cut) : rest);
      };
      var fmt = function (p) { p = String(p || ''); return p.length >= 12 ? maskWa('+' + p) : maskWa(p); };
      function rowHtml(n) {
        return '<li class="ad-flow-item wa-row" data-wa="' + esc(n.id || '') + '">' +
          '<span class="ad-flow-handle" title="Arraste para mudar a ordem" aria-hidden="true">⋮⋮</span><span class="ad-flow-pos"></span>' +
          '<span class="ad-flow-name" style="display:flex;gap:8px;flex-wrap:wrap;flex:1;align-items:center"><input class="a-sel wa-phone" placeholder="+55 (31) 99999-9999" value="' + esc(n.phone ? fmt(n.phone) : '') + '" style="flex:1;min-width:230px;font-variant-numeric:tabular-nums" inputmode="tel" autocomplete="off" maxlength="20" aria-label="WhatsApp">' +
          (n.id ? '<small class="a-sub">hoje ' + (n.today || 0) + ' · total ' + (n.total || 0) + '</small>' : '') + '</span>' +
          '<span class="ad-flow-move"><button type="button" data-move="-1" aria-label="Subir">▲</button><button type="button" data-move="1" aria-label="Descer">▼</button></span>' +
          '<label class="ad-switch" title="Ligar/desligar"><input type="checkbox" data-wa-on' + (n.enabled !== false ? ' checked' : '') + '><span></span></label>' +
          '<button class="a-btn a-btn--sm wa-del" type="button" title="Remover">✕</button></li>';
      }
      card.innerHTML = '<h2>WhatsApp (rodízio de atendimento)</h2>' +
        '<p class="a-sub" style="margin-top:0">Arraste para definir a ordem e use a chave para ligar ou desligar. Cada cliente novo vai para o próximo número ligado da fila (1º, 2º, 3º… e volta ao 1º) e continua nele nas próximas visitas. Vale para todo o site: botão flutuante, rodapé, produtos, checkout e obrigado.</p>' +
        '<ul class="ad-flow" id="wa-list">' + d.numbers.map(rowHtml).join('') + '</ul><p class="ad-flow-preview" id="wa-preview"></p>' +
        '<div class="a-act"><button class="a-btn" id="wa-add" type="button">+ Adicionar número</button><button class="a-btn a-btn--g" id="wa-save" type="button">Salvar</button></div>';
      var on = d.numbers.filter(function (n) { return n.enabled; }).length;
      place(box, 'cfg-wa', card, 'wa', on + (on === 1 ? ' número ligado' : ' números ligados'));
      var list = $('#wa-list', card), prev = $('#wa-preview', card);
      var all = function () { return Array.prototype.slice.call(list.querySelectorAll('.wa-row')); };
      function renumber() {
        var n = 0, names = [];
        all().forEach(function (li) {
          var o = li.querySelector('[data-wa-on]').checked; li.classList.toggle('is-off', !o);
          li.querySelector('.ad-flow-pos').textContent = o ? (++n) + 'º' : 'off';
          if (o) names.push(li.querySelector('.wa-phone').value.trim() || '(sem número)');
        });
        prev.innerHTML = names.length ? 'Esteira: <strong>' + names.map(esc).join(' → ') + ' → (volta ao 1º)</strong>' : '<span class="ad-no">Nenhum número ligado: ligue pelo menos um.</span>';
      }
      var dragging = null;
      list.addEventListener('pointerdown', function (e) {
        var li = e.target.closest('.wa-row');
        if (!li || e.target.closest('button, label, input') || (e.pointerType === 'mouse' && e.button !== 0)) return;
        if (e.pointerType !== 'mouse' && !e.target.closest('.ad-flow-handle')) return;
        e.preventDefault(); dragging = li; li.classList.add('is-dragging'); try { list.setPointerCapture(e.pointerId); } catch (x) {}
      });
      list.addEventListener('pointermove', function (e) {
        if (!dragging) return; e.preventDefault();
        var items = all().filter(function (x) { return x !== dragging; }), before = null;
        for (var i = 0; i < items.length; i++) { var r = items[i].getBoundingClientRect(); if (e.clientY < r.top + r.height / 2) { before = items[i]; break; } }
        if (before) { if (dragging.nextSibling !== before) list.insertBefore(dragging, before); } else if (list.lastElementChild !== dragging) list.appendChild(dragging);
        renumber();
      });
      var drop = function () { if (!dragging) return; dragging.classList.remove('is-dragging'); dragging = null; renumber(); };
      list.addEventListener('pointerup', drop); list.addEventListener('pointercancel', drop);
      list.addEventListener('click', function (e) {
        var mv = e.target.closest('[data-move]'), del = e.target.closest('.wa-del');
        if (mv) {
          var li = mv.closest('.wa-row'), dir = Number(mv.getAttribute('data-move'));
          if (dir < 0 && li.previousElementSibling) list.insertBefore(li, li.previousElementSibling);
          if (dir > 0 && li.nextElementSibling) list.insertBefore(li.nextElementSibling, li);
          renumber();
        } else if (del) { if (all().length > 1) { del.closest('.wa-row').remove(); renumber(); } else toast('Deixe pelo menos um número.'); }
      });
      list.addEventListener('change', renumber);
      list.addEventListener('input', function (e) {
        var t = e.target;
        if (t && t.classList && t.classList.contains('wa-phone')) { var m = maskWa(t.value); if (t.value !== m) t.value = m; }
        renumber();
      });
      $('#wa-add', card).onclick = function () { list.insertAdjacentHTML('beforeend', rowHtml({ enabled: true })); renumber(); var l = all().pop(); if (l) l.querySelector('.wa-phone').focus(); };
      $('#wa-save', card).onclick = function () {
        var numbers = all().map(function (r, i) { return { id: r.getAttribute('data-wa') || '', label: String(i + 1), phone: r.querySelector('.wa-phone').value, enabled: r.querySelector('[data-wa-on]').checked }; })
          .filter(function (n) { return n.phone.trim(); }); // linha em branco é ignorada
        api('/velocidade/api/whatsapp', { body: { numbers: numbers } }).then(function (r) {
          if (r.ok) { toast('WhatsApp salvo. Já vale para os próximos clientes.'); waCard(box); } else toast(r.error || 'Não foi possível salvar');
        }).catch(function () { toast('Falha de conexão'); });
      };
      renumber();
    }).catch(function () {});
  }

  // ------------------------------------------------------------ e-mails (Resend)
  // Seções da tela de Configurações: cada cartão vira uma seção que abre e fecha, com um resumo do estado na linha do título
  function foldKey(k) { return 'adm_fold_' + k; }
  function fold(card, key, chip) {
    var h2 = card.querySelector('h2'); if (!h2) return card;
    var det = document.createElement('details'); det.className = 'a-fold'; det.dataset.key = key;
    var sum = document.createElement('summary'); sum.innerHTML = '<b>' + h2.innerHTML + '</b><span class="a-chip">' + (chip || '') + '</span>';
    h2.remove();
    while (card.firstChild) det.appendChild(card.firstChild);
    det.insertBefore(sum, det.firstChild);
    try { det.open = localStorage.getItem(foldKey(key)) === '1'; } catch (e) {}
    det.addEventListener('toggle', function () { try { localStorage.setItem(foldKey(key), det.open ? '1' : '0'); } catch (e) {} });
    card.appendChild(det); return card;
  }
  function place(box, slot, card, key, chip) {
    var el = box.querySelector('#' + slot); if (!el) return;
    el.innerHTML = ''; card.classList.add('a-card--fold'); el.appendChild(fold(card, key, chip));
    var dd = el.querySelector('details'); if (dd) dd.open = true; // cada seção tem a sua página: já abre aberta
  }

  function mailCard(box) {
    api('/velocidade/api/mail').then(function (d) {
      if (!d.ok) return;
      var card = document.createElement('div'); card.className = 'a-card'; card.style.maxWidth = '760px';
      var types = Object.keys(d.typeLabels).map(function (k) { return '<label style="display:flex;gap:8px;align-items:center;margin:6px 0"><input type="checkbox" data-mt="' + k + '"' + (d.types[k] ? ' checked' : '') + '> ' + esc(d.typeLabels[k]) + '</label>'; }).join('');
      var dl = d.delays || [60, 1440, 4320];
      card.innerHTML = '<h2>E-mails (Resend)</h2>' +
        '<p class="a-sub" style="margin:-6px 0 12px">Pix no e-mail, recuperação de carrinho, pagamento confirmado e rastreio. Fica desligado até você cadastrar a chave, testar e ligar.</p>' +
        '<div class="a-banner" style="margin:0 0 12px"><div><b>' + (d.hasKey ? 'Chave cadastrada ' + esc(d.keyHint) + (d.keySource === 'env' ? ' (variável do Cloudflare)' : '') : 'Chave do Resend ainda não cadastrada') + '</b></div></div>' +
        (d.keySource === 'env' ? '' : '<div class="a-act" style="margin-bottom:10px"><input class="a-sel" id="m-key" type="password" autocomplete="off" placeholder="' + (d.hasKey ? 'Colar nova chave (re_…) para trocar' : 'Colar a chave do Resend (re_…)') + '" style="flex:1;min-width:240px"></div>') +
        '<div class="a-act" style="margin-bottom:10px"><input class="a-sel" id="m-from" placeholder="Pneustore &lt;pedidos@seudominio.com&gt;" value="' + esc(d.from) + '" style="flex:2;min-width:260px"><input class="a-sel" id="m-reply" placeholder="E-mail para respostas" value="' + esc(d.replyTo) + '" style="flex:1;min-width:200px"></div>' +
        '<p class="a-sub">O domínio do remetente precisa estar verificado no Resend (registros DNS SPF e DKIM).</p>' +
        '<div style="margin:10px 0">' + types + '</div>' +
        '<div class="a-act" style="margin-bottom:10px"><label>Carrinho abandonado: e-mails após <input class="a-sel" id="m-d1" type="number" min="5" style="width:80px" value="' + dl[0] + '"> , <input class="a-sel" id="m-d2" type="number" min="5" style="width:80px" value="' + (dl[1] || '') + '"> e <input class="a-sel" id="m-d3" type="number" min="5" style="width:80px" value="' + (dl[2] || '') + '"> minutos parado</label>' +
        '<label>Lembrete do Pix após <input class="a-sel" id="m-rem" type="number" min="5" max="55" style="width:70px" value="' + d.reminderMin + '"> min</label></div>' +
        '<label style="display:flex;gap:8px;align-items:center;margin:12px 0;font-weight:600"><input type="checkbox" id="m-on"' + (d.on ? ' checked' : '') + '> Envio automático ligado</label>' +
        '<div class="a-sec" style="margin:14px 0"><b>Aviso de rastreio para quem já comprou</b><p class="a-sub" style="margin:4px 0 8px">Envia um e-mail a cada cliente que já pagou, explicando como acompanhar o pedido no nosso site, em /rastreio (com o CPF da compra). Cada cliente recebe uma vez só.</p><button class="a-btn" id="m-bulk">Enviar aviso de rastreio a todos que pagaram</button> <span class="a-sub" id="m-bulk-out"></span></div>' +
        '<div class="a-act"><button class="a-btn a-btn--g" id="m-save">Salvar</button><select class="a-sel" id="m-type">' + [['pix', 'Pix gerado'], ['pix_reminder', 'Lembrete do Pix'], ['abandoned_1', 'Carrinho 1'], ['abandoned_2', 'Carrinho 2'], ['abandoned_3', 'Carrinho 3'], ['paid', 'Pagamento confirmado'], ['shipped', 'Rastreio']].map(function (t) { return '<option value="' + t[0] + '">' + t[1] + '</option>'; }).join('') + '</select><input class="a-sel" id="m-to" placeholder="Seu e-mail para teste" style="flex:1;min-width:200px"><button class="a-btn" id="m-test">Enviar e-mail de teste</button></div>';
      place(box, 'cfg-mail', card, 'mail', d.on ? 'Envio ligado' : 'Desligado');
      $('#m-save', card).onclick = function () {
        var types2 = {}; Array.prototype.forEach.call(card.querySelectorAll('[data-mt]'), function (c) { types2[c.dataset.mt] = c.checked; });
        var body = { on: $('#m-on', card).checked, from: $('#m-from', card).value, replyTo: $('#m-reply', card).value, types: types2,
          delays: [$('#m-d1', card).value, $('#m-d2', card).value, $('#m-d3', card).value].filter(function (x) { return x; }).map(Number), reminderMin: Number($('#m-rem', card).value) || 20 };
        var key = $('#m-key', card); if (key && key.value.trim()) body.apiKey = key.value.trim();
        api('/velocidade/api/mail', { body: body }).then(function (r) { toast(r.ok ? 'E-mails salvos' : (r.error || 'Não foi possível salvar')); if (r.ok) { card.remove(); mailCard(box); } }).catch(function () {});
      };
      $('#m-bulk', card).onclick = function () {
        var b = this, out = $('#m-bulk-out', card);
        b.disabled = true; out.textContent = 'Contando…';
        api('/velocidade/api/mail/bulk-tracking', { body: { dryRun: true } }).then(function (c) {
          if (!c.ok) { b.disabled = false; out.textContent = ''; toast(c.error || 'Falhou'); return; }
          if (!c.pending) { b.disabled = false; out.textContent = 'Todos já receberam.'; return; }
          if (!confirm('Enviar o aviso de rastreio para ' + c.pending + ' cliente(s) que já pagaram?')) { b.disabled = false; out.textContent = ''; return; }
          var sent = 0, failed = 0;
          (function next() {
            api('/velocidade/api/mail/bulk-tracking', { body: { limit: 20 } }).then(function (r) {
              if (!r.ok) { b.disabled = false; out.textContent = r.error || 'Falhou'; return; }
              sent += r.sent || 0; failed += r.failed || 0;
              out.textContent = 'Enviados: ' + sent + (failed ? ' · com erro: ' + failed : '') + (r.remaining ? ' · faltam ' + r.remaining : '');
              if (r.remaining && (r.sent || r.skipped)) next(); else { b.disabled = false; toast(failed ? 'Terminou com ' + failed + ' erro(s). Veja o histórico do pedido.' : 'Aviso enviado.'); }
            }).catch(function () { b.disabled = false; out.textContent = 'Falha de conexão. Pode clicar de novo: quem já recebeu não recebe outra vez.'; });
          })();
        }).catch(function () { b.disabled = false; out.textContent = ''; });
      };
      $('#m-test', card).onclick = function () {
        var b = this; b.disabled = true;
        api('/velocidade/api/mail/test', { body: { to: $('#m-to', card).value, type: $('#m-type', card).value } }).then(function (r) { b.disabled = false; toast(r.ok ? 'E-mail de teste enviado. Confira a caixa de entrada (e o spam).' : (r.error || 'Falhou')); }).catch(function () { b.disabled = false; toast('Falha de conexão'); });
      };
    }).catch(function () {});
  }

  // ------------------------------------------------------------ entrega, gravação e uso (mesma página nas lojas)
  function renderConfig(box, which) {
    which = which || 'sistema';
    box.innerHTML = '<div class="adm-loading">Carregando…</div>';
    api('/velocidade/api/config').then(function (d) {
      if (!d.ok) { box.innerHTML = '<div class="a-empty">Não foi possível carregar.</div>'; return; }
      var u = d.usage || {}, mb = function (x) { return Math.round((x || 0) / 1048576); };
      var pct = u.dbBytes && u.dbLimit ? Math.min(100, Math.round(u.dbBytes / u.dbLimit * 100)) : null;
      var rc = d.rec || {}, rs = d.recStats || {};
      var shipRow = function (x) {
        return '<div class="a-act" data-ship="' + esc(x.key || '') + '" style="margin-bottom:8px"><input class="a-sel" data-k="name" placeholder="Nome" value="' + esc(x.name) + '" style="flex:2;min-width:180px"><input class="a-sel" data-k="price" placeholder="Preço" value="' + esc(String(x.price || 0).replace('.', ',')) + '" style="width:100px"><input class="a-sel" data-k="days" placeholder="Prazo" value="' + esc(x.days || '') + '" style="flex:1;min-width:140px"><button class="a-btn" data-remove-ship>Remover</button></div>';
      };
      var ship = (d.shipping || []).map(shipRow).join('');
      var recChip = (rc.mode === 'off' ? 'Desligada' : (rc.mode === 'checkout' ? 'Só checkout' : 'Todas as páginas')) + ' · ' + (rc.days || 3) + (rc.days === 1 ? ' dia' : ' dias') + (pct == null ? '' : ' · banco ' + (u.dbBytes >= 1073741824 ? (u.dbBytes / 1073741824).toFixed(1).replace('.', ',') + ' GB' : mb(u.dbBytes) + ' MB'));
      var shipHtml =
        '<div id="cfg-ship"><div class="a-card" style="max-width:760px"><h2>Formas de entrega</h2><p class="a-sub" style="margin:0 0 12px">Nome, preço (R$) e prazo de cada forma de entrega mostrada no checkout. Preço 0 = grátis. Vale na hora.</p>' +
          '<div id="c-ships">' + ship + '</div>' +
          '<div class="a-act"><button class="a-btn" id="c-ship-add">+ Adicionar</button><button class="a-btn a-btn--g" id="c-ship-save">Salvar entrega</button></div></div></div>';
      var recHtml =
        '<div id="cfg-rec"><div class="a-card" style="max-width:760px"><h2>Gravação das visitas e armazenamento</h2>' +
          (rc.envOff ? '<p class="a-sub">A gravação está desligada pela variável REC_DISABLED no Cloudflare.</p>' : '') +
          '<div class="a-act" style="margin-bottom:10px"><label>Gravar <select class="a-sel" id="c-mode">' +
            [['all', 'Todas as páginas do site'], ['checkout', 'Só carrinho e checkout'], ['off', 'Desligada']].map(function (m) { return '<option value="' + m[0] + '"' + (rc.mode === m[0] ? ' selected' : '') + '>' + m[1] + '</option>'; }).join('') + '</select></label>' +
          '<label>Guardar por <input class="a-sel" id="c-days" type="number" min="1" max="30" style="width:80px" value="' + (rc.days || 3) + '"> dias</label></div>' +
          '<p class="a-sub" style="margin:0 0 10px">' + (rs.sessions || 0) + ' gravação(ões) guardada(s), ' + ((rs.bytes || 0) / 1048576).toFixed(1).replace('.', ',') + ' MB. O CPF e os campos digitados aparecem mascarados.</p>' +
          (pct == null ? '<p class="a-sub">Tamanho do banco indisponível.</p>' : '<p style="margin:0 0 4px">Banco de dados (D1): <b>' + mb(u.dbBytes) + ' MB de ' + mb(u.dbLimit) + ' MB</b> (' + pct + '%)</p><div class="u-bar" style="margin-bottom:12px"><span style="width:' + pct + '%;background:' + (pct > 90 ? '#b42318' : pct > 70 ? '#c99016' : '#1f7a52') + '"></span></div>') +
          '<div class="a-act"><button class="a-btn a-btn--g" id="c-save">Salvar</button><button class="a-btn" id="c-purge" style="color:#b42318">Apagar todas as gravações</button></div></div>' +
        '<div class="a-card a-cardpad" id="c-blk" style="max-width:760px;margin-top:14px"><h2>IPs bloqueados</h2><p class="a-sub" style="margin:0 0 10px">Quem usa um IP bloqueado não consegue gerar Pix nem usar o checkout. Para bloquear um cliente, abra o cadastro dele e clique em "Bloquear IP".</p>' +
          '<div class="a-act" style="margin-bottom:10px"><input class="a-sel" id="c-blk-ip" placeholder="Digite um IP (ex.: 177.10.20.30)" style="flex:1;min-width:200px"><button class="a-btn" id="c-blk-add">Bloquear</button></div><div id="c-blk-list"><span class="a-sub">Carregando…</span></div></div></div>';
      // cada página mostra só o seu assunto (o resto fica escondido, sem recarregar nada)
      var vis = function (h, k) { return which === k ? h : '<div hidden>' + h + '</div>'; };
      box.innerHTML = vis(shipHtml, 'entrega') + (which === 'atendimento' ? '<div id="cfg-wa"></div>' : '') + (which === 'emails' ? '<div id="cfg-mail"></div>' : '') + vis(recHtml, 'sistema');
      var shipCard = box.querySelector('#cfg-ship .a-card'), recCard = box.querySelector('#cfg-rec .a-card');
      var nShip = (d.shipping || []).length; if (shipCard) shipCard.classList.add('a-cardpad'); if (recCard) recCard.classList.add('a-cardpad');
      if (which === 'emails') mailCard(box);
      if (which === 'atendimento') waCard(box);
      $('#c-ship-add', box).onclick = function () { if ($('#c-ships', box).children.length >= 6) { toast('No máximo 6 formas de entrega'); return; } $('#c-ships', box).insertAdjacentHTML('beforeend', shipRow({ key: '', name: '', price: 0, days: '' })); };
      $('#c-ships', box).addEventListener('click', function (e) { var b = e.target.closest('[data-remove-ship]'); if (b) b.parentNode.remove(); });
      $('#c-ship-save', box).onclick = function () {
        var rows = Array.prototype.map.call(box.querySelectorAll('[data-ship]'), function (r) { return { key: r.dataset.ship, name: $('[data-k=name]', r).value, price: $('[data-k=price]', r).value, days: $('[data-k=days]', r).value }; });
        api('/velocidade/api/config', { body: { shipping: rows } }).then(function (r) { toast(r.ok ? 'Entrega salva. Já vale no checkout.' : (r.error || 'Não foi possível salvar')); if (r.ok) renderConfig(box); }).catch(function () {});
      };
      $('#c-save', box).onclick = function () {
        api('/velocidade/api/config', { body: { recMode: $('#c-mode', box).value, recDays: Number($('#c-days', box).value) || 3 } }).then(function (r) { toast(r.ok ? 'Configurações salvas' : 'Não foi possível salvar'); }).catch(function () {});
      };
      var blkLoad = function () {
        api('/velocidade/api/block-ip').then(function (r) {
          var l = r.list || [], el = $('#c-blk-list', box); if (!el) return;
          el.innerHTML = l.length ? l.map(function (x) { return '<div class="a-act" style="margin-bottom:6px;justify-content:space-between"><span><b>' + esc(x.ip) + '</b> <span class="a-sub">' + esc(x.note || '') + '</span></span><button class="a-btn a-btn--sm" data-unblk="' + esc(x.ip) + '">Desbloquear</button></div>'; }).join('') : '<span class="a-sub">Nenhum IP bloqueado.</span>';
        }).catch(function () {});
      };
      if (which === 'sistema') {
        blkLoad();
        $('#c-blk-add', box).onclick = function () { var v = $('#c-blk-ip', box).value.trim(); if (!v) return; api('/velocidade/api/block-ip', { body: { ip: v, action: 'add', note: 'manual' } }).then(function (r) { if (r.ok) { $('#c-blk-ip', box).value = ''; toast('IP bloqueado'); blkLoad(); } else toast(r.error || 'IP inválido'); }).catch(function () {}); };
        $('#c-blk-list', box).addEventListener('click', function (e) { var b = e.target.closest('[data-unblk]'); if (b) api('/velocidade/api/block-ip', { body: { ip: b.getAttribute('data-unblk'), action: 'remove' } }).then(function () { toast('IP desbloqueado'); blkLoad(); }).catch(function () {}); });
      }
      $('#c-purge', box).onclick = function () {
        if (!confirm('Apagar todas as gravações das visitas? Os pedidos não são afetados.')) return;
        (function step() { // apaga em lotes (de uma vez sobrecarrega o banco); repete até acabar
          api('/velocidade/api/config', { body: { purgeRecordings: true } }).then(function (r) {
            if (r && r.purgeLeft) { toast('Apagando gravações…'); setTimeout(step, 4000); } else { toast('Gravações apagadas'); renderConfig(box); }
          }).catch(function () { toast('Falhou; clique de novo para continuar'); });
        })();
      };
    }).catch(function () { box.innerHTML = '<div class="a-empty">Falha de conexão.</div>'; });
  }


  function stat(label, n, sub, cls, tab) { return '<button class="a-stat ' + (cls || '') + '" data-stat="' + tab + '"><small>' + label + '</small><b>' + n + '</b><span>' + sub + '</span></button>'; }

  // Mostra se o cliente tocou em "Copiar código Pix". Pix gerados antes do recurso existir (PIX_COPY_SINCE) não dizem "não copiou", porque não havia como saber.
  var PIX_COPY_SINCE = '2026-10-26T12:39:31Z';
  function pixCopyTag(r) {
    if (r.pc) return '<div class="a-sub" style="color:#0a7a43;font-weight:600">✓ Copiou o Pix' + (r.pcn > 1 ? ' (' + r.pcn + 'x)' : '') + '</div>';
    if (r.h && r.cat !== 'paid' && r.pg && r.pg > PIX_COPY_SINCE) return '<div class="a-sub" style="color:#b42318">✗ Não copiou o Pix</div>';
    return '';
  }

  // Comprovantes ficam no D1 em base64; o navegador monta o arquivo (o servidor não decodifica)
  function receiptBlob(key) {
    return api('/velocidade/api/receipt/' + encodeURIComponent(key)).then(function (r) {
      if (!r.ok) throw new Error('nf');
      var bin = atob(r.b64), u = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
      return new Blob([u], { type: r.type || 'application/octet-stream' });
    });
  }
  function wireReceipts(m) {
    Array.prototype.forEach.call(m.querySelectorAll('[data-open-rc]'), function (b) {
      b.onclick = function () {
        var w = window.open('', '_blank'); b.disabled = true;
        receiptBlob(b.getAttribute('data-open-rc')).then(function (blob) { b.disabled = false; var url = URL.createObjectURL(blob); if (w) w.location = url; else window.location = url; })
          .catch(function () { b.disabled = false; if (w) w.close(); toast('Não foi possível abrir o comprovante'); });
      };
    });
    Array.prototype.forEach.call(m.querySelectorAll('.a-rci[data-img="1"][data-small="1"]'), function (box) {
      receiptBlob(box.getAttribute('data-rc')).then(function (blob) { var im = new Image(); im.src = URL.createObjectURL(blob); im.alt = 'comprovante'; box.querySelector('.a-rcpv').appendChild(im); }).catch(function () {});
    });
  }

  // ------------------------------------------------------------ migração do KV antigo para o D1
  function migrateBanner() {
    return S.legacy ? '<div class="a-banner" id="a-mig"><div><b>Há dados no sistema antigo (KV) que ainda não foram copiados para o novo banco.</b><div class="a-sub">Clientes, pedidos e comprovantes antigos só aparecem aqui depois da cópia. Nada é apagado do KV.</div></div><button class="a-btn a-btn--g" id="a-migrate">Migrar dados agora</button></div>' : '';
  }
  function runMigration(btn) {
    var out = $('#a-mig .a-sub'); function say(t) { out.textContent = t; }
    btn.disabled = true; var tot = { leads: 0, kv: 0, rc: 0 };
    function loop(phase, cursor, i) {
      return api('/velocidade/api/migrate', { body: { phase: phase, cursor: cursor, i: i } }).then(function (r) {
        if (!r.ok) throw new Error(r.error || 'falhou');
        if (phase === 'leads') { tot.leads += r.n; say('Copiando clientes… ' + tot.leads); return r.cursor ? loop('leads', r.cursor) : loop('kv', undefined, 0); }
        if (phase === 'kv') { tot.kv += r.n; say('Copiando pedidos e configurações… ' + tot.kv); return r.done ? loop('receipts') : loop('kv', r.cursor, r.i); }
        if (phase === 'receipts') {
          return r.items.reduce(function (p, it) { return p.then(function () { return moveReceipt(it).then(function (n) { tot.rc += n; say('Copiando comprovantes… ' + tot.rc); }); }); }, Promise.resolve())
            .then(function () { return r.cursor ? loop('receipts', r.cursor) : api('/velocidade/api/migrate', { body: { phase: 'done' } }); });
        }
      });
    }
    function moveReceipt(it) {
      return api('/velocidade/api/migrate/receipt', { body: { key: it.key, check: true } }).then(function (c) {
        if (c.have) return 0;
        return fetch('/velocidade/file/' + encodeURIComponent(it.key), { credentials: 'same-origin' }).then(function (f) { return f.ok ? f.blob() : null; }).then(function (blob) {
          if (!blob) return 0;
          return new Promise(function (res) { var fr = new FileReader(); fr.onload = function () { res(String(fr.result).replace(/^data:[^,]*,/, '')); }; fr.readAsDataURL(blob); }).then(function (b64) {
            var CH = 700000, total = Math.max(1, Math.ceil(b64.length / CH)), p = Promise.resolve();
            for (var s = 0; s < total; s++) (function (s) { p = p.then(function () { return api('/velocidade/api/migrate/receipt', { body: { key: it.key, meta: it.meta, seq: s, total: total, b64: b64.slice(s * CH, (s + 1) * CH) } }); }); })(s);
            return p.then(function () { return 1; });
          });
        });
      });
    }
    loop('leads').then(function () { say('Pronto! Dados copiados: ' + tot.leads + ' clientes, ' + tot.kv + ' registros e ' + tot.rc + ' comprovantes.'); S.legacy = false; setTimeout(function () { load(true); }, 1200); })
      .catch(function (e) { btn.disabled = false; say('Erro na migração: ' + e.message + '. Clique de novo para continuar de onde parou.'); });
  }

  // ------------------------------------------------------------ detalhe
  function kv(rows) { return '<dl class="a-kv">' + rows.filter(function (x) { return x[1]; }).map(function (x) { return '<dt>' + x[0] + '</dt><dd>' + x[1] + '</dd>'; }).join('') + '</dl>'; }
  var cp = function (v, label) { return v ? '<span class="a-copy" data-copy="' + esc(v) + '" title="Copiar">' + esc(label || v) + '</span>' : ''; };

  // Mensagens de recuperação: cada envio é montado sorteando uma versão de cada parte
  // (saudação, apresentação, texto, chamada e despedida), para não mandar o mesmo texto
  // repetido para vários clientes — o WhatsApp bloqueia números que disparam mensagens idênticas.
  var pick = function (arr) { return arr[Math.floor(Math.random() * arr.length)]; };
  var SENT_KEY = (C.slug || 'loja') + '_adm_sent_msgs';
  function sentRecently() { try { return JSON.parse(localStorage.getItem(SENT_KEY) || '[]'); } catch (e) { return []; } }
  // Compara só o "esqueleto" do texto: sem link, nome, itens e valores (que já mudam de um cliente para outro)
  function skeleton(text, url, name) {
    var s = text.split(url).join('');
    if (name) s = s.split(name).join('');
    return s.replace(/R\$ ?[\d.,]+/g, '').replace(/\d+x [^,\n)]+/g, '').replace(/\s+/g, ' ').trim();
  }
  function rememberSent(sk) {
    try { var a = sentRecently().filter(function (t) { return t !== sk; }); a.unshift(sk); localStorage.setItem(SENT_KEY, JSON.stringify(a.slice(0, 60))); } catch (e) {}
  }

  function messageFor(d) {
    var l = d.lead, c = l.customer || {}, first = String(c.name || '').trim().split(/\s+/)[0] || '';
    first = first ? first.charAt(0).toUpperCase() + first.slice(1).toLowerCase() : '';
    var list = (l.items || []).map(function (i) { return i.quantity + 'x ' + i.name; });
    var items = list.join(', ');
    var total = money(l.total), url = d.recoverUrl;
    var recent = sentRecently();
    var h = new Date().getHours(), period = h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite';

    function build() {
      var xn = (C.hiNamed || []).map(function (t) { return t.replace('{n}', first); });
      var hi = pick(first
        ? xn.concat(['Olá, ' + first + '!', 'Oi, ' + first + '!', 'Oii ' + first + '!', 'Oi ' + first + ', tudo bem?', 'Olá ' + first + ', tudo bem?', first + ', tudo bem?', 'Ei, ' + first + '!', 'Oi ' + first + ', como vai?', 'Olá ' + first + ', tudo certo?', first + ', tudo bem por aí?', period + ', ' + first + '!'])
        : (C.hiAnon || []).concat(['Olá!', 'Oi!', 'Oii!', 'Oi, tudo bem?', 'Olá, tudo bem?', 'Olá, como vai?', period + '!']));
      var N = C.name || 'nossa loja', E = C.emojis || ['💖', '✨', '🌸', '💕', '😊'];
      var me = pick(['Aqui é da ' + N + ' ' + pick(E), 'Aqui é a equipe da ' + N + ' ' + pick(E), 'Falo da ' + N + ' ' + pick(E), 'Sou da ' + N + ' ' + pick(E), 'É da ' + N + ' aqui ' + pick(E), 'Aqui é da loja ' + N + ' ' + pick(E), 'Equipe ' + N + ' por aqui ' + pick(E)]);
      var bye = pick(['Qualquer dúvida é só me chamar aqui!', 'Precisa de ajuda? É só responder esta mensagem.', 'Estou por aqui se precisar de algo 😊', 'Se tiver qualquer dúvida, me avisa!', 'Qualquer coisa, estou à disposição 💕', 'Se precisar de ajuda com tamanho ou cor, me chama!', 'Fico no aguardo, qualquer dúvida me chama!', 'Posso te ajudar com cor, tamanho ou entrega, é só falar!', 'É só responder esta mensagem que eu te ajudo 😊'].concat(C.bye || [], ['']));
      var body;
      if (d.cat === 'pix_waiting') {
        body = pick([
          'Vi que o seu Pix de ' + total + ' ainda está aguardando pagamento.',
          'Seu pedido de ' + total + ' está reservado, só falta o pagamento do Pix.',
          'Seu Pix de ' + total + ' foi gerado mas ainda não recebemos o pagamento.',
          'Passando para avisar que o seu pedido (' + total + ') está aguardando o Pix.',
          'Notei que o Pix do seu pedido de ' + total + ' ainda não foi pago.',
          'Separamos o seu pedido e só falta confirmar o Pix de ' + total + '.',
          'O Pix do seu pedido (' + total + ') continua em aberto por aqui.'
        ]) + ' ' + pick([
          'Se já pagou, é só enviar o comprovante por aqui ou pelo link:',
          'Você pode pagar ou enviar o comprovante por este link:',
          'O código continua disponível aqui:',
          'É só acessar para pagar ou mandar o comprovante:',
          'Para pagar ou enviar o comprovante, acesse:',
          'Seu código Pix está esperando por você aqui:'
        ]) + ' ' + url;
      } else if (d.cat === 'pix_expired') {
        body = pick([
          'Seu Pix expirou, mas guardamos o seu carrinho (' + items + ').',
          'O Pix do seu pedido venceu, mas as peças continuam separadas para você (' + items + ').',
          'Vi que o Pix expirou antes do pagamento. Seu carrinho ficou salvo: ' + items + '.',
          'O prazo do seu Pix acabou, mas deixei o seu pedido guardado (' + items + ').',
          'Seu Pix de ' + total + ' venceu, mas dá para gerar outro rapidinho.',
          'O tempo do Pix passou, mas o seu carrinho (' + total + ') ainda está por aqui.'
        ]) + ' ' + pick([
          'O preço da promoção continua o mesmo.',
          'Mantivemos o mesmo valor da promoção.',
          'Ainda está com o preço promocional.',
          'O estoque é limitado, então vale garantir logo.',
          ''
        ]) + ' ' + pick([
          'Gere um novo Pix em um clique:',
          'É só clicar para gerar um novo Pix:',
          'Para finalizar, é só acessar:',
          'Seu novo Pix sai por aqui:',
          'Dá para pagar de novo por este link:'
        ]) + ' ' + url;
      } else if (d.cat === 'paid') {
        body = pick([
          'Recebemos o seu pagamento! Em breve enviaremos o código de rastreio. Obrigado pela compra 💛',
          'Seu pagamento foi confirmado! Já estamos preparando o seu pedido e logo mandamos o rastreio 💛',
          'Pagamento confirmado por aqui! Assim que o pedido for postado, enviamos o código de rastreio 🥰',
          'Muito obrigada pela compra! Seu pagamento foi aprovado e o rastreio chega em breve 💖'
        ]);
      } else {
        body = pick([
          'Vimos que você deixou ' + (items || 'algumas peças') + ' no carrinho (' + total + ').',
          'Notei que ficou ' + (items || 'um pedido') + ' no seu carrinho (' + total + ').',
          'Você começou um pedido com ' + (items || 'algumas peças') + ' (' + total + ') e não chegou a finalizar.',
          'Separei as peças que você escolheu: ' + (items || 'seu carrinho') + ' (' + total + ').',
          'Seu carrinho ficou salvo com ' + (items || 'as peças escolhidas') + ', no valor de ' + total + '.',
          'Reparei que o seu pedido de ' + total + ' ficou pela metade.',
          'O que você escolheu na loja continua esperando por você (' + total + ').'
        ]) + ' ' + pick([
          'Guardamos tudo para você com o mesmo preço da promoção.',
          'Ainda dá tempo de garantir com o preço promocional.',
          'Os itens continuam reservados para você.',
          'Está tudo separado com o valor da promoção.',
          'O estoque é limitado, então vale garantir logo.',
          ''
        ]) + ' ' + pick([
          'Finalize em um clique:',
          'É só clicar para concluir:',
          'Para finalizar, acesse:',
          'Seu carrinho está aqui:',
          'Dá para terminar o pedido por este link:',
          'Continue de onde parou:'
        ]) + ' ' + url;
      }
      body = body.replace(/ {2,}/g, ' ');
      var sep = pick(['\n\n', '\n\n', '\n']);
      return (hi + ' ' + me + sep + body + (bye ? sep + bye : '')).trim();
    }

    // evita repetir o esqueleto de uma das últimas 60 mensagens enviadas
    var text = build();
    for (var i = 0; i < 25 && recent.indexOf(skeleton(text, url, first)) >= 0; i++) text = build();
    return text;
  }

  // Link wa.me com uma mensagem nova (sorteada) já no texto; guarda o esqueleto para não repetir
  function waLinkFor(d) {
    var c = d.lead.customer || {};
    var first = String(c.name || '').trim().split(/\s+/)[0] || '';
    first = first ? first.charAt(0).toUpperCase() + first.slice(1).toLowerCase() : '';
    var text = messageFor(d);
    rememberSent(skeleton(text, d.recoverUrl, first));
    return 'https://wa.me/55' + digits(c.phone) + '?text=' + encodeURIComponent(text);
  }

  // Etapas de envio do pedido pago (rastreio próprio em /rastreio): o cliente vê a etapa atual e o histórico
  var SHIP_ST = [['confirmed', 'Pedido confirmado'], ['separating', 'Em separação'], ['packed', 'Embalado'], ['shipped', 'Enviado'], ['transit', 'Em trânsito'], ['treatment_store', 'Unidade de Tratamento (cidade da loja)'], ['transit_customer', 'Em trânsito (cidade do cliente)'], ['treatment', 'Unidade de Tratamento (cidade do cliente)'], ['out_for_delivery', 'Saiu para entrega'], ['delivered', 'Entregue']];
  var shipStageOf = function (l) { var ids = SHIP_ST.map(function (s) { return s[0]; }); return l && ids.indexOf(l.shipStage) >= 0 ? l.shipStage : (l && l.trackCode ? 'shipped' : 'confirmed'); };
  var shipTag = function (r) { if (r.cat !== 'paid') return ''; var id = shipStageOf({ shipStage: r.ss, trackCode: r.tc }), n = SHIP_ST.filter(function (s) { return s[0] === id; })[0]; return '<div class="a-sub">Envio: ' + esc(n ? n[1] : id) + '</div>'; };
  function shipSection(l) {
    var cur = shipStageOf(l), idx = SHIP_ST.map(function (s) { return s[0]; }).indexOf(cur);
    var chips = SHIP_ST.map(function (s, i) {
      return '<button class="a-btn' + (i === idx ? ' a-btn--g' : '') + '" data-ship-stage="' + s[0] + '" style="' + (i < idx ? 'opacity:.6;' : '') + 'margin:0 6px 6px 0">' + (i < idx ? '✓ ' : (i + 1) + '. ') + esc(s[1]) + '</button>';
    }).join('');
    var hist = (l.shipHistory || []).slice(-6).reverse().map(function (h) { return '<li>' + esc(h.label || h.stage) + (h.place ? ' · ' + esc(h.place) : '') + ' <span class="a-sub">' + fmtDate(h.at) + (h.note ? ' — ' + esc(h.note) : '') + '</span></li>'; }).join('');
    return '<div class="a-sec"><h3>Etapa de envio</h3>' +
      '<div class="a-sub" style="margin-bottom:8px">O cliente vê no ' + esc(location.host) + '/rastreio: <b>' + esc(SHIP_ST[idx][1]) + '</b></div>' +
      '<div>' + chips + '</div>' +
      '<input class="a-sel" id="a-ship-note" placeholder="Observação para o histórico (opcional)" style="width:100%;margin:6px 0">' +
      (idx < SHIP_ST.length - 1 ? '<button class="a-btn a-btn--g" id="a-ship-next">Avançar para: ' + esc(SHIP_ST[idx + 1][1]) + '</button>' : '<div class="a-sub">Pedido entregue.</div>') +
      (hist ? '<ul class="a-sub" style="margin:10px 0 0;padding-left:18px">' + hist + '</ul>' : '') + '</div>';
  }

  // Rastreio do pedido pago: código + site de rastreio. O cliente vê "Rastreio disponível", o código e o botão "Rastrear Pedido" em /rastreio
  var TRACK_SITES = { correios: 'https://rastreamento.correios.com.br/app/index.php?objetos=', jadlog: 'https://www.jadlog.com.br/siteInstitucional/tracking.jad?cte=', loggi: 'https://www.loggi.com/rastreador/' };
  function trackSection(l) {
    var lastUrl = ''; try { lastUrl = localStorage.getItem('ad_track_url') || ''; } catch (e) {}
    var url = l.trackUrl || '';
    var shipped = l.mail && l.mail.shipped;
    var sites = [['', 'Preencher com…'], ['correios', 'Correios'], ['jadlog', 'JadLog'], ['loggi', 'Loggi']].map(function (c) { return '<option value="' + c[0] + '">' + c[1] + '</option>'; }).join('');
    return '<div class="a-sec"><h3>Rastreio do cliente</h3>' +
      (l.trackCode ? '<div class="a-sub" style="margin-bottom:8px">O cliente já vê: <b>Rastreio disponível</b> · código <b>' + esc(l.trackCode) + '</b>' + (shipped ? ' · e-mail enviado em ' + fmtDate(shipped) : '') + '</div>' :
        '<div class="a-sub" style="margin-bottom:8px">Enquanto não houver código, o cliente vê o status <b>Pedido recebido</b> em ' + esc(location.host) + '/rastreio.</div>') +
      '<label class="a-sub" style="display:block;margin:6px 0 4px">Código de rastreio</label>' +
      '<input class="a-sel" id="a-track-code" placeholder="Ex.: AB123456789BR" value="' + esc(l.trackCode || '') + '" style="width:100%">' +
      '<label class="a-sub" style="display:block;margin:10px 0 4px">Site para o cliente rastrear (endereço completo)</label>' +
      '<div class="a-act"><input class="a-sel" id="a-track-url" placeholder="https://..." value="' + esc(url || lastUrl) + '" style="flex:1;min-width:200px"><select class="a-sel" id="a-track-car" title="Preenche o site com o endereço da transportadora">' + sites + '</select></div>' +
      '<label class="a-sub" style="display:flex;gap:6px;align-items:center;margin:8px 0"><input type="checkbox" id="a-track-mail"' + (l.trackCode ? '' : ' checked') + '> Avisar o cliente por e-mail com o código e o link</label>' +
      '<button class="a-btn a-btn--g" id="a-track-save">' + (l.trackCode ? 'Atualizar rastreio' : 'Salvar rastreio') + '</button></div>';
  }

  // ------------------------------------------------------------ Envios: tudo de transportadora e entrega fica aqui (etapa, rastreio, destinatário, itens)
  function shipIdx(id) { var i = SHIP_ST.map(function (s) { return s[0]; }).indexOf(id); return i < 0 ? 0 : i; }
  // a enviar (confirmado/separação/embalado), em trânsito (enviado/trânsito), em entrega (tratamento/saiu para entrega), entregue
  function stageGroup(r) {
    var i = shipIdx(shipStageOf({ shipStage: r.ss, trackCode: r.tc }));
    return i <= 2 ? 'toship' : i <= 6 ? 'transit' : i <= 8 ? 'delivery' : 'delivered';
  }

  function openShip(sid) {
    api('/velocidade/api/lead/' + sid).then(function (d) {
      if (!d.ok) { toast('Pedido não encontrado'); return; }
      var l = d.lead, c = l.customer || {}, a = l.address || {}, sp = l.shipping || {}, phone = digits(c.phone);
      var m = document.createElement('div'); m.className = 'a-modal';
      var cur = shipStageOf(l), n = SHIP_ST[shipIdx(cur)][1];
      var addr = a.street ? esc(a.street) + ', ' + esc(a.number) + (a.complement ? ' - ' + esc(a.complement) : '') + '<br>' + esc(a.neighborhood) + ' · ' + esc(a.city) + '/' + esc(a.state) + '<br>CEP ' + esc(String(a.zip || '').replace(/^(\d{5})(\d{3})$/, '$1-$2')) : '';
      var items = (l.items || []).map(function (i) {
        return '<div class="a-item"><img src="' + esc(i.image) + '" alt=""><div><b>' + esc(i.name) + '</b><div class="a-sub">' + esc(i.variant || '') + (i.variant ? ' · ' : '') + 'Qtd: ' + i.quantity + '</div></div></div>';
      }).join('');
      m.innerHTML = '<div class="a-panel"><div class="a-panel__top"><div><h2>Envio · ' + esc(c.name || 'Cliente') + '</h2><div style="margin-top:6px"><span class="a-st a-st--' + stageGroup({ ss: l.shipStage, tc: l.trackCode }) + '">' + esc(n) + '</span> <span class="a-sub">Pedido ' + esc(l.orderHash || '') + '</span></div></div><button class="a-btn" data-close>✕ Fechar</button></div>' +
        shipSection(l) + trackSection(l) +
        '<div class="a-sec"><h3>Destinatário e endereço</h3>' + kv([['Nome', esc(c.name)], ['WhatsApp', phone ? cp('55' + phone, '+55 ' + fmtPhone(phone)) : ''], ['Endereço', addr ? addr + '<div style="margin-top:6px"><button class="a-btn a-btn--sm" data-copy="' + esc([a.street + ', ' + a.number + (a.complement ? ' - ' + a.complement : ''), a.neighborhood, a.city + '/' + a.state, 'CEP ' + a.zip].join(' - ')) + '">Copiar endereço</button></div>' : ''], ['Forma de entrega', esc(sp.name || '') + (sp.name ? (sp.price ? ' · ' + money(sp.price) : ' · Grátis') : '')]]) + '</div>' +
        '<div class="a-sec"><h3>Itens do envio</h3>' + (items || '<span class="a-sub">Sem itens.</span>') + '</div>' +
        '<div class="a-sec"><button class="a-btn a-btn--sm" id="a-seeorder">Ver pedido completo (pagamento, histórico, observações)</button></div></div>';
      document.body.appendChild(m);
      function close() { m.remove(); }
      m.onclick = function (e) { if (e.target === m || e.target.hasAttribute('data-close')) close(); };
      Array.prototype.forEach.call(m.querySelectorAll('[data-copy]'), function (b) { b.onclick = function () { copy(b.getAttribute('data-copy')); }; });
      $('#a-seeorder', m).onclick = function () { close(); openLead(sid); };
      wireShip(m, sid, close, function () { openShip(sid); });
    });
  }

  // botões da etapa de envio e do código de rastreio (usados na janela de Envios)
  function wireShip(m, sid, close, reopen) {
    var tcar = $('#a-track-car', m);
    if (tcar) tcar.onchange = function () {
      var base = TRACK_SITES[tcar.value], code = $('#a-track-code', m).value.trim().replace(/\s+/g, '');
      if (base) $('#a-track-url', m).value = base + encodeURIComponent(code);
    };
    var tks = $('#a-track-save', m);
    if (tks) tks.onclick = function () {
      var code = $('#a-track-code', m).value.trim(); if (!code) { toast('Informe o código de rastreio'); return; }
      var tUrl = $('#a-track-url', m).value.trim(); if (!/^https?:\/\//i.test(tUrl)) { toast('Informe o site de rastreio com https://'); return; }
      var sendMail = $('#a-track-mail', m).checked; tks.disabled = true;
      api('/velocidade/api/lead/' + sid + '/tracking', { body: { code: code, url: tUrl, send: sendMail } }).then(function (r) {
        tks.disabled = false;
        if (!r.ok) { toast(r.error || 'Não foi possível salvar'); return; }
        try { var cu = code.replace(/\s+/g, ''), at = tUrl.toUpperCase().lastIndexOf(cu.toUpperCase()); localStorage.setItem('ad_track_url', at > 0 ? tUrl.slice(0, at) : tUrl); } catch (e) {}
        var mm = r.mail || {};
        toast(mm.ok ? 'Rastreio salvo e e-mail enviado ao cliente' : mm.error ? 'Rastreio salvo, mas o e-mail falhou: ' + mm.error : sendMail ? 'Rastreio salvo (e-mail não enviado: ' + (mm.skipped || 'desligado') + ')' : 'Rastreio salvo. O cliente já vê no site.');
        close(); reopen(); load(true);
      }).catch(function () { tks.disabled = false; toast('Falha de conexão'); });
    };
    // etapa de envio: avançar uma etapa ou pular direto para uma etapa
    var shipGo = function (body, btn) {
      var note = $('#a-ship-note', m); if (note && note.value.trim()) body.note = note.value.trim();
      if (btn) btn.disabled = true;
      api('/velocidade/api/lead/' + sid + '/ship', { body: body }).then(function (r) {
        if (btn) btn.disabled = false;
        if (!r.ok) { toast(r.error || 'Não foi possível atualizar a etapa'); return; }
        toast('Etapa: ' + r.label); close(); reopen(); load(true);
      }).catch(function () { if (btn) btn.disabled = false; toast('Falha de conexão'); });
    };
    var shn = $('#a-ship-next', m); if (shn) shn.onclick = function () { shipGo({ next: true }, shn); };
    Array.prototype.forEach.call(m.querySelectorAll('[data-ship-stage]'), function (b) { b.onclick = function () { shipGo({ stage: b.getAttribute('data-ship-stage') }, b); }; });
  }

  function openLead(sid, recover) {
    api('/velocidade/api/lead/' + sid).then(function (d) {
      if (!d.ok) { toast('Cliente não encontrado'); return; }
      var l = d.lead, c = l.customer || {}, a = l.address || {}, ship = l.shipping || {};
      var phone = digits(c.phone);
      var m = document.createElement('div'); m.className = 'a-modal';
      var items = (l.items || []).map(function (i) {
        return '<div class="a-item"><img src="' + esc(i.image) + '" alt=""><div><b>' + esc(i.name) + '</b><div class="a-sub">' + esc(i.variant || '') + ' · ' + i.quantity + ' × ' + money(i.price) + '</div>' +
          (i.handle ? '<a class="a-sub" href="/products/' + esc(i.handle) + '" target="_blank" rel="noopener">ver produto</a>' : '') + '</div><b>' + money(i.price * i.quantity) + '</b></div>';
      }).join('');
      var addr = a.street ? esc(a.street) + ', ' + esc(a.number) + (a.complement ? ' - ' + esc(a.complement) : '') + '<br>' + esc(a.neighborhood) + ' · ' + esc(a.city) + '/' + esc(a.state) + '<br>CEP ' + esc(String(a.zip || '').replace(/^(\d{5})(\d{3})$/, '$1-$2')) : '';
      var tl = (l.events || []).slice().reverse().map(function (e) { return '<li class="k-' + esc(e.k) + '">' + esc(e.x) + '<small>' + fmtDate(e.t) + '</small></li>'; }).join('');
      var rc = (d.receipts || []).map(function (r) {
        var isImg = /^image\//.test(r.type);
        if (FL.receiptsB64) return '<div class="a-rci" data-rc="' + esc(r.key) + '" data-img="' + (isImg ? 1 : 0) + '" data-small="' + ((r.size || 0) < 900000 ? 1 : 0) + '"><div class="a-rcpv"></div><button class="a-btn a-btn--sm" data-open-rc="' + esc(r.key) + '">' + (isImg ? '🖼 Abrir imagem' : '📄 Abrir PDF') + '</button><div class="a-sub">' + fmtDate(r.at) + ' · ' + Math.max(1, Math.round((r.size || 0) / 1024)) + ' KB' + (r.note ? '<br>' + esc(r.note) : '') + '</div></div>';
        var href = '/velocidade/file/' + encodeURIComponent(r.key);
        return '<div><a href="' + href + '" target="_blank" rel="noopener">' + (isImg ? '<img src="' + href + '" alt="comprovante">' : '📄 Abrir PDF') + '</a><div class="a-sub">' + fmtDate(r.at) + (r.note ? '<br>' + esc(r.note) : '') + '</div></div>';
      }).join('');
      var utm = l.tracking || {};
      m.innerHTML = '<div class="a-panel"><div class="a-panel__top"><div><h2>' + esc(c.name || 'Cliente sem nome') + '</h2><div style="margin-top:6px">' + badge(d.cat) + (d.cat === 'paid' ? '' : ' <span class="a-sub">' + esc(d.step) + '</span>') + '</div></div><button class="a-btn" data-close>✕ Fechar</button></div>' +
        '<div class="a-sec"><h3>Ações</h3>' +
        ((phone || c.email) ? '<div class="a-grp"><small>Contato</small><div class="a-act">' +
          (phone && d.cat !== 'paid' ? '<button class="a-btn a-btn--g" id="a-recover">Recuperar pelo WhatsApp</button>' : '') +
          (phone ? '<a class="a-btn" target="_blank" rel="noopener" href="https://wa.me/55' + phone + '">Abrir conversa</a><button class="a-btn" data-copy="55' + phone + '">Copiar WhatsApp</button><button class="a-btn" id="a-cpwalink">Copiar link do WhatsApp</button>' : '') +
          (c.email ? '<button class="a-btn" data-copy="' + esc(c.email) + '">Copiar e-mail</button>' : '') + '</div></div>' : '') +
        '<div class="a-grp"><small>Pedido</small><div class="a-act">' +
          (FL.rec ? '<a class="a-btn" href="/velocidade/gravacoes#' + esc(l.sid) + '" target="_blank" rel="noopener">▶ Ver gravação da sessão</a>' : '') +
          (l.orderHash ? '<button class="a-btn" id="a-verify">Verificar pagamento agora</button>' : '') +
          (d.cat !== 'paid' ? '<button class="a-btn" id="a-ok">Marcar como recuperado</button>' : '') +
          '<button class="a-btn" id="a-del" style="color:#b42318">Excluir</button></div></div></div>' +
        '<div class="a-sec"><h3>Cliente</h3>' + kv([['Nome', esc(c.name)], ['WhatsApp', phone ? cp('55' + phone, '+55 ' + fmtPhone(phone)) : ''], ['E-mail', cp(c.email)], ['CPF', cp(digits(c.document), fmtCpf(c.document))]]) + '</div>' +
        '<div class="a-sec"><h3>Entrega</h3>' + (addr ? kv([['Endereço', addr], ['Forma', esc(ship.name || '') + (ship.price ? ' · ' + money(ship.price) : ' · Grátis')]]) : '<span class="a-sub">Ainda não informou o endereço.</span>') + (d.cat === 'paid' ? '<div class="a-envio"><span>Envio: <b>' + esc(SHIP_ST[shipIdx(shipStageOf(l))][1]) + '</b></span><button class="a-btn a-btn--sm" data-openship="1">Gerenciar em Envios</button></div>' : '') + '</div>' +
        '<div class="a-sec"><h3>Pedido ' + (l.orderHash ? esc(l.orderHash) : '(Pix não gerado)') + '</h3>' + (l.orderHash ? '<div class="a-sub" style="margin-bottom:6px">Gateway: <b>' + esc(GW[gwOf({ g: l.gateway, h: l.orderHash })] || '') + '</b></div>' : '') + (items || '<span class="a-sub">Sem itens.</span>') +
        (l.total ? '<div class="a-tot"><span>Subtotal ' + money(l.subtotal) + ' · Frete ' + (ship.price ? money(ship.price) : 'Grátis') + '</span><span>Total ' + money(l.total) + '</span></div>' : '') +
        (l.pixCode ? '<div style="margin-top:10px"><div class="a-sub">Pix copia e cola</div><div class="a-pix">' + esc(l.pixCode) + '</div><button class="a-btn a-btn--sm" style="margin-top:6px" data-copy="' + esc(l.pixCode) + '">Copiar código Pix</button></div>' : '') + '</div>' +
        '<div class="a-sec"><h3>Pagamento · comprovantes enviados (' + (d.receipts || []).length + ')</h3>' + (rc ? '<div class="a-rc">' + rc + '</div><div style="margin-top:10px"><button class="a-btn a-btn--sm" id="a-rok">' + (l.receiptOk ? '✓ Conferido' : 'Marcar como conferido') + '</button></div>' : '<span class="a-sub">Nenhum comprovante.</span>') + '</div>' +
        '<div class="a-sec"><h3>Origem e dispositivo</h3>' + kv([['utm_source', esc(utm.utm_source)], ['utm_medium', esc(utm.utm_medium)], ['utm_campaign', esc(utm.utm_campaign)], ['utm_content', esc(utm.utm_content)], ['utm_term', esc(utm.utm_term)], ['src / sck', esc([utm.src, utm.sck].filter(Boolean).join(' / '))], ['Dispositivo', esc(l.device)], ['IP', esc(l.ip) + (l.ip ? ' <button type="button" class="a-btn a-btn--sm" id="a-blockip" data-ip="' + esc(l.ip) + '" style="margin-left:8px">Bloquear IP</button>' : '')], ['Local', esc([l.city, l.country].filter(Boolean).join(' / '))], ['Primeiro acesso', fmtDate(l.createdAt)], ['Última atividade', fmtDate(l.updatedAt)], ['ID do cliente', cp(l.sid)]]) + '</div>' +
        '<div class="a-sec"><h3>Atividade do cliente</h3><ul class="a-tl">' + (tl || '<li>Sem eventos</li>') + '</ul></div>' +
        '<div class="a-sec"><h3>Observações internas</h3><textarea class="a-note" id="a-note" placeholder="Ex.: ligou, pediu para ligar amanhã…">' + esc(l.note || '') + '</textarea><button class="a-btn a-btn--sm" id="a-notesave" style="margin-top:6px">Salvar observação</button></div></div>';
      document.body.appendChild(m);
      function close() { m.remove(); }
      m.onclick = function (e) { if (e.target === m || e.target.hasAttribute('data-close')) close(); };
      Array.prototype.forEach.call(m.querySelectorAll('[data-copy]'), function (b) { b.onclick = function () { copy(b.getAttribute('data-copy')); }; });
      var ev = function (k, x) { return api('/velocidade/api/lead/' + sid + '/event', { body: { k: k, x: x } }); };
      var rec = $('#a-recover', m); if (rec) rec.onclick = function () { recoveryModal(d, ev, function () { close(); load(true); }); };
      if (FL.receiptsB64) wireReceipts(m);
      if (S.focusRc) { S.focusRc = false; var rcs = m.querySelector('.a-rc'); if (rcs && rcs.scrollIntoView) setTimeout(function () { rcs.scrollIntoView({ block: 'center' }); }, 80); }
      var cpwa = $('#a-cpwalink', m); if (cpwa) cpwa.onclick = function () { copy(waLinkFor(d), 'Link do WhatsApp copiado com a mensagem pronta'); };
      var v = $('#a-verify', m); if (v) v.onclick = function () { v.disabled = true; api('/velocidade/api/lead/' + sid + '/check', { body: {} }).then(function (r) { toast(r.ok ? 'Status no gateway: ' + r.status : (r.error || 'Falhou')); if (r.ok) { close(); load(true).then(function () { openLead(sid); }); } else v.disabled = false; }); };
      var okb = $('#a-ok', m); if (okb) okb.onclick = function () { ev('recovered').then(function () { toast('Marcado como recuperado'); close(); openLead(sid); }); };
      var gso = $('[data-openship]', m); if (gso) gso.onclick = function () { close(); openShip(sid); };
      var rok = $('#a-rok', m); if (rok) rok.onclick = function () { ev('receipt_ok').then(function () { toast('Comprovante conferido'); close(); openLead(sid); }); };
      $('#a-notesave', m).onclick = function () { api('/velocidade/api/lead/' + sid + '/note', { body: { note: $('#a-note', m).value } }).then(function () { toast('Observação salva'); }); };
      (function () {
        var bb = $('#a-blockip', m); if (!bb) return;
        var ip = bb.getAttribute('data-ip');
        var paint = function (list) { var on = (list || []).some(function (x) { return x.ip === ip; }); bb.textContent = on ? 'Desbloquear IP' : 'Bloquear IP'; bb.style.color = on ? '#1f7a52' : '#b42318'; bb.setAttribute('data-on', on ? '1' : ''); };
        api('/velocidade/api/block-ip').then(function (r) { paint(r.list); }).catch(function () {});
        bb.onclick = function () {
          var on = bb.getAttribute('data-on') === '1';
          if (!on && !confirm('Bloquear o IP ' + ip + '? Quem usa esse IP não consegue mais acessar o checkout. Se for rede compartilhada (celular/Wi-Fi), outras pessoas também ficam bloqueadas.')) return;
          api('/velocidade/api/block-ip', { body: { ip: ip, action: on ? 'remove' : 'add', note: (l.name || '') } }).then(function (r) { if (r.ok) { paint(r.list); toast(on ? 'IP desbloqueado' : 'IP bloqueado'); } else toast(r.error || 'Não foi possível'); }).catch(function () {});
        };
      })();
      $('#a-del', m).onclick = function () { if (confirm('Excluir este cliente do painel? Isso não cancela o pedido no gateway.')) api('/velocidade/api/lead/' + sid + '/delete', { body: {} }).then(function () { close(); load(true); }); };
      if (recover && rec) rec.click();
    });
  }

  function recoveryModal(d, ev, done) {
    var l = d.lead, phone = digits((l.customer || {}).phone);
    var m = document.createElement('div'); m.className = 'a-modal'; m.style.zIndex = 60;
    m.innerHTML = '<div class="a-panel" style="max-width:560px;height:auto;margin:auto 0 0 auto;border-radius:16px 0 0 16px"><div class="a-panel__top"><h2>Recuperar pelo WhatsApp</h2><button class="a-btn" data-close>✕</button></div>' +
      '<div class="a-sec"><h3>Para: +55 ' + esc(fmtPhone(phone)) + ' · ' + esc((l.customer || {}).name || '') + '</h3><textarea class="a-msg" id="a-msg">' + esc(messageFor(d)) + '</textarea>' +
      '<p class="a-sub">O link abre o checkout com o carrinho e os dados do cliente já preenchidos. Cada mensagem sai com um texto diferente; use "Outra versão" para sortear de novo.</p>' +
      '<div class="a-act"><button class="a-btn a-btn--g" id="a-wa">Abrir WhatsApp com a mensagem</button><button class="a-btn" id="a-again">↻ Outra versão</button><button class="a-btn" id="a-cpmsg">Copiar mensagem</button><button class="a-btn" id="a-cplink">Copiar link</button></div></div></div>';
    document.body.appendChild(m);
    var first = String((l.customer || {}).name || '').trim().split(/\s+/)[0] || '';
    first = first ? first.charAt(0).toUpperCase() + first.slice(1).toLowerCase() : '';
    var remember = function () { rememberSent(skeleton($('#a-msg', m).value, d.recoverUrl, first)); };
    m.onclick = function (e) { if (e.target === m || e.target.hasAttribute('data-close')) m.remove(); };
    $('#a-again', m).onclick = function () { $('#a-msg', m).value = messageFor(d); };
    $('#a-wa', m).onclick = function () {
      remember();
      window.open('https://wa.me/55' + phone + '?text=' + encodeURIComponent($('#a-msg', m).value), '_blank', 'noopener');
      ev('recovery_sent', 'Recuperação enviada pelo WhatsApp').then(function () { toast('Registrado no histórico'); m.remove(); done(); });
    };
    $('#a-cpmsg', m).onclick = function () { remember(); copy($('#a-msg', m).value, 'Mensagem copiada'); };
    $('#a-cplink', m).onclick = function () { copy(d.recoverUrl, 'Link copiado'); };
  }

  // ------------------------------------------------------------ migração KV -> D1
  // Enquanto houver dados no KV antigo ainda não copiados, o painel roda a migração em lotes
  // (cada lote ~20 s no servidor) e mostra o andamento. Nada é apagado do KV.
  S.mig = null;
  function migBanner() {
    var m = S.mig;
    if (!m || !m.enabled || !m.hasOldKv) return '';
    var st = m.state || {}, bp = m.byPrefix || {};
    var tot = ' · No D1: ' + (bp['lead:'] || 0) + ' clientes, ' + (bp['order:'] || 0) + ' pedidos, ' + (bp['rcpt:'] || 0) + ' comprovantes';
    if (st.done) return m.justDone ? '<div class="a-mig a-mig--ok">✓ Migração concluída: todos os dados do KV foram copiados para o D1' + tot + '.</div>' : '';
    if (st.lastError) return '<div class="a-mig a-mig--err">⚠ Migração pausada: ' + esc(st.lastError) + '. Tenta de novo sozinha (a cada minuto)' + tot + '. Copiados até agora: ' + (st.copied || 0) + '.</div>';
    return '<div class="a-mig"><span class="a-spin"></span> Copiando dados do KV antigo para o D1… ' + (st.copied || 0) + ' copiados, ' + (st.scanned || 0) + ' verificados' + tot + '. Pode continuar usando o painel.</div>';
  }
  function setMig(m) {
    S.mig = m;
    var el = document.querySelector('.a-mig');
    var html = migBanner();
    if (el) { if (html) el.outerHTML = html; else el.remove(); }
    else if (html && SH && S.view === 'sistema') SH.body.insertAdjacentHTML('afterbegin', html);
    navBadge();
  }
  // ! no menu "Sistema e dados" enquanto houver migração pendente
  function navBadge() {
    var m = S.mig, pend = !!(S.legacy || (m && m.enabled && m.hasOldKv && !(m.state && m.state.done)));
    if (SH && SH.badge) SH.badge('sistema', pend ? '!' : '');
  }
  function migrate() {
    api('/velocidade/api/migration').then(function (m) {
      if (!m.ok || !m.enabled || !m.hasOldKv || (m.state && m.state.done)) { setMig(m); return; }
      setMig(m);
      (function step() {
        api('/velocidade/api/migrate', { body: {} }).then(function (r) {
          return api('/velocidade/api/migration').then(function (m2) {
            if (m2.state && m2.state.done) m2.justDone = true;
            setMig(m2); load(true);
            if (m2.state && m2.state.done) return;
            setTimeout(step, r && r.lastError ? 60000 : 300);
          });
        }).catch(function () { setTimeout(step, 60000); });
      })();
    }).catch(function () {});
  }

  // ------------------------------------------------------------ carga
  function load(keepScroll, manual) {
    return api('/velocidade/api/leads?t=' + Date.now()).then(function (d) {
      if (!d.ok) { if (manual) return false; app.innerHTML = '<p class="adm-loading">Erro ao carregar (' + esc(d.error || '') + '). Verifique se o banco D1 está configurado.</p>'; return false; }
      S.rows = d.rows; S.stats = d.stats; S.steps = d.steps; S.legacy = !!d.legacy;
      navBadge();
      var y = window.scrollY; render(); if (keepScroll) window.scrollTo(0, y);
      return true;
    }).catch(function () { return false; });
  }
  load().then(function () {
    if (FL.kvMigration) migrate();
    // /velocidade#<sid> (vindo das gravações/auditoria): abre o cliente
    var h = location.hash.slice(1);
    if (/^[a-f0-9]{16,64}$/.test(h)) { history.replaceState(null, '', '/velocidade'); openLead(h); }
  });
  window.addEventListener('hashchange', function () { if (/^[a-f0-9]{16,64}$/.test(location.hash.slice(1))) return; render(); });
  S.timer = setInterval(function () { if (!document.hidden && !document.querySelector('.a-modal')) load(true); }, 60000);
})();
