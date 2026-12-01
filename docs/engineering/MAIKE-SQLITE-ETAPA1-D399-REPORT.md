# Relatório — SQLite no app, etapa 1: a base, sem perder nada (D-PROD-399)

**Data:** 2026-11-30 · **Decisão:** [D-PROD-399](./DECISIONS.md) · **PR:** #485 (junto com a D-PROD-398, a pedido do proprietário) · **Migration do servidor:** nenhuma · **APK:** novo (plugins nativos)

> **Etapa 1c (2026-12-01):** o SQLite ficou só para o que não pode se perder (filas, pendências, fotos e áudios). As
> cópias do servidor (respostas guardadas e cópias das listas do mapa) voltaram para o IndexedDB, também no app. Ver a
> seção "Etapa 1c (segunda revisão)", no fim; o que está acima descreve as etapas 1 e 1b como foram entregues.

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

## Etapa 1c (segunda revisão)

**Origem.** Dois pedidos juntos: a segunda revisão independente do armazenamento (14 achados, HEAD `86f3480e6`) e uma
decisão do proprietário sobre o TESTE 43: o mapa e a abertura continuavam mais lentos que no TESTE 41 ("antes o mapa
carregava já no lugar certo, rápido, não travava").

**Causa da lentidão.** As cópias de leitura atravessavam a ponte nativa a cada leitura, com vários MB de geometria. Eram as
respostas guardadas e as cópias das listas do mapa (`entity_cache`). O IndexedDB fica dentro da WebView e não tem essa ponte.

### Desenho novo

| O quê | Onde fica no app | Por quê |
|---|---|---|
| Fila do motor (`fila_envio`), fila antiga de cadastros, pendências (`pending_*`, `sync_queue`), fotos guardadas (`pending_tarefa_images`), arquivos de foto e áudio | **SQLite** | não podem se perder; transação, arquivos fora do banco |
| Respostas guardadas (`maike_respostas_offline`) e cópias das listas (`entity_cache`) | **IndexedDB**, como no TESTE 41 | são re-baixáveis e lidas o tempo todo: sem ponte |
| Lojas antigas do banco principal (`pesagens_individuais`, `apartacoes`…) | SQLite (sem mudança) | podem ter registros marcados `_isOffline` da era antiga; no SQLite não se perdem |

- **Uma regra só:** a regra está em `eLojaDeCopia` (`definicoesDasLojas.js`). O `IndexedDBManager` manda as lojas de cópia
  sempre ao IndexedDB. `respostasOffline` voltou a ser o de antes do SQLite.
- **Código que saiu:** a memória com gravação por trás (`memoriaComGravacaoPorTras.js`) e as respostas no SQLite
  (`respostasNoSQLite.js`). Também saiu a opção `aindaVale` da loja genérica, que só existia para essas camadas.
- **Bancos na versão 1000:** o celular do TESTE 43 tem os bancos do IndexedDB na versão 1000, por causa da cerca da etapa 1b.
  `abrirNaVersaoQueEstiver` abre na versão que estiver. Se faltar loja, sobe uma versão e cria só o que falta. Isso cobre
  o banco que a cerca criou vazio. O código não pede mais uma versão fixa.
- **Cópias apagadas do SQLite:** as cópias que o v1/v2 deixaram no SQLite não voltam para o IndexedDB, porque são
  re-baixáveis. O **passo 3 do esquema** apaga essas cópias e compacta o banco (`VACUUM`) para devolver o espaço. A tabela
  `respostas` fica vazia e sem uso, porque o passo 2 já saiu num APK e não muda.

### A cerca, repensada

- **Antes:** a etapa 1b subia os três bancos do IndexedDB para a versão 1000. Assim o pacote anterior ao SQLite recebia erro
  ao abrir os bancos. Isso também travava as cópias para ele.
- **Agora, fila do motor (`maike_fila_envio`):** continua com a cerca. O banco é só fila, e a cerca impede o pacote antigo
  de reenviar o que já subiu pelo SQLite. Impede também que ele grave onde o app novo não lê.
- **Agora, banco principal (`pesagens_offline_db`):** mistura filas e cópias, e por isso **não** ganha cerca. Depois da
  cópia das filas para o SQLite, **as lojas de fila dele são esvaziadas**, uma vez por aparelho (`esvaziarFilasDoIndexedDB`,
  marca `maike_filas_indexeddb_esvaziadas`). O pacote antigo vê as filas vazias e não reenvia nada. As cópias continuam
  funcionando para todos.
- **Respostas (`maike_respostas_offline`):** sem cerca. É só cópia.
- **Escolha:** a cerca por versão trava o banco inteiro. Esvaziar as filas resolve o risco real (reenvio em dobro) sem
  tirar as cópias de ninguém.
- **Risco que fica:** o pacote anterior ao SQLite, instalado por cima, ainda pode gravar pendências novas no banco
  principal. O app novo não as lê, mas elas ficam guardadas lá. Ver os riscos abaixo.

### Os 14 achados

| # | Achado | O que mudou | Teste |
|---|---|---|---|
| 1 | Passagem v1→v2 trazia payloads de MB pela ponte, numa transação que podia derrubar a abertura | A passagem da fila saiu do passo 2 e virou `arrumarAoAbrir`. Roda item por item, **dentro do banco** (`INSERT … SELECT` com `json_extract`/`json_remove`), cada item na sua transação. `json_valid` é conferido antes de qualquer outra função JSON. A linha estragada ou com id repetido fica em `registros`, com aviso, e não segura as outras. Sem funções JSON, passa pelo app uma linha por vez. | E1C-01 (nenhuma ida à ponte acima de 20 KB com um item de 2 MB; a linha estragada fica), E1B-02, E1B-02b, E1B-03 |
| 2 | O pacote v1 voltando gravava a fila em `registros`, que o v2 nunca mais lia; não havia trava contra esquema mais novo | `arrumarAoAbrir` roda em **toda** abertura: com nada a fazer, custa uma consulta vazia. O maior passo conhecido fica no `kv` (`esquema_maior_conhecido`). Esquema mais novo (`esquema_versao` ou `kv`) faz o app recusar abrir (`EsquemaMaisNovoError`) e desistir na hora, sem novas tentativas e sem ir ao IndexedDB. | E1C-03, E1C-04 |
| 3 | `entity_cache` do runtime gravado 3× e relido | **Deixou de se aplicar:** as cópias estão no IndexedDB. A lista do servidor não é mais relida da cópia logo depois de gravada (`listarLocal` recebe a lista que acabou de chegar). Avaliação de "não guardar a lista 2×": o runtime guarda a lista do cliente e o mapa guarda a lista filtrada pela fazenda. São chaves e conteúdos diferentes, e tirar uma muda o contrato sem internet de outras telas. Fica para a etapa 2 (tabelas por entidade). | E1C-11, suítes do runtime |
| 4 | `daCopiaDeOutraFazenda` lia todas as listas, mesmo com cópia vazia de verdade | "Sem cópia" (`null`) agora é diferente de "cópia vazia" (`[]`). Só sem cópia nenhuma olha as outras fazendas, e lê pelo índice `entity_name`. | E1C-12 |
| 5 | Erro na cópia derrubava `listAreas` com internet; fila ilegível derrubava todo envio | A cópia do runtime é guardada sem derrubar (`guardarCopiaSemDerrubar`). No motor, se a fila não responde: com internet vai direto ao servidor, sem guardar e sem esperar ninguém; sem internet, o erro volta à tela. | E1C-12, E1C-07 |
| 6 | Detalhe da tarefa relia todas as camadas do mapa | `atualizar-mapa` agora leva `cacheKeys: ['tarefas', 'historicoTarefa']` ao editar, agir e excluir. | `telaTarefaD398` TT-02 |
| 7 | Serialização dupla | **Não se aplica** às cópias: elas saíram do SQLite. Na fila, depois do item 8, os payloads ficam pequenos. A segunda passada só custa nos itens antigos e não justifica mudar a gravação com arquivos. Fica registrado. | — |
| 8 | Itens antigos com `data:` no payload continuavam pesados | Novo `aliviarAnexosAntigos` no motor. Roda uma vez por abertura (4 s depois), na vez da fila, um item por vez. Pula o item que uma passada ou o envio direto está levando. Cada tipo declara `aliviar`: na tarefa, o comentário troca `url: data:` por `arquivo` (Blob) e a ação troca a foto `data:` por Blob. No envio volta o **mesmo** `data:`. A porta tem `idsComDataUrl`, filtrado no banco. | E1C-08 |
| 9 | Banco recriado com o localStorage dizendo "já passou" copiava o IndexedDB velho | Agora não copia: grava a marca `banco_recriado_em` e avisa no console. | E1C-05 |
| 10 | Fila do banco sem limite: um plugin que não volta travava tudo | Leitura (`leitura: true`) desiste depois de 8 s (`TimeoutError`, sai da fila). A tela segue sem o banco. Trabalho que passa de 90 s faz o app desistir do banco nesta abertura: o travado e quem esperava recebem o erro na hora. Gravação nunca desiste de esperar. | E1C-06 |
| 11 | Memória limitada por quantidade | **Não se aplica:** a memória saiu com as cópias. | — |
| 12 | Fotos da conclusão sem prévia depois de reabrir; "Ver detalhes" mostraria o caminho do arquivo | `fotosParaVer` lê completo só o item cuja foto ainda não tem prévia, como nos comentários. Os campos do `ArquivoGuardado` não aparecem ao percorrer o objeto. Congelar o objeto da memória deixou de existir. | E1C-09 |
| 13 | Tela da fila presa se a 1ª leitura falha; fila de outra conta; contagem lia todos; comentários reliam a cada evento | `useFilaDeEnvio` tenta de novo em 5 s e guarda a leitura com a conta que a fez. `contagemDaFila` usa `contar` (COUNT no banco, mais só o `meta` dos pendentes com reserva). `ComentariosTarefa` junta os eventos em 200 ms. | E1C-13, E1C-10 |
| 14 | Primeira abertura sem aviso de progresso | **Avaliado, sem mudança:** a primeira abertura agora copia só as filas, que são pequenas. As cópias ficam no IndexedDB e não são copiadas. As esperas do IndexedDB têm teto de 3 s. Um aviso de progresso não se justifica. | — |

### Testes

- **`armazenamentoSQLiteEtapa1c` (15 testes):**
  - os celulares v1 e v2;
  - pacotes que voltam;
  - banco recriado;
  - limites da fila do banco;
  - alívio dos itens antigos, prévias, COUNT e runtime;
  - prova de que, **no app, ler a lista do mapa e as respostas não passa pela ponte do SQLite**.
- **Ajustados para o desenho novo:**
  - `armazenamentoSQLiteEtapa1`: respostas no IndexedDB; bancos na versão 1000; migração só das filas; cerca só na fila
    do motor; esquema v3;
  - `armazenamentoSQLiteEtapa1b`: passagem v1 → hoje; cópias no IndexedDB; migração e esvaziamento das filas antigas;
  - as quatro suítes `*NoSQLiteEtapa1`: provam que nenhuma cópia passou pela ponte.
- **O SQLite falso:** ganhou `montarBancoAntigo`, que monta o banco v1 do TESTE 42 ou o v2 do TESTE 43.

### Conferir no celular (instalado por cima do TESTE 43, sem limpar os dados)

1. **Antes de instalar:** deixe algo esperando envio — comentário com foto e áudio, conclusão com foto, leitura de cocho.
   Abra o app novo e confira que tudo aparece e sobe sem duplicar.
2. **Mapa e abertura:** com e sem internet, devem estar como no TESTE 41: o mapa no lugar certo, rápido e sem travar.
3. **Sem internet logo depois de instalar:** as telas mostram as cópias que o IndexedDB já tinha. Ficaram lá desde a cópia
   do TESTE 42/43. As que o v1/v2 guardaram só no SQLite foram apagadas e voltam com a internet.
4. **Conclusão com foto sem internet:** feche e abra o app. A foto aparece na tarefa antes de subir.
5. **Celular ainda no TESTE 42:** instale por cima. A fila passa sem demora, e um comentário antigo com 3 fotos não trava
   a abertura.

### Riscos e limites da etapa 1c

- **Cópias sem internet logo após instalar:** as que só existiam no SQLite (v1/v2) foram apagadas. Até a internet voltar,
  a tela mostra a cópia mais velha do IndexedDB, ou nenhuma.
- **Pacote anterior ao SQLite instalado por cima:** ele não reenvia nada (as filas dele estão vazias), mas o que gravar
  de novo no banco principal fica lá e o app novo não lê. Não reinstale um APK anterior ao TESTE 42.
- **Item da fila com o mesmo id nas duas tabelas** (só se um pacote v1 recriar um item que já subiu): fica intacto na
  tabela antiga, com aviso, e não é enviado.
- **SQLite sem funções JSON:** a passagem da fila vai pelo app, uma linha por vez. Uma linha de vários MB ainda atravessa
  a ponte uma vez. Linha estragada é relida a cada abertura.
- **Tempo de trava de 90 s:** um trabalho legítimo mais longo que isso (não há nenhum hoje) faria o app desistir do banco
  naquela abertura.

## Etapa 1d — as filas na memória do app (o mapa não espera a ponte)

**Sintoma (TESTE 45/46):** o mapa demorava a abrir e as camadas chegavam por partes, a cada abertura.

**Causa:** cada camada do mapa, ao abrir, pergunta o que espera envio (a fila do motor e a fila antiga de cadastros),
para mostrar por cima da cópia. Essas filas estão no SQLite, fora da tela: cada pergunta era um pedido pela ponte
nativa, um por camada, em fila única. No TESTE 41 eram leituras do IndexedDB, dentro da tela.

**Correção:**
- `comLeiturasNaMemoria` (`filaDeEnvio.js`): a fila do motor leve (sem os bytes de foto e áudio) é lida do SQLite uma
  vez e fica na memória; `listarResumo`, `contar` e `listar`/`ler` com `semArquivos` saem dali. Gravar e remover vão
  primeiro ao SQLite e depois acertam a memória com o item relido do banco. Ler completo (para enviar) vai ao banco.
- `IndexedDBManager`: a fila antiga (`entity_queue`) no SQLite é lida uma vez; toda gravação nessa loja passa pelo
  banco e descarta a memória.
- `main.jsx`: o banco do aparelho começa a abrir junto com a tela.
- O SQLite continua sendo o lugar das filas. No app só há uma tela (uma WebView) escrevendo; o site usa o IndexedDB,
  sem essa memória.

**Testes:** `armazenamentoSQLiteEtapa1c` E1C-14 (muitas leituras leves, uma ida ao banco; gravar/remover acompanham;
reabrir o app lê do banco) e E1C-15 (12 camadas, uma ida ao banco; gravações renovam a leitura).

## Etapa 1e — reabrir o app não espera o banco do aparelho

**Sintoma (TESTE 47):** ao fechar e abrir o app, o mapa voltava a "carregar tudo": camadas vazias e depois, uma a uma.

**Causa:** a primeira leitura de cada camada (`getMapaCachedData`) junta a cópia com o que espera envio, e essa
junção esperava `armazenamentoPronto()`: abrir o SQLite e, na mesma espera, dois passos no IndexedDB (a cerca e a
limpeza das filas antigas), cada um com até 3 s de tolerância. A cópia do mapa (que está no IndexedDB e sai rápido)
ficava presa atrás disso.

**Correção:**
- `armazenamentoPronto.js`: a cerca, a limpeza das filas antigas e a limpeza de arquivos soltos rodam **por trás**
  (`passosDeFundoDoArmazenamento`), depois de o lado estar decidido; nenhuma tela espera por eles.
  `armazenamentoJaDecidido()` diz, sem esperar, se o banco já respondeu.
- `mapaCacheService.js`: enquanto o banco abre, a camada mostra a cópia na hora (sem as marcas de "esperando envio").
  Quando o banco responde, **só se houver algo na fila** (`haAlgoNaFilaDoAparelho`, sem filtro de sessão, e a fila
  antiga), o mapa recebe um `atualizar-mapa` com `jaBuscado` e reaplica as cópias com a fila — sem ir ao servidor.
  Uma vez por abertura.
- Letras do mapa menores (pedido do dono): nome do pasto 12 → 10,5 px, hectares 10 → 9 px, metragem 10,5 → 9,5 px.

**Testes:** E1C-16 (o banco seguro pelo teste: a lista sai antes; sem fila, nenhum aviso; com fila, um aviso só);
SQ-10 e E1B passam a esperar os passos de fundo; suíte completa 4770/4770.

**Conferir no celular:** fechar o app e abrir de novo — o mapa deve aparecer com pastos, nomes, lotes e cochos de uma
vez, a partir da cópia guardada. Não é possível medir isso daqui; vale a conferência no aparelho.

### Medição no celular (TESTES 49 e 50) e o que ela mostrou

O selo do canal de teste passou a mostrar os tempos da abertura. No TESTE 50: `inicio 0,7 · banco 1,6 · pede 3,0 ·
lotes 3,2 · pastos 3,3 · servidor 4,3 · mapa 5,2 · parou 5,3 · letra 5,6 · nomes-pede 6,1 · nomes 7,9` (segundos).
O banco do aparelho abre em 1,6 s sem ninguém esperando, e a cópia chega 0,3 s depois de pedida: **o SQLite não segura
mais a abertura**. O tempo está em: a tela só pedir os dados aos 3,0 s (a sessão esperava o servidor — D-PROD-401), o
mapa nativo ficar pronto (1,9 s) e os nomes (2,7 s).

Ajustes: a abertura com a sessão guardada (D-PROD-401); a letra dos nomes e o código do mapa carregam junto com a
sessão; na abertura, os nomes saem sem a espera do "mapa parado".
