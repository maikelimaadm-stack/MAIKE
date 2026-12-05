PADRONIZAÇÃO DO MAPA GERAL · branch claude/padronizacao-mapa-geral · D-PROD-448

# Mapa Geral no padrão Base1: o mesmo campo de data em todos os formulários (D-PROD-448)

## Pedido

O proprietário: "consegue ajustar a padronização agora de campos, botões etc. para o meu Mapa Geral".

## O que foi conferido

Formulários abertos pelo Mapa Geral: lotes, mapa, suplementação, bebedouros e pastagem.

| Peça | Como estava | Ação |
|---|---|---|
| Campos de texto e número | `LancField` (rótulo dentro, padrão Base1) | nada |
| Escolhas | `B1Select`, direto ou pelo `SelectDoMotor` | nada |
| Botões do formulário | ✕ e ✓ do lançamento (`LancLoteRodape`) | nada |
| **Data** | **campo do navegador, com a cara de cada aparelho** | **calendário Base1** |

## O que foi feito

- Onze campos de data passam ao calendário Base1 (`B1DatePicker`), o mesmo do restante do sistema:
  - Pesagem e Movimentação;
  - Identificador do grupo;
  - os lançamentos de lote pelo `CardData` (Morte, Abate, Nascimento, Mudança de categoria…);
  - Tarefa e Transferência do depósito;
  - Abastecimento e Leitura do cocho;
  - Bebedouro e Medição de forragem.
- Como o calendário funciona: mostra dd/mm/aaaa, a data digitada vale na hora, o ícone abre o quadro, e o valor gravado continua AAAA-MM-DD.
- Saiu o ícone de calendário solto por cima do campo, porque o calendário traz o próprio botão.
- Limites:
  - onde a data não pode ser futura, os dias depois de hoje ficam apagados no quadro;
  - o "Hoje" fora do limite fica apagado;
  - as setas ↑ ↓ não passam do limite.
  - Antes, o quadro aceitava qualquer dia.

Captura conferida no computador (1280 px) e no celular (390 px), na Pesagem: o campo com o rótulo dentro, dd/mm/aaaa e o quadro do calendário abrindo embaixo.

## O que NÃO foi feito, e por quê

- **Hora** (tarefa e bebedouro): continua o campo do navegador, porque o Base1 não tem campo de hora próprio.
- **Seletor do assistente de importação de áreas:** continua Radix. No celular, dentro do diálogo, o toque não chegava ao seletor do Base1 (D-PROD-90).
- **Escolhas das ações em lote da seleção de áreas no mapa:** ficam como estão, porque estão no mesmo tipo de diálogo.

## Testes

- `tests/smoke/padronizacaoMapaGeralD448.test.jsx`:
  - M1: nenhum campo de data do navegador nas pastas do mapa;
  - M2: o `CardData` mostra dd/mm/aaaa e aceita a data digitada;
  - M3: as setas respeitam o `max`;
  - M4: os dias fora do limite ficam apagados.
- Ajustados para o campo novo:
  - `suplementacaoFormsG5` (G5-2: a data futura não é aceita, e o envio segue com hoje);
  - `lancamentoSuplementacaoEstiloManejo` (LM-3).
- Smoke inteiro.

## Para conferir

1. No Mapa Geral (app ou site), abrir um lote e lançar uma Pesagem: o campo de data mostra dd/mm/aaaa e o ícone abre o calendário.
2. Na Transferência do depósito, abrir o calendário: os dias depois de hoje ficam apagados.
3. Digitar a data (só os números, ex.: 05122026): ela vale na hora.
