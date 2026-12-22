import React, { useEffect, useMemo, useRef, useState } from "react";
import { DENSIDADE_BASE1 } from "@/components/cadastro/base1/B1Field";
import { CheckCircle2, Save, Trash2 } from "lucide-react";
import Base1PanelTabs from "@/components/cadastro/base1/Base1PanelTabs";
import CadastroFormShell from "@/components/cadastro/base1/CadastroFormShell";
import { AvisoGestao, CampoSelect, CampoTexto, CartaoForm } from "@/components/gestao/GestaoFormParts";
import SeletorPaginadoGestao from "@/components/financeiroGestao/SeletorPaginadoGestao";
import CamposDespesasEntrada from "@/components/estoque/CamposDespesasEntrada";
import CamposAjuste from "@/components/valores/CamposAjuste";
import ResumoDeValores from "@/components/valores/ResumoDeValores";
import { AJUSTE_EM_PERCENTUAL } from "@/lib/ajusteDigitado";
import { CampoDia, CampoNumero, EscolhaSegmentada, ValorCalculado } from "@/components/financeiroGestao/CamposLancamento";
import { SecaoItens, SecaoParcelas, SecaoRateio, SecaoRateioPorItem } from "@/components/financeiroGestao/SecoesLancamento";
import { DialogoEscopoPorItem } from "@/components/financeiroGestao/DialogosLancamento";
import {
  aceitaDespesas,
  alvoDaReferencia,
  alvoDoErroDoRateioPorItem,
  calcularResumo,
  comPesoGravado,
  contextoDasDespesas,
  descreverMudancasFisicas,
  entrarNoPorItem,
  formularioDeDuplicacao,
  formularioDoDetalhe,
  formularioVazio,
  geralEmBranco,
  inicializacaoProporcional,
  itemVazio,
  linhasDoItem,
  mercadoriasDaCorrecao,
  montarDocumento,
  mudancasFisicas,
  rateioVazio,
  temDadosPorItem,
  voltarAoGeral,
} from "@/components/financeiroGestao/lancamentoModelo";
import { lerErroGestao, mensagemDoMotivo, mensagemErroGestao } from "@/lib/gestaoErros";
import { LIMITES, comparar, formatarMoeda, simboloDaMoeda } from "@/lib/dinheiroDecimal";
import { confirmar } from "@/lib/maikeConfirmar";
import { notifyInfo, notifyWarning } from "@/lib/maikeNotify";
import { ROTULO_METODO, buscarOpcoesLancamento } from "@/services/operacaoFinanceiraService";
import { EFEITO_NENHUM, EFEITO_VINCULADO, documentoLigado, efeitoNoEstoque } from "@/lib/vinculoEstoqueRegras";
import SimNao from "@/components/common/SimNao";
import { useCelular } from "@/components/common/MobileSheet";

import { B1LinhaAcao, B1TextoDeApoio } from "@/components/cadastro/base1/B1Linha";
import { B1LinhaValor } from "@/components/cadastro/base1/B1Linhas";
import { t, tn } from "@/lib/i18n";
import { semFechoDeComando } from "@/lib/i18n/frases";
export const FORMULARIO_LANCAMENTO_ID = "formulario-lancamento-financeiro-base1";

const PAPEIS = /** @type {Record<string, string>} */ ({
  get fornecedor() { return t("inventory.fornecedor2", "fornecedor"); },
  get cliente() { return t("inventory.cliente2", "cliente"); },
  get prestador_servico() { return t("inventory.prestadorDeServico", "prestador de serviço"); },
  get transportador() { return t("inventory.transportador", "transportador"); },
  get funcionario() { return t("inventory.funcionario2", "funcionário"); },
  get outros() { return t("inventory.outros", "outros"); },
});

/** Rótulos dos campos para o aviso "revise os campos". */
const ROTULOS_ERRO = /** @type {Record<string, string>} */ ({
  get parceiro() { return t("inventory.parceiro", "Parceiro"); },
  get data_emissao() { return t("inventory.emissao", "Emissão"); },
  get data_operacional() { return t("inventory.dataOperacional", "Data operacional"); },
  get efeito_fisico_confirmado() { return t("inventory.declaracaoDaMercadoria", "Declaração da mercadoria"); },
  get valor_bruto() { return t("inventory.valor3", "Valor"); },
  get valor_desconto() { return t("inventory.desconto", "Desconto"); },
  get valor_acrescimo() { return t("inventory.acrescimo", "Acréscimo"); },
  get total() { return t("inventory.total2", "Total"); },
  get despesas() { return t("inventory.despesas", "Despesas"); },
  get itens() { return t("inventory.itens2", "Itens"); },
  get rateio() { return t("inventory.rateio", "Rateio"); },
  get rateio_itens() { return t("inventory.rateioPorItem", "Rateio por item"); },
  get parcelas() { return t("inventory.parcelas2", "Parcelas"); },
  get prazo_vencimento() { return t("inventory.vencimento", "Vencimento"); },
});

/** @param {string} chave */
const rotuloDoErro = (chave) => {
  const [raiz, indice, sub, subindice] = chave.split(".");
  // Rateio POR ITEM (D-PROD-156): aponta o item E a linha.
  if (raiz === "itens" && indice != null && sub === "rateios" && subindice != null) return t("inventory.itemLinhaDoRateio", "Item {{indice}}, linha {{subindice}} do rateio", { indice: Number(indice) + 1, subindice: Number(subindice) + 1 });
  if (raiz === "itens" && indice != null && sub === "rateio") return t("inventory.itemRateio", "Item {{indice}}, rateio", { indice: Number(indice) + 1 });
  if (raiz === "itens" && indice != null) return t("inventory.item2", "Item {{indice}}", { indice: Number(indice) + 1 });
  if (raiz === "rateios" && indice != null) return t("inventory.rateioLinha", "Rateio, linha {{indice}}", { indice: Number(indice) + 1 });
  if (raiz === "despesas" && indice != null) return t("inventory.despesa2", "Despesa {{indice}}", { indice: Number(indice) + 1 });
  if (raiz === "parcelas" && indice != null) return t("inventory.parcela2", "Parcela {{indice}}", { indice: Number(indice) + 1 });
  return ROTULOS_ERRO[raiz] ?? raiz;
};

/**
 * Formulário do lançamento (D-PROD-155) em 6 seções: Tipo, Dados gerais,
 * Itens, Rateio, Vencimentos e Prévia/confirmação. O rascunho é um documento
 * COMPLETO (o servidor valida tudo no POST/PUT, §8.3).
 *
 * @param {{
 *   empresaId: string|null,
 *   perfil: { locale: string, moeda: string, moeda_casas: number, metodos_permitidos: string[] },
 *   hoje: string,
 *   fusoConfigurado: boolean,
 *   initialData?: any,
 *   readOnly?: boolean,
 *   onSubmit: (doc: Record<string, unknown>) => void,
 *   onConfirmar?: ((p: { doc: Record<string, unknown>|null, alterado: boolean }) => void) | null,
 *   onDescartar?: (() => void) | null,
 *   ocupado?: boolean,
 *   erroServidor?: { erro: unknown, seq: number } | null,
 *   duplicarDe?: { detalhe: any, numero: string|null } | null,
 *   retificacao?: { efeitoFisicoPermitido: boolean, motivos: any[] } | null,
 *   onRetificar?: ((p: { doc: Record<string, unknown>, semEstoque: boolean, mudaEstoque: boolean, diferencas: Array<{ item: number|null, campo: string }>, mercadorias: Array<Record<string, any>> }) => void) | null,
 * }} props
 *   `erroServidor`: a última recusa do servidor ao gravar este formulário; no
 *   rateio POR ITEM (`details.indice` + `subindice`) ela aparece no campo exato,
 *   e a recusa de referência (parceiro, produto, local, natureza, centro) no
 *   seletor dela.
 *   `duplicarDe` (D-PROD-158): formulário NOVO pré-preenchido com o DETALHE do
 *   servidor (nada é gravado até "Salvar"); nº do documento vazio e declaração
 *   física desmarcada.
 *   `retificacao` (D-PROD-158): o MESMO formulário corrige um CONFIRMADO;
 *   "Salvar alterações" entrega o DOC em `onRetificar` (a tela pede o motivo).
 */
export default function FormularioLancamento({
  empresaId,
  perfil,
  hoje,
  fusoConfigurado,
  initialData = null,
  readOnly = false,
  onSubmit,
  onConfirmar = null,
  onDescartar = null,
  ocupado = false,
  erroServidor = null,
  duplicarDe = null,
  retificacao = null,
  onRetificar = null,
}) {
  const locale = perfil.locale;
  const moeda = perfil.moeda;
  const casas = perfil.moeda_casas;
  const editando = Boolean(initialData?.id);
  const corrigindo = editando && Boolean(retificacao);
  const [form, setForm] = useState(() => {
    if (duplicarDe?.detalhe) return formularioDeDuplicacao(duplicarDe.detalhe, { locale, casas, hoje });
    return initialData?.id ? formularioDoDetalhe(initialData, { locale, casas, hoje }) : formularioVazio({ hoje });
  });
  const [tentou, setTentou] = useState(false);
  // No celular, Salvar fica só no topo (D-PROD-467): o "Salvar alterações" do corpo some (D-PROD-568).
  const celular = useCelular();
  // Correção de confirmado: produto já recebido em SACO usa o peso GRAVADO, como o servidor (D-PROD-158, revisão TELA-01).
  const resumo = useMemo(
    () => calcularResumo(corrigindo ? comPesoGravado(form, initialData) : form, { locale, casas, hoje, moeda }),
    [corrigindo, initialData, form, locale, casas, hoje, moeda],
  );

  // Documento como foi carregado: "Confirmar" só regrava (PUT) se algo mudou (§8.7).
  const docInicial = useRef(/** @type {string|null} */ (null));
  if (docInicial.current === null) {
    docInicial.current = editando && resumo.valido ? JSON.stringify(montarDocumento(form, resumo, { edicao: editando })) : "";
  }

  const c = { locale, moeda, casas };

  // Recusa do servidor no rateio POR ITEM: o índice/subíndice viram a CHAVE do
  // item e da linha (o estado vive na chave); a mensagem fica no campo exato até
  // o formulário mudar. O índice é o do CORPO ENVIADO: durante o PUT/POST o
  // formulário segue editável (mover/remover item ou linha), então ele é lido
  // pelo retrato das chaves tirado no envio, nunca pela posição atual.
  const formRef = useRef(form);
  formRef.current = form;
  const retratoEnviado = useRef(/** @type {Array<{ chave: string, linhas: string[] }> | null} */ (null));
  const retratoRateios = useRef(/** @type {string[] | null} */ (null));
  const retratar = (/** @type {any} */ f) => {
    retratoEnviado.current = f.itens.map((/** @type {any} */ i) => ({ chave: String(i.chave), linhas: linhasDoItem(f, i.chave).map((l) => String(l.chave)) }));
    retratoRateios.current = f.rateios.map((/** @type {any} */ r) => String(r.chave));
  };
  const seqVisto = useRef(erroServidor?.seq ?? 0);
  const [erroDoServidor, setErroDoServidor] = useState(
    /** @type {{ form: any, itemChave: string, linhaChave: string|null, campo: string, mensagem: string } | null} */ (null),
  );
  // Recusa de REFERÊNCIA (D-PROD-158, ex.: cópia com parceiro inativo): o campo
  // é apontado pela chave do item/linha até o formulário mudar.
  const [erroDeReferencia, setErroDeReferencia] = useState(
    /** @type {{ form: any, tipo: 'parceiro'|'item'|'rateio', chave: string|null, campo: string, mensagem: string } | null} */ (null),
  );
  useEffect(() => {
    if (!erroServidor || erroServidor.seq <= seqVisto.current) return;
    seqVisto.current = erroServidor.seq;
    const f = formRef.current;
    const lido = lerErroGestao(erroServidor.erro);
    const referencia = alvoDaReferencia(lido);
    if (referencia) {
      // A mensagem cita o campo; o fecho dos comandos ("Nada foi gravado.") fica no aviso do topo.
      const mensagem = semFechoDeComando(mensagemErroGestao(erroServidor.erro, t("inventory.oServidorRecusouEsteCampo", "O servidor recusou este campo."), { locale, moeda, casas }));
      if (referencia.tipo === "parceiro") {
        setErroDeReferencia({ form: f, tipo: "parceiro", chave: null, campo: "parceiro", mensagem });
        return;
      }
      const chaves = referencia.tipo === "item" ? retratoEnviado.current?.map((x) => x.chave) ?? f.itens.map((/** @type {any} */ i) => i.chave) : retratoRateios.current ?? f.rateios.map((/** @type {any} */ r) => r.chave);
      const chave = chaves[referencia.indice] ?? null;
      if (chave) setErroDeReferencia({ form: f, tipo: referencia.tipo, chave: String(chave), campo: referencia.campo, mensagem });
      return;
    }
    const alvo = alvoDoErroDoRateioPorItem(lido);
    if (!alvo || f.rateio_escopo !== "POR_ITEM") return;
    // Sem retrato (recusa que não veio de um envio deste formulário), vale a posição atual.
    const enviado = retratoEnviado.current ? retratoEnviado.current[alvo.indice] ?? null : { chave: f.itens[alvo.indice]?.chave, linhas: null };
    const k = enviado ? f.itens.findIndex((/** @type {any} */ i) => i.chave === enviado.chave) : -1;
    if (k < 0) return; // o item recusado foi removido enquanto o envio estava no ar
    const item = f.itens[k];
    const linhas = linhasDoItem(f, item.chave);
    const linhaChave = alvo.subindice == null ? null : enviado?.linhas ? enviado.linhas[alvo.subindice] ?? null : linhas[alvo.subindice]?.chave ?? null;
    const j = linhaChave ? linhas.findIndex((l) => l.chave === linhaChave) : -1;
    const linha = j >= 0 ? linhas[j] : null;
    // Linha única (100% automático) não tem campo de valor/percentual: o erro fica no item.
    const naLinha = Boolean(linha) && !(linhas.length === 1 && (alvo.campo === "valor" || alvo.campo === "percentual"));
    // A mensagem cita a posição ATUAL do item e da linha (não a do corpo enviado).
    const { indice: _i, subindice: _j, ...outros } = lido.details;
    const atual = { code: lido.code, details: { ...outros, field: lido.field, reason: lido.reason, indice: k, ...(naLinha ? { subindice: j } : {}) } };
    setErroDoServidor({
      form: f,
      itemChave: item.chave,
      linhaChave: naLinha && linha ? linha.chave : null,
      campo: naLinha ? alvo.campo : "rateio",
      mensagem: mensagemErroGestao(atual, t("inventory.oServidorRecusouORateioDesteItem", "O servidor recusou o rateio deste item."), { locale, moeda, casas }),
    });
  }, [erroServidor, locale, moeda, casas]);
  let chaveErroServidor = null;
  if (erroDoServidor && erroDoServidor.form === form) {
    const k = form.itens.findIndex((/** @type {any} */ i) => i.chave === erroDoServidor.itemChave);
    const j = erroDoServidor.linhaChave ? linhasDoItem(form, erroDoServidor.itemChave).findIndex((l) => l.chave === erroDoServidor.linhaChave) : -1;
    if (k >= 0) chaveErroServidor = j >= 0 ? `itens.${k}.rateios.${j}.${erroDoServidor.campo}` : `itens.${k}.rateio`;
  }

  let chaveErroReferencia = null;
  if (erroDeReferencia && erroDeReferencia.form === form) {
    if (erroDeReferencia.tipo === "parceiro") chaveErroReferencia = "parceiro";
    else if (erroDeReferencia.tipo === "item") {
      const k = form.itens.findIndex((/** @type {any} */ i) => i.chave === erroDeReferencia.chave);
      if (k >= 0) chaveErroReferencia = `itens.${k}.${erroDeReferencia.campo}`;
    } else {
      const k = form.rateios.findIndex((/** @type {any} */ r) => r.chave === erroDeReferencia.chave);
      if (k >= 0) chaveErroReferencia = `rateios.${k}.${erroDeReferencia.campo}`;
    }
  }

  const erroDe = (/** @type {string} */ chave) => {
    const e = resumo.erros[chave];
    if (!e && chave === chaveErroReferencia) return erroDeReferencia?.mensagem;
    if (!e) return chave === chaveErroServidor ? erroDoServidor?.mensagem : undefined;
    // Formato/casas aparecem na hora; "obrigatório" só depois da 1ª tentativa.
    if (tentou || !/^Obrigatório|^Escolha|^Informe|^Inclua|^Descreva|^Confirme/.test(e)) return e;
    return undefined;
  };
  // D-PROD-724: corrigir o lançamento ligado (ou só no financeiro) nunca mexe no estoque.
  const efeitoAntes = corrigindo ? efeitoNoEstoque(initialData) : null;
  const semEstoque = efeitoAntes === EFEITO_VINCULADO || efeitoAntes === EFEITO_NENHUM;
  const ctx = { empresaId, locale, moeda, casas, readOnly, erroDe, efeitoEstoque: efeitoAntes };
  const errosDasDespesas = Object.fromEntries(Object.keys(resumo.erros).filter((k) => k.startsWith("despesas")).map((k) => [k, erroDe(k) ?? ""]));
  const set = (/** @type {string} */ campo, /** @type {unknown} */ valor) => setForm((f) => ({ ...f, [campo]: valor }));

  const simbolo = simboloDaMoeda(moeda);
  const limitesDinheiro = { casas, inteiros: LIMITES.DINHEIRO.inteiros };
  /** D-PROD-721: o desconto ou o acréscimo geral, em valor ou em percentual (cada um no seu campo do formulário). */
  const campoGeral = (/** @type {'desconto'|'acrescimo'} */ campo, /** @type {string} */ rotulo, /** @type {string} */ testId) => {
    const tipo = form[`${campo}_tipo`];
    return {
      rotulo,
      ajuste: { tipo, texto: tipo === AJUSTE_EM_PERCENTUAL ? form[`${campo}_percentual`] : form[`valor_${campo}`] },
      onMudar: (/** @type {{ tipo: string, texto: string }} */ a) =>
        setForm((f) => ({
          ...f,
          [`${campo}_tipo`]: a.tipo,
          [`${campo}_percentual`]: a.tipo === AJUSTE_EM_PERCENTUAL ? a.texto : "",
          [`valor_${campo}`]: a.tipo === AJUSTE_EM_PERCENTUAL ? "" : a.texto,
        })),
      locale,
      limites: limitesDinheiro,
      casasMin: casas,
      simbolo,
      readOnly,
      erro: erroDe(`valor_${campo}`),
      testId,
    };
  };
  /** O resumo da conta: só as linhas que têm valor (a soma dos itens e o total aparecem sempre, fora daqui). */
  const linhasDoResumo = [
    [t("inventory.descontosDosItens", "Descontos dos itens"), "descontos_itens", "− "],
    [t("inventory.acrescimosDosItens", "Acréscimos dos itens"), "acrescimos_itens", "+ "],
    ...(form.desconto_tipo === AJUSTE_EM_PERCENTUAL ? [[t("inventory.valorDoDescontoGeral", "Valor do desconto geral"), "desconto_geral", "− "]] : []),
    ...(form.acrescimo_tipo === AJUSTE_EM_PERCENTUAL ? [[t("inventory.valorDoAcrescimoGeral", "Valor do acréscimo geral"), "acrescimo_geral", "+ "]] : []),
    [t("finance.despesasNesteLancamento", "Despesas neste lançamento"), "despesas_documento", "+ "],
    [t("finance.despesasAParte", "Despesas à parte"), "despesas_externas", ""],
    ...(resumo.valores?.despesas_externas && comparar(resumo.valores.despesas_externas, "0") > 0 ? [[t("inventory.custoTotalDaMercadoria", "Custo total da mercadoria"), "custo_total_aquisicao", ""]] : []),
  ].map(([rotulo, campo, sinal]) => {
    const v = resumo.valores?.[campo];
    return v && comparar(v, "0") > 0 ? { rotulo, valor: `${sinal}${formatarMoeda(v, { locale, moeda, casas })}`, testId: `resumo-${campo.replace(/_/g, "-")}` } : null;
  });

  const trocarDirecao = async (/** @type {string} */ direcao) => {
    const algoEscolhido =
      form.parceiro ||
      form.rateios.some((/** @type {any} */ r) => r.natureza) ||
      form.itens.some((/** @type {any} */ i) => linhasDoItem(form, i.chave).some((r) => r.natureza));
    if (algoEscolhido) {
      const ok = await confirmar({
        titulo: t("inventory.trocarADirecao", "Trocar a direção"),
        descricao:
          direcao === "RECEBER"
            ? t("inventory.trocarParaAReceberLimpaOParceiro", "Trocar para A RECEBER limpa o parceiro e as naturezas escolhidas (a receber usa cliente e natureza de receita). Os itens e valores ficam.")
            : t("inventory.trocarParaAPagarLimpaOParceiro", "Trocar para A PAGAR limpa o parceiro e as naturezas escolhidas (a pagar usa fornecedor e natureza de despesa). Os itens e valores ficam."),
        textoConfirmar: t("inventory.trocar", "Trocar"),
      });
      if (!ok) return;
    }
    setForm((f) => ({
      ...f,
      direcao,
      parceiro: null,
      rateios: f.rateios.map((/** @type {any} */ r) => ({ ...r, natureza: null })),
      rateios_itens: Object.fromEntries(Object.entries(f.rateios_itens ?? {}).map(([k, ls]) => [k, (Array.isArray(ls) ? ls : []).map((r) => ({ ...r, natureza: null }))])),
    }));
  };

  const trocarConteudo = async (/** @type {string} */ conteudo) => {
    // Sem produtos só existe o rateio GERAL (D-PROD-156): sempre, com ou sem itens.
    if (conteudo === "SEM_PRODUTOS" && form.itens.length) {
      const n = form.itens.length;
      const porItemAgora = form.rateio_escopo === "POR_ITEM";
      const ok = await confirmar({
        titulo: t("inventory.lancamentoSemProdutos", "Lançamento sem produtos"),
        descricao: t("inventory.osDesteLancamentoOValorPassaA", "Os {{n}} {{valor}} deste lançamento (o valor passa a ser digitado){{valor2}}. Continuar?", { n, valor: n === 1 ? t("inventory.itemSeraRemovido", "item será removido") : t("inventory.itensSeraoRemovidos", "itens serão removidos"), valor2: porItemAgora ? t("inventory.eAsClassificacoesPorItemSeraoDescartadas", " e as classificações por item serão descartadas (sem produtos o rateio é sempre geral)") : "" }),
        textoConfirmar: t("inventory.tirarOsItens", "Tirar os itens"),
        perigo: true,
      });
      if (!ok) return;
      setForm((f) => ({ ...voltarAoGeral(f), conteudo, itens: [] }));
      return;
    }
    setForm((f) =>
      conteudo === "SEM_PRODUTOS"
        ? { ...voltarAoGeral(f), conteudo }
        : { ...f, conteudo, itens: conteudo === "COM_PRODUTOS" && !f.itens.length ? [itemVazio("MERCADORIA")] : f.itens },
    );
  };

  // Escopo do rateio (D-PROD-156): GERAL ↔ POR_ITEM, nunca em silêncio.
  const [dialogoEscopo, setDialogoEscopo] = useState(false);
  const trocarEscopo = async (/** @type {string} */ escopo) => {
    if (escopo === "POR_ITEM") {
      setDialogoEscopo(true);
      return;
    }
    if (temDadosPorItem(form)) {
      // Depois de salvar por item, o documento não tem mais rateio geral (o
      // formulário recarregado vem com ele em branco): a pergunta diz isso.
      const geral = geralEmBranco(form)
        ? t("inventory.oRateioGeralComecaEmBrancoNao", "O rateio geral começa em branco (não há rateio geral guardado neste formulário).")
        : t("inventory.oRateioGeralVoltaComoEstava", "O rateio geral volta como estava.");
      const ok = await confirmar({
        titulo: t("inventory.voltarAoRateioGeral", "Voltar ao rateio geral"),
        descricao: t("inventory.asClassificacoesPorItemSeraoDescartadasElas", "As classificações por item serão descartadas (elas não são convertidas numa natureza só). {{geral}} Continuar?", { geral }),
        textoConfirmar: t("inventory.descartarEVoltar", "Descartar e voltar"),
        perigo: true,
      });
      if (!ok) return;
    }
    setForm((f) => voltarAoGeral(f));
  };
  const proporcional = dialogoEscopo ? inicializacaoProporcional(form, resumo, { locale, casas }) : null;

  const validar = () => {
    if (resumo.valido) return true;
    setTentou(true);
    const chaves = Object.keys(resumo.erros);
    const nomes = [...new Set(chaves.map(rotuloDoErro))].slice(0, 4).join(", ");
    notifyWarning(t("common.atencao", "Atenção"), t("inventory.reviseOsCampos", { one: "Revise o campo: {{nomes}}{{valor}}.", other: "Revise os campos: {{nomes}}{{valor}}." }, { count: chaves.length, nomes, valor: chaves.length > 4 ? "…" : "" }));
    return false;
  };

  // Correção de confirmado (D-PROD-158): a tela PREVÊ se o estoque muda (a
  // mesma assinatura física do servidor) para o diálogo dizer o efeito; se o
  // servidor já disse que o estoque não pode mudar, o formulário não envia o
  // que ele recusaria.
  const fisico = useMemo(() => (!corrigindo ? null : semEstoque ? { muda: false, diferencas: [], apagados: [] } : mudancasFisicas(initialData, form, resumo)), [corrigindo, semEstoque, initialData, form, resumo]);
  const textoDoEstoqueNaCorrecao = semEstoque
    ? (efeitoAntes === EFEITO_VINCULADO ? t("inventory.estaCorrecaoNaoMexeNoEstoqueO", "Esta correção não mexe no estoque: o lançamento está ligado à {{initialData}}.", { initialData: documentoLigado(initialData) }) : t("inventory.estaCorrecaoNaoMexeNoEstoqueO2", "Esta correção não mexe no estoque: o lançamento é só do financeiro."))
    : fisico?.muda
      ? t("inventory.estaCorrecaoMudaOEstoqueAEntrada", "Esta correção muda o estoque ({{diferencas}}): a entrada/saída anterior será desfeita e uma nova será registrada. Quem decide é o servidor, na gravação.", { diferencas: descreverMudancasFisicas(fisico.diferencas) })
      : t("inventory.estaCorrecaoNaoMudaOEstoqueLotes", "Esta correção não muda o estoque: lotes e movimentos continuam os mesmos. Quem decide é o servidor, na gravação.");
  const fisicoBloqueado = Boolean(corrigindo && retificacao && !retificacao.efeitoFisicoPermitido && fisico?.muda);
  const motivosFisicos = (retificacao?.motivos ?? []).map((/** @type {unknown} */ m) => mensagemDoMotivo(m, { direcao: initialData?.direcao })).join(" ");

  const enviar = (/** @type {React.FormEvent} */ e) => {
    e.preventDefault();
    if (readOnly || ocupado) return;
    if (!validar()) return;
    if (corrigindo) {
      // D-PROD-678: o servidor não tira o lote de uma entrada que não muda; apagado na linha, os dois ficariam diferentes.
      if (fisico && !fisico.muda && fisico.apagados.length) {
        const { item, campo } = fisico.apagados[0];
        notifyWarning(t("common.atencao", "Atenção"), (campo === "lote" ? t("inventory.noItemOLoteNaoPodeFicar", "No item {{item}}, o lote não pode ficar em branco: a mercadoria entrou no estoque com ele. Informe o certo ou volte ao que era.", { item }) : t("inventory.noItemADataDeValidadeNao", "No item {{item}}, a data de validade não pode ficar em branco: a mercadoria entrou no estoque com ela. Informe o certo ou volte ao que era.", { item })));
        return;
      }
      if (fisicoBloqueado && fisico) {
        notifyWarning(
          t("common.atencao", "Atenção"),
          t("inventory.estaCorrecaoMexeriaNoEstoqueOQue", "Esta correção mexeria no estoque ({{diferencas}}), o que não é possível neste lançamento. Volte esses campos ao valor original ou cancele a correção.", { diferencas: descreverMudancasFisicas(fisico.diferencas) }),
        );
        return;
      }
      const doc = montarDocumento(form, resumo, { edicao: editando });
      if (JSON.stringify(doc) === docInicial.current) {
        notifyInfo(t("inventory.nadaParaCorrigir", "Nada para corrigir"), t("inventory.nenhumCampoDoLancamentoFoiAlterado", "Nenhum campo do lançamento foi alterado."));
        return;
      }
      retratar(form);
      // D-PROD-306: os efeitos de estoque da correção (o diálogo pede o lote quando o estoque muda).
      onRetificar?.({ doc, semEstoque, mudaEstoque: Boolean(fisico?.muda), diferencas: fisico?.diferencas ?? [], mercadorias: mercadoriasDaCorrecao(form, resumo) });
      return;
    }
    retratar(form);
    onSubmit(montarDocumento(form, resumo, { edicao: editando }));
  };

  const pedirConfirmacao = () => {
    if (!onConfirmar || ocupado) return;
    if (readOnly) {
      onConfirmar({ doc: null, alterado: false });
      return;
    }
    if (!validar()) return;
    const doc = montarDocumento(form, resumo, { edicao: editando });
    retratar(form);
    onConfirmar({ doc, alterado: !editando || JSON.stringify(doc) !== docInicial.current });
  };

  const comProdutos = form.conteudo === "COM_PRODUTOS";
  const porItem = comProdutos && form.rateio_escopo === "POR_ITEM";
  // POR_ITEM: confirmar só com todos os itens fechados; o aviso aponta o item e a linha.
  const confirmarBloqueado = porItem && !readOnly && !resumo.rateioItens?.fecha;
  const primeiroProblema = confirmarBloqueado ? resumo.rateioItens?.problemas[0] ?? null : null;
  const pagar = form.direcao === "PAGAR";
  const metodos = perfil.metodos_permitidos ?? [];

  const titulo = corrigindo ? t("inventory.corrigirLancamentoConfirmado", "Corrigir lançamento confirmado") : duplicarDe ? t("inventory.novoLancamentoCopia", "Novo lançamento (cópia)") : editando ? t("inventory.editarLancamento", "Editar lançamento") : t("inventory.novoLancamento", "Novo lançamento");
  const [abaAtiva, setAbaAtiva] = useState("tipo");

  const abasLancamento = useMemo(
    () => [
      { id: "tipo", label: t("inventory.n1Tipo", "1. Tipo") },
      { id: "dados", label: t("inventory.n2DadosGerais", "2. Dados gerais") },
      { id: "valores", label: comProdutos ? t("inventory.n3Itens", "3. Itens") : t("inventory.n3Valores", "3. Valores") },
      { id: "rateio", label: t("inventory.n4Rateio", "4. Rateio") },
      { id: "vencimentos", label: t("inventory.n5Vencimentos", "5. Vencimentos") },
      { id: "confirmacao", label: t("inventory.n6PreviaEConfirmacao", "6. Prévia e confirmação") },
    ],
    [comProdutos],
  );

  const renderPainel = (panelId) => {
    if (panelId === "tipo") {
      return (
        <div className="mg-b1-form-grid mk-gf__cartoes w-full min-h-0">
          <CartaoForm testId="lancamento-cartao-tipo">
            <EscolhaSegmentada
              rotulo={t("inventory.direcao", "Direção")}
              testId="escolha-direcao"
              span={6}
              value={form.direcao}
              // D-PROD-724: o lançamento ligado ao Estoque não troca de direção (o servidor recusa): desligar antes.
              readOnly={readOnly || efeitoAntes === EFEITO_VINCULADO}
              onChange={trocarDirecao}
              opcoes={[
                { value: "PAGAR", label: t("inventory.aPagar", "A pagar") },
                { value: "RECEBER", label: t("inventory.aReceber", "A receber") },
              ]}
            />
            <EscolhaSegmentada
              rotulo={t("inventory.conteudo", "Conteúdo")}
              testId="escolha-conteudo"
              span={6}
              value={form.conteudo}
              readOnly={readOnly}
              onChange={trocarConteudo}
              opcoes={[
                { value: "SEM_PRODUTOS", label: t("inventory.semProdutos", "Sem produtos") },
                { value: "COM_PRODUTOS", label: t("inventory.comProdutos", "Com produtos") },
              ]}
            />
            <EscolhaSegmentada
              rotulo={t("common.condicao", "Condição")}
              testId="escolha-condicao"
              value={form.condicao}
              readOnly={readOnly}
              onChange={(v) => set("condicao", v)}
              opcoes={[
                { value: "AVISTA", label: t("inventory.aVista", "À vista") },
                { value: "PRAZO", label: t("inventory.aPrazo", "A prazo") },
                { value: "PARCELADO", label: t("inventory.parcelado", "Parcelado") },
              ]}
            />
          </CartaoForm>
        </div>
      );
    }

    if (panelId === "dados") {
      return (
        <div className="mg-b1-form-grid mk-gf__cartoes w-full min-h-0">
          <CartaoForm titulo={t("inventory.parceiroEDocumento", "Parceiro e documento")} testId="lancamento-cartao-parceiro">
            <SeletorPaginadoGestao
              rotulo={pagar ? t("inventory.parceiroFornecedorOuPrestador", "Parceiro (fornecedor ou prestador)") : t("inventory.parceiroCliente", "Parceiro (cliente)")}
              obrigatorio
              span={12}
              testId="seletor-parceiro"
              chave={["parceiros", empresaId, form.direcao]}
              buscar={(a) => buscarOpcoesLancamento("parceiros", empresaId, { ...a, direcao: form.direcao })}
              value={form.parceiro}
              readOnly={readOnly}
              erro={erroDe("parceiro")}
              detalheDaOpcao={(o) => (Array.isArray(o?.papeis) && o.papeis.length ? o.papeis.map((/** @type {string} */ p) => PAPEIS[p] ?? p).join(", ") : null)}
              onChange={(o) => set("parceiro", o ? { id: String(o.id), rotulo: String(o.nome ?? "") } : null)}
            />
            <CampoDia label={t("inventory.emissao", "Emissão")} required span={6} value={form.data_emissao} onChange={(v) => set("data_emissao", v)} readOnly={readOnly} error={erroDe("data_emissao")} testId="data-emissao" />
            <CampoTexto
              label={t("inventory.nDoDocumento", "Nº do documento")}
              span={6}
              value={form.documento_referencia}
              onChange={(v) => set("documento_referencia", v)}
              readOnly={readOnly}
              maxLength={64}
              error={erroDe("documento_referencia")}
              placeholder={t("inventory.notaRecibo", "Nota, recibo…")}
            />
          </CartaoForm>
          <CartaoForm titulo={t("inventory.formaEHistorico", "Forma e histórico")} testId="lancamento-cartao-historico">
            <CampoSelect
              label={t("inventory.formaPreferida", "Forma preferida")}
              dica={t("inventory.eSoAPreferenciaNaoRegistraPagamento", "É só a preferência: não registra pagamento.")}
              span={12}
              value={form.metodo_preferido}
              onChange={(v) => set("metodo_preferido", v)}
              readOnly={readOnly}
              placeholder={t("inventory.semPreferencia", "— Sem preferência —")}
              options={metodos.map((m) => ({ value: m, label: ROTULO_METODO[/** @type {keyof typeof ROTULO_METODO} */ (m)] ?? m }))}
            />
            <CampoTexto label={t("inventory.historicoDescricao", "Histórico (descrição)")} span={12} value={form.descricao} onChange={(v) => set("descricao", v)} readOnly={readOnly} maxLength={500} keepCase error={erroDe("descricao")} />
          </CartaoForm>
          {resumo.temMercadoria ? (
            <CartaoForm titulo={t("inventory.mercadoria", "Mercadoria")} testId="lancamento-cartao-mercadoria">
              <CampoDia
                label={pagar ? t("inventory.diaDoRecebimentoDaMercadoria", "Dia do recebimento da mercadoria") : t("inventory.diaDaEntregaDaMercadoria", "Dia da entrega da mercadoria")}
                required
                span={6}
                value={form.data_operacional}
                max={hoje}
                onChange={(v) => set("data_operacional", v)}
                readOnly={readOnly}
                error={erroDe("data_operacional")}
                testId="data-operacional"
              />
              <div className="col-span-12 min-w-0 md:col-span-6">
                <label className="mk-simnao flex min-h-10 items-start gap-2 rounded-[var(--ds-r-card)] border border-[var(--ds-borda)] bg-[var(--ds-superficie)] p-2 text-[13px]">
                  <SimNao
                    className="mt-0.5 shrink-0 accent-[var(--ds-acento-texto)]"
                    style={{ width: 20, height: 20 }}
                    checked={form.efeito_fisico_confirmado === true}
                    disabled={readOnly}
                    onChange={(v) => set("efeito_fisico_confirmado", v)}
                    testId="declaracao-efeito-fisico"
                  />
                  <span>
                    {pagar ? t("inventory.aMercadoriaJaFoiRecebida", "A mercadoria já foi recebida") : t("inventory.aMercadoriaJaFoiEntregue", "A mercadoria já foi entregue")} {semEstoque ? t("inventory.nestaData", "nesta data.") : t("inventory.aoConfirmarVoceEscolheSeOEstoque", "(ao confirmar, você escolhe se o estoque muda nesta data).")}
                  </span>
                </label>
                {erroDe("efeito_fisico_confirmado") ? <p className="mt-1 text-[11px] text-[var(--ds-erro)]">{erroDe("efeito_fisico_confirmado")}</p> : null}
              </div>
            </CartaoForm>
          ) : null}
        </div>
      );
    }

    if (panelId === "valores") {
      return (
        <div className="mg-b1-form-grid mk-gf__cartoes w-full min-h-0">
          {comProdutos ? (
            <CartaoForm testId="lancamento-cartao-itens">
              <SecaoItens form={form} resumo={resumo} ctx={ctx} setForm={setForm} />
            </CartaoForm>
          ) : null}
          {aceitaDespesas(form) && !(readOnly && !form.despesas.length) ? (
            <CartaoForm titulo={t("inventory.despesas", "Despesas")} testId="lancamento-cartao-despesas">
              <CamposDespesasEntrada
                empresaId={empresaId}
                linhas={form.despesas}
                onMudar={(despesas) => set("despesas", despesas)}
                erros={errosDasDespesas}
                prefixo="lancamento"
                readOnly={readOnly}
                financeiro={{
                  ...contextoDasDespesas({ locale, casas }),
                  simbolo,
                  formatar: (v) => formatarMoeda(v, c),
                  buscarFornecedor: (a) => buscarOpcoesLancamento("parceiros", empresaId, { ...a, direcao: "PAGAR" }),
                }}
              />
            </CartaoForm>
          ) : null}
          <CartaoForm titulo={comProdutos ? t("inventory.totais", "Totais") : null} testId="lancamento-cartao-valores">
            {!comProdutos ? (
              <CampoNumero
                label={t("inventory.valor3", "Valor")}
                required
                span={4}
                locale={locale}
                limites={{ casas, inteiros: LIMITES.DINHEIRO.inteiros }}
                casasMin={casas}
                value={form.valor_bruto}
                onChange={(v) => set("valor_bruto", v)}
                readOnly={readOnly}
                error={erroDe("valor_bruto")}
                testId="valor-bruto"
              />
            ) : (
              <ValorCalculado label={t("inventory.somaDosItens", "Soma dos itens")} span={4} valor={resumo.bruto ? formatarMoeda(resumo.bruto, c) : "—"} testId="valor-bruto-itens" />
            )}
            {comProdutos ? (
              <>
                <CamposAjuste {...campoGeral("desconto", t("inventory.descontoGeral", "Desconto geral"), "valor-desconto")} />
                <CamposAjuste {...campoGeral("acrescimo", t("inventory.acrescimoGeral", "Acréscimo geral"), "valor-acrescimo")} />
                <ResumoDeValores linhas={linhasDoResumo} />
              </>
            ) : (
              <>
                <CampoNumero
                  label={t("inventory.desconto", "Desconto")}
                  span={4}
                  locale={locale}
                  limites={{ casas, inteiros: LIMITES.DINHEIRO.inteiros }}
                  casasMin={casas}
                  value={form.valor_desconto}
                  onChange={(v) => set("valor_desconto", v)}
                  readOnly={readOnly}
                  error={erroDe("valor_desconto")}
                  testId="valor-desconto"
                />
                <CampoNumero
                  label={t("inventory.acrescimo", "Acréscimo")}
                  span={4}
                  locale={locale}
                  limites={{ casas, inteiros: LIMITES.DINHEIRO.inteiros }}
                  casasMin={casas}
                  value={form.valor_acrescimo}
                  onChange={(v) => set("valor_acrescimo", v)}
                  readOnly={readOnly}
                  error={erroDe("valor_acrescimo")}
                  testId="valor-acrescimo"
                />
              </>
            )}
            <ValorCalculado label={t("inventory.total", "Total ({{moeda}})", { moeda })} span={12} destaque valor={resumo.total ? formatarMoeda(resumo.total, c) : "—"} testId="total-lancamento" />
            {erroDe("total") ? <B1TextoDeApoio classeNoComputador="col-span-12 text-[12px] text-[var(--ds-erro)]" alerta>{erroDe("total")}</B1TextoDeApoio> : null}
            {comProdutos ? (
              <B1TextoDeApoio classeNoComputador="col-span-12 text-[11px] text-[var(--ds-texto-2)]">
                {t("inventory.oDescontoEOAcrescimoGeraisSao", "O desconto e o acréscimo gerais são divididos entre as mercadorias, pelo valor de cada uma (sem mercadoria, entre os serviços). Na compra, o custo do lote é o valor líquido mais as despesas (a prévia mostra item por item).")}
              </B1TextoDeApoio>
            ) : null}
          </CartaoForm>
        </div>
      );
    }

    if (panelId === "rateio") {
      return (
        <div className="mg-b1-form-grid mk-gf__cartoes w-full min-h-0">
          <CartaoForm testId="lancamento-cartao-rateio">
            {comProdutos ? (
              <EscolhaSegmentada
                rotulo={t("inventory.rateio", "Rateio")}
                testId="escolha-escopo-rateio"
                value={form.rateio_escopo}
                readOnly={readOnly}
                onChange={trocarEscopo}
                opcoes={[
                  { value: "GERAL", label: t("inventory.geral", "Geral") },
                  { value: "POR_ITEM", label: t("inventory.porItem", "Por item") },
                ]}
              />
            ) : null}
            {porItem ? (
              <SecaoRateioPorItem form={form} resumo={resumo} ctx={ctx} setForm={setForm} itemComErroServidor={chaveErroServidor ? erroDoServidor?.itemChave ?? null : null} />
            ) : (
              <SecaoRateio form={form} resumo={resumo} ctx={ctx} setForm={setForm} />
            )}
          </CartaoForm>
        </div>
      );
    }

    if (panelId === "vencimentos") {
      return (
        <div className="mg-b1-form-grid mk-gf__cartoes w-full min-h-0">
          <CartaoForm testId="lancamento-cartao-vencimentos">
            <SecaoParcelas form={form} resumo={resumo} ctx={ctx} setForm={setForm} />
          </CartaoForm>
        </div>
      );
    }

    // Celular (modelo de linhas do motor): o resumo é uma linha só de leitura, os textos são notas do modelo e
    // "Confirmar" e "Descartar" são linhas de ação. As regras, os textos e os nomes de teste são os mesmos do computador.
    if (celular) {
      return (
        <div className="mg-b1-form-grid mk-gf__cartoes w-full min-h-0">
          <CartaoForm testId="resumo-confirmacao">
            <B1LinhaValor
              rotulo={`${resumo.parcelas.length} ${resumo.parcelas.length === 1 ? "parcela" : "parcelas"}`}
              detalhe={resumo.itensEstoque === 1 ? t("finance.n1ItemNoEstoque", "1 item no estoque") : t("finance.nItensNoEstoque", "{{n}} itens no estoque", { n: resumo.itensEstoque })}
              valor={`total ${resumo.total ? formatarMoeda(resumo.total, c) : "—"}`}
            />
            {corrigindo ? (
              <p className="b1l-apoio" data-testid="previsao-correcao">
                {textoDoEstoqueNaCorrecao}
              </p>
            ) : (
              <p className="b1l-apoio">
                {t("inventory.oRascunhoNaoGeraTituloNemMexe", "O rascunho não gera título nem mexe no estoque. Ao confirmar, a prévia mostra exatamente o que será criado. Pagamento e recebimento são registros gerenciais: não há conciliação bancária.")}
              </p>
            )}
            {!corrigindo && onConfirmar ? <B1LinhaAcao rotulo={t("inventory.confirmarLancamento", "Confirmar lançamento")} aoTocar={pedirConfirmacao} desabilitado={ocupado || confirmarBloqueado} semIcone testId="botao-confirmar-lancamento" /> : null}
            {!corrigindo && onDescartar ? <B1LinhaAcao rotulo={t("inventory.descartarRascunho", "Descartar rascunho")} aoTocar={onDescartar} desabilitado={ocupado} tom="erro" semIcone testId="botao-descartar-rascunho" /> : null}
            {!corrigindo && onConfirmar && confirmarBloqueado ? (
              <p role="status" className="b1l-apoio is-alerta" data-testid="confirmar-bloqueado-rateio-item">
                {t("inventory.confirmarFicaBloqueadoAteORateioPor", "Confirmar fica bloqueado até o rateio por item fechar")}
                {primeiroProblema ? ` — ${rotuloDoErro(primeiroProblema.chave)}: ${primeiroProblema.mensagem}.` : t("inventory.preenchaOsItensEAsLinhasDe", ": preencha os itens e as linhas de rateio.")}
              </p>
            ) : null}
          </CartaoForm>
        </div>
      );
    }

    return (
      <div className="mg-b1-form-grid mk-gf__cartoes w-full min-h-0">
        <section className="col-span-12 min-w-0 mk-mv__card mk-lt__cartao mk-gf__cartao text-[13px]" data-testid="resumo-confirmacao">
          <p>
            {resumo.parcelas.length} {resumo.parcelas.length === 1 ? t("inventory.parcela", "parcela") : t("inventory.parcelas", "parcelas")} · {resumo.itensEstoque}{" "}
            {tn("inventory.itensNoEstoqueTotal", { one: "item no estoque · total {{valor}}", other: "itens no estoque · total {{valor}}" }, { count: resumo.itensEstoque, valor: resumo.total ? formatarMoeda(resumo.total, c) : "—" })}
          </p>
          {corrigindo ? (
            <>
              <p className="mt-1 text-[12px] text-[var(--ds-texto-2)]" data-testid="previsao-correcao">
                {textoDoEstoqueNaCorrecao}
              </p>
              {!celular ? (
                <div className="mt-2 flex flex-wrap gap-2">
                  <button
                    type="submit"
                    disabled={ocupado || readOnly}
                    data-testid="botao-salvar-correcao"
                    className="ds-botao ds-botao--principal inline-flex min-h-10 items-center gap-1.5 rounded-full bg-[var(--ds-acento)] px-4 text-[13px] font-semibold text-[var(--ds-acento-sobre)] hover:bg-[var(--ds-acento-hover)] disabled:opacity-60"
                  >
                    <Save size={16} aria-hidden /> {t("inventory.salvarAlteracoes", "Salvar alterações")}
                  </button>
                </div>
              ) : null}
            </>
          ) : (
            <p className="mt-1 text-[12px] text-[var(--ds-texto-2)]">
              {t("inventory.oRascunhoNaoGeraTituloNemMexe", "O rascunho não gera título nem mexe no estoque. Ao confirmar, a prévia mostra exatamente o que será criado. Pagamento e recebimento são registros gerenciais: não há conciliação bancária.")}
            </p>
          )}
          {!corrigindo && (onConfirmar || onDescartar) ? (
            <div className="mt-2 flex flex-wrap gap-2">
              {onConfirmar ? (
                <button
                  type="button"
                  onClick={pedirConfirmacao}
                  disabled={ocupado || confirmarBloqueado}
                  data-testid="botao-confirmar-lancamento"
                  className="ds-botao ds-botao--principal inline-flex min-h-10 items-center gap-1.5 rounded-full bg-[var(--ds-acento)] px-4 text-[13px] font-semibold text-[var(--ds-acento-sobre)] hover:bg-[var(--ds-acento-hover)] disabled:opacity-60"
                >
                  <CheckCircle2 size={16} aria-hidden /> {t("inventory.confirmarLancamento", "Confirmar lançamento")}
                </button>
              ) : null}
              {onDescartar ? (
                <button
                  type="button"
                  onClick={onDescartar}
                  disabled={ocupado}
                  data-testid="botao-descartar-rascunho"
                  className="ds-botao ds-botao--perigo inline-flex min-h-10 items-center gap-1.5 rounded-full border border-[var(--ds-erro-borda)] bg-[var(--ds-superficie)] px-4 text-[13px] font-medium text-[var(--ds-erro)] hover:bg-[var(--ds-erro-fundo)] disabled:opacity-60"
                >
                  <Trash2 size={16} aria-hidden /> {t("inventory.descartarRascunho", "Descartar rascunho")}
                </button>
              ) : null}
            </div>
          ) : null}
          {!corrigindo && onConfirmar && confirmarBloqueado ? (
            <p role="status" className="mt-2 min-w-0 break-words text-[12px] text-[var(--ds-aviso-texto)]" data-testid="confirmar-bloqueado-rateio-item">
              {t("inventory.confirmarFicaBloqueadoAteORateioPor", "Confirmar fica bloqueado até o rateio por item fechar")}
              {primeiroProblema ? ` — ${rotuloDoErro(primeiroProblema.chave)}: ${primeiroProblema.mensagem}.` : t("inventory.preenchaOsItensEAsLinhasDe", ": preencha os itens e as linhas de rateio.")}
            </p>
          ) : null}
        </section>
      </div>
    );
  };

  return (
    <CadastroFormShell embedded title={titulo}>
      <div className="mg-b1-record-form">
        <form id={FORMULARIO_LANCAMENTO_ID} onSubmit={enviar} className="b1 w-full min-h-0 flex flex-col gap-3" noValidate data-testid="b1-form" data-densidade={DENSIDADE_BASE1}>
          {duplicarDe ? (
            <AvisoGestao tone="blue" testId="faixa-copia">
              <p className="break-words font-semibold">{tn("inventory.copiaDoLancamentoNNovoRascunho", "Cópia do lançamento nº {{numero}} — novo rascunho", { numero: duplicarDe.numero ?? "—" })}</p>
              <p className="mt-1 break-words">
                {t("inventory.nadaFoiGravadoACopiaSoVira", "Nada foi gravado: a cópia só vira um rascunho NOVO (número, títulos e estoque próprios) ao salvar. O nº do documento começa vazio e a declaração da mercadoria precisa ser marcada de novo. Parceiro, produtos, locais, naturezas e centros vêm do lançamento de origem: se algum estiver inativo ou não pertencer mais a esta empresa, o servidor recusa ao salvar e o campo é apontado.")}
              </p>
            </AvisoGestao>
          ) : null}
          {corrigindo ? (
            <AvisoGestao testId="faixa-correcao">
              <p className="break-words font-semibold">{initialData?.numero != null ? tn("inventory.correcaoDeLancamentoConfirmadoN", "Correção de lançamento confirmado — nº {{numero}}", { numero: initialData.numero }) : t("inventory.correcaoDeLancamentoConfirmado", "Correção de lançamento confirmado")}</p>
              <p className="mt-1 break-words">
                {tn("inventory.aoSalvarInformeOMotivoAsParcelas", "Ao salvar, informe o motivo. As parcelas (títulos sem baixa) são recriadas com os valores e vencimentos novos; a versão anterior fica guardada no histórico. {{valor}}", { valor: semEstoque ? textoDoEstoqueNaCorrecao : t("inventory.seACorrecaoMudarOEstoqueA", "Se a correção mudar o estoque, a entrada/saída anterior é desfeita e uma nova é registrada, com o MESMO número de lançamento.") })}
              </p>
              {retificacao && !retificacao.efeitoFisicoPermitido ? (
                <p className="mt-1 break-words font-medium" data-testid="faixa-correcao-sem-estoque">
                  {t("inventory.nesteLancamentoOEstoqueNaoPodeMudar", "Neste lançamento o estoque não pode mudar: produtos, quantidades, locais, unidades, data de recebimento/entrega")}
                  {initialData?.direcao === "PAGAR" ? t("inventory.eCustosPrecoDescontoEAcrescimoDa", " e custos (preço, desconto e acréscimo da mercadoria) precisam ficar como estão.") : t("inventory.precisamFicarComoEstao", " precisam ficar como estão.")}
                  {motivosFisicos ? t("inventory.motivo2", " Motivo: {{motivosFisicos}}", { motivosFisicos }) : ""}
                </p>
              ) : null}
              {fisicoBloqueado && fisico ? (
                <p role="alert" className="mt-1 break-words font-semibold text-[var(--ds-erro)]" data-testid="correcao-bloqueio-fisico">
                  {tn("inventory.estaCorrecaoMexeriaNoEstoqueVolteEsses", "Esta correção mexeria no estoque ({{diferencas}}). Volte esses campos ao valor original para salvar.", { diferencas: descreverMudancasFisicas(fisico.diferencas) })}
                </p>
              ) : null}
            </AvisoGestao>
          ) : null}
          {!fusoConfigurado ? (
            <AvisoGestao testId="lancamento-sem-fuso">
              {t("inventory.aEmpresaNaoTemFusoHorarioConfigurado", "A empresa não tem fuso horário configurado. Você pode salvar o rascunho, mas confirmar com mercadoria e registrar pagamentos exige o fuso (Administração › Empresa).")}
            </AvisoGestao>
          ) : null}

          <Base1PanelTabs
            tabs={abasLancamento}
            value={abaAtiva}
            onChange={setAbaAtiva}
            animate={!readOnly}
            animationKey={initialData?.id ?? "novo"}
            className="py-1"
            renderPanel={renderPainel}
          />
        </form>
      </div>
      {dialogoEscopo && proporcional ? (
        <DialogoEscopoPorItem
          aberto
          proporcional={proporcional}
          onCancelar={() => setDialogoEscopo(false)}
          onProporcional={() => {
            if (!proporcional.possivel) return;
            const iniciais = proporcional.rateios_itens;
            setForm((f) => entrarNoPorItem(f, iniciais));
            setDialogoEscopo(false);
          }}
          onEmBranco={() => {
            setForm((f) => entrarNoPorItem(f, Object.fromEntries(f.itens.map((/** @type {any} */ i) => [i.chave, [rateioVazio()]]))));
            setDialogoEscopo(false);
          }}
        />
      ) : null}
    </CadastroFormShell>
  );
}
