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
