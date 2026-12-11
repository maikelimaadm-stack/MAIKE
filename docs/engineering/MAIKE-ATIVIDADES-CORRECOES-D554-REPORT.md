# MAIKE-ATIVIDADES-CORRECOES — relatório (D-PROD-554)

**Data:** 2026-12-11 · **Migration:** nenhuma · **Visual:** nenhum

## O que estava errado

1. **Baixa em dobro na edição do lançamento sem planejamento** (`apontamentoAvulsoService.js`). A edição lia as linhas de
   produto em vigor sem travar o lançamento. Duas edições ao mesmo tempo, com `operation_id` diferentes, num lançamento
   sem produto, liam as duas a lista vazia e as duas lançavam a saída, sem estornar a da outra. A trava dos produtos não
   ajudava, porque a lista já tinha sido lida antes dela. O mesmo valia para editar e excluir ao mesmo tempo.
2. **Dose errada no "Repetir último lançamento"** (`lancarAtividadeLogica.js`). A dose por ha saía de `quantidade` (na
   unidade do lançamento) em vez de `quantidade_estoque`. A tela trata a dose como unidade de estoque por ha e divide pelo
   fator da unidade, então 2 SC (100 KG) em 10 ha viravam 0,04 SC.

## O que mudou

- `travarAvulso` (FOR UPDATE no `ApontamentoAtividade` sem etapa) no começo de `editarAvulso` e `excluirAvulso`, antes
  de ler o lançamento. Ordem das travas: o avulso → Empresa (FOR SHARE) → Bem → o estoque. O lançamento novo não trava
  (a linha ainda não existe) e o planejamento nunca trava um avulso, então não há ciclo.
- `gastoEmEstoque`: a dose sai de `quantidade_estoque`; sem ela, de `quantidade` só quando a unidade do lançamento é a
  de estoque; senão a linha vem como manual, com a quantidade na unidade do lançamento.

## Testes

- `backend/tests/atividadesAvulso.test.mjs`: duas edições ao mesmo tempo (saldo 70, não 40) e editar + excluir ao mesmo
  tempo (saldo volta a 100). Sem a correção, os dois falham (40 e 70).
- `tests/smoke/lancarAtividadeLogica.test.js`: a dose em saco (10 KG/ha, não 0,2) e o caso antigo sem
  `quantidade_estoque`.
