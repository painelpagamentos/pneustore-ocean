// Etapas de envio do pedido (rastreio interno no site).
// Cada etapa pode mostrar a cidade (loja ou destino do cliente) para ficar intuitivo.
// Persistidas em lead.shipStage + lead.shipHistory[].

// Cidade da loja (origem). Ajuste aqui se mudar o endereco.
export const STORE_CITY = 'São Paulo';
export const STORE_STATE = 'SP';

export const SHIP_STAGES = [
  { id: 'confirmed', label: 'Pedido confirmado', short: 'Confirmado', desc: 'Pagamento confirmado. Estamos preparando o seu pedido.', place: 'none' },
  { id: 'separating', label: 'Em separação', short: 'Separação', desc: 'Separamos os itens do seu pedido no estoque.', place: 'store' },
  { id: 'packed', label: 'Embalado', short: 'Embalado', desc: 'Seu pedido foi embalado e está pronto para postagem.', place: 'store' },
  { id: 'shipped', label: 'Enviado', short: 'Enviado', desc: 'Seu pedido foi postado e saiu do nosso centro.', place: 'store' },
  { id: 'transit', label: 'Em trânsito', short: 'Trânsito', desc: 'O pedido está a caminho, em trânsito.', place: 'store' },
  { id: 'treatment', label: 'Unidade de Tratamento', short: 'Tratamento', desc: 'O pedido chegou na unidade de tratamento da sua região.', place: 'customer' },
  { id: 'out_for_delivery', label: 'Saiu para entrega', short: 'Saiu p/ entrega', desc: 'O pedido saiu para entrega e deve chegar em breve.', place: 'customer' },
  { id: 'delivered', label: 'Entregue', short: 'Entregue', desc: 'Pedido entregue. Obrigado pela compra!', place: 'customer' }
];

const IDS = SHIP_STAGES.map(s => s.id);

export function shipIndex(id) {
  const i = IDS.indexOf(id);
  return i >= 0 ? i : 0;
}

export function shipLabel(id) {
  const s = SHIP_STAGES.find(x => x.id === id);
  return s ? s.label : (id || 'Pedido confirmado');
}

export function shipShort(id) {
  const s = SHIP_STAGES.find(x => x.id === id);
  return s ? (s.short || s.label) : (id || 'Confirmado');
}

export function customerCity(lead) {
  const a = (lead && lead.address) || {};
  const city = String(a.city || '').trim();
  const state = String(a.state || '').trim().toUpperCase();
  if (city && state) return city + ' - ' + state;
  if (city) return city;
  return '';
}

export function stagePlace(stageId, lead) {
  const s = SHIP_STAGES.find(x => x.id === stageId);
  if (!s || s.place === 'none') return '';
  if (s.place === 'store') return STORE_STATE ? (STORE_CITY + ' - ' + STORE_STATE) : STORE_CITY;
  if (s.place === 'customer') return customerCity(lead) || '';
  return '';
}

export function stageLabelWithPlace(stageId, lead) {
  const base = shipLabel(stageId);
  const place = stagePlace(stageId, lead);
  return place ? (base + ' · ' + place) : base;
}

export function effectiveStage(lead) {
  if (!lead) return 'confirmed';
  if (lead.shipStage && IDS.includes(lead.shipStage)) return lead.shipStage;
  if (lead.trackCode) return 'shipped';
  return 'confirmed';
}

export function stagesForLead(lead) {
  const cur = effectiveStage(lead);
  const idx = shipIndex(cur);
  return SHIP_STAGES.map((s, i) => {
    const place = stagePlace(s.id, lead);
    return {
      id: s.id,
      label: s.label,
      short: s.short,
      desc: s.desc,
      place,
      labelFull: place ? (s.label + ' · ' + place) : s.label,
      done: i <= idx,
      current: i === idx
    };
  });
}

export async function setShipStage(env, sid, body, deps) {
  const { getLead, saveLead, addEvent, validSid } = deps;
  if (!validSid(sid)) return { error: 'Pedido inválido.' };
  const l = await getLead(env, sid);
  if (!l) return { error: 'Pedido não encontrado.' };
  if (l.status !== 'paid') return { error: 'Só pedidos pagos têm etapa de envio.' };

  const cur = effectiveStage(l);
  let nextId = cur;

  if (body && body.stage && IDS.includes(body.stage)) {
    nextId = body.stage;
  } else if (body && body.next) {
    const i = shipIndex(cur);
    nextId = IDS[Math.min(i + 1, IDS.length - 1)];
  }

  const note = String(body && body.note || '').trim().slice(0, 200);
  const now = new Date().toISOString();
  const changed = nextId !== cur;
  const place = stagePlace(nextId, l);

  if (changed || note) {
    l.shipStage = nextId;
    if (!Array.isArray(l.shipHistory)) l.shipHistory = [];
    l.shipHistory.push({
      stage: nextId,
      label: shipLabel(nextId),
      place: place || undefined,
      at: now,
      note: note || undefined
    });
    if (l.shipHistory.length > 30) l.shipHistory = l.shipHistory.slice(-30);
    if (nextId === 'shipped' && !l.shippedAt) l.shippedAt = now;
    if (nextId === 'delivered' && !l.deliveredAt) l.deliveredAt = now;
    const ev = `Etapa de envio: ${shipLabel(nextId)}` + (place ? ` (${place})` : '') + (note ? ` — ${note}` : '');
    addEvent(l, 'ship_stage', ev);
    await saveLead(env, l, { keepTime: true });
  }

  return {
    ok: true,
    stage: nextId,
    label: shipLabel(nextId),
    labelFull: stageLabelWithPlace(nextId, l),
    place,
    short: shipShort(nextId),
    advanced: changed,
    history: l.shipHistory || [],
    stages: stagesForLead(l)
  };
}

export async function bulkAdvanceStages(env, body, deps) {
  const { listLeadMeta } = deps;
  const setStage = (e, sid, b) => setShipStage(e, sid, b, deps);
  const limit = Math.min(80, Math.max(1, Number(body && body.limit) || 40));
  const metas = await listLeadMeta(env);
  if (!metas) return { error: 'Não foi possível ler os pedidos.' };

  let advanced = 0, skipped = 0, errors = 0;
  const paid = metas.filter(m => m.s === 'paid');
  for (const m of paid) {
    if (advanced >= limit) break;
    const stage = (m.ss && IDS.includes(m.ss)) ? m.ss : (m.tc ? 'shipped' : 'confirmed');
    if (stage === 'delivered') { skipped++; continue; }
    try {
      const r = await setStage(env, m.sid, { next: true });
      if (r && r.ok && r.advanced) advanced++;
      else skipped++;
    } catch (e) {
      errors++;
    }
  }
  return { ok: true, advanced, skipped, errors, totalPaid: paid.length };
}

// ---------------------------------------------------------------------------------------------------------------------
// Atualização automática das etapas (cron */10 do wrangler.jsonc). Horários no fuso de Brasília (UTC-3).
// A cada horário, os pedidos pagos que estão na etapa "de" passam para a etapa "para", desde que tenham entrado nela
// ANTES desse horário de hoje (assim cada etapa dura até o próximo horário e o pedido nunca pula duas etapas de uma vez).
// "Saiu para entrega" -> "Entregue" fica sempre manual (pelo painel).
export const AUTO_SHIP = [
  { from: 'confirmed', to: 'separating', at: '12:44' },
  { from: 'separating', to: 'packed', at: '16:28' },
  { from: 'packed', to: 'shipped', at: '17:02' },
  { from: 'shipped', to: 'transit', at: '11:31' },
  { from: 'transit', to: 'treatment', at: '07:44' },
  { from: 'treatment', to: 'out_for_delivery', at: '18:11' }
];
const AUTO_MAX_AGE_DAYS = 45;   // pedidos pagos há mais tempo que isso não entram na rotina
const AUTO_MAX_PER_RUN = 40;    // limite por execução (a rotina roda a cada 10 min e termina o resto na seguinte)

export async function autoAdvanceShipping(env, deps, now = Date.now()) {
  const { listLeadMeta, getLead } = deps;
  const brt = new Date(now - 3 * 3600e3);
  const midnight = Date.UTC(brt.getUTCFullYear(), brt.getUTCMonth(), brt.getUTCDate()) + 3 * 3600e3; // 00:00 de Brasília, em UTC
  const slotOf = rule => { const [h, m] = rule.at.split(':').map(Number); return midnight + (h * 60 + m) * 60e3; };
  const metas = await listLeadMeta(env);
  if (!metas) return { ok: false, error: 'sem leitura dos pedidos' };

  const todo = [];
  for (const m of metas) {
    if (m.s !== 'paid') continue;
    const paidMs = Date.parse(m.pd || m.u || '') || 0;
    if (!paidMs || now - paidMs > AUTO_MAX_AGE_DAYS * 86400e3) continue;
    const stage = (m.ss && IDS.includes(m.ss)) ? m.ss : (m.tc ? 'shipped' : 'confirmed');
    const rule = AUTO_SHIP.find(r => r.from === stage);
    if (!rule) continue; // entregue, saiu para entrega (manual) ou etapa desconhecida
    const slot = slotOf(rule);
    if (now < slot) continue;
    todo.push({ sid: m.sid, rule, slot, paidMs });
  }

  let advanced = 0, skipped = 0, errors = 0;
  for (const t of todo.slice(0, AUTO_MAX_PER_RUN)) {
    try {
      const l = await getLead(env, t.sid);
      if (!l || l.status !== 'paid') { skipped++; continue; }
      const cur = effectiveStage(l);
      if (cur !== t.rule.from) { skipped++; continue; }
      const hist = Array.isArray(l.shipHistory) ? l.shipHistory : [];
      const last = hist.length ? Date.parse(hist[hist.length - 1].at || '') : 0;
      const entered = last || Date.parse(l.paidAt || '') || t.paidMs;
      if (entered >= t.slot) { skipped++; continue; } // entrou na etapa depois do horário de hoje: espera o de amanhã
      const r = await setShipStage(env, t.sid, { stage: t.rule.to, note: 'Atualização automática' }, deps);
      if (r && r.ok && r.advanced) advanced++; else skipped++;
    } catch (e) { errors++; console.error('autoAdvanceShipping:', e && e.message); }
  }
  return { ok: true, candidates: todo.length, advanced, skipped, errors };
}
