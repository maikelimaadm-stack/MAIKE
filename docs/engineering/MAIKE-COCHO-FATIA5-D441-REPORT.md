FATIA 5 — Leitura de cocho como ajuste · branch claude/cocho-fatia-5-leitura-ajuste · PR #534

# Cocho de suplementação, fatia 5 (D-PROD-441)

## O que foi feito

1. **O formulário da leitura foi reduzido ao que o peão vê.**
   - Ficam:
     - "Data da Leitura" (sem futuro);
     - "Como está a sobra (kg)", obrigatória, com a dica "esperado ~X kg";
     - "O cocho precisa de" (Nada · Limpar · Consertar), o mesmo controle do passo 1 do lançamento;
     - "Observação".
   - Fora da tolerância aparece "Motivo da diferença", obrigatório, com a lista do lado certo. Usa a mesma escolha do "Motivo do descarte" do lançamento.
   - Quando há ritmo, aparece a linha "Dá para N dias · volte até DD/MM".
   - **Saem da tela escore, acesso e estrutura.** O escore e a estrutura são preenchidos pela conta, e o app não manda mais `acesso`.
2. **A conta é domínio puro**, em `src/domain/suplementacao/leituraComoAjuste.js`, com espelho exato no servidor e teste de paridade:
   - esperado = máx(0, saldo do último ponto medido − Σ ritmo de cada dia), feito com `saldoEstimadoNoDia`, sem conta nova;
   - diferença = sobra − esperado;
   - tolerância = 15% da base do ciclo aberto;
   - desvio = diferença ÷ base × 100, arredondado a 3 casas. **O valor gravado decide**: fora ⇔ |desvio| > 15.
   - Classificação:
     - DENTRO salva direto e o estimado não muda;
     - MENOS (comeu mais rápido) e MAIS (comeu menos) pedem motivo;
     - escore VAZIO quando dá para ≤ 1 dia, CHEIO com mais sal, ADEQUADO nos outros casos;
     - estrutura REPARO quando o cocho precisa de conserto, BOA nos outros casos.
3. **No servidor:**
   - a leitura fora da tolerância sem motivo é recusada (400 `motivo_desvio`/`required`), e com motivo do lado errado também (400 `enum`); nada é gravado;
   - `acesso` continua opcional, com padrão 'BOM';
   - a leitura antiga (escore, acesso e estrutura, sem kg) continua valendo.
4. **O nível do cocho parte do abastecimento ou da última leitura FORA da tolerância**, a que for mais recente (`medicoesDasLeituras`, no domínio das passagens, app e servidor).
   - A leitura dentro da tolerância não muda o `saldo_ponto`.
   - O mesmo ponto vale para o saldo de quem entra no pasto e para o ponto de partida do reajuste no pasto vazio.
   - A medição que dispara o reajuste continua sendo qualquer leitura com kg.
5. **Sem internet:**
   - a conta do formulário usa o ciclo e as leituras do cache do mapa, incluindo a leitura fora da tolerância que ainda espera envio;
   - a fila continua com o `operation_id`;
   - depois de salvar, o app relê o ciclo para o nível mostrar o ponto novo.
6. **Detalhe do cocho:** "Acesso" só aparece na leitura antiga, sem kg.

## O que NÃO foi feito, e por quê

- **A coluna `acesso` continua no banco.** A spec pede a remoção por migration CONTRACT.
  - Pelo processo do projeto (`premerge-migrate`), a CONTRACT tem decisão e runbook próprios e só entra em produção com o GO do proprietário.
  - Por isso ela vai numa PR à parte, depois desta. Em 04/12/2026 a tabela `LEITURACOCHO` tinha **0 linhas** em produção (consulta só de leitura), então nada se perde.
  - Até lá, o servidor grava 'BOM' quando o app não manda o campo.
- **O aviso "Acesso ruim" do farol** fica até a CONTRACT. Nenhuma leitura nova o dispara.
- **O nível no aparelho sem internet** só muda depois que o servidor regrava o `saldo_ponto`, como já era na fatia 4. A conta do formulário já usa a leitura pendente.
- **Um caso de borda em aberto:** uma leitura com kg no mesmo dia do abastecimento, feita antes dele, ainda conta como ponto do ciclo novo pelo cache. Só a data não separa as duas.
- **Visual:** só controles que já existiam.

## Arquivos e funções mexidos (nomes reais)

**Domínio (app e espelho)**
- `src/domain/suplementacao/leituraComoAjuste.js` e `backend/src/modules/leiturasCocho/leituraComoAjuste.js` (novos):
  - constantes `SITUACAO_LEITURA`, `MOTIVOS_MENOS`, `MOTIVOS_MAIS` e `ROTULO_MOTIVO`;
  - funções `esperadoNaLeitura`, `avaliarLeitura`, `escoreDaLeitura`, `estruturaDaLeitura`, `validarLeitura` e `leituraEhPontoMedido`;
  - duas funções além do contrato: `situacaoDoDesvio` e `passagensDosTrechos`.
- `src/domain/suplementacao/passagensDoCocho.js` e o espelho do servidor: `medicoesDasLeituras` (nova) e `medicoesValidas` (descarta a leitura dentro da tolerância).

**Servidor**
- `backend/src/modules/leiturasCocho/leituraCochoService.js`: `exigirMotivoForaDaTolerancia` (nova) em `gravarLeitura`; o desvio é gravado com 3 casas.
- `backend/src/modules/suplementacaoEventos/passagensCocho.js`: `leiturasDoCiclo` lê o desvio e só devolve os pontos medidos, e é isso que alimenta `reconstruirDoBanco` e `resumoDoEvento` (`saldo_ponto`).
- `backend/src/modules/suplementacaoEventos/reajusteCocho.js`: `ultimaMedicaoAntes` passa a ser a última leitura fora da tolerância.

**App**
- `src/components/suplementacao/FormularioLeituraCocho.jsx`: reescrito, com `cicloAbertoDoCocho` e `pontoMedidoAte` internos.
- `src/services/leituraCochoService.js`: `registrarLeituraCocho` não manda `acesso`.
- `src/apis/leituras-cocho/leituraCochoNativePort.js`: `atualiza` passa a incluir `eventosSuplementacao` e `suplementacaoLote`.
- `src/components/mapa/DetalhesPontoSuplementacao.jsx`: `mostraAcesso`.
- `config/mapa-manejo-scope.json`: `orphanAllowlist` ficou vazia, porque o app passou a importar `reajustePorMedicao.js`.

## Exemplos do plano (esperado × obtido)

Ciclo: base 462 kg, um grupo de 200 cabeças × 0,314 = 62,8 kg/dia, fator 1.

| Ex. | Esperado | Obtido | Passou |
|---|---|---|---|
| L1 | esperado no dia 3 = 273,6; tolerância 69,3 | 273,6; 69,3 | sim |
| L1 | leitura 250 → dentro, sem motivo, nível segue pela conta | diferença −23,6; desvio −5,108; DENTRO; ADEQUADO; `saldo_ponto` continua a base; nível no dia 5 = 148 | sim |
| L1 | leitura 150 → menos, motivo obrigatório, dá para 2 dias, nível parte de 150 | −123,6; −26,753; MENOS; sem motivo → 400 `required`; PASTO_BOM → 400 `enum`; PASTO_FRACO → 201; dá para 2; `saldo_ponto` {dia 3, 150} | sim |
| L1 | leitura 400 → mais | +126,4; +27,359; MAIS; CHEIO; PASTO_FRACO → 400 `enum`; GADO_SAIU → 201 | sim |
| L2 | ponto 150 no dia 3; dia 5 → 150 − 62,8 × 2 = 24,4 | 24,4 (domínio, nível do app e servidor com banco) | sim |
| L3 | dia 7: esperado 22,4; leitura 60 → diferença 37,6 ≤ 69,3 → dentro | 22,4; 37,6; desvio 8,139; DENTRO | sim |
| L4 | dá para ≤ 1 → VAZIO; mais sal → CHEIO; senão ADEQUADO | VAZIO (vence até com mais sal); CHEIO; ADEQUADO | sim |

**Recusas conferidas:**
- sobra vazia: "Informe a sobra no cocho (kg).";
- sobra negativa ou que não é número;
- data futura ou inválida: "A data da leitura não pode ser futura.";
- fora da tolerância sem motivo: "Escolha o motivo da diferença.";
- motivo do lado errado: "Motivo não vale para esta diferença.";
- "o cocho precisa" com valor fora da lista.

## Testes

- **App (vitest):**
  - `leituraComoAjuste.test.js` e `leituraComoAjusteParidade.test.js`: 36/36;
  - `passagensDoCocho.test.js` e `passagensDoCochoParidade.test.js` (C5-P1 e C5-P2, mais a paridade de `medicoesDasLeituras`) e os testes do nível: 160/160;
  - `leituraCocho.test.jsx` e `leituraCochoOffline.test.js` (o formulário com L1 e L2, sem ciclo, as recusas, o envio sem `acesso` e a fila): 25/25.
- **Servidor** (banco próprio):
  - `cochoFatia5D441`: 4/4 (sem a regra nova do ponto, o T5-03 falha);
  - `cochoFatia4D440`: 11/11;
  - `cochoFatia1D437`: 26/26;
  - `leituraCochoNativo`: 15/15;
  - `motorEstornoCochoTransferencia`: 13/13;
  - `suplementacaoCancelamentoCocho`: 25/25.
- **Gates:** `import-integrity`, `source-closure` (847/847, 0 na lista de órfãos) e `sem-referencias-externas` passaram.
- **`npm run verify:all` local** (saída 1, 2 etapas com falha, nenhuma desta fatia):
  - **`governance-paths`** falhou porque a verificação começou no commit `3e9ec0faf`. A decisão e o estado atual foram escritos durante a rodada e já apontavam para este relatório antes de ele existir. Rodado de novo depois do relatório, PASSOU. No CI também passou.
  - **App:** 446 arquivos, 5.207/5.207 testes.
  - **Gates e scripts:** 1.169/1.169.
  - **Servidor:** 2.560 de 2.567 testes passaram, 6 estão marcados "a fazer" e 1 falhou. É o mesmo das fatias 1 a 4, num arquivo que esta fatia não toca: `estoqueP0ReconciliacaoR2` RX. Ele mede as linhas de AuditLog lidas, e o banco local está cheio de rodadas anteriores. No CI, com banco limpo, passa.
  - As outras etapas (tipos, lint, build e os demais gates) passaram.
- **CI da PR #534** (`350437d9a`): **verde em todos os jobs**:
  - classify;
  - estatico;
  - smoke 1/2 e 2/2;
  - backend 1/4 a 4/4;
  - verify:all.

## Decisão

D-PROD-441 em `docs/engineering/DECISIONS.md`.

## Release

Sem migration e sem APK. O servidor e o app sobem juntos no merge. A CONTRACT da coluna `acesso` vem depois, em PR à parte e com GO.

## Para o proprietário testar à mão

1. Num cocho com ciclo aberto, toque em **Leitura**. A tela pede só a sobra, o que o cocho precisa e a observação, e mostra "esperado ~X kg".
2. Digite uma sobra perto do esperado e salve. Não pede motivo, e o nível do cocho no mapa continua igual.
3. Faça outra leitura com uma sobra bem menor que o esperado. Aparece "Motivo da diferença" com Mais animais · Pasto fraco · Chuva/perda · Outro, e sem motivo não salva. Com o motivo, salva, e o nível passa a contar a partir dessa sobra.
4. Com uma sobra bem maior, a lista muda para Água longe · Pasto bom · Cocho sujo/molhado · Gado saiu · Outro, e o farol fica azul (cheio).
5. Escolha "Consertar" em "O cocho precisa de". O detalhe do cocho mostra o aviso de reparo.
