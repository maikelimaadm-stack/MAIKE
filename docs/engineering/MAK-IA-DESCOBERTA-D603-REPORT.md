# MAK IA — Descoberta do sistema: relatório da primeira entrega (D-PROD-603)

**Data:** 2026-12-17 · **Base:** `main` em `44d3f17` (inclui #697 e #698) · **Decisão:** D-PROD-603

## O que entrou

Uma descoberta do sistema que lê as fontes canônicas (registro de rotas real do app, catálogo, central de eventos,
entidades do Prisma, telas de permissão e páginas do escopo) num processo isolado, sem banco e sem chamar nenhum
handler, e gera um inventário determinístico com cobertura por domínio, divergências catálogo × registro e
contratos publicados. Ela **não dá direito de execução a nada**: o que o chat pode fazer continua vindo só do
catálogo e das listas do chat, e o gate reprova qualquer arquivo do app que importe a descoberta.

- Comando local: `npm run descoberta:sistema` → `.descoberta/inventario.json`, `resumo.md`, `contratos.json`
  (fora do git; `-- --comparar=<inventário anterior>` compara revisões; `-- --atualizar-base` regrava a base).
- Gate: `npm run gate:descoberta-sistema`, no `verify:all` logo depois do `prisma:generate`.

## Totais reais (código, revisão `44d3f17` + esta entrega)

| Item | Total |
|---|---|
| Rotas no registro (sem HEAD/OPTIONS) | 455 |
| — negócio / técnica / administrativa / interna / pública | 377 / 31 / 39 / 6 / 2 |
| Operações de rota (tipos de comando contados um a um) | 458 (2 rotas com tipos: manejo do rebanho 3, baixa do rebanho 2) |
| Operações no catálogo (6 declarações) | 67, das quais 65 executáveis pelo chat (as 2 prévias rodam dentro da confirmação) |
| Eventos declarados | 8 (todos na central) |
| Entidades (Prisma) · telas de permissão · páginas | 121 · 32 · 35 |
| Divergências catálogo × registro | 0 |
| Regressões de contrato publicado | 0 |
| Cobertura de negócio (operações documentadas / total) | 56 / 352 (16%) |
| Lacunas (negócio sem contrato, só para engenharia) | 296 |
| Excluídas da conta | 78 rotas por classe + 28 só de administrador sem contrato |
| Incertezas | 38 guardas próprias sem nome, 2 corpos em duas formas sem discriminador, 1 prévia inferida pelo caminho |

Cobertura por domínio (documentadas/total): estoque 25/75, financeiro 9/35, patrimônio 7/18, mak_ia 4/11,
mapa 8/77, rebanho 2/50, atividades 1/59, conta e acesso 0/19, catálogo global 0/5, anexos 0/3. Operações
publicadas com lacuna de evento, prévia (só confirmação) ou recibo estão no `resumo.md`. POP não é verificável no
código (mora no conhecimento da empresa).

A missão citava 67 operações em 6 declarações e 8 eventos no `21164cc`; o recálculo confere.

## Arquivos

- Novos: `backend/src/descobertaSistema/{classificacao,coletaFontes,inventario,comparacao,verificacoes,resumo}.js`,
  `scripts/dev/descoberta-sistema.mjs`, `scripts/gates/gate-descoberta-sistema.mjs`,
  `config/descoberta-contratos-publicados.json` (gerado), `scripts/tests/gates/descoberta-sistema.test.mjs`,
  `backend/tests/descobertaSistema.test.mjs`, este relatório.
- Alterados: `backend/src/app.js` (opção `aoRegistrarRota`, só instala o gancho quando passada),
  `package.json` (2 scripts), `scripts/gates/verify-all.mjs` (1 etapa), `.gitignore` (`/.descoberta/`),
  `docs/engineering/GATE-REGISTRY.md`, `docs/engineering/DECISIONS.md`.
- Não tocados: configuração do chat, catálogo, rotas, banco, migrações, iOS, deploy, permissões. Nenhum arquivo da
  Fatia A (máquinas do serviço), da PR #698 (mapa no celular, já na `main`) ou da esfera/voz do MAK IA.

## Testes de aceite

- **A** (`backend/tests/descobertaSistema.test.mjs`): um módulo fictício registrado só no teste aparece no
  inventário com os dois tipos do comando, como lacuna e não executável; publicado num catálogo fictício fica
  documentado e continua não executável; listas e ferramentas do chat iguais.
- **B** (`scripts/tests/gates/descoberta-sistema.test.mjs`): rota removida, obrigatório novo, permissão trocada
  (na rota e no catálogo), escrita registrada como leitura, dois tipos sem discriminador e tipo retirado — cada um
  detectado, com os tipos preservados.
- **C**: 7 perfis (inativo, sem linha, só ver estoque, estoque completo, mapa sem gravar, concessão `is_admin`,
  administrador) leem e lançam o mesmo conjunto antes e depois; rota administrativa, do agendador ou só de
  administrador nunca vira candidata nem executável; o recorte sem acesso é vazio.
- **D**: duas coletas na mesma revisão dão o mesmo JSON (no teste e no gate, em processos separados); o artefato
  passa pelo verificador de credencial, e-mail, CPF/CNPJ, token, endereço de banco e segredo do processo.
- **E**: este relatório.

Verificação: local, `test:gates` (1.283 testes), `typecheck:backend`, `lint`, `gate:no-secrets`,
`gate:governance-paths`, `gate:sem-referencias-externas`, `gate:import-integrity`, `gate:source-closure` e o gate
novo; na CI, `verify:full` (estático, backend em 4 partes, smoke em 2). **Código e teste executados; não há
implantação** (é ferramenta de engenharia).

**Falhas anteriores, nesta entrega:** (1) `gate:no-secrets` reprovou o teste por um token de exemplo literal; o
token passou a ser montado em tempo de execução. (2) Na CI, `backend/tests/p2002SemAlvo.test.mjs` (inventário de
quem lê `meta` do erro do Prisma) reprovou o `import.meta.url` da coleta; a raiz do repositório passou a ser achada
a partir da pasta atual. Nenhuma falha herdada da `main` foi vista nos testes que a CI rodou.

## O que não sai sozinho do código, e a menor anotação

1. **38 rotas com guarda própria sem nome** (36 anônimas, `pontoReferenciaEditar`, `pontoReferenciaExcluir`): a
   permissão não é legível pelo registro. Menor anotação: dar nome a essas guardas em `GUARDAS`.
2. **2 corpos em duas formas** (`/movimentacoes-estoque/comandos/saida-suplementacao` e `.../transferencia-locais`):
   sem campo que diga a forma. Menor anotação: um `tipo` em lista fechada no corpo, ou `corpo_fixo` no catálogo.
3. **Domínio**: pasta do módulo → domínio é anotado em `classificacao.js` (uma linha por pasta nova; sem ela, o
   relatório mostra a pasta como incerteza, sem reprovar).
4. **Respostas**: quase nenhuma rota declara schema de resposta, então "saídas conhecidas" vêm do recibo do
   catálogo. Menor anotação: `schema.response` nas rotas que a IA lê.

## Riscos que ficam

- A classe por prefixo de url (`classificacao.js`) precisa de uma linha quando surgir área técnica nova; até lá, ela
  aparece como negócio e infla a lacuna (não reprova).
- A base de contratos é regravada à mão com `--atualizar-base`; a revisão da PR é o controle.
- O gate monta o app duas vezes (cerca de 5 s) e precisa do cliente do Prisma gerado.

## Como reverter

Reverter a PR. Nada de banco, rota ou tela depende disto; a opção `aoRegistrarRota` some junto e o app volta ao
comportamento anterior.

## Próxima fatia

Item 1 da arquitetura alvo, **conhecimento do produto**: transformar o inventário em conhecimento consultável
**filtrado por direitos** (a IA responde "o que o sistema faz" só com o que o perfil pode ver, via
`recortePorDireitos`), e nomear as 38 guardas para que a permissão das rotas fique legível.
