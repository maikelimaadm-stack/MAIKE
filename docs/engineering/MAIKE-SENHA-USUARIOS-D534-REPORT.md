# D-PROD-534 — senha: redefinir em Usuários, Alterar senha e Sair dos outros aparelhos na Minha conta

**Data:** 2026-12-11 · **Tipo:** configuração / funcional (sem mudança do visual geral) · **Build novo do app:** não (atualização automática da página) · **Migration:** não

## Pedido

"a redefinição de senhas não está lá em usuários". Antes, na Minha conta: "Alterar senha" e "Sair dos outros aparelhos" (do modelo A melhorado, que a D-PROD-529 deixou para uma PR de funcionalidade).

## O que já existia

- `PATCH /usuarios/:id` aceitava `nova_senha` do administrador para outra conta (e da própria conta com `senha_atual`) e encerrava as sessões da conta. Na tela, isso estava escondido no campo "Nova senha (opcional)" da edição da conta, sem confirmação e sem ação própria.
- Sessões por época (D-PROD-143): `revogarSessoesUsuario` derruba TODAS as sessões da conta, inclusive a que fez o pedido. Não havia como encerrar só as outras.
- `gerarSenhaHash`, `senhaConfereComHash`, `exigirAdminTenant`, `registrarEvento` e o limite estrito de taxa da troca de senha inicial.

## O que mudou

| Onde | Agora |
| --- | --- |
| Usuários | Com outra conta aberta, "Mais opções" › **Redefinir senha**: a senha nova duas vezes, confirma, e a conta é desconectada em todos os aparelhos. Na própria conta o item não aparece. |
| Minha conta | Grupo **Senha e segurança**, depois do Perfil: **Alterar senha** (atual + nova duas vezes) e **Sair dos outros aparelhos** (com confirmação). Este aparelho continua conectado. |
| Servidor | `POST /usuarios/:id/redefinir-senha` (só o administrador ativo, mesma organização, AuditLog); `POST /auth/alterar-senha`; `POST /auth/sair-outros-aparelhos`. As duas da Minha conta avançam a época com CAS e devolvem o token novo deste aparelho. |

### Regras do servidor

- Tenant e ator sempre do token; o corpo só tem as senhas (e o `lembrar`, que só diz a validade do token novo). Campo a mais = 400.
- Redefinir: 403 `TENANT_ADMIN_REQUIRED` antes de olhar o id; outra organização, id inexistente ou conta excluída = 404; a própria conta = 400 (`reason: propria_conta`); senha de 8 a 512 caracteres e confirmação igual.
- Alterar senha: senha atual errada = 403 `USUARIO_SENHA_ATUAL_INVALIDA`; nova igual à atual ou confirmação diferente = 400; limite estrito de taxa (10 por minuto).
- Época: só anda se ainda é a do token que pediu e a conta está ativa; senão 401 e nenhum token novo. A época do cliente vai igual no token novo, então uma suspensão da organização continua derrubando tudo.
- AuditLog na mesma transação: `senha_redefinida` / `senha_alterada` / `outras_sessoes_revogadas`, com a `origem`. Senha e hash nunca entram na resposta nem na auditoria.

## Arquivos

- Servidor: `backend/src/modules/auth/senhaContaService.js` (novo), `backend/src/modules/auth/authRoutes.js`, `backend/src/modules/usuarios/usuarioRoutes.js`, `backend/src/shared/auth/sessaoEpoca.js` (`avancarEpocaDaSessaoAtual`), `backend/src/shared/http/segurancaHttp.js`.
- App: `src/components/usuarios/DialogoNovaSenha.jsx` (novo), `src/pages/Usuarios.jsx`, `src/pages/MinhaConta.jsx`, `src/apis/usuarios/*`, `src/apis/session/*`, `src/services/sessionService.js`, `src/services/usuarioAdminService.js`.
- Testes: `backend/tests/senhaUsuariosD534.test.mjs` (novo), `tests/smoke/senhaSegurancaD534.test.jsx` (novo), `tests/smoke/senhaSegurancaSessaoD534.test.js` (novo), `tests/smoke/minhaContaExcluirD512.test.jsx` (a ordem dos grupos ganhou "Senha e segurança").

## Testes e gates

- Backend: `senhaUsuariosD534.test.mjs` 11/11; os afetados (`usuariosAutorizacaoTenant`, `usuarioAdminNativo`, `authRenovarSessao`, `sessaoTenantRevogacaoS04P1`, `trocaSenhaInicialS04P2`, `sessaoTenantRevalidada`, `excluirConta`, `donoOrganizacao`, `segurancaHttp`, `usuariosPaginacaoScale`, `authContextoPapel`) verdes.
- Smoke: os dois arquivos novos (12 casos) e os de usuários, conta, sessão e senha verdes.
- Gates: `gate:sem-referencias-externas`, `gate:css-repetido` (9, limite 9), eslint nos arquivos mexidos e `verify-all --pular=test:backend,test:smoke`.

## Ajustes depois da primeira versão (padrão seguro)

- A senha do dono só o dono muda: administrador que não é o dono recebe 403 `CONTA_APENAS_DONO` na redefinição e no `PATCH` com `nova_senha`.
- A senha definida pelo administrador é provisória: `troca_senha_pendente = true`, e no próximo acesso a pessoa escolhe a dela. Sem migration.
- Testes novos: `senhaUsuariosD534.test.mjs` DN-01 a DN-05; `sessaoTenantRevogacaoS04P1` SP-07 ajustado para a senha provisória.
