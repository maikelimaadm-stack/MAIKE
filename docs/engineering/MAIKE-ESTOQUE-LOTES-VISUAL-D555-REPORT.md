# MAIKE-ESTOQUE-LOTES (visual) — campo Lote no desenho das atividades (D-PROD-555)

**Data:** 2026-12-11 · **Decisão:** D-PROD-555 · **Tipo:** visual (a configuração foi a D-PROD-550) · **Migration:** nenhuma · **Build novo do app:** não precisa

O proprietário viu o desenho do campo antes ("ok vamos resolver isso logo").

## O que mudou

| Parte do campo | Antes | Agora |
|---|---|---|
| Caixa do campo | borda tracejada | sem borda: título "Lote" e o link à direita |
| Automático | lista "lote · vence dd/mm … quantidade" | caixa cinza "Automático pelo vencimento", uma linha por lote usado; vencido só com o nome em vermelho |
| Escolher lotes | linha com "(saldo X)", aviso amarelo de vencimento e campo largo | uma linha por lote: nome, "Vence dd/mm/aaaa" (vencido em vermelho), quantidade e "de 🔒saldo"; "Usando X de Y" no fim |
| Link | "Usar a sugestão (vence primeiro)" / "Escolher lotes" | "Voltar para automático" / "Escolher lotes" |
| Notas e erros | texto solto, vermelho | notas cinza; sem lote com saldo e erro da soma no amarelo das notas de alerta |

Onde vale: saída e transferência do Estoque, venda e retificação no financeiro, cocho e abastecimento (todos usam o `CampoLotes`). Mesmo comportamento, mesmos `data-testid`, mesmo corpo enviado ao servidor.

## Peças

- Classes que já existiam: `mk-ati__auto`, `mk-ati__auto-lin`, `mk-ati__lote`, `mk-ati__lote-venc`, `mk-ati__link`, `mk-mv__cat`, `mk-mv__qtd-ed`, `mk-mv__qtd-max`, `mk-mv__resumo`, `mk-lt__nota`.
- Novas: `mk-lotes`, `mk-lotes__topo`, `mk-lotes__tit`, `mk-lotes__lista` em `src/styles/lancar-atividade.css`, só com tokens `--ds-*`.

## Testes

- `tests/smoke/estoqueLoteCampo.test.jsx`: confere a linha do lote no desenho novo e o "Usando".
- **R14/R15:** igual no app (iPhone e Android) e no site, no computador e no celular.
