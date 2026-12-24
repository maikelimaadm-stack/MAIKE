# Corrigir antes de confirmar e a segunda ordem: tela (D-PROD-844)

**Data:** 2026-12-23 · **Tipo:** visual · **Decisão:** D-PROD-844 em `DECISIONS.md`

## O que muda para quem usa

| Onde | Antes | Depois |
|---|---|---|
| Lançamentos prontos | Confirmar ou recusar | "Corrigir" abre a quantidade, o valor, a data e o texto ali mesmo |
| Relatórios, Montar | Uma ordem só | "Depois por", com o sentido dela |

## Celular (R14 a R16)

Os mesmos campos dos outros lançamentos: número com o teclado de número, data no calendário e escolha no menu suspenso do sistema.

## Conferido

`makAutomacoesD737`, `makRelatoriosTelaD738`, idiomas, tipos, tamanho, e fotos no computador, no tablet e no celular, claro e escuro.

**Reversão:** reverter o commit.

## Erros da prova final do Studio

- **O aviso de "Juntar e somar" dizia o número de lotes.** O texto sugerido pegava a primeira conta, que é "Quantos registros"; em "diesel abaixo de 200 litros" saía "DIESEL S10: 3". Agora fala da conta que a condição compara, senão da soma. Quando as contas mudam, o texto acompanha só se ainda é o que a tela sugeriu; o que a pessoa escreveu fica.
- **A pizza de uma fatia só não aparecia.** O contorno claro que separa as fatias cobria a cor do anel, que é desenhado como círculo.
- **O aviso da preventiva saía com um código do sistema** ("cmy0t…: 1.260 h, (vazio)"). Agora: máquina, plano e situação, pelo nome. Campo que termina em `_id` nunca é o assunto do texto sugerido, em lista nenhuma.
- **O aviso de indicador não dizia se subiu.** Agora leva o valor do período anterior, e a variação ou a meta quando a condição olha para elas. O texto acompanha a condição enquanto for a sugestão da tela.
- **Campo vazio aparecia como "sem nome"** no gráfico, no painel e no total de um grupo: agora é "Não informado".
- **Leitura não se soma:** horímetro, quilometragem e percentual de um módulo criado entram pela média quando a coluna vier marcada com `leitura` pela base do Studio.
