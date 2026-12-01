# ETAPA 3B-1 — Remoção do modelo antigo · branch claude/rebanho-etapa3b1-remove-modelo-antigo · PR #498

Decisão: **D-PROD-410**. Base: [`REBANHO-ETAPA3A-DESENHO.md`](./REBANHO-ETAPA3A-DESENHO.md) (D-PROD-400), [`REBANHO-ETAPA4-REPORT.md`](./REBANHO-ETAPA4-REPORT.md) (D-PROD-403) e [`REBANHO-ATIVACAO-KAIMAN-REPORT.md`](./REBANHO-ATIVACAO-KAIMAN-REPORT.md) (D-PROD-407).

Só código. **Sem migration**; `backend/prisma/schema.prisma` não muda; as tabelas de rastreio da migração (`RebanhoMigracaoModelo`, `RebanhoPosicaoMigrada`, `RebanhoMigracaoItem`) ficam como estão.

## O que mudou

| Onde | O quê |
|---|---|
| `backend/src/modules/rebanhoLedger/rebanhoLedgerService.js`, `rebanhoLedgerManejos.js`, `rebanhoLedgerCorrecaoEntrada.js`, `rebanhoLedgerInformacao.js`, `rebanhoLedgerIdentificador.js`, `lotes/loteCorrecaoEntradaService.js` | cada comando chama direto a implementação do modelo pasto × categoria (`rebanhoLedgerPastoCategoria.js`); saem os desvios `ehPastoCategoria` e todo o código do modelo por origem (transferência, baixa, nascimento, pesagem, mudança de categoria, correção, exclusão e edição por origem) |
| `rebanhoLedgerGrupo.js`, `rebanhoLedgerNucleo.js` | saem `MODELO_POR_ORIGEM`, `ehPastoCategoria`, `modeloDaAtivacao`, `posicaoDaIdentidade`, `moldeDe`, `chaveIdentidade`, `inserirPartidas` (partida sem origem), `validarEReprojetar`, `idsCitados`, `pesoPonderado`; a guarda temporal olha só os eventos do modelo novo (filtro fixo) |
| `rebanhoLedgerNucleo.js` | `ativacaoTravadaDaEmpresa` sempre devolve uma ativação do modelo novo: ativação antiga (`modelo` NULL) sem partida ativa passa ao modelo novo no primeiro comando; com partida ativa → 409 `REBANHO_MODELO_ANTIGO`. As leituras usam `ativacaoParaLeitura` (a mesma regra, sem escrita) |
| `rebanhoLedgerService.js` (`ativarEmpresaNaTransacao`) | a ativação grava `modelo = 'pasto_categoria'`. Modo `entradas`: cada lote vira a ENTRADA dele pela função do cadastro (grupo, origem, peso). Modo `saldo_abertura`: uma ABERTURA no corte, no grupo do lote, com a origem rastreada e o peso ponderado |
| `rebanhoLedgerVolta.js`, `rebanhoLedgerModeloNovo.js`, `rebanhoLedgerMigracaoCalculo.js`, `rebanhoLedgerConferencia.js` | **apagados**; saem as rotas `/rebanho/modelo-novo/simulacao`, `ativacao`, `volta` e `situacao` |
| `backend/src/config/env.js` | sai a trava `REBANHO_MODELO_NOVO_ATIVACAO` |
| `movimentacoesMapa/manejoJuncaoComandoService.js`, `movimentacaoMapaRoutes.js`, `juncaoConstantes.js` | **sai a Junção de lotes** (rota `/movimentacoes-mapa/comandos/juncao-lotes`); ficam as marcas para reconhecer e cancelar junções antigas; o POST genérico continua recusando junção |
| `rebanhoLedgerService.js` (`verificarLedger`) | conta QUALQUER partida ativa sem origem como quebra de integridade |
| `loteService.js`, `loteCorrecaoEntradaService.js` | o nome e o identificador do cadastro não reescrevem mais posição (no modelo novo o nome do grupo é calculado e o identificador muda pelo comando) |
| `errorCodes.js` | novo `REBANHO_MODELO_ANTIGO`; saem os códigos da troca de modelo e da junção (`REBANHO_MODELO_NOVO_*`, `REBANHO_MIGRACAO_DIVERGENTE`, `REBANHO_VOLTA_DIVERGENTE`, `JUNCAO_LOTE_INELEGIVEL`, `JUNCAO_CLASSIFICACAO_DIVERGENTE`, `JUNCAO_DATA_RETROATIVA`) |
| `src/components/mapa/DetalhesLote.jsx`, `src/services/manejoRebanhoService.js`, `loteManejoService.js`, `src/apis/lotes/*`, `src/apis/movimentacoes-mapa/*`, `src/domain/lotes/manejoRebanho.js` | sai o botão "Juntar Lotes", o diálogo, o envio e as funções de API da junção; mensagem nova para `REBANHO_MODELO_ANTIGO` |
| `scripts/gates/gate-rebanho-ssot.mjs` | regra nova `P410-MODELO-UNICO` (17 provas novas em `scripts/tests/gates/rebanho-ssot.test.mjs`) |

## Conferência da GARANTIA

- **FAZENDA KAIMAN I** já está no modelo pasto × categoria (D-PROD-407): todo comando e toda leitura dela seguem pelo mesmo código de antes (o ramo `pasto_categoria`), agora sem o desvio. Nenhum dado é reescrito.
- **Nada no banco muda** nesta etapa: sem migration, sem schema; as posições antigas e o rastreio da migração ficam guardados (a recusa `REBANHO_POSICAO_MIGRADA` e a guarda de nascimento ainda os leem).
- **Falha fechada:** uma ativação antiga com saldo nunca é lida pelo modelo que saiu — 409 `REBANHO_MODELO_ANTIGO`, nada gravado. Antes do deploy, conferir no banco (só leitura) que não há empresa com `modelo` NULL e partida ativa: `SELECT a.empresa_id FROM "RebanhoLedgerAtivacao" a WHERE a.modelo IS DISTINCT FROM 'pasto_categoria' AND EXISTS (SELECT 1 FROM "PartidaRebanho" x WHERE x.cliente_id = a.cliente_id AND x.empresa_id = a.empresa_id AND x.ativa)` deve voltar vazio. Empresa ativada sem saldo (só cadastrada) passa sozinha no primeiro comando.
- **Toda partida nova tem origem:** a única gravação de partida é `inserirPartidasComOrigem`, que recusa `origem_id` vazio; o gate garante que não há outra.
- **Entrada vinda do saldo de abertura (revisão da PR):** a abertura põe várias entradas no mesmo grupo com o peso médio delas. Excluir só uma dessas entradas deixaria as outras com o peso errado; agora a exclusão recusa com 409 `REBANHO_ENTRADA_ABERTURA_COMPARTILHADA` e nada muda. A entrada sozinha no grupo dela continua podendo sair (teste em `rebanhoEtapa3b1ModeloUnico`, A3).

## Como o peão usa

- Igual a hoje na FAZENDA KAIMAN I: movimenta pasto, categoria e quantidade; não escolhe compra.
- **"Juntar Lotes" sumiu** dos manejos: no mesmo pasto, a mesma categoria (e o mesmo identificador) já é um grupo só. Para marcar ou desmarcar parte do grupo, usa **Identificador**.
- Fazenda nova já nasce no controle por pasto e categoria.

## Sem internet

Nada muda: os comandos do rebanho continuam só online (o offline fica para depois da etapa 5, D-PROD-389). A junção, que também era online, saiu.

## Testes novos e resultado do verify:all

- **Backend, novo:** `rebanhoEtapa3b1ModeloUnico` (6): empresa nova nasce no modelo novo; ativação `entradas` e `saldo_abertura` com lotes já cadastrados montam grupos com origem em toda partida; ativação antiga sem saldo passa ao modelo novo; com saldo → 409 nos comandos e nas leituras; rotas que saíram → 404.
- **Backend, apagados (só modelo antigo, troca de modelo, volta ou migração):** `rebanhoModeloNovoVolta`, `rebanhoModeloNovoIdaEVolta`, `rebanhoModeloNovoMigracao`, `rebanhoModeloNovoConcorrencia`, `rebanhoMigracaoCalculo`.
- **Backend, convertidos para o modelo novo** (a posição é o grupo; a entrada vem pela origem das partidas — helpers `posicaoDaEntrada` e `temOrigem`; provas da junção retiradas): `rebanhoModeloNovoComandos`, `rebanhoModeloNovoIdentificador`, `rebanhoModeloNovoLeitura`, `assistenteLeitura`, `certificacaoManejosExclusoes`, `dProd122IntegridadeTemporal`, `entradaAnimaisLinhas`, `exclusaoMovimentacaoLedger`, `exclusaoMovimentacaoPermissaoMapa`, `loteExclusaoCancelados`, `permissoesAutorizacao`, `permissoesR2`, `permissoesR3`, `permissoesR4`, `posicaoEditarInformacao`, `r1CorrecaoEntradaLote`, `r2eP1LedgerRebanho`, `r2eR1Achados`, `r2eR1ManejosLedger`, `r2eR2Fechamento`, `r2eR3IntegridadeFatos`, `r2eR4ContratoTresResponsabilidades`, `r2eR5CancelamentoLedger`, `r2eR5ComandosLedgerConvertidos`, `r2eR5CutoverSemLegado`, `r2eR5NascimentoMaternoLedger`, `r2eR6CutoverAtomicoVinculos`.
- **App:** `r2bManejoRebanho`, `detalhesLoteCutoverPendente`, `rebanhoEtapa4Identificador`, `iconesManejo`, `lancamentoLoteUi`, `editarInformacaoPosicao` atualizados (sem junção).
- **Resultados locais (PostgreSQL 16, cada arquivo sozinho):**
  - backend: os 74 arquivos que tocam rebanho, lotes, ledger ou posições (inclusive os convertidos e o novo) — **996 testes, 0 falhas**;
  - app: `tests/smoke` inteiro — **415 arquivos, 4.848 testes, 0 falhas**;
  - `test:gates` — **1.140 testes, 0 falhas** (o `rebanho-ssot.test.mjs` passou de 37 para 53 provas);
  - gates do `verify:all` rodados um a um (`gate:*` de governança, escopo, fronteira, nativos, tenancy, índices, migrations, segredos, referências externas, `gate:types`, `gate:rebanho-ssot`), `typecheck:backend`, `lint` (0 erros) e `build` — todos passaram.
  - `estoqueEntradasMotivosMigration` falha só no gancho de limpeza deste ambiente local (um papel do PostgreSQL com objetos de outros bancos do mesmo servidor); não toca o rebanho.
- **`verify:all`:** completo pelo CI da PR.

## Pendências

- **3B-2:** rename `CADANIMAIS`; saída das colunas velhas ainda lidas — `PosicaoRebanho.lote_entrada_id`, `linhagem`, `numero_lote` (lidas pela auditoria de posições, por `GET /rebanho/saldos`, por `lancamentoTarefaService`, `shared/lotes/loteVivo.js` e pela exclusão física), as colunas de saldo do `Lote` (`quantidade_cabecas`, `area_atual_id`, `status`, `peso_medio_kg`); `PartidaRebanho.origem_id` NOT NULL + FK para `Lote`.
- **Empresa sem ledger:** `areaPastagemRepository` (ocupação de empresa sem `RebanhoLedgerAtivacao` soma as colunas do `Lote`) e o cadastro de lotes (PATCH e exclusão sem ledger) continuam. Não é o modelo por origem; é a empresa anterior ao controle por posições, que o cutover administrativo leva ao ledger. Sai quando ficar provado que não há empresa sem ledger.
- **Origem NASCIMENTO na exclusão definitiva:** excluir de vez um nascimento deixa a linha da origem NASCIMENTO no cadastro (escondida da lista; já era assim desde a 3A, porque o motor do ledger não escreve em `Lote`).
- **Pesagem e o histórico da entrada:** a ponte da pesagem cita os grupos, não as origens; a elegibilidade da exclusão da entrada não a vê, mas a exclusão recusa pelo fato posterior no grupo.
- **Documentos de outros módulos** que citam um grupo continuam sem `lote_id` até a etapa 5 (D-PROD-400).
- A variável `REBANHO_MODELO_NOVO_ATIVACAO` pode ser apagada do ambiente do servidor (o código não a lê mais).
