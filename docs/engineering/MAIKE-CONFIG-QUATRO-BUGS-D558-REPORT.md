# Configuração: quatro bugs da revisão tela por tela (D-PROD-558)

**Data:** 2026-12-11 · **Branch:** claude/cfg-quatro-bugs · **Tipo:** configuração (sem visual, sem banco)

Origem: a revisão tela por tela (pedido do proprietário) achou quatro bugs de comportamento que não eram visuais. Eles ficaram fora da PR visual (D-PROD-555) pela regra de não misturar configuração e visual.

## O que mudou

1. **Símbolo da condição no filtro rápido** (`src/components/cadastro/base1/FiltrosRapidos.jsx`). As chaves do `SIMBOLO_OP` eram `comeca/termina/maior/maiorIg/menor/menorIg`, mas os operadores da lógica são `com/ter/mai/maie/men/mene` (`cadastroColunaFiltroLogic.js`). Por isso o botão mostrava "•" em "Começa com", "Maior que" e afins. Agora as chaves batem, e foram tirados `opPadrao` (sem uso) e as chaves que nenhum operador usa.
2. **Número da linha nova** (`src/components/mapa/FormularioLinha.jsx`). O aparelho lia as linhas de **todas** as empresas para calcular `max + 1`, um número que o servidor nem usa: `linhaGeograficaService.criarComId` reserva o número numa sequência por cliente, na mesma transação, e `numero_linha` não está nos campos aceitos. A leitura saiu. Assim a criação não depende mais dela, inclusive sem internet.
3. **Situação do capim gravada em duas escritas** (`src/services/situacaoCapimService.js`). Marcar uma situação nova encerra a de antes (fim = ontem) e depois cria a nova. O servidor não aceita duas no mesmo dia, então a ordem fica. Se a criação falha, ou a internet cai entre as duas, os passos ATUALIZAR já gravados voltam aos valores de antes, do último para o primeiro, e o erro original segue para a tela. Antes, a fazenda ficava sem situação hoje e a capacidade sumia do mapa.
4. **Início mostrando 0 sem internet** (`src/pages/Inicio.jsx`). Sem cópia guardada, com erro ou com a leitura parada por falta de internet, os cartões Rebanho, Rebanho por categoria, Ocupação dos pastos e Hoje mostram "Sem conexão: não foi possível ler agora.". Antes mostravam "0 cabeças", "Nenhum animal no rebanho.", "Nenhum pasto cadastrado." e "Nenhuma tarefa para hoje." como se fosse dado real.

## Testes

- `tests/smoke/filtroSimboloOperadorD558.test.js`: todo operador de texto, número e data tem símbolo, e nenhuma chave sobra.
- `tests/smoke/situacaoDoCapimD490.test.jsx` (PASSO-5): a criação falha, a de antes volta ao fim que tinha e o erro sobe. Se a primeira gravação já falha, nada é desfeito.
- `tests/smoke/inicioSemLeituraD558.test.jsx`: com erro, cada cartão diz que não leu, sem zero nem "Nenhum". Com a leitura certa e vazia, os textos de vazio continuam.
- `tests/smoke/g3FormularioLinhaEPicker.test.jsx`: continua passando sem a leitura de todas as linhas.

## Plataformas

R14/R15: a mesma regra no app (iPhone e Android) e no site. Não muda o build nativo nem nenhum plugin: são só JS de telas e serviços.
