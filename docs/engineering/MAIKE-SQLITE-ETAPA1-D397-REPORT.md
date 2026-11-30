# Relatório — SQLite no app, etapa 1: a base, sem perder nada (D-PROD-397)

**Data:** 2026-11-30 · **Decisão:** [D-PROD-397](./DECISIONS.md) · **PR:** #485 (junto com a D-PROD-396, a pedido do proprietário) · **Migration do servidor:** nenhuma · **APK:** novo (plugins nativos)

## Pedido

O proprietário: "vamos mudar tudo para sqlite ok [...] faça na mesma pr ok porque dai farei testes". Antes, pediu a
comparação da sincronização com dois apps de referência (feita fora do repositório). O resultado: o MAIKE é melhor no
envio seguro e os apps de referência são melhores no armazenamento e no que mostram à pessoa. Para o site, o proprietário
disse que não precisa de nada sem internet.

## O que mudou

- **SQLite no app:** com `@capacitor-community/sqlite` 8.1.1, tudo o que o celular guardava no IndexedDB passa para o SQLite:
  - a fila do motor;
  - a fila antiga de cadastros;
  - as cópias das listas e as respostas guardadas.
- **Fotos e áudios:** viram **arquivos** na pasta do app (`@capacitor/filesystem` 8.1.6, `maike-arquivos/`). O banco guarda
  só o caminho, e o arquivo sai junto com o registro.
- **Nenhuma tela mudou:** a troca é por baixo das três "portas" (`IndexedDBManager`, `filaDeEnvio`, `respostasOffline`),
  que mantêm as mesmas funções. A pasta nova é `src/lib/armazenamento/`.
- **Banco:**
  - uma conexão, com uma operação de cada vez;
  - gravação de vários itens numa transação, tudo ou nada;
  - esquema versionado (`esquema_versao`);
  - tabelas genéricas nesta etapa: `registros`, `sequencias`, `arquivos` e `kv`.
  As tabelas por entidade são a etapa 2.
- **Cópia do banco antigo:** roda uma vez, na primeira abertura do APK novo, antes de qualquer leitura ou gravação.
  - Copia as três bases com as mesmas chaves (os códigos `operation_id` continuam os mesmos) e os Blobs viram arquivos.
  - Rodar de novo não duplica, e uma cópia interrompida é refeita.
  - Só no fim grava a marca de "feita". O IndexedDB fica como cópia de segurança.
- **Depois da cópia, nunca volta para o IndexedDB.**
  - O IndexedDB vira cópia velha: voltar a ele poderia reenviar em dobro a fila antiga e perder o que fosse gravado ali.
  - Se o SQLite não abrir, o app tenta de novo algumas vezes. Se continuar sem abrir, gravar no aparelho dá erro na tela.
  - A marca fica no `localStorage` e no próprio SQLite.
- **O que continua no IndexedDB, sem mudança:** o site, os testes e o APK antigo que recebe este pacote pela atualização
  automática (sem os plugins). O "site só online" é um passo à parte.

## Testes

- Um SQLite falso sobre o `sql.js` (só nos testes) e arquivos em memória.
- `armazenamentoSQLiteEtapa1` (18 testes):
  - a loja genérica faz o mesmo que o IndexedDB;
  - fotos e áudios voltam iguais;
  - as respostas guardadas;
  - a migração das três bases: idempotente e retomável;
  - nunca volta ao IndexedDB depois da cópia;
  - o site continua no IndexedDB.
- Suítes existentes rodadas também com tudo no SQLite: motor (30), envio sem perda (23), fotos da tarefa (10), ações da
  tarefa (12), id do aparelho (10) e dados sem internet (16).
- A suíte completa, os gates e o lint: ver o PR.

## Conferir no celular (TESTE 42)

1. Instalar por cima com coisas esperando envio: tarefa com foto, leitura de cocho e cadastro sem internet. Tudo tem de
   aparecer igual e subir sem duplicar.
2. Fechar o app no meio da primeira abertura e abrir de novo: tem de terminar a cópia.
3. Foto e áudio sem internet: tirar, fechar, reabrir e enviar.

## Riscos e limites

- **Não voltar o pacote do app para antes deste:** um pacote antigo, no APK novo, leria a cópia velha do IndexedDB.
- **Primeira abertura um pouco mais lenta,** por causa da cópia.
- **APK alguns MB maior,** por causa da biblioteca do SQLite.
- **iOS:** não foi sincronizado aqui. Num Mac, é preciso rodar `npx cap sync ios` e `pod install`.
- **WAL:** o código tenta ligar e anota se o plugin aceitou; falta confirmar no aparelho.

## Próximo (etapa 2)

- **Catálogo de entidades:** cada entidade é declarada uma vez (rota, campos, "sem internet sim ou não"), e dele saem a
  tabela do SQLite, a sincronização incremental e o tipo no motor.
- Os cadastros da fila antiga passam para o motor, com código único.
- As telas leem do SQLite.
- Etapa 3: primeiro acesso com etapas e retomada, "última sincronização" à vista e selo/filtro "não enviado".
