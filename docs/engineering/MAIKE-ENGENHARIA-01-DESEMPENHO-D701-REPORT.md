# Engenharia, PR 1 — desempenho e escala (D-PROD-701)

**Missão:** primeira PR do programa de engenharia. Sem migração, sem CSS novo e sem mudança visual.

## Medidas, antes e depois

Tudo medido na mesma máquina (4 processadores, PostgreSQL 16 local, dados inventados). Serve para comparar, não para prometer o tempo de produção.

| Medida | Antes | Depois |
|---|---|---|
| Partida do servidor, 4 processadores (mediana de 7) | 2,2 s | 0,9 s |
| Partida do servidor, 1 processador (mediana de 7) | 3,1 s | 1,25 s |
| Peso projetado de uma fazenda média | 91 a 108 ms | 32 a 38 ms, mesma resposta |
| API com 1 pessoa, p50 / p95 | 11 / 102 ms | sem mudança que se note |
| API com 10 pessoas, p95 | 326 a 342 ms | 196 a 201 ms |
| API com 10 pessoas, pedidos por segundo | 76 a 79 | 108 a 116 |
| API com 50 pessoas, p95 | não terminou no prazo da medição (130 s) | 721 a 726 ms, sem erro |
| JavaScript inicial do site | 2.133 KB (652 KB compactado) | 1.146 KB (353 KB compactado) |
| Leituras ao voltar ao mapa depois de 70 s | 22 | 12 |
| Leituras depois de mover um lote | 17 | 8 |
| Chamadas do gráfico do Início | 7 | 1 |
| Ordenar 2.000 linhas | 113 ms | 4 ms |

A API foi medida no cenário `pequeno` (3 fazendas, 10 mil movimentações), com 18 rotas de verdade, duas vezes de cada lado. No cenário `medio`, `/processos-area` e `/estoque-lotes-nota` continuam sendo as mais lentas e pesadas: devolvem a lista inteira.

Em produção, antes desta PR (14 a 20/12): 3,5 s na partida fria e 0,08 s com o servidor acordado. A conferência depois da publicação entra no relatório final.

## O que mudou

- **Servidor:** `shared/http/validadoresSobDemanda.js`; pacotes de IA carregados no uso; trava da área mais leve (`rebanhoLedgerNucleo.js`) e a ordem das travas no cadastro da entrada (`loteService.js`); `pesoProjetado.js`; `GET /rebanho/saldos?datas=`.
- **App:** Mapa Geral e janelas de Atividades sob demanda, com pré-carga (`lib/app/precargaDoMapa.js`); releitura do mapa e do rebanho por chave; gráfico do Início numa chamada; comparador único na tabela; aba Atividades relê a cada minuto, e não a cada troca de aba.
- **Carga:** `scripts/performance/carga/` (ver o README de lá).

## A trava da área

`FOR NO KEY UPDATE` mantém a fila entre manejos e com quem edita ou apaga a área; só deixa de segurar quem grava algo ligado a ela. Com ela, o cadastro da entrada de animais podia travar em ciclo com outro manejo, porque pegava a numeração da organização antes da área. Agora pede empresa, área e cocho primeiro. `travaDaAreaNoManejo` cobre: manejos em fila, tarefa que não espera, edição e exclusão que esperam, e a entrada ao mesmo tempo que outro manejo.

## Riscos e como conferir

- Um schema de rota errado já não derruba a partida: a rota dele responderia 500. `validadoresSobDemanda.test.mjs` monta todos.
- A primeira chamada de cada rota paga o próprio validador (cerca de 1 ms; o maior, 20 ms).
- No site, quem perde o sinal nos segundos entre a primeira tela e o fim da pré-carga só abre o mapa quando o sinal voltar.

## Fora desta PR

- Índices do banco: prontos e testados, vão na PR 2 com a migração.
- Limite nas listas de camadas do estoque e de planejamentos: muda o contrato, com as frentes donas.
- Permissões lidas em mais de um relógio; reaproveitar os cochos dentro do manejo (não é seguro sem reler).
- Letras externas do `index.html` (Visual) e tempo de cache dos arquivos do site (configuração da hospedagem).
