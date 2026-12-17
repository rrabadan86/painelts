'use strict';
/* KIT-08 (16/12/2026): robô que LÊ a Composição dos Produtos Compostos do AppNext (coletor/nextsoft_compostos.py,
   tipo "compostos" no coletor). Só leitura: o único clique abre o detalhe (ou troca a página da tabela da Composição) e passa
   por clicar_seguro, que recusa Salvar/Concluir/Homologar/Excluir…; nada é digitado além do login; diagnóstico sem campos
   pessoais; roda sozinho junto do preço de tabela no máximo uma vez a cada 7 dias. */
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const RAIZ = path.join(__dirname, '../..');
const ler = (f) => fs.readFileSync(path.join(RAIZ, f), 'utf8');

test('KIT-08: o Dockerfile copia o robô e src/coletor.js exporta compostos (rota /compostos/)', () => {
  const doc = ler('coletor/Dockerfile');
  const copiados = (doc.match(/^COPY (.+) \.\/$/m) || [, ''])[1].split(/\s+/);
  assert.ok(copiados.includes('nextsoft_compostos.py'), 'nextsoft_compostos.py fora do COPY do Dockerfile');
  const col = require('../../src/coletor');
  assert.strictEqual(typeof col.compostos, 'function');
  assert.match(ler('src/coletor.js'), /chamar\(`\/compostos\/\$\{encodeURIComponent\(lojaId\)\}`, \{ method: 'POST'/);
  const py = ler('coletor/coletor.py');
  assert.match(py, /SCRIPT_COMPOSTOS = Path\(os\.getenv\("COLETOR_SCRIPT_COMPOSTOS", Path\(__file__\)\.with_name\("nextsoft_compostos\.py"\)\)\)/);
  assert.match(py, /if self\.path\.startswith\("\/compostos\/"\)/);
  assert.match(py, /"nextsoft_compostos\.py": "composição dos produtos compostos"/);
  assert.match(py, /"cadastro" \/ "compostos\.json"/);
  assert.match(py, /"cadastro" \/ "compostos-diag\.json"/);
  assert.match(py, /COMPOSTOS_DIAS = 7/);
  assert.match(py, /if SCRIPT_COMPOSTOS\.exists\(\) and compostos_velha:/, 'roda junto do preço de tabela só quando a leitura tem mais de 7 dias');
});

test('KIT-08: o robô só lê — todo clique passa por clicar_seguro, nada é digitado e o diagnóstico tira os campos pessoais', () => {
  const py = ler('coletor/nextsoft_compostos.py');
  const codigo = py.split('\n').filter((l) => !l.trim().startsWith('#')).join('\n');
  assert.doesNotMatch(codigo, /\.fill\(|\.press\(|\.type\(|keyboard\./, 'o robô dos compostos não digita nada (o login é o do robô do caixa)');
  const cliques = codigo.split('\n').filter((l) => /\.click\(/.test(l));
  assert.deepStrictEqual(cliques.map((l) => l.trim()), ['el.click(timeout=10_000)'], 'o único .click( é o de dentro de clicar_seguro');
  const seguro = py.slice(py.indexOf('def clicar_seguro'), py.indexOf('def ler_composicao_tela'));
  assert.match(seguro, /if PERIGO\.search\(d or ""\):\s*\n\s*raise/);
  for (const p of ['Salvar', 'Concluir', 'Homologar', 'Excluir', 'Inativar', 'fa-trash']) {
    const re = new RegExp(py.match(/PERIGO = re\.compile\(r"([^"]+)"\s*\n\s*r"([^"]+)"/).slice(1).join(''), 'i');
    assert.ok(re.test(p), `PERIGO não recusa ${p}`);
  }
  assert.match(py, /PESSOAL = re\.compile\(r"usuario\|.*cpf\|cnpj\|cliente.*\|parceiro"/);
  // os cabeçalhos do pedido (podem ter o token da sessão) nunca vão para o diagnóstico
  assert.match(py, /diag\["moldes"\] = \[\{"caminho": urlsplit\(m\["url"\]\)\.path, "chave": m\["chave"\], "metodo": m\["metodo"\], "tem_itens": m\["tem_itens"\]\}/);
});

test('KIT-08: linha da tabela e registro da API viram item ("0,020" → 0.02, "Sim" → true), filtro do granel e moldes', (t) => {
  if (spawnSync('python3', ['--version']).status !== 0) { t.skip('sem python3'); return; }
  // as funções puras não precisam do Playwright (o módulo só importa o navegador dentro do main)
  const prog = `
import sys, json
sys.path.insert(0, ${JSON.stringify(path.join(RAIZ, 'coletor'))})
import nextsoft_compostos as c
cab = ["Código", "Cód. de Barras", "Nome", "Unidade", "Quantidade", "Permite Escolha"]
out = {
  "linhas": [c.item_da_linha(cab, ["28002", "7890000000001", "Cocktail De Frutas", "Quilograma", "0,020", "Não"]),
             c.item_da_linha(cab, ["82445", "", "Etiquetas", "Unidade", "5,000", "Sim"]),
             c.item_da_linha([], ["70032", "", "Minitin Prateada", "Unidade", "1,000", "Não"])],
  "nums": [c.num_br(x) for x in ["0,020", "1,000", "1.000,5", "5", 3, "", None, "abc", float("nan"), float("inf"), True]],
  "sim": [c.sim(x) for x in ["Sim", "sim", "Não", "", None, True, False, 1, 0]],
  "un": [c.unidade(x) for x in ["Unidade", "UN", "Quilograma", "KG", "Litro"]],
  "api": c.achar_itens({"id": 9, "nome": "Set Vitamins", "composicao": [
      {"produto": {"codigo": 82444, "nome": "Caixa Set Vitamins"}, "unidadeMedida": {"sigla": "UN"}, "quantidade": 1, "permiteEscolha": False},
      {"codigoProduto": "29112", "nomeProduto": "Rooibos Lemon Pie", "unidade": "Quilograma", "quantidade": "0,020", "permiteEscolha": "Sim"}]}),
  "minmax": c.min_max_do_texto("Composição Opções de Escolha MIN: 0 | MAX: 2 Código Nome"),
  "granel": [c.eh_granel(*x) for x in [("290011", "Chá Verde 50G"), ("290015", "Chá Verde 1Kg"), ("290016", "Chá Verde 50G"), ("75070", "Set Vitamins"), ("290012", "Kit Presente")]],
  "filtro": [k["cod"] for k in c.escolher([{"cod": "290011", "nome": "Chá 50G"}, {"cod": "75070", "nome": "Set Vitamins"}, {"cod": "75071", "nome": "Kit"}], "padrao", 400)],
  "filtro_lista": [k["cod"] for k in c.escolher([{"cod": "290011", "nome": "Chá 50G"}, {"cod": "75070", "nome": "Set"}], "290011", 400)],
  "filtro_max": len(c.escolher([{"cod": str(i), "nome": "x"} for i in range(10)], "todos", 3)),
  "amostra": [k["cod"] for k in c.escolher([{"cod": "75070", "nome": "Set"}] + [{"cod": f"29{i:03d}1", "nome": f"Chá {i} 50G"} for i in range(10)] + [{"cod": "290015", "nome": "Chá 1Kg"}], "padrao", 400, 3)],
  "gramas": [c.gramas_pacote(x) for x in ["Chá Verde 250G", "Chá 1Kg", "Set Vitamins"]],
  "molde": [c.molde("https://api.exemplo/api/v1/produtos-compostos/5512/itens?x=1", 5512), c.molde("https://a/b?id=5512&t=2", "5512"), c.molde("https://a/b/15512", "5512")],
}
print(json.dumps(out, allow_nan=False))
`;
  const r = spawnSync('python3', ['-c', prog], { encoding: 'utf8' });
  assert.strictEqual(r.status, 0, r.stderr);
  const o = JSON.parse(r.stdout.trim());
  assert.deepStrictEqual(o.linhas, [
    { cod: '28002', nome: 'Cocktail De Frutas', un: 'Quilograma', qtd: 0.02, escolha: false },
    { cod: '82445', nome: 'Etiquetas', un: 'Unidade', qtd: 5, escolha: true },
    { cod: '70032', nome: 'Minitin Prateada', un: 'Unidade', qtd: 1, escolha: false },
  ]);
  assert.deepStrictEqual(o.nums, [0.02, 1, 1000.5, 5, 3, 0, 0, 0, 0, 0, 0], 'nunca NaN nem infinito');
  assert.deepStrictEqual(o.sim, [true, true, false, false, false, true, false, true, false]);
  assert.deepStrictEqual(o.un, ['Unidade', 'Unidade', 'Quilograma', 'Quilograma', 'Litro']);
  assert.deepStrictEqual(o.api, [
    { cod: '82444', nome: 'Caixa Set Vitamins', un: 'Unidade', qtd: 1, escolha: false },
    { cod: '29112', nome: 'Rooibos Lemon Pie', un: 'Quilograma', qtd: 0.02, escolha: true },
  ]);
  assert.deepStrictEqual(o.minmax, [0, 2]);
  assert.deepStrictEqual(o.granel, [true, true, false, false, false]);
  assert.deepStrictEqual(o.filtro, ['75070', '75071'], 'padrão: todos menos os pacotes de chá a granel');
  assert.deepStrictEqual(o.filtro_lista, ['290011']);
  assert.strictEqual(o.filtro_max, 3, 'COMPOSTOS_MAX limita');
  // EMB-CONF-01: mais 3 pacotes de cada tamanho, espalhados pela lista e sempre os mesmos (para conferir a embalagem)
  assert.deepStrictEqual(o.amostra, ['75070', '290001', '290041', '290091', '290015']);
  assert.deepStrictEqual(o.gramas, [250, 1000, null]);
  assert.deepStrictEqual(o.molde, ['https://api.exemplo/api/v1/produtos-compostos/{ID}/itens?x=1', 'https://a/b?id={ID}&t=2', null]);
});
