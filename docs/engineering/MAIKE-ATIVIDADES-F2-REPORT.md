# FATIA F2 · branch `claude/atividades-f2-carencia` · PR #580

**Decisão:** D-PROD-492 · **Data:** 2026-12-08 · **Contrato:** [`MAIKE-ATIVIDADES-F2-CONTRATO.md`](./MAIKE-ATIVIDADES-F2-CONTRATO.md)

## O que o proprietário decidiu

- **Carência:** "o maior dos dois". Vale o maior entre a carência do Tipo de atividade (quando ele tem carência) e a dos produtos usados no lançamento.
- **Efeito:** "mostrar e avisar".
  - O planejamento e o pasto mostram "em carência até DD/MM".
  - Mover gado para um pasto em carência mostra um aviso. O usuário pode confirmar e mover mesmo assim.
- **Ordem:** a F2 saiu da `main` depois da F1 (custo, #577) e do Planejamento (#584). Nos textos ela usa "Planejamento" (Resposta 3 do proprietário).

## Sem migration

Nada novo é gravado. A carência é calculada na leitura, com o que já existe:

- `tem_carencia` e `dias_carencia`, do Tipo de atividade;
- `carencia_dias`, do Produto gasto no lançamento.

Lançamento excluído não conta. Os dias são lidos do cadastro atual do tipo e do produto.

## O que mudou no servidor

- **`backend/src/modules/processosArea/processoAreaService.js`**
  - `carenciaDoApontamento(apontamento, tipo)`
    - Pega o maior entre a carência do tipo (só com `tem_carencia`) e a de cada produto gasto.
    - Com `dias > 0`, devolve `{ dias, ate }`, onde `ate` é a data do lançamento mais `dias`. O pasto fica em carência até `ate`, inclusive.
    - Sem carência, devolve `null`.
  - `carenciaDoProcesso(etapas, hoje)`
    - Devolve `{ ate, ativa }`, com a última data entre os lançamentos de todas as etapas.
    - Conta em qualquer situação do planejamento, inclusive cancelado, porque o produto já foi aplicado.
    - `ativa` diz se hoje (o dia da fazenda) ainda está dentro do prazo. Sem fuso na fazenda, `ativa` é nulo.
  - `comoProcessoAreaPublico` faz três coisas:
    - põe `carencia` em cada lançamento;
    - põe `dias_carencia` em cada etapa;
    - põe `carencia` no planejamento.
  - `carenciasDasAreas(contexto, { empresa_id })`
    - Usa o `listar` de sempre, com o mesmo tenant e a mesma fazenda.
    - Devolve um item por pasto, com a última data de carência que ainda vale hoje: `[{ area_id, area_nome, ate }]`.
    - Sem fuso na fazenda, usa o dia do servidor.
- **`processoAreaRepository.js`**
  - A leitura do lançamento passou a trazer `produto.carencia_dias`.
  - A leitura da etapa passou a trazer `tipoAtividade.tem_carencia` e `tipoAtividade.dias_carencia`.
- **`processoAreaRoutes.js`**
  - **Rota nova:** `GET /processos-area/carencias?empresa_id=…` (`CARENCIAS_SCHEMA`; `empresa_id` é obrigatório e nada mais é aceito).
    - Basta estar logado. Qualquer usuário pode chamar, porque quem move gado nem sempre vê a tela Planejamento.
    - Devolve só área, nome e data, sem nenhum valor em R$. Por isso o gancho `semValores` pula essa rota.
  - O tenant vem do `auth_context` (R11).

## O que mudou na tela

- **Planejamento**
  - `opcoesProcessoArea.js` e `TabelaProcessosArea.jsx`: coluna nova "Carência", visível por padrão.
    - Mostra "Em carência até 01/07/2027" enquanto vale e "Carência até …" depois que passou.
    - Ordena pela data.
    - O texto sai de `textoDaCarencia`.
  - `EtapasDoProcesso.jsx`:
    - uma faixa no alto do planejamento: amarela enquanto a carência vale e cinza depois que passa;
    - em cada lançamento, a linha "Carência de 30 dias, até 01/07/2027".
- **Pasto (painel do mapa)**
  - `src/components/mapa/detalhes-lote/AvisoCarenciaPasto.jsx` (novo): a faixa "Em carência até DD/MM/AAAA" no alto do `PainelPasto.jsx`, enquanto dura.
- **Mover gado**
  - O formulário é `src/components/lotes/FormularioMovimentacaoLote.jsx`, o mesmo do botão Mover, do arrastar no mapa e dos dois toques.
  - Ele carrega a lista de pastos em carência com `listarPastosEmCarencia`.
  - `carenciaNoDestino` olha o pasto de destino na data da movimentação.
  - Destino em carência:
    - o formulário mostra o aviso "Pasto em carência até …";
    - ao confirmar, pergunta "O pasto X está em carência até DD/MM/AAAA. Mover o gado mesmo assim?", com os botões "Mover mesmo assim" e "Voltar".
  - Sem a lista (por exemplo, sem internet), não aparece aviso e a movimentação segue como antes.
- **Cliente da API**
  - `processoAreaNativePort.js`: `carencias`.
  - `tarefasApi.js`: `listarCarenciasDasAreas`.
  - `index.js`.
  - `tarefaCadastroService.js`: `listarPastosEmCarencia`.
- **Paridade (R14):** é o mesmo componente no app, no site no computador e no site no celular. Nenhum arquivo pergunta se a tela roda no app.

## Fora desta fatia

- A entrada de animais (lote novo num pasto) não avisa da carência.
- O servidor não recusa a movimentação. O aviso é só na tela.
- Fatia G: o Mapa Geral pinta o pasto pela carência, e o aviso funciona sem internet.

## Testes

- **Novos**
  - `backend/tests/atividadesCarencia.test.mjs`, 3/3:
    - um tipo com carência marca o lançamento, o planejamento e a lista de pastos em carência;
    - isolamento: outro cliente não vê os pastos em carência desta fazenda;
    - a carência é a maior entre a do tipo e a dos produtos gastos (teste da função pura).
  - `tests/smoke/carenciaAtividadesF2.test.jsx`, 6/6:
    - `carenciaNoDestino` só vale para o pasto da lista e só até a data final, inclusive;
    - destino em carência: o formulário mostra o aviso e pergunta; "Voltar" não move;
    - confirmando, move;
    - destino sem carência, ou sem a lista (sem internet): move sem perguntar;
    - a faixa aparece só no pasto em carência;
    - o planejamento mostra a coluna, a faixa e o prazo de cada lançamento.
- **Alterados**
  - `tests/smoke/processosArea.test.jsx`: a coluna "Carência" entrou nas colunas padrão.

## verify:all e CI

**Local**

`npm run verify:all` rodou no commit 7c74804 (a F2 já sobre a `main` com o Planejamento, #584).

| Etapa | Resultado |
|---|---|
| test:gates (1.203 testes) e os 30 gates (product-scope, import-integrity, no-secrets, sem-referencias-externas, paridade-app-site, base44, tenancy, indices, deploy-migrations e os demais) | PASS |
| prisma:generate, types, typecheck:backend, lint | PASS |
| test:smoke (505 arquivos, 5.823 testes) | PASS |
| build, build:admin, admin-isolation:bundles | PASS |
| test:backend | não rodou nessa vez: faltou a variável `AUTH_SECRET` no ambiente local |

**test:backend local, rodado de novo com o ambiente completo**

- A máquina reiniciou no meio da rodada. Até ali tinham rodado 452 grupos de teste:
  - 1.809 testes passaram, entre eles os da F2 (`ATIVIDADES-F2 — carência`), os da F1, os da E1 e os da E2;
  - 1 falhou: `RX1`, em `backend/tests/estoqueP0ReconciliacaoR2.test.mjs:229`, com a mensagem "chamada 4: 1361 linhas de AuditLog lidas (orçamento 250)".
- A `RX1` testa a reconciliação de estoque, que esta PR não toca. Ela falha do mesmo jeito na `main` neste ambiente local (ver o relatório da #584) e passa no CI.
- O backend inteiro vale pelo CI, logo abaixo.

**CI da PR #580 no commit 5100387 (a F2 com a `main` depois da D-PROD-491, #586): verde**

- `verify:all`: success.
- `verify:full`: estatico, smoke 1/2 e 2/2 e backend 1/4 a 4/4, todos success. É o backend inteiro, com a `RX1`.
- `classify` e a prévia: success. `verify:docs-fast`: skipped.
- Sem conflito com a `main`.

## Para o proprietário testar à mão

1. **Cadastros → Tipos de atividade:** num tipo (ex.: "Aplicação de herbicida"), ligar a chave "Carência" e pôr 30 em "Dias". Ou usar um produto com carência no cadastro de produto.
2. **Manejo → Planejamento:** abrir o planejamento de um pasto com uma etapa desse tipo e lançar a etapa com a data de hoje.
   - Na lista, a coluna **Carência** mostra "Em carência até …", 30 dias depois do lançamento.
   - No planejamento aparecem a faixa no alto e, no lançamento, "Carência de 30 dias, até …".
3. **Mapa Geral:** tocar no pasto. A faixa "Em carência até …" aparece no alto do painel.
4. **Mover gado:** mover um lote para esse pasto, pelo botão Mover ou arrastando no mapa.
   - Aparece o aviso "Pasto em carência até …".
   - Ao confirmar, vem a pergunta. "Voltar" não move. "Mover mesmo assim" move.
5. Mover para um pasto sem carência: move direto, sem pergunta.
6. Repetir os passos 3 e 4 no celular (app e site). O resultado deve ser o mesmo.
