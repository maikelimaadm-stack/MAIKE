/**
 * O cancelamento do abastecimento (D-PROD-159; D-PROD-211), as chaves das consultas da tela e o aviso de gravado, usados
 * também pelo lançamento único (`useLancamentoAbastecimento`, D-PROD-760).
 *
 * Salvaguarda de Gestão: a resposta que chega depois de trocar de empresa não mexe na tela (`daEmpresaAtual`).
 */
import { useCallback, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { notifySuccess } from '@/lib/maikeNotify';
import { lerErroGestao } from '@/lib/gestaoErros';
import { mensagemErroAbastecimento } from '@/lib/patrimonioErros';
import { ehExterno, formatarQuantidade } from '@/lib/abastecimentoRegras';
import { invalidarEstoque } from '@/lib/invalidarEstoque';
import { ACAO_CANCELAR, cancelarAbastecimento, detalharAbastecimento, limparPendenciaDoAbastecimento } from '@/services/abastecimentoService';
import { t } from '@/lib/i18n';

/** Raiz das consultas da tela Abastecimentos (lista, detalhe, opções do formulário e a lista do lançamento). */
export const QUERY_RAIZ_ABASTECIMENTOS = 'patrimonio-abastecimentos';
/** Opções dos seletores da tela (SeletorPaginadoGestao põe este prefixo). */
export const CHAVE_OPCOES_ABASTECIMENTO = ['lancamentos-financeiros-gestao', 'opcoes', 'patrimonio', 'abastecimento'];

/** Recusas do cancelamento que dizem que a tela ficou velha. */
const RELER_NOS_ERROS = new Set(['ABASTECIMENTO_STATUS_INVALIDO', 'PATRIMONIO_VERSAO_CONFLITO', 'ABASTECIMENTO_NAO_ENCONTRADO', 'ABASTECIMENTO_CANCELAMENTO_BLOQUEADO']);

/**
 * Depois de confirmar ou cancelar: lista e detalhes de abastecimento, opções,
 * detalhe do bem (leitura do medidor), consultas de estoque, refresh FORÇADO do
 * cache do Mapa e o evento "atualizar-mapa".
 * @param {import('@tanstack/react-query').QueryClient} queryClient @param {any} registro @param {string} emp
 */
export const avisarAbastecimentoGravado = (queryClient, registro, emp) => {
  queryClient.invalidateQueries({ queryKey: [QUERY_RAIZ_ABASTECIMENTOS] });
  queryClient.invalidateQueries({ queryKey: CHAVE_OPCOES_ABASTECIMENTO });
  const bemId = registro?.bem?.id;
  if (bemId) queryClient.invalidateQueries({ queryKey: ['bens-patrimoniais', 'detalhe', emp, String(bemId)] });
  // D-PROD-645: o mesmo aviso de todas as telas que gravam estoque (Estoque, Central, Mapa).
  void invalidarEstoque(queryClient, emp);
};

/** O aviso de cancelado; o posto externo não devolve estoque (D-PROD-211). @param {any} registro */
const notificarCancelamento = (registro) => {
  const repetido = registro?.replay === true ? ` ${t("machinery.envioRepetidoNadaDuplicado", "(envio repetido: nada foi duplicado)")}` : '';
  const quantidade = formatarQuantidade(registro?.quantidade, registro?.unidade);
  const numero = `Abastecimento nº ${registro?.numero ?? ''}`;
  if (ehExterno(registro)) notifySuccess(t("machinery.abastecimentoCancelado", "Abastecimento cancelado"), t("machinery.canceladoDeixaDeContarNoConsumoE", "{{numero}} cancelado: deixa de contar no consumo e nos custos.{{repetido}}", { numero, repetido }));
  else notifySuccess(t("machinery.abastecimentoCancelado", "Abastecimento cancelado"), t("machinery.canceladoDevolvidosAosLotesDeOrigem", "{{numero}} cancelado: {{quantidade}} devolvidos aos lotes de origem.{{repetido}}", { numero, quantidade, repetido }));
};

/**
 * O cancelamento do abastecimento aberto, com estorno e `operation_id` persistente (o lançamento e a correção são de
 * `useLancamentoAbastecimento`).
 * @param {{
 *   empresaId: string|null,
 *   escopo: string,
 *   onConcluido?: (registro: any, emp: string) => void,
 *   onNaoEncontrado?: () => void,
 * }} p `onConcluido` só é chamado com a empresa ainda selecionada; `onNaoEncontrado`, quando a recusa diz que o
 *   abastecimento sumiu (a tela fecha o registro aberto).
 */
export function useFluxoAbastecimento({ empresaId, escopo, onConcluido, onNaoEncontrado }) {
  const queryClient = useQueryClient();
  const [cancelando, setCancelando] = useState(/** @type {any} */ (null));

  const empresaAtual = useRef(empresaId);
  empresaAtual.current = empresaId;
  /** @param {string|null} emp */
  const daEmpresaAtual = (emp) => Boolean(emp) && emp === empresaAtual.current;

  /** Troca de empresa: nada da anterior continua aberto. */
  const reiniciar = useCallback(() => setCancelando(null), []);

  /** @param {any} registro @param {string} emp */
  const concluirComando = (registro, emp) => {
    avisarAbastecimentoGravado(queryClient, registro, emp);
    notificarCancelamento(registro);
    if (!daEmpresaAtual(emp)) return;
    setCancelando(null);
    onConcluido?.(registro, emp);
  };

  /** Recusa que muda a verdade da tela: relê o que depende dela. @param {unknown} erro @param {string} emp */
  const reagirAoErro = (erro, emp) => {
    const { code } = lerErroGestao(erro);
    if (!code || !RELER_NOS_ERROS.has(code)) return;
    queryClient.invalidateQueries({ queryKey: [QUERY_RAIZ_ABASTECIMENTOS] });
    queryClient.invalidateQueries({ queryKey: CHAVE_OPCOES_ABASTECIMENTO });
    if (code === 'ABASTECIMENTO_NAO_ENCONTRADO' && daEmpresaAtual(emp)) {
      setCancelando(null);
      onNaoEncontrado?.();
    }
  };

  // ─── Cancelamento ───────────────────────────────────────────────────
  /** @param {string} motivo @param {{ retentativa: boolean }} opcoes */
  const enviarCancelamento = async (motivo, { retentativa }) => {
    const registro = cancelando;
    const emp = empresaId;
    if (!registro || !emp) return;
    try {
      const r = await cancelarAbastecimento(emp, registro, { motivo, escopo, retentativa });
      concluirComando(r, emp);
    } catch (erro) {
      reagirAoErro(erro, emp);
      throw erro;
    }
  };

  const consultarCancelamento = async () => {
    const registro = cancelando;
    const emp = empresaId;
    if (!registro || !emp) return null;
    try {
      const atual = /** @type {any} */ (await detalharAbastecimento(emp, String(registro.id)));
      if (atual?.status !== 'CANCELADO') return t("machinery.oCancelamentoNaoFoiGravadoVocePode", "O cancelamento não foi gravado. Você pode repetir o mesmo envio.");
      limparPendenciaDoAbastecimento(escopo, ACAO_CANCELAR, emp, String(registro.id));
      concluirComando(atual, emp);
      return null;
    } catch (erro) {
      return mensagemErroAbastecimento(erro, t("machinery.naoFoiPossivelConsultarAgoraTenteDe", "Não foi possível consultar agora. Tente de novo."));
    }
  };

  return { reiniciar, cancelando, setCancelando, enviarCancelamento, consultarCancelamento };
}
