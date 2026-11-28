// Páginas institucionais copiadas do site atual (pneustore-ref/inst) → data/pages.json [{ slug, title, html }]
// Uso: node scripts/import-pages.mjs   (depois: node scripts/fetch-images.mjs para trazer as imagens novas)
import fs from 'node:fs';
const REF = 'pneustore-ref/inst';
const map = fs.existsSync('data/image-map.json') ? JSON.parse(fs.readFileSync('data/image-map.json', 'utf8')) : {};
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const WA = '<p style="margin-top:16px">Dúvidas? Fale com a gente pelo <a href="https://wa.me/5516997648401">WhatsApp (16) 99764-8401</a> ou pelo telefone (47) 3046-2551.</p>';
const fix = h => h
  .replace(/<!-- -->/g, '')
  .replace(/^<ol><li>Home<\/li>[\s\S]*?<\/ol>/, '')
  .replace(/<img[^>]*newsletter[^>]*>/gi, '')
  .replace(/<img[^>]*-MOB-[^>]*>/g, '') // o site tem versão celular e desktop da mesma imagem; fica a de desktop
  .replace(/src="([^"]+)"/g, (m, u) => { u = u.replace(/&amp;/g, '&').replace(/\?w=\d+&q=\d+$/, ''); return `src="${esc(map[u] || map[u.replace(/ /g, '%20')] || u)}" loading="lazy" style="max-width:100%;height:auto"`; })
  .replace(/(<img[^>]+>)\s*\1/g, '$1')
  .replace(/href="(https:\/\/static\.verumcommerce\.com\.br\/[^"]+)"/g, (m, u) => `href="${esc(map[u] || map[u.replace(/ /g, '%20')] || u)}"`)
  .replace(/href="https:\/\/www\.pneustore\.com\.br\//g, 'href="/')
  .replace(/\n+/g, '\n').trim();

const pages = [];
const cap = JSON.parse(fs.readFileSync(`${REF}/pages.json`, 'utf8'));
const TITLES = { '/politica-de-garantia': 'Política de garantia', '/politica-de-privacidade': 'Política de privacidade', '/informacao-tecnica-pneus': 'Informações técnicas de pneus', '/politica-de-troca-e-devolucao': 'Política de troca e devolução', '/montagem-em-parceiros': 'Montagem em nossos parceiros', '/protect': 'PneuStore Protect', '/nossas-lojas': 'Nossas lojas', '/vitrine-servicos': 'Serviços para seu veículo' };
for (const p of cap) {
  if (!TITLES[p.path] || !p.html) continue;
  let h = fix(p.html).replace(/^<h1>[^<]*<\/h1>/, ''); // o título já vem do layout
  if (p.path === '/nossas-lojas') h = h.replace(/<h3>Encontre a PNEUSTORE[\s\S]*$/, '') + '<h3>Encontre a PNEUSTORE mais próxima de você</h3><p>Mais de 120 lojas em todas as regiões do Brasil. Para saber a loja mais perto, agendar instalação ou serviços, fale com a gente:</p>' + WA;
  if (p.path === '/vitrine-servicos') h = h.replace(/\* Categoria[\s\S]*$/, '') + '<p>Para contratar montagem, balanceamento, alinhamento e outros serviços na sua região, fale com a gente:</p>' + WA;
  pages.push({ slug: p.path.slice(1), title: TITLES[p.path], html: h });
}

// FAQ: perguntas e respostas de cada tema (vêm do JSON-LD FAQPage da página)
const THEMES = [['lgpd', 'LGPD'], ['pagamento', 'Pagamento'], ['produtos', 'Produtos'], ['entrega', 'Entrega'], ['servicos', 'Serviços'], ['minha-conta', 'Minha conta'], ['outros', 'Outros']];
const nav = cur => `<p>Como podemos te ajudar? Explore as áreas de ajuda.</p><p class="faq-nav" style="display:flex;flex-wrap:wrap;gap:8px;margin:12px 0 20px">${THEMES.map(([s, n]) => `<a href="/faq/${s}" style="padding:6px 14px;border:1px solid ${s === cur ? 'var(--p)' : '#d9d9d9'};border-radius:6px;color:var(--p)${s === cur ? ';background:var(--p-light)' : ''}">${n}</a>`).join('')}</p>`;
pages.push({ slug: 'faq', title: 'Perguntas frequentes', html: nav('') + WA });
for (const [s, n] of THEMES) {
  const f = `${REF}/faq-${s}.txt`; if (!fs.existsSync(f)) continue;
  const t = fs.readFileSync(f, 'utf8');
  const i = t.indexOf('{"@context":"https://schema.org","@type":"FAQPage"');
  let qa = [];
  if (i >= 0) {
    let d = 0, str = false, e = false, j = i;
    for (; j < t.length; j++) { const c = t[j]; if (str) { if (e) e = false; else if (c === '\\') e = true; else if (c === '"') str = false; continue; } if (c === '"') str = true; else if (c === '{') d++; else if (c === '}') { d--; if (!d) break; } }
    try { qa = JSON.parse(t.slice(i, j + 1)).mainEntity.map(q => [q.name, (q.acceptedAnswer || {}).text || '']); } catch (err) { }
  }
  const body = qa.map(([q, a]) => `<details style="border-bottom:1px solid #f0f0f0;padding:12px 0"><summary style="cursor:pointer;font-weight:700;color:rgba(0,0,0,.88)">${esc(q)}</summary>${a.trim().split(/\n{2,}/).map(x => `<p style="margin-top:8px">${esc(x).replace(/\n/g, '<br>')}</p>`).join('')}</details>`).join('');
  pages.push({ slug: `faq/${s}`, title: `Perguntas frequentes: ${n}`, html: nav(s) + (body || '<p>Sem perguntas nesta área.</p>') + WA });
}
fs.writeFileSync('data/pages.json', JSON.stringify(pages, null, 1));
const cdn = [...new Set((JSON.stringify(pages).match(/https:\/\/static\.verumcommerce\.com\.br\/[^"\\]+/g) || []))];
fs.writeFileSync('pneustore-ref/inst/cdn-pages.json', JSON.stringify(cdn));
console.log('páginas', pages.length, pages.map(p => p.slug).join(' '), '| imagens a baixar', cdn.length);
