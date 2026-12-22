# Plataforma — importador de planilhas (D-PROD-733)

- **Tarefa:** módulo único, importador
- **Branch:** `claude/plataforma-03-importador`

Com migração (só cria três tabelas), sem tela nova e sem mudança visual. Só para quem está em `MAK_STUDIO_LIGADO_PARA`.

## O que funciona

Produtos, parceiros e máquinas, do arquivo ao cadastro, pelas rotas do topo de `backend/src/plataforma/rotasDoImportador.js`.

| Etapa | O que acontece |
|---|---|
| Enviar | Lê XLSX ou CSV, acha as abas, a linha do cabeçalho, o tipo de cada coluna e sugere os campos, com confiança e motivo |
| Corresponder | A pessoa confirma. Falta de campo obrigatório ou data e número com duas leituras voltam como problema |
| Simular | Confere todas as linhas: valores, listas do cadastro, repetição no arquivo e no banco, e os limites da rota. Ensaia até 5 linhas na rota de verdade e desfaz |
| Gravar | Até 100 linhas ou 8 segundos por chamada; quem chama repete até `terminou` |
| Relatório | Totais, motivos mais comuns e linha por linha, com o número da linha na planilha, a coluna e o motivo |

Também: valor para todas as linhas ("todos são fornecedores"), modelo de correspondência com nome, histórico e cancelamento.

| Peça | Onde |
|---|---|
| Ler, reconhecer, converter e conferir, sem servidor | `compartilhado/plataforma/importador/` |
| As etapas e a gravação em pedaços | `backend/src/plataforma/importador/` |
| Os três destinos, com campos, nomes conhecidos, listas e repetição | `backend/src/plataforma/porta/destinos/` |
| Descompactar com teto, ensaio, gravação de uma linha e tabelas | `backend/src/plataforma/porta/` (`zipSeguro`, `importador`, `importacoesNoBanco`) |

Formato novo entra em `FORMATOS`; cadastro novo, como um destino em `porta/destinos/`.

## O que é só contrato

`importador/destinosPreparados.js` descreve estoque inicial, contagem de estoque, lotes, animais, financeiro, pastos e atividades. **Nenhum está disponível**, e enviar uma planilha para eles é recusado. Quase todos juntam várias linhas num documento só, e o contrato de hoje é uma linha, um registro.

## Escolhas que mudam o que a pessoa vê

- A unidade do produto é obrigatória na importação, embora a rota aceite sem (viraria KG). Trocar a unidade depois de ter estoque não é possível.
- Preço, saldo e código do produto não entram: o cadastro não os guarda. A sugestão diz isso na coluna.
- Máquina sem medidor na planilha entra como "sem medidor", com aviso na linha.
- Placa, chassi e código de barras iguais contam como repetição, mesmo onde a rota aceitaria.
- CPF e CNPJ que perderam o zero da esquerda voltam a ter, só se o dígito verificador fechar, com aviso.
- O título da coluna ("Item", "Lote", "Contato") não basta para sugerir: se o conteúdo da coluna desmente o título, a sugestão cai ou some.
- Data depois de hoje em nascimento e compra é erro. O ano com dois algarismos aparece por inteiro, no aviso da linha.
- A simulação vale um dia, e a importação sem gravar, sete. Vencida, ela só pode ser cancelada.
- Outras abas com dados, colunas sem campo e linhas ocultas viram aviso na simulação e no relatório final.

## Limites conhecidos

- **Velocidade.** Cada linha é um cadastro completo pela rota e gasta um pedido do limite da sessão (600 por minuto). A importação usa até dois terços e deixa o resto para as outras telas da pessoa: no máximo cerca de 400 linhas por minuto, e 5.000 linhas levam mais de 12 minutos, com a tela aberta repetindo a chamada. Quando para, diz em `esperar_s` quanto falta. Não foi medido em produção.
- **O ensaio é amostra.** As outras linhas passam pela conferência; o que só a rota sabe aparece na gravação, na linha, sem parar as demais.
- **Guarda.** Documento de parceiro fica no banco enquanto a importação não é cancelada: o das concluídas, e também o das que ninguém terminou. Vencer não apaga nada. Cancelar apaga as linhas que não foram gravadas. Limpeza automática depende do sim do proprietário.
- **Texto somado.** As células de um XLSX, já com as repetidas e as mescladas, passam no máximo de 10 milhões de letras.
- **Dia e mês trocados antes do arquivo.** Um CSV aberto numa planilha de outro país pode chegar com datas de verdade já trocadas. Só dá para perceber se sobrou algum texto que não coube; aí a pessoa escolhe e é avisada. Se todas couberam, não há como saber.
- O número de linhas vale para o arquivo inteiro, somando as abas.
- O CEP e o código que perderam o zero da esquerda voltam a ter quando a célula tem formato de zeros ("00000-000"). Sem ele, entram como estão.
- O símbolo de moeda é conferido no formato da célula quando está escrito nele. Os formatos de moeda numerados da planilha não dizem qual é.
- Tanques, depreciação e responsável da máquina se preenchem depois, no cadastro.

## Banco

Migração `relatorios_e_importador`, junto com a dos relatórios: `Importacao`, `ImportacaoLinha` e `ModeloDeImportacao`. Não toca em nenhuma tabela que existe. Aplicação, volta e ensaio em `MAIKE-RELATORIOS-E-IMPORTADOR-RUNBOOK-RELEASE.md`.

## Revisão antes da PR

Vinte pontos, todos confirmados com prova antes de corrigir, e cada um com teste.

| O que foi achado | O que mudou |
|---|---|
| Uma etiqueta comprida no XLSX, ou espaços repetidos numa célula, paravam o servidor por segundos ou minutos | Atributo lido num passe só, etiqueta com teto, e texto de célula com teto antes de qualquer expressão. Também: e-mail, título com parênteses, número gigante, formato de célula e abas demais |
| Um XLSX de 627 KB virava 1,2 GB no banco | Teto da soma do texto das células, mesclas incluídas |
| "Item" com códigos virava nome, "Lote" com números virava "controla lote", "Contato" com telefones virava responsável | O conteúdo pesa na sugestão; sim ou não exige sim ou não; há o tipo telefone |
| "7-10" que a planilha trocou por data entrava como texto | Recusado, como já era em código |
| Nascimento "25/04/45" era gravado em 2045 | Data depois de hoje é erro, e pede o ano com quatro algarismos |
| O formato escolhido, ou o do modelo salvo, vencia a prova da coluna sem avisar | Vira problema na correspondência |
| O formato da célula era ignorado: CEP sem zero, código de 16 algarismos com zeros inventados, US$ lido como a moeda da fazenda | Zeros recolocados, código cortado recusado, moeda conferida |
| Datas de verdade misturadas com texto em outra ordem passavam como certas | "Misturado", com o motivo |
| Só a repetição era conferida de novo ao gravar | As listas também: antes da primeira linha manda simular de novo; no meio, recusa só a linha |
| A recusa por limite de abertas ficava no recibo; o limite somava os três cadastros, não segurava envios juntos e nunca vencia | Recusa desfaz o recibo; limite por cadastro, com trava, sem contar as vencidas |
| Cancelar depois de uma queda apagava a linha de um registro que tinha entrado | Procura os recibos no cadastro antes de apagar |
| CPF em coluna errada ia para o resumo da simulação | O que parece documento ou contato não vai para o resumo |
| A importação gastava o limite da sessão e travava as outras telas | Para com um terço sobrando |
| Máquina com placa e a mesma com chassi eram tidas como duas | Só o mesmo sinal, diferente, separa; senão, é parecida |
| Emoji cortado ao meio e caractere nulo davam erro 500 | Corte por letra inteira e limpeza |
| Perdas em silêncio (abas, colunas, linhas ocultas), "já foi importado" de outra aba, mescla da coluna inteira que consumia a vez das outras | Avisos; a aba no aviso; a mescla anda só pelas linhas que existem |
| Célula de texto sem valor virava o primeiro texto do arquivo | Fica vazia |
| Trocar o separador devolvia a leitura antiga; reenviar uma importação cancelada dava um erro sem sentido | O separador entra no recibo; a resposta diz que foi cancelada |

**Por que a chamada interna continua contando no limite.** Dava para marcar a chamada dentro do servidor, de um jeito que ninguém de fora imita (como a origem da D-PROD-703), e tirá-la da conta. Foi recusado: uma chamada de gravação faz até cem cadastros, e sem contar eles o limite da sessão valeria cem vezes mais para quem repetisse a chamada. As chamadas do MAK IA também contam. O limite geral não mudou.

## Falta para abrir a PR

- Pôr as três tabelas nos inventários de `scripts/ops/sql-editor/` e em `scripts/deploy/premergeMigrateLib.mjs`, com a data final. Até lá, `sqlEditorBootstrap` acusa as tabelas a mais.
- A tela.
