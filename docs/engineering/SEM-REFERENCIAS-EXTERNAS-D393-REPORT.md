# Relatório — Sem referências externas (D-PROD-393)

**Data:** 2026-11-30 · **Branch:** `claude/sem-referencias-externas` · **Migration:** nenhuma

## Pedido

O proprietário pediu para conferir se o código tinha o nome da empresa usada como referência. Depois pediu: "não deixei
nome nenhum de outro aplicativo, coloque isso na regra, sem referências externas".

## O que mudou

### Regra
- **R13** em `CLAUDE.md`: nenhum nome de outro aplicativo, sistema ou empresa de software em código, testes, scripts,
  documentos, nomes de arquivo, commits ou PRs. Para uma referência: "app de referência", sem nome e sem endereço.
- **D27** em `docs/constitution/07-DO-NOT-DO.md` e **A16** em `docs/constitution/08-REGRAS-DE-IA.md`, como nota que
  vale com a aprovação do proprietário no merge (`00-CONSTITUICAO.md` §4). A A16 também lembra que, ao estudar uma
  referência, nada dela é copiado nem guardado no repositório.
- **Ficam fora:** fontes técnicas e científicas (a pesquisa pública de pastagens) e as ferramentas que o MAIKE usa por
  dentro (mapa, banco, hospedagem, bibliotecas).

### Gate `gate:sem-referencias-externas`
- Varre os arquivos versionados e os novos ainda não ignorados (a mesma lista do `gate:no-secrets`), o conteúdo e o
  nome de cada arquivo. Ficam fora binários, `node_modules`, `dist` e `package-lock.json`.
- A lista de nomes fica **só como sha256** do nome normalizado (minúsculas, sem acento, palavras juntas). O gate não
  carrega os nomes, e a saída mostra só `arquivo:linha`.
- Confere cada palavra, cada pedaço de camelCase e cada par de palavras vizinhas. Assim acha o nome em maiúsculas, com
  acento, dentro de um endereço, em camelCase ou separado em duas palavras.
- Roda no `verify:all` (logo depois do `no-secrets`) e no `verify:docs-fast` da CI, porque a documentação é onde o nome
  mais entra.
- Para incluir um nome: `printf %s nomenormalizado | sha256sum` e a linha em `NOMES_PROIBIDOS_SHA256`.
- Teste: `scripts/tests/gates/sem-referencias-externas.test.mjs`, só com nomes inventados.

### Limpeza
- **Código e testes (24 arquivos):** só comentários e cabeçalhos de teste. Nenhum comportamento muda. Onde a frase
  dizia "como no <nome>", ela agora descreve só o que o MAIKE faz.
- **Documentos:** "app de referência", "outro app de pecuária" ou "outro sistema de referência" no lugar dos nomes.
  Os endereços das páginas desses aplicativos saíram das listas de fontes, e as fontes técnicas ficaram.
- O relatório da sincronização leve passou a [`SINCRONIA-LEVE-D380-REPORT.md`](./SINCRONIA-LEVE-D380-REPORT.md).
- Saíram os nomes de 8 aplicativos e empresas de software. A lista do gate tem mais alguns, por precaução.

## Fora do alcance
- Mensagens de commits antigos: a história do Git não é reescrita.
- PRs abertas de outras missões: entram limpas quando atualizarem com a `main`, e o gate acusa se não estiverem.

## Conferência
- `npm run gate:sem-referencias-externas`: passa nesta branch. Na branch de uma PR aberta, ainda sem esta limpeza, ele
  apontou os nomes linha a linha (prova de que acha).
- `npm run test:gates`, `gate:governance-paths`, `gate:product-scope`, `gate:no-secrets` e o lint: ver o PR.
