# Sistema, etapas 8 e 10 (D-PROD-680)

**Missão:** últimas etapas do plano de organização do sistema. Sem mudança de tela e sem migração.

## Etapa 8 — componentes adaptativos

| Item do plano | Situação |
|---|---|
| Menu único | Na main: menu da conta (D-PROD-649) e menu lateral novo |
| Seletores e janelas por faixa | Na main: escolhem por `CONSULTAS_DE_TELA` e ficam na apresentação em que abriram (D-PROD-656) |
| Colunas com prioridade | Não entra: cada lista já escolhe as colunas visíveis, e o `larguras.spec` reprova rolagem lateral |
| Peças de 639 para 767 px | Frente Visual (muda o desenho) |

## Etapa 10 — testes integrados

| Item do plano | Onde |
|---|---|
| Renderização por largura | `tests/visual/larguras.spec.mjs` (17 tamanhos, D-PROD-693) |
| Girar com o formulário aberto | `girarTabletD656` e `larguras.spec` |
| Permissões por papel | `sistemaIntegradoD680` (matriz) e `permissoesPontaAPonta` (shell) |
| Dono protegido no servidor | teste DN-02b do backend |
| Offline | `sistemaIntegradoD680`, `sincronizacaoD655` |
| Toque no tablet | `larguras.spec` (D-PROD-725) |

## Arquivos

- Novos: `tests/smoke/sistemaIntegradoD680.test.js`, este relatório.
