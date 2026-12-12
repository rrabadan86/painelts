---
paths:
  - "src/lotes.js"
  - "src/tipoprod.js"
  - "src/estoque.js"
  - "public/js/validade.js"
  - "public/js/estoque.js"
  - "tests/e2e/lotes-envasados.spec.js"
  - "tests/e2e/validade-nf.spec.js"
  - "tests/unit/lotes.test.js"
  - "tests/unit/tipoprod.test.js"
  - "src/catalogo*.js"
  - "src/fichas.js"
  - "public/js/catalogo.js"
  - "tests/unit/catalogo.test.js"
  - "tests/unit/fichas.test.js"
  - "tests/e2e/catalogo.spec.js"
---
# Estoque: envasados, alimentação e validade do chá a granel (decisões do dono)

Movido do CLAUDE.md em 11/12/2026 (o CLAUDE.md guarda só o que vale para o projeto todo). O detalhe de tela continua em `tela.md` e o da nota de entrada em `nfe.md`.

## Chás envasados e alimentação (decisão do dono, 23/11/2026)
- Chá envasado é vendido em pacote fechado e contado em **unidade**, mesmo cadastrado em "Kg" no AppNext ("9,000 kg" = 9 pacotes): `ES.atual` normaliza num ponto só (`src/tipoprod.js`, o tipo granel/envasado/alimento pelo grupo do AppNext e, sem grupo, pelo nome do item em kg). Nunca trate envasado como kg em outra tela; a trava de 100 g é só do granel.
- **Validade:** envasados e alimentação também têm lote e validade (digitada por quem dá a entrada da nota; padrão 12 meses; PEPS), **só isso** — sem abertura, sem "na lata", sem histórico —, em `outros` (os `lotes` continuam só do granel: campanhas não mudam). A tela Validade tem abas por tipo. "+ outra validade" reparte uma linha da nota em partes (a mais curta sai primeiro). **Validade curta na chegada** (`VALIDADE_MIN`: granel 6 meses pela validade do pacote; envasado e alimentação 30 dias) mostra "Incluir na devolução", que só preenche a devolução que já existe da nota (motivo "validade curta"). Detalhes em `tela.md` e `nfe.md`.

## Validade do chá a granel (duas datas)
- **Validade do chá aberto = 6 meses a partir da abertura** (decisão do dono; `MESES_ABERTO`, `PACOTE_KG` em `src/lotes.js`). A data da chegada e a validade digitada na chegada continuam guardadas, mas no lote com chá aberto a data que vale e que aparece (coluna Validade, `dias`, `faixa`) é a data final de consumo, sem teto pela validade do pacote. Lote só com pacote fechado: a validade do pacote (12 meses da chegada até alguém digitar a impressa). Toda data vem preenchida e pode ser editada; "voltar à data final de consumo" desfaz a edição.
- O painel não tem estoque próprio dos lotes: o total é sempre o do AppNext, distribuído entre os lotes (saída sai do mais antigo, como venda; entrada sem nota vira "saldo sem nota"; inventário por lote vale como a foto certa). A abertura segue a mesma conta: o que falta para um número inteiro de quilos está na lata.
- A data de abertura é estimada (ritmo de compra do chá, nunca antes da chegada) e guardada na primeira observação (`observarAberturas`, que roda depois de cada atualização dos dados, nunca numa leitura de tela). A equipe só corrige se souber o dia certo, ou usa "Abrir lote" na janela dos lotes do chá (`TS.validade.janelaPacotes`, a mesma ao clicar no nome do chá no Estoque e na Validade: aberto em cima, fechados embaixo), que marca a abertura hoje mesmo sem venda daquele pacote ou com outro pacote da mesma nota ainda na lata (`l.abertos` pode ter mais de um). Quando o pacote acaba, a abertura dele vai para o histórico do chá (`historico` em `validade/lotes.json`, 3 anos; mostrado na janela dos lotes). Quem usa `dias`/`faixa` do lote já recebe a data que vale; valor em risco e perdas contam só o que está na lata quando o prazo é o da abertura (`kgVence`).

## Catálogo online de chás (CAT-01…17, pedido do dono de 12/12/2026)
- **Estoque → Compartilhar catálogo** (`public/js/catalogo.js`, rotas em `src/catalogo-api.js`): tela própria "Compartilhar catálogo" em Configurações → Usuários (CAT-15, pedido do dono de 12/12/2026): admin, franqueado e o gerente com ela marcada, independente do Estoque (não vem no padrão; quem tinha o Estoque ganhou uma vez, `telasV` 9); o servidor confere `podeTela(req, 'catalogo')` e a loja. Link, opções (abrir por tipo ou por funcionalidade, selo, produtos sem foto) e as funcionalidades de cada chá.
- **Página pública** `/catalogo/<código>` (sem login, sem JavaScript, `noindex`, `src/catalogo-pagina.js`): só nome, tipo, funcionalidades, foto, selo "Últimas unidades" e a ficha do site. **Nunca** preço, quantidade, custo, fornecedor nem código — a conta que decide o que sai é só `paraPublico` (`src/catalogo.js`). Foto só de `HOSTS_FOTO` (cabeçalho de segurança próprio da página).
- **Quem entra:** chá a granel e envasado (`tipoProd`) com estoque **livre** (`RSV.livre`, desconta a reserva de encomenda); saco e embalagem nunca (`NAO_CHA`). **Acessórios** (CAT-14, pedido do dono de 12/12/2026): opção "Acessórios" da loja (vem ligada; `cfg.acessorios`): o grupo ACESSÓRIOS do AppNext com estoque livre, sem saco, sacola, embalagem nem insumo, num grupo próprio no fim, selo com 2 un ou menos, sem funcionalidade automática (`entra`, `GRUPO_ACESS`). Sem foto no site fica fora, a não ser com "Produtos sem foto" ligado. **Margem de segurança** (CAT-16, decisão do dono de 12/12/2026): chá a granel só acima de 130 g livres; envasado e acessório só com 2 unidades ou mais (`MIN_GRANEL_KG`, `MIN_ENVASADO_UN`, `MIN_ACESS_UN`).
- **Selo "Últimas unidades"** (decisão do dono): granel < 700 g, envasado ≤ 2 un. A cliente vê só o selo.
- **Foto e nome:** os do site (`src/site.js`); chá a granel pelo pacote (código + dígito do tamanho, a mesma do Pedido). Tipo = grupo do AppNext sem PURO/AROMATIZADO (`tipoNome`); o chá a granel é cadastrado como MATÉRIA PRIMA, então o tipo dele vem do grupo dos pacotes (`grupoDoMapa`, sem sachê, caixa nem Tea Moments, como o GRP-06) e, sem pacote, do nome (`tipoPeloNome`). MATÉRIA PRIMA nunca aparece como tipo.
- **Ficha do site** (`src/fichas.js`): descrição, benefícios, ingredientes e modo de preparo da página de cada chá em estoque em alguma loja; uma página por vez (das 6h às 23h de Brasília, a cada 30 min), cada ficha vale 7 dias (erro, 1 dia), só texto em `dados/site/fichas.json`; a homologação não consulta. **"Ler as fichas agora"** (CAT-11, embaixo dos números da tela; só admin e franqueado, auditado): relê todas as fichas dos chás em estoque da loja na hora, com o andamento na tela.
- **Funcionalidades** (lista por loja em `dados/<loja>/catalogo-funcs.json`, começa com as 12 padrão — Antioxidante, Diurético e Depurativo pedidas pelo dono em 12/12/2026; funcionalidade nova da lista padrão entra também na lista já salva, `lerFuncs`): marcadas sozinhas pelos Benefícios do site (`autoFuncs`; "Sem cafeína" só infusão sem ingrediente com cafeína); quem tem a tela marca/tira e aí vale a marcação da equipe ("voltar ao site" desfaz); "Editar a lista" cria e renomeia.
- **Link:** código assinado com `config/catalogo.key` (fora do Git), nunca o id da loja; muda só com "Gerar link novo" (admin e franqueado), e o antigo para de abrir. "Atualizado em" é a hora da planilha de estoque.
- **WhatsApp da loja** (`lojas[].whatsapp`, Configurações → Dados da loja, admin e franqueado): o botão "Quero um destes"; sem número, sem botão, a página não fala em WhatsApp ("Pergunte na loja sobre este chá") e a tela avisa.
- **Busca e lista da cliente** (CAT-12/13, pedido do dono de 12/12/2026): a página é um formulário GET (continua sem JavaScript: estado em caixas marcadas + CSS). Um campo só busca por nome, tipo, funcionalidade ou ingrediente (`buscar`). Com WhatsApp da loja, cada chá tem "Quero este" e o rodapé junta os escolhidos; "Enviar meus chás para a loja" mostra a lista pronta (`mensagemPedido`, só nomes que estão no catálogo; nunca preço) com "Abrir no WhatsApp" (`whatsapp://`, pelo toque da cliente; redirecionar sozinho para wa.me fazia o Android parar na página do site do WhatsApp) e o wa.me de reserva (`paginaPronta`). Sem número, só a busca.
- **Layout** (CAT-17, pedido do dono de 12/12/2026): uma linha por produto (foto pequena, nome, selo ao lado do nome, até 3 funcionalidades; tocar abre a ficha) e o "＋ Quero" verde claro ao lado; busca presa no topo (`.topo`, sticky); tipos e funcionalidades recolhidos em "Escolher o tipo ▾" que abre em grade (`filtro`). Sem JavaScript.
- Apresentação: `/catalogo/demo` e `/api/demo/catalogo` (desenhos no lugar das fotos, fichas fictícias).

