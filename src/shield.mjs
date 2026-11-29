// Proteção no navegador: impede abrir a loja dentro de iframe de outro site (clone/golpe).
// (O redirecionamento para www.pneustore.com.br quando o endereço era outro foi retirado a pedido do dono: o site funciona em qualquer domínio.)
export const SHIELD = `<script>(function(){try{if(window.top!==window.self){window.top.location=window.self.location}}catch(e){}})();</script>`;
