# Plataforma — relatórios (D-PROD-732)

- **Tarefa:** módulo único, relatórios
- **Branch:** `claude/plataforma-03-relatorios`

Com migração (só cria uma tabela), sem tela nova e sem mudança visual. Só para quem está em `MAK_STUDIO_LIGADO_PARA`.

## O que funciona

Pelas rotas do topo de `backend/src/plataforma/rotasDosRelatorios.js`, sobre as 20 listas de dados do catálogo.

| Parte | O que aceita |
|---|---|
| Dados | Uma lista por relatório, com período, recorte por cadastro e filtro (o mesmo motor de condições das automações) |
| Lista | Uma linha por registro, colunas na ordem pedida, conta por linha e total por coluna |
| Grupos | Até cinco campos, data por dia, mês ou ano, subtotal do primeiro grupo e total geral |
| Contas | Soma, média, média ponderada, contagem, contagem de diferentes, menor e maior |
| Sobre outras colunas | Percentual do total, acumulado, valor do período anterior, variação e fórmula, em qualquer combinação |
| Comparação | Com o período anterior ou o mesmo período do ano anterior. O grupo que sumiu aparece com zero |
| No alto | Até seis indicadores oficiais, no mesmo período |
| Saída | Páginas de até 500 linhas; arquivo CSV ou XLSX com todas |
| Prévia para a conversa | Quantas linhas, as três primeiras e o total, no idioma da fazenda |
| Guardar | Até 100 relatórios só da pessoa. Dividir com outras é publicar como definição, com teste, versões e fazendas |

| Peça | Onde |
|---|---|
| Definição, conferência, alterações, conta, CSV e planilha, sem servidor | `compartilhado/plataforma/relatorios/` |
| Leitura, permissão, limites e arquivo | `backend/src/plataforma/relatorios/` |
| Publicados, guardados e compressão | `backend/src/plataforma/porta/` (`relatorios`, `fazerZip`) |

## O que muda para quem usa

- **Permissão de quem abre.** A coluna que a pessoa não vê sai, com as que dependem dela, e a resposta diz quantas. Filtro, grupo ou "só as primeiras" por um campo que ela não vê é recusado: tirar em silêncio mudaria o número.
- **Exportar é outra permissão.** Precisa da ação "exportar" na tela de onde o dado vem. Quem só vê, não leva. Cada exportação fica no histórico.
- **Unidades e moedas não se misturam.** Quilo com litro e real com dólar deixam a conta vazia, com o motivo. "As 10 maiores" entre moedas é recusado.
- **Vazio não vira zero.** O total diz quantos registros ficaram fora por não terem valor.
- **Subtotal e total saem das linhas**, nunca da soma ou da média dos grupos.
- "Sal" e "SAL" são o mesmo grupo.
- Quem abre pode trocar período, comparação e recorte na hora, sem mudar o relatório guardado.

## O que não existe

- **PDF.** O projeto não tem com o que gerar no servidor, e o pedido o condiciona a isso.
- **Tela.** O servidor responde; montar e abrir pela tela é do MAK Studio, e pela conversa, do MAK IA (o construtor está pronto para os dois).
- **Mais de uma lista de dados no mesmo relatório.** Cada lista já traz os nomes dos cadastros ligados a ela.
- **Envio agendado**, por e-mail ou aviso.
- **Traduzir** os títulos e textos: número, data e mês seguem o idioma da fazenda; as palavras estão em português.

## Limites conhecidos

- 50 mil registros por leitura, a mesma regra das fontes. Acima disso é recusado, nunca um total pela metade.
- Registros vezes colunas e fórmulas têm um teto, porque a conta não cede a vez no servidor. No teto, 50 mil registros com 40 contas levaram 4,3 s para calcular e 2,1 s para virar planilha, numa máquina de teste; 20 colunas de lista, 0,5 s e 2,2 s. **Não foi medido em produção.**
- Arquivo de até 4 MB, o que a hospedagem entrega.
- Cada página refaz a conta: se um lançamento entra entre uma página e outra, a segunda já vem com ele.
- Número com mais de 15 algarismos vai para a planilha como texto, para não perder nenhum.

## Banco

`RelatorioSalvo`, na mesma migração do importador. Não toca em nenhuma tabela que existe. Aplicação, volta e ensaio em `MAIKE-RELATORIOS-E-IMPORTADOR-RUNBOOK-RELEASE.md`.

## Revisão antes da PR

Vinte e três pontos. Corrigidos com teste:

| O que foi achado | O que mudou |
|---|---|
| Fórmula sobre variação, percentual ou acumulado saía errada ou vazia | As colunas se calculam na ordem em que foram escritas; o que vem do acumulado espera a ordem das linhas |
| Indicador "no mesmo período" usava o padrão dele quando o relatório limitava a data pelo filtro | O relatório com indicador de período precisa do período, e o arquivo escreve o de cada indicador |
| Um relatório guardado estragado derrubava a lista da pessoa | Teto de profundidade, conferência da forma antes de tudo, e o estragado aparece como "não abre" |
| Média de número inteiro com 12 casas, e fórmula sobre ela recusada | O motor trata a média como decimal |
| O dobro de quilos somava com o dobro de litros | A conta guarda a unidade da linha |
| Moeda errada no título do arquivo em três situações | Agrupar por valor pede a moeda; valor sem unidade aparece sem unidade; a coluna da moeda é reconhecida pelo campo |
| Total ignorava linhas sem valor sem avisar | A quantidade vai na resposta e no arquivo |
| Tipo trocado no documento dava erro interno | Recusa com o lugar do erro |
| Guardar um filtro pela metade gravava e respondia erro | O resumo é escrito antes de gravar |
| 50 mil linhas com 40 colunas de fórmula prendiam o servidor por 20 segundos | Teto de trabalho, conta fora da transação e tamanho do arquivo estimado antes |
| Automação aceitava período nulo depois da extração do código comum | Voltou a recusar |

Mais: percentual e acumulado só do que se soma, campo calculado leva junto a permissão de exportar do que ele usa, o resumo não mostra o nome do que a pessoa não vê, ano digitado pela metade é recusado, mês no formato do idioma.

Ficou como está: "até 31/12/9999" num período é recusado.

## Testes

- `plataformaRelatoriosMotor`: conferência, contas, permissão, alterações e arquivos, sem banco.
- `plataformaRelatorios`: rotas reais com PostgreSQL. O total é conferido com uma consulta à parte; isolamento entre pessoas, fazendas e clientes; o papel de produção, que não é dono das tabelas.
- A planilha foi aberta em dois leitores independentes, à mão: texto, número, data e negrito certos, sem fórmula.
- Não rodado: aparelho, produção.
