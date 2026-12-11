# MAIKE G4 — integração local do piloto

Status: **PARCIAL para a missão G4-01; piloto integrado ao frontend real**.
Branch: `codex/maike-ds-g4-01-preview`.
Base: `3dc725acc6201ec00a38df62da053b0a8f4a9e6b`.
PR: nenhuma. Branch exclusiva para prévia solicitada pelo usuário; sem merge ou alteração da produção.

## Alterações efetivas

- `src/main.jsx` inicializa a interação compartilhada e remove listeners/animações no teardown do HMR.
- `src/config/runtimeConfig.js` resolve o perfil por bridge real, com fallback web; sem user-agent.
- `src/lib/designSystem/interacoesAdaptativas.js` responde a ponteiro e teclado, lendo tokens canônicos;
  não produz ações nem altera estado de domínio. A função é idempotente por documento.
- `src/styles/ds-tokens.css`: parâmetros de duração, deslocamento, curva e tolerância de arrasto. Nenhuma
  mudança de cor, dimensão, rótulo, ordem, fluxo ou posição em repouso.
- `Button`, `PillBtn`, `IconBtn`, `B1Switch`, `ChaveDoSistema`: adesão sem mudança de assinatura, ref ou callback.
- `tests/smoke/interacoesAdaptativasG4.test.jsx`: contratos de ação única, disabled/read-only/busy, teclado,
  cancelamento, scroll/arrasto, Reduce Motion, teardown, animação ausente/falha e host não confirmado.

O feedback adicional usa `translate`, sem acumular uma segunda escala sobre o `scale` do G3. As folhas CSS
legadas e as diferenças responsivas permanecem. A centralização completa e a remoção de especificidade legada
não foram realizadas nesta fatia. Não há nova dependência.

## Prévia no aplicativo

A prévia remota usa o projeto MAIKE na Vercel, o entrypoint padrão, autenticação e backend existentes.
O harness local `preview-g4/` foi usado somente nas verificações de componentes com fixtures e não integra esta branch.
A prévia não executa migrations nem altera as configurações globais do projeto. Acesso segue o login normal do sistema.

## Evidência

- Build do frontend: PASS, exit 0, antes/depois; aviso já existente de chunks grandes.
- Lint dos arquivos alterados: PASS, exit 0.
- Tipos: PASS, exit 0; 258 diagnósticos preexistentes antes/depois; nenhuma alteração do baseline de dívida.
- 136 testes direcionados: PASS; 24 novos contratos e testes existentes de temas, tokens, Empresas e overlays.
- Gate de paridade: PASS; nenhuma nova exceção ou branch de plataforma em telas.
- Source closure/imports: PASS; 908 arquivos alcançáveis e nenhum import quebrado.
- 15 verificações no Chromium nas telas reais: PASS; posição de Salvar/campos em repouso, seleção, validação,
  gravação em fixture, tema e responsividade. Nenhuma requisição de produção ou erro JavaScript.
- `git diff --check`: PASS.

Logs e capturas estão em `/workspace/artifacts/maike-g4-real/`. A captura G3 da etapa anterior era reconstrução;
as capturas `sistema-real-*` e `*-formulario-real` desta etapa são renderizações de componentes reais.

`verify:all` foi executado, mas não pode ser declarado aprovado: o checkout é parcial e não inclui backend/apps
nem todas as autoridades/documentos. Foram observadas falhas nas provas de migrations e `TS18003` em
`typecheck:backend` por ausência de `backend/src`, além de recusa de `test:backend` sem `DATABASE_URL`. Esses
arquivos e o banco não foram modificados para contornar os gates. A tentativa foi interrompida durante a suíte ampla depois dessas falhas confirmadas; não houve aprovação
da cadeia nem conclusão de todos os smoke tests. A saída parcial consta em `verify-all-integrado.log`;
as etapas bloqueadas e as não concluídas não equivalem a PASS.

## Plataformas e limites

| Plataforma | Entrega | Validação |
|---|---|---|
| Web | Controlador no ponto de composição e componentes reais | Chromium, testes e build |
| iOS | Perfil de motion web, bridge/controles existentes preservados | **iOS NATIVO NÃO VALIDADO** |
| Android | Perfil de motion web, integração existente preservada | Sem build/aparelho Android |
| Windows | Perfil apenas na prévia; browser continua web | Sem host WinUI/WebView2 |

Não há controles Swift novos, hápticos adicionais, troca de renderer nativo ou certificação multiplataforma.

## Continuidade

Antes de qualquer merge: obter checkout completo e banco descartável, concluir `verify:all`, validar o piloto em
iOS/Android e aprovar o comportamento. Depois: centralizar seleção/campos, overlays/navegação e listas/tabelas em
fatias separadas. Nenhuma diferença de aparência em repouso foi proposta para aprovação nesta integração.

Nenhuma mudança de APIs, autenticação, dados, migrations, permissões, cálculos ou geografia do mapa.
