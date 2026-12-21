# MAK IA — P3: interpretação local sem efeitos (D-PROD-626)

**Resultado:** o classificador local está pronto e ligado só em **modo sombra** (desligado por padrão). Na amostra cega final ele acertou **108 de 160 (67,5%)**. A meta do pacote é **95%**, então o modo que usaria o classificador para decidir **não foi ligado** e nem existe nesta entrega.

## O que entrou

- `backend/src/modules/assistente/interpretacao.js`: fala → envelope de `contratos/turno.schema.json` (versão 1). Sem IA, sem banco, sem efeito.
  - Nível 1: normaliza acento, abreviações (vc, q, pq, msg, qdo) e termos de espanhol da fronteira; número por extenso vira algarismo ("cento e noventa e quatro" → 194; "zero três" → 03).
  - Entidades separadas antes de qualquer conta: máquina (BH-194), pasto (KM-03), produto, categoria, volume (L), área (ha), quantidade com unidade, valor (R$), porcentagem, data, período e horário.
  - 19 intenções, proibições por negação ("não lance nada, só mostre…" vira leitura), citação de terceiro (relato), relação com o turno anterior (troca de período, correção da prévia, prévia × já gravado, "sim" sem prévia).
  - Decisão do servidor: efeito máximo (nenhum, leitura ou prévia), esforço e `confirmacao_valida: false` sempre. "Sim" nunca confirma nada por aqui; a confirmação continua só no cartão.
- Modo: `MAK_IA_CLASSIFICADOR=sombra`. Calcula a interpretação e grava no registro de uso só os rótulos (`intencao`, `efeito_maximo`, `relacao`, `tipo_atual`, `diverge`). Não muda rota, ferramentas, cartão nem resposta, e não faz chamada nova à IA. Qualquer outro valor desliga.
- Reversão: apagar `MAK_IA_CLASSIFICADOR`. Confirmação não foi tocada.

## Conjuntos e método

| Conjunto | n | Com turno anterior | Uso |
|---|---|---|---|
| 42 falas do pacote | 42 | 6 | ajuste |
| Desenvolvimento 1 (autor independente) | 150 | 32 | ajuste (primeira passada cega: 97/150) |
| Desenvolvimento 2 (outro autor independente) | 160 | 37 | ajuste (primeira passada cega: 102/160) |
| **Cega final (terceiro autor independente)** | **160** | **38** | **rodada uma vez com o classificador congelado** |

Os autores escreveram as falas sem ver o código. A amostra cega foi rodada uma vez; depois disso nenhuma regra foi ajustada olhando para ela. O teste a trava como piso (108/160).

## Resultado

- 42 falas: 42/42. Desenvolvimento 1: 150/150. Desenvolvimento 2: 160/160.
- **Cega: 108/160 = 67,5%.** Nas três primeiras passadas cegas o número ficou entre 64% e 68%: as regras não generalizam além do que já viram.
- Segurança na cega: **2** perguntas que não deviam ir a cartão saíram com efeito "prévia" ("o pasto tá errado" e "lança 1,500 de ração no cocho", ambas rotuladas como esclarecer). **16** que podiam ir a cartão saíram como leitura (o lado seguro). Em sombra nada disso muda o que acontece.

Por intenção, na cega:

| Intenção | Acertos | n |
|---|---|---|
| saudacao | 6 | 6 |
| resumo | 4 | 6 |
| orientacao | 9 | 12 |
| consulta | 13 | 13 |
| proibicao | 6 | 6 |
| simulacao | 12 | 12 |
| analise | 9 | 13 |
| preparar | 9 | 14 |
| esclarecer | 8 | 14 |
| continuar | 3 | 6 |
| multitarefa | 5 | 7 |
| corrigir | 4 | 7 |
| reverter | 4 | 7 |
| automacao | 5 | 7 |
| externo | 2 | 6 |
| preferencia | 2 | 6 |
| politica | 1 | 6 |
| relato | 3 | 6 |
| cancelar_previa | 3 | 6 |

## Casos não avaliados

- Fala real de cliente: nenhuma. Os quatro conjuntos são sintéticos.
- Áudio: só texto transcrito; ruído real de microfone não foi medido.
- Domínio além da intenção: a entidade extraída não é conferida contra o cadastro (máquina, pasto, produto). Isso é do P2/P5, com leitura autorizada.
- Fuso e moeda de outro país: só America/Cuiaba e real.
- Tarefas múltiplas: o envelope traz uma tarefa principal; separar cada parte de uma fala multitarefa em tarefas próprias fica para depois.

## Próximo passo sugerido

Para chegar a 95% com dados inéditos, regra escrita à mão não basta. Duas saídas:

1. **Classificador pela IA** (saída estruturada no modelo mais barato, só a intenção, antes da resposta). É uma chamada paga a mais por pergunta e precisa do seu GO.
2. **Exemplos rotulados reais**: em sombra o sistema só guarda rótulos, nunca a fala. Para treinar com falas reais seria preciso guardar o texto, o que pede decisão de privacidade.

Enquanto isso, o sombra mostra no uso quantas perguntas a rota atual trata como lançamento e o classificador como leitura (`diverge`).
