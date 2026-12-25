/**
 * D-PROD-760 — o lançamento único do abastecimento: o MESMO fluxo no menu Abastecimentos e no mapa.
 *
 * Lê as opções numa resposta só (serve sem internet), guarda o formulário e grava direto, sem a janela de revisão: a
 * recusa aparece no campo dela, e o que pede certeza (medidor quebrado, leitura muito acima, abastecimento parecido)
 * vira uma pergunta. Sem sinal, fica no aparelho e sobe depois com o mesmo código, sem duplicar. Com `registro`, corrige
 * o próprio abastecimento (só com internet: a versão gravada tem de ser a que a tela leu).
 * D-PROD-875: os campos criados no MAK Studio (`mais`) entram no mesmo envio; o bloco deles diz o que mudou (`maisRef`).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { confirmar } from '@/lib/maikeConfirmar';
import { notifySuccess, notifyWarning } from '@/lib/maikeNotify';
import { lerErroGestao } from '@/lib/gestaoErros';
import { mensagemErroAbastecimento } from '@/lib/patrimonioErros';
import { mensagemDeLoteVencido } from '@/lib/estoqueLotesRegras';
import { UNIDADE_MEDIDOR, formatarLeitura, formatarQuantidade, medidorExigeLeitura } from '@/lib/abastecimentoRegras';
import {
  CAMPO_DO_SERVIDOR,
  SEM_OPCOES,
  completar,
  confirmacaoPedida,
  corpoDoLancamento,
  erroDaLeitura,
  lancamentoDoRegistro,
  lancamentoNovo,
  medidorDo,
  mudancasDaCorrecao,
  opcoesComORegistro,
  validarLancamento,
} from '@/lib/abastecimentoLancamento';
import { CHAVE_OPCOES_ABASTECIMENTO, QUERY_RAIZ_ABASTECIMENTOS, avisarAbastecimentoGravado } from '@/hooks/useFluxoAbastecimento';
import { useMaisCampos } from '@/hooks/useMaisCampos';
import { corrigirAbastecimento, lancarAbastecimento, opcoesDoLancamento, ultimaLeituraDoBem } from '@/services/abastecimentoService';
import { avisarGuardado } from '@/services/lancamentosNoAparelhoService';
import { t } from '@/lib/i18n';

/** A pergunta de cada confirmação. @param {string} qual @param {any} detalhes @param {string} unidade */
const perguntar = (qual, detalhes, unidade) => {
  if (qual === 'sem_leitura') {
    return confirmar({
      titulo: t("machinery.gravarSemALeitura", "Gravar sem a leitura?"),
      descricao: t("machinery.useSoSeOMedidorEstaQuebrado", "Use só se o medidor está quebrado. Sem a leitura, este abastecimento não entra na conta do consumo."),
      textoConfirmar: t("machinery.gravarSemLeitura", "Gravar sem leitura"),
      textoCancelar: t("common.voltar", "Voltar"),
    });
  }
  if (qual === 'confirmar_salto') {
    return confirmar({
      titulo: t("machinery.leituraMuitoAcimaDaUltima", "Leitura muito acima da última"),
      descricao: t("machinery.desdeAUltimaLeituraPassaramConfira", "Desde a última leitura passaram {{uso}} {{unidade}}. A leitura está certa?", { uso: formatarLeitura(detalhes?.uso), unidade }),
      textoConfirmar: t("machinery.estaCerta", "Está certa"),
      textoCancelar: t("machinery.corrigirALeitura", "Corrigir a leitura"),
    });
  }
  return confirmar({
    titulo: t("machinery.jaHaUmAbastecimentoParecido", "Já há um abastecimento parecido"),
    descricao: t("machinery.oAbastecimentoNoMesmoDiaEDe", "O nº {{numero}}, no mesmo dia e na mesma máquina, é de {{quantidade}}. Este é outro abastecimento?", { numero: detalhes?.numero ?? '', quantidade: formatarQuantidade(detalhes?.quantidade, detalhes?.unidade) }),
    textoConfirmar: t("machinery.simEOutro", "Sim, é outro"),
    textoCancelar: t("common.voltar", "Voltar"),
  });
};

/** Chave das opções (prefixo da tela: gravar relê). @param {string|null} empresaId */
export const chaveOpcoesDoLancamento = (empresaId) => [QUERY_RAIZ_ABASTECIMENTOS, 'opcoes-do-lancamento', empresaId];

/**
 * @param {{
 *   empresaId: string|null, hoje: string, aberto?: boolean,
 *   maquinaServicoId?: string|null,   // no mapa: a máquina já está numa atividade
 *   registro?: any,                   // corrigir: o detalhe do abastecimento
 *   onGravado: (registro: any) => void, onGuardado: () => void,
 * }} p
 */
export function useLancamentoAbastecimento({ empresaId, hoje, aberto = true, maquinaServicoId = null, registro = null, onGravado, onGuardado }) {
  const queryClient = useQueryClient();
  const opcoesQuery = useQuery({
    queryKey: chaveOpcoesDoLancamento(empresaId),
    queryFn: () => opcoesDoLancamento(empresaId),
    enabled: Boolean(empresaId && aberto),
    staleTime: 15 * 1000,
  });
  const opcoes = useMemo(() => opcoesComORegistro(opcoesQuery.data ?? SEM_OPCOES, registro), [opcoesQuery.data, registro]);
  const [form, setForm] = useState(() => (registro ? lancamentoDoRegistro(registro) : lancamentoNovo(hoje, opcoes, maquinaServicoId)));
  const [erros, setErros] = useState(/** @type {Record<string, string>} */ ({}));
  const [gravando, setGravando] = useState(false);
  const gravandoRef = useRef(false);
  const { mais } = useMaisCampos('abastecimento');
  const maisRef = useRef(/** @type {import('@/components/makStudio/maisCampos').ControleDoBloco|null} */ (null));

  // As opções chegaram: o que só tem uma já vem escolhido, sem mexer no que a pessoa já preencheu.
  const chegaram = opcoesQuery.isSuccess;
  const preenchido = useRef(false);
  useEffect(() => {
    if (!chegaram || preenchido.current || registro) return;
    preenchido.current = true;
    setForm((f) => (maquinaServicoId && !f.maquina_servico_id ? lancamentoNovo(f.data_operacional, opcoes, maquinaServicoId) : completar(f, opcoes)));
  }, [chegaram, opcoes, registro, maquinaServicoId]);

  const tipoMedidor = medidorDo(form, opcoes);
  const unidadeMedidor = UNIDADE_MEDIDOR[tipoMedidor] ?? '';
  const medidorQuery = useQuery({
    queryKey: [QUERY_RAIZ_ABASTECIMENTOS, 'ultima-leitura', empresaId, form.bem_id],
    queryFn: () => ultimaLeituraDoBem(empresaId, form.bem_id),
    enabled: Boolean(empresaId && aberto && form.bem_id && medidorExigeLeitura(tipoMedidor)),
    staleTime: 15 * 1000,
  });
  // Corrigindo, a última leitura pode ser a do próprio registro: quem confere é o servidor.
  const ultima = !registro && medidorQuery.data?.leitura ? medidorQuery.data : null;

  /** @param {(f: any) => any} como @param {string[]} [campos] os erros que saem da tela */
  const mudar = (como, campos = []) => {
    setForm(como);
    if (campos.length) setErros((e) => (campos.some((c) => e[c]) ? Object.fromEntries(Object.entries(e).filter(([k]) => !campos.includes(k))) : e));
  };

  /** Ao sair do campo, a leitura menor que a última já é dita (D-PROD-567), sem esperar o ✓. */
  const conferirLeitura = () => {
    const abaixo = erroDaLeitura(form, ultima, unidadeMedidor);
    if (abaixo) setErros((e) => ({ ...e, medidor_leitura: abaixo }));
  };

  /** Corrigindo, o que a pessoa mudou nos campos da tela. @param {Record<string, any>} corpo */
  const oQueMudou = (corpo) => mudancasDaCorrecao(corpo, corpoDoLancamento(String(empresaId), lancamentoDoRegistro(registro), opcoes));

  /** @param {Record<string, any>} corpo @param {Record<string, any>} doStudio o que mudou nos campos criados */
  const enviar = (corpo, doStudio) => {
    const maquina = opcoes.maquinas.find((m) => String(m.id) === String(corpo.bem_id)) ?? null;
    const produto = opcoes.combustiveis.find((c) => String(c.id) === String(corpo.produto_id)) ?? null;
    if (!registro) return lancarAbastecimento({ ...corpo, ...doStudio }, { bem: maquina, produto, unidade: produto?.unidade ?? null, responsavel: opcoes.responsaveis.find((r) => String(r.id) === String(corpo.responsavel_id)) ?? null });
    const mudancas = oQueMudou(corpo);
    return mudancas || doStudio.extras ? corrigirAbastecimento(empresaId, registro, { ...mudancas, ...doStudio }) : Promise.resolve(null);
  };

  const gravar = async () => {
    if (!empresaId || gravandoRef.current) return;
    // O que falta nos campos criados já fica vermelho lá.
    const doStudio = maisRef.current ? maisRef.current.conferir() : {};
    // Corrigindo só os campos criados, o resto fica como está: um registro antigo sem responsável ou sem leitura não impede.
    const soDoStudio = Boolean(registro && doStudio?.extras && !oQueMudou(corpoDoLancamento(empresaId, form, opcoes)));
    const { erros: achados, semLeitura } = soDoStudio ? { erros: {}, semLeitura: false } : validarLancamento(form, opcoes, { hoje, ultima });
    setErros(achados);
    if (Object.keys(achados).length || !doStudio) {
      notifyWarning(t("common.atencao", "Atenção"), t("machinery.reviseOsCamposDestacados", "Revise os campos destacados."));
      return;
    }
    gravandoRef.current = true;
    setGravando(true);
    /** @type {Record<string, boolean>} */
    const confirmacoes = {};
    try {
      if (semLeitura) {
        const jaEra = registro && !registro.medidor?.leitura;
        if (!jaEra && !(await perguntar('sem_leitura', null, unidadeMedidor))) {
          setErros({ medidor_leitura: t("machinery.informeALeituraDoMedidor", "Informe a leitura do medidor.") });
          return;
        }
        confirmacoes.sem_leitura = true;
      }
      // Cada volta é uma confirmação que a pessoa deu; o servidor não gravou nada nas anteriores.
      for (;;) {
        try {
          const r = /** @type {any} */ (await enviar(corpoDoLancamento(empresaId, form, opcoes, confirmacoes), doStudio));
          if (!r) notifySuccess(t("machinery.nadaMudouNoRegistro", "Nada mudou"), t("machinery.oAbastecimentoContinuaComoEstava", "O abastecimento continua como estava."));
          else if (avisarGuardado(r)) {
            queryClient.invalidateQueries({ queryKey: [QUERY_RAIZ_ABASTECIMENTOS] });
            onGuardado();
            return;
          } else {
            avisarAbastecimentoGravado(queryClient, r, empresaId);
            notifySuccess(
              registro ? t("machinery.abastecimentoCorrigido", "Abastecimento corrigido") : t("common.abastecimento", "Abastecimento"),
              t("machinery.numeroEQuantidadeDoAbastecimento", "Nº {{numero}}: {{quantidade}}.", { numero: r.numero ?? '', quantidade: formatarQuantidade(r.quantidade, r.unidade) }),
            );
            const vencido = mensagemDeLoteVencido(r.avisos);
            if (vencido) notifyWarning(t("machinery.loteVencido", "Lote vencido"), vencido);
          }
          onGravado(r ?? registro);
          return;
        } catch (erro) {
          const lido = lerErroGestao(erro);
          const pedida = confirmacaoPedida(lido);
          if (!pedida || confirmacoes[pedida]) throw erro;
          if (!(await perguntar(pedida, lido.details, unidadeMedidor))) return;
          confirmacoes[pedida] = true;
        }
      }
    } catch (erro) {
      const { field } = lerErroGestao(erro);
      const mensagem = mensagemErroAbastecimento(erro, t("machinery.naoFoiPossivelGravarOAbastecimento", "Não foi possível gravar o abastecimento. Nada foi gravado."));
      const campo = CAMPO_DO_SERVIDOR[String(field ?? '')];
      if (campo) setErros({ [campo]: mensagem });
      notifyWarning(t("common.atencao", "Atenção"), mensagem);
      // As opções podem ter mudado desde que a tela abriu (depósito, atividade concluída, produto inativado).
      queryClient.invalidateQueries({ queryKey: chaveOpcoesDoLancamento(empresaId) });
      queryClient.invalidateQueries({ queryKey: CHAVE_OPCOES_ABASTECIMENTO });
    } finally {
      gravandoRef.current = false;
      setGravando(false);
    }
  };

  return { form, mudar, conferirLeitura, erros, opcoes, opcoesQuery, ultima, tipoMedidor, unidadeMedidor, gravar, gravando, corrigindo: Boolean(registro), daAtividade: Boolean(maquinaServicoId), registro, mais, maisRef };
}
