#!/usr/bin/env python3
# Composição dos Produtos Compostos do AppNext (Produtos → Produtos Compostos → detalhe → bloco "Composição"), SÓ LEITURA.
# Serve para o painel custear os kits (ex.: Set Vitamins = caixa + 6 chás de 20 g + latinhas + etiquetas).
#
# Como o formato interno da tela ainda não é conhecido (a tela é SPA e chama uma API), o robô faz como o extrato:
#   1) DIAGNÓSTICO (SAIDA_COMPOSTOS_DIAG): abre a listagem e o detalhe de UM composto (o primeiro da lista, ou o código em
#      COMPOSTOS_DIAG_COD quando está na primeira página), grava os endereços XHR/fetch chamados (só o caminho e os NOMES dos
#      parâmetros), os campos da resposta e até 2 registros de exemplo — sem dado pessoal (PESSOAL) — e o texto visível do
#      bloco Composição. É isso que o dono manda para ajustar a leitura.
#   2) LEITURA (SAIDA_COMPOSTOS): repete o pedido da API do detalhe trocando o id do produto (mesmos cabeçalhos do pedido que a
#      própria tela fez, como o extrato). Se a API não for reconhecível, abre o detalhe de cada composto pelo endereço (#/…)
#      e lê a tabela da Composição na tela, todas as páginas. Sem reconhecer nada: grava só o diagnóstico, ok=false e o
#      motivo, e sai com código 0 (não quebra a coleta).
# Filtro (COMPOSTOS_FILTRO): "padrao" = todos menos os pacotes de chá a granel (o painel já custeia esses), mais uma amostra
# deles (COMPOSTOS_AMOSTRA_PACOTES por tamanho, padrão 4) para conferir a embalagem (EMB-CONF-01); "todos"; ou uma
# lista de códigos separados por vírgula. Limite de segurança COMPOSTOS_MAX (padrão 400) e pausa COMPOSTOS_PAUSA_MS.
# O único clique é para ABRIR o detalhe de um composto (e trocar de página dentro da tabela da Composição): nunca Salvar,
# Concluir, Homologar, Excluir, Inativar nem nada que grave (`clicar_seguro` recusa). Nada é digitado além do login.
import json
import math
import os
import re
import sys
import time
import traceback
from datetime import datetime
from pathlib import Path
from urllib.parse import parse_qsl, quote, urlencode, urlsplit, urlunsplit

os.environ.setdefault("SAIDA_ARQUIVO", str(Path.cwd() / "_nao_usado.xlsx"))
sys.path.insert(0, str(Path(__file__).resolve().parent))

log = print
step = print
HASH_LISTA = "#/loja/produtos/produtos-compostos"
PESSOAL = re.compile(r"usuario|usuário|operador|login|e-?mail|cpf|cnpj|cliente|telefone|celular|senha|token|responsavel|responsável|parceiro", re.I)
# o que nunca pode ser clicado (botão, link ou ícone): grava, apaga ou muda o cadastro
PERIGO = re.compile(r"salv|conclu|homolog|exclu|remov|inativ|desativ|\bativar|apag|delet|duplic|copi|clon|trash|lixeira|"
                    r"cancel|gravar|confirm|novo|nova|adicionar|incluir|importar|btn-danger|fa-plus|fa-ban|fa-times", re.I)
PARAM_OK = re.compile(r"^(situacao|ordenarPor|ordenarDirecao|pagina|tamanhoPagina|page|pageSize|tipo)$")
TAM_LISTA = 200
TEMPLATES_MAX = 4

# nomes de campo prováveis (o formato real vem do diagnóstico)
K_ID = ("id", "produtoId", "idProduto", "produtoCompostoId", "idProdutoComposto", "uuid", "guid")
K_COD = ("codigoProduto", "codProduto", "codigoInterno", "codigo", "cod", "codigoItem", "sku", "referencia")
K_NOME = ("nomeProduto", "produtoNome", "nome", "descricaoProduto", "descricao", "nomeItem")
K_UN = ("unidadeMedida", "unidade", "unidadeNome", "unidadeDescricao", "unidadeMedidaNome", "unidadeMedidaDescricao",
        "siglaUnidade", "unidadeSigla", "un")
K_QTD = ("quantidade", "qtd", "qtde", "quantity", "quantidadeItem", "quantidadeComposicao", "quantidadeProduto")
K_ESC = ("permiteEscolha", "permiteEscolher", "permiteSelecao", "escolha", "opcional", "eOpcional", "isOpcional")
K_GRUPO = ("grupo", "grupoProduto", "nomeGrupo", "grupoNome", "descricaoGrupo", "grupoDescricao")
K_SUB = ("subgrupo", "subGrupo", "subgrupoProduto", "subGrupoProduto", "nomeSubgrupo", "nomeSubGrupo", "subgrupoNome", "subGrupoNome")
ANINHADO = ("produto", "item", "produtoItem", "produtoComponente", "componente", "produtoFilho", "insumo")
RE_MIN = re.compile(r"^(min|minimo|mínimo|minEscolha|minimoEscolha|quantidadeMinima|opcoesEscolhaMin|minOpcoes|escolhaMin|qtdMinima)$", re.I)
RE_MAX = re.compile(r"^(max|maximo|máximo|maxEscolha|maximoEscolha|quantidadeMaxima|opcoesEscolhaMax|maxOpcoes|escolhaMax|qtdMaxima)$", re.I)
GRANEL_NOME = re.compile(r"(?:\b|\s)(?:50|100|250|500)\s*G\s*$|(?:\b|\s)1\s*KG\s*$", re.I)


# ----------------------------------------------------------------------------------------------- conversões (sem Playwright)
def num_br(v):
    """quantidade do AppNext em número: "0,020" → 0.02, "1.000,5" → 1000.5, 5 → 5.0; inválido → 0.0 (nunca NaN)"""
    if isinstance(v, bool) or v is None:
        return 0.0
    if isinstance(v, (int, float)):
        x = float(v)
    else:
        s = re.sub(r"[^\d,.\-]", "", str(v))
        if "," in s:
            s = s.replace(".", "").replace(",", ".")
        try:
            x = float(s) if s not in ("", "-", ".") else 0.0
        except ValueError:
            x = 0.0
    return x if math.isfinite(x) else 0.0


def sim(v):
    """Permite Escolha: "Sim"/True/"S"/1 → True; o resto → False"""
    if isinstance(v, bool):
        return v
    if isinstance(v, (int, float)):
        return v == 1
    return str(v or "").strip().lower() in ("sim", "s", "true", "1", "yes", "y", "verdadeiro")


def unidade(v):
    """"Unidade" ou "Quilograma" quando a sigla é conhecida; senão o texto que veio"""
    t = str(v or "").strip()
    b = t.lower().rstrip(".")
    if b in ("un", "und", "unid", "unidade", "unidades", "u", "pc", "pç", "peca", "peça"):
        return "Unidade"
    if b in ("kg", "quilo", "quilos", "quilograma", "quilogramas", "kilograma", "kilo"):
        return "Quilograma"
    return t


def texto(v):
    if isinstance(v, dict):
        for k in ("descricao", "nome", "descricaoCompleta", "sigla", "codigo"):
            if v.get(k) not in (None, ""):
                return str(v[k]).strip()
        return ""
    if v is None or isinstance(v, (list, bool)):
        return ""
    if isinstance(v, float) and v.is_integer():
        return str(int(v))
    return str(v).strip()


def pegar(d, nomes, aninhar=True):
    """o primeiro campo da lista (sem diferenciar maiúsculas); depois dentro de produto/item/… (um nível)"""
    if not isinstance(d, dict):
        return None
    baixo = {str(k).lower(): k for k in d}
    for n in nomes:
        k = baixo.get(n.lower())
        if k is not None and d[k] not in (None, ""):
            return d[k]
    if aninhar:
        for a in ANINHADO:
            k = baixo.get(a.lower())
            if k is not None and isinstance(d[k], dict):
                v = pegar(d[k], nomes, False)
                if v not in (None, ""):
                    return v
    return None


def item_de(d):
    """um registro da composição (JSON) → { cod, nome, un, qtd, escolha }"""
    return {"cod": texto(pegar(d, K_COD)), "nome": texto(pegar(d, K_NOME)), "un": unidade(texto(pegar(d, K_UN))),
            "qtd": num_br(pegar(d, K_QTD)), "escolha": sim(pegar(d, K_ESC))}


def _col(cab, regex, evita=None):
    for i, h in enumerate(cab):
        if re.search(regex, h or "", re.I) and not (evita and re.search(evita, h or "", re.I)):
            return i
    return None


def item_da_linha(cab, linha):
    """uma linha da tabela da Composição (tela) → item; cab = títulos das colunas"""
    idx = {"cod": _col(cab, r"^c[óo]d(igo)?\.?$|^c[óo]digo\b", r"barra"), "nome": _col(cab, r"^nome|descri"),
           "un": _col(cab, r"^unid"), "qtd": _col(cab, r"^quant|^qtd"), "esc": _col(cab, r"escolha")}
    if None in (idx["cod"], idx["qtd"]) and len(linha) >= 6:  # Código · Cód. de Barras · Nome · Unidade · Quantidade · Permite Escolha
        idx = {"cod": 0, "nome": 2, "un": 3, "qtd": 4, "esc": 5}

    def cel(k):
        i = idx.get(k)
        return linha[i] if i is not None and i < len(linha) else ""
    return {"cod": texto(cel("cod")), "nome": texto(cel("nome")), "un": unidade(cel("un")), "qtd": num_br(cel("qtd")), "escolha": sim(cel("esc"))}


def min_max_do_texto(t):
    """"Opções de Escolha MIN: 0 | MAX: 0" → (0, 0)"""
    mi = re.search(r"MIN\s*:?\s*(\d+)", t or "", re.I)
    ma = re.search(r"MAX\s*:?\s*(\d+)", t or "", re.I)
    return (int(mi.group(1)) if mi else 0, int(ma.group(1)) if ma else 0)


def eh_granel(cod, nome):
    """pacote de chá a granel: código de 6+ dígitos terminado em 1–5 e nome terminado em 50G/100G/250G/500G/1Kg"""
    c = re.sub(r"\D", "", str(cod or ""))
    return len(c) >= 6 and c[-1] in "12345" and bool(GRANEL_NOME.search(str(nome or "").strip()))


def gramas_pacote(nome):
    """"Chá Verde 250G" → 250; "… 1Kg" → 1000; senão None"""
    m = GRANEL_NOME.search(str(nome or "").strip())
    if not m:
        return None
    t = m.group(0).strip().upper().replace(" ", "")
    return 1000 if t.endswith("KG") else int(re.sub(r"\D", "", t))


def amostra_pacotes(compostos, por_tam):
    """EMB-CONF-01: alguns pacotes de chá a granel de cada tamanho (espalhados pela lista, sempre os mesmos), para o painel
    conferir a embalagem que o AppNext usa com a das Configurações"""
    if por_tam <= 0:
        return []
    tams = {}
    for k in compostos:
        if eh_granel(k.get("cod"), k.get("nome")):
            tams.setdefault(gramas_pacote(k.get("nome")), []).append(k)
    out = []
    for g in sorted(x for x in tams if x):
        lst = sorted(tams[g], key=lambda k: str(k.get("cod")))
        n = len(lst)
        idx = sorted({round(i * (n - 1) / (por_tam - 1)) for i in range(por_tam)}) if por_tam > 1 and n > 1 else [0]
        out += [lst[i] for i in idx]
    return out


def escolher(compostos, filtro, maximo, amostra=0):
    """quais compostos ler: "padrao" (todos menos o granel, mais a amostra de pacotes de cada tamanho), "todos" ou códigos
    separados por vírgula"""
    f = (filtro or "padrao").strip().lower()
    if f in ("", "padrao", "padrão"):
        alvo = [k for k in compostos if not eh_granel(k.get("cod"), k.get("nome"))]
        return alvo[:max(0, maximo)] + amostra_pacotes(compostos, amostra)
    elif f == "todos":
        alvo = list(compostos)
    else:
        quer = {c.strip() for c in f.split(",") if c.strip()}
        alvo = [k for k in compostos if str(k.get("cod")) in quer]
    return alvo[:max(0, maximo)]


def eh_lista_itens(lst):
    """lista de objetos que parece uma composição (tem quantidade e código ou nome)"""
    if not isinstance(lst, list) or not lst or not all(isinstance(x, dict) for x in lst):
        return False
    bons = sum(1 for x in lst if pegar(x, K_QTD) is not None and (pegar(x, K_COD) is not None or pegar(x, K_NOME) is not None))
    return bons * 2 >= len(lst)


def achar_itens(j, prof=0):
    """a lista da composição dentro de uma resposta (preferindo campos com "compos"/"itens" no nome) → [item]"""
    if prof > 5:
        return None
    if eh_lista_itens(j):
        return [item_de(x) for x in j]
    if isinstance(j, dict):
        chaves_ord = sorted(j, key=lambda k: 0 if re.search(r"compos|iten|items|insumo|componente", str(k), re.I) else 1)
        for k in chaves_ord:
            r = achar_itens(j[k], prof + 1)
            if r:
                return r
    return None


def achar_num(j, regex, prof=0):
    if prof > 3 or not isinstance(j, dict):
        return None
    for k, v in j.items():
        if regex.match(str(k)) and isinstance(v, (int, float, str)) and not isinstance(v, bool):
            return int(num_br(v))
    for v in j.values():
        if isinstance(v, dict):
            r = achar_num(v, regex, prof + 1)
            if r is not None:
                return r
    return None


def lista_de(j):
    """a lista de registros de uma resposta (a própria lista ou o primeiro campo que é lista de objetos)"""
    if isinstance(j, list):
        return j
    if isinstance(j, dict):
        for k in ("items", "itens", "data", "dados", "content", "registros", "result", "resultado", "lista"):
            if isinstance(j.get(k), list):
                return j[k]
        for v in j.values():
            if isinstance(v, list) and v and isinstance(v[0], dict):
                return v
    return None


def composto_de(rec):
    """um registro da listagem de compostos → { cod, nome, grupo, sub, _rec } (o _rec fica só na memória)"""
    return {"cod": texto(pegar(rec, K_COD, False)), "nome": texto(pegar(rec, K_NOME, False)),
            "grupo": texto(pegar(rec, K_GRUPO, False)), "sub": texto(pegar(rec, K_SUB, False)), "_rec": rec}


def limpar(v, prof=0):
    """tira campos pessoais e encurta textos (diagnóstico)"""
    if prof > 6:
        return None
    if isinstance(v, dict):
        return {k: limpar(x, prof + 1) for k, x in v.items() if not PESSOAL.search(str(k))}
    if isinstance(v, list):
        return [limpar(x, prof + 1) for x in v[:50]]
    if isinstance(v, str):
        return v[:120]
    return v


def chaves(x, prof=0):
    if isinstance(x, dict) and prof < 4:
        return {k: chaves(v, prof + 1) for k, v in x.items() if not PESSOAL.search(str(k))}
    if isinstance(x, list):
        return [chaves(x[0], prof + 1)] if x else []
    return type(x).__name__


def com_params(url, **troca):
    p = urlsplit(url)
    q = dict(parse_qsl(p.query, keep_blank_values=True))
    for k, v in troca.items():
        if v is None:
            q.pop(k, None)
        else:
            q[k] = v
    return urlunsplit((p.scheme, p.netloc, p.path, urlencode(q), p.fragment))


def molde(url, valor):
    """troca o valor (id ou código) por {ID} num segmento do caminho ou num parâmetro; None se não aparece inteiro"""
    v = str(valor or "")
    if len(v) < 2:
        return None
    p = urlsplit(url)
    partes = p.path.split("/")
    if v in partes:
        caminho = "/".join("{ID}" if s == v else s for s in partes)
        return urlunsplit((p.scheme, p.netloc, caminho, p.query, p.fragment))
    q = parse_qsl(p.query, keep_blank_values=True)
    if any(x == v for _, x in q):
        consulta = "&".join(f"{quote(k)}={'{ID}' if x == v else quote(x)}" for k, x in q)
        return urlunsplit((p.scheme, p.netloc, p.path, consulta, p.fragment))
    return None


def gravar(caminho, dados):
    destino = Path(caminho)
    destino.parent.mkdir(parents=True, exist_ok=True)
    tmp = destino.with_name(f"{destino.name}.{os.getpid()}.tmp")
    tmp.write_text(json.dumps(dados, ensure_ascii=False, allow_nan=False), encoding="utf-8")
    os.chmod(tmp, 0o640)
    tmp.replace(destino)


# ----------------------------------------------------------------------------------------------- tela (Playwright)
JS_COMPOSICAO = r"""() => {
  const norm = (s) => (s || '').replace(/\s+/g, ' ').trim();
  const vis = (e) => !!(e && (e.offsetWidth || e.offsetHeight || e.getClientRects().length));
  document.querySelectorAll('[data-tsc-prox]').forEach((e) => e.removeAttribute('data-tsc-prox'));
  const titulos = [...document.querySelectorAll('h1,h2,h3,h4,h5,h6,legend,label,span,div,strong,b,p,a,li,th')]
    .filter((e) => vis(e) && /^Composi[çc][ãa]o$/i.test(norm(e.innerText)));
  for (const h of titulos) {
    let c = h, tab = null;
    for (let i = 0; i < 8 && c && !tab; i++) {
      c = c.parentElement;
      if (!c) break;
      tab = [...c.querySelectorAll('table')].find((t) => vis(t) && (h.compareDocumentPosition(t) & Node.DOCUMENT_POSITION_FOLLOWING));
    }
    if (!tab) continue;
    const cab = [...tab.querySelectorAll('thead th, thead td')].map((x) => norm(x.innerText));
    const linhas = [...tab.querySelectorAll('tbody tr')].map((tr) => [...tr.querySelectorAll('td')].map((td) => norm(td.innerText)))
      .filter((l) => l.length > 1);
    const prox = [...c.querySelectorAll('a, button, li')].find((e) => {
      if (!vis(e) || tab.contains(e)) return false;
      const t = norm(e.innerText), r = e.getAttribute('aria-label') || e.getAttribute('title') || '';
      const off = e.disabled || /disabled/.test(e.className || '') || /disabled/.test((e.parentElement || {}).className || '');
      return !off && (/^(›|»|>|Próximo|Próxima|Proximo|Proxima)$/i.test(t) || /pr[óo]xim|next/i.test(r));
    });
    if (prox) prox.setAttribute('data-tsc-prox', '1');
    const texto = norm(c.innerText);
    const tot = texto.match(/total de (\d+) registro/i);
    return { texto: texto.slice(0, 3000), cab, linhas, prox: !!prox, total: tot ? +tot[1] : null };
  }
  return null;
}"""

JS_LINHAS_LISTA = r"""() => {
  const norm = (s) => (s || '').replace(/\s+/g, ' ').trim();
  const vis = (e) => !!(e && (e.offsetWidth || e.offsetHeight || e.getClientRects().length));
  const tab = [...document.querySelectorAll('table')].filter(vis).sort((a, b) => b.querySelectorAll('tbody tr').length - a.querySelectorAll('tbody tr').length)[0];
  if (!tab) return null;
  const cab = [...tab.querySelectorAll('thead th, thead td')].map((x) => norm(x.innerText));
  const linhas = [...tab.querySelectorAll('tbody tr')].filter(vis).map((tr) => [...tr.querySelectorAll('td')].map((td) => norm(td.innerText)));
  const acoes = [...tab.querySelectorAll('tbody tr')].slice(0, 1).flatMap((tr) => [...tr.querySelectorAll('a, button, i, span[title]')]
    .map((e) => [e.tagName.toLowerCase(), norm(e.getAttribute('title') || e.getAttribute('aria-label') || e.innerText).slice(0, 40), String(e.className || '').slice(0, 60)]));
  return { cab, linhas: linhas.filter((l) => l.length > 1), acoes };
}"""

# marca na linha do composto (pelo código) o elemento que abre o detalhe: um botão "ver/detalhes/editar" ou a célula do código
JS_MARCAR_ABRIR = r"""(cod) => {
  const norm = (s) => (s || '').replace(/\s+/g, ' ').trim();
  const vis = (e) => !!(e && (e.offsetWidth || e.offsetHeight || e.getClientRects().length));
  document.querySelectorAll('[data-tsc-abrir]').forEach((e) => e.removeAttribute('data-tsc-abrir'));
  const linhas = [...document.querySelectorAll('table tbody tr')].filter(vis);
  const tr = cod ? linhas.find((l) => [...l.querySelectorAll('td')].some((td) => norm(td.innerText) === cod)) : linhas[0];
  if (!tr) return null;
  const desc = (e) => norm([e.getAttribute('title'), e.getAttribute('aria-label'), e.getAttribute('data-original-title'), e.innerText, e.className].join(' '));
  // o detalhe (lupa/olho/"Detalhes"); sem ele, a própria linha (clicar no produto abre "Detalhes de Produto Composto")
  const btn = [...tr.querySelectorAll('a, button')].find((e) => vis(e) && /detalh|visualiz|\bver\b|abrir|fa-eye|fa-search/i.test(desc(e)));
  const tds = [...tr.querySelectorAll('td')];
  const alvo = btn || tds.find((td) => /^\d{2,}$/.test(norm(td.innerText))) || tds[0];
  if (!alvo) return null;
  alvo.setAttribute('data-tsc-abrir', '1');
  return { cod: (tds.find((td) => /^\d{2,}$/.test(norm(td.innerText))) || {}).innerText || '', linha: tds.map((td) => norm(td.innerText)), descricao: desc(alvo).slice(0, 120) };
}"""


def clicar_seguro(loc):
    """o único clique do robô: recusa qualquer coisa que pareça gravar, apagar ou mudar o cadastro"""
    if not loc.count():
        return False
    el = loc.first
    d = el.evaluate("(e) => [e.getAttribute('title'), e.getAttribute('aria-label'), e.getAttribute('data-original-title'), e.innerText, e.className, e.value].join(' ')")
    if PERIGO.search(d or ""):
        raise RuntimeError(f"Recusei clicar em um elemento que pode gravar no AppNext ({(d or '')[:60]}).")
    el.click(timeout=10_000)
    return True


def ler_composicao_tela(page, espera_ms=20_000):
    """a tabela da Composição da tela aberta, todas as páginas → (itens, min, max, texto, total)"""
    fim = time.time() + espera_ms / 1000
    r = None
    while time.time() < fim:
        r = page.evaluate(JS_COMPOSICAO)
        if r and r.get("linhas"):
            break
        page.wait_for_timeout(700)
    if not r:
        return None
    vistos, itens = set(), []
    for _ in range(20):
        for l in r.get("linhas") or []:
            chave = "|".join(l)
            if chave not in vistos and not re.search(r"nenhum registro", chave, re.I):
                vistos.add(chave)
                itens.append(item_da_linha(r.get("cab") or [], l))
        if not r.get("prox") or (r.get("total") is not None and len(itens) >= r["total"]):
            break
        antes = r.get("linhas")
        clicar_seguro(page.locator("[data-tsc-prox='1']"))
        for _ in range(20):
            page.wait_for_timeout(300)
            r = page.evaluate(JS_COMPOSICAO) or {}
            if r.get("linhas") != antes:
                break
    mi, ma = min_max_do_texto((r or {}).get("texto"))
    return {"itens": itens, "min": mi, "max": ma, "texto": (r or {}).get("texto", ""), "total": (r or {}).get("total")}


def pedir(page, metodo, url, cab, corpo=None):
    if metodo == "GET":
        resp = page.request.get(url, headers=cab, timeout=60_000)
    else:
        resp = page.request.fetch(url, method=metodo, headers=cab, data=corpo, timeout=60_000)
    if not resp.ok:
        raise RuntimeError(f"AppNext respondeu {resp.status} em {urlsplit(url).path}")
    return resp.json()


def cabecalhos(req):
    return {k: v for k, v in req.headers.items() if k.lower() not in ("content-length", "host", "cookie", "accept-encoding")}


def ler_lista_api(page, modelo):
    """todas as páginas da listagem de compostos repetindo o pedido da tela (GET)"""
    import nextsoft_compras as ncomp
    cab = cabecalhos(modelo.request)
    q = dict(parse_qsl(urlsplit(modelo.url).query))
    tam = next((k for k in ("tamanhoPagina", "pageSize", "limit", "take") if k in q), None)
    url = com_params(modelo.url, **{tam: str(TAM_LISTA)}) if tam else modelo.url
    if "pagina" in q:
        url = com_params(url, pagina="1")
    return ncomp.pedir_lista_paginada(page, url, cab)


def main():
    saida = os.getenv("SAIDA_COMPOSTOS", "").strip()
    saida_diag = os.getenv("SAIDA_COMPOSTOS_DIAG", "").strip()
    if not saida_diag:
        print("ERRO: defina SAIDA_COMPOSTOS_DIAG (e SAIDA_COMPOSTOS para ler as composições)")
        return 2
    try:
        maximo = int(os.getenv("COMPOSTOS_MAX") or 400)
        pausa = int(os.getenv("COMPOSTOS_PAUSA_MS") or 300)
    except ValueError:
        print("ERRO: COMPOSTOS_MAX e COMPOSTOS_PAUSA_MS são números")
        return 2
    filtro = os.getenv("COMPOSTOS_FILTRO") or "padrao"
    try:
        amostra = max(0, min(20, int(os.getenv("COMPOSTOS_AMOSTRA_PACOTES") or 4)))
    except ValueError:
        amostra = 4
    cod_diag = re.sub(r"\D", "", os.getenv("COMPOSTOS_DIAG_COD") or "")
    tempo_max = int(os.getenv("MAX_RUNTIME_SECONDS", "2300"))
    inicio = time.time()

    global log, step
    import nextsoft_export_to_drive as nx
    import nextsoft_caixa as ncx
    from playwright.sync_api import sync_playwright
    log, step = nx.log, nx.step

    nx.start_watchdog(tempo_max)
    pasta_pw = Path.cwd() / "pw_state"
    nx.limpar_locks_perfil(pasta_pw)
    agora = lambda: datetime.now(nx._TZ_LOG).isoformat()  # noqa: E731
    diag = {"em": agora(), "ok": False, "motivo": None, "modo": None, "pedidos_lista": [], "pedidos_detalhe": [], "lista_tela": None,
            "detalhe": None, "texto_composicao": "", "moldes": [], "exemplo": None, "erro": None}
    res = {"em": None, "ok": False, "lidos": 0, "falhas": [], "kits": []}

    def terminar_sem_ler(motivo):
        """formato não reconhecido: grava o diagnóstico; a saída anterior (se boa) fica como está"""
        diag["ok"], diag["motivo"] = False, motivo
        if res["falhas"]:
            diag["falhas"] = res["falhas"][:50]
        gravar(saida_diag, diag)
        if saida and not Path(saida).exists():
            gravar(saida, {**res, "em": agora(), "ok": False, "motivo": motivo})
        log(f"AVISO: {motivo} O diagnóstico ficou em {Path(saida_diag).name}.")
        return 0

    with sync_playwright() as pw:
        ctx = pw.chromium.launch_persistent_context(
            user_data_dir=str(pasta_pw), headless=True, ignore_https_errors=nx.INSEGURO, viewport={"width": 1600, "height": 950},
            user_agent="Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36",
        )
        page = ctx.pages[0] if ctx.pages else ctx.new_page()
        page.set_default_timeout(30_000)
        page.on("dialog", lambda d: d.dismiss())
        respostas = {"lista": [], "detalhe": []}
        fase = {"atual": None}

        def on_resp(r):
            try:
                f = fase["atual"]
                if f and r.request.resource_type in ("xhr", "fetch") and ("appnext" in r.url or "/api/" in urlsplit(r.url).path) \
                        and len(respostas[f]) < 40:
                    respostas[f].append(r)
            except Exception:  # noqa: BLE001
                pass

        def registrar(r):
            p = urlsplit(r.url)
            q = parse_qsl(p.query, keep_blank_values=True)
            info = {"metodo": r.request.method, "caminho": p.path, "status": r.status,
                    "parametros": {k: (v if PARAM_OK.match(k) else "…") for k, v in q}}
            j = None
            try:
                j = r.json()
                info["formato"] = chaves(j)
                lst = lista_de(j)
                if lst:
                    info["n_itens"] = len(lst)
                    info["amostra"] = limpar(lst[:2])
                elif isinstance(j, dict):
                    info["amostra"] = limpar(j)
            except Exception:  # noqa: BLE001
                info["formato"] = "não é JSON"
            return info, j

        try:
            step("1) Login")
            nx.goto_login_with_retries(page, nx.LOGIN_URL)
            ncx.fazer_login(page)
            nx.trocar_loja(page, os.getenv("APPNEXT_LOJA_DESTINO"))
            nx.garantir_loja(page)
            page.on("response", on_resp)

            step("2) Produtos → Produtos Compostos (listagem, só olhar)")
            page.evaluate("() => { location.hash = '#/vendas/fechamentospdv'; }")
            page.wait_for_timeout(1500)
            fase["atual"] = "lista"
            page.evaluate(f"() => {{ location.hash = '{HASH_LISTA}'; }}")
            for _ in range(30):
                page.wait_for_timeout(1000)
                tela = page.evaluate(JS_LINHAS_LISTA)
                if tela and tela.get("linhas"):
                    break
            page.wait_for_timeout(1500)
            hash_lista = urlsplit(page.url).fragment
            tela = page.evaluate(JS_LINHAS_LISTA) or {}
            diag["lista_tela"] = {"cab": tela.get("cab"), "n_linhas": len(tela.get("linhas") or []), "amostra": (tela.get("linhas") or [])[:2],
                                  "acoes_da_linha": tela.get("acoes")}
            modelo_lista, recs = None, None
            for r in list(respostas["lista"]):
                info, j = registrar(r)
                diag["pedidos_lista"].append(info)
                lst = lista_de(j) if j is not None else None
                if modelo_lista is None and lst and isinstance(lst[0], dict) and pegar(lst[0], K_COD, False) is not None \
                        and pegar(lst[0], K_NOME, False) is not None and r.request.method == "GET":
                    modelo_lista, recs = r, lst
            compostos = []
            if modelo_lista is not None:
                try:
                    recs = ler_lista_api(page, modelo_lista)
                except Exception as e:  # noqa: BLE001
                    log(f"Lista pela API: {str(e)[:120]} (fico com a primeira página)")
                compostos = [composto_de(x) for x in recs if isinstance(x, dict)]
                compostos = [k for k in compostos if k["cod"]]
                diag["lista_api"] = {"caminho": urlsplit(modelo_lista.url).path, "compostos": len(compostos)}
                log(f"Listagem pela API: {len(compostos)} compostos")

            step("3) Detalhe de um composto (só abrir e ler a Composição)")
            fase["atual"] = "detalhe"
            marca = page.evaluate(JS_MARCAR_ABRIR, cod_diag or None) or page.evaluate(JS_MARCAR_ABRIR, None)
            if not marca:
                return terminar_sem_ler("A listagem de Produtos Compostos não mostrou nenhuma linha.")
            cod_aberto = re.sub(r"\D", "", marca.get("cod") or "")
            diag["detalhe"] = {"cod": cod_aberto, "abri_por": marca.get("descricao")}
            clicar_seguro(page.locator("[data-tsc-abrir='1']"))
            comp = ler_composicao_tela(page)
            page.wait_for_timeout(1500)
            hash_det = urlsplit(page.url).fragment
            diag["detalhe"]["hash"] = re.sub(r"\d{2,}", "…", hash_det)
            if comp:
                diag["texto_composicao"] = comp["texto"]
                diag["detalhe"]["itens_na_tela"] = len(comp["itens"])
                diag["detalhe"]["total_na_tela"] = comp["total"]
            jsons_det = []
            for r in list(respostas["detalhe"]):
                info, j = registrar(r)
                diag["pedidos_detalhe"].append(info)
                jsons_det.append((r, j))

            # qual registro da lista é o composto aberto (para achar o id que a tela usou no pedido)
            aberto = next((k for k in compostos if k["cod"] == cod_aberto), None) or {"cod": cod_aberto, "nome": "", "grupo": "", "sub": "", "_rec": {}}
            valores = [("__cod", cod_aberto)]
            for k in K_ID + tuple(aberto["_rec"].keys()):
                v = aberto["_rec"].get(k)
                if isinstance(v, (int, str)) and not isinstance(v, bool) and not PESSOAL.search(str(k)) and (k, v) not in valores:
                    valores.append((k, v))

            # moldes da API do detalhe: pedidos com o id/código do composto aberto no endereço
            moldes = []
            for r, j in jsons_det:
                if j is None:
                    continue
                for chave, v in valores:
                    u = molde(r.url, v)
                    if u:
                        moldes.append({"url": u, "chave": chave, "metodo": r.request.method, "cab": cabecalhos(r.request),
                                       "corpo": r.request.post_data, "tem_itens": bool(achar_itens(j))})
                        break
            moldes = sorted(moldes, key=lambda m: not m["tem_itens"])[:TEMPLATES_MAX]
            diag["moldes"] = [{"caminho": urlsplit(m["url"]).path, "chave": m["chave"], "metodo": m["metodo"], "tem_itens": m["tem_itens"]} for m in moldes]
            molde_hash = None  # endereço da tela de detalhe com {ID} no lugar do id/código (abrir cada composto sem clicar)
            base = "http://h" + ("" if hash_det.startswith("/") else "/")
            for chave, v in valores:
                u = molde(base + hash_det, v) if hash_det and hash_det != hash_lista else None
                if u:
                    molde_hash = ("#" + u[len(base):], chave)
                    break
            diag["detalhe"]["molde_hash"] = molde_hash[1] if molde_hash else None

            def valor(k, chave):
                return k["cod"] if chave == "__cod" else (k["_rec"] or {}).get(chave)

            def ler_api(k):
                itens, mi, ma, grupo, sub = None, None, None, "", ""
                for m in moldes:
                    v = valor(k, m["chave"])
                    if v in (None, ""):
                        continue
                    u = m["url"].replace("{ID}", quote(str(v)))
                    corpo = (m["corpo"] or "").replace(str(valor(aberto, m["chave"])), str(v)) if m["corpo"] else None
                    j = pedir(page, m["metodo"], u, m["cab"], corpo)
                    itens = itens or achar_itens(j)
                    mi = mi if mi is not None else achar_num(j, RE_MIN)
                    ma = ma if ma is not None else achar_num(j, RE_MAX)
                    if isinstance(j, dict):
                        grupo = grupo or texto(pegar(j, K_GRUPO, False))
                        sub = sub or texto(pegar(j, K_SUB, False))
                return itens, mi or 0, ma or 0, grupo, sub

            def ler_tela(k):
                v = valor(k, molde_hash[1])
                h = molde_hash[0].replace("{ID}", quote(str(v)))
                page.evaluate(f"() => {{ location.hash = '{HASH_LISTA}'; }}")
                for _ in range(25):  # o detalhe anterior saiu da tela (nunca ler a composição do composto de antes)
                    page.wait_for_timeout(200)
                    if not page.evaluate(JS_COMPOSICAO):
                        break
                page.evaluate("(h) => { location.hash = h; }", h)
                c = ler_composicao_tela(page)
                if not c:
                    return None, 0, 0, "", ""
                return c["itens"], c["min"], c["max"], "", ""

            # 4) qual jeito reconhece a composição do composto aberto
            modo, ler = None, None
            if any(m["tem_itens"] for m in moldes):
                try:
                    it, *_ = ler_api(aberto)
                    if it:
                        modo, ler = "api", ler_api
                        diag["exemplo"] = {"cod": cod_aberto, "itens": it[:10], "confere_com_a_tela": (len(it) == comp["total"]) if comp and comp.get("total") is not None else None}
                except Exception as e:  # noqa: BLE001
                    diag["erro_api"] = str(e)[:200]
            if modo is None and comp and comp["itens"] and molde_hash:
                modo, ler = "tela", ler_tela
                diag["exemplo"] = {"cod": cod_aberto, "itens": comp["itens"][:10]}
            diag["modo"] = modo
            if comp and comp["itens"] and not diag.get("exemplo"):
                diag["exemplo"] = {"cod": cod_aberto, "itens": comp["itens"][:10]}
            if modo is None:
                return terminar_sem_ler("Não reconheci a composição pela API nem achei como abrir o detalhe de cada composto pelo endereço.")

            # código pedido para o diagnóstico que não estava na 1ª página: lido pelo jeito que funcionou
            if cod_diag and cod_diag != cod_aberto:
                k = next((x for x in compostos if x["cod"] == cod_diag), None) or ({"cod": cod_diag, "_rec": {}} if (modo == "tela" and molde_hash[1] == "__cod") else None)
                if k:
                    try:
                        diag["exemplo_pedido"] = {"cod": cod_diag, "itens": (ler(k)[0] or [])[:30]}
                    except Exception as e:  # noqa: BLE001
                        diag["exemplo_pedido"] = {"cod": cod_diag, "erro": str(e)[:200]}
            gravar(saida_diag, {**diag, "ok": True})

            if not saida:
                log("Só diagnóstico (sem SAIDA_COMPOSTOS).")
                return 0
            if not compostos:
                return terminar_sem_ler("A composição foi reconhecida, mas não a lista de compostos pela API (não sei quais ler).")

            alvos = escolher(compostos, filtro, maximo, amostra)
            step(f"4) Composição de {len(alvos)} compostos de {len(compostos)} (filtro {filtro}, pelo jeito: {modo})")
            incompleto = False
            for n, k in enumerate(alvos, 1):
                if time.time() - inicio > tempo_max - 150:
                    incompleto = True
                    log(f"Tempo quase no fim: parei em {n - 1} de {len(alvos)}.")
                    break
                try:
                    itens, mi, ma, grupo, sub = ler(k)
                    if not itens:
                        res["falhas"].append({"cod": k["cod"], "motivo": "composição vazia ou não reconhecida"})
                    else:
                        res["kits"].append({"cod": k["cod"], "nome": k.get("nome") or "", "grupo": k.get("grupo") or grupo or "",
                                            "sub": k.get("sub") or sub or "", "min": int(mi or 0), "max": int(ma or 0), "itens": itens})
                except Exception as e:  # noqa: BLE001
                    res["falhas"].append({"cod": k["cod"], "motivo": str(e).splitlines()[0][:160]})
                    if "/#/login" in page.url:
                        log("O AppNext voltou para o login; entrando de novo…")
                        ncx.fazer_login(page)
                        nx.trocar_loja(page, os.getenv("APPNEXT_LOJA_DESTINO"))
                if n % 25 == 0:
                    log(f"  {n} de {len(alvos)} lidos")
                page.wait_for_timeout(pausa)
            res.update({"em": agora(), "ok": bool(res["kits"]), "lidos": len(res["kits"]), "modo": modo, "filtro": filtro,
                        "total_compostos": len(compostos), "incompleto": incompleto})
            if not res["kits"]:
                res["motivo"] = "nenhuma composição lida"
                return terminar_sem_ler("Nenhuma composição lida (veja as falhas).")
            gravar(saida, res)
            log(f"Compostos: {len(res['kits'])} kits lidos, {len(res['falhas'])} falhas → {Path(saida).name}")
            return 0
        except Exception as e:  # noqa: BLE001
            diag["erro"] = str(e).splitlines()[0][:300]
            try:
                gravar(saida_diag, diag)
            except Exception:  # noqa: BLE001
                pass
            log("### ERRO NOS PRODUTOS COMPOSTOS ###")
            print(traceback.format_exc())
            return 1
        finally:
            try:
                ctx.close()
            except Exception:  # noqa: BLE001
                pass


if __name__ == "__main__":
    sys.exit(main())
