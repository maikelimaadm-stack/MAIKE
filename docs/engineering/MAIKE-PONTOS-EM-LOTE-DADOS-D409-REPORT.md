# Relatório: pontos em lote mostram os dados do tipo no "Para todos" (D-PROD-409)

**Data:** 2026-12-01 · **Branch:** `claude/bold-hypatia-xvovry` · **Decisão:** [D-PROD-409](./DECISIONS.md)

## Pedido

O proprietário: "em pontos em lote quando escolho exemplo cocho não aparece as outras informações necessárias a preencher".

**Numeração:** `node scripts/dev/proxima-decisao.mjs` indicou D-PROD-409. O marcador passa a D-PROD-410.

## Causa

O painel do lote (D-PROD-405) tinha no "Para todos" só tipo, nome e sigla. Os campos obrigatórios do cocho, do depósito e do bebedouro só apareciam abrindo cada ponto no formulário. Escolher "Cocho" não mostrava nada, e o Salvar recusava o lote pela falta do depósito, do limite, da metragem ou da cobertura.

## O que mudou

| Tipo escolhido no "Para todos" | Campos que aparecem (aplicados a todos) |
|---|---|
| Cocho | Depósito de onde sai o produto (padrão: o mais perto de cada ponto), produto padrão, limite (kg), metragem (m), cobertura |
| Depósito | Limite (kg), estoque mínimo (kg) |
| Bebedouro | Tipo, capacidade de água (litros), origem da água, rotinas de limpeza e inspeção |
| Outros | nada a mais |

- "Aplicar a todos" leva tipo, nomes em sequência e esses dados a cada ponto.
- Campo vazio não apaga o que o ponto já tinha; só entram os campos do tipo escolhido.
- Setor e pastos continuam vindo do pasto em que cada ponto foi marcado.
- Cada ponto continua podendo ser aberto e ajustado no formulário de sempre.

## Arquivos

- `src/domain/mapa/cadastroPontosEmLote.js`: `dadosComunsDoTipo`; `aplicarTipoATodos` aceita `dados`.
- `src/components/mapa/PainelPontosEmLote.jsx`: os campos do tipo no "Para todos".
- `src/components/mapa/useLoteDePontos.js`: entrega os depósitos da fazenda ao painel.
- `src/components/mapa/FormularioPonto.jsx`: `ProdutoSuplementacaoSelect` exportado (o mesmo seletor de produto).
- `src/styles/editor-no-mapa.css`: o bloco dos dados e a nota.

## Testes

- `tests/smoke/pontosEmLoteDadosD409.test.jsx`: LD1 (regra pura) e LD2 (painel por tipo; Aplicar a todos completa o cocho).
- `tests/smoke/pontosEmLoteD405.test.jsx`: o formulário falso ganhou o seletor de produto.
