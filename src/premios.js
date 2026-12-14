'use strict';
/**
 * Prêmios do programa de Fidelidade (PREMIO-01…, decisão do dono, 14/12/2026): a lista da REDE dos produtos que dá para
 * resgatar e quantos pontos cada um custa. Quem cadastra é só o admin (muda junto com o sistema da franquia); todos os
 * perfis consultam (sem custo nem margem). Fica em dados/premios.json (uma lista para todas as lojas).
 * Na loja, cada prêmio ganha o estoque livre (saldo − reservado), o tipo, o grupo e o que o catálogo sabe do chá
 * (ingredientes, funcionalidades, ficha do site) — a mesma conta da consulta do estoque das Conversas (src/estconversa.js).
 */
const fs = require('fs');
const path = require('path');
const C = require('./config');

const MAX_ITENS = 300;
const MAX_PONTOS = 999;
const arq = () => path.join(C.DATA_DIR, 'premios.json');

/** → { itens: [{ cod, desc, pontos, ativo }], em, por } */
function ler() {
  try {
    const j = JSON.parse(fs.readFileSync(arq(), 'utf8'));
    return { itens: Array.isArray(j.itens) ? j.itens : [], em: j.em || null, por: j.por || null };
  } catch { return { itens: [], em: null, por: null }; }
}

/** confere e limpa a lista vinda da tela; erro em português (Error) quando não serve */
function validar(itens) {
  if (!Array.isArray(itens)) throw new Error('Lista de prêmios inválida.');
  if (itens.length > MAX_ITENS) throw new Error(`No máximo ${MAX_ITENS} prêmios.`);
  const vistos = new Set();
  return itens.map((x, i) => {
    const cod = String((x && x.cod) || '').trim().slice(0, 30);
    const desc = String((x && x.desc) || '').replace(/\s+/g, ' ').trim().slice(0, 120);
    const pontos = Number(x && x.pontos);
    if (!cod || !desc) throw new Error(`Prêmio ${i + 1}: escolha o produto.`);
    if (!Number.isInteger(pontos) || pontos < 1 || pontos > MAX_PONTOS) throw new Error(`${desc}: os pontos têm de ser um número inteiro de 1 a ${MAX_PONTOS}.`);
    if (vistos.has(cod)) throw new Error(`${desc} está duas vezes na lista.`);
    vistos.add(cod);
    return { cod, desc, pontos, ativo: x.ativo !== false };
  });
}

function gravar(itens, por) {
  const lista = validar(itens);
  const antes = ler().itens;
  C.gravarAtomico(arq(), JSON.stringify({ itens: lista, em: new Date().toISOString(), por: String(por || '') }), 0o640);
  // para a auditoria: só contagens (o que entrou, saiu ou mudou de pontos)
  const a = new Map(antes.map((x) => [String(x.cod), x]));
  const d = new Map(lista.map((x) => [x.cod, x]));
  return {
    itens: lista,
    resumo: {
      total: lista.length,
      novos: lista.filter((x) => !a.has(x.cod)).length,
      tirados: antes.filter((x) => !d.has(String(x.cod))).length,
      pontosMudaram: lista.filter((x) => a.has(x.cod) && Number(a.get(x.cod).pontos) !== x.pontos).length,
      ligadoDesligado: lista.filter((x) => a.has(x.cod) && x.ativo !== (a.get(x.cod).ativo !== false)).length,
    },
  };
}

/** "Rooibos Paradise 50G - Fidelidade" → "Rooibos Paradise 50G" (o nome sem o "Fidelidade" do cadastro da franquia) */
const nomeCurto = (desc) => String(desc || '').replace(/\s*[-–]?\s*fidelidade\s*$/i, '').trim();
/** gramas do pacote no nome do prêmio ("50G" → 50), ou null */
const pacoteG = (desc) => { const m = /\b(\d{2,4})\s*G\b/i.exec(String(desc || '')); return m ? Number(m[1]) : null; };

/**
 * Os prêmios na loja: junta a lista com o que a consulta do estoque sabe (estconversa.montar → itens).
 * O prêmio do chá é um código próprio do pacote ("Rooibos Paradise 50G - Fidelidade" = 291031): ele usa o estoque do chá
 * a granel (o código sem o último dígito, 29103 — o mesmo jeito dos pacotes da tabela de preços, EST-CONV-06) e "tem"
 * quando sobra o pacote inteiro (50 g). Os outros usam o próprio código. Sem o produto no estoque: "acabou".
 * Nunca custo nem preço.   todos = true devolve também os desligados (tela do admin)
 */
function naLoja(premios, estItens, { todos = false } = {}) {
  const porCod = new Map((estItens || []).map((x) => [String(x.cod), x]));
  return (premios || []).filter((p) => todos || p.ativo !== false).map((p) => {
    const cod = String(p.cod), g = pacoteG(p.desc);
    let e = porCod.get(cod), granel = false;
    if ((!e || e.un !== 'kg') && g && cod.length > 2) {
      const b = porCod.get(cod.slice(0, -1)) || porCod.get(cod.slice(0, -2));
      if (b && b.un === 'kg') { e = b; granel = true; }
    }
    const base = { cod, desc: p.desc, nomeCurto: nomeCurto(p.desc), pontos: Number(p.pontos), ativo: p.ativo !== false };
    if (!e) return { ...base, situacao: 'acabou', qtd: 0, un: 'un', tipo: '', grupo: '', semEstoque: true };
    const { preco: _p, tamanhos: _t, reservado: _r, cod: codEst, desc: descEst, ...resto } = e;
    const situacao = granel ? (e.qtd * 1000 >= g ? (e.situacao === 'pouco' ? 'pouco' : 'tem') : 'acabou') : e.situacao;
    return { ...resto, ...base, situacao, codEst, descEst, ...(granel ? { pacote: g } : {}) };
  }).sort((a, b) => a.pontos - b.pontos || a.nomeCurto.localeCompare(b.nomeCurto, 'pt-BR'));
}

/**
 * Lê a planilha de prêmios do sistema da franquia (xlsx: colunas Nome, SKU, Pontos e Resgate?; a linha dos títulos pode
 * não ser a primeira) → { itens: [{ cod, desc, pontos, ativo }], ignoradas }. Não grava: a tela mostra o que muda e
 * a pessoa confirma.
 */
async function lerPlanilha(buf) {
  const ExcelJS = require('exceljs');
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(buf); } catch { throw new Error('Não consegui abrir a planilha: envie o arquivo .xlsx exportado do sistema.'); }
  const norm = (v) => String(v == null ? '' : (v && v.text) || (v && v.result) || v).normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
  for (const ws of wb.worksheets) {
    let col = null, itens = [], ignoradas = 0;
    ws.eachRow({ includeEmpty: false }, (row) => {
      const vals = row.values; // 1-based
      if (!col) {
        const ix = (nome) => vals.findIndex((v) => norm(v).replace(/\?/g, '') === nome);
        const c = { nome: ix('nome'), sku: ix('sku'), pontos: ix('pontos'), resgate: ix('resgate') };
        if (c.nome > 0 && c.sku > 0 && c.pontos > 0) col = c;
        return;
      }
      const txt = (i) => { const v = vals[i]; return v == null ? '' : String((v && v.text) || (v && v.result) || v).trim(); };
      const desc = txt(col.nome), cod = txt(col.sku), pontos = Number(txt(col.pontos));
      if (!desc && !cod) return;
      if (!desc || !cod || !Number.isInteger(pontos) || pontos < 1 || pontos > MAX_PONTOS) { ignoradas++; return; }
      itens.push({ cod, desc, pontos, ativo: col.resgate > 0 ? !/^n/i.test(norm(vals[col.resgate])) : true });
    });
    if (col) {
      const vistos = new Set();
      itens = itens.filter((x) => (vistos.has(x.cod) ? (ignoradas++, false) : vistos.add(x.cod)));
      if (itens.length > MAX_ITENS) throw new Error(`A planilha tem mais de ${MAX_ITENS} prêmios.`);
      return { itens, ignoradas };
    }
  }
  throw new Error('Não achei as colunas Nome, SKU e Pontos na planilha.');
}

/** os produtos da loja para escolher um prêmio (só código, nome, grupo e tipo) */
function produtos(estoque, grupos) {
  const TP = require('./tipoprod');
  return ((estoque && estoque.itens) || []).filter((it) => it && it.desc && it.cod != null)
    .map((it) => ({ cod: String(it.cod), desc: String(it.desc).trim(), grupo: (grupos && grupos.get(String(it.cod))) || '', tipo: TP.de(it) }))
    .sort((a, b) => a.desc.localeCompare(b.desc, 'pt-BR'));
}

module.exports = { ler, validar, gravar, naLoja, produtos, lerPlanilha, nomeCurto, pacoteG, MAX_ITENS, MAX_PONTOS };
