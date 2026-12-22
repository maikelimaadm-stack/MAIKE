/** API pública MovimentacaoMapa (P5.5). */
import {
  movimentacaoMapaPort,
  listarHistoricoMovimentacoesMapaPagina,
  cancelarMovimentacaoMapaNativa,
  excluirMovimentacaoMapaNativa,
  elegibilidadeExclusaoMovimentacaoMapaNativa,
  removerMovimentacaoDosCachesOffline as removerDosCachesOfflineNativo,
  pendenciasOfflineDaMovimentacao as pendenciasOfflineNativas,
  eventoMudancaFilaOffline as eventoMudancaFilaOfflineNativo,
  executarManejoRebanhoNativo,
  executarBaixaRebanhoNativo,
  listarPosicoesRebanhoNativo,
  listarLotesOperacionaisNativo,
  executarLoteOperacionalNativo,
  consultarSaldosRebanhoNativo,
  consultarSaldosRebanhoPorDatasNativo,
  consultarCabecasNoPeriodoNativo,
  executarTransferenciaLedgerNativo,
  editarInformacaoPosicaoNativo,
  executarIdentificadorRebanhoNativo,
} from './movimentacaoMapaNativePort.js';

export const listMovimentacoesMapaNativas = (...args) => movimentacaoMapaPort.list(...args);
export const updateMovimentacaoMapaNativa = (...args) => movimentacaoMapaPort.update(...args);
export const deleteMovimentacaoMapaNativa = (...args) => movimentacaoMapaPort.delete(...args);
export const listHistoricoMovimentacoesMapaNativo = (filtros) => listarHistoricoMovimentacoesMapaPagina(filtros);
export const cancelarMovimentacaoMapa = (id, corpo) => cancelarMovimentacaoMapaNativa(id, corpo);
export const excluirMovimentacaoMapa = (id, corpo) => excluirMovimentacaoMapaNativa(id, corpo);
export const elegibilidadeExclusaoMovimentacaoMapa = (id, opcoes) => elegibilidadeExclusaoMovimentacaoMapaNativa(id, opcoes);
export const removerMovimentacaoDosCachesOffline = (id) => removerDosCachesOfflineNativo(id);
export const pendenciasOfflineDaMovimentacao = (id) => pendenciasOfflineNativas(id);
export const eventoMudancaFilaOffline = () => eventoMudancaFilaOfflineNativo();
export const executarManejoRebanho = (corpo) => executarManejoRebanhoNativo(corpo);
export const executarBaixaRebanho = (corpo) => executarBaixaRebanhoNativo(corpo);
export const listarPosicoesRebanho = (empresaId) => listarPosicoesRebanhoNativo(empresaId);
export const listarLotesOperacionais = (empresaId, opcoes) => listarLotesOperacionaisNativo(empresaId, opcoes);
export const executarLoteOperacional = (corpo) => executarLoteOperacionalNativo(corpo);
export const consultarCabecasNoPeriodo = (p) => consultarCabecasNoPeriodoNativo(p);
export const consultarSaldosRebanho = (empresaId, data) => consultarSaldosRebanhoNativo(empresaId, data);
export const consultarSaldosRebanhoPorDatas = (empresaId, datas) => consultarSaldosRebanhoPorDatasNativo(empresaId, datas);
export const executarTransferenciaLedger = (corpo) => executarTransferenciaLedgerNativo(corpo);
export const editarInformacaoPosicao = (posicaoId, corpo) => editarInformacaoPosicaoNativo(posicaoId, corpo);
export const executarIdentificadorRebanho = (corpo) => executarIdentificadorRebanhoNativo(corpo);
