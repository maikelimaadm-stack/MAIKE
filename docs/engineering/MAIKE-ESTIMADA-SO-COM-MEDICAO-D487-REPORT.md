# MAIKE-ESTIMADA-SO-COM-MEDICAO — a capacidade estimada pelo capim só depois da 1ª medição do pasto (D-PROD-487)

**Data:** 2026-12-08 · **Decisão:** D-PROD-487 · **Branch:** `claude/bold-hypatia-xvovry`

## O que o proprietário pediu

- Com a D-PROD-475 no ar: "tem várias areas que nem medi que fica mostrando capacidade de ua".
- Na pergunta de como corrigir, escolheu: "Só depois da 1ª medição".

## O que havia no banco (consulta só de leitura, 2026-12-08)

| | Pastos |
|---|---|
| Pastos ativos (fora infraestrutura) | 107 |
| Com a estimada pela D-PROD-475 (capim, hectares, sem capacidade digitada) | 107 |
| Com a estimada agora (o mesmo, e pelo menos 1 medição pela régua no último ano) | 1 |
| Com capacidade digitada no cadastro | 0 |

## O que mudou

- `src/domain/pastagem/capacidadeDoPasto.js`
  - `medicoesDoPasto({ areaId, medicoes, hoje })`, nova: conta as medições do pasto pela régua nos últimos 365 dias (até hoje) e dá o dia da última.
  - `capacidadeDoPasto` e `capacidadesDaFazenda` recebem `medicoes`. A estimada só sai quando o pasto tem pelo menos 1 medição.
  - `faltaParaCapacidade` passa a usar `medicoesDoPasto`: o aviso e a capacidade contam as medições do mesmo jeito.
- `src/domain/pastagem/planejamentoPastejo.js`: o plano do pasto passa as medições para a conta.
- `src/hooks/useForragemDaFazenda.js`: a capacidade da fazenda (mapa, Detalhes, Insights) recebe as medições que o hook já carregava.

A ordem fica: medida (par de 14 a 60 dias) > digitada no cadastro do pasto > estimada pelo capim (só com medição) > nenhuma.

## O que o proprietário vê

- **Pasto nunca medido:** "—" na capacidade, sem % e sem cor pela capacidade. O aviso: "Sem medição: meça na saída do gado e de novo na próxima entrada (de 14 a 60 dias depois), ou digite a capacidade no cadastro do pasto."
- **Pasto com 1 medição** (o PASTO 16): a estimada, marcada "estimada", e "Meça na próxima entrada do gado (de 22/12/2026 a 06/02/2027)".
- **Pasto com o par:** a medida.

## Testes

- Novo: `tests/smoke/capacidadeSoComMedicaoD487.test.jsx`, com 7 casos:
  - nunca medido, e com 1 medição;
  - o que não conta: outro pasto, mais de 1 ano, futuro, sem dia, fora da régua;
  - a digitada e a medida sem medição pela régua;
  - a capacidade da fazenda;
  - o plano, os Detalhes e as cores do mapa.
- Ajustados:
  - `capacidadeEstimadaD475.test.jsx`: o pasto do exemplo passa a ter as medições de 07/12 e 08/12.
  - `crescimentoCapacidadeD458.test.jsx`: CAP-2, CAP-3 e PLANO-4, com o caso do pasto nunca medido.
- Suíte do site: 501 arquivos e 5.782 testes, todos passando. Os testes do servidor rodam no CI (aqui não há banco de teste); o servidor não muda.

## Fora desta missão

A mudança grande pedida pelo proprietário segue numa PR própria:

- a situação do capim (Verde / Mais ou menos / Seco) marcada pela fazenda, no lugar do calendário;
- os 3 números de crescimento no cadastro da cultura.

## Paridade (R14)

A mesma conta e os mesmos textos no app, no site no computador e no site no celular. `config/paridade-app-site.json` não muda.
