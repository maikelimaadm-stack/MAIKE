/**
 * Fluxo do NOVO abastecimento e do cancelamento (D-PROD-159/162; D-PROD-211):
 * o estado do formulário, a revisão (prévia no servidor, sem escrita), a
 * confirmação com `operation_id` persistente e o cancelamento com estorno.
 *
 * É o MESMO fluxo da tela Abastecimentos (o Lançamento de Atividades o abria ligado a um lançamento até a D-PROD-383).
 * Depois de cada escrita relê as listas de abastecimentos, as consultas de estoque, o cache do Mapa e o bem.
 *
 * Salvaguarda de Gestão: a resposta que chega depois de trocar de empresa não
 * mexe na tela (`daEmpresaAtual`).
 */
import { useCallback, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { confirmar } from '@/lib/maikeConfirmar';
import { notifySuccess, notifyWarning } from '@/lib/maikeNotify';
import { lerErroGestao } from '@/lib/gestaoErros';
import { mensagemErroAbastecimento } from '@/lib/patrimonioErros';
import { mensagemDeLoteVencido } from '@/lib/estoqueLotesRegras';
import {
  assinaturaDoFormulario,
  canonicoDoDigitado,
  ehExterno,
  formatarQuantidade,
  formularioVazio,
  LIMITES_CUSTO_EXTERNO,
  medidorDoFormulario,
  tanqueDoFormulario,
  UNIDADE_MEDIDOR,
  unidadeDoFormulario,
  validarFormulario,
} from '@/lib/abastecimentoRegras';
import { invalidarEstoque } from '@/lib/invalidarEstoque';
import { classificarFalhaDeEnvio } from '@/lib/offline/sincronizacao/motorDeSincronizacao';
import {
  ACAO_CANCELAR,
  ACAO_CONFIRMAR,
  ALVO_NOVO_ABASTECIMENTO,
  cancelarAbastecimento,
  confirmarAbastecimento,
  detalharAbastecimento,
  guardarAbastecimentoNoAparelho,
  limparPendenciaDoAbastecimento,
  listarAbastecimentosPagina,
  pendenciaDoAbastecimento,
  previaDoAbastecimento,
} from '@/services/abastecimentoService';
import { avisarGuardado } from '@/services/lancamentosNoAparelhoService';
import { t } from '@/lib/i18n';

/** Raiz das consultas da tela Abastecimentos (lista, detalhe, opções do formulário e a lista do lançamento). */
export const QUERY_RAIZ_ABASTECIMENTOS = 'patrimonio-abastecimentos';
/** Opções dos seletores da tela (SeletorPaginadoGestao põe este prefixo). */
export const CHAVE_OPCOES_ABASTECIMENTO = ['lancamentos-financeiros-gestao', 'opcoes', 'patrimonio', 'abastecimento'];

/** Códigos que mudam a verdade da tela: relê tanques, saldos e opções. */
export const RELER_NOS_ERROS = new Set([
  'ESTOQUE_SALDO_INSUFICIENTE',
  'ABASTECIMENTO_TANQUE_INVALIDO',
  'ABASTECIMENTO_LOCAL_INVALIDO',
  'ABASTECIMENTO_BEM_INELEGIVEL',
  // D-PROD-162: o tanque deixou de aceitar o Produto (aceite retirado em Bens), o Produto ficou inativo
  // ou foi para outra fazenda, ou a unidade dele saiu de L/KG: a opção do formulário ficou velha;
  // relida, a reconciliação tira o Produto que saiu.
  'ABASTECIMENTO_PRODUTO_NAO_ACEITO',
  'ABASTECIMENTO_PRODUTO_INVALIDO',
  'ABASTECIMENTO_PRODUTO_UNIDADE_INCOMPATIVEL',
  'ABASTECIMENTO_STATUS_INVALIDO',
  'PATRIMONIO_VERSAO_CONFLITO',
  'ABASTECIMENTO_NAO_ENCONTRADO',
  'ABASTECIMENTO_CANCELAMENTO_BLOQUEADO',
  'MEDIDOR_LEITURA_REGRESSIVA',
  'MEDIDOR_LEITURA_ACIMA_POSTERIOR',
]);

/** Chave das opções de Produto do bem (`FormularioAbastecimento`; prefixo da tela: confirmar/cancelar/recusas invalidam). @param {string|null} empresaId @param {string|null} bemId */
export const chaveProdutosDoBem = (empresaId, bemId) => [QUERY_RAIZ_ABASTECIMENTOS, 'produtos-do-bem', empresaId, bemId];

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

/**
 * O aviso de sucesso: a quantidade na unidade GRAVADA (L ou kg); o posto
 * externo não baixa nem devolve estoque (D-PROD-211).
 * @param {any} registro @param {'confirmar'|'cancelar'} tipo
 */
const notificarComando = (registro, tipo) => {
  const repetido = registro?.replay === true ? ` ${t("machinery.envioRepetidoNadaDuplicado", "(envio repetido: nada foi duplicado)")}` : '';
  const quantidade = formatarQuantidade(registro?.quantidade, registro?.unidade);
  const numero = `Abastecimento nº ${registro?.numero ?? ''}`;
  if (ehExterno(registro)) {
    if (tipo === 'confirmar') notifySuccess(t("machinery.abastecimentoConfirmado", "Abastecimento confirmado"), t("machinery.confirmadoNoPostoExternoSemBaixaDo", "{{numero}} confirmado: {{quantidade}} no posto externo, sem baixa do estoque.{{repetido}}", { numero, quantidade, repetido }));
    else notifySuccess(t("machinery.abastecimentoCancelado", "Abastecimento cancelado"), t("machinery.canceladoDeixaDeContarNoConsumoE", "{{numero}} cancelado: deixa de contar no consumo e nos custos.{{repetido}}", { numero, repetido }));
    return;
  }
  if (tipo === 'confirmar') notifySuccess(t("machinery.abastecimentoConfirmado", "Abastecimento confirmado"), t("machinery.confirmadoBaixadosDoEstoque", "{{numero}} confirmado: {{quantidade}} baixados do estoque.{{repetido}}", { numero, quantidade, repetido }));
  else notifySuccess(t("machinery.abastecimentoCancelado", "Abastecimento cancelado"), t("machinery.canceladoDevolvidosAosLotesDeOrigem", "{{numero}} cancelado: {{quantidade}} devolvidos aos lotes de origem.{{repetido}}", { numero, quantidade, repetido }));
};

const semSinal = () => typeof navigator !== 'undefined' && navigator.onLine === false;

const perguntarSeGuarda = () =>
  confirmar({
    titulo: t("machinery.semRespostaDoServidor", "Sem resposta do servidor"),
    descricao: t("machinery.guardarEsteAbastecimentoNoAparelhoEleSobe", "Guardar este abastecimento no aparelho? Ele sobe quando a internet voltar, e o saldo do estoque é conferido nessa hora."),
    textoConfirmar: t("machinery.guardar", "Guardar"),
    textoCancelar: t("common.voltar", "Voltar"),
  });

/**
 * @typedef {{ seq: number, assinatura: string, form: any, resposta: { plano: any, bloqueios: any[] }, empresaId: string }} PreviaDoFluxo
 */

/**
 * @param {{
 *   empresaId: string|null,
 *   hoje: string,
 *   podeCriar: boolean,
 *   escopo: string,
 *   onConcluido?: (registro: any, emp: string, tipo: 'confirmar'|'cancelar') => void,
 *   onNaoEncontrado?: () => void,
 *   onGuardado?: () => void,
 * }} p `onConcluido` só é chamado com a empresa ainda selecionada; `onNaoEncontrado`, quando a recusa diz que o
 *   abastecimento sumiu (a tela fecha o registro aberto); `onGuardado`, quando ficou no aparelho esperando a internet.
 */
export function useFluxoAbastecimento({ empresaId, hoje, podeCriar, escopo, onConcluido, onNaoEncontrado, onGuardado }) {
  const queryClient = useQueryClient();
  const [form, setFormEstado] = useState(() => formularioVazio(hoje));
  const setForm = useCallback((/** @type {(f: any) => any} */ atualizar) => setFormEstado(atualizar), []);
  const [erros, setErros] = useState(/** @type {Record<string, string>} */ ({}));
  const limparErro = useCallback((/** @type {string} */ campo) => setErros((e) => (e[campo] ? Object.fromEntries(Object.entries(e).filter(([k]) => k !== campo)) : e)), []);
  const [previa, setPrevia] = useState(/** @type {PreviaDoFluxo | null} */ (null));
  /**
   * A prévia mais recente, por ref: a confirmação lê ESTA (não a do render), para quem confirma logo depois da prévia (a
   * função de confirmar do render anterior ainda veria a prévia antiga). Sempre igual a `previa`.
   */
  const previaRef = useRef(/** @type {PreviaDoFluxo | null} */ (null));
  const seqPrevia = useRef(0);
  const [previaAberta, setPreviaAberta] = useState(false);
  const [previando, setPreviando] = useState(false);
  const previandoRef = useRef(false);
  const [cancelando, setCancelando] = useState(/** @type {any} */ (null));

  const empresaAtual = useRef(empresaId);
  empresaAtual.current = empresaId;
  /** @param {string|null} emp */
  const daEmpresaAtual = (emp) => Boolean(emp) && emp === empresaAtual.current;

  /** Formulário novo (em branco ou já ligado a um lançamento): sem revisão nem erros. @param {any} inicial */
  const iniciar = useCallback((inicial) => {
    setFormEstado(inicial);
    setErros({});
    previaRef.current = null;
    setPrevia(null);
  }, []);
  /** Troca de empresa: nada da anterior continua aberto. */
  const reiniciar = useCallback(() => {
    previaRef.current = null;
    setPrevia(null);
    setPreviaAberta(false);
    setCancelando(null);
    setErros({});
  }, []);

  /** @param {any} registro @param {string} emp @param {'confirmar'|'cancelar'} tipo */
  const concluirComando = (registro, emp, tipo) => {
    avisarAbastecimentoGravado(queryClient, registro, emp);
    notificarComando(registro, tipo);
    if (!daEmpresaAtual(emp)) return;
    if (tipo === 'confirmar') {
      setPreviaAberta(false);
      previaRef.current = null;
      setPrevia(null);
    } else setCancelando(null);
    onConcluido?.(registro, emp, tipo);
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

  /** D-PROD-691: sem sinal, guarda no aparelho em vez de revisar. @param {string} emp @param {any} snapshot */
  const guardarSemRevisao = async (emp, snapshot) => {
    const r = await guardarAbastecimentoNoAparelho(emp, snapshot);
    if (!avisarGuardado(r)) {
      concluirComando(r, emp, 'confirmar');
      return;
    }
    queryClient.invalidateQueries({ queryKey: [QUERY_RAIZ_ABASTECIMENTOS] });
    if (daEmpresaAtual(emp)) onGuardado?.();
  };

  // ─── Prévia e confirmação ────────────────────────────────────────────
  /** @type {'nenhuma'|'valida'|'invalidada'} */
  const situacaoPrevia = !previa ? 'nenhuma' : previa.assinatura === assinaturaDoFormulario(form) ? 'valida' : 'invalidada';

  /**
   * Pede a revisão ao servidor (sem gravar). `complemento` (D-PROD-359, opcional) são campos que entram no formulário ANTES
   * da prévia — o `apontamento_id` do registro do dia, que a tela cria só depois de validar. A revisão vale para o
   * formulário com o complemento. Devolve a prévia nova, ou null (formulário inválido, sem empresa, recusa ou rede).
   * @param {Record<string, unknown> | null} [complemento]
   * @returns {Promise<PreviaDoFluxo | null>}
   */
  const pedirPrevia = async (complemento = null) => {
    if (!empresaId || !podeCriar || previandoRef.current) return null;
    // Capacidade (litros) do tanque escolhido entre os que aceitam o Produto (opção do servidor): só vale para Produto em L.
    // D-PROD-567: a última leitura do medidor (a que a tela mostra) já barra leitura menor antes da Revisão.
    const bemIdForm = form?.bem?.id ? String(form.bem.id) : null;
    const respostaBem = bemIdForm ? /** @type {any} */ (queryClient.getQueryData(chaveProdutosDoBem(empresaId, bemIdForm))) : null;
    const leituraVigente = respostaBem && String(respostaBem.bem?.id ?? '') === bemIdForm ? (respostaBem.bem?.leitura_vigente ?? null) : null;
    const v = validarFormulario(form, {
      hoje,
      capacidadeLitros: tanqueDoFormulario(form)?.capacidade_litros ?? null,
      unidade: unidadeDoFormulario(form),
      leituraVigente,
      unidadeMedidor: UNIDADE_MEDIDOR[medidorDoFormulario(form)] ?? '',
    });
    setErros(v.erros);
    if (Object.keys(v.erros).length) {
      notifyWarning(t("common.atencao", "Atenção"), t("machinery.reviseOsCamposDestacados", "Revise os campos destacados."));
      return null;
    }
    previandoRef.current = true;
    setPreviando(true);
    const emp = empresaId;
    const snapshot = complemento ? { ...form, ...complemento } : form;
    const assinatura = assinaturaDoFormulario(snapshot);
    let guardando = false;
    try {
      if (complemento) setFormEstado((f) => ({ ...f, ...complemento }));
      if (semSinal()) {
        guardando = true;
        await guardarSemRevisao(emp, snapshot);
        return null;
      }
      const resposta = await previaDoAbastecimento(emp, snapshot);
      if (!daEmpresaAtual(emp)) return null;
      seqPrevia.current += 1;
      const nova = { seq: seqPrevia.current, assinatura, form: snapshot, resposta, empresaId: emp };
      previaRef.current = nova;
      setPrevia(nova);
      // Bloqueio que muda a verdade da tela (aceite retirado, Produto inativo, tanque inativo…) relê como a
      // recusa da confirmação: a reconciliação do formulário tira a escolha que saiu e oferece a nova.
      const unidadeServidor = resposta.plano?.produto?.unidade_principal_estoque ?? null;
      if ((Array.isArray(resposta.bloqueios) ? resposta.bloqueios : []).some((b) => RELER_NOS_ERROS.has(String(b?.code ?? '')))) {
        queryClient.invalidateQueries({ queryKey: [QUERY_RAIZ_ABASTECIMENTOS] });
        queryClient.invalidateQueries({ queryKey: CHAVE_OPCOES_ABASTECIMENTO });
      } else if (unidadeServidor && unidadeServidor !== (snapshot.produto?.unidade_principal_estoque ?? null)) {
        // Sem bloqueio, mas a unidade do Produto que o servidor leu agora difere da opção do formulário (L ↔ KG):
        // relê só as opções do bem (a reconciliação reaplica a opção nova; a revisão já mostra a unidade do servidor).
        queryClient.invalidateQueries({ queryKey: chaveProdutosDoBem(emp, snapshot.bem?.id ? String(snapshot.bem.id) : null) });
      }
      setPreviaAberta(true);
      return nova;
    } catch (erro) {
      // O servidor não respondeu à revisão. Ela não grava nada, então guardar agora não duplica. Sem sinal nenhum (caiu no
      // meio), guarda direto; sinal fraco, pergunta.
      if (!guardando && classificarFalhaDeEnvio(erro) === 'rede' && daEmpresaAtual(emp) && (semSinal() || (await perguntarSeGuarda()))) {
        await guardarSemRevisao(emp, snapshot).catch((e) => notifyWarning(t("common.atencao", "Atenção"), mensagemErroAbastecimento(e, t("machinery.naoFoiPossivelGuardarNoAparelhoNada", "Não foi possível guardar no aparelho. Nada foi gravado."))));
        return null;
      }
      reagirAoErro(erro, emp);
      notifyWarning(t("common.atencao", "Atenção"), mensagemErroAbastecimento(erro, t("machinery.naoFoiPossivelCalcularARevisaoNada", "Não foi possível calcular a revisão. Nada foi gravado.")));
      return null;
    } finally {
      previandoRef.current = false;
      setPreviando(false);
    }
  };

  /** @param {unknown} _arg @param {{ retentativa: boolean }} opcoes */
  const confirmarDaPrevia = async (_arg, { retentativa }) => {
    const p = previaRef.current;
    if (!p) return;
    const emp = p.empresaId;
    try {
      const registro = await confirmarAbastecimento(emp, p.form, p.resposta.plano, { escopo, retentativa });
      concluirComando(registro, emp, 'confirmar');
      // D-PROD-282: o servidor nunca recusa lote vencido; quando o abastecimento saiu de um, avisa.
      const alertaVencido = mensagemDeLoteVencido(/** @type {any} */ (registro)?.avisos);
      if (alertaVencido) notifyWarning(t("machinery.loteVencido", "Lote vencido"), alertaVencido);
    } catch (erro) {
      reagirAoErro(erro, emp);
      throw erro;
    }
  };

  /** "Consultar" depois do resultado incerto: procura o abastecimento pela chave pendente. */
  const consultarConfirmacao = async () => {
    const emp = previa?.empresaId ?? empresaId;
    if (!emp) return t("machinery.selecioneAFazenda", "Selecione a fazenda.");
    const pendencia = pendenciaDoAbastecimento(escopo, ACAO_CONFIRMAR, emp, ALVO_NOVO_ABASTECIMENTO);
    if (!pendencia) return t("machinery.naoHaEnvioPendenteDesteAbastecimentoConfira", "Não há envio pendente deste abastecimento: confira a lista.");
    try {
      const pagina = await listarAbastecimentosPagina(emp, { operationId: pendencia.operation_id, limit: 1 });
      const achado = pagina.items?.[0];
      if (!achado?.id) return t("machinery.oEnvioNaoFoiGravadoVocePode", "O envio não foi gravado. Você pode repetir o mesmo envio.");
      // A pendência só sai DEPOIS do detalhe: se ele falhar, repetir manda a MESMA chave (replay), nunca um 2º abastecimento.
      let registro;
      try {
        registro = await detalharAbastecimento(emp, String(achado.id));
      } catch {
        const numero = achado.numero ? ` nº ${achado.numero}` : '';
        return t("machinery.oAbastecimentoFoiGravadoMasNaoFoi", "O abastecimento{{numero}} foi gravado, mas não foi possível abri-lo agora. Consulte de novo ou abra pela lista; repetir o mesmo envio não grava outro.", { numero });
      }
      limparPendenciaDoAbastecimento(escopo, ACAO_CONFIRMAR, emp, ALVO_NOVO_ABASTECIMENTO);
      concluirComando(registro, emp, 'confirmar');
      return null;
    } catch (erro) {
      return mensagemErroAbastecimento(erro, t("machinery.naoFoiPossivelConsultarAgoraTenteDe", "Não foi possível consultar agora. Tente de novo."));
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
      concluirComando(r, emp, 'cancelar');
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
      concluirComando(atual, emp, 'cancelar');
      return null;
    } catch (erro) {
      return mensagemErroAbastecimento(erro, t("machinery.naoFoiPossivelConsultarAgoraTenteDe", "Não foi possível consultar agora. Tente de novo."));
    }
  };

  // Posto externo: a revisão mostra o valor da nota digitado (o servidor não baixa estoque).
  const formDaPrevia = previa?.form ?? null;
  const custoExternoDaPrevia = formDaPrevia && ehExterno(formDaPrevia) ? canonicoDoDigitado(formDaPrevia.custo_total, LIMITES_CUSTO_EXTERNO) : null;

  return {
    form,
    setForm,
    iniciar,
    reiniciar,
    erros,
    limparErro,
    previa,
    previaAberta,
    setPreviaAberta,
    previando,
    situacaoPrevia,
    pedirPrevia,
    confirmarDaPrevia,
    consultarConfirmacao,
    origemDaPrevia: formDaPrevia?.origem ?? null,
    custoExternoDaPrevia,
    cancelando,
    setCancelando,
    enviarCancelamento,
    consultarCancelamento,
  };
}
