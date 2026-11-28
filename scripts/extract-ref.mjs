// Lê a referência salva do site atual (pneustore-ref/) e gera data/site.json: banners, menus, marcas, categorias, rodapé.
// Uso: node scripts/extract-ref.mjs
import fs from 'node:fs';
const REF = 'pneustore-ref';
const html = f => fs.readFileSync(`${REF}/html/${f}.html`, 'utf8').replace(/<script[\s\S]*?<\/script>/g, '').replace(/<style[\s\S]*?<\/style>/g, '');
const dec = s => String(s || '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').trim();
const text = s => dec(s.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '));
const rel = u => { u = dec(u); try { const x = new URL(u, 'https://www.pneustore.com.br'); return x.host === 'www.pneustore.com.br' ? x.pathname + x.search : x.href; } catch { return u; } };
const cdn = u => dec(u).replace(/\?.*$/, '');

const home = html('home-1440');

// Banners principais (carrossel): link, texto alternativo e as 3 versões (desktop, tablet, celular)
const banners = [];
for (const m of home.matchAll(/<div class="swiper-slide[^"]*"[^>]*><div class="w-full"><div class="home_main_carousel_content_style[^"]*"><a[^>]*href="([^"]*)"[^>]*>[\s\S]*?<source media="\(min-width: 1025px\)" srcset="([^"]+)"><source media="\(min-width: 768px\)" srcset="([^"]+)"><img[^>]*src="([^"]+)"[^>]*alt="([^"]*)"/g)) {
  const b = { href: rel(m[1]), desk: cdn(m[2]), tab: cdn(m[3]), mob: cdn(m[4]), alt: dec(m[5]) };
  if (!banners.some(x => x.desk === b.desk)) banners.push(b);
}

// Testeira (faixa de promoção no topo)
const testeira = { desk: cdn((home.match(/(https:\/\/static\.verumcommerce\.com\.br\/[^"]*testeira-1600[^"]*)/) || [])[1]), mob: cdn((home.match(/(https:\/\/static\.verumcommerce\.com\.br\/[^"]*testeira-800[^"]*)/) || [])[1]), alt: dec((home.match(/testeira-1600[^"]*"\s+alt="([^"]*)"/) || [])[1]) };

// Marcas (carrossel "Nossas marcas")
const brands = [];
for (const m of home.matchAll(/<a[^>]*href="(\/marca\/[^"]+)"[^>]*>[\s\S]{0,600}?<img[^>]*alt="Imagem de marca: ([^"]+)"[^>]*src="([^"]+)"/g)) brands.push({ href: m[1], name: dec(m[2]), img: cdn(m[3]) });
if (!brands.length) for (const m of home.matchAll(/<img[^>]*src="([^"]+)"[^>]*alt="Imagem de marca: ([^"]+)"/g)) brands.push({ name: dec(m[2]), img: cdn(m[1]) });

// Categorias ("Navegue por categoria")
const cats = [];
for (const m of home.matchAll(/<a[^>]*href="([^"]+)"[^>]*>(?:(?!<\/a>)[\s\S]){0,800}?alt="Navegar para categoria: ([^"]+)"[^>]*src="([^"]+)"/g)) cats.push({ href: rel(m[1]), name: dec(m[2]), img: cdn(m[3]) });
if (!cats.length) for (const m of home.matchAll(/<img[^>]*src="([^"]+)"[^>]*alt="Navegar para categoria: ([^"]+)"/g)) cats.push({ name: dec(m[2]), img: cdn(m[1]) });

// Banner do meio
const mid = (() => { const m = home.match(/<a[^>]*href="([^"]+)"[^>]*>(?:(?!<\/a>)[\s\S]){0,600}?alt="Banner Frete Gr[^"]*"[^>]*src="([^"]+)"/) || home.match(/<img[^>]*src="([^"]+)"[^>]*alt="(Banner Frete Gr[^"]*)"/); return m ? { href: m[2] && m[2].startsWith('http') ? rel(m[1]) : rel(m[1]), img: cdn(m[2] && m[2].startsWith('http') ? m[2] : m[1]) } : null; })();

// Menus do cabeçalho (cada um capturado com o submenu aberto)
const menu = [];
const top = [...home.matchAll(/<a href="([^"]+)"(?: aria-controls="controls-([^"]+)")?[^>]*class="btn btn-ghost !px-\[15px\][^"]*"[^>]*>([^<]+)</g)].map(m => ({ name: dec(m[3]), href: rel(m[1]), id: m[2] }));
const files = { Pneus: 'menu-pneus-1440', 'Acessórios': 'menu-acessorios-1440', Rodas: 'menu-rodas-1440', Marcas: 'menu-marcas-1440', 'Serviços': 'menu-servicos-1440' };
for (const t of top) {
  const item = { name: t.name, href: t.href, groups: [] };
  const f = files[t.name];
  if (f && fs.existsSync(`${REF}/html/${f}.html`)) {
    const s = html(f);
    const i = s.indexOf(`id="controls-${t.name}"`);
    if (i > 0) {
      const end = s.indexOf('</nav>', i);
      const block = s.slice(i, end);
      // grupos: título em negrito + itens
      const parts = block.split(/<div class="flex flex-col items-start !px-\[16px\] gap-\[8px\]">(?=<a[^>]*><span class="[^"]*font-bold)/).slice(1);
      if (parts.length) {
        for (const p of parts) {
          const h = p.match(/<a href="([^"]+)"[^>]*><span class="[^"]*font-bold[^"]*">([^<]+)<\/span>/);
          const items = [...p.matchAll(/<a href="([^"]+)"[^>]*><span class="text-left[^"]*">([^<]+)<\/span>/g)].map(m => ({ name: dec(m[2]), href: rel(m[1]) }));
          if (h) item.groups.push({ name: dec(h[2]), href: rel(h[1]), items });
        }
      } else {
        const items = [...block.matchAll(/<a href="([^"]+)"[^>]*>(?:<span[^>]*>)?([^<]+)</g)].map(m => ({ name: dec(m[2]), href: rel(m[1]) })).filter(x => x.name);
        item.groups.push({ name: '', items });
      }
    }
  }
  menu.push(item);
}

// Links institucionais do rodapé
const foot = {};
const fsec = home.slice(home.indexOf('Institucional'));
for (const sec of ['Institucional', 'Ajuda', 'Serviço']) {
  const i = fsec.indexOf('>' + sec + '<'); if (i < 0) continue;
  const chunk = fsec.slice(i, i + 4000);
  const stop = chunk.search(/<\/ul>|<\/nav>/);
  foot[sec] = [...chunk.slice(0, stop > 0 ? stop : 2500).matchAll(/<a[^>]*href="([^"]+)"[^>]*>([^<]+)</g)].map(m => ({ name: dec(m[2]), href: rel(m[1]) }));
}

const out = { testeira, banners, brands, cats, mid, menu, foot };
fs.writeFileSync('data/site.json', JSON.stringify(out, null, 1));
console.log('banners', banners.length, 'marcas', brands.length, 'categorias', cats.length, 'menu', menu.map(m => m.name + ':' + m.groups.length).join(' '), 'rodapé', Object.keys(foot).map(k => k + ':' + foot[k].length).join(' '));
