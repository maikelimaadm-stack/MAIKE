FATIA 3 — Lançar em 2 passos · branch claude/cocho-fatia-3-lancar-2-passos · PR #532

# Cocho de suplementação, fatia 3 (D-PROD-439)

## O que foi feito

1. **O lançamento novo tem 2 passos.**
   - **Passo 1, o que encontrou:**
     - "Sobra no cocho (kg)", obrigatória.
     - Com sobra maior que zero, "Destino da sobra": Manter no cocho · Descarte · Devolver ao estoque.
       - Descarte: "Quantidade descartada (kg)", que já vem com a sobra inteira, e "Motivo do descarte", obrigatório.
       - Devolver: "Quantidade devolvida (kg)", que também vem com a sobra inteira.
     - Com sobra zero, "Acabou há quantos dias?" (contador − e +, de 0 a 60).
     - "O cocho precisa de": Nada · Limpar · Consertar.
     - "Continuar". **Nada é gravado neste passo.**
   - **Passo 2, abastecer:**
     - "Data do abastecimento".
     - "Formulação": a do último abastecimento, depois a do produto padrão, depois a única ativa.
     - A linha "<pastos> · <N> animais · consomem ~<ritmo> kg/dia".
     - "Volto ao cocho em quantos dias?".
     - A quantidade sugerida com "Usar sugestão", a origem dela e o aviso de capacidade.
     - "Unidade" e "Quantidade colocada". Quando a quantidade difere da sugerida, aparece "Com <qtd> dá para N dias · volte até DD/MM".
     - "Observações" e "Salvar novo ciclo".
     - Um botão "Voltar" para o passo 1, que guarda o que já foi digitado.
   - **Edição** de um lançamento que ainda não subiu: abre direto no passo 2, com o passo 1 preenchido.
2. **As regras do passo a passo são domínio puro**, em `src/domain/suplementacao/lancamentoDoisPassos.js`. Ritmo, sugestão, margem e "dá para" vêm das contas da fatia 2, sem conta nova.
3. **O fechamento do ciclo anterior usa a sobra MEDIDA** (item A da revisão), em todos os caminhos:
   - o formulário;
   - o envio pela fila;
   - o "Tentar de novo" quando o cocho mudou;
   - o servidor.

   **O servidor antigo recusaria todo descarte e toda devolução**, porque comparava o fechamento com a sobra que fica. Agora ele compara com a sobra medida. Lançamento antigo, sem sobra medida, continua comparando com `sobra_kg`.
4. **Datas.**
   - **Data passada:** "Lançamento atrasado (DD/MM/AAAA): sem sugestão.", sem sugestão e sem "volto em". Com a quantidade aparecem "dá para", "hoje restam ~X kg" ou "deveria ter voltado em DD/MM (há N dias)".
   - **Data futura ou antes do último abastecimento:** não salva.
5. **O que saiu do formulário** continua na aba Suplementação e nos detalhes do cocho:
   - o resumo do cocho e "Data fim consumo anterior" (o período anterior fecha na data do abastecimento);
   - as dicas, "Produto no cocho" e o saldo do depósito;
   - o bloco de fechamento e estimativa e os painéis %PV e g/cab/dia;
   - o consumo por lote;
   - os avisos que só informavam (sem peso, cocho sem depósito);
   - o diálogo de sobra herdada (o passo 1 faz esse papel).

   Ficam só os avisos que **impedem**: sem formulação, sem saldo e produto com lote. A escolha do lote também continua.

## O que NÃO foi feito, e por quê

- **"Prazo de reposição do cadastro"** (padrão do "volto em" quando o cocho não tem histórico): o cadastro não tem esse campo. O único parecido é `PontoSuplementacao.dias_alerta_reposicao`, mas ele é a antecedência do alerta (padrão 3), e não o prazo. Por isso não foi usado: sem histórico, o padrão é 7 dias.
- **Dias sem grupo e passagens:** são da fatia 4. A movimentação continua com as perguntas de hoje até lá.
- **Devolução e perda no estoque:** são da fatia 6. A quantidade devolvida e a descartada já ficam gravadas no lançamento (campos da fatia 1), mas ainda não movimentam o depósito.
- **Visual:** só controles que já existiam. O contador usa o botão e o campo do próprio formulário.
- **Baseline de tipos:** ainda cita o arquivo apagado do diálogo. O gate passa (o número só diminuiu) e o baseline certificado não foi regravado.

## Arquivos e funções mexidos (nomes reais)

**App**
- `src/domain/suplementacao/lancamentoDoisPassos.js` (novo):
  - `validarPasso1`, `quantidadeInicialDoDestino`, `formulacaoPadraoDoCocho`;
  - `diasParaVoltarPadrao`, `limitarContador`, `linhaDoCocho`;
  - `situacaoDaData`, `avisoAtrasado`, `textoOrigemDaSugestao`, `resumoDaQuantidade`;
  - as constantes `DESTINO_SOBRA`, `MOTIVOS_DESCARTE`, `COCHO_PRECISA` e os limites.
- `src/components/suplementacao/PassoEncontrouCocho.jsx` (novo): `PassoEncontrouCocho`, `ContadorDias` e `PASSO1_INICIAL`.
- `src/components/suplementacao/FormularioLancamentoSuplementacao.jsx`:
  - os passos e `continuar`;
  - `handleSalvar` com os campos do passo 1, `dias_ate_voltar`, `quantidade_sugerida_kg`, `sobra_kg` igual à sobra que fica e `fechamento.sobraFinal` igual à sobra medida;
  - as funções `passo1DoEvento` e `quantidadeNaUnidade`.
- `src/services/suplementacaoService.js`: `sobraDoFechamentoDoLancamento` (nova), usada por `prepararFechamentoDoLancamento` e `reajustarLancamentoDoCocho`.
- Apagados:
  - `src/components/suplementacao/SobraHerdadaDialog.jsx`;
  - o teste dele, `tests/smoke/sobraHerdadaSemFalsoSucesso.test.jsx`.

**Servidor**
- `backend/src/modules/suplementacaoEventos/suplementacaoEventoService.js`: `exigirFechamentoCoerente` compara com a sobra medida.

## Exemplos do plano (esperado × obtido)

| Ex. | Onde | Esperado | Obtido | Passou |
|---|---|---|---|---|
| E1 | formulário | grupos 39,6 + 23,2 → ~62,8 kg/dia; 7 dias; sobra 10 mantida; capacidade 600; saco 25 → 18 sacos = 450 kg; "esperado da formulação" | linha "… consomem ~62,8 kg/dia"; 18 sacos = 450 kg; "esperado da formulação"; gravou sugerida 450, `dias_ate_voltar` 7, `sobraFinal` 10 | sim |
| E2 | formulário | sobra 0 → +10%; ritmo 65,0 → 21 sacos = 525 kg | "pelo histórico dos grupos · faltou sal: +10%"; 21 sacos = 525 kg; `vazio_dias` 0; `sobraFinal` 0 | sim |
| E4 | formulário | sobra 40, descarte 30 MOLHADO → fica 10; o anterior fecha com 40 | `sobra_kg` 10; medida 40; descartada 30 MOLHADO; `fechamento.sobraFinal` 40 | sim |
| E4 | fila ("Tentar de novo") | fechamento refeito com 40 → consumo 260 | `sobra_kg` 40; consumo 260 | sim |
| E4 | servidor | consumo 260 (não 290); o novo fica com 10 e base 285; fechar com 10 é recusado | 260; 10; 285; 409 `sobra_divergente` com 10, nada gravado | sim |
| E5 | formulário | "o cocho não comporta 7 dias: volte em 5 dias"; 15 sacos = 375 kg | igual | sim |
| E6 | formulário | "Com 200 kg dá para 3 dias" | "Com 200 kg dá para 3 dias · volte até 23/11" | sim |

Os números das contas (E1–E11) continuam conferidos com valor exato em `tests/smoke/contasDoCocho.test.js`, da fatia 2. Aqui eles são conferidos na tela.

**Recusas:**
- sobra vazia: "Informe a sobra no cocho (kg).";
- sobra negativa ou que não é número;
- sobra sem destino: "Escolha o destino da sobra.";
- descarte sem motivo: "Escolha o motivo do descarte.";
- descarte ou devolução zerados, ou maiores que a sobra;
- "acabou há" acima de 60 dias ou fracionado;
- data futura;
- data antes do último abastecimento.

**Lançamento atrasado** (data 18/11 com hoje 20/11):
- aparece "Lançamento atrasado (18/11/2026): sem sugestão.", sem "Usar sugestão" e sem "Volto ao cocho…";
- com 200 kg: "Com 200 kg dá para 3 dias · volte até 21/11" e "hoje restam ~84,4 kg";
- grava sem `dias_ate_voltar` e sem `quantidade_sugerida_kg`.

## Testes

- **App (vitest):**
  - `lancamentoDoisPassos.test.js`: 42/42.
  - `lancamentoCochoDoisPassos.test.jsx` (novo, o formulário): 8/8.
  - `lancamentoCochoOffline.test.js`: 21/21, com LCO-20 ajustado e LCO-22 novo.
  - Os 16 arquivos que tocam o formulário: 216/216. Para o fluxo de 2 passos foram ajustados `suplementacaoLancamentoBase`, `lancamentoSuplementacaoEstiloManejo`, `cochoCancelarFormulario`, `estoqueLoteCocho`, `suplementacaoFormsG5Lancamento` e `lancamentoSuplementacaoDataFazenda`. Cada teste mantém o que conferia; os que só testavam o diálogo apagado viraram um teste do passo 1.
- **Servidor:**
  - `cochoFatia3D439.test.mjs`: 2/2 (com o servidor antigo, 0/2);
  - `cochoFatia1D437`: 26/26, ajustado à sobra medida;
  - `cochoFatia2D438`: 11/11;
  - `suplementacaoCancelamentoCocho`: 25/25.
- **Gates:** `import-integrity`, `sem-referencias-externas` e `types` passaram.
- **`npm run verify:all` local** (`6ad683275`):
  - todas as etapas estáticas passaram (gates, tipos, lint, build);
  - app: 441 arquivos, 5.101/5.101 testes;
  - servidor: 2.545 de 2.552 testes passaram, 6 estão marcados "a fazer" e 1 falhou. É o mesmo das fatias 1 e 2, num arquivo que esta fatia não toca: `estoqueP0ReconciliacaoR2` RX1. Ele mede as linhas de AuditLog lidas, e o banco local está cheio de rodadas anteriores. No CI, com banco limpo, passa.
- **CI da PR #532** (`6ad683275`): **verde em todos os jobs**:
  - classify;
  - estatico;
  - smoke 1/2 e 2/2;
  - backend 1/4 a 4/4;
  - verify:all.

## Decisão

D-PROD-439 em `docs/engineering/DECISIONS.md`.

## Release

Sem migration e sem APK. O servidor e o app sobem juntos no merge.

## Para o proprietário testar à mão

1. Abra um cocho no mapa e toque em lançar. Aparece primeiro **o que encontrou**:
   - informe a sobra;
   - com sobra, escolha o destino: em Descarte, o motivo é obrigatório;
   - sem sobra, diga há quantos dias acabou;
   - toque em **Continuar**.
2. No **abastecer**:
   - confira a linha "pastos · animais · consomem ~X kg/dia" e a quantidade sugerida;
   - toque em **Usar sugestão**;
   - troque a quantidade e veja "Com … dá para N dias · volte até DD/MM".
3. Mude a data para um dia passado. Aparece "Lançamento atrasado (…): sem sugestão." e somem a sugestão e o "volto em".
4. Salve. No histórico do cocho, o ciclo anterior fecha com a **sobra medida**. Se houve descarte, o consumo não inclui o que foi jogado fora.
5. Feche a tela no passo 1, antes de salvar: nada foi gravado.
