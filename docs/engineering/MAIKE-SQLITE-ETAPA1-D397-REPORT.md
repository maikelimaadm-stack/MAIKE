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

## Etapa 1b — o armazenamento certo e leve (os "ruídos" do TESTE 42)

**Sintoma no TESTE 42 (SQLite ligado), com e sem internet:** o mapa e a abertura travavam, camadas apareciam vazias e
depois "pulavam", e havia recargas. No TESTE 41 (IndexedDB) não havia. **Causa:** o custo de cada leitura e gravação:
- a serialização esperava a cada pedaço do registro, na mesma linha de execução da tela;
- vários MB iam e voltavam pela ponte nativa;
- a fila de envio, com fotos e áudios dentro, era lida inteira muitas vezes por minuto.

A revisão independente do PR mediu e apontou cada ponto. O que mudou, na ordem da prioridade:

1. **Serialização síncrona** (`serializacao.js`). Gravar é um `JSON.stringify` com troca de valores. Fotos e bytes só
   ganham o caminho do arquivo e são escritos depois, fora da fila do banco. Ler é um `JSON.parse` com uma passada síncrona,
   e só busca arquivo quando o texto tem a marca de arquivo. As marcas são as mesmas de antes: o que o TESTE 42 gravou
   continua valendo. A leitura "sem arquivos" devolve a referência ao arquivo (tipo, nome e tamanho), sem os bytes.
   Gravar de volta essa referência mantém o mesmo arquivo.
2. **Esquema v2 com tabelas próprias** (passo 2 em `PASSOS_DO_ESQUEMA`, `tabelasProprias.js`):
   - **`respostas`:** colunas `tenant`, `caminho`, `em`, `pedido_em`, `marca`, `formato` e `corpo`, com índice por
     `(tenant, em)`. "Fica a do pedido mais recente" (D-PROD-343) virou um comando só, que compara colunas sem ler o
     corpo. Listar os caminhos lê só `caminho`. A poda e a saída da conta são comandos sobre colunas.
   - **`fila_envio`:** o que o motor filtra e ordena fica em colunas, com índices por `(cliente_id, estado)` e
     `(sequencia)`. `meta` guarda o item sem o payload. `payload` e `resultado` ficam à parte.
   - **A porta da fila ganhou `listarResumo()`**, que devolve os itens sem o payload. Gravar um item do resumo é recusado,
     porque apagaria o payload. `listar()` filtra por tipo e "sem os enviados" no próprio banco, e lê "sem arquivos" quando
     pedido. No IndexedDB a superfície é a mesma.
   - **Passagem do v1 para o v2.** Leva o que estava em `registros` das respostas e da fila para as tabelas novas, com as
     mesmas chaves e campos, e tira de `registros`. Tudo vai numa transação junto com o passo: interrompida, nada muda, e
     a próxima abertura faz de novo. As respostas, que podem somar dezenas de MB, passam dentro do próprio banco, sem os
     corpos irem e voltarem pela ponte. Sem as funções JSON do SQLite, passam uma a uma pelo app. Os arquivos da fila não
     mudam de lugar nem de dono. Os cadastros, a fila antiga e as fotos continuam em `registros`; as tabelas por entidade
     ficam para a etapa 2.
3. **Fila de envio leve.**
   - **Anexos de comentário e fotos da conclusão vão como arquivo.** Comentários (foto e áudio) e fotos da conclusão
     (`fotos_adicionar`) entram na fila como arquivo (o Blob), não como `data:` dentro do payload. Só na hora de enviar
     viram `data:` no corpo do pedido, como o servidor espera. O item antigo, com `data:` no payload, continua indo como
     está.
   - **O gravador de áudio entrega só o Blob,** sem ler os bytes.
   - **Item confirmado guarda só o necessário:** o resultado e o payload sem as partes pesadas. Os arquivos dele são
     apagados.
   - **O motor lê pouco.** Ordem, contagem, quem espera o quê e limpeza usam o resumo. As conferências usam o payload "sem
     arquivos". Só o item que vai ao servidor é lido com os bytes. Se a foto guardada não abrir, o item vai para
     "precisa de atenção". `contagemDaFila()` responde ao "tem algo esperando?" de minuto em minuto sem ler payload.
   - **Espelho da fila em memória: avaliado e não feito.** No site várias abas gravam na mesma fila, e o motor não é o
     único que escreve. Com o resumo sem payload, a leitura da fila ficou barata. A consistência de um espelho custaria
     mais do que ganharia.
   - **Tela da fila (`useFilaDeEnvio`).** Uma leitura compartilhada por todos os que estão montados. Eventos seguidos viram
     uma leitura só, depois de 200 ms. O estado só muda quando o resultado muda. As fotos guardadas entram só com tamanho e
     tipo.
4. **Fotos sem ler bytes à toa.** Há leitura "sem arquivos" das fotos guardadas (`getAllPendingTarefaImagesSemArquivos`,
   `getTarefaImagesOfflineSemArquivos`). Contar, listar e conferir usam essa leitura, e os bytes só são lidos para enviar
   ou mostrar a foto. Tentativa e erro de envio regravam os campos; o arquivo continua o mesmo.
5. **Cópias das listas do mapa (`entity_cache`), no app.** A cópia fica na memória depois de lida ou gravada, e a gravação
   no banco vai por trás, na vez baixa. Várias gravações da mesma lista viram uma, e o refresh da tela não espera o banco.
   A capacidade `tarefas` grava a lista crua do servidor, e as ações do aparelho entram só na visão (achado 3.3).
6. **Mapa.** O `atualizar-mapa` relê só as chaves pedidas no evento, com uma leitura por chave, e põe o resultado direto
   nas consultas da tela. Sem chaves, relê as de sempre e as que estão abertas. Antes invalidava todas as consultas e
   ainda as refazia. Erro ao ler a cópia (`getMapaCachedData`) conta como "sem cópia", e a leitura segue para a rede.
7. **Respostas na memória**, agora em cima da tabela `respostas`.
   - **Saída da conta (achado 3.1):** cada tenant tem uma época. A gravação por trás confere a época no mesmo trabalho do
     banco, logo antes de escrever. A gravação que esperava a vez não volta depois do "apagar tudo".
   - **Sem cópia na memória,** a hora do pedido guardada é conferida pela coluna antes de a memória aceitar uma resposta
     mais velha.
   - **O corpo devolvido é só leitura** e está documentado assim. Não é congelado: é o mesmo objeto que a leitura da rede
     devolve a quem pediu. Congelar quebraria quem só ordena a própria lista, e a revisão não achou quem mude o corpo.
8. **Fila do banco.**
   - **Banco que não abre depois da cópia:** a abertura do app tenta algumas vezes e desiste (`desistirDoBanco`). Daí em
     diante, cada chamada falha na hora, sem tentar abrir de novo, até a próxima abertura do app.
   - **Trabalho demorado:** passado o tempo-limite (10 s), deixa aviso no console. O trabalho não é cancelado.
9. **Cerca contra pacote antigo (achado 3.2).** Depois da cópia, os três bancos do IndexedDB vão para a versão 1000 sem
   mexer nas lojas; banco que não existia nasce vazio nessa versão. Um pacote anterior pede a versão dele (no máximo 6) e
   recebe erro de versão ao abrir, em vez de usar a cópia velha. A cerca sobe uma vez por aparelho, antes de o app decidir
   pelo SQLite, e espera no máximo 3 s. O risco "não voltar o pacote para antes deste" fica coberto por ela: o pacote
   velho só não trabalha sem internet.
10. **Migração do IndexedDB em ordem de importância.**
    - **Ordem:** primeiro a fila do motor, depois as pendências, a fila antiga e as fotos, depois as cópias do servidor
      e, por último, as respostas guardadas.
    - **Fatias:** cada loja é lida em páginas e gravada em fatias limitadas por bytes, uma transação por fatia.
    - **Decisão sobre as respostas:** são copiadas, por último. O celular pode abrir o APK novo no pasto, sem internet. Se
      a cópia delas falhar, a migração inteira fica para a próxima abertura, que segue no IndexedDB sem perder nada.

**Testes da etapa 1b.**
- **O SQLite falso mede a "ponte":** cada ida e volta, em bytes, e as leituras e escritas de arquivo.
- **`armazenamentoSQLiteEtapa1b` (15 testes):**
  - formato igual ao da etapa 1, e um `await` por arquivo, nunca por nó;
  - passagem v1 → v2 com os dados do TESTE 42: dentro do banco, pelo app (SQLite sem funções JSON) e interrompida;
  - `pedido_em` sem ler o corpo;
  - corrida da saída da conta;
  - resumo da fila sem payload;
  - anexo de comentário como arquivo, `data:` no envio, item antigo funcionando;
  - fotos contadas sem ler arquivo;
  - cópias das listas na memória;
  - banco que desiste e aviso de demora;
  - ordem e fatias da migração e cerca.
- **`filaDeEnvioCompartilhadaSQLiteEtapa1b`:** quatro telas montadas e vários eventos dão uma leitura; resultado igual não
  redesenha.
- **`mapaCache`:** C15 (cópia crua das tarefas) e C16 (erro na cópia não derruba).
- **Testes ajustados:** os da etapa 1 que olhavam a tabela genérica agora olham as tabelas próprias.

**Conferir no celular (o próximo teste, instalado por cima do TESTE 42, sem limpar os dados).**
1. **Antes de instalar:** deixe algo esperando envio — comentário com foto e áudio, ação da tarefa, leitura de cocho. Abra o
   app novo: tudo aparece igual e sobe sem duplicar. O comentário antigo sobe com a foto.
2. **Mapa:** abrir e voltar ao mapa, com e sem internet, não pode travar nem deixar camada vazia que depois "pula".
3. **Comentário sem internet:** comentário com 3 fotos sem internet, depois abrir a janela "Sincronização" e a tarefa. A
   tela não pode travar, e a prévia das fotos aparece.
4. **Sair e entrar com outra conta:** nada da conta anterior aparece.

**Riscos e limites da etapa 1b.**
- **Passagem v1 → v2 na primeira abertura:** é uma transação só, antes de qualquer tela ler. As respostas passam dentro
  do banco, mas a duração ainda cresce com o tamanho delas.
- **Fotos da conclusão sem internet:** aparecem na tela na hora. Depois de fechar e abrir o app, só reaparecem quando
  sobem, porque a prévia é da abertura em que a foto foi tirada.
- **Cadastros, fila antiga, fotos e cópias das listas** continuam na tabela genérica. As tabelas por entidade ficam para a
  etapa 2.
