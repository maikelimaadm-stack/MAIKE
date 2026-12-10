# MAIKE-ACOES-CONTA — ⚡ e usuário em pop-up do sistema (D-PROD-506)

**Data:** 2026-12-10

## O que mudou
- `src/components/navigation/MenuDaTelaNoTopo.jsx`: ícone ⚡ (`bolt.fill` no iPhone) e registro do menu `acoes-da-tela`.
- `src/Layout.jsx`: o botão da conta registra o menu `conta` (nome e papel no título, versão do app desativada).
- Testes atualizados: J2a, J8a, L5, C1 e T8 passam a exigir o menu do sistema no ⚡ e na conta.

## Como chega ao iPhone
Pela atualização automática: a barra do sistema já desenha menus (D-PROD-482). Não precisa de build.

## Paridade (R14)
Mesmas linhas e ações; no site e no Android, a folha da página.

## Limite
O pop-up só pode ser visto no iPhone; aqui foi conferido pela descrição que a página manda ao sistema.
