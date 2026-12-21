# Sistema, etapa 1 — contexto seguro (D-PROD-646)

**Missão:** primeira etapa do plano de organização do sistema (navegação, configurações, preferências, responsividade). Só configuração: sem migração, sem CSS, sem visual novo.

## Origem

Auditoria somente leitura do repositório (commit `8ee3cba`), entregue ao proprietário em 21/12/2026. Das conclusões, as que podem fazer um lançamento cair na fazenda errada ou tirar a organização do dono foram para esta etapa.

## O que mudou

| Item | Antes | Agora |
|---|---|---|
| Troca de empresa | só gravava a escolha | uma função: pergunta com registro em edição, fecha o registro aberto, tira da memória as leituras da empresa anterior, avisa a fila |
| Troca em outra aba | trocava calada | troca e avisa |
| Leitura da empresa ativa | 11 leituras diretas, sem conferir a organização | uma porta (`empresaSelecionada.js`); formulários prendem a empresa de quando abriram |
| Desativar o dono | outro administrador conseguia | 403 `CONTA_APENAS_DONO` |
| Textos | aviso da folha prometia limpar a seleção; frase contraditória em Configurações Gerais; fuso citando D-PROD-124 | corrigidos |

## Arquivos

- Novos: `src/lib/empresa/empresaSelecionada.js`, `src/lib/empresa/trocarEmpresa.js`, `src/hooks/useEmpresaAtiva.js`, `src/hooks/useEmpresaDoFormulario.js`, `tests/smoke/contextoSeguroD646.test.js`.
- Alterados: `src/Layout.jsx` (só a troca de empresa, o ouvinte de outra aba e o texto da folha), `src/hooks/useEmpresaSelecionadaId.js`, 9 componentes com leitura direta, `src/components/lotes/hojeDaFazenda.js`, `src/lib/offline/offlineEntityRuntime.js`, `motorDeSincronizacao.js` (comentário), `ConfiguracoesGerais.jsx`, `Empresa.jsx`, `FormularioEmpresa.jsx` (comentário), `backend/src/modules/auth/senhaContaService.js`, `backend/src/modules/usuarios/usuarioService.js`, `backend/tests/senhaUsuariosD534.test.mjs`.

## Fora desta etapa

Menu da conta único (etapa 2), central de configurações (etapa 3), preferências (etapa 4), administração (etapa 5), ajuda (etapa 6), base responsiva (etapa 7).

## Verificação

`npm run verify:all` e os testes de backend no CI.
