# ETAPA 4 — Movimentações no modelo novo · branch claude/rebanho-etapa4-movimentacoes · PR #490

Decisão: **D-PROD-403**. Base: [`REBANHO-ETAPA3A-DESENHO.md`](./REBANHO-ETAPA3A-DESENHO.md) (D-PROD-400).

## O que mudou

| Onde | O quê |
|---|---|
| `backend/src/modules/rebanhoLedger/rebanhoLedgerIdentificador.js` (novo), `rebanhoLedgerRoutes.js` | `POST /rebanho/comandos/identificador`: põe ou tira a sigla de N cabeças de um grupo, repartindo por origem pelo proporcional; o peso acompanha; cancelável pela rota de sempre |
| `backend/src/modules/rebanhoLedger/rebanhoLedgerGrupo.js` | cada grupo da leitura leva `modelo` e `identificador_desde`; a data do identificador recomeça quando o grupo esvaziado é reutilizado |
| `backend/src/shared/errors/errorCodes.js` | `REBANHO_IDENTIFICADOR_IGUAL` (409); `REBANHO_ORIGEM_SEM_SALDO` reservado e sem uso (ninguém escolhe origem) |
| Rota `manejo-lote` e seus serviços | removidos (nenhuma tela usava); os testes que a usavam como apoio passam a usar os comandos atuais |
| `src/components/lotes/IdentificadorGrupoForm.jsx` (novo), `DetalhesLote.jsx`, serviços e API | botão "Identificador" nos detalhes do grupo do modelo novo |
| `src/components/mapa/detalhes-lote/catalogo.js`, `BlocosLote.jsx`, `VistaLista.jsx` | "Identificador há N dias" (mais de 30) e a linha "De onde vieram" (só consulta), só no modelo novo |
| `DetalhesLote.jsx` | botão de junção escondido no modelo novo |
| `EditarInformacaoPosicaoForm.jsx`, `informacaoPosicaoService.js` | no modelo novo, o identificador sai da edição (vai pelo comando) |
| `historicoDoPasto.js`, `HistoricoMovimentacoes.jsx`, `ExcluirMovimentacao.jsx` | o movimento "Identificador" no histórico |

## Conferência da GARANTIA

- **Fazenda no modelo antigo:** tela e comportamento iguais a hoje (testes de tela antigos passam sem mudança).
- **O comando identificador:** usa o mesmo formato de evento e de ponte da mudança de categoria. A migração, a volta e o cancelamento pareiam sem código novo. Há teste: migração → identificador → volta com zero diferença → nova simulação com zero diferença.
- **Banco:** sem migration; nada existente muda.

## Como o peão usa

- Movimenta como sempre: pasto, categoria e quantidade. Não escolhe compra.
- Para marcar parte do grupo, toca no grupo → **Identificador** → quantidade, sigla e data. Para tirar a marca: **Trocar / Remover identificador**.
- Quando a marca passa de 30 dias, aparece "Identificador há N dias".
- "De onde vieram" mostra, só para consulta, de quais entradas vieram as cabeças.

## Sem internet

Fica para depois da etapa 5, como o proprietário decidiu. O identificador é online, como os outros comandos.

## Testes novos e resultado do verify:all

- **Backend:** `rebanhoModeloNovoIdentificador` (6), `rebanhoModeloNovoLeitura` atualizado; as suítes do modelo novo passam (44).
- **App:** `rebanhoEtapa4Identificador` (12); 35 arquivos de tela relacionados passam sem mudança (564).
- **`verify:all`:** rodado pelo CI da PR (verificação completa em paralelo); localmente os testes das partes tocadas e `test:gates`.

## Pendências

- **Ativação da FAZENDA KAIMAN I:** simulação → GO escrito → ativação (runbook da 3A, parte 2).
- **Etapa 3B:** depois da ativação conferida.
- **Etapa 5:** os outros módulos.
- **Cancelar um movimento** não devolve a data antiga do identificador ao grupo; a contagem dos 30 dias segue a data mais recente.
