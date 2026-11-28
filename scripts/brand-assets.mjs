// Gera logo provisória, favicon e a imagem padrão de pneu (troque pelas artes reais em public/img/site/)
import sharp from 'sharp'; import fs from 'node:fs';
fs.mkdirSync('public/img/site', { recursive: true });
const logo = '<svg xmlns="http://www.w3.org/2000/svg" width="504" height="132"><circle cx="54" cy="66" r="44" fill="#14181f"/><circle cx="54" cy="66" r="22" fill="#fff"/><circle cx="54" cy="66" r="8" fill="#0b4ea2"/><text x="116" y="88" font-family="Arial,Helvetica,sans-serif" font-weight="800" font-size="62" fill="#0b4ea2">Pneu<tspan fill="#14181f">store</tspan></text></svg>';
await sharp(Buffer.from(logo)).png().toFile('public/img/site/logo.png');
await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><circle cx="32" cy="32" r="30" fill="#14181f"/><circle cx="32" cy="32" r="14" fill="#fff"/><circle cx="32" cy="32" r="5" fill="#0b4ea2"/></svg>')).png().toFile('public/img/site/favicon.png');
fs.writeFileSync('public/img/site/pneu.svg', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400"><rect width="400" height="400" fill="#f5f7fa"/><circle cx="200" cy="200" r="150" fill="#14181f"/><circle cx="200" cy="200" r="104" fill="none" stroke="#2b313b" stroke-width="10" stroke-dasharray="14 10"/><circle cx="200" cy="200" r="78" fill="#aab3c0"/><circle cx="200" cy="200" r="52" fill="#7e8897"/><circle cx="200" cy="200" r="14" fill="#14181f"/></svg>');
console.log('assets ok');
