# Listas em páginas: lotes por nota e Planejamento (D-PROD-874)

**Data:** 2026-12-24 · **Branch:** `claude/listas-em-paginas` · sem migração, sem índice novo, sem mudança de tela

## Como foi medido

Banco de teste local, 4 núcleos, servidor e banco na mesma máquina. Uma organização com 20 mil lotes e 52 fazendas de planejamentos: uma com 10.300, algumas com 300 e o resto com 100, todos com etapas, produtos previstos e lançamentos. Mediana de 3 a 5 vezes, depois de uma de aquecimento. No site há ainda a rede, igual antes e depois.

## Servidor

| Leitura | Antes | Depois |
|---|---|---|
| Lotes por nota, 20 mil, primeira vez | 923 ms, 12,0 MB numa resposta (o limite do servidor no site é 4,5 MB) | 20 páginas de 70 ms, 0,6 MB cada (49 KB compactada) |
| Lotes por nota, das próximas vezes | a mesma resposta inteira | 16 ms, só o que mudou |
| Planejamento, 300 na lista inteira | 7.278 ms, 3,5 MB | 1.170 ms, 3,5 MB (a rota que os apps antigos usam) |
| Planejamento, abertos, fazenda com 10.300 | erro | 421 ms, 0,8 MB (42 KB compactada) |
| Planejamento, "Todas", fazenda com 10.300 | erro | 755 ms, 1,3 MB na primeira página |
| Planejamento, só atrasados | erro | 402 ms |

## Tela

Do abrir até as linhas aparecerem, com a tela de verdade falando com o servidor de verdade. Sem navegador: o desenho em pixels fica de fora, e nada foi medido em aparelho.

| Fazenda | Computador (1440) antes | depois | Celular (390) antes | depois |
|---|---|---|---|---|
| 300 planejamentos, 45 abertos | 8,2 a 8,8 s | 0,5 a 0,7 s | 7,7 a 9,1 s | 0,4 a 0,5 s |
| 10.300 planejamentos, 300 abertos | erro | 0,5 a 0,9 s | erro | 0,9 a 1,0 s |

O HTML da tela, com a lista e com um registro aberto, saiu idêntico antes e depois nas duas larguras.

## O que prova que nada ficou de fora

- `backend/tests/listasEmPaginas.test.mjs`: folhear dá a mesma lista, na mesma ordem, que a leitura inteira; busca, filtros, atrasados, contagem e totais são do conjunto; outra organização não aparece; as rotas antigas respondem igual; lotes por mudança dão a mesma lista.
- `tests/smoke/listasEmPaginasD874.test.js`: quem pede a lista inteira a recebe das páginas; sem internet vem da cópia; servidor antigo cai na lista inteira; as duas cópias da regra são iguais; o lote automático continua o mais antigo.
- `tests/smoke/planejamentoEmPaginasD874.test.jsx`: a tela pede mais ao rolar; exportar, marcar todos, ordenar e ir ao último valem para todos; queda no meio não exporta pela metade, e pedir de novo funciona.

## Limites conhecidos

- Ordenar por coluna em "Todas", com milhares de planejamentos, traz todas as páginas antes de ordenar.
- A cópia do aparelho é renovada por trás com a lista inteira, no máximo a cada 10 minutos ou depois de gravar. Com 10 mil planejamentos são cerca de 7 MB compactados.
