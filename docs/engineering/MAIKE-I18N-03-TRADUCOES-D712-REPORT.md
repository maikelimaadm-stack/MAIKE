# Internacionalização, PR 3 — o app em inglês e espanhol (D-PROD-712)

**Missão:** aplicar os idiomas nas telas, sem mudar o português, o visual nem o que se grava. Só configuração: sem migração.

## O que entrou

- Cerca de 500 arquivos de tela e de regra com os textos nos catálogos: 8.607 textos, inglês e espanhol completos.
- `tn()` para frase com trecho em negrito ou ícone, e `estado.js`, o motor sem React, para as regras que o servidor testa.
- `mostrarGravado()`: situação, tipo, prioridade e categoria oficial traduzidos só ao mostrar.
- `textoEmPortugues()`: as peças que liam o rótulo do botão (permissão, voltar, vibração, topo do iPhone) seguem valendo em qualquer idioma.
- `npm run i18n:envolver` monta frase com variável, plural e `? :`.

## O que não muda

- O português na tela, as imagens de referência, o visual, as permissões e a fila de envio.
- O que se grava: continua em português fixo. Os textos automáticos do histórico, do motivo e do depósito de suplementação ficaram fora da tradução de propósito.

## Como foi conferido

- A suíte de smoke inteira em português, lendo os mesmos textos de antes: 7.539 testes em 664 arquivos, todos passando. 28 testes que leem o código-fonte passaram a ignorar o `t()`.
- `telasNosIdiomasD712`: o mesmo lançamento financeiro em português, inglês e espanhol, com o corpo do envio idêntico.
- `permissaoNosIdiomasD712`: em cada idioma, na casca de verdade, quem só vê não passa em novo, salvar, editar, excluir, importar nem exportar; quem pode passa. Os catálogos inteiros são conferidos: cada rótulo pede a mesma ação que em português. O teste achou dezesseis traduções ambíguas ("Editar" e "Edição" eram os dois "Edit"), corrigidas.
- Uma rodada da suíte com um sinal invisível em cada texto traduzido, vigiando tudo o que vira JSON ou cópia guardada: o sinal só apareceu em título para mostrar e na mensagem de erro da fila, que é do aparelho.
- `textoNoTopoD712`: carrega todos os módulos e confere que nenhum prende um texto no idioma em que foi carregado.
- `frasesD712`: as frases que as telas recortam ("Nada foi gravado.", "Buscar …") são reconhecidas nos três idiomas, a contagem da lista sai no singular e no plural certos, e o desenho do lote no mapa é o mesmo.
- `larguras.spec.mjs`: Início, Produtos, Configurações e Lançamentos em inglês e espanhol, de 320 a 1366 px, num navegador de verdade.

## Peso

| | Antes | Depois |
|---|---|---|
| Arquivo principal (gzip) | 363 kB | 372 kB |
| Inglês, só para quem escolhe (gzip) | 3 kB | 183 kB |
| Espanhol, só para quem escolhe (gzip) | 3 kB | 184 kB |

O principal cresce pelas chaves, que ficam junto do português.

## O que falta

- Revisão do inglês e do espanhol por falante nativo do campo.
- Mensagens do servidor, cartões e voz do MAK IA, páginas legais e frases já gravadas no histórico: em português.
- Campos em acre e libra, e a opção de relógio e medida em Configurações: mudam a tela, vão com o visual.
- Aparelho de verdade: nada foi aberto em Android ou iPhone.

## Plataformas

Site e Android recebem sem build. No iPhone, com build novo.

## Como desfazer

Reverter o commit. Nada gravado muda.
