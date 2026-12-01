'use strict';
/**
 * Carregado antes do server.js nos testes (`node -r tests/unit/_stub-saidas.js server.js`): nada sai do servidor de teste.
 *   - notificações no aparelho: o envio (src/webpush.js → enviar) só anota em STUB_PUSH_LOG (uma linha JSON por aviso);
 *   - site da Tea Shop: `fetch` para www.teashop.com.br devolve um catálogo de mentira e anota em STUB_SITE_LOG;
 *     qualquer outro endereço de fora é recusado (o teste falha em vez de sair para a internet).
 * Não é um arquivo de teste (o `npm test` roda só *.test.js).
 */
const fs = require('fs');
const path = require('path');

const anotar = (arq, obj) => { if (arq) fs.appendFileSync(arq, JSON.stringify(obj) + '\n'); };

const W = require(path.join(__dirname, '../../src/webpush'));
W.enviar = async (ap, corpo) => { anotar(process.env.STUB_PUSH_LOG, { ap: ap.id, ...corpo }); return { ok: true, status: 201 }; };

const PRODUTOS = [
  { id: 1, title: 'Earl Grey - Tea Shop', handle: 'earl-grey', product_type: 'Chá', images: [{ src: 'https://cdn.shopify.com/s/files/earl.jpg' }],
    variants: [{ id: 11, title: '100g', sku: '00406', price: '49.90', compare_at_price: '59.90', available: true }] },
  { id: 2, title: 'Caneca Azul', handle: 'caneca-azul', product_type: 'Acessórios', images: [],
    variants: [{ id: 21, title: 'Default Title', sku: '9001', price: '79.00', compare_at_price: null, available: false }] },
];
const fetchDeVerdade = globalThis.fetch;
globalThis.fetch = async (url, opt) => {
  const u = new URL(String(url));
  if (u.hostname === '127.0.0.1' || u.hostname === 'localhost') return fetchDeVerdade(url, opt);
  if (u.hostname === 'www.teashop.com.br' && u.pathname === '/products.json') {
    anotar(process.env.STUB_SITE_LOG, { host: u.hostname, caminho: u.pathname, pagina: u.searchParams.get('page'), ua: (opt && opt.headers && opt.headers['User-Agent']) || '' });
    const pag = +u.searchParams.get('page') || 1;
    return new Response(JSON.stringify({ products: pag === 1 ? PRODUTOS : [] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
  anotar(process.env.STUB_SITE_LOG, { recusado: u.hostname });
  throw new Error(`teste: o servidor tentou sair para ${u.hostname}`);
};

// ZAP-06: a tarefa do robô (src/zapauto.js) recebe do server.js as funções que leem o pacote de /api/dados e o estoque.
// Sem o serviço do WhatsApp ela não roda; aqui, com STUB_ZAPAUTO_LOG, as funções de verdade que o server.js passou são
// chamadas uma vez para cada loja (com a conta da própria tela por cima do pacote) e o resultado vai para o arquivo.
if (process.env.STUB_ZAPAUTO_LOG) {
  const ZA = require(path.join(__dirname, '../../src/zapauto'));
  const C = require(path.join(__dirname, '../../src/config'));
  const original = ZA.iniciar;
  ZA.iniciar = (deps) => {
    setTimeout(async () => {
      for (const loja of C.get().lojas) {
        try {
          const d = await deps.corpo(loja);
          const corpo = d.json();
          const disp = await deps.disponivel(loja.id);
          const val = deps.validade(loja.id);
          const t = ZA.tela({ loja, corpo, contatos: {}, disponivel: deps.disponivel, validade: deps.validade, agora: Date.now() });
          const lista = t.listaDe({});
          anotar(process.env.STUB_ZAPAUTO_LOG, { loja: loja.id, sig: typeof d.sig === 'string' && d.sig.length > 0, chaves: Object.keys(JSON.parse(corpo)).sort(),
            disp: Array.isArray(disp) ? 'lista' : typeof disp, dispN: Array.isArray(disp) ? disp.length : Object.keys(disp || {}).length,
            lotes: Array.isArray(val && val.lotes), clientes: Array.isArray(lista) ? lista.length : -1 });
        } catch (e) { anotar(process.env.STUB_ZAPAUTO_LOG, { loja: loja.id, erro: String(e && e.message) }); }
      }
    }, 300);
    return original(deps);
  };
}
