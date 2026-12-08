# MAIKE-CAPACIDADE-PASTO — a capacidade de cada pasto pelos dados dele, e a UA de uma regra só (D-PROD-465)

**Data:** 2026-12-08 · **Decisão:** D-PROD-465 · **Branch:** `claude/bold-hypatia-xvovry`

## O que o proprietário viu

1. **Todas as capacidades iguais.** Todos os pastos mostravam 7,6 UA/ha, inclusive os que nunca foram medidos.
2. **Três regras de UA que ele não pediu.** A D-PROD-454 pôs três jeitos de calcular a UA: por peso, por categoria e por % do peso vivo. Para o proprietário, a UA é uma só: **1 UA = 450 kg de peso vivo**.

## Por que a capacidade dava igual

Na D-PROD-458, a capacidade era o crescimento do mês **da cultura** × hectares ÷ 10 kg MS por UA. Esse crescimento era a tabela de partida da espécie, misturada com o medido na fazenda inteira.

Pasto sem medição herdava esse número. Os 107 pastos de Marandu caíam no mesmo valor: 76 kg MS/ha/dia em dezembro ÷ 10 = 7,6 UA/ha. Em produção havia uma medição só (KM-16). Não havia par de medições, então nenhum pasto tinha crescimento próprio.

Faltava também o aproveitamento. A conta da Embrapa desconta o capim que o gado pisa, perde ou deixa secar.

## A conta nova

É a capacidade de suporte da Embrapa: taxa de acúmulo × eficiência de pastejo ÷ consumo por UA.

```
capacidade (UA/ha) = crescimento medido NO PASTO (kg MS/ha/dia) × 50% ÷ 10 kg MS por UA por dia
capacidade (UA)    = capacidade (UA/ha) × hectares (área pastejada, ou a do cadastro)
```

- **Crescimento do pasto:** vem de pares de medições pela régua do próprio pasto. As duas medições ficam de 7 a 60 dias uma da outra, e a conta soma o que o gado comeu entre elas (D-PROD-458). Entram os pares que terminam nos últimos 60 dias, na média pelos dias. Os pares negativos (seca, pisoteio) entram na média; o resultado não fica abaixo de zero.
- **Aproveitamento:** 50%. A Embrapa usa de 45% a 55%.
- **Sem crescimento medido no pasto:** vale a capacidade **digitada** no cadastro do pasto, marcada como "cadastrada".
- **Sem as duas:** o pasto fica **sem capacidade**. A tela mostra "—" e diz o que falta: "Sem medição: meça o pasto 2 vezes, de 7 a 60 dias uma da outra, ou digite a capacidade no cadastro do pasto."
- **O capim não cresceu** (capacidade medida em 0) com gado dentro:
  - aviso "o gado está comendo o estoque do pasto";
  - cor "Sobrepastoreado" no modo Ocupação do mapa.
- **Intervalo mínimo:** passou de 3 para 7 dias. Com menos de uma semana, o erro da régua pesa mais que o crescimento.

O crescimento do mês da cultura continua só onde é **projeção**: a massa de hoje e os dias de pastejo. A linha dele agora se chama "Crescimento esperado em <mês>".

## A UA

- `unidadeAnimal.js` (tela e cópia do servidor) ficou só com a UA por peso: `uaPorCabeca`, `uaDoGrupo` e `somarUa`, e as constantes 450 kg e 10 kg MS por dia.
- Saíram da tela:
  - a escolha da regra na tela de Categorias de Manejo (`RegraUaFazenda`);
  - a coluna e o campo "UA por cabeça";
  - o `useRegraUa`.
- Saíram do servidor:
  - a rota `PUT /empresas/:id/unidade-animal`;
  - `ua_modelo` e `ua_percentual_pv` na lista de empresas;
  - a `ua_cabeca` na categoria (validação, gravação e resposta).
- **O banco não muda.** As colunas `Empresa.ua_modelo`, `Empresa.ua_percentual_pv` e `CADCATEGORIA.ua_cabeca` ficam lá, sem uso. Tirá-las seria uma migration CONTRACT, e ela precisa do GO do proprietário.
- Cliente antigo que ainda manda `ua_cabeca` não recebe erro: o servidor descarta a chave (`COLUNAS_SEM_USO`).
- **Números de produção:** nenhum muda. A fazenda estava em "por peso" e nenhuma categoria tinha UA por cabeça (conferido só lendo o banco).

## Onde aparece

- **Detalhes do pasto:**
  - a célula "Capacidade (UA/ha)" mostra embaixo "medida", "cadastrada" ou "sem medição";
  - pasto sem capacidade mostra o aviso do que falta;
  - a "% da capacidade" e o aviso de lotação usam a capacidade do pasto.
- **Painel de Forragem:** a linha "Capacidade do pasto" diz de onde vem o número, quantos UA cabem e quanto está ocupado.
- **Mapa (modo Ocupação) e Insights:** usam a capacidade de cada pasto. Pasto sem capacidade não entra na Capacidade Total.
- **Paridade (R14):** as mesmas contas e telas no app e no site. Nada pergunta pela plataforma.

## Arquivos

- **Contas:**
  - `src/domain/pastagem/capacidadeDoPasto.js`: `crescimentoDoPasto`, `capacidadeDoPasto`, `capacidadesDaFazenda` e `TEXTO_SEM_CAPACIDADE`;
  - `crescimentoDaFazenda.js`: 7 dias;
  - `planejamentoPastejo.js`;
  - `unidadeAnimal.js`;
  - `src/domain/mapa/mapaGeralDerivados.js`.
- **Telas:**
  - `src/components/mapa/detalhes-lote/catalogo.js` e `AbaDetalhes.jsx`;
  - `src/components/pastagem/PlanoPastejoLinhas.jsx`;
  - `MapaInsights.jsx`, `PainelResumoRebanho.jsx`, `MapaGeral.jsx` e `DetalhesLote.jsx`;
  - Categorias de Manejo.
- **Servidor:**
  - `backend/src/shared/pecuaria/unidadeAnimal.js`;
  - `empresaService.js` e `empresaRoutes.js`;
  - `categoriaManejoService.js` e `categoriaManejoRepository.js`;
  - `areaPastagemRepository.js`.

## Testes

- `tests/smoke/crescimentoCapacidadeD458.test.jsx`, com contas conferidas à mão:
  - CAP-1 a CAP-4: o crescimento do pasto, a capacidade medida, a cadastrada e a sem capacidade, e o caso dos 7,6 UA/ha;
  - PLANO-3 e PLANO-4;
  - TELA-1 a TELA-3;
  - CRESC-3: o intervalo de 7 dias.
- `tests/smoke/uaForragem.test.jsx`: UA-1 a UA-3, uma regra só. Também os testes do Detalhes do Lote e das Categorias de Manejo.
- `backend/tests/uaForragem.test.mjs`:
  - UAF-00: as duas cópias da UA são iguais;
  - UAF-01: a rota saiu e a lista não traz os campos;
  - UAF-10: `ua_cabeca` descartada;
  - UAF-30: a ocupação só por peso, mesmo com valores velhos no banco.

  Também `categoriaManejoEnxuto.test.mjs` e `leiturasCadastrosIntegrada.test.mjs`.

## Fora desta missão

- Tirar as três colunas sem uso do banco (CONTRACT), só com GO.
- Ajustar o aproveitamento por pasto ou por método de pastejo (contínuo × rotacionado).
