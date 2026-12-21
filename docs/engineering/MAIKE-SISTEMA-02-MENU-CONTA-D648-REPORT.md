# Sistema, etapa 2 — menu da conta único (D-PROD-648)

**Missão:** segunda etapa do plano de organização do sistema. Só configuração: sem migração, sem CSS.

## O que mudou

| Item | Antes | Agora |
|---|---|---|
| Menu da conta | duas listas à mão no `Layout` (celular e computador), já diferentes | um descritor (`src/lib/conta/menuDaConta.js`) para celular, iPhone e computador |
| Menu do computador | JSX à mão no `Layout` | `MenuDaContaSuspenso`, desenhado do descritor, com as mesmas peças e testids |
| Versão no site | não aparecia | "Versão" + commit publicado |
| Código morto | `usePublishMenuDaTela`, `usePublishBuscaDaTela`, `getEmpresaSelecionada` | retirado |

## Arquivos

- Novos: `src/lib/conta/menuDaConta.js`, `src/components/navigation/MenuDaContaSuspenso.jsx`, `tests/smoke/menuDaContaD648.test.js`.
- Alterados: `src/Layout.jsx` (origem dos itens do menu e rodapé da versão), `src/lib/app/atualizacaoAutomatica.js`, `src/lib/mobileShellContext.jsx`, `tests/smoke/janelasDoCelularD495.test.jsx`.

## Fora desta etapa

Lugar único do seletor de empresa (decisão do proprietário), entrada de Administração (etapa 5), central de configurações (etapa 3).

## Verificação

`npm run verify:all` e o CI.
