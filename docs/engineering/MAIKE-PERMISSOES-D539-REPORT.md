# MAIKE-PERMISSOES — ficha de permissões só com a lista lida, Configurações sem "Acesso restrito" piscando e empresa guardada que sumiu (D-PROD-539)

**Data:** 2026-12-11 · **Decisão:** D-PROD-539 · **Tipo:** configuração (lógica e textos; nada de layout ou CSS) · **Build novo do app:** não precisa

## O que mudou

| Onde | Antes | Agora |
|---|---|---|
| `src/pages/Permissoes.jsx` | a lista de permissões caía em `[]` carregando ou com erro: a ficha abria tudo bloqueado e "Salvar" mandava criar uma permissão nova | Novo, abrir a linha, Salvar e Remover esperam a lista lida (`status === "success"`); carregando, a tabela mostra "Carregando…"; com erro, a mensagem com "Tentar novamente" (o mesmo bloco do erro de usuários) |
| `src/pages/Permissoes.jsx` | dica da barra citava o provedor antigo | "Permissões de menu e telas (por email)." |
| `src/pages/ConfiguracoesGerais.jsx` | o administrador via "Acesso restrito" enquanto o usuário carregava; lia a lista de permissões sem usar | "Carregando…" até o usuário chegar; consulta de permissões removida |
| `src/pages/ConfiguracoesGerais.jsx` | mandava cadastrar ícone do tipo Lote com categoria MISTO (o tipo saiu na D-PROD-191) | diz que o MISTO sai pronto do sistema, pelo sexo e pela faixa de idade da Categoria de Manejo |
| `src/Layout.jsx` | empresa guardada que sumiu da lista (excluída, ou id gravado sem internet) nunca era trocada | com internet e a lista lida do servidor (não vazia), a guardada que não está nela vira a primeira da lista; sem internet fica como está |

## Backend

Não muda. A `Permissao` tem `@@unique([cliente_id, user_email])` (`backend/prisma/schema.prisma`, índice `Permissao_cliente_id_user_email_key` na migration `20261027230000_p54_base44_exit_movimentacao`): uma segunda permissão para o mesmo usuário é recusada pelo banco. O problema era só a tela, que pedia a criação e mostrava erro.

## Testes

- Novos: `tests/smoke/permissoesListaCarregadaD539.test.jsx` (carregando, erro com Tentar novamente, Salvar com a permissão existente) e `tests/smoke/configuracoesEmpresaGuardadaD539.test.jsx` (Carregando… em Configurações, empresa guardada que sumiu, que está na lista e sem internet). Falham no código antigo.
- `npx vitest run` com os 128 arquivos que tocam estas telas e o Layout: 1533 testes passaram.
- `npx eslint` nos arquivos mudados: sem erro. `gate:base44`, `gate:sem-referencias-externas` e `gate:paridade-app-site`: passaram.
