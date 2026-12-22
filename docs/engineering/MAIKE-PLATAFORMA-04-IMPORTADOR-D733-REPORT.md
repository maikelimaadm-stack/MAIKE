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

## Limites conhecidos

- **Velocidade.** Cada linha é um cadastro completo pela rota. Com o banco longe do servidor, milhares de linhas levam vários minutos, com a tela aberta repetindo a chamada. Não foi medido em produção.
- **O ensaio é amostra.** As outras linhas passam pela conferência; o que só a rota sabe aparece na gravação, na linha, sem parar as demais.
- **Guarda.** As linhas de uma importação concluída, com documento de parceiro, ficam no banco. Cancelar apaga as que não foram gravadas. Limpeza automática apaga dados e depende do sim do proprietário.
- O número de linhas vale para o arquivo inteiro, somando as abas.
- O CEP que perdeu o zero da esquerda entra como está na planilha.
- Tanques, depreciação e responsável da máquina se preenchem depois, no cadastro.

## Banco

Migração `importador`: `Importacao`, `ImportacaoLinha` e `ModeloDeImportacao`. Não toca em nenhuma tabela que existe. A data do nome é acertada no dia da PR.

## Falta para abrir a PR

- Pôr as três tabelas nos inventários de `scripts/ops/sql-editor/` e em `scripts/deploy/premergeMigrateLib.mjs`, com a data final. Até lá, `sqlEditorBootstrap` acusa as tabelas a mais.
- A tela.
