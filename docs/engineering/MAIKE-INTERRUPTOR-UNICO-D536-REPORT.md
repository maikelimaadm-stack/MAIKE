# D-PROD-536 — Um interruptor só no sistema

**Data:** 2026-12-11

## Pedido

Os interruptores com o visual e o movimento do interruptor nativo do celular de referência, um só componente para o sistema todo, igual na web, no iOS e no Android.

## O que mudou

| Parte | O que mudou |
|---|---|
| Componente | `ChaveDoSistema` é o interruptor único (`<button role="switch">`, `aria-checked`, bolinha `.mk-chave__bola`); `ToggleSwitch` e `B1Switch` o desenham por dentro, com as props de antes |
| Visual | trilho em pílula 51×31 (40×24 no computador), bolinha branca com sombra suave, alvo de toque de 44 px |
| Movimento | trilho troca de cor com transição; bolinha desliza com mola; pressionada estica na horizontal e ganha brilho de vidro; nada anda com movimento reduzido |
| Cores | as de sempre: `--ds-trilho`, `--ds-acento` (ligado), `--ds-bola`; anel de foco `--ds-acento-anel` |
| Saiu | a chave do motor da página (`input switch`, D-PROD-486) e o CSS dela |

## Telas com interruptor

- **ToggleSwitch:** Entrar (Manter conectado); Configurar colunas das telas Base1; Pesagem do lote (Mesmo peso para todos?); Movimentação de lote (Mover todos?); campos sim/não dos formulários dinâmicos (cadastro de Lote).
- **B1ChaveRow (cadastros Base1):** Unidade de medida, Marca, Aquisição e depreciação do bem, Produto, Unidades de conversão do produto, Natureza, Formulação, Parceiro, Grupo de atividade, Centro, Conta de acesso, Categoria de produto, Cultura, Modelo de processo, Curva de ganho, Tipo de tarefa, Tipo de atividade, Estação, Setor, Local de estoque.
- **SimNao (só no celular; no computador é caixa de marcar):** Lançamento financeiro e seus diálogos, Abastecimento, Usuário, Excluir movimentação de lote, Etapa do processo, Recursos do processo, Lotes do estoque, Novo movimento de estoque.
- **Laboratório de design:** amostras da chave.

## Arquivos

- `src/components/common/ChaveDoSistema.jsx`, `src/components/common/ToggleSwitch.jsx`, `src/components/cadastro/base1/B1Switch.jsx`
- `src/styles/mk-toggles.css`, `src/styles/ds-selecao.css`, `src/styles/base1-design-ajustes.css`
- `src/components/cadastro/base1/movimentoBase1.js` (o aperto do Base1 não pega a chave), `src/lib/designSystem/contratos.js`
- `tests/smoke/interruptorUnicoD536.test.jsx` (novo); ajustados `chaveDoSistemaD486`, `listasInteirasD494`, `designSystemSelecaoNavegacaoD462`
- `docs/engineering/DECISIONS.md`, `docs/engineering/CURRENT-STATE.md`

## Em aberto

- A cor do ligado fica `--ds-acento` até o proprietário decidir no modelo.
- O computador segue com a mesma forma em escala menor (40×24, D-PROD-502).
- As regras antigas de chave em `maike-mobile-shell.css` não alcançam mais nada; a limpeza é uma fatia à parte.

Não precisa de build novo do app.
