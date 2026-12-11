# Exclusão de conta e de organização dentro do app — D-PROD-512

**Missão:** as lojas de aplicativos exigem que quem cria conta no app possa excluí-la no app. Mesmo código no site, no Android e no iPhone (R14).

## O que muda

- `POST /conta/excluir` `{ confirmar: "EXCLUIR" }` — qualquer usuário autenticado, sem `Permissao` nem menu, exclui a própria conta.
- `POST /conta/organizacao/excluir` `{ nome_organizacao }` — só `papel_tenant='administrador'` (relido do banco na transação); o nome digitado tem de bater com `Cliente.nome` (espaços normalizados, caixa ignorada, acento confere).
- `GET /conta/exclusao` — o que a tela precisa antes (administrador? último administrador? nome a digitar). Só informa; o servidor decide de novo em cada POST.
- Tenant e ator vêm sempre do `auth_context`. Corpo com chaves extras é recusado.

## Migration

`20261217100000_excluir_conta` — aditiva: `Usuario.excluido_em` e `Cliente.excluido_em` (`TIMESTAMP(3)` anuláveis, sem DEFAULT). Registrada em `MIGRATIONS_APROVADAS` (checksum) e `COLUNAS_EXIGIDAS` (preflight) em `scripts/deploy/`. O número da decisão fica fora do SQL de propósito.

## Apagado × anonimizado × mantido

| Tabela | O que acontece |
|---|---|
| `Usuario` | **mantida** (as FKs compostas `(cliente_id, id)` de autoria dependem dela). Anonimizada: `nome`="Usuário removido", `login`=`removido-<id>`, `senha_hash` inutilizável, `ativo=false`, `troca_senha_pendente=null`, `excluido_em`, `sessao_epoca`+1 |
| `Permissao` (a individual da conta, chave `user_email = login`) | **apagada** — preferência de menu da pessoa, não registro da fazenda |
| `OperadorProdutoMaike` | mantida, `ativo=false` (a auditoria do catálogo global a referencia) |
| `ApontamentoAtividade.usuario_nome`, `TarefaResponsavel.usuario_nome`, `ComentarioTarefa.autor_nome`, `AnexoTarefa.autor_nome`, `HistoricoLancamentoTarefa.autor_nome`, `LancamentoTarefa.responsavel` | linha e FK mantidas; só o texto do nome copiado vira "Usuário removido" (casando pelo id do autor) |
| `AuditLog` | linhas mantidas; as chaves `nome`, `login`, `user_email`, `user_nome` saem do JSON dos eventos da própria conta e da sua `Permissao`. O novo evento só tem ids, ação e data |
| `Cliente` (organização) | mantido; `ativo=false`, `excluido_em`, `sessao_epoca`+1 |
| Lançamentos pecuários, financeiros, rebanho, estoque, manejos, tudo da fazenda | **mantidos, intactos**. Nenhum `deleteMany` em dado da fazenda, nenhum `onDelete: Cascade` novo |

Telefone, e-mail, foto e convites: o `Usuario` não tem esses campos (a autenticação é nativa por `login` + senha; não há Supabase Auth nem foto de perfil no storage), então não há o que apagar fora do que está acima.

O nome "Usuário removido" aparece onde o autor é mostrado porque o nome da linha foi anonimizado; nas telas que mostram o `login` do autor (conta a pagar e abastecimento) o servidor devolve "Usuário removido" quando `excluido_em` está preenchido.

## Último administrador

Quem é o único `administrador` ativo e não excluído da organização recebe **409 `CONTA_ULTIMO_ADMINISTRADOR`**: precisa transferir a administração (suporte, via `scripts/auth/papel-tenant.mjs`; não há rota de papel, D-PROD-71) ou excluir a organização. Os administradores ativos são travados (`FOR UPDATE`) na transação, então dois administradores não se excluem ao mesmo tempo. A tela mostra a explicação e desabilita o botão; a API também bloqueia.

## Excluir a organização

Trava o `Cliente`, confere o papel e o nome, marca `excluido_em` + `ativo=false`, revoga as sessões da fazenda, anonimiza todas as contas (mesma rotina), grava auditoria. **Os dados da fazenda não são apagados.** O MAIKE Admin recusa reativar (409 `ADMIN_CLIENTE_EXCLUIDO`) e a lista/ficha mostra `excluido_em`. Idempotente.

**Expurgo físico:** passo operacional futuro, manual, decidido caso a caso — nunca automático.

## Front

Tela `MinhaConta` (`src/pages/MinhaConta.jsx`, rota `/MinhaConta`, em `config/mapa-manejo-scope.json` e `pages.config.js`; fora do menu de módulos, por isso sem permissão). Entrada: menu do usuário no topo ("Minha conta"), no site e na folha do celular/iPhone. Duas etapas (explicação → digitar EXCLUIR); administradores veem também "Excluir organização" (digitar o nome). Ao concluir faz o mesmo que "Sair" (`logout()`: sessão, caches e dados offline) e a tela de login abre com aviso.

## Testes

`backend/tests/excluirConta.test.mjs` e `tests/smoke/minhaContaExcluirD512.test.jsx`. Resultados completos no relatório da execução.

## Dono da organização

Passo 2 (backend). A organização passa a ter um **dono**: só ele a exclui e é a ele que a propriedade se transfere. O número da decisão entra em `DECISIONS.md` no passo de fechamento.

### Migration e rollback

- `backend/prisma/migrations/20261217200000_dono_organizacao/migration.sql`: `Cliente.dono_usuario_id VARCHAR(64)` anulável, sem DEFAULT, sem FK (a allowlist EXPAND só aceita FK para tabela nova), sem DML. A integridade (o dono é um `Usuario` do mesmo cliente, ativo e não excluído) é do serviço, dentro da transação.
- Rollback operacional, não executado em produção: `docs/engineering/MAIKE-DONO-ORGANIZACAO-ROLLBACK.sql`.

### Quem é o dono (backfill sem DML)

`obterDonoEfetivo(tx, clienteId)` em `backend/src/modules/conta/contaRepository.js`:

1. `dono_usuario_id`, se esse usuário é do mesmo cliente, está ativo e não foi excluído;
2. senão, o primeiro administrador ativo e não excluído, por `createdAt` do usuário, desempate por `id`;
3. quando o valor gravado difere do efetivo, grava o efetivo na própria transação (auto-cura, condicional ao valor lido). Sem administrador ativo devolve `null` e não grava.

Um pedido recusado desfaz a transação inteira, inclusive a cura; ela se firma na próxima leitura ou ação que concluir (o `GET /conta/exclusao` da tela já a faz). A organização criada pelo MAIKE Admin (`adminClientesGestaoService.criarCliente`) já nasce com `dono_usuario_id` = primeiro administrador.

### Regras

| Ação | Regra | Erro |
|---|---|---|
| Excluir a organização | só o dono; o nome digitado continua exigido; outro administrador é recusado antes de conferir o nome | 403 `CONTA_APENAS_DONO`: "Só o dono da organização pode excluí-la." |
| Excluir a própria conta | o dono não exclui; outros administradores e usuários excluem normalmente | 409 `CONTA_DONO_NAO_EXCLUI`: "Você é o dono da organização. Transfira a propriedade para outro usuário ou exclua a organização antes de excluir sua conta." |
| Último administrador | mantida (409 `CONTA_ULTIMO_ADMINISTRADOR`). O dono recebe a mensagem do dono primeiro; a do último administrador aparece quando o único administrador não é o dono | 409 |
| Transferir a propriedade | só o dono; confirma digitando o nome da organização | 403 `CONTA_APENAS_DONO`; 422 `CONTA_ORGANIZACAO_NOME_INVALIDO` |

Transferência: o destino é buscado no tenant do `auth_context`. Id inexistente, de outra organização ou de conta excluída dão o **mesmo 404** `USUARIO_NOT_FOUND` (nada revela outro tenant); destino inativo ou o próprio dono dão 400 `CONTA_DESTINO_INVALIDO`. Destino que não é administrador vira administrador (e a época das sessões dele sobe, como em toda troca de papel); o antigo dono continua administrador. Tudo numa transação, com o `Cliente` travado (`FOR UPDATE`) na mesma ordem da exclusão da organização e da exclusão da própria conta, então o dono não muda no meio de outra ação.

### Rotas

- `GET /conta/exclusao` (a que alimenta "Minha conta") agora devolve também `dono` (`{id, nome}`), `eh_dono` e `usuarios_candidatos` (`[{id, nome, papel_tenant}]`: ativos e não excluídos da organização, sem o dono; vazio para quem não é dono). `organizacao_nome` passa a ir só ao dono.
- `POST /conta/organizacao/transferir-propriedade` com `{ usuario_destino_id, nome_organizacao }`; resposta `{ transferida, dono: {id, nome}, destino_promovido_a_administrador }`.
- `POST /conta/organizacao/excluir` e `POST /conta/excluir` mantêm o contrato, com os novos erros acima.

Códigos novos em `errorCodes.js`: `CONTA_APENAS_DONO` (403), `CONTA_DONO_NAO_EXCLUI` (409), `CONTA_DESTINO_INVALIDO` (400).

### Auditoria

`transferir_propriedade` (entidade `Cliente`, `entidade_id` = cliente): `dados_anteriores.dono_usuario_id`, `dados_novos.dono_usuario_id` e `destino_promovido_a_administrador`; só ids, sem nome nem login. O ator vem do `auth_context`. As exclusões seguem gravando `excluir_conta` e `excluir_organizacao`.

### Testes

`backend/tests/donoOrganizacao.test.mjs` (17 casos) e `backend/tests/excluirConta.test.mjs` (ajustado: o único administrador é o dono; caso novo do último administrador que não é dono). Cobrem: três administradores, só o dono exclui a organização e os outros dois recebem 403 com a organização intacta; transferência (promoção, destino inativo/excluído/inexistente/de outro tenant, não-dono, nome errado, antigo dono continua administrador, auditoria); dono não exclui a própria conta e administrador não-dono exclui; regra do último administrador; backfill e auto-cura (nulo, dono desativado, dono de outro cliente, desempate por id, idempotência); criação pelo MAIKE Admin. Os lançamentos pecuários seguem cobertos pelo EC-3 de `excluirConta.test.mjs` (compra de animais, conta a pagar e ledger do rebanho intactos após a anonimização).

Execução local em PostgreSQL 17 temporário (migrations pelo `deploy:migrate`): `donoOrganizacao`, `excluirConta`, `adminClientesGestao`, `adminClientesConsulta`, `foundation`, `autorizacaoIntegradaBloqueadores` passam; `eslint backend`, `typecheck:backend`, `gate:tenancy` e `gate:sem-referencias-externas` passam. A suíte inteira fica para a CI.

### Fora deste passo

Scripts operacionais que criam cliente (`bootstrap-local`, `inicializar-tenant-maike`, seeds de ensaio) não gravam o dono: a auto-cura o define no primeiro uso. A tela "Minha conta" (usar `eh_dono`, `dono` e `usuarios_candidatos`, ocultar a exclusão da organização para quem não é dono e criar o fluxo "Transferir propriedade") é o passo seguinte.
