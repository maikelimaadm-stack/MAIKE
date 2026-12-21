# Manutenção do bem, plano de preventiva e correção sem estorno do diário (D-PROD-644)

**Fatia:** manutenção com peças e preventiva · **Branch:** `claude/manutencao-pecas-preventiva` · **Tipo:** configuração (servidor + migração), sem visual.

## O que entrou

- Manutenção do bem (máquina, veículo ou implemento): preventiva ou corretiva, aberta ou concluída, com peças que saem
  do estoque (custo da máquina), oficina, mão de obra, terceiro, horas paradas e leitura do medidor na unidade do
  cadastro do bem (h, km ou ciclos).
- Plano de preventiva por medidor e/ou por dias, com a situação calculada (VENCIDO, PROXIMO, EM_DIA).
- Correção e exclusão do diário da máquina sem estorno visível (o próprio registro muda; o estoque é ajustado por dentro).
- Aviso de "máquina em manutenção" na entrada da máquina num serviço (não bloqueia).

## Rotas

| Método | Rota | Guarda | Observação |
|---|---|---|---|
| GET | `/manutencoes-bem?empresa_id=…[&bem_id=…][&situacao=ABERTA\|CONCLUIDA]` | `manutencaoBem.ver` | só as em vigor |
| POST | `/manutencoes-bem` | `manutencaoBem.criar` | idempotente por `operation_id` (201) |
| PATCH | `/manutencoes-bem/:id` | `manutencaoBem.editar` | corrige o próprio registro; com `itens`, exige `operation_id` |
| POST | `/manutencoes-bem/:id/concluir` | `manutencaoBem.editar` | `data_conclusao` (+ `leitura`, `horas_parada`, `observacao`) |
| DELETE | `/manutencoes-bem/:id` | `manutencaoBem.excluir` | lógica; as peças voltam ao estoque |
| GET | `/planos-manutencao-bem?empresa_id=…[&bem_id=…]` | `manutencaoBem.ver` | com a situação |
| POST | `/planos-manutencao-bem` | `manutencaoBem.criar` | 201 |
| PATCH | `/planos-manutencao-bem/:id` | `manutencaoBem.editar` | |
| DELETE | `/planos-manutencao-bem/:id` | `manutencaoBem.excluir` | `ativo` false |
| PATCH | `/processos-area/diario-maquina/:id/corrigir` | `lancarAtividade.editar` | campos do lançamento; estoque exige `operation_id` |
| DELETE | `/processos-area/diario-maquina/:id` | `lancarAtividade.excluir` | lógica |

`manutencaoBem` = tela de Bens do Patrimônio ou tela Lançar atividade. Valores em R$ (`custo`, `custo_pecas`,
`custo_total`, `valor_mao_de_obra`, `valor_terceiro`) só para quem tem "ver custos".

### Corpos de exemplo

```json
POST /manutencoes-bem
{
  "empresa_id": "…", "bem_id": "…", "tipo": "CORRETIVA", "descricao": "Troca do filtro", "data": "2027-06-10",
  "leitura": "1100", "oficina_id": "…", "valor_mao_de_obra": "150.50", "valor_terceiro": "80", "horas_parada": "6",
  "maquina_servico_id": null, "plano_id": null, "operation_id": "op-…",
  "itens": [{ "produto_id": "…", "local_estoque_id": "…", "quantidade": "2", "unidade": "UN" }]
}

PATCH /manutencoes-bem/:id
{ "operation_id": "op-…", "itens": [{ "produto_id": "…", "local_estoque_id": "…", "quantidade": "3", "unidade": "UN" }] }

POST /manutencoes-bem/:id/concluir
{ "data_conclusao": "2027-06-12", "horas_parada": "16" }

POST /planos-manutencao-bem
{ "empresa_id": "…", "bem_id": "…", "nome": "Troca de óleo", "intervalo_medidor": "250", "intervalo_dias": 180 }

PATCH /processos-area/diario-maquina/:id/corrigir
{ "operation_id": "op-…", "volume_l": "350", "produtos": [{ "produto_id": "…", "quantidade": "20", "unidade": "KG" }] }
```

Resposta do plano (exemplo): `{ …, "medidor_unidade": "h", "ultima_leitura": "1000.0000", "proxima_leitura": "1250.0000",
"leitura_atual": "1240.0000", "faltam_medidor": "10.0000", "proxima_data": null, "faltam_dias": null, "situacao": "PROXIMO" }`.

Entrada da máquina no serviço com manutenção aberta: a resposta traz
`"aviso": { "motivo": "maquina_em_manutencao", "manutencao_id": "…", "descricao": "…" }`.

## Migração `20270103100000_manutencao_bem` (EXPAND)

- `PlanoManutencaoBem` (nova): bem, nome, medidor (tipo/unidade copiados), `intervalo_medidor`, `intervalo_dias`,
  `ultima_leitura`, `ultima_data`, `ativo`, quem criou. CHECK: pelo menos um intervalo, positivos.
- `ManutencaoBem` (nova): bem, tipo (CHECK PREVENTIVA/CORRETIVA), descrição, data, situação (CHECK ABERTA sem conclusão /
  CONCLUIDA com conclusão ≥ data), leitura + medidor, oficina (FK parceiro), valores (2 casas), horas paradas, máquina do
  serviço e serviço (FKs opcionais), plano (FK), `operation_id` único por cliente, exclusão lógica.
- `ManutencaoBemItem` (nova): produto, depósito, unidade, quantidade, fator, quantidade de estoque, movimento e estorno
  (FKs e uniques), `excluido_em`.
- `DiarioMaquina`: + `excluido_em`, `excluido_por_id`, `excluido_por_nome` (anuláveis).
- `DiarioMaquinaProduto`: + `movimentacao_estorno_id`, `excluido_em` (anuláveis) e índice `(cliente_id, movimentacao_estorno_id)`.
- Uniques/índices tenant-first, FKs compostas RESTRICT, RLS com política só do backend. Pinada no manifesto
  (`MIGRATIONS_APROVADAS`) e o bloco de RLS em `DO_RLS_APROVADOS`; colunas exigidas no preflight.
- **Aplicar em produção só com o GO escrito do proprietário.** Antes dela: 422 `manutencao_indisponivel` nas rotas novas.

## Decisões de desenho

- Origem do movimento de estoque: a mesma do diário (`processo_area`, saída do processo), com o texto "Manutenção: <bem>".
  Uma origem nova exigiria mexer na reconciliação, na exclusão com recálculo e nos rótulos do motor, sem ganho agora.
- O plano é reprogramado pela manutenção em vigor mais recente que o cumpre (criar, corrigir, concluir e excluir usam a
  mesma conta); se nenhuma sobra, o plano fica como estava.
- Correção do diário com a máquina já fora do serviço é aceita (é correção de histórico); serviço concluído recusa.
- A exclusão de um registro de troca de implemento não desfaz a troca na máquina do serviço.

## Fora desta fatia

- A tela (PR de visual).
- Reabrir serviço concluído com permissão.
- O histórico da máquina juntando manutenções e diário (leitura).
