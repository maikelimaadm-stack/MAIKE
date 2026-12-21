# Sistema, etapa 3 — central de configurações (D-PROD-649)

**Missão:** terceira etapa do plano de organização do sistema. Só configuração: sem migração, sem CSS.

## O que mudou

- Tela nova **Configurações** (`src/pages/Configuracoes.jsx`), aberta pela linha "Configurações" do menu da conta, com cinco categorias tiradas do registro `src/lib/configuracoes/categorias.js`: Conta, Aparência, Sincronização e offline, Fazenda (administrador) e Ajuda e suporte.
- Cada linha reaproveita o que já existe: Minha conta, tema, sincronização, Configurações Gerais, cadastro da Empresa, páginas públicas e versão.
- `?categoria=<id>` abre direto na categoria.

## Arquivos

- Novos: `src/pages/Configuracoes.jsx`, `src/lib/configuracoes/categorias.js`, `tests/smoke/configuracoesD649.test.jsx`.
- Alterados: `src/lib/conta/menuDaConta.js` (linha "Configurações"), `src/components/navigation/MenuDaContaSuspenso.jsx`, `src/Layout.jsx` (título e navegação), `src/pages.config.js`, `config/mapa-manejo-scope.json`, `tests/smoke/menuDaContaD648.test.js`, `tests/smoke/menuLateralContaD564.test.jsx`.

## Fora desta etapa

Preferências novas (etapa 4), administração unificada (etapa 5), ajuda dentro do app (etapa 6).
