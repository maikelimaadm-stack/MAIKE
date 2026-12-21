# Telas do histórico da máquina, da manutenção do bem e da correção do diário (visual das D-PROD-643 e D-PROD-644)

**Fatia:** visual · **Branch:** `claude/atividades-visual-d647` · **Migração:** nenhuma · **Servidor:** sem mudança (só as rotas já prontas).

## O que entrou

| Tela | Arquivo | Rotas |
|---|---|---|
| Histórico da máquina (filtro de período, resumo, serviços inclusive os que saiu, diário, abastecimentos, manutenções, lançamentos) | `src/components/manutencao-bem/TelaHistoricoDaMaquina.jsx` | `GET /processos-area/maquinas/:bemId/historico` |
| Manutenções do bem (planos com a situação + manutenções) e o detalhe (Concluir, Corrigir, Excluir) | `src/components/manutencao-bem/TelaManutencoesDoBem.jsx` | `GET /manutencoes-bem`, `GET /planos-manutencao-bem`, `DELETE /manutencoes-bem/:id` |
| Lançar / corrigir a manutenção, com peças (produto, depósito só com o produto, unidade em lista, quantidade) | `src/components/manutencao-bem/TelaLancarManutencaoBem.jsx` | `POST /manutencoes-bem`, `PATCH /manutencoes-bem/:id` |
| Concluir a manutenção | `src/components/manutencao-bem/TelaConcluirManutencao.jsx` | `POST /manutencoes-bem/:id/concluir` |
| Plano de preventiva (novo, alterar, excluir; por medidor e/ou dias) | `src/components/manutencao-bem/TelaPlanoManutencao.jsx` | `POST/PATCH/DELETE /planos-manutencao-bem` |
| A pilha das telas da manutenção | `src/components/manutencao-bem/ManutencaoDoBem.jsx` | — |
| A janela do bem no Patrimônio (diálogo no computador, tela cheia no celular e no app) | `src/components/manutencao-bem/JanelaDoBem.jsx` | — |
| Corrigir o registro do diário sem estorno (só o que mudou) | `src/components/lancar-atividade/maquinas-servico/TelaCorrigirRegistro.jsx` | `PATCH /processos-area/diario-maquina/:id/corrigir` |
| Excluir o registro do diário (no detalhe do registro) | `TelaDiaLancado.jsx` | `DELETE /processos-area/diario-maquina/:id` |

Porta nova: `src/apis/tarefas/manutencaoBemNativePort.js` (serviço `src/services/manutencaoBemService.js`). Na porta das
máquinas do serviço: `corrigirRegistroDoDiario` e `excluirRegistroDoDiario`.

## Pontos de entrada

- **Máquina do serviço** (painel do pasto › serviço › máquina): os quadros "Manutenção" (abre as manutenções do bem; a
  manutenção lançada daqui leva `maquina_servico_id`) e "Histórico". O registro do diário ganha "Corrigir" e "Excluir o
  registro".
- **Patrimônio › Bens**: no menu "⋯" do bem aberto ou da linha escolhida (máquina, veículo ou implemento),
  "Manutenções e preventiva" e "Histórico da máquina".

## Decisões

- A `TelaManutencao` antiga (registro `manutencao` do diário, sem peças) saiu: o quadro "Manutenção" da máquina do
  serviço abre a manutenção nova (com peças, oficina, plano e o aviso de "em manutenção"). Os registros antigos de
  manutenção do diário continuam na lista e podem ser corrigidos ou excluídos.
- Correção da manutenção e do diário manda **só o que mudou**: o que a pessoa não vê (os valores em R$ de quem não tem
  "ver custos") nunca é apagado. Os valores em R$ só aparecem quando o servidor manda.
- A manutenção aberta só termina por "Concluir" (o servidor recusa a conclusão pela correção).
- Permissão: espelho da guarda `manutencaoBem` (Bens do Patrimônio OU Lançar atividade) em `permissoesDaManutencao`;
  o histórico segue `lancarAtividade.ver`; corrigir e excluir o diário, `lancarAtividade.editar`/`excluir`.
- Oficina: a lista de Parceiros da fazenda; sem permissão de Parceiros o campo não aparece (a oficina gravada fica).

## R16 (padrão nativo do iPhone) e build do iOS

Só peças que já existem: `CascaDetalhe` (topo com o voltar só ícone, rodapé/✓), `CampoEscolha` (no app do iPhone, o
menu suspenso e a lista do sistema pelas pontes de `src/lib/nativo`), `CardData` (data nativa), `ToggleSwitch` (chave),
as linhas do modelo Base1 (fundo cinza do grupo, divisória suave) e os ícones da biblioteca única (R17). Nada em Swift:
**não precisa de build novo do iOS**; vale igual no site, no celular e no Android.

## Conferido

- `npx vitest run --config vitest.config.js tests/smoke/manutencaoBemTelas.test.jsx tests/smoke/historicoMaquinaCorrecaoDiario.test.jsx tests/smoke/manutencaoBemJanelaPatrimonio.test.jsx` e os smokes vizinhos (`maquinasServico*`, `atividadesDoPasto*`, `depositoDoProdutoMaquinasServico`).
- `eslint` dos arquivos mexidos, `gate:types`, `gate:sem-referencias-externas`, `gate:paridade-app-site`,
  `gate:import-integrity`, `gate:source-closure`.

## Fora desta fatia

- Uma decisão nova na `DECISIONS.md` (fica para quem abrir a PR).
- Escolher o lote da peça (o servidor da D-PROD-644 não recebe lote na peça).
