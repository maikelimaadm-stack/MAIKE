# D-PROD-529 — o menu do usuário e a Minha conta no modelo A

**Data:** 2026-12-11 · **Tipo:** só visual · **Build novo do app:** não (atualização automática da página)

## Pedido

O proprietário não gostou do que abre ao tocar no usuário nem da organização da Minha conta. Entre três modelos, escolheu o **A**, pediu melhorias (perfil, segurança, ícones) e, ao aprovar, pediu os ícones sem cores e sem fundo colorido.

## O que mudou

| Onde | Antes | Agora |
| --- | --- | --- |
| Folha da conta (celular) | Cabeçalho com o nome (sem toque), linhas soltas, tema com ✓ no meio da folha, "Privacidade e ajuda" com Excluir conta, Sair com ícone | Linha do perfil que leva à Minha conta; Trocar empresa; **Sistema** (Configurações Gerais, Sincronização, Tema); **Ajuda** (Privacidade, Termos, Suporte); Sair no meio do último cartão; "Versão …" |
| Tema | Três linhas com ✓ dentro da folha da conta | Uma linha com o tema atual, que abre a escolha numa folha própria |
| Ícones | Só em algumas linhas | Em todas as linhas, só o desenho, no tom do texto e sem fundo; também na folha de ações (⚡) |
| Menu do computador | Lista sem grupos | Os mesmos grupos e ícones da folha |
| Minha conta | Cartões com títulos e botões | Lista em grupos: a letra grande no meio com o nome e o e-mail, Perfil e Organização com ícones (Transferir propriedade só para o dono) e as duas exclusões em vermelho num cartão só, com a explicação embaixo |

## Arquivos

- `src/components/common/FolhaDeMenu.jsx`: linha com `avatar` (perfil) e `centro` (Sair); ícones de mão e de ajuda; a pesquisa também procura no texto de baixo.
- `src/styles/ds-navegacao.css`: `is-perfil`, `is-centro`, `mk-fm__explica`, `mk-fm__form` e a linha desativada mais clara, a letra grande no meio da Minha conta e os ícones sem fundo.
- `src/Layout.jsx`: os itens da folha da conta, a folha do Tema e o menu do computador.
- `src/pages/MinhaConta.jsx`: o novo arranjo, com a mesma lógica e os mesmos `data-testid`.
- Testes: `tests/smoke/contaDoCelularD495.test.jsx` e `tests/smoke/minhaContaExcluirD512.test.jsx`.

## Fica para depois

"Alterar senha" e "Sair dos outros aparelhos" aparecem no modelo A melhorado, mas o servidor ainda não tem essas funções. Entram numa PR própria, de funcionalidade, junto com a linha "Senha e segurança" da Minha conta.
