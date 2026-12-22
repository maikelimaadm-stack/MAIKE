/**
 * D-PROD-703 — quais registros têm linha do tempo, e a tela que dá acesso a cada um. Lista FECHADA: fora dela, 404.
 *
 * A permissão é a de VER a tela que já mostra o registro. Aqui só ficam os nomes; como cada família se liga está em
 * `linhaDoTempoService.js`. Só entram entidades com fazenda própria (`empresa_id`): sem ela não há como provar que o
 * registro é da fazenda pedida.
 */

import { TELAS as T } from '../../shared/auth/autorizacaoTela.js';

/** entidade da trilha → tabela do registro, família e tela. */
export const ENTIDADES_DA_LINHA_DO_TEMPO = Object.freeze({
  OperacaoFinanceira: { tabela: 'OperacaoFinanceira', familia: 'financeiro', tela: T.LANCAMENTOS_FINANCEIROS },
  AbastecimentoBem: { tabela: 'AbastecimentoBem', familia: 'abastecimento', tela: T.PATRIMONIO_ABASTECIMENTOS },
  EntradaEstoque: { tabela: 'EntradaEstoque', familia: 'entrada', tela: T.ESTOQUE },
  SaidaEstoque: { tabela: 'SaidaEstoque', familia: 'saida', tela: T.ESTOQUE },
  AjusteEstoque: { tabela: 'AjusteEstoque', familia: 'ajuste', tela: T.ESTOQUE },
  MovimentacaoMapa: { tabela: 'MovimentacaoMapa', familia: 'movimentoDoRebanho', tela: T.MAPA_GERAL },
  PosicaoRebanho: { tabela: 'PosicaoRebanho', familia: 'grupoDoRebanho', tela: T.MAPA_GERAL },
  // cadastro ou registro simples: a trilha dele e nada mais
  Lote: { tabela: 'CADANIMAIS', familia: 'simples', tela: T.LOTES },
  Produto: { tabela: 'Produto', familia: 'simples', tela: T.PRODUTOS },
  AreaPastagem: { tabela: 'AreaPastagem', familia: 'simples', tela: T.MAPA_CADASTRO },
  PontoReferencia: { tabela: 'PontoReferencia', familia: 'simples', tela: T.MAPA_CADASTRO },
  LinhaGeografica: { tabela: 'LinhaGeografica', familia: 'simples', tela: T.MAPA_CADASTRO },
  PontoSuplementacao: { tabela: 'PontoSuplementacao', familia: 'simples', tela: T.MAPA_CADASTRO },
  Bebedouro: { tabela: 'Bebedouro', familia: 'simples', tela: T.BEBEDOUROS },
  Setor: { tabela: 'Setor', familia: 'simples', tela: T.SETORES },
  Fornecedor: { tabela: 'Fornecedor', familia: 'simples', tela: T.PARCEIROS },
  BemPatrimonial: { tabela: 'BemPatrimonial', familia: 'simples', tela: T.PATRIMONIO_BENS },
  LancamentoTarefa: { tabela: 'LancamentoTarefa', familia: 'simples', tela: T.GESTAO_TAREFAS },
  SuplementacaoEvento: { tabela: 'SuplementacaoEvento', familia: 'simples', tela: T.MAPA_GERAL },
  LeituraCocho: { tabela: 'LEITURACOCHO', familia: 'simples', tela: T.MAPA_GERAL },
  MedicaoForragem: { tabela: 'MEDICAOFORRAGEM', familia: 'simples', tela: T.MAPA_GERAL },
  MovimentacaoEstoque: { tabela: 'MovimentacaoEstoque', familia: 'simples', tela: T.ESTOQUE },
});

/** @param {unknown} entidade @returns {{ tabela: string, familia: string, tela: { modulo: string, tela: string } }|null} */
export const entidadeDaLinhaDoTempo = (entidade) =>
  typeof entidade === 'string' && Object.hasOwn(ENTIDADES_DA_LINHA_DO_TEMPO, entidade)
    ? ENTIDADES_DA_LINHA_DO_TEMPO[/** @type {keyof typeof ENTIDADES_DA_LINHA_DO_TEMPO} */ (entidade)]
    : null;
