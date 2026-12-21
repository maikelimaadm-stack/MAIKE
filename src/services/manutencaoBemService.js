/**
 * D-PROD-644 — manutenção do bem (com peças) e plano de preventiva; D-PROD-643 — o histórico da máquina. As telas
 * chamam daqui; a porta fica no módulo Tarefas.
 */
export {
  listarManutencoesDoBem,
  lancarManutencaoDoBem,
  corrigirManutencaoDoBem,
  concluirManutencaoDoBem,
  excluirManutencaoDoBem,
  listarPlanosDoBem,
  criarPlanoDoBem,
  alterarPlanoDoBem,
  excluirPlanoDoBem,
  novoOperationIdDaManutencao,
  corpoDaCorrecaoDaManutencao,
  historicoDaMaquina,
} from '@/apis/tarefas';
