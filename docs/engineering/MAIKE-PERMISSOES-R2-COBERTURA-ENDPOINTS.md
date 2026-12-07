# MAIKE — Cobertura de autorização por endpoint (PR #199 / R2)

Gerado a partir do código: método, rota, arquivo:linha, `onRequest` e `preHandler`
de **todas** as rotas HTTP (`backend/src/modules/*/*Routes.js`). As guardas de
service foram conferidas à mão (coluna "c"/"b").

> **Atualizado na missão integrada (D-PROD-137), HEAD `1e2b9fc5`.** A tabela foi
> regenerada pelo mesmo levantamento. O que mudou está marcado com "(D-PROD-137)".
> Relatório: `MAIKE-MISSAO-INTEGRADA-AUTORIZACAO-PREFERENCIAS-REPORT.md`.

> **Acréscimo da Gestão P3-01 (D-PROD-155).** As 19 rotas da Central Única de
> Lançamentos (`backend/src/modules/financeiro/operacaoFinanceiraRoutes.js`) estão
> na tabela, marcadas com "(D-PROD-155)". São todas classe **a**, com
> `onRequest: [app.autenticar]`: 18 com guarda da tela `ges-lancamentos-financeiros`
> e o `PUT /perfis-financeiros-empresa` com `GUARDAS.perfilFinanceiro.editar =
> adminOuIsAdmin()` (administrador real ou `is_admin`). Conferido contra as rotas
> registradas no código (diff `origin/main` → branch): além delas, nenhuma rota
> nova ficou fora. A matriz R3 ganhou duas linhas. Relatório:
> `MAIKE-GESTAO-P3-01-LANCAMENTO-UNICO-REPORT.md`.

> **Acréscimo da Gestão P3-03 (D-PROD-158).** As 3 rotas de editar/excluir
> lançamento (`backend/src/modules/financeiro/operacaoFinanceiraRoutes.js`) estão
> na tabela, marcadas com "(D-PROD-158)". São todas classe **a**, com
> `onRequest: [app.autenticar]` e guarda da tela `ges-lancamentos-financeiros`:
> `GET /operacoes-financeiras/:id/elegibilidade` com `visualizar`;
> `POST /operacoes-financeiras/:id/retificar` com `porTodas` (`editar` ou
> `salvar`, **e** `confirmar`); `POST /operacoes-financeiras/:id/excluir` com
> `porTodas` (`cancelar` **e** `excluir`). Na recusa, o 403
> `ACAO_NAO_PERMITIDA` traz `exige` e `faltam`. Duplicar não tem rota própria: é
> o `POST /operacoes-financeiras` com `duplicado_de_id`, na guarda `criar`. A
> matriz R3 ganhou uma linha. Conferido contra as rotas registradas no código:
> nenhuma outra rota da P3-03 ficou fora. O mesmo levantamento achou rotas
> **anteriores** à P3-03 sem linha própria na tabela: `POST /auth/troca-senha-inicial`
> (D-PROD-144) e as 8 rotas `/admin-maike/clientes*`, cobertas só pela linha
> genérica `/admin-maike/*` (classe c) de "Leituras". Ficam registradas aqui e
> não foram tratadas nesta missão. Prova das guardas cruzadas com o Patrimônio:
> `backend/tests/gestaoP3PatrimonioCombinado.test.mjs` (C3).

> **Acréscimo do Patrimônio P1-02 (D-PROD-159).** As 15 rotas de Abastecimentos
> (`backend/src/modules/patrimonio/abastecimentoRoutes.js`) estão na tabela, marcadas com
> "(D-PROD-159)". São todas classe **a**, com `onRequest: [app.autenticar]` e guarda da
> tela própria `pat-abastecimentos` (`GUARDAS.patrimonioAbastecimentos`): `ver` =
> `visualizar`; `criar` = `porQualquer(novo, salvar)`; `cancelar` = ação extra
> `cancelar`; `configurarConversao` = ação extra `configurar_conversao`. As duas ações
> extras (`ACOES_ABASTECIMENTO_EXTRAS`) só existem nesta tela e nascem negadas; nenhuma
> concessão de outra tela (nem `pat-bens-patrimoniais` completo) libera estas rotas. Os
> seletores de opções são guardados pela própria tela (C12). A matriz R3 ganhou uma
> linha. Conferido contra as rotas registradas no código (diff `origin/main` → branch):
> nenhuma outra rota nova ficou fora. Prova: `backend/tests/patrimonioP1AbastecimentosSeguranca.test.mjs`
> (S1: 401 nas 15; S2: matriz de 12 contas × 15 rotas).

> **Acréscimo do Patrimônio UX-02 (D-PROD-160).** Uma rota nova, **só de leitura**:
> `GET /patrimonio-abastecimentos-opcoes/produtos-do-bem` (A16,
> `backend/src/modules/patrimonio/abastecimentoRoutes.js:203`), classe **a**, com
> `onRequest: [app.autenticar]` e `GUARDAS.patrimonioAbastecimentos.ver` (`visualizar` da tela
> `pat-abastecimentos`, a mesma guarda das outras opções). Nenhuma rota existente mudou de guarda,
> corpo ou resposta; as linhas de `abastecimentoRoutes.js` abaixo foram renumeradas (+4 até
> `produtos-filtro`: 3 linhas de comentário no topo e 1 constante de schema; +6 a partir de `locais`,
> com as 2 linhas da rota nova). A tela fica com **16 rotas**. Conferido contra as rotas registradas
> no código (diff `origin/main` → branch): nenhuma outra rota nova. Prova:
> `backend/tests/patrimonioP1AbastecimentosSeguranca.test.mjs` (S1: 401 nas 16; S2: matriz de 12
> contas × 16 rotas; S3: bem de outro tenant → 404 com o corpo do inexistente; S4: `cliente_id` na
> query → 400) e `backend/tests/patrimonioUx02ProdutosDoBem.test.mjs` (PB-09 tenant e query
> fechada; PB-11 permissões: só `visualizar` 200, sem a linha da tela ou só com a de Bens 403
> `ACAO_NAO_PERMITIDA`, sem token 401).

> **Acréscimo do Patrimônio SIMPLIFICA-01 (D-PROD-162).** O Patrimônio fica com duas telas,
> `pat-bens-patrimoniais` e `pat-abastecimentos`; as telas `pat-familias-patrimoniais`,
> `pat-tipos-patrimoniais`, `pat-perfis-medicao` e `pat-combustiveis` e a ação extra
> `configurar_conversao` deixam de existir. Linhas antigas delas em `Permissao.permissoes_telas`
> ficam **inertes**: nenhuma guarda as pede, e nada é concedido automaticamente.
> - **Saem 20 rotas** (respondem 404, rota inexistente do Fastify): perfis de medição (4),
>   combustíveis (4), vínculo combustível × produto (4), `GET /bens-patrimoniais/:id/produtos-elegiveis`,
>   `GET /bens-patrimoniais-opcoes/perfis-medicao` e `/combustiveis`,
>   `GET /patrimonio-abastecimentos-opcoes/tipos` e `/produtos`, e as 3 de fatores kg/L
>   (`/patrimonio-conversoes-combustivel*`).
> - **Entra 1 rota**, classe **a**: `GET /bens-patrimoniais-opcoes/produtos`, com
>   `GUARDAS.patrimonioBens.opcoesProdutos = porQualquer(novo, salvar, editar)` da tela de Bens.
> - **Mudam de guarda:** famílias e tipos passam à tela de **Bens** (`ver` = `visualizar`;
>   `criar` = `porQualquer(novo, salvar, editar)`, para o "+" do formulário do bem; `editar` =
>   `edicaoPatrimonio`, `editar|salvar` e `inativar` quando o corpo traz `ativo`).
>   `GUARDAS.patrimonioBens.opcoesCatalogo` passa a ser só `visualizar` de Bens. Saem
>   `GUARDAS.patrimonioPerfisMedicao`, `GUARDAS.patrimonioCombustiveis` e
>   `GUARDAS.patrimonioAbastecimentos.configurarConversao`.
> - A tela `pat-abastecimentos` passa de 16 para **11 rotas**, todas classe **a**, com as guardas
>   de antes (`ver`, `criar`, `cancelar`). A tabela fica com **279** linhas de rota (298 − 20 + 1).
> - Os números de linha de `abastecimentoRoutes.js` saíram da tabela: o arquivo foi reescrito
>   nesta missão, e as outras linhas do Patrimônio já não tinham número.
> - Provas previstas: `backend/tests/patrimonioSimplificaPermissoes.test.mjs` (só Bens `novo` ou
>   `editar` cria família e tipo; `ativo` sem `inativar` → 403; só as telas antigas, mesmo com tudo
>   `true` → 403; `configurar_conversao: true` não dá nada; opções de Produtos com só `visualizar`
>   → 403; rotas removidas → 404) e `backend/tests/patrimonioP1AbastecimentosSeguranca.test.mjs`
>   (S1: 401 nas 11). As contagens reais ficam no relatório da missão.

Classes:
- **a** — guarda por tela/ação (`porTela`, `porMapa`, `porQualquer`, `GUARDAS.*` em
  `backend/src/shared/auth/guardasRotas.js`), avaliada por
  `backend/src/shared/auth/autorizacaoTela.js` antes de qualquer escrita (403 `ACAO_NAO_PERMITIDA`).
- **b** — regra interna comprovada: o service recusa sempre.
- **c** — administração real (`Usuario.papel_tenant`, relido do banco; 403
  `TENANT_ADMIN_REQUIRED`), ou sessão MAIKE Admin (proprietário do produto).
- **d** — leitura autenticada e isolada por tenant, sem checagem de tela na rota.
  Algumas têm projeção no service (ver abaixo).
- **e** — lacuna. **Nenhuma escrita** está nesta classe no HEAD.

Escrita aninhada pelo corpo (D-PROD-137):
- Os services que repassavam o corpo ao Prisma passaram a gravar só **colunas do próprio registro**: ponto de suplementação, bebedouro, categoria de manejo, lote de nota, fornecedor, permissão e criação de movimentação de estoque.
  - A allowlist sai do schema Prisma (`backend/src/shared/prisma/colunasGravaveis.js`).
  - Relação, chave desconhecida ou `cliente_id` → 400 `REQUEST_VALIDATION_FAILED`.
- `cliente` e `cliente_id` são recusados no corpo de **qualquer** rota pelo `preValidation` de `backend/src/app.js`.
- Uma trava estática no teste (busca de texto, não prova formal) reprova `{ ...entrada }` / `{ ...request.body }` como dados de gravação em qualquer `*Service.js`. Documento JSON fica fora, porque guarda o corpo dentro de `dados`.

## Leituras (classe d) — classificação por consumidor (D-PROD-137)

Toda leitura exige token válido e só devolve dados do próprio tenant (R11).
A classificação vem do diagnóstico da missão integrada. A coluna "No HEAD" diz o
que o servidor faz em `1e2b9fc5`.

| Classe | Rotas | No HEAD |
|---|---|---|
| **MAPA_NECESSARIO** (o mapa desenha e abre os detalhes com elas) | `/areas-pastagem`, `/pontos-referencia`, `/linhas-geograficas`, `/pontos-suplementacao`, `/configuracao-icones`, `/lotes` e `/lotes/:id`, `/rebanho/posicoes`, `/setores`, `/categorias-manejo`, `/bebedouros`, `/bebedouros-historico`, `/suplementacao-eventos`, `/leituras-cocho` (D-PROD-205), `/medicoes-forragem` (D-PROD-219), `/suplementacao-lotes`, `/estoque-lotes-nota`, `/produtos`, `/movimentacoes-estoque`, `/movimentacoes-mapa`, `/movimentacoes-mapa/historico`, `/movimentacoes-mapa/:id/elegibilidade-cancelamento` e `-exclusao`, `/aplicacoes-medicamento`, `/eventos-sanitarios`, `/manejos-tecnico-rebanho`, `/movimentacoes-pecuaria`, `/catalogo-global/*`, `/auth/contexto` | só tenant, **de propósito**: guardar pela tela do cadastro quebraria o operador real |
| **MAPA_NECESSARIO condicional** (painel de tarefas, `podeUsarTarefasMapa`) | `/lancamentos-tarefa`, `/historicos-lancamento-tarefa`, `/tipos-tarefa`, `/grupos-atividade` | só tenant. A guarda proposta no diagnóstico não foi aplicada |
| **Projeção por quem pede** (D-PROD-137). O Layout de todo usuário as lê, então não há 403 | `/empresas`, `/usuarios`, `/permissoes` | projeção no service (abaixo) |
| **CADASTRO com guarda** (D-PROD-137) | `/fornecedores` | `porQualquer([TELAS.LOTES, 'visualizar'])` + projeção |
| **ADMIN** (D-PROD-137) | `/usuarios/page` | `apenasAdminTenant()` |
| **CADASTRO** (o mapa não consome) | `/categorias`, `/marcas`, `/unidades-medida` e `/page`, `/locais-estoque` e `/page`, `/produtos/page`, `/setores/page`, `/registros-anexo`, `/lotes/:id/elegibilidade-exclusao`, `/lotes/:id/elegibilidade-correcao-entrada`, `/bebedouros-sanidade` | **ainda só tenant**. Proposta: `porQualquer` com a tela do cadastro e as telas que o consomem |
| **ADMIN sem consumidor** no navegador | `/rebanho/verificacao`, `/rebanho/saldos`, `/bebedouros-alertas` | **ainda só tenant**. Proposta: `apenasAdminTenant()` ou `porAcessoTotal()` |
| Sessão MAIKE Admin | `/admin-maike/*` | classe c, sem mudança |

### Projeções (D-PROD-137)

- **`GET /empresas`**:
  - com a tela Empresa `visualizar` (administrador real, `is_admin` ou `adm-empresa`) → registro completo;
  - os demais recebem só o resumo do seletor: `id`, `numero_empresa`, `apelido`, `nome`, `tipo_pessoa`, `cidade`, `estado`, `logotipo_url`, `fuso_horario`, `created_date` e `updated_date`, mais o `cnpj` só para pessoa jurídica;
  - CPF, RG, IE, telefone, e-mail, endereço, CEP e observações ficam **ausentes** (a chave não vem, nem nula);
  - `endereco` volta para quem tem `sup-produtos` `visualizar` (cabeçalho da Ficha do Produto).
- **`GET /usuarios`**:
  - administrador real → todas as contas, inclusive inativas, com `papel_tenant`, datas e `responsavel_elegivel`;
  - `is_admin` sem ser administrador → só contas ativas, com `{id, nome, login, ativo, responsavel_elegivel}`;
  - demais → só a própria conta.
- **`GET /usuarios/page`** → só o administrador real. Os demais, `is_admin` inclusive, recebem 403 `TENANT_ADMIN_REQUIRED`.
- **`GET /permissoes`**:
  - administrador real → todas as linhas;
  - acesso total → a própria linha inteira e, das outras, `{id, user_email, user_nome}`;
  - sem acesso total → só a própria linha.
- **`GET /fornecedores`**:
  - sem Cadastro de Lotes `visualizar` e sem acesso total → 403 `ACAO_NAO_PERMITIDA`;
  - `pec-lotes` `visualizar` → só os campos do seletor: `id`, `empresa_id`, `numero_cadastro`, `tipo_pessoa`, `nome`, `razao_social`, `cnpj`, `cpf` mascarado (`***.456.789-**`), `cidade`, `estado`, `tipos`, `ativo` e as datas. Sem RG, nascimento, IE, responsável, telefone, e-mail, endereço, CEP, IBGE e observações;
  - acesso total → registro completo.

Controle: o operador real (só `pec-mapa-geral`, ações gravadoras `false`) recebe 200, com
os dados, nos 26 GET que o mapa usa. Prova: `backend/tests/leiturasCadastrosIntegrada.test.mjs` C-01.

### Riscos de leitura que continuam (registrados)

- **Leitura por URL dos MAPA_NECESSARIO:** um operador sem a tela de um cadastro
  (produtos, lotes, estoque…) ainda lê os registros da própria fazenda por chamada direta.
  - É dado operacional, não administrativo.
  - Fechar exige separar as consultas do mapa das leituras do cadastro.
- **GET de CADASTRO, de tarefas e ADMIN sem consumidor** continuam só por tenant (tabela acima).
- **Caches offline são por tenant, não por login.**
  - A lista de empresas fica no IndexedDB por tenant. Num aparelho compartilhado, a lista completa que um administrador deixou pode ser lida offline por outra conta do mesmo tenant, até a próxima listagem online.
  - Ícones e permissões do mapa passaram para `cli:<tenant>` e saem no logout (GET-06). Mesmo assim continuam por tenant, e ficam no aparelho quando a sessão termina sem logout.
- Não há exportação no servidor; ela é feita no navegador, a partir da leitura.

## Matriz permissão → efeito autorizado → condição verificável (R3)

"0 rotas sem guarda" NÃO quer dizer "0 caminhos de permissão excessiva". Esta matriz diz o que cada concessão
permite gravar e sob qual condição o servidor confere. Todas as condições são relidas do banco a cada requisição.

| Concessão | Efeito autorizado | Condição verificada no servidor |
|---|---|---|
| qualquer concessão que grave (D-PROD-137) | nos services que repassavam o corpo, só **colunas do próprio registro**: nenhuma relação aninhada do Prisma (outra conta, outro tenant, catálogo global) | allowlist de colunas escalares do model, tirada de `Prisma.dmmf`: relação, chave desconhecida ou `cliente_id` → 400, nada gravado. `cliente`/`cliente_id` no corpo de qualquer rota → 400 antes da rota |
| administrador real (`papel_tenant`) | tudo no tenant, inclusive Permissões, Usuários, ícones, fuso, ativação, cancelamento/exclusão e rotas sem tela. Também **saldo e custo do lote de nota**, `GET /usuarios/page` e a lista completa de contas e linhas de permissão (D-PROD-137) | `Usuario` ativo e com papel `administrador` (dentro da transação nas ações administrativas e no PATCH do lote de nota) |
| linha `is_admin` | todas as telas e ações, incluindo as tarefas do mapa. Lê `/empresas` e `/fornecedores` completos (D-PROD-137) | linha da própria conta no tenant. **Não** inclui Permissões, Usuários, ícones, rotas sem tela nem `POST` genérico sem contrato. **Também não** inclui (D-PROD-137): saldo/custo do lote de nota (403 `TENANT_ADMIN_REQUIRED`), `GET /usuarios/page`, contas inativas e papel em `GET /usuarios`, nem a matriz das outras linhas em `GET /permissoes` (só id e nome) |
| acesso total (administrador real ou `is_admin`): tarefas | lançamentos e histórico de tarefa do mapa | `porAcessoTotal()`. O histórico grava empresa, título e status da tarefa **relida** no tenant, nunca do corpo (D-PROD-137, TAR-01) |
| `mover_lotes` | **só** a transferência (comando do ledger / manejo-lote) | chave `=== true`. **R4:** não fecha período, não cria nem edita suplementação e não grava sobras. O formulário de mover não oferece essas opções a quem não pode lançar: avisa que o consumo continua aberto e move |
| `lancar_suplementacao` | criar, editar e **fechar período** de suplementação (evento, lotes, bulk, lançamento com lotes), aproveitar sobra no destino e saída de estoque da suplementação | tela do Mapa Geral visível + chave `=== true` (o service limita o PATCH aos campos do fechamento). **Não** move gado |
| `movimentar_depositos` | transferência entre depósitos | idem |
| demais chaves do mapa (pesar, morte, abate, nascimento, categoria, renomear, juntar) | o comando do tipo correspondente; renomear: PATCH só dos campos de nome e o registro informativo | chave `=== true`; no PATCH de lote, só os campos de nome |
| `renomear_lotes` no controle por posições (D-PROD-139) | `PATCH /rebanho/posicoes/:id/informacoes`: nome e identificação de UMA posição | chave `=== true` (ou acesso total); schema fechado com só esses quatro campos; posição do tenant **e** da empresa (senão 404); ledger ativo; posição com cabeças; trava + AuditLog |
| Parceiros / Centros de Custo / Centros de Resultado (D-PROD-146) | cadastros de Gestão Rural; vínculo centro de custo × resultado só pela tela de Centros de Custo | ação da PRÓPRIA tela (`ges-parceiros`, `ges-centros-custo`, `ges-centros-resultado`); telas independentes; padrão negado; empresa validada no banco e imutável; outro tenant/empresa → 404 |
| Naturezas Financeiras gerenciais (D-PROD-153) | cadastro de classificação de receitas/despesas (sem valores) | ação da PRÓPRIA tela (`ges-naturezas-financeiras`); padrão negado; empresa validada no banco e imutável; tipo imutável; outro tenant/empresa → 404 |
| Lançamentos Financeiros (`ges-lancamentos-financeiros`, D-PROD-155) | **`visualizar`**: lista, detalhe, prévia, as 7 rotas de opções (parceiros, produtos, locais, saldos, naturezas, centros de custo e de resultado) e leitura do perfil. **`novo`/`salvar`**: criar rascunho. **`editar`/`salvar`**: substituir (PUT) e descartar (DELETE) rascunho. **`confirmar`**: confirmar (títulos + efeito de estoque). **`cancelar`**: cancelar confirmado (estorna o estoque). **`liquidar`**: registrar liquidação manual. **`estornar_liquidacao`**: estornar liquidação | uma ação por efeito, relida do banco a cada requisição; as 4 caixas extras (`confirmar`, `cancelar`, `liquidar`, `estornar_liquidacao`) só existem nesta tela, nascem `false` e **não** são implícitas em `salvar`/`editar`. `baixa_no_ato` no confirmar exige também `liquidar`, conferida **dentro** da transação. Padrão negado; tenant da sessão; `empresa_id` validado no banco; documento, título ou liquidação de outro tenant/empresa → 404; referência de outro tenant/empresa → 422 `OPERACAO_REFERENCIA_INVALIDA`, igual ao id inexistente; comandos idempotentes por `operation_id` |
| Lançamentos Financeiros: editar, excluir e duplicar confirmado (D-PROD-158) | **(`editar` ou `salvar`) e `confirmar`**: retificar o confirmado (no lugar ou por substituição, com estorno e efeitos novos). **`cancelar` e `excluir`**: exclusão lógica do confirmado (estorna títulos e estoque como o cancelamento; o documento fica, com `excluido_em`). **`visualizar`**: elegibilidade. **`novo`/`salvar`**: duplicar (`POST` com `duplicado_de_id`) | `porTodas`: falta de um dos lados → 403 `ACAO_NAO_PERMITIDA` com `faltam`, mesmo com acesso total ao Patrimônio (e vice-versa). A elegibilidade, relida sob trava na transação, recusa de novo (409, motivo `sem_permissao`). Documento de outro tenant/empresa → 404; versão divergente → 409; comandos idempotentes por `operation_id` |
| administrador real ou linha `is_admin`: perfil financeiro (D-PROD-155) | `PUT /perfis-financeiros-empresa`: país, moeda e locale da empresa | `adminOuIsAdmin()` (`Usuario.papel_tenant` ou `Permissao.is_admin`, relidos do banco). A tela `visualizar` só lê. 409 `PERFIL_FINANCEIRO_MOEDA_EM_USO`: trocar a moeda com lançamento existente (`operacoes_existentes`) ou escolher moeda ≠ BRL, também na criação, com lote de estoque de custo > 0 (`estoque_legado_brl`) |
| Patrimônio e Frota — Bens (`pat-bens-patrimoniais`, D-PROD-157, revista pela D-PROD-162) | Bens patrimoniais, com tanques e os **Produtos aceitos** de cada tanque, e as famílias e tipos do tenant, criados e mantidos dentro do cadastro de Bens (as telas próprias de famílias, tipos, perfis e combustíveis não existem mais) | ação da tela de Bens; `visualizar` lê bens, famílias e tipos e simula a prévia de depreciação; `novo`/`salvar` cria bem; `editar`/`salvar` altera bem, família e tipo; `novo`/`salvar`/`editar` criam família e tipo pelo "+" do formulário e listam os Produtos para os tanques; ação extra **`inativar`** é exigida sempre que o corpo do PATCH traz `ativo`; catálogo padrão só administrador real ou `is_admin`; empresa do bem validada no banco; Produto aceito precisa ser do tenant, da mesma fazenda do bem, ativo e em L ou KG (senão 422, sem oráculo de outro tenant); outro tenant/empresa → 404 |
| Abastecimentos (`pat-abastecimentos`, D-PROD-159, revista pela D-PROD-162) | **`visualizar`**: lista, detalhe, consumo, opções de bens/tanques/produtos-filtro e Produtos do bem (`produtos-do-bem`, só leitura). **`novo`/`salvar`**: prévia, confirmar (baixa física FIFO **exatamente** da quantidade, na unidade do Produto, L ou KG, movimento `abastecimento_patrimonio`, sem lançamento financeiro) e opções de locais com saldo. **`cancelar`**: cancelar com estorno exato das fatias. A ação `configurar_conversao` e o fator kg/L não existem mais | ação da PRÓPRIA tela, relida do banco a cada requisição; a caixa extra `cancelar` só existe nesta tela e nasce `false` (não é implícita em `salvar`/`editar`); nenhum acesso automático a perfis existentes; `configurar_conversao: true` gravado em linha antiga não dá nada. Tenant da sessão; `empresa_id` validado no banco; abastecimento, bem ou empresa de outro tenant/empresa → 404 igual ao inexistente; corpo fechado (decimal só texto, `cliente_id` e campos v1 → 400); confirmar e cancelar idempotentes por `operation_id` com fingerprint v2 (payload divergente → 409); estado relido sob trava (bem, tanque, Produto aceito pelo tanque, local, saldo, medidor) |
| Mapa Cadastro `novo`/`salvar`/`editar` | áreas, pontos, linhas, cochos, depósitos e bebedouro. **Local de estoque** (D-PROD-137): criar local (o fluxo é o do depósito novo; o `POST` não confere o vínculo) e, em PATCH, só `nome`/`descricao` do local ligado a um depósito | ação da tela. PATCH de local: só `nome`/`descricao`, e o banco precisa ter um `PontoSuplementacao` DEPÓSITO com `local_estoque_id = :id`; senão 403 antes da escrita. Movimentações e notas aceitam **só** `local_origem`, `local_destino` e `local_estoque_nome`. Na nota, o nome é conferido com o `LocalEstoque` vinculado (422 `NOME_LOCAL_DIVERGENTE`), e qualquer outra coluna exige o administrador real (D-PROD-137) |
| Mapa Cadastro `excluir` | excluir pontos e cochos; desvincular cochos do depósito excluído. **Não exclui local de estoque** (D-PROD-137) | PATCH de cocho só com `deposito_origem_id` e `deposito_origem_nome` **iguais a null**, e só num cocho que **está** vinculado (relido no banco). `DELETE /locais-estoque` → 403; a cascata do mapa conta a recusa como "local ignorado", como já fazia com o 409 |
| Locais `editar`/`salvar` | cadastro de locais (qualquer campo) + renomear o depósito ligado | `nome_ponto`/`local_estoque_nome` só num **DEPÓSITO ligado a um local**; `deposito_origem_nome` só num cocho **vinculado**. O registro é relido no banco (R3 deixava renomear qualquer ponto) |
| Locais `excluir` | excluir local de estoque (D-PROD-137: única via, além do acesso total) | ação da tela. O service continua recusando local com vínculo (depósito do mapa, produtos, movimentações): 409 `LOCAL_ESTOQUE_DELETE_BLOCKED` |
| Cadastro de Lotes `novo`/`editar`/`salvar` | lotes; setor e categoria de manejo rápidos (**só criar**), com as opções de curva de ganho da categoria (D-PROD-195); upload. Anexos **só em `Lote`** (D-PROD-137) | ação da tela. Anexo (D-PROD-137): sem acesso total, `entidade` precisa ser `Lote` (senão 403); o Lote precisa existir no tenant (404 `ATTACHMENT_OWNER_INVALID`) e não estar excluído (409 `LOTE_EXCLUIDO`). Remover exige `excluir`, e só anexo de Lote |
| Cadastro de Lotes `visualizar` | `GET /fornecedores`, só com a projeção do seletor (D-PROD-137) | `porQualquer([TELAS.LOTES, 'visualizar'])`; CPF mascarado |
| tela X `editar`/`salvar` (Lote, Produto, Setor, Grupo, Tipo de tarefa) | `/referencias/sincronizar` **da própria entidade X**: recopia nos dependentes, por id, os valores **atuais** de X lidos no banco (D-PROD-137) | `entity_name` do corpo precisa ser a entidade da tela concedida. `data.id` precisa existir no tenant (senão 404). `data.*`, `old_data` e `changed_fields` não são lidos. Tudo numa transação, com um evento `propagar_referencias` no `AuditLog` |
| Bebedouros `novo`/`salvar`, ou Mapa Geral `salvar` | lançar no histórico de bebedouro (D-PROD-137: o botão "Lançar" do mapa e da tela Bebedouros só aparece com uma destas) | ação da tela. `bebedouro_id` obrigatório (400) e de um Bebedouro do tenant e da mesma empresa (404 `BEBEDOURO_NOT_FOUND`); o nome gravado é o do cadastro (D-PROD-137) |
| Bebedouros `editar`/`salvar` | editar lançamento do histórico | ação da tela. Trocar `bebedouro_id` confere o bebedouro de novo (D-PROD-137) |
| Bebedouros `excluir` | excluir **só o lançamento mais recente** do bebedouro (D-PROD-137) | ação da tela. Lançamento posterior do mesmo bebedouro, na ordem da listagem → 409 `BEBEDOUROHISTORICO_SOMENTE_ULTIMO`, nada apagado. **Mapa Geral `excluir` não autoriza mais** (D-PROD-137) |
| Empresa `novo`/`editar`/`excluir` | cadastro da empresa | ação da tela (o fuso exige o administrador real). `DELETE` com qualquer dependente → 409 `EMPRESA_COM_VINCULOS`, nada apagado (D-PROD-137) |
| Empresa `visualizar` | `GET /empresas` com o registro completo (D-PROD-137) | `telaPermite(EMPRESA, 'visualizar')`; sem ela, só o resumo |
| `sup-produtos` `visualizar` | `GET /empresas`: resumo + `endereco` (D-PROD-137) | `telaPermite` |

## Tabela rota → guarda

Total: 201 rotas · (a) 77 · (b) 2 · (c) 66 · (d) 54 · pública 2 · (e) LACUNA 0

Antes da D-PROD-137: (a) 76 · (c) 65 · (d) 56. Mudaram de classe `GET /fornecedores` (d → a) e `GET /usuarios/page` (d → c). As demais linhas marcadas mudaram a regra, não a classe.

D-PROD-155: +19 rotas, todas classe (a). Os totais acima são do levantamento da D-PROD-137 e **não** foram recontados: as P1/P2 acrescentaram linhas sem atualizá-los. A tabela tinha 225 linhas antes deste acréscimo e agora tem 244.

D-PROD-158: +3 rotas, todas classe (a). Com as do Patrimônio (D-PROD-157), a tabela passa de 279 para 282 linhas de rota.

D-PROD-159: +15 rotas, todas classe (a). A tabela passa de 282 para 297 linhas de rota.

D-PROD-160: +1 rota, classe (a). A tabela passa de 297 para 298 linhas de rota.

D-PROD-161: +1 rota, classe (c): `GET /estoque-fisico/reconciliacao` (somente leitura, só administrador real). As linhas de `POST /movimentacoes-estoque` e de `POST`/`PATCH`/`DELETE /estoque-lotes-nota` mantêm guarda e classe e ganham a recusa 409 `ESTOQUE_ESCRITA_DIRETA_RECUSADA`. Com a rota de leitura da D-PROD-160 (`produtos-do-bem`, PR #237), a tabela passa de 297 para 299 linhas de rota.

D-PROD-162: −20 rotas e +1, classe (a). A tabela passa de 299 para 280 linhas de rota.

D-PROD-189: +5 rotas, todas classe (a): `/curvas-ganho` (Curvas de Ganho de Peso, tabela CADCURVAGANHO). Leitura também pela tela `pec-curvas-ganho` (`visualizar`).

D-PROD-195: +1 rota, classe (a): `GET /categorias-manejo-opcoes/curvas-ganho` (seletor obrigatório de curva da Categoria de Manejo; só `{id, nome, ativo}` da fazenda, `exigirEmpresaDoTenant`). Guarda: quem cria OU edita categoria — `pec-categorias-manejo` `novo`/`salvar`/`editar` ou `pec-lotes` `novo`/`editar`/`salvar` (cadastro rápido); a tela `pec-curvas-ganho` sozinha não lê. `DELETE /curvas-ganho/:id` mantém guarda e classe e ganha a recusa 409 `CURVA_GANHO_EM_USO` `{ categorias }`.

D-PROD-203: +6 rotas, todas classe (a): `/formulacoes` (Formulações de suplemento, tabelas CADFORMULACAO, CADFORMULACAOINGREDIENTE e CADFORMULACAOREGRA). Leitura e escrita pela tela `pec-formulacoes`; `GET /formulacoes/opcoes-lancamento` (só as ativas, para o lançamento de suplementação) também pela chave do mapa `lancar_suplementacao`. `DELETE /formulacoes/:id` recusa com 409 `FORMULACAO_EM_USO` `{ lancamentos }` a formulação citada por lançamento de suplementação.

D-PROD-205: +3 rotas: `/leituras-cocho` (Leitura de cocho, tabela LEITURACOCHO). `GET` classe (d), leitura autenticada isolada por tenant (o mapa desenha o farol do cocho com ela, como `/suplementacao-eventos`); `POST` e `DELETE` classe (a), chave do mapa `lancar_suplementacao`.

D-PROD-219: +3 rotas: `/medicoes-forragem` (Medição de Forragem, tabela MEDICAOFORRAGEM). `GET` classe (d), leitura autenticada isolada por tenant (o detalhe do pasto no mapa mostra as últimas medições); `POST` e `DELETE` classe (a), chave do mapa `medir_forragem` (gravadora: operador só com a chave gravada `true`).

D-PROD-223: +1 rota: `GET /medicoes-forragem/descanso?empresa_id=` (classe (d), só leitura, tenant do auth_context): ocupação de cada pasto pelo ledger do rebanho e o dia em que o último lote saiu, para o farol estimado.

D-PROD-458: +1 rota: `GET /medicoes-forragem/ocupacao?empresa_id=&desde=` (classe (d), só leitura, tenant do auth_context; `desde` AAAA-MM-DD opcional, padrão os últimos 730 dias): o gado de cada pasto dia a dia pelo ledger do rebanho (cabeças e peso por grupo), para a conta do crescimento do capim e da capacidade calculada.

D-PROD-188: +5 rotas, todas classe (a): `/estacoes` (Estações da fazenda, tabela CADESTACOES). Leitura também pela tela `pec-estacoes` (`visualizar`), não só autenticada.

D-PROD-215: +6 rotas, todas classe (a): `/culturas` (Cadastro de Culturas, tabela CADCULTURAS). Leitura e escrita pela tela `pec-culturas` (leitura com `visualizar`); o comando `POST /culturas/comandos/lista-referencia` cria registros e exige a ação de criar (`novo`/`salvar`). Sem concessão automática.

| Método | Rota | Arquivo:linha | Classe — guarda |
|---|---|---|---|
| GET | `/admin-maike/primeiro-acesso` | `backend/src/modules/adminMaike/adminRoutes.js:75` | c — sessão MAIKE Admin |
| POST | `/admin-maike/primeiro-acesso` | `backend/src/modules/adminMaike/adminRoutes.js:80` | pública/c — fluxo de autenticação do MAIKE Admin (credencial + MFA) |
| POST | `/admin-maike/auth/login` | `backend/src/modules/adminMaike/adminRoutes.js:100` | pública/c — fluxo de autenticação do MAIKE Admin (credencial + MFA) |
| POST | `/admin-maike/auth/mfa` | `backend/src/modules/adminMaike/adminRoutes.js:112` | pública/c — fluxo de autenticação do MAIKE Admin (credencial + MFA) |
| POST | `/admin-maike/mfa/inscricao` | `backend/src/modules/adminMaike/adminRoutes.js:127` | pública/c — fluxo de autenticação do MAIKE Admin (credencial + MFA) |
| POST | `/admin-maike/mfa/confirmar` | `backend/src/modules/adminMaike/adminRoutes.js:132` | pública/c — fluxo de autenticação do MAIKE Admin (credencial + MFA) |
| GET | `/admin-maike/sessao` | `backend/src/modules/adminMaike/adminRoutes.js:143` | c — sessão MAIKE Admin |
| POST | `/admin-maike/auth/logout` | `backend/src/modules/adminMaike/adminRoutes.js:153` | pública/c — fluxo de autenticação do MAIKE Admin (credencial + MFA) |
| POST | `/admin-maike/conta/senha` | `backend/src/modules/adminMaike/adminRoutes.js:163` | pública/c — fluxo de autenticação do MAIKE Admin (credencial + MFA) |
| POST | `/admin-maike/conta/login` | `backend/src/modules/adminMaike/adminRoutes.js:175` | pública/c — fluxo de autenticação do MAIKE Admin (credencial + MFA) |
| POST | `/admin-maike/conta/codigos-recuperacao` | `backend/src/modules/adminMaike/adminRoutes.js:187` | pública/c — fluxo de autenticação do MAIKE Admin (credencial + MFA) |
| GET | `/admin-maike/conta/sessoes` | `backend/src/modules/adminMaike/adminRoutes.js:197` | c — sessão MAIKE Admin |
| POST | `/admin-maike/conta/sessoes/revogar-outras` | `backend/src/modules/adminMaike/adminRoutes.js:199` | pública/c — fluxo de autenticação do MAIKE Admin (credencial + MFA) |
| GET | `/admin-maike/catalogo` | `backend/src/modules/adminMaike/adminRoutes.js:205` | c — sessão MAIKE Admin |
| GET | `/admin-maike/catalogo/revisao` | `backend/src/modules/adminMaike/adminRoutes.js:207` | c — sessão MAIKE Admin |
| GET | `/admin-maike/catalogo/validacao` | `backend/src/modules/adminMaike/adminRoutes.js:208` | c — sessão MAIKE Admin |
| GET | `/aplicacoes-medicamento` | `backend/src/modules/aplicacoesMedicamento/aplicacaoMedicamentoRoutes.js:34` | d — leitura autenticada, isolada por tenant (sem checagem de tela) |
| POST | `/aplicacoes-medicamento` | `backend/src/modules/aplicacoesMedicamento/aplicacaoMedicamentoRoutes.js:40` | c — GUARDAS.semTela (só administrador real) |
| PATCH | `/aplicacoes-medicamento/:id` | `backend/src/modules/aplicacoesMedicamento/aplicacaoMedicamentoRoutes.js:46` | c — GUARDAS.semTela (só administrador real) |
| DELETE | `/aplicacoes-medicamento/:id` | `backend/src/modules/aplicacoesMedicamento/aplicacaoMedicamentoRoutes.js:52` | c — GUARDAS.semTela (só administrador real) |
| POST | `/areas-pastagem/importacao/conferir` | `backend/src/modules/areas/areaImportacaoRoutes.js:76` | a — porTela(TELAS.MAPA_CADASTRO, 'importar') |
| POST | `/areas-pastagem/importacao` | `backend/src/modules/areas/areaImportacaoRoutes.js:85` | a — porTela(TELAS.MAPA_CADASTRO, 'importar') |
| GET | `/areas-pastagem` | `backend/src/modules/areas/areaPastagemRoutes.js:134` | d — leitura autenticada, isolada por tenant (sem checagem de tela) |
| POST | `/areas-pastagem` | `backend/src/modules/areas/areaPastagemRoutes.js:139` | a — porTela(TELAS.MAPA_CADASTRO, 'novo') |
| PATCH | `/areas-pastagem/:id` | `backend/src/modules/areas/areaPastagemRoutes.js:149` | a — porTela(TELAS.MAPA_CADASTRO, 'editar') |
| POST | `/arquivos/upload` | `backend/src/modules/arquivos/arquivoUploadRoutes.js:31` | a — GUARDAS.upload |
| POST | `/auth/login` | `backend/src/modules/auth/authRoutes.js:31` | pública — login (credenciais) |
| GET | `/auth/contexto` | `backend/src/modules/auth/authRoutes.js:52` | d — leitura autenticada, isolada por tenant (sem checagem de tela) |
| GET | `/bebedouros` | `backend/src/modules/bebedouros/bebedouroRoutes.js:38` | d — leitura autenticada, isolada por tenant (sem checagem de tela) |
| POST | `/bebedouros` | `backend/src/modules/bebedouros/bebedouroRoutes.js:46` | a — GUARDAS.bebedouro.criar |
| PATCH | `/bebedouros/:id` | `backend/src/modules/bebedouros/bebedouroRoutes.js:52` | a — GUARDAS.bebedouro.editar |
| DELETE | `/bebedouros/:id` | `backend/src/modules/bebedouros/bebedouroRoutes.js:58` | a — GUARDAS.bebedouro.excluir |
| GET | `/bebedouros-alertas` | `backend/src/modules/bebedourosAlertas/bebedouroAlertaRoutes.js:34` | d — leitura autenticada, isolada por tenant (sem checagem de tela) |
| POST | `/bebedouros-alertas` | `backend/src/modules/bebedourosAlertas/bebedouroAlertaRoutes.js:40` | c — GUARDAS.bebedouroSemTela.criar (só administrador real) |
| PATCH | `/bebedouros-alertas/:id` | `backend/src/modules/bebedourosAlertas/bebedouroAlertaRoutes.js:46` | c — GUARDAS.bebedouroSemTela.editar (só administrador real) |
| DELETE | `/bebedouros-alertas/:id` | `backend/src/modules/bebedourosAlertas/bebedouroAlertaRoutes.js:52` | c — GUARDAS.bebedouroSemTela.excluir (só administrador real) |
| GET | `/bebedouros-historico` | `backend/src/modules/bebedourosHistorico/bebedouroHistoricoRoutes.js:34` | d — leitura autenticada, isolada por tenant (sem checagem de tela) |
| POST | `/bebedouros-historico` | `backend/src/modules/bebedourosHistorico/bebedouroHistoricoRoutes.js:40` | a — GUARDAS.bebedouroHistorico.criar. (D-PROD-137) Exige `bebedouro_id` de um Bebedouro do tenant e da empresa (400/404) |
| PATCH | `/bebedouros-historico/:id` | `backend/src/modules/bebedourosHistorico/bebedouroHistoricoRoutes.js:46` | a — GUARDAS.bebedouroHistorico.editar. (D-PROD-137) Trocar `bebedouro_id` confere o bebedouro |
| DELETE | `/bebedouros-historico/:id` | `backend/src/modules/bebedourosHistorico/bebedouroHistoricoRoutes.js:52` | a — GUARDAS.bebedouroHistorico.excluir. (D-PROD-137) Só Bebedouros `excluir` (saiu Mapa Geral `excluir`) e só o lançamento mais recente (409 `BEBEDOUROHISTORICO_SOMENTE_ULTIMO`) |
| GET | `/bebedouros-sanidade` | `backend/src/modules/bebedourosSanidade/bebedouroSanidadeRoutes.js:34` | d — leitura autenticada, isolada por tenant (sem checagem de tela) |
| POST | `/bebedouros-sanidade` | `backend/src/modules/bebedourosSanidade/bebedouroSanidadeRoutes.js:40` | c — GUARDAS.bebedouroSemTela.criar (só administrador real) |
| PATCH | `/bebedouros-sanidade/:id` | `backend/src/modules/bebedourosSanidade/bebedouroSanidadeRoutes.js:46` | c — GUARDAS.bebedouroSemTela.editar (só administrador real) |
| DELETE | `/bebedouros-sanidade/:id` | `backend/src/modules/bebedourosSanidade/bebedouroSanidadeRoutes.js:52` | c — GUARDAS.bebedouroSemTela.excluir (só administrador real) |
| GET | `/catalogo-global/manifest` | `backend/src/modules/catalogoGlobal/catalogoGlobalRoutes.js:198` | d — leitura autenticada, isolada por tenant (sem checagem de tela) |
| GET | `/catalogo-global/tipos` | `backend/src/modules/catalogoGlobal/catalogoGlobalRoutes.js:205` | d — leitura autenticada, isolada por tenant (sem checagem de tela) |
| GET | `/catalogo-global/categorias` | `backend/src/modules/catalogoGlobal/catalogoGlobalRoutes.js:210` | d — leitura autenticada, isolada por tenant (sem checagem de tela) |
| GET | `/catalogo-global/icones` | `backend/src/modules/catalogoGlobal/catalogoGlobalRoutes.js:217` | d — leitura autenticada, isolada por tenant (sem checagem de tela) |
| GET | `/catalogo-global/regras-misto` | `backend/src/modules/catalogoGlobal/catalogoGlobalRoutes.js:222` | d — leitura autenticada, isolada por tenant (sem checagem de tela) |
| POST | `/catalogo-global/admin/tipos` | `backend/src/modules/catalogoGlobal/catalogoGlobalRoutes.js:232` | c — sessão MAIKE Admin (proprietário do produto, MFA) |
| PATCH | `/catalogo-global/admin/tipos/:id` | `backend/src/modules/catalogoGlobal/catalogoGlobalRoutes.js:244` | c — sessão MAIKE Admin (proprietário do produto, MFA) |
| POST | `/catalogo-global/admin/categorias` | `backend/src/modules/catalogoGlobal/catalogoGlobalRoutes.js:261` | c — sessão MAIKE Admin (proprietário do produto, MFA) |
| POST | `/catalogo-global/admin/assets` | `backend/src/modules/catalogoGlobal/catalogoGlobalRoutes.js:277` | c — sessão MAIKE Admin (proprietário do produto, MFA) |
| POST | `/catalogo-global/admin/icones` | `backend/src/modules/catalogoGlobal/catalogoGlobalRoutes.js:298` | c — sessão MAIKE Admin (proprietário do produto, MFA) |
| PATCH | `/catalogo-global/admin/icones/:id` | `backend/src/modules/catalogoGlobal/catalogoGlobalRoutes.js:310` | c — sessão MAIKE Admin (proprietário do produto, MFA) |
| POST | `/catalogo-global/admin/icones/:id/publicar` | `backend/src/modules/catalogoGlobal/catalogoGlobalRoutes.js:327` | c — sessão MAIKE Admin (proprietário do produto, MFA) |
| POST | `/catalogo-global/admin/icones/:id/desativar` | `backend/src/modules/catalogoGlobal/catalogoGlobalRoutes.js:343` | c — sessão MAIKE Admin (proprietário do produto, MFA) |
| POST | `/catalogo-global/admin/regras-misto` | `backend/src/modules/catalogoGlobal/catalogoGlobalRoutes.js:359` | c — sessão MAIKE Admin (proprietário do produto, MFA) |
| POST | `/catalogo-global/admin/regras-misto/:id/publicar` | `backend/src/modules/catalogoGlobal/catalogoGlobalRoutes.js:375` | c — sessão MAIKE Admin (proprietário do produto, MFA) |
| POST | `/catalogo-global/admin/regras-misto/:id/desativar` | `backend/src/modules/catalogoGlobal/catalogoGlobalRoutes.js:402` | c — sessão MAIKE Admin (proprietário do produto, MFA) |
| GET | `/categorias` | `backend/src/modules/categorias/categoriaRoutes.js:55` | d — leitura autenticada, isolada por tenant (sem checagem de tela) |
| POST | `/categorias` | `backend/src/modules/categorias/categoriaRoutes.js:60` | a — GUARDAS.categoria.criar |
| PATCH | `/categorias/:id` | `backend/src/modules/categorias/categoriaRoutes.js:66` | a — GUARDAS.categoria.editar |
| DELETE | `/categorias/:id` | `backend/src/modules/categorias/categoriaRoutes.js:72` | a — GUARDAS.categoria.excluir |
| GET | `/categorias-manejo` | `backend/src/modules/categoriasManejo/categoriaManejoRoutes.js:52` | d — leitura autenticada, isolada por tenant (sem checagem de tela) |
| POST | `/categorias-manejo` | `backend/src/modules/categoriasManejo/categoriaManejoRoutes.js:60` | a — GUARDAS.categoriaManejo.criar |
| PATCH | `/categorias-manejo/:id` | `backend/src/modules/categoriasManejo/categoriaManejoRoutes.js:66` | a — GUARDAS.categoriaManejo.editar |
| DELETE | `/categorias-manejo/:id` | `backend/src/modules/categoriasManejo/categoriaManejoRoutes.js:72` | a — GUARDAS.categoriaManejo.excluir |
| GET | `/categorias-manejo-opcoes/curvas-ganho` | `backend/src/modules/categoriasManejo/categoriaManejoRoutes.js:79` | a — GUARDAS.categoriaManejo.opcoesCurvas (D-PROD-195: criar OU editar categoria, inclui `pec-lotes` novo/editar/salvar) |
| GET | `/curvas-ganho` | `backend/src/modules/curvasGanho/curvaGanhoRoutes.js:78` | a — GUARDAS.curvaGanho.ver (D-PROD-189) |
| GET | `/curvas-ganho/:id` | `backend/src/modules/curvasGanho/curvaGanhoRoutes.js:83` | a — GUARDAS.curvaGanho.ver (D-PROD-189) |
| POST | `/curvas-ganho` | `backend/src/modules/curvasGanho/curvaGanhoRoutes.js:89` | a — GUARDAS.curvaGanho.criar (D-PROD-189) |
| PATCH | `/curvas-ganho/:id` | `backend/src/modules/curvasGanho/curvaGanhoRoutes.js:95` | a — GUARDAS.curvaGanho.editar (D-PROD-189) |
| DELETE | `/curvas-ganho/:id` | `backend/src/modules/curvasGanho/curvaGanhoRoutes.js:101` | a — GUARDAS.curvaGanho.excluir (D-PROD-189); D-PROD-195: curva ligada a categoria → 409 `CURVA_GANHO_EM_USO` `{ categorias }` |
| GET | `/empresas` | `backend/src/modules/empresas/empresaRoutes.js:85` | d — leitura autenticada, isolada por tenant. (D-PROD-137) Projeção: sem a tela Empresa, resumo sem dados pessoais |
| POST | `/empresas` | `backend/src/modules/empresas/empresaRoutes.js:93` | a — porTela(TELAS.EMPRESA, 'novo') |
| PATCH | `/empresas/:id` | `backend/src/modules/empresas/empresaRoutes.js:99` | a — porTela(TELAS.EMPRESA, 'editar') |
| PUT | `/empresas/:id/fuso-horario` | `backend/src/modules/empresas/empresaRoutes.js:105` | c — empresaService.configurarFusoHorario: exigirAdminTenant na transação |
| DELETE | `/empresas/:id` | `backend/src/modules/empresas/empresaRoutes.js:111` | a — porTela(TELAS.EMPRESA, 'excluir'). (D-PROD-137) Com dependentes → 409 `EMPRESA_COM_VINCULOS`, nada apagado |
| GET | `/estacoes` | `backend/src/modules/estacoes/estacaoRoutes.js:61` | a — GUARDAS.estacao.ver (D-PROD-188) |
| GET | `/estacoes/:id` | `backend/src/modules/estacoes/estacaoRoutes.js:66` | a — GUARDAS.estacao.ver (D-PROD-188) |
| POST | `/estacoes` | `backend/src/modules/estacoes/estacaoRoutes.js:72` | a — GUARDAS.estacao.criar (D-PROD-188) |
| PATCH | `/estacoes/:id` | `backend/src/modules/estacoes/estacaoRoutes.js:78` | a — GUARDAS.estacao.editar (D-PROD-188) |
| DELETE | `/estacoes/:id` | `backend/src/modules/estacoes/estacaoRoutes.js:84` | a — GUARDAS.estacao.excluir (D-PROD-188) |
| GET | `/culturas` | `backend/src/modules/culturas/culturaRoutes.js:93` | a — GUARDAS.cultura.ver (D-PROD-215) |
| GET | `/culturas/:id` | `backend/src/modules/culturas/culturaRoutes.js:98` | a — GUARDAS.cultura.ver (D-PROD-215) |
| POST | `/culturas` | `backend/src/modules/culturas/culturaRoutes.js:104` | a — GUARDAS.cultura.criar (D-PROD-215) |
| POST | `/culturas/comandos/lista-referencia` | `backend/src/modules/culturas/culturaRoutes.js:114` | a — GUARDAS.cultura.criar (D-PROD-215: comando idempotente, inclui as 11 culturas de referência que faltam pelo nome) |
| PATCH | `/culturas/:id` | `backend/src/modules/culturas/culturaRoutes.js:123` | a — GUARDAS.cultura.editar (D-PROD-215) |
| DELETE | `/culturas/:id` | `backend/src/modules/culturas/culturaRoutes.js:133` | a — GUARDAS.cultura.excluir (D-PROD-215) |
| GET | `/estoque-fisico/reconciliacao` | `backend/src/modules/estoqueFisico/estoqueFisicoRoutes.js:39` | c — GUARDAS.estoqueFisico.reconciliar (só administrador real; somente leitura, `RepeatableRead` + `READ ONLY`, sem tela; querystring fechada; `cursor` assinado por HMAC e amarrado ao tenant e ao escopo, qualquer desvio → 400 `cursor_invalido` antes do banco; D-PROD-161) |
| GET | `/estoque/saldo` | `backend/src/modules/estoqueConsulta/estoqueConsultaRoutes.js` | a — GUARDAS.estoque.ver (visualizar da tela `sup-estoque`; somente leitura; empresa obrigatória e validada no tenant; keyset (produto, depósito) com cursor assinado; querystring fechada; D-PROD-255) |
| GET | `/estoque/movimentos` | `backend/src/modules/estoqueConsulta/estoqueConsultaRoutes.js` | a — GUARDAS.estoque.ver (visualizar da tela `sup-estoque`; somente leitura; empresa obrigatória; keyset `(data_movimentacao DESC, id DESC)` com cursor assinado; filtros fechados; D-PROD-255) |
| GET | `/estoque/movimentos/:id` | `backend/src/modules/estoqueConsulta/estoqueConsultaRoutes.js` | a — GUARDAS.estoque.ver (visualizar da tela `sup-estoque`; somente leitura; empresa obrigatória; movimento de outro tenant ou empresa → 404; D-PROD-255) |
| GET | `/estoque/opcoes/produtos` | `backend/src/modules/estoqueConsulta/estoqueConsultaRoutes.js` | a — GUARDAS.estoque.ver (visualizar da tela `sup-estoque`; somente leitura; empresa obrigatória; por nome, keyset; D-PROD-255) |
| GET | `/estoque/opcoes/locais` | `backend/src/modules/estoqueConsulta/estoqueConsultaRoutes.js` | a — GUARDAS.estoque.ver (visualizar da tela `sup-estoque`; somente leitura; depósitos do tenant; por nome, keyset; D-PROD-255) |
| GET | `/estoque-lotes-nota` | `backend/src/modules/estoqueLotesNota/estoqueLoteNotaRoutes.js:40` | d — leitura autenticada, isolada por tenant (sem checagem de tela) |
| GET | `/estoque-lotes-nota/:id` | `backend/src/modules/estoqueLotesNota/estoqueLoteNotaRoutes.js:46` | d — leitura autenticada, isolada por tenant (sem checagem de tela) |
| POST | `/estoque-lotes-nota` | `backend/src/modules/estoqueLotesNota/estoqueLoteNotaRoutes.js:52` | c — GUARDAS.estoqueLoteNota.criar (só administrador real). (D-PROD-161) Depois da allowlist de colunas → 409 `ESTOQUE_ESCRITA_DIRETA_RECUSADA`: nada é gravado |
| PATCH | `/estoque-lotes-nota/:id` | `backend/src/modules/estoqueLotesNota/estoqueLoteNotaRoutes.js:58` | a — GUARDAS.estoqueLoteNota.editar. (D-PROD-137) Qualquer conta só `local_estoque_nome`, conferido com o local (422); as demais colunas só o administrador real, relido na transação. (D-PROD-161) Coluna além do nome: trava → 409 `REGISTRO_OPERACIONAL_IMUTAVEL` se vinculado → 409 `ESTOQUE_ESCRITA_DIRETA_RECUSADA` se livre; nada é gravado |
| DELETE | `/estoque-lotes-nota/:id` | `backend/src/modules/estoqueLotesNota/estoqueLoteNotaRoutes.js:64` | c — GUARDAS.estoqueLoteNota.excluir (só administrador real). (D-PROD-161) Nunca apaga: trava → vínculo → 409 `ESTOQUE_ESCRITA_DIRETA_RECUSADA` |
| GET | `/eventos-sanitarios` | `backend/src/modules/eventosSanitarios/eventoSanitarioRoutes.js:34` | d — leitura autenticada, isolada por tenant (sem checagem de tela) |
| POST | `/eventos-sanitarios` | `backend/src/modules/eventosSanitarios/eventoSanitarioRoutes.js:40` | c — GUARDAS.semTela (só administrador real) |
| PATCH | `/eventos-sanitarios/:id` | `backend/src/modules/eventosSanitarios/eventoSanitarioRoutes.js:46` | c — GUARDAS.semTela (só administrador real) |
| DELETE | `/eventos-sanitarios/:id` | `backend/src/modules/eventosSanitarios/eventoSanitarioRoutes.js:52` | c — GUARDAS.semTela (só administrador real) |
| GET | `/formulacoes` | `backend/src/modules/formulacoes/formulacaoRoutes.js:125` | a — GUARDAS.formulacao.ver (D-PROD-203) |
| GET | `/formulacoes/opcoes-lancamento` | `backend/src/modules/formulacoes/formulacaoRoutes.js:131` | a — GUARDAS.formulacao.opcoesLancamento (D-PROD-203: mapa `lancar_suplementacao` OU `pec-formulacoes` visualizar; só as ativas) |
| GET | `/formulacoes/:id` | `backend/src/modules/formulacoes/formulacaoRoutes.js:136` | a — GUARDAS.formulacao.ver (D-PROD-203) |
| POST | `/formulacoes` | `backend/src/modules/formulacoes/formulacaoRoutes.js:142` | a — GUARDAS.formulacao.criar (D-PROD-203) |
| PATCH | `/formulacoes/:id` | `backend/src/modules/formulacoes/formulacaoRoutes.js:148` | a — GUARDAS.formulacao.editar (D-PROD-203) |
| DELETE | `/formulacoes/:id` | `backend/src/modules/formulacoes/formulacaoRoutes.js:154` | a — GUARDAS.formulacao.excluir (D-PROD-203); citada por lançamento de suplementação → 409 `FORMULACAO_EM_USO` `{ lancamentos }` |
| GET | `/leituras-cocho` | `backend/src/modules/leiturasCocho/leituraCochoRoutes.js:50` | d — leitura autenticada, isolada por tenant (sem checagem de tela; D-PROD-205) |
| POST | `/leituras-cocho` | `backend/src/modules/leiturasCocho/leituraCochoRoutes.js:55` | a — GUARDAS.leituraCocho.criar (D-PROD-205: mapa `lancar_suplementacao`) |
| DELETE | `/leituras-cocho/:id` | `backend/src/modules/leiturasCocho/leituraCochoRoutes.js:61` | a — GUARDAS.leituraCocho.excluir (D-PROD-205: mapa `lancar_suplementacao`) |
| GET | `/medicoes-forragem` | `backend/src/modules/medicoesForragem/medicaoForragemRoutes.js:63` | d — leitura autenticada, isolada por tenant (sem checagem de tela; D-PROD-219) |
| GET | `/medicoes-forragem/descanso` | `backend/src/modules/medicoesForragem/medicaoForragemRoutes.js` | d — leitura autenticada, isolada por tenant (D-PROD-223: descanso dos pastos para o farol estimado) |
| GET | `/medicoes-forragem/ocupacao` | `backend/src/modules/medicoesForragem/medicaoForragemRoutes.js` | d — leitura autenticada, isolada por tenant (D-PROD-458: gado de cada pasto dia a dia para o crescimento e a capacidade) |
| POST | `/medicoes-forragem` | `backend/src/modules/medicoesForragem/medicaoForragemRoutes.js:68` | a — GUARDAS.medicaoForragem.criar (D-PROD-219: mapa `medir_forragem`) |
| DELETE | `/medicoes-forragem/:id` | `backend/src/modules/medicoesForragem/medicaoForragemRoutes.js:74` | a — GUARDAS.medicaoForragem.excluir (D-PROD-219: mapa `medir_forragem`) |
| GET | `/fornecedores` | `backend/src/modules/fornecedores/fornecedorRoutes.js:42` | a — porQualquer([TELAS.LOTES, 'visualizar']). (D-PROD-137) Projeção com CPF mascarado; completo só com acesso total |
| POST | `/fornecedores` | `backend/src/modules/fornecedores/fornecedorRoutes.js:50` | c — GUARDAS.semTela (só administrador real) |
| PATCH | `/fornecedores/:id` | `backend/src/modules/fornecedores/fornecedorRoutes.js:56` | c — GUARDAS.semTela (só administrador real) |
| DELETE | `/fornecedores/:id` | `backend/src/modules/fornecedores/fornecedorRoutes.js:62` | c — GUARDAS.semTela (só administrador real) |
| GET | `/grupos-atividade` | `backend/src/modules/gruposAtividade/grupoAtividadeRoutes.js:55` | d — leitura autenticada, isolada por tenant (sem checagem de tela) |
| POST | `/grupos-atividade` | `backend/src/modules/gruposAtividade/grupoAtividadeRoutes.js:60` | a — GUARDAS.grupoAtividade.criar |
| PATCH | `/grupos-atividade/:id` | `backend/src/modules/gruposAtividade/grupoAtividadeRoutes.js:66` | a — GUARDAS.grupoAtividade.editar |
| DELETE | `/grupos-atividade/:id` | `backend/src/modules/gruposAtividade/grupoAtividadeRoutes.js:72` | a — GUARDAS.grupoAtividade.excluir |
| GET | `/health` | `backend/src/modules/health/healthRoutes.js:12` | pública — saúde |
| GET | `/lancamentos-tarefa` | `backend/src/modules/lancamentosTarefa/lancamentoTarefaRoutes.js:139` | d — leitura autenticada, isolada por tenant (sem checagem de tela) |
| POST | `/lancamentos-tarefa` | `backend/src/modules/lancamentosTarefa/lancamentoTarefaRoutes.js:144` | a — GUARDAS.tarefa |
| PATCH | `/lancamentos-tarefa/:id` | `backend/src/modules/lancamentosTarefa/lancamentoTarefaRoutes.js:154` | a — GUARDAS.tarefa |
| DELETE | `/lancamentos-tarefa/:id` | `backend/src/modules/lancamentosTarefa/lancamentoTarefaRoutes.js:164` | a — GUARDAS.tarefa |
| GET | `/historicos-lancamento-tarefa` | `backend/src/modules/lancamentosTarefa/lancamentoTarefaRoutes.js:175` | d — leitura autenticada, isolada por tenant (sem checagem de tela) |
| POST | `/historicos-lancamento-tarefa` | `backend/src/modules/lancamentosTarefa/lancamentoTarefaRoutes.js:185` | a — GUARDAS.tarefa. (D-PROD-137) Empresa, título e status vêm da tarefa relida |
| DELETE | `/historicos-lancamento-tarefa/:id` | `backend/src/modules/lancamentosTarefa/lancamentoTarefaRoutes.js:195` | a — GUARDAS.tarefa |
| GET | `/locais-estoque` | `backend/src/modules/locaisEstoque/localEstoqueRoutes.js:68` | d — leitura autenticada, isolada por tenant (sem checagem de tela) |
| GET | `/locais-estoque/page` | `backend/src/modules/locaisEstoque/localEstoqueRoutes.js:73` | d — leitura autenticada, isolada por tenant (sem checagem de tela) |
| POST | `/locais-estoque` | `backend/src/modules/locaisEstoque/localEstoqueRoutes.js:82` | a — GUARDAS.localEstoque.criar |
| PATCH | `/locais-estoque/:id` | `backend/src/modules/locaisEstoque/localEstoqueRoutes.js:88` | a — GUARDAS.localEstoque.editar. (D-PROD-137) `localEstoqueEditar`: Locais `editar`/`salvar` ou acesso total; pelo Mapa Cadastro, só `nome`/`descricao` do local de um depósito |
| DELETE | `/locais-estoque/:id` | `backend/src/modules/locaisEstoque/localEstoqueRoutes.js:94` | a — GUARDAS.localEstoque.excluir. (D-PROD-137) Só Locais `excluir` ou acesso total; saiu Mapa Cadastro `excluir` |
| GET | `/lotes` | `backend/src/modules/lotes/loteRoutes.js:160` | d — leitura autenticada, isolada por tenant (sem checagem de tela) |
| GET | `/lotes/:id` | `backend/src/modules/lotes/loteRoutes.js:166` | d — leitura autenticada, isolada por tenant (sem checagem de tela) |
| GET | `/lotes/:id/elegibilidade-exclusao` | `backend/src/modules/lotes/loteRoutes.js:172` | d — leitura autenticada, isolada por tenant (sem checagem de tela) |
| GET | `/lotes/:id/elegibilidade-correcao-entrada` | `backend/src/modules/lotes/loteRoutes.js:179` | d — leitura autenticada, isolada por tenant (sem checagem de tela) |
| POST | `/lotes/:id/correcao-entrada` | `backend/src/modules/lotes/loteRoutes.js:185` | a — porTela(TELAS.LOTES, 'editar') |
| POST | `/lotes` | `backend/src/modules/lotes/loteRoutes.js:192` | a — porTela(TELAS.LOTES, 'novo') |
| PATCH | `/lotes/:id` | `backend/src/modules/lotes/loteRoutes.js:198` | a — autorizarPatchLote |
| DELETE | `/lotes/:id` | `backend/src/modules/lotes/loteRoutes.js:204` | a — porTela(TELAS.LOTES, 'excluir') |
| GET | `/manejos-tecnico-rebanho` | `backend/src/modules/manejosTecnicoRebanho/manejoTecnicoRebanhoRoutes.js:34` | d — leitura autenticada, isolada por tenant (sem checagem de tela) |
| POST | `/manejos-tecnico-rebanho` | `backend/src/modules/manejosTecnicoRebanho/manejoTecnicoRebanhoRoutes.js:40` | c — GUARDAS.semTela (só administrador real) |
| PATCH | `/manejos-tecnico-rebanho/:id` | `backend/src/modules/manejosTecnicoRebanho/manejoTecnicoRebanhoRoutes.js:46` | c — GUARDAS.semTela (só administrador real) |
| DELETE | `/manejos-tecnico-rebanho/:id` | `backend/src/modules/manejosTecnicoRebanho/manejoTecnicoRebanhoRoutes.js:52` | c — GUARDAS.semTela (só administrador real) |
| GET | `/configuracao-icones` | `backend/src/modules/mapGeography/mapGeographyRoutes.js:160` | d — leitura autenticada, isolada por tenant (sem checagem de tela) |
| POST | `/configuracao-icones` | `backend/src/modules/mapGeography/mapGeographyRoutes.js:165` | c — apenasAdminTenant() |
| PATCH | `/configuracao-icones/:id` | `backend/src/modules/mapGeography/mapGeographyRoutes.js:175` | c — apenasAdminTenant() |
| GET | `/pontos-referencia` | `backend/src/modules/mapGeography/mapGeographyRoutes.js:185` | d — leitura autenticada, isolada por tenant (sem checagem de tela) |
| POST | `/pontos-referencia` | `backend/src/modules/mapGeography/mapGeographyRoutes.js:190` | a — porTela(TELAS.MAPA_CADASTRO, 'novo') |
| PATCH | `/pontos-referencia/:id` | `backend/src/modules/mapGeography/mapGeographyRoutes.js:200` | a — porTela(TELAS.MAPA_CADASTRO, 'editar') |
| DELETE | `/pontos-referencia/:id` | `backend/src/modules/mapGeography/mapGeographyRoutes.js:210` | a — porTela(TELAS.MAPA_CADASTRO, 'excluir') |
| GET | `/linhas-geograficas` | `backend/src/modules/mapGeography/mapGeographyRoutes.js:221` | d — leitura autenticada, isolada por tenant (sem checagem de tela) |
| POST | `/linhas-geograficas` | `backend/src/modules/mapGeography/mapGeographyRoutes.js:226` | a — porTela(TELAS.MAPA_CADASTRO, 'novo') |
| PATCH | `/linhas-geograficas/:id` | `backend/src/modules/mapGeography/mapGeographyRoutes.js:236` | a — porTela(TELAS.MAPA_CADASTRO, 'editar') |
| GET | `/marcas` | `backend/src/modules/marcas/marcaRoutes.js:79` | d — leitura autenticada, isolada por tenant (sem checagem de tela) |
| POST | `/marcas` | `backend/src/modules/marcas/marcaRoutes.js:84` | a — GUARDAS.marca.criar |
| PATCH | `/marcas/:id` | `backend/src/modules/marcas/marcaRoutes.js:90` | a — GUARDAS.marca.editar |
| DELETE | `/marcas/:id` | `backend/src/modules/marcas/marcaRoutes.js:96` | a — GUARDAS.marca.excluir |
| GET | `/movimentacoes-estoque` | `backend/src/modules/movimentacoesEstoque/movimentacaoEstoqueRoutes.js:96` | d — leitura autenticada, isolada por tenant (sem checagem de tela) |
| POST | `/movimentacoes-estoque/comandos/saida-suplementacao` | `backend/src/modules/movimentacoesEstoque/movimentacaoEstoqueRoutes.js:102` | a — GUARDAS.movimentacaoEstoque.saidaSuplementacao |
| POST | `/movimentacoes-estoque/comandos/transferencia-locais` | `backend/src/modules/movimentacoesEstoque/movimentacaoEstoqueRoutes.js:115` | a — GUARDAS.movimentacaoEstoque.transferenciaLocais |
| POST | `/movimentacoes-estoque/:id/cancelar-transferencia` | `backend/src/modules/movimentacoesEstoque/movimentacaoEstoqueRoutes.js:161` | a — GUARDAS.movimentacaoEstoque.cancelarTransferencia (mapa `cancelar_lancamentos_estoque`, relida na transação; D-PROD-268) |
| GET | `/movimentacoes-estoque/:id/elegibilidade-cancelamento-transferencia` | `backend/src/modules/movimentacoesEstoque/movimentacaoEstoqueRoutes.js:172` | a — GUARDAS.movimentacaoEstoque.cancelarTransferencia (D-PROD-268) |
| POST | `/movimentacoes-estoque` | `backend/src/modules/movimentacoesEstoque/movimentacaoEstoqueRoutes.js:128` | c — GUARDAS.movimentacaoEstoque.criar (só administrador real). (D-PROD-161) Depois do schema e da allowlist de colunas → 409 `ESTOQUE_ESCRITA_DIRETA_RECUSADA`: sem transação, número ou auditoria |
| PATCH | `/movimentacoes-estoque/:id` | `backend/src/modules/movimentacoesEstoque/movimentacaoEstoqueRoutes.js:134` | a — GUARDAS.movimentacaoEstoque.editar |
| DELETE | `/movimentacoes-estoque/:id` | `backend/src/modules/movimentacoesEstoque/movimentacaoEstoqueRoutes.js:140` | c — GUARDAS.movimentacaoEstoque.excluir (só administrador real) |
| GET | `/movimentacoes-mapa` | `backend/src/modules/movimentacoesMapa/movimentacaoMapaRoutes.js:221` | d — leitura autenticada, isolada por tenant (sem checagem de tela) |
| GET | `/movimentacoes-mapa/historico` | `backend/src/modules/movimentacoesMapa/movimentacaoMapaRoutes.js:227` | d — leitura autenticada, isolada por tenant (sem checagem de tela) |
| POST | `/movimentacoes-mapa/comandos/manejo-lote` | `backend/src/modules/movimentacoesMapa/movimentacaoMapaRoutes.js:232` | a — porMapa(chaveDoCorpo) |
| POST | `/movimentacoes-mapa/comandos/manejo-rebanho` | `backend/src/modules/movimentacoesMapa/movimentacaoMapaRoutes.js:238` | a — porMapa(chaveDoCorpo) |
| POST | `/movimentacoes-mapa/comandos/juncao-lotes` | `backend/src/modules/movimentacoesMapa/movimentacaoMapaRoutes.js:244` | a — porMapa('juntar_lotes') |
| POST | `/movimentacoes-mapa/comandos/baixa-rebanho` | `backend/src/modules/movimentacoesMapa/movimentacaoMapaRoutes.js:250` | a — porMapa(chaveDoCorpo) |
| GET | `/movimentacoes-mapa/:id/elegibilidade-cancelamento` | `backend/src/modules/movimentacoesMapa/movimentacaoMapaRoutes.js:256` | d — leitura autenticada, isolada por tenant (sem checagem de tela) |
| POST | `/movimentacoes-mapa/:id/cancelamento` | `backend/src/modules/movimentacoesMapa/movimentacaoMapaRoutes.js:262` | c — cancelamento exige administrador real (movimentacaoMapaCancelamentoService, exigirAdminTenant na transação) |
| GET | `/movimentacoes-mapa/:id/elegibilidade-exclusao` | `backend/src/modules/movimentacoesMapa/movimentacaoMapaRoutes.js:270` | d — leitura autenticada, isolada por tenant (sem checagem de tela) |
| POST | `/movimentacoes-mapa/:id/exclusao` | `backend/src/modules/movimentacoesMapa/movimentacaoMapaRoutes.js:276` | c — exclusão exige administrador real (movimentacaoMapaExclusaoService) |
| POST | `/movimentacoes-mapa` | `backend/src/modules/movimentacoesMapa/movimentacaoMapaRoutes.js:285` | a — autorizar((req, aut) => {
      const chave = chaveMapaDoGenerico(/** @type {any} */ (req.body));
      if (chave) return mapaPermite(aut, chave) ? true : { tela: TELAS.MAPA_GERAL.tela, mapa: chave };
      return aut.adminReal ? true : { tela: TELAS.MAPA_GERAL.tela, tipo: 'sem_contrato' };
    }) |
| PATCH | `/movimentacoes-mapa/:id` | `backend/src/modules/movimentacoesMapa/movimentacaoMapaRoutes.js:301` | b — service sempre recusa (movimentoExigeCancelamento) |
| DELETE | `/movimentacoes-mapa/:id` | `backend/src/modules/movimentacoesMapa/movimentacaoMapaRoutes.js:307` | b — service sempre recusa (movimentoExigeCancelamento) |
| GET | `/movimentacoes-pecuaria` | `backend/src/modules/movimentacoesPecuaria/movimentacaoPecuariaRoutes.js:34` | d — leitura autenticada, isolada por tenant (sem checagem de tela) |
| POST | `/movimentacoes-pecuaria` | `backend/src/modules/movimentacoesPecuaria/movimentacaoPecuariaRoutes.js:40` | c — GUARDAS.semTela (só administrador real) |
| PATCH | `/movimentacoes-pecuaria/:id` | `backend/src/modules/movimentacoesPecuaria/movimentacaoPecuariaRoutes.js:46` | c — GUARDAS.semTela (só administrador real) |
| DELETE | `/movimentacoes-pecuaria/:id` | `backend/src/modules/movimentacoesPecuaria/movimentacaoPecuariaRoutes.js:52` | c — GUARDAS.semTela (só administrador real) |
| GET | `/permissoes` | `backend/src/modules/permissoes/permissaoRoutes.js:35` | d — leitura autenticada, isolada por tenant. (D-PROD-137) Projeção: sem acesso total, só a própria linha |
| POST | `/permissoes` | `backend/src/modules/permissoes/permissaoRoutes.js:43` | c — permissaoService: exigirAdminTenant (antes e na transação) |
| PATCH | `/permissoes/:id` | `backend/src/modules/permissoes/permissaoRoutes.js:49` | c — permissaoService: exigirAdminTenant |
| DELETE | `/permissoes/:id` | `backend/src/modules/permissoes/permissaoRoutes.js:55` | c — permissaoService: exigirAdminTenant |
| GET | `/pontos-suplementacao` | `backend/src/modules/pontosSuplementacao/pontoSuplementacaoRoutes.js:38` | d — leitura autenticada, isolada por tenant (sem checagem de tela) |
| POST | `/pontos-suplementacao` | `backend/src/modules/pontosSuplementacao/pontoSuplementacaoRoutes.js:46` | a — GUARDAS.pontoSuplementacao.criar |
| PATCH | `/pontos-suplementacao/:id` | `backend/src/modules/pontosSuplementacao/pontoSuplementacaoRoutes.js:52` | a — GUARDAS.pontoSuplementacao.editar |
| DELETE | `/pontos-suplementacao/:id` | `backend/src/modules/pontosSuplementacao/pontoSuplementacaoRoutes.js:58` | a — GUARDAS.pontoSuplementacao.excluir |
| GET | `/produtos` | `backend/src/modules/produtos/produtoRoutes.js:103` | d — leitura autenticada, isolada por tenant (sem checagem de tela) |
| GET | `/produtos/page` | `backend/src/modules/produtos/produtoRoutes.js:109` | d — leitura autenticada, isolada por tenant (sem checagem de tela) |
| POST | `/produtos` | `backend/src/modules/produtos/produtoRoutes.js:118` | a — GUARDAS.produto.criar |
| PATCH | `/produtos/:id` | `backend/src/modules/produtos/produtoRoutes.js:124` | a — GUARDAS.produto.editar |
| DELETE | `/produtos/:id` | `backend/src/modules/produtos/produtoRoutes.js:130` | a — GUARDAS.produto.excluir |
| GET | `/rebanho/posicoes` | `backend/src/modules/rebanhoLedger/rebanhoLedgerRoutes.js:52` | d — leitura autenticada, isolada por tenant (sem checagem de tela) |
| GET | `/rebanho/saldos` | `backend/src/modules/rebanhoLedger/rebanhoLedgerRoutes.js:56` | d — leitura autenticada, isolada por tenant (sem checagem de tela) |
| GET | `/rebanho/verificacao` | `backend/src/modules/rebanhoLedger/rebanhoLedgerRoutes.js:60` | d — leitura autenticada, isolada por tenant (sem checagem de tela) |
| POST | `/rebanho/ativacao` | `backend/src/modules/rebanhoLedger/rebanhoLedgerRoutes.js:64` | c — rebanhoLedgerService: exigirAdminTenant na transação |
| PATCH | `/rebanho/posicoes/:id/informacoes` | `backend/src/modules/rebanhoLedger/rebanhoLedgerRoutes.js` | a — porMapa('renomear_lotes') (D-PROD-139) |
| GET | `/parceiros` | `backend/src/modules/gestao/parceiroRoutes.js` | a — GUARDAS.parceiro.ver (visualizar) (D-PROD-146) |
| GET | `/parceiros/:id` | `backend/src/modules/gestao/parceiroRoutes.js` | a — GUARDAS.parceiro.ver (D-PROD-146) |
| POST | `/parceiros` | `backend/src/modules/gestao/parceiroRoutes.js` | a — GUARDAS.parceiro.criar (novo/salvar) (D-PROD-146) |
| PATCH | `/parceiros/:id` | `backend/src/modules/gestao/parceiroRoutes.js` | a — GUARDAS.parceiro.editar (editar/salvar; inclui inativar) (D-PROD-146) |
| GET | `/centros-custo` | `backend/src/modules/gestao/centroRoutes.js` | a — GUARDAS.centroCusto.ver (D-PROD-146) |
| GET | `/centros-custo/:id` | `backend/src/modules/gestao/centroRoutes.js` | a — GUARDAS.centroCusto.ver (D-PROD-146) |
| POST | `/centros-custo` | `backend/src/modules/gestao/centroRoutes.js` | a — GUARDAS.centroCusto.criar (D-PROD-146) |
| PATCH | `/centros-custo/:id` | `backend/src/modules/gestao/centroRoutes.js` | a — GUARDAS.centroCusto.editar (D-PROD-146) |
| GET | `/centros-resultado` | `backend/src/modules/gestao/centroRoutes.js` | a — GUARDAS.centroResultado.ver (D-PROD-146) |
| GET | `/centros-resultado/:id` | `backend/src/modules/gestao/centroRoutes.js` | a — GUARDAS.centroResultado.ver (D-PROD-146) |
| POST | `/centros-resultado` | `backend/src/modules/gestao/centroRoutes.js` | a — GUARDAS.centroResultado.criar (D-PROD-146) |
| PATCH | `/centros-resultado/:id` | `backend/src/modules/gestao/centroRoutes.js` | a — GUARDAS.centroResultado.editar (D-PROD-146) |
| GET | `/centros-custo/:id/centros-resultado` | `backend/src/modules/gestao/centroRoutes.js` | a — GUARDAS.centroCusto.ver (D-PROD-146) |
| PUT | `/centros-custo/:id/centros-resultado` | `backend/src/modules/gestao/centroRoutes.js` | a — GUARDAS.centroCusto.editar (D-PROD-146) |
| GET | `/centros-resultado/:id/centros-custo` | `backend/src/modules/gestao/centroRoutes.js` | a — GUARDAS.centroResultado.ver (D-PROD-146) |
| GET | `/centros-custo-opcoes/centros-resultado` | `backend/src/modules/gestao/centroRoutes.js` | a — GUARDAS.centroCusto.editar (projeção mínima) (D-PROD-146) |
| GET | `/centros-custo-opcoes/pais` | `backend/src/modules/gestao/centroRoutes.js` | a — GUARDAS.centroCusto.ver (D-PROD-146) |
| GET | `/centros-resultado-opcoes/pais` | `backend/src/modules/gestao/centroRoutes.js` | a — GUARDAS.centroResultado.ver (D-PROD-146) |
| GET | `/naturezas-financeiras` | `backend/src/modules/gestao/naturezaFinanceiraRoutes.js` | a — GUARDAS.naturezaFinanceira.ver (D-PROD-153) |
| GET | `/naturezas-financeiras/:id` | `backend/src/modules/gestao/naturezaFinanceiraRoutes.js` | a — GUARDAS.naturezaFinanceira.ver (D-PROD-153) |
| POST | `/naturezas-financeiras` | `backend/src/modules/gestao/naturezaFinanceiraRoutes.js` | a — GUARDAS.naturezaFinanceira.criar (D-PROD-153) |
| PATCH | `/naturezas-financeiras/:id` | `backend/src/modules/gestao/naturezaFinanceiraRoutes.js` | a — GUARDAS.naturezaFinanceira.editar (D-PROD-153) |
| GET | `/naturezas-financeiras-opcoes/pais` | `backend/src/modules/gestao/naturezaFinanceiraRoutes.js` | a — GUARDAS.naturezaFinanceira.ver (paginado; D-PROD-153) |
| GET | `/perfis-financeiros-empresa` | `backend/src/modules/financeiro/operacaoFinanceiraRoutes.js` | a — GUARDAS.perfilFinanceiro.ver = porTela(LANCAMENTOS_FINANCEIROS, 'visualizar') (D-PROD-155) |
| PUT | `/perfis-financeiros-empresa` | `backend/src/modules/financeiro/operacaoFinanceiraRoutes.js` | a — GUARDAS.perfilFinanceiro.editar = adminOuIsAdmin() (administrador real ou linha `is_admin`; D-PROD-155) |
| GET | `/operacoes-financeiras` | `backend/src/modules/financeiro/operacaoFinanceiraRoutes.js` | a — GUARDAS.operacaoFinanceira.ver (visualizar; keyset) (D-PROD-155) |
| GET | `/operacoes-financeiras/:id` | `backend/src/modules/financeiro/operacaoFinanceiraRoutes.js` | a — GUARDAS.operacaoFinanceira.ver (D-PROD-155) |
| POST | `/operacoes-financeiras` | `backend/src/modules/financeiro/operacaoFinanceiraRoutes.js` | a — GUARDAS.operacaoFinanceira.criar = porQualquer(novo, salvar) (rascunho; D-PROD-155) |
| PUT | `/operacoes-financeiras/:id` | `backend/src/modules/financeiro/operacaoFinanceiraRoutes.js` | a — GUARDAS.operacaoFinanceira.editar = porQualquer(editar, salvar) (só RASCUNHO, com `versao`; D-PROD-155) |
| DELETE | `/operacoes-financeiras/:id` | `backend/src/modules/financeiro/operacaoFinanceiraRoutes.js` | a — GUARDAS.operacaoFinanceira.editar = porQualquer(editar, salvar) (descarta só RASCUNHO; D-PROD-155) |
| POST | `/operacoes-financeiras/:id/previa` | `backend/src/modules/financeiro/operacaoFinanceiraRoutes.js` | a — GUARDAS.operacaoFinanceira.ver (só leitura, nada gravado; D-PROD-155) |
| POST | `/operacoes-financeiras/:id/confirmar` | `backend/src/modules/financeiro/operacaoFinanceiraRoutes.js` | a — GUARDAS.operacaoFinanceira.confirmar = porTela(…, 'confirmar'); com `baixa_no_ato`, também `liquidar` via exigirTela na transação (D-PROD-155) |
| POST | `/operacoes-financeiras/:id/cancelar` | `backend/src/modules/financeiro/operacaoFinanceiraRoutes.js` | a — GUARDAS.operacaoFinanceira.cancelar = porTela(…, 'cancelar') (D-PROD-155) |
| GET | `/operacoes-financeiras/:id/elegibilidade` | `backend/src/modules/financeiro/operacaoFinanceiraRoutes.js` | a — GUARDAS.operacaoFinanceira.ver = porTela(…, 'visualizar') (só leitura; por ação, permitido e motivos, `sem_permissao` incluso) (D-PROD-158) |
| POST | `/operacoes-financeiras/:id/retificar` | `backend/src/modules/financeiro/operacaoFinanceiraRoutes.js` | a — GUARDAS.operacaoFinanceira.retificar = porTodas((editar\|salvar), confirmar) (só CONFIRMADO, com `versao` e `motivo`; elegibilidade de novo sob trava) (D-PROD-158) |
| POST | `/operacoes-financeiras/:id/excluir` | `backend/src/modules/financeiro/operacaoFinanceiraRoutes.js` | a — GUARDAS.operacaoFinanceira.excluirConfirmado = porTodas(cancelar, excluir) (exclusão lógica do CONFIRMADO, com `versao` e `motivo`; elegibilidade de novo sob trava) (D-PROD-158) |
| POST | `/titulos-financeiros/:id/liquidacoes` | `backend/src/modules/financeiro/operacaoFinanceiraRoutes.js` | a — GUARDAS.operacaoFinanceira.liquidar = porTela(…, 'liquidar') (D-PROD-155) |
| POST | `/liquidacoes-financeiras/:id/estorno` | `backend/src/modules/financeiro/operacaoFinanceiraRoutes.js` | a — GUARDAS.operacaoFinanceira.estornarLiquidacao = porTela(…, 'estornar_liquidacao') (D-PROD-155) |
| GET | `/operacoes-financeiras-opcoes/parceiros` | `backend/src/modules/financeiro/operacaoFinanceiraRoutes.js` | a — GUARDAS.operacaoFinanceira.ver (paginado, filtrado pela direção; D-PROD-155) |
| GET | `/operacoes-financeiras-opcoes/produtos` | `backend/src/modules/financeiro/operacaoFinanceiraRoutes.js` | a — GUARDAS.operacaoFinanceira.ver (paginado; D-PROD-155) |
| GET | `/operacoes-financeiras-opcoes/locais` | `backend/src/modules/financeiro/operacaoFinanceiraRoutes.js` | a — GUARDAS.operacaoFinanceira.ver (paginado; locais do tenant; D-PROD-155) |
| GET | `/operacoes-financeiras-opcoes/saldos` | `backend/src/modules/financeiro/operacaoFinanceiraRoutes.js` | a — GUARDAS.operacaoFinanceira.ver (saldo só da empresa; D-PROD-155) |
| GET | `/operacoes-financeiras-opcoes/naturezas` | `backend/src/modules/financeiro/operacaoFinanceiraRoutes.js` | a — GUARDAS.operacaoFinanceira.ver (paginado; ativas e analíticas; D-PROD-155) |
| GET | `/operacoes-financeiras-opcoes/centros-custo` | `backend/src/modules/financeiro/operacaoFinanceiraRoutes.js` | a — GUARDAS.operacaoFinanceira.ver (paginado; D-PROD-155) |
| GET | `/operacoes-financeiras-opcoes/centros-resultado` | `backend/src/modules/financeiro/operacaoFinanceiraRoutes.js` | a — GUARDAS.operacaoFinanceira.ver (paginado; D-PROD-155) |
| GET | `/patrimonio-familias` | `backend/src/modules/patrimonio/patrimonioCatalogoRoutes.js` | a — GUARDAS.patrimonioFamilias.ver = `visualizar` da tela **Bens** (keyset; catálogo do tenant) (D-PROD-157; guarda revista pela D-PROD-162) |
| GET | `/patrimonio-familias/:id` | `backend/src/modules/patrimonio/patrimonioCatalogoRoutes.js` | a — GUARDAS.patrimonioFamilias.ver = `visualizar` da tela **Bens** (D-PROD-157; guarda revista pela D-PROD-162) |
| POST | `/patrimonio-familias` | `backend/src/modules/patrimonio/patrimonioCatalogoRoutes.js` | a — GUARDAS.patrimonioFamilias.criar = porQualquer(novo, salvar, editar) da tela **Bens** (o "+ Nova família" do formulário do bem; `codigo` opcional, gerado do nome) (D-PROD-157; guarda revista pela D-PROD-162) |
| PATCH | `/patrimonio-familias/:id` | `backend/src/modules/patrimonio/patrimonioCatalogoRoutes.js` | a — GUARDAS.patrimonioFamilias.editar = edicaoPatrimonio da tela **Bens** (editar\|salvar; `ativo` no corpo exige também `inativar`; com `versao`) (D-PROD-157; guarda revista pela D-PROD-162) |
| GET | `/patrimonio-tipos` | `backend/src/modules/patrimonio/patrimonioCatalogoRoutes.js` | a — GUARDAS.patrimonioTipos.ver = `visualizar` da tela **Bens** (keyset; catálogo do tenant) (D-PROD-157; guarda revista pela D-PROD-162) |
| GET | `/patrimonio-tipos/:id` | `backend/src/modules/patrimonio/patrimonioCatalogoRoutes.js` | a — GUARDAS.patrimonioTipos.ver = `visualizar` da tela **Bens** (D-PROD-157; guarda revista pela D-PROD-162) |
| POST | `/patrimonio-tipos` | `backend/src/modules/patrimonio/patrimonioCatalogoRoutes.js` | a — GUARDAS.patrimonioTipos.criar = porQualquer(novo, salvar, editar) da tela **Bens** (o "+ Novo tipo" do formulário do bem; `codigo` opcional; `perfis` → 400) (D-PROD-157; guarda revista pela D-PROD-162) |
| PATCH | `/patrimonio-tipos/:id` | `backend/src/modules/patrimonio/patrimonioCatalogoRoutes.js` | a — GUARDAS.patrimonioTipos.editar = edicaoPatrimonio da tela **Bens** (editar\|salvar; `ativo` no corpo exige também `inativar`; com `versao`) (D-PROD-157; guarda revista pela D-PROD-162) |
| POST | `/patrimonio-catalogo-padrao` | `backend/src/modules/patrimonio/patrimonioCatalogoRoutes.js` | a — GUARDAS.patrimonioCatalogoPadrao = adminOuIsAdmin() (instala o catálogo padrão do tenant, só famílias e tipos desde a D-PROD-162; idempotente) (D-PROD-157) |
| GET | `/bens-patrimoniais` | `backend/src/modules/patrimonio/bemPatrimonialRoutes.js` | a — GUARDAS.patrimonioBens.ver (visualizar; empresa validada; keyset) (D-PROD-157) |
| GET | `/bens-patrimoniais/:id` | `backend/src/modules/patrimonio/bemPatrimonialRoutes.js` | a — GUARDAS.patrimonioBens.ver (outro tenant/empresa → 404) (D-PROD-157) |
| POST | `/bens-patrimoniais` | `backend/src/modules/patrimonio/bemPatrimonialRoutes.js` | a — GUARDAS.patrimonioBens.criar = porQualquer(novo, salvar) (tanques com `produto_ids`; `medicoes` → 400) (D-PROD-157; corpo revisto pela D-PROD-162) |
| PATCH | `/bens-patrimoniais/:id` | `backend/src/modules/patrimonio/bemPatrimonialRoutes.js` | a — GUARDAS.patrimonioBens.editar = edicaoPatrimonio (editar\|salvar; `ativo` exige `inativar`; com `versao`; tanques com `produto_ids`, sync dos Produtos aceitos) (D-PROD-157; corpo revisto pela D-PROD-162) |
| POST | `/bens-patrimoniais-previa-depreciacao` | `backend/src/modules/patrimonio/bemPatrimonialRoutes.js` | a — GUARDAS.patrimonioBens.ver (só cálculo, nada gravado) (D-PROD-157) |
| GET | `/bens-patrimoniais-opcoes/familias` | `backend/src/modules/patrimonio/bemPatrimonialRoutes.js` | a — GUARDAS.patrimonioBens.opcoesCatalogo = `visualizar` de `pat-bens-patrimoniais` (paginado) (D-PROD-157; guarda revista pela D-PROD-162: a tela de Tipos não existe mais) |
| GET | `/bens-patrimoniais-opcoes/tipos` | `backend/src/modules/patrimonio/bemPatrimonialRoutes.js` | a — GUARDAS.patrimonioBens.opcoesCatalogo = `visualizar` de `pat-bens-patrimoniais` (paginado) (D-PROD-157; guarda revista pela D-PROD-162: a tela de Tipos não existe mais) |
| GET | `/bens-patrimoniais-opcoes/produtos` | `backend/src/modules/patrimonio/bemPatrimonialRoutes.js` | a — GUARDAS.patrimonioBens.opcoesProdutos = porQualquer(novo, salvar, editar) da tela Bens ("Produtos aceitos" do tanque: Produtos ATIVOS da fazenda (`empresa_id` obrigatório e validado) com estoque em L ou KG, filtro opcional `unidade` `L`\|`KG`, busca, keyset; nunca SACO nem outro tenant; `visualizar` sozinho não lista) (D-PROD-162) |
| GET | `/bens-patrimoniais-opcoes/responsaveis` | `backend/src/modules/patrimonio/bemPatrimonialRoutes.js` | a — GUARDAS.patrimonioBens.ver (empresa obrigatória; paginado; só `{id, nome}`) (D-PROD-157) |
| GET | `/bens-patrimoniais-opcoes/parceiros` | `backend/src/modules/patrimonio/bemPatrimonialRoutes.js` | a — GUARDAS.patrimonioBens.ver (empresa obrigatória; paginado; só `{id, nome}`) (D-PROD-157) |
| GET | `/bens-patrimoniais-opcoes/centros-custo` | `backend/src/modules/patrimonio/bemPatrimonialRoutes.js` | a — GUARDAS.patrimonioBens.ver (empresa obrigatória; paginado; só `{id, nome}`) (D-PROD-157) |
| GET | `/bens-patrimoniais-opcoes/areas` | `backend/src/modules/patrimonio/bemPatrimonialRoutes.js` | a — GUARDAS.patrimonioBens.ver (empresa obrigatória; paginado; só `{id, nome}`) (D-PROD-157) |
| GET | `/patrimonio-abastecimentos` | `backend/src/modules/patrimonio/abastecimentoRoutes.js` | a — GUARDAS.patrimonioAbastecimentos.ver (visualizar; empresa obrigatória e validada; keyset; filtros bem/tanque/produto/status/período/`operation_id`/`q`; sem consumo na lista; quantidade + unidade) (D-PROD-159; resposta revista pela D-PROD-162) |
| GET | `/patrimonio-abastecimentos/:id` | `backend/src/modules/patrimonio/abastecimentoRoutes.js` | a — GUARDAS.patrimonioAbastecimentos.ver (detalhe com fatias, movimentos, consumo e efeito no medidor; outro tenant/empresa → 404) (D-PROD-159) |
| POST | `/patrimonio-abastecimentos-previa` | `backend/src/modules/patrimonio/abastecimentoRoutes.js` | a — GUARDAS.patrimonioAbastecimentos.criar = porQualquer(novo, salvar) (sem escrita, sem trava, sem recibo; `{plano, bloqueios}`; `quantidade` na unidade do Produto) (D-PROD-159; corpo revisto pela D-PROD-162) |
| POST | `/patrimonio-abastecimentos` | `backend/src/modules/patrimonio/abastecimentoRoutes.js` | a — GUARDAS.patrimonioAbastecimentos.criar = porQualquer(novo, salvar) (confirmação transacional: baixa FIFO **exatamente** da quantidade, na unidade do Produto (L ou KG), pelo motor, origem `abastecimento_patrimonio`, Produto aceito pelo tanque, idempotente por `operation_id` com fingerprint v2, estado relido sob trava; 201/replay 200) (D-PROD-159; revista pela D-PROD-162) |
| POST | `/patrimonio-abastecimentos/:id/cancelar` | `backend/src/modules/patrimonio/abastecimentoRoutes.js` | a — GUARDAS.patrimonioAbastecimentos.cancelar = ação extra `cancelar` (estorno exato das fatias; `versao` CAS; motivo obrigatório; idempotente por `operation_id`) (D-PROD-159) |
| GET | `/patrimonio-abastecimentos-consumo` | `backend/src/modules/patrimonio/abastecimentoRoutes.js` | a — GUARDAS.patrimonioAbastecimentos.ver (consumo do bem pelo tanque cheio: km/L, L/h, km/kg ou kg/h, por intervalo; só leitura) (D-PROD-159; revista pela D-PROD-162) |
| GET | `/patrimonio-abastecimentos-opcoes/bens` | `backend/src/modules/patrimonio/abastecimentoRoutes.js` | a — GUARDAS.patrimonioAbastecimentos.ver (bens da fazenda com tanque; `uso=filtro` inclui inativos; paginado) (D-PROD-159) |
| GET | `/patrimonio-abastecimentos-opcoes/tanques` | `backend/src/modules/patrimonio/abastecimentoRoutes.js` | a — GUARDAS.patrimonioAbastecimentos.ver (tanques do bem com a leitura vigente e os Produtos aceitos, com elegibilidade; bem de outra fazenda → 404) (D-PROD-159; resposta revista pela D-PROD-162) |
| GET | `/patrimonio-abastecimentos-opcoes/produtos-filtro` | `backend/src/modules/patrimonio/abastecimentoRoutes.js` | a — GUARDAS.patrimonioAbastecimentos.ver (produtos para o filtro da lista: aceitos em tanque de bem da fazenda ou com abastecimento nela; paginado) (D-PROD-159; revista pela D-PROD-162) |
| GET | `/patrimonio-abastecimentos-opcoes/produtos-do-bem` | `backend/src/modules/patrimonio/abastecimentoRoutes.js` | a — GUARDAS.patrimonioAbastecimentos.ver (tela `pat-abastecimentos`, `visualizar`; A16, reescrita pela D-PROD-162 sobre `TanqueBemProduto`: os Produtos aceitos por tanque ativo do bem, ativos, da fazenda do bem e em L ou KG, com os tanques que os aceitam; `resumo` do conjunto inteiro com o motivo quando não há opção; só leitura, instantâneo RepeatableRead sem trava; query fechada, `cliente_id` → 400; bem inexistente, de outra fazenda ou de outro tenant → o mesmo 404; sem preço, saldo, custo ou lote) (D-PROD-160; revista pela D-PROD-162) |
| GET | `/patrimonio-abastecimentos-opcoes/locais` | `backend/src/modules/patrimonio/abastecimentoRoutes.js` | a — GUARDAS.patrimonioAbastecimentos.criar = porQualquer(novo, salvar) (locais ativos com o saldo da empresa no produto, `disponivel` + `unidade`; produto de outra fazenda → 404; `visualizar` sozinho não lista) (D-PROD-159; resposta revista pela D-PROD-162) |
| POST | `/rebanho/comandos/transferencia` | `backend/src/modules/rebanhoLedger/rebanhoLedgerRoutes.js:69` | a — porMapa('mover_lotes') |
| POST | `/referencias/sincronizar` | `backend/src/modules/referencias/referenciasRoutes.js:39` | a — GUARDAS.referencias. (D-PROD-137) O corpo só identifica a origem; valores lidos no banco, por id, em transação auditada |
| GET | `/registros-anexo` | `backend/src/modules/registrosAnexo/registroAnexoRoutes.js:31` | d — leitura autenticada, isolada por tenant (sem checagem de tela) |
| POST | `/registros-anexo` | `backend/src/modules/registrosAnexo/registroAnexoRoutes.js:37` | a — GUARDAS.anexo.criar. (D-PROD-137) Sem acesso total, só em `Lote` existente no tenant |
| DELETE | `/registros-anexo/:id` | `backend/src/modules/registrosAnexo/registroAnexoRoutes.js:43` | a — GUARDAS.anexo.excluir. (D-PROD-137) Sem acesso total, só anexo de Lote |
| GET | `/setores` | `backend/src/modules/setores/setorRoutes.js:150` | d — leitura autenticada, isolada por tenant (sem checagem de tela) |
| GET | `/setores/page` | `backend/src/modules/setores/setorRoutes.js:155` | d — leitura autenticada, isolada por tenant (sem checagem de tela) |
| POST | `/setores` | `backend/src/modules/setores/setorRoutes.js:164` | a — GUARDAS.setor.criar |
| PATCH | `/setores/:id` | `backend/src/modules/setores/setorRoutes.js:170` | a — GUARDAS.setor.editar |
| GET | `/suplementacao-eventos` | `backend/src/modules/suplementacaoEventos/suplementacaoEventoRoutes.js:35` | d — leitura autenticada, isolada por tenant (sem checagem de tela) |
| POST | `/suplementacao-eventos` | `backend/src/modules/suplementacaoEventos/suplementacaoEventoRoutes.js:41` | a — GUARDAS.suplementacaoEvento.criar |
| POST | `/suplementacao-eventos/comandos/lancamento-com-lotes` | `backend/src/modules/suplementacaoEventos/suplementacaoEventoRoutes.js:47` | a — GUARDAS.suplementacaoEvento.lancamento |
| GET | `/suplementacao-eventos/:id/elegibilidade-cancelamento` | `backend/src/modules/suplementacaoEventos/suplementacaoEventoRoutes.js:104` | a — GUARDAS.suplementacaoEvento.cancelar (mapa `cancelar_lancamentos_estoque`; D-PROD-268) |
| POST | `/suplementacao-eventos/:id/cancelamento` | `backend/src/modules/suplementacaoEventos/suplementacaoEventoRoutes.js:115` | a — GUARDAS.suplementacaoEvento.cancelar (relida na transação; D-PROD-268) |
| PATCH | `/suplementacao-eventos/:id` | `backend/src/modules/suplementacaoEventos/suplementacaoEventoRoutes.js:74` | a — GUARDAS.suplementacaoEvento.editar |
| DELETE | `/suplementacao-eventos/:id` | `backend/src/modules/suplementacaoEventos/suplementacaoEventoRoutes.js:80` | c — GUARDAS.suplementacaoEvento.excluir (só administrador real) |
| GET | `/suplementacao-lotes` | `backend/src/modules/suplementacaoLotes/suplementacaoLoteRoutes.js:44` | d — leitura autenticada, isolada por tenant (sem checagem de tela) |
| POST | `/suplementacao-lotes` | `backend/src/modules/suplementacaoLotes/suplementacaoLoteRoutes.js:50` | a — GUARDAS.suplementacaoLote.criar |
| PATCH | `/suplementacao-lotes/:id` | `backend/src/modules/suplementacaoLotes/suplementacaoLoteRoutes.js:56` | a — GUARDAS.suplementacaoLote.editar |
| DELETE | `/suplementacao-lotes/:id` | `backend/src/modules/suplementacaoLotes/suplementacaoLoteRoutes.js:62` | c — GUARDAS.suplementacaoLote.excluir (só administrador real) |
| POST | `/suplementacao-lotes/bulk` | `backend/src/modules/suplementacaoLotes/suplementacaoLoteRoutes.js:68` | a — GUARDAS.suplementacaoLote.criar |
| GET | `/tipos-tarefa` | `backend/src/modules/tiposTarefa/tipoTarefaRoutes.js:60` | d — leitura autenticada, isolada por tenant (sem checagem de tela) |
| POST | `/tipos-tarefa` | `backend/src/modules/tiposTarefa/tipoTarefaRoutes.js:65` | a — GUARDAS.tipoTarefa.criar |
| PATCH | `/tipos-tarefa/:id` | `backend/src/modules/tiposTarefa/tipoTarefaRoutes.js:71` | a — GUARDAS.tipoTarefa.editar |
| DELETE | `/tipos-tarefa/:id` | `backend/src/modules/tiposTarefa/tipoTarefaRoutes.js:77` | a — GUARDAS.tipoTarefa.excluir |
| GET | `/unidades-medida` | `backend/src/modules/unidadesMedida/unidadeMedidaRoutes.js:72` | d — leitura autenticada, isolada por tenant (sem checagem de tela) |
| GET | `/unidades-medida/page` | `backend/src/modules/unidadesMedida/unidadeMedidaRoutes.js:77` | d — leitura autenticada, isolada por tenant (sem checagem de tela) |
| POST | `/unidades-medida` | `backend/src/modules/unidadesMedida/unidadeMedidaRoutes.js:86` | a — GUARDAS.unidadeMedida.criar |
| PATCH | `/unidades-medida/:id` | `backend/src/modules/unidadesMedida/unidadeMedidaRoutes.js:92` | a — GUARDAS.unidadeMedida.editar |
| DELETE | `/unidades-medida/:id` | `backend/src/modules/unidadesMedida/unidadeMedidaRoutes.js:98` | a — GUARDAS.unidadeMedida.excluir |
| GET | `/usuarios` | `backend/src/modules/usuarios/usuarioRoutes.js:73` | d — leitura autenticada, isolada por tenant. (D-PROD-137) Projeção: administrador real vê todas; `is_admin` só as ativas, sem papel; os demais, só a própria conta |
| GET | `/usuarios/page` | `backend/src/modules/usuarios/usuarioRoutes.js:80` | c — apenasAdminTenant() (D-PROD-137) |
| POST | `/usuarios` | `backend/src/modules/usuarios/usuarioRoutes.js:89` | c — usuarioService: exigirAdminTenant |
| PATCH | `/usuarios/:id` | `backend/src/modules/usuarios/usuarioRoutes.js:95` | c — usuarioService: própria conta (senha/nome) ou exigirAdminTenant |

D-PROD-268: +4 rotas, todas classe (a), pela chave gravadora do mapa `cancelar_lancamentos_estoque` (desligada ao nascer; administrador real e `is_admin` passam): `POST /suplementacao-eventos/:id/cancelamento` e o ensaio `GET /suplementacao-eventos/:id/elegibilidade-cancelamento`; `POST /movimentacoes-estoque/:id/cancelar-transferencia` e o ensaio `GET /movimentacoes-estoque/:id/elegibilidade-cancelamento-transferencia`. Nos dois POST a chave é relida dentro da transação, antes do recibo. Cobertas em `permissoesR2Rotas.test.mjs`.

D-PROD-255: +5 rotas, todas classe (a), somente leitura: `GET /estoque/saldo`, `/estoque/movimentos`, `/estoque/movimentos/:id`, `/estoque/opcoes/produtos` e `/estoque/opcoes/locais`, pela tela nova `sup-estoque` (`visualizar`). Os GETs antigos de movimento e de camada (classe d) seguem como estão (o Mapa depende deles). A permissão de entrada e ajuste é ação extra futura da mesma tela, ainda não criada.
