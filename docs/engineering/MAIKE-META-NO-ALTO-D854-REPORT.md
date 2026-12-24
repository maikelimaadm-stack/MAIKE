# Meta nos indicadores que já vêm prontos (D-PROD-854)

**Branch:** `claude/meta-nos-indicadores`. **Migração:** nenhuma.

## Antes e depois

- **Antes:** só o indicador criado pela pessoa tinha meta. **Depois:** cada indicador do alto do relatório pode ter a sua, com "não passar de" ou "chegar a".
- **Antes:** o aplicativo instalado, mais antigo que o servidor, não abria o relatório ou a automação com uma parte nova. **Depois:** abre e guarda; o servidor confere.

## O que mudou no código

| Parte | Arquivos |
|---|---|
| A definição | `compartilhado/plataforma/relatorios/{definicao,indicador,alteracoes,construtor}.js` (`metas`) |
| A conta | `backend/src/plataforma/indicadores/calcularIndicadores.js` (`objetivos`), `relatorios/gerar.js` |
| A tela | `EtapasDoRelatorio.jsx` ("+ Meta"), `PecasDoRelatorio.jsx` (cartão), `useMesa*.js` e `AbaVer.jsx` (`daTela`) |

## Como foi conferido

Com PostgreSQL de verdade: a meta vale no relatório, some com outro recorte, e a forma errada é recusada. Na tela: pôr, mudar e tirar.

**Reversão:** reverter o commit. O relatório guardado com `metas` deixaria de abrir até a chave sair dele.
