# Sistema, etapa 7 — base responsiva (D-PROD-654)

**Missão:** sétima etapa do plano de organização do sistema. Sem migração e sem CSS novo.

## O que mudou

- `src/lib/tela/faixas.js`: celular até 767 px, tablet de 768 a 1023 px, computador a partir de 1024 px; toque como pergunta separada.
- `data-faixa` no `<html>` (contrato para o Design System).
- Tela de Módulos do celular: some em 768 px como o resto da casca e fecha ao alargar a janela ou girar o tablet.
- Voltar do Android no tablet e no computador: anda no histórico.

## Próximos passos (fora desta etapa)

- Peças do Base1 em 639 px: migrar uma a uma para a faixa do celular, com teste de renderização em 640, 768, 820, 1024 e 1180 px.
- ~~Formulários que remontam ao cruzar 1023/1024 px~~: resolvido na D-PROD-656 (`useLayoutFixo`).
- Alvos de toque do tablet (valores do Design System).

## Arquivos

- Novos: `src/lib/tela/faixas.js`, `tests/smoke/faixasDeTelaD654.test.js`.
- Alterados: `src/lib/preferencias/contratos.js`, `src/Layout.jsx`, `src/components/navigation/MobileModulesView.jsx`, `tests/smoke/contratosAparenciaD651.test.js`.
