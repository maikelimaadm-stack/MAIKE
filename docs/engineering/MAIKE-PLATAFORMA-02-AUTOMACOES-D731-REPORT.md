# Plataforma, PR 2 — automações por regra, propostas e central de avisos (D-PROD-731)

- **Tarefa:** módulo único, passo 4
- **Branch:** `claude/plataforma-02-automacoes`

Com migração (só acrescenta), sem tela nova e sem mudança visual.

## O que existe agora

| Peça | Onde |
|---|---|
| A regra como documento: quando, o que olhar, condição, o que fazer. Conferência, alterações pedidas em partes, resumo em palavras e vocabulário | `compartilhado/plataforma/automacoes/` |
| A rodada, com trava, retentativa, limites e histórico | `backend/src/plataforma/automacoes/rodar.js` |
| A simulação, sem gravar nada | `backend/src/plataforma/automacoes/simular.js` |
| Propostas: o lançamento que fica pronto e só grava quando uma pessoa confirma | `backend/src/plataforma/porta/propostas.js` |
| Central de avisos: ler, arquivar, adiar, preferências e silêncio | `backend/src/plataforma/avisos/` e `porta/avisos.js` |
| Mais duas listas de dados: produtos a repor e manutenções preventivas (20 no total) | `porta/fontes/` |

As rotas estão no topo de `backend/src/plataforma/rotasDaCentral.js`.

**Disponível para quem usa o app: o sino do chat passa a respeitar destinatário e permissão de cada aviso.** O resto espera a base de definições do MAK Studio (é lá que a regra é guardada e publicada), a chave `MAK_STUDIO_LIGADO_PARA` e a tela.

## Como ela se comporta

- Nasce desligada em cada fazenda. Roda com a permissão de quem publicou, relida na hora.
- Não lança nada sozinha, não manda nada para fora do sistema e não cria outra automação.
- Uma situação avisa quando começa e fica quieta enquanto dura; quando acaba, o aviso fica resolvido e a proposta que ninguém decidiu é encerrada. Com "todo dia", o aviso lembra uma vez por dia; a proposta, não.
- Até 50 avisos por dia e 20 propostas por vez em cada regra. O que passa sai na próxima vez. Aviso crítico não tem teto.
- Com erro, espera cada vez mais (5 minutos até 6 horas) e, na oitava falha seguida, desliga e avisa quem publicou e os administradores. Os fatos desse período não se perdem: saem depois da correção, até sete dias para trás.
- Confirmação que ficou pelo meio volta para a lista depois de dois minutos, e outra pessoa pode terminar. O recibo é o mesmo, então não grava duas vezes.

## Limites conhecidos

- A simulação refaz os últimos sete dias com os dados de hoje: o que já foi pago ou corrigido aparece como está agora.
- Saldo e rebanho são a situação do momento: a simulação diz o que encontraria agora, sem contar os dias passados.
- Uma regra tem 10 segundos por passada. Consulta mais pesada que isso falha com o motivo.
- O histórico das rodadas e os avisos antigos não são apagados. Pelo limite de avisos, crescem devagar; uma limpeza apaga dados e por isso depende do sim do proprietário.

## Banco

Migração `automacoes_com_condicao`: quatro tabelas novas (`AutomacaoExecucao`, `PropostaAutomacao`, `AvisoDaPessoa`, `PreferenciaDeAviso`), colunas novas com padrão em `Automacao` e `AvisoInterno`, e a lista de ações aceitas que ganha `regra`. Não apaga nem muda linha gravada. A data do nome é acertada no dia da PR.

## Revisão antes da PR

Uma segunda leitura, feita por outro agente sem ver as conclusões da primeira, achou 15 pontos. Todos corrigidos, com teste, menos a limpeza do histórico, que está nos limites. Os graves:

- a proposta mostrava valores de dados que a pessoa não podia ver;
- a mesma situação podia gerar duas propostas, e confirmar as duas lançava duas vezes;
- os fatos do período em que a regra falhava se perdiam ao corrigir ou religar;
- o que passava do limite de propostas ou de avisos ficava marcado como avisado e nunca saía;
- a regra que parava avisava só quem a publicou, que pode ter saído;
- um aviso com fatos de dois módulos aparecia para quem só via um deles.

## Falta para abrir a PR

- Juntar a base de definições do MAK Studio e ligar `porta/regrasPublicadas.js` a ela.
- Pôr as tabelas novas nos inventários de `scripts/ops/sql-editor/` e em `scripts/deploy/premergeMigrateLib.mjs`, com a data final da migração. Até lá, `sqlEditorBootstrap` acusa as tabelas a mais.
