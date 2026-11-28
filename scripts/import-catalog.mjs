// Importa o catálogo de um CSV (exportação do SAP Commerce, feed do Google Merchant ou planilha) para data/products.json
// Uso: node scripts/import-catalog.mjs catalogo.csv
// Colunas aceitas (cabeçalho, em qualquer ordem; separador "," ou ";"):
//   id, marca, modelo, largura, perfil, aro, carga, velocidade, tipo, sku, preco, preco_de, estoque, imagem, descricao, ativo
// preco e preco_de em reais ("619,90" ou "619.90"). Ajuste o mapa COLS se a exportação vier com outros nomes.
import fs from 'node:fs';
const file = process.argv[2]; if (!file) { console.error('Informe o CSV: node scripts/import-catalog.mjs catalogo.csv'); process.exit(1); }
const txt = fs.readFileSync(file, 'utf8').replace(/^﻿/, '');
const sep = (txt.split('\n')[0].match(/;/g) || []).length > (txt.split('\n')[0].match(/,/g) || []).length ? ';' : ',';
const rows = []; let row = [], cur = '', q = false;
for (let i = 0; i < txt.length; i++) {
  const c = txt[i];
  if (q) { if (c === '"') { if (txt[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
  else if (c === '"') q = true; else if (c === sep) { row.push(cur); cur = ''; }
  else if (c === '\n') { row.push(cur.replace(/\r$/, '')); cur = ''; if (row.some(x => x.trim())) rows.push(row); row = []; } else cur += c;
}
if (cur || row.length) { row.push(cur); rows.push(row); }
const COLS = { id: ['id', 'codigo', 'code'], marca: ['marca', 'brand'], modelo: ['modelo', 'model', 'nome'], largura: ['largura', 'width'], perfil: ['perfil', 'profile', 'altura'], aro: ['aro', 'rim'], carga: ['carga', 'indice_carga', 'load'], velocidade: ['velocidade', 'indice_velocidade', 'speed'], tipo: ['tipo', 'categoria', 'type'], sku: ['sku', 'ean', 'gtin'], preco: ['preco', 'price', 'preco_por'], preco_de: ['preco_de', 'regular', 'compare'], estoque: ['estoque', 'stock', 'quantidade'], imagem: ['imagem', 'image', 'image_link'], descricao: ['descricao', 'description'], ativo: ['ativo', 'active'] };
const head = rows[0].map(h => h.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '_'));
const col = k => head.findIndex(h => COLS[k].includes(h));
const money = s => { const t = String(s || '').replace(/[^\d,.-]/g, ''); if (!t) return 0; const n = t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t; return Math.round(parseFloat(n) * 100) || 0; };
const out = []; let skipped = 0;
for (const r of rows.slice(1)) {
  const g = k => { const i = col(k); return i < 0 ? '' : (r[i] || '').trim(); };
  const p = { id: g('id') || g('sku'), brand: g('marca'), model: g('modelo'), width: parseInt(g('largura'), 10), profile: parseInt(g('perfil'), 10), rim: parseInt(g('aro'), 10), load: g('carga'), speed: g('velocidade'), type: g('tipo') || 'Passeio', sku: g('sku'), price: money(g('preco')), regular: money(g('preco_de')), stock: g('estoque') === '' ? null : parseInt(g('estoque'), 10), image: g('imagem') || '', desc: g('descricao'), active: !/^(0|n|nao|false)$/i.test(g('ativo') || '1') };
  if (!p.id || !p.brand || !(p.width > 0) || !(p.rim > 0) || !(p.price > 0)) { skipped++; continue; }
  if (!p.regular || p.regular < p.price) p.regular = p.price;
  out.push(p);
}
fs.writeFileSync('data/products.json', JSON.stringify(out, null, 1));
console.log('importados', out.length, 'ignorados (faltam id/marca/medida/preço)', skipped);
