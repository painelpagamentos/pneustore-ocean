import fs from 'node:fs';
// DADOS DA LOJA: confira e ajuste antes da virada (razão social, CNPJ, endereço, WhatsApp, Instagram).
export const SITE = {
  name: 'Pneustore', url: process.env.SITE_URL || 'https://www.pneustore.com.br',
  wa: 'https://wa.me/5500000000000?text=Olá+Pneustore', ig: 'https://www.instagram.com/',
  hours: 'seg. a sex. 8h às 18h', company: '[RAZÃO SOCIAL]', cnpj: '[CNPJ]', addr: '[ENDEREÇO DA LOJA]'
};
export const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const brl = c => 'R$ ' + (c / 100).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
export const read = f => JSON.parse(fs.readFileSync(f, 'utf8'));
export const slugify = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
// Parcelas (só informativo no site; o checkout é Pix): ajuste se decidirem por cartão.
export const PIX_OFF = Number(process.env.PIX_OFF || 0); // % de desconto no Pix (0 = sem desconto)
export const pixPrice = c => (PIX_OFF ? Math.round(c * (100 - PIX_OFF) / 100) : c);
export const medida = p => `${p.width}/${p.profile} R${p.rim}`;
export const medidaSlug = p => `${p.width}-${p.profile}-r${p.rim}`;
export const imgOf = p => p.image || '/img/site/pneu.svg';

export function loadData() {
  const products = read('data/products.json').filter(p => p.active !== false);
  products.forEach(p => {
    p.id = String(p.id); p.slug = p.slug || slugify(`${p.brand} ${p.model} ${medida(p)} ${p.load || ''}${p.speed || ''}`);
    p.medida = medida(p); p.mslug = medidaSlug(p); p.bslug = slugify(p.brand);
    p.title = `Pneu ${p.brand} ${p.model} ${p.width}/${p.profile} R${p.rim}${p.load ? ' ' + p.load + (p.speed || '') : ''}`;
    p.inStock = (p.stock == null ? 1 : p.stock) > 0;
  });
  const group = key => { const m = new Map(); products.forEach(p => { const k = p[key]; if (!m.has(k)) m.set(k, []); m.get(k).push(p); }); return m; };
  const medidas = [...group('mslug')].map(([slug, ps]) => ({ slug, name: ps[0].medida, products: ps })).sort((a, b) => b.products.length - a.products.length);
  const marcas = [...group('bslug')].map(([slug, ps]) => ({ slug, name: ps[0].brand, products: ps })).sort((a, b) => a.name.localeCompare(b.name));
  const tipos = [...group('type')].map(([slug, ps]) => ({ slug: slugify(slug || 'outros'), name: slug || 'Outros', products: ps }));
  return { products, medidas, marcas, tipos };
}
