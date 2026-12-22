import { t } from "@/lib/i18n";
/**
 * Exclusão do Cadastro de Lotes — MAIKE-LOTES-R1 (D-PROD-100).
 *
 * Quem decide é o SERVIDOR (`GET /lotes/:id/elegibilidade-exclusao` e o
 * próprio DELETE, que revalida com o lote travado). Aqui só há textos estáveis
 * por código. Listas carregadas na tela nunca autorizam exclusão.
 */

export const TIPOS_EXCLUSAO = Object.freeze({
  FISICA: 'exclusao_fisica',
  LOGICA: 'exclusao_logica',
  BLOQUEADO: 'bloqueado',
  JA_EXCLUIDO: 'ja_excluido',
});

/** Confirmação quando ao menos um lote sairá por exclusão lógica. */
export const TEXTO_CONFIRMACAO_LOGICA =
  'A entrada sairá do Cadastro e dos saldos atuais; movimentos cancelados ficarão preservados para auditoria.';

/** Motivo de bloqueio → texto. Nunca sugere apagar outro dado para forçar a exclusão. */
export const MENSAGENS_MOTIVO_EXCLUSAO = Object.freeze({
  get lote_gerado_por_manejo() { return t("livestock.loteGeradoPorManejoNoMapaNao", "Lote gerado por manejo no mapa: não é uma entrada e não pode ser excluído pelo Cadastro."); },
  get movimentacao_ativa() { return t("livestock.haMovimentacaoAtivaDesteLoteNoMapa", "Há movimentação ativa deste lote no mapa. Só lotes cujas movimentações foram todas canceladas podem sair do Cadastro."); },
  get movimentacoes_pecuarias() { return t("livestock.haRegistroPecuarioPesagemNascimentoCategoriaLigado", "Há registro pecuário (pesagem, nascimento, categoria…) ligado a este lote."); },
  get suplementacao_lote() { return t("livestock.haSuplementacaoLancadaParaEsteLote", "Há suplementação lançada para este lote."); },
  get manejos_tecnicos() { return t("livestock.haManejoTecnicoLancadoParaEsteLote", "Há manejo técnico lançado para este lote."); },
  get eventos_sanitarios() { return t("livestock.haEventoSanitarioLancadoParaEsteLote", "Há evento sanitário lançado para este lote."); },
  get aplicacoes_medicamento() { return t("livestock.haAplicacaoDeMedicamentoLancadaParaEste", "Há aplicação de medicamento lançada para este lote."); },
  get lancamentos_tarefa() { return t("livestock.haTarefaLigadaAEsteLote", "Há tarefa ligada a este lote."); },
  get vinculo_legado_por_nome() { return t("livestock.haRegistroAntigoQueCitaOLote", "Há registro antigo que cita o lote só pelo nome; não é possível provar que não é este lote."); },
  get cancelamento_nao_comprovado() { return t("livestock.haMovimentacaoMarcadaComoCanceladaSemComprovacao", "Há movimentação marcada como cancelada sem comprovação do cancelamento."); },
  get estado_divergente_da_entrada() { return t("livestock.oLoteNaoEstaComoNaEntrada", "O lote não está como na entrada (saldo, área, categoria ou situação mudaram)."); },
  get alteracao_sem_comprovacao() { return t("livestock.oLoteTeveAlteracaoDeSaldoArea", "O lote teve alteração de saldo, área ou situação sem manejo comprovado."); },
  get pendencia_offline() { return t("livestock.haAlteracaoDesteLoteFeitaSemConexao", "Há alteração deste lote feita sem conexão aguardando sincronização. Sincronize antes de excluir."); },
  get exclusao_offline_retida() { return t("livestock.haUmaExclusaoDesteLoteFeitaSem", "Há uma exclusão deste lote feita sem conexão por versão anterior do aplicativo, retida por segurança (não foi enviada). Ela precisa ser liberada antes de excluir pelo Cadastro."); },
});

export const mensagemDoMotivoExclusao = (motivo) =>
  MENSAGENS_MOTIVO_EXCLUSAO[motivo] || t("livestock.existemRegistrosVinculadosAEsteLote", "Existem registros vinculados a este lote.");
