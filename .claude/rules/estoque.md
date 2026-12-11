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
