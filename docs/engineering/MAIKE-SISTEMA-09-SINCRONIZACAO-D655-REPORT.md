# Sistema, etapa 9 — sincronização (D-PROD-655)

**Missão:** nona etapa do plano de organização do sistema. Sem migração e sem CSS novo.

## O que mudou

- `src/lib/offline/estadoDaSincronizacao.js`: um estado só, por urgência (sessão vencida, sem internet, enviando, conflito, erro, aguardando, tudo enviado, conectado).
- Configurações > Sincronização: a linha mostra o estado e a quantidade.
- "Apagar cópias do aparelho" (`src/lib/offline/apagarCopiasDoAparelho.js`): respostas guardadas, cópia do mapa da conta e da empresa ativa (`esquecerCacheDaEmpresa`, novo em `mapaCacheService.js`) e leituras em memória. A fila de envio e os rascunhos não são tocados.
- Regras: só com internet e com as duas filas vazias; sempre pede confirmação.

## Fora desta etapa

- Mostrar o estado no selo de sincronização do topo (peça visual, com o Antigravity).
- Unir as duas filas físicas (`entity_queue`): plano próprio.

## Arquivos

- Novos: `src/lib/offline/estadoDaSincronizacao.js`, `src/lib/offline/apagarCopiasDoAparelho.js`, `tests/smoke/sincronizacaoD655.test.js`.
- Alterados: `src/lib/configuracoes/categorias.js`, `src/pages/Configuracoes.jsx`, `src/services/mapaCacheService.js`, `tests/smoke/configuracoesD650.test.jsx`.
