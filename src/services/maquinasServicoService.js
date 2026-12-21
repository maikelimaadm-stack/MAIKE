/**
 * D-PROD-614 — máquinas do serviço (várias máquinas num serviço em andamento), diário de cada máquina e conclusão
 * do serviço. As telas chamam daqui; a porta fica no módulo Tarefas.
 */
export {
  listarMaquinasDoServico,
  escalarMaquina,
  editarMaquinaDoServico,
  listarDiarioDasMaquinas,
  lancarDiaDaMaquina,
  fecharDeslocamento,
  historicoDaMaquina,
  listarServicosConcluidos,
  concluirServico,
  novoOperationIdDoDiario,
} from '@/apis/tarefas';
