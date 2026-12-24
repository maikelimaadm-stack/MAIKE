# O Studio com 100 mil registros: medida e correções (D-PROD-866 a 868)

Fatia: MAK Studio, desempenho das telas novas · branch `claude/medir-100-mil`

## Como foi medido

- Banco de teste com dados inventados: um módulo com 12 campos, 100 mil registros em quatro anos, 700 mil linhas de índice, 100 mil comentários (300 num registro só), 20 listas guardadas e 400 parceiros.
- **Medido no servidor:** pelas rotas reais, por HTTP, 5 a 11 vezes cada (o painel, até 7). Computador de 4 núcleos, banco na mesma máquina.
- **Medido no navegador:** Chromium, com 2.000 registros na tela, quatro vezes. "Celular" é o tamanho de um celular com o processador quatro vezes mais lento; não é aparelho de verdade.
- **Estimado:** o que a rede acrescenta. Um pedido a mais custa perto de 0,1 s no Wi-Fi e de 0,2 a 0,3 s no 4G; o quadro e o calendário fazem dez, um atrás do outro.

## Da mais lenta para a mais rápida (segundos, típico e pior)

| Tela | Antes | Depois |
|---|---|---|
| Painel, 12 meses (24 mil registros) | 12,2 · 12,4 | 2,1 · 2,2 |
| Painel, desde o começo (100 mil) | 4 dos 5 quadros recusados | 5,7 · 5,8 |
| Painel, como abre: mês até hoje | 4,8 · 5,3 | 0,7 · 0,7 |
| Lista no celular, abrir com 2.000 (desenho) | 8,5 · 8,6 | 2,5 · 2,5 |
| Lista no celular, voltar para ela (desenho) | 6,4 · 6,4 | 0,5 · 0,5 |
| Relatório cruzado, 12 meses | 4,2 · 4,6 | 0,7 · 0,7 |
| Relatório simples, sem período (100 mil) | recusado | 2,0 · 2,1 |
| Automação de todo dia, 12 meses | 4,2 · 4,3 | 0,1 · 0,1 |
| Automação de todo dia, sem período | falhava, e depois de 8 vezes se desligava | 0,2 · 0,2 |
| Testar uma automação de 12 meses | recusado depois de 20 | 0,6 · 0,6 |
| Quadro e calendário, trazer os 2.000 (servidor) | 0,4 · 0,4 | 0,3 · 0,3 |
| Quadro, desenhar no computador · no celular | 0,2 · 1,4 | 0,2 · 0,3 |
| Calendário, desenhar no computador · no celular | 0,1 · 0,3 | 0,1 · 0,3 |
| Abrir uma lista guardada, com busca | 0,7 · 0,8 | 0,6 · 0,7 |
| Automação ao lançar, 1 registro · 900 de uma vez | 0,1 · 0,2 | 0,1 · 0,2 |
| Comentários: abrir, voltar, escrever | 0,02 · 0,03 | 0,02 · 0,03 |
| Listas guardadas: ver, guardar | 0,02 · 0,05 | 0,02 · 0,04 |

O painel pede cinco relatórios de uma vez; o tempo é o de todos prontos, num servidor só.

## O que era

- **Leitura do módulo (painel, relatório e automação):** repetia a procura inteira a cada 2 mil registros, sem dizer ao índice de que módulo falava, e montava todas as colunas de cada registro para usar duas.
- **Teto de 50 mil:** a condição da automação só era aplicada depois de ler tudo. Uma regra que acharia 52 encomendas falhava porque o módulo tinha mais de 50 mil.
- **Lista no celular:** desenhava as 2.000 linhas para mostrar dez.

**Nenhum índice novo no banco**: os que existem bastam. Nenhuma migração.

## Fica como está

- O quadro e o calendário mostram os 2.000 mais novos, e a conta de cada coluna é desses; a tela avisa. Procurar traz os mais antigos.
- O cruzado cabe 30 colunas: quatro anos por mês não cabem, e a mensagem diz para juntar por ano.
- O servidor chegou a 690 MB com o painel de 100 mil aberto; roda com 512 MB de memória de programa.

## O lançamento dividido por natureza (D-PROD-866)

Cancelar o lançamento tira o que a automação tinha deixado pronto por cada parte dele, e o aviso que falava só dele. `plataformaPorNatureza.test.mjs` prova, contra PostgreSQL; sem a correção os três casos falham.

## Conferência

- `makStudioLeituraRapida.test.mjs`: vinte condições diferentes comparadas com o motor, linha a linha; índice de versão anterior; só o necessário sai do banco; recusa sem ler. `listaAosPoucosD868.test.jsx`: celular, cartões, volta de um registro lá de baixo, aparelho antigo.
- Banco: 871 testes do Studio, da plataforma e da conversa. Telas: 9.016. Regras do projeto: 1.403.
