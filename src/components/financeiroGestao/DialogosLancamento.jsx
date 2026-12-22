import React, { useRef, useState } from "react";
import { AlertTriangle, Loader2 } from "lucide-react";
import B1Janela from "@/components/cadastro/base1/B1Janela";
import { useCelular } from "@/components/common/MobileSheet";
import { CampoDia, CampoNumero, EscolhaSegmentada } from "@/components/financeiroGestao/CamposLancamento";
import { CampoTexto } from "@/components/gestao/GestaoFormParts";
import { CampoTextoLongo } from "@/components/patrimonio/PatrimonioFormParts";
import RateioItensLancamento, { nomesDasClassificacoes } from "@/components/financeiroGestao/RateioItensLancamento";
import BotaoVoltar from "@/components/common/BotaoVoltar";
import { LIMITES, comparar, ehPositivo, formatarMoeda, lerNumeroLocal, naEscala, paraTextoDeEdicao, somar } from "@/lib/dinheiroDecimal";
import { ehDiaValido, formatarDia } from "@/lib/diaCivil";
import { lerErroGestao, mensagemDoAvisoDoPlano, mensagemDoBloqueio, mensagemDoMotivo, mensagemErroGestao, motivosDoErro } from "@/lib/gestaoErros";
import { avisar } from "@/lib/maikeConfirmar";
import { CODIGO_ENVIO_PENDENTE, ROTULO_METODO, ehRecusaDefinitiva, ehResultadoIncerto } from "@/services/operacaoFinanceiraService";
import { mensagemNumero } from "@/components/financeiroGestao/lancamentoModelo";
import LotesDaConfirmacao from "@/components/financeiroGestao/LotesDaConfirmacao";
import { lotesDaConfirmacao } from "@/lib/estoqueLotesRegras";
import SimNao from "@/components/common/SimNao";
import EscolhaDocumentoEstoque from "@/components/financeiroGestao/EscolhaDocumentoEstoque";
import { EFEITO_GERA, EFEITO_VINCULADO, conferirDocumento, documentoDoBloqueio, efeitoNoEstoque, explicacaoDoEfeito, nomeDoDocumento, opcoesDoEfeito } from "@/lib/vinculoEstoqueRegras";

import { B1TextoDeApoio } from "@/components/cadastro/base1/B1Linha";
import { t, tn } from "@/lib/i18n";
/**
 * As janelas do Financeiro (D-PROD-568): a janela padrão do motor (`B1Janela`) — no computador, a de 680px; no
 * celular, a tela cheia, que sobe acima do teclado como as janelas de lançamento (a caixa centrada ficava atrás dele).
 * @param {boolean} celular
 */
const propsDaJanela = (celular) => ({
  className: celular ? "b1-janela--tela-cheia" : "",
  contentProps: { "data-permissao-explicita": "", "data-celular": celular ? "" : undefined, className: celular ? "b1-janela__camada--tela-cheia" : undefined },
});

const BOTAO_PRIMARIO =
  "ds-botao ds-botao--principal inline-flex min-h-10 items-center justify-center gap-1.5 rounded-full bg-[var(--ds-acento)] px-4 text-[13px] font-semibold text-[var(--ds-acento-sobre)] hover:bg-[var(--ds-acento-hover)] disabled:opacity-60";
const BOTAO_SECUNDARIO =
  "ds-botao ds-botao--secundario inline-flex min-h-10 items-center justify-center rounded-full border border-[var(--ds-borda)] bg-[var(--ds-superficie)] px-4 text-[13px] font-medium hover:bg-[var(--ds-superficie-2)] disabled:opacity-60";

/**
 * Formas permitidas pelo perfil como escolha em botões (sem lista suspensa:
 * painel/folha por cima de diálogo modal não recebe toque no celular).
 * @param {string[]} metodos
 */
const opcoesDeMetodo = (metodos) => metodos.map((m) => ({ value: m, label: ROTULO_METODO[/** @type {keyof typeof ROTULO_METODO} */ (m)] ?? m }));

/**
 * Estado do envio de um comando: "incerto" = sem resposta (rede/prazo/5xx) —
 * NUNCA vira "sucesso"; o usuário consulta o documento ou repete o MESMO envio.
 * `motivos` (D-PROD-158): recusa de correção/exclusão com a lista legível.
 * @typedef {{ fase: 'pronto'|'enviando'|'incerto'|'erro', mensagem?: string, motivos?: string[], tituloMotivos?: string }} EstadoEnvio
 */

/**
 * Executa o envio uma vez por vez (duplo clique = 1 envio). O 2º argumento de
 * `enviar` diz se este clique é a RETENTATIVA do envio que ficou sem resposta
 * definitiva NESTE diálogo ("Repetir o mesmo envio"): só ela reaproveita a
 * chave pendente sem perguntar (§8.7). Diálogo novo = envio novo.
 * @param {(arg: any, opcoes: { retentativa: boolean }) => Promise<unknown>} enviar
 * @param {{ locale: string, moeda: string, casas: number, direcao?: string|null }} c
 * @param {(r: unknown) => void} [aoConcluir]
 * @param {((erro: unknown) => string) | null} [mensagemDoErro] a frase da recusa definitiva no lugar de
 *   `mensagemErroGestao` (o vocabulário da tela que abriu o diálogo). Sem ela, a frase de sempre.
 */
function useEnvioUnico(enviar, c, aoConcluir, mensagemDoErro = null) {
  const [estado, setEstado] = useState(/** @type {EstadoEnvio} */ ({ fase: "pronto" }));
  const emCurso = useRef(false);
  // O último clique deixou a pendência guardada (sem resposta, resposta não
  // definitiva do servidor ou "Manter"): o próximo clique repete aquele envio.
  const repetir = useRef(false);
  const disparar = async (/** @type {any} */ arg) => {
    if (emCurso.current) return;
    emCurso.current = true;
    setEstado({ fase: "enviando" });
    try {
      const r = await enviar(arg, { retentativa: repetir.current });
      repetir.current = false;
      setEstado({ fase: "pronto" });
      aoConcluir?.(r);
    } catch (erro) {
      // "Manter" o envio anterior sem resposta: nada saiu agora e aquele envio
      // continua incerto — o diálogo fica como estava, com o "Consultar".
      const manteve = /** @type {any} */ (erro)?.code === CODIGO_ENVIO_PENDENTE;
      repetir.current = manteve || !ehRecusaDefinitiva(erro);
      if (manteve || ehResultadoIncerto(erro)) setEstado({ fase: "incerto" });
      else {
        const motivos = motivosDoErro(erro).map((m) => mensagemDoMotivo(m, c));
        const { code } = lerErroGestao(erro);
        const tituloMotivos =
          code === "OPERACAO_RETIFICACAO_BLOQUEADA"
            ? t("finance.aCorrecaoFoiRecusadaPeloServidor", "A correção foi recusada pelo servidor:")
            : code === "OPERACAO_EXCLUSAO_BLOQUEADA"
              ? t("finance.aExclusaoFoiRecusadaPeloServidor", "A exclusão foi recusada pelo servidor:")
              : t("finance.oServidorRecusou", "O servidor recusou:");
        const mensagem = mensagemDoErro
          ? mensagemDoErro(erro)
          : mensagemErroGestao(erro, t("finance.naoFoiPossivelConcluirNadaFoiGravado", "Não foi possível concluir. Nada foi gravado."), { ...c, comandoIdempotente: true });
        setEstado({ fase: "erro", mensagem, motivos, tituloMotivos });
      }
    } finally {
      emCurso.current = false;
    }
  };
  return { estado, disparar, setEstado };
}

/** @param {{ estado: EstadoEnvio, onConsultar?: (() => void) | null }} props */
function AvisoDoEnvio({ estado, onConsultar = null }) {
  if (estado.fase === "incerto") {
    return (
      <div role="alert" data-testid="resultado-incerto" className="rounded-[var(--ds-r-card)] border border-[var(--ds-aviso-borda)] bg-[var(--ds-aviso-fundo)] p-3 text-[13px] text-[var(--ds-aviso-texto)]">
        <p className="flex items-center gap-1.5 font-semibold">
          <AlertTriangle size={16} aria-hidden /> {t("finance.resultadoIncertoConsulteAntesDeRepetir", "Resultado incerto — consulte antes de repetir")}
        </p>
        <p className="mt-1">
          {t("finance.naoRecebemosARespostaDoServidorA", "Não recebemos a resposta do servidor: a ação PODE ter sido gravada. Consulte o lançamento. Se repetir, o MESMO envio é reaproveitado e não é duplicado.")}
        </p>
        {onConsultar ? (
          <button type="button" className={`${BOTAO_SECUNDARIO} mt-2`} onClick={onConsultar} data-testid="botao-consultar-resultado">
            {t("finance.consultarLancamento", "Consultar lançamento")}
          </button>
        ) : null}
      </div>
    );
  }
  if (estado.fase === "erro") {
    // Recusa com motivos (D-PROD-158): cada vínculo que impede numa linha própria.
    if (estado.motivos?.length) {
      return (
        <div role="alert" data-testid="erro-envio" className="min-w-0 rounded-[var(--ds-r-card)] border border-[var(--ds-erro-borda)] bg-[var(--ds-erro-fundo)] p-3 text-[13px] text-[var(--ds-erro)]">
          <p className="break-words font-semibold">{estado.tituloMotivos}</p>
          <ul className="mt-1 list-disc space-y-1 pl-5">
            {estado.motivos.map((m, k) => (
              <li key={k} className="break-words">
                {m}
              </li>
            ))}
          </ul>
          <p className="mt-1">{t("finance.nadaFoiAlterado", "Nada foi alterado.")}</p>
        </div>
      );
    }
    return (
      <p role="alert" data-testid="erro-envio" className="rounded-[var(--ds-r-card)] border border-[var(--ds-erro-borda)] bg-[var(--ds-erro-fundo)] p-3 text-[13px] text-[var(--ds-erro)]">
        {estado.mensagem}
      </p>
    );
  }
  return null;
}

/**
 * Diálogo da PRÉVIA + confirmação (§7.6): "Isto criará N parcelas, movimentará X
 * itens no estoque e registrará <total> em títulos", bloqueios do servidor e,
 * no à vista, a baixa no ato (só com a permissão `liquidar`).
 * @param {{
 *   aberto: boolean,
 *   registro: any,
 *   previa: { plano: any, bloqueios: any[] } | null,
 *   perfil: { locale: string, moeda: string, moeda_casas: number, metodos_permitidos: string[] },
 *   hoje: string,
 *   fusoConfigurado: boolean,
 *   podeLiquidar: boolean,
 *   onFechar: () => void,
 *   onPrever?: ((estoque: { efeito: string, documentoId: string|null }) => Promise<{ plano: any, bloqueios: any[] }>) | null,
 *   onConfirmar: (p: { baixa_no_ato: { metodo: string, data: string, referencia?: string } | null, lotes_por_item?: Array<Record<string, unknown>>, estoque?: { efeito: string, documentoId: string|null } }, opcoes: { retentativa: boolean }) => Promise<unknown>,
 *   onConsultar: () => void,
 * }} props
 * D-PROD-724: com mercadoria, a pessoa escolhe o que acontece com o estoque: dar entrada (ou saída) agora, como sempre;
 * ligar a um documento do Estoque que já existe; ou lançar só no financeiro. `onPrever` refaz a prévia para a escolha.
 */
export function DialogoConfirmacao({ aberto, registro, previa: previaInicial, perfil, hoje, fusoConfigurado, podeLiquidar, onFechar, onPrever = null, onConfirmar, onConsultar }) {
  const celular = useCelular();
  const c = { locale: perfil.locale, moeda: registro?.moeda || perfil.moeda, casas: Number.isInteger(registro?.moeda_casas) ? registro.moeda_casas : perfil.moeda_casas };
  const { estado, disparar } = useEnvioUnico(onConfirmar, { ...c, direcao: registro?.direcao ?? null });
  const comEscolha = Boolean(onPrever) && efeitoNoEstoque(registro) !== null;
  const [efeito, setEfeito] = useState(EFEITO_GERA);
  const [documento, setDocumento] = useState(/** @type {any} */ (null));
  const [previa, setPrevia] = useState(previaInicial);
  const [prevendo, setPrevendo] = useState(/** @type {'nao'|'sim'|'falhou'} */ ("nao"));
  const seqPrevia = useRef(0);
  /** Refaz a prévia da escolha; a resposta de uma escolha antiga é descartada. @param {string} novo @param {any} doc */
  const escolherEstoque = async (novo, doc) => {
    setEfeito(novo);
    setDocumento(doc);
    const seq = ++seqPrevia.current;
    if (!onPrever || (novo === EFEITO_VINCULADO && !doc)) return setPrevendo("nao");
    setPrevendo("sim");
    try {
      const nova = await onPrever({ efeito: novo, documentoId: novo === EFEITO_VINCULADO ? String(doc.id) : null });
      if (seqPrevia.current !== seq) return undefined;
      setPrevia(nova);
      setPrevendo("nao");
    } catch {
      if (seqPrevia.current === seq) setPrevendo("falhou");
    }
    return undefined;
  };
  const mexeNoEstoque = efeito === EFEITO_GERA;
  const faltaDocumento = efeito === EFEITO_VINCULADO && !documento;
  const erroDocumento = efeito === EFEITO_VINCULADO ? conferirDocumento(registro, documento, c).erro : "";
  const [baixa, setBaixa] = useState(false);
  const metodos = perfil.metodos_permitidos ?? [];
  const [metodo, setMetodo] = useState(() => (metodos.includes(registro?.metodo_preferido) ? registro.metodo_preferido : metodos[0] ?? ""));
  const [dataBaixa, setDataBaixa] = useState(hoje);
  const [referencia, setReferencia] = useState("");
  const plano = previa?.plano ?? {};
  const resumo = plano.resumo ?? {};
  // Sem o documento escolhido, a prévia na tela é a da escolha anterior: o que falta é escolher.
  const bloqueios = faltaDocumento || prevendo === "sim" ? [] : previa?.bloqueios ?? [];
  const documentoApontado = comEscolha && mexeNoEstoque ? documentoDoBloqueio(bloqueios) : null;
  // `plano: null` = o servidor recusou o PLANEJAMENTO (os bloqueios dizem por quê):
  // não há parcelas, estoque nem títulos a anunciar.
  const semPlano = previa != null && previa.plano == null && bloqueios.length > 0;
  const nParcelas = resumo.parcelas_n ?? (Array.isArray(plano.parcelas) ? plano.parcelas.length : 0);
  const nEstoque =
    resumo.itens_estoque_n ?? ((plano.efeitos_estoque?.entradas?.length ?? 0) + (plano.efeitos_estoque?.saidas?.length ?? 0));
  const valorTitulos = resumo.valor_titulos ?? plano.valor_total ?? registro?.valor_total;
  const aVista = registro?.condicao === "AVISTA";
  const enviando = estado.fase === "enviando";
  const erroBaixa = baixa ? (!metodo ? t("finance.escolhaAForma", "Escolha a forma") : !ehDiaValido(dataBaixa) ? t("finance.informeAData", "Informe a data") : dataBaixa > hoje ? t("finance.aDataNaoPodeSerFutura", "A data não pode ser futura") : null) : null;
  const pagar = registro?.direcao === "PAGAR";
  // D-PROD-282 em todas as telas: produto com lote — lote e validade na compra, escolha do lote na venda. O servidor só
  // recebe o lote na confirmação (`lotes_por_item`); sem pendência de lote, o botão confirma.
  // D-PROD-724: na compra, os campos já vêm com o lote e a validade da linha do lançamento.
  const [estadoLotes, setEstadoLotes] = useState(/** @type {() => Record<string, any>} */ (() =>
    Object.fromEntries((Array.isArray(registro?.itens) ? registro.itens : []).filter((/** @type {any} */ i) => registro?.direcao === "PAGAR" && (i?.lote_fabricante || i?.data_validade)).map((/** @type {any} */ i) => [i.ordem, { lote: String(i.lote_fabricante ?? ""), validade: String(i.data_validade ?? "") }]))));
  const efeitosDoLado = !mexeNoEstoque ? [] : (pagar ? plano.efeitos_estoque?.entradas : plano.efeitos_estoque?.saidas) ?? [];
  const conferenciaLotes = lotesDaConfirmacao(registro?.direcao, efeitosDoLado, estadoLotes);
  const mudarLote = (/** @type {number} */ n, /** @type {Record<string, unknown>} */ patch) =>
    setEstadoLotes((atual) => ({ ...atual, [n]: { ...(atual[n] ?? {}), ...patch } }));
  // Rateio do cabeçalho por item (rodada 4): nomes vêm do rascunho; valores, do plano.
  const itensDoRascunho = Array.isArray(registro?.itens) ? registro.itens : [];
  // Rateio POR ITEM (D-PROD-156): as linhas de cada item vêm do plano (o rascunho, se faltarem).
  const itensDoPlano = (registro?.conteudo === "COM_PRODUTOS" && Array.isArray(plano.itens) ? plano.itens : []).map((/** @type {any} */ i) =>
    Array.isArray(i?.rateios) ? i : { ...i, rateios: itensDoRascunho.find((/** @type {any} */ r) => r?.ordem === i?.ordem)?.rateios ?? [] },
  );
  const nomes = new Map(itensDoRascunho.map((/** @type {any} */ i) => [i.ordem, i.tipo_item === "SERVICO" ? i.descricao || t("finance.servico", "Serviço") : i.produto_nome || ""]));
  const escopoRateio = plano.rateio_escopo ?? registro?.rateio_escopo ?? "GERAL";
  const consolidado = Array.isArray(plano.rateio_consolidado) ? plano.rateio_consolidado : Array.isArray(registro?.rateio_consolidado) ? registro.rateio_consolidado : null;
  const residuos = itensDoPlano.map((/** @type {any} */ i) => i?.residuo_custo).filter((/** @type {unknown} */ r) => typeof r === "string" && /^-?\d+(?:\.\d+)?$/.test(r));
  let residuoTotal = null;
  try {
    residuoTotal = residuos.length ? somar(residuos, 8) : null;
  } catch {
    residuoTotal = null;
  }

  const botaoConfirmar = (
    <button
      type="button"
      className={BOTAO_PRIMARIO}
      disabled={enviando || prevendo !== "nao" || faltaDocumento || Boolean(erroDocumento) || bloqueios.length > 0 || Boolean(erroBaixa) || Boolean(conferenciaLotes.pendencia)}
      data-testid="botao-confirmar-definitivo"
      onClick={() =>
        disparar({
          baixa_no_ato: baixa ? { metodo, data: dataBaixa, ...(referencia.trim() ? { referencia: referencia.trim() } : {}) } : null,
          ...(conferenciaLotes.lotes_por_item.length ? { lotes_por_item: conferenciaLotes.lotes_por_item } : {}),
          ...(mexeNoEstoque ? {} : { estoque: { efeito, documentoId: efeito === EFEITO_VINCULADO ? String(documento.id) : null } }),
        })
      }
    >
      {enviando ? <Loader2 size={16} className="animate-spin" aria-hidden /> : null}
      {enviando ? t("finance.confirmando", "Confirmando…") : estado.fase === "incerto" ? t("finance.repetirOMesmoEnvio", "Repetir o mesmo envio") : t("finance.confirmarLancamento", "Confirmar lançamento")}
    </button>
  );

  return (
    <B1Janela
      aberto={aberto}
      onFechar={onFechar}
      podeFechar={!enviando}
      titulo={registro?.numero ? t("finance.confirmarLancamentoN", "Confirmar lançamento nº {{numero}}", { numero: registro.numero }) : t("finance.confirmarLancamento", "Confirmar lançamento")}
      descricao={
      semPlano ? (
        t("finance.esteLancamentoAindaNaoPodeSerConfirmado", "Este lançamento ainda não pode ser confirmado: nada será criado enquanto houver a pendência abaixo.")
      ) : !mexeNoEstoque ? (
        <>
          {tn("finance.istoCriaraERegistraraEmTitulosO", "Isto criará {{nParcelas}} {{valor}} e registrará {{valorTitulos}} em títulos {{valor2}}. O estoque não muda.", { nParcelas, valor: nParcelas === 1 ? t("finance.parcela2", "parcela") : t("finance.parcelas", "parcelas"), valorTitulos: formatarMoeda(valorTitulos, c), valor2: pagar ? t("finance.aPagar", "a pagar") : t("finance.aReceber", "a receber") })}
        </>
      ) : (
        <>
          {tn("finance.istoCriaraMovimentaraNoEstoqueERegistrara", "Isto criará {{nParcelas}} {{valor}}, movimentará {{nEstoque}} {{valor2}} no estoque e registrará{{valor3}}", { nParcelas, valor: nParcelas === 1 ? t("finance.parcela2", "parcela") : t("finance.parcelas", "parcelas"), nEstoque, valor2: nEstoque === 1 ? t("finance.item2", "item") : t("finance.itens2", "itens"), valor3: " " })}
          {pagar ? tn("finance.emTitulosAPagar", "{{valorTitulos}} em títulos a pagar.", { valorTitulos: formatarMoeda(valorTitulos, c) }) : tn("finance.emTitulosAReceber", "{{valorTitulos}} em títulos a receber.", { valorTitulos: formatarMoeda(valorTitulos, c) })}
        </>
      )
      }
      descricaoProps={{ "data-testid": "previa-resumo" }}
      testId="dialogo-confirmacao"
      {...propsDaJanela(celular)}
      rodape={
      <>
        <BotaoVoltar onClick={onFechar} disabled={enviando} />
        {botaoConfirmar}
      </>
      }
    >
      {comEscolha ? (
        <div className="space-y-2" data-testid="confirmacao-estoque">
          {/* Uma coluna só: na janela, a grade de quatro cortava os nomes. */}
          <div className="b1 mg-b1-form-grid grid grid-cols-12 gap-x-3 gap-y-2 [--b1-colunas:1]">
            <EscolhaSegmentada
              rotulo={t("common.estoque", "Estoque")}
              segmentado
              testId="confirmacao-estoque-efeito"
              value={efeito}
              readOnly={enviando}
              onChange={(v) => void escolherEstoque(v, v === EFEITO_VINCULADO ? documentoApontado : null)}
              opcoes={opcoesDoEfeito(registro?.direcao)}
            />
            <B1TextoDeApoio classeNoComputador="col-span-12 text-[12px] text-[var(--ds-texto-2)]" data-testid="confirmacao-estoque-explicacao">
              {explicacaoDoEfeito(efeito, registro?.direcao)}
            </B1TextoDeApoio>
          </div>
          {efeito === EFEITO_VINCULADO ? (
            <EscolhaDocumentoEstoque empresaId={registro?.empresa_id ?? null} registro={registro} value={documento} onChange={(o) => void escolherEstoque(EFEITO_VINCULADO, o)} locale={c.locale} desabilitado={enviando} testId="confirmacao-documento-estoque" />
          ) : null}
          {prevendo === "sim" ? (
            <p role="status" className="text-[12px] text-[var(--ds-texto-2)]" data-testid="confirmacao-prevendo">{t("finance.refazendoAPrevia", "Refazendo a prévia…")}</p>
          ) : prevendo === "falhou" ? (
            <p role="alert" className="text-[12px] text-[var(--ds-erro)]" data-testid="confirmacao-previa-falhou">
              {tn("finance.naoFoiPossivelRefazerAPrevia", "Não foi possível refazer a prévia.{{valor}}", { valor: " " })}
              <button type="button" className="underline" onClick={() => void escolherEstoque(efeito, documento)}>{t("common.tentarNovamente", "Tentar novamente")}</button>
            </p>
          ) : null}
        </div>
      ) : null}
      {itensDoPlano.length ? (
        <RateioItensLancamento
          itens={itensDoPlano}
          nomes={nomes}
          valorTotal={plano.valor_total ?? registro?.valor_total}
          c={c}
          escopo={escopoRateio}
          consolidado={consolidado}
          nomesRateio={nomesDasClassificacoes(registro)}
        />
      ) : null}
      {Array.isArray(plano.avisos) && plano.avisos.length ? (
        // Aviso é INFORMATIVO (os bloqueios vêm à parte, em `bloqueios`).
        <ul className="list-disc space-y-1 pl-5 text-[12px] text-[var(--ds-texto-2)]" data-testid="previa-avisos">
          {plano.avisos.map((/** @type {any} */ a, /** @type {number} */ k) => (
            <li key={k}>{mensagemDoAvisoDoPlano(a, { ...c, direcao: registro?.direcao, residuoTotal, semEstoque: !mexeNoEstoque || nEstoque === 0 })}</li>
          ))}
        </ul>
      ) : null}
      {bloqueios.length ? (
        <div role="alert" data-testid="previa-bloqueios" className="rounded-[var(--ds-r-card)] border border-[var(--ds-erro-borda)] bg-[var(--ds-erro-fundo)] p-3 text-[13px] text-[var(--ds-erro)]">
          <p className="font-semibold">{t("finance.naoDaParaConfirmarAgora", "Não dá para confirmar agora:")}</p>
          <ul className="mt-1 list-disc space-y-1 pl-5">
            {bloqueios.map((/** @type {any} */ b, /** @type {number} */ k) => (
              <li key={k}>{mensagemDoBloqueio(b, c)}</li>
            ))}
          </ul>
          {documentoApontado ? (
            <button type="button" className={`${BOTAO_SECUNDARIO} mt-2`} onClick={() => void escolherEstoque(EFEITO_VINCULADO, documentoApontado)} data-testid="confirmacao-ligar-apontado">
              {tn("finance.ligarAN", "Ligar à {{direcao}} nº {{numero}}", { direcao: nomeDoDocumento(registro?.direcao), numero: documentoApontado.numero })}
            </button>
          ) : null}
        </div>
      ) : null}
      {!bloqueios.length ? (
        <LotesDaConfirmacao
          empresaId={registro?.empresa_id}
          direcao={registro?.direcao}
          efeitos={efeitosDoLado}
          estado={estadoLotes}
          onMudar={mudarLote}
          desabilitado={enviando}
          pendencia={conferenciaLotes.pendencia}
          hoje={hoje}
        />
      ) : null}
      {aVista && podeLiquidar && !bloqueios.length ? (
        <div className="rounded-[var(--ds-r-card)] border border-[var(--ds-borda)] p-3 text-[13px]">
          <label className="mk-simnao flex items-start gap-2">
            <SimNao className="mt-0.5 shrink-0 accent-[var(--ds-acento-texto)]" style={{ width: 20, height: 20 }} checked={baixa} disabled={!fusoConfigurado || enviando} onChange={setBaixa} testId="baixa-no-ato" />
            <span>
              {tn("finance.baixaDoValorTotalSemConciliacao", "{{oQue}} (baixa do valor total — registro gerencial, sem conciliação bancária)", { oQue: pagar ? t("finance.registrarOPagamentoAgora", "Registrar o pagamento agora") : t("finance.registrarORecebimentoAgora", "Registrar o recebimento agora") })}
              {!fusoConfigurado ? <span className="block text-[12px] text-[var(--ds-aviso-texto)]">{t("finance.exigeOFusoHorarioDaEmpresaConfigurado", "Exige o fuso horário da empresa configurado.")}</span> : null}
            </span>
          </label>
          {baixa ? (
            <div className="b1 mg-b1-form-grid mt-2">
              <EscolhaSegmentada rotulo={t("finance.formaDaBaixa", "Forma da baixa")} value={metodo} onChange={setMetodo} opcoes={opcoesDeMetodo(metodos)} />
              <CampoDia label={t("finance.dataDaBaixa", "Data da baixa")} required span={6} value={dataBaixa} max={hoje} onChange={setDataBaixa} testId="baixa-no-ato-data" />
              <CampoTexto label={t("finance.referencia", "Referência")} span={6} keepCase value={referencia} maxLength={120} onChange={setReferencia} testId="baixa-no-ato-referencia" />
              {erroBaixa ? <B1TextoDeApoio classeNoComputador="col-span-12 text-[12px] text-[var(--ds-erro)]" alerta>{erroBaixa}</B1TextoDeApoio> : null}
            </div>
          ) : null}
        </div>
      ) : null}
      <AvisoDoEnvio estado={estado} onConsultar={onConsultar} />
    </B1Janela>
  );
}

/**
 * Troca do rateio GERAL → POR ITEM (D-PROD-156): pergunta EXPLICITAMENTE como
 * cada item começa — com a classificação geral, nas mesmas proporções sobre o
 * líquido de cada item (maiores restos), ou em branco. O rateio geral fica
 * guardado no formulário até o rascunho ser salvo: voltar para "Geral" antes
 * disso o traz de volta como estava (o documento POR_ITEM salvo não tem geral).
 * @param {{
 *   aberto: boolean,
 *   proporcional: { possivel: boolean, motivo: string|null },
 *   onProporcional: () => void,
 *   onEmBranco: () => void,
 *   onCancelar: () => void,
 * }} props
 */
export function DialogoEscopoPorItem({ aberto, proporcional, onProporcional, onEmBranco, onCancelar }) {
  const celular = useCelular();
  return (
    <B1Janela
      aberto={aberto}
      onFechar={onCancelar}
      titulo={t("finance.rateioPorItem", "Rateio por item")}
      descricao={
        <>
          {t("finance.comoComecarAClassificacaoDeCadaItem", "Como começar a classificação de cada item? O rateio geral continua guardado enquanto o rascunho não for salvo: se voltar para “Geral” antes de salvar, ele volta como está. Ao salvar por item, o rateio geral deixa de existir no documento.")}
        </>
      }
      testId="dialogo-escopo-por-item"
      {...propsDaJanela(celular)}
      rodape={
        <button type="button" className={BOTAO_SECUNDARIO} onClick={onCancelar} data-testid="escopo-por-item-cancelar">
          {t("finance.continuarNoRateioGeral", "Continuar no rateio geral")}
        </button>
      }
    >
      <div className="space-y-2 text-[13px]">
      <div className="rounded-[var(--ds-r-card)] border border-[var(--ds-borda)] p-3">
        <p className="font-semibold">{t("finance.usarAClassificacaoGeralProporcional", "Usar a classificação geral (proporcional)")}</p>
        <p className="mt-1 text-[12px] text-[var(--ds-texto-2)]">
          {t("finance.cadaItemRecebeAsMesmasNaturezasE", "Cada item recebe as mesmas naturezas e centros do rateio geral, nas mesmas proporções, sobre o valor líquido do item (o arredondamento vai pelos maiores restos, ao centavo).")}
        </p>
        {!proporcional.possivel && proporcional.motivo ? (
          <p className="mt-1 text-[12px] text-[var(--ds-aviso-texto)]" data-testid="escopo-por-item-motivo">
            {proporcional.motivo}
          </p>
        ) : null}
        <button type="button" className={`${BOTAO_PRIMARIO} mt-2`} disabled={!proporcional.possivel} onClick={onProporcional} data-testid="escopo-por-item-proporcional">
          {t("finance.usarAClassificacaoGeral", "Usar a classificação geral")}
        </button>
      </div>
      <div className="rounded-[var(--ds-r-card)] border border-[var(--ds-borda)] p-3">
        <p className="font-semibold">{t("finance.comecarEmBranco", "Começar em branco")}</p>
        <p className="mt-1 text-[12px] text-[var(--ds-texto-2)]">{t("finance.cadaItemComecaComUmaLinhaVazia", "Cada item começa com uma linha vazia para você escolher a natureza e os centros.")}</p>
        <button type="button" className={`${BOTAO_SECUNDARIO} mt-2`} onClick={onEmBranco} data-testid="escopo-por-item-branco">
          {t("finance.comecarEmBranco", "Começar em branco")}
        </button>
      </div>
      </div>
    </B1Janela>
  );
}

/**
 * Registrar pagamento/recebimento de UMA parcela (valor ≤ saldo, data ≤ hoje da
 * fazenda, forma permitida pelo perfil). Aviso: sem conciliação bancária.
 * @param {{
 *   aberto: boolean,
 *   titulo: any,
 *   registro: any,
 *   perfil: { locale: string, moeda: string, moeda_casas: number, metodos_permitidos: string[] },
 *   hoje: string,
 *   fusoConfigurado: boolean,
 *   onFechar: () => void,
 *   onRegistrar: (p: { valor: string, data: string, metodo: string, referencia?: string, observacao?: string }, opcoes: { retentativa: boolean }) => Promise<unknown>,
 *   onConsultar: () => void,
 * }} props
 */
export function DialogoLiquidacao({ aberto, titulo, registro, perfil, hoje, fusoConfigurado, onFechar, onRegistrar, onConsultar }) {
  const celular = useCelular();
  const locale = perfil.locale;
  const casas = Number.isInteger(registro?.moeda_casas) ? registro.moeda_casas : perfil.moeda_casas;
  const c = { locale, moeda: registro?.moeda || perfil.moeda, casas };
  const metodos = perfil.metodos_permitidos ?? [];
  const [valor, setValor] = useState(() => (titulo?.saldo ? paraTextoDeEdicao(String(titulo.saldo), locale, { casasMin: casas, casasMax: casas }) : ""));
  const [data, setData] = useState(hoje);
  const [metodo, setMetodo] = useState(() => (metodos.includes(registro?.metodo_preferido) ? registro.metodo_preferido : metodos[0] ?? ""));
  const [referencia, setReferencia] = useState("");
  const [observacao, setObservacao] = useState("");
  const { estado, disparar } = useEnvioUnico(onRegistrar, c);
  const pagar = registro?.direcao === "PAGAR";
  const lido = lerNumeroLocal(valor, locale, { casas, inteiros: LIMITES.DINHEIRO.inteiros });
  let erroValor = null;
  if (!lido.ok) erroValor = mensagemNumero(lido.motivo, casas);
  else if (!ehPositivo(lido.valor)) erroValor = t("finance.precisaSerMaiorQueZero", "Precisa ser maior que zero");
  else if (titulo?.saldo && comparar(lido.valor, String(titulo.saldo)) > 0) erroValor = t("finance.maiorQueOSaldo", "Maior que o saldo ({{saldo}})", { saldo: formatarMoeda(String(titulo.saldo), c) });
  const erroData = !ehDiaValido(data) ? t("finance.informeAData", "Informe a data") : data > hoje ? t("finance.aDataNaoPodeSerFutura", "A data não pode ser futura") : null;
  const enviando = estado.fase === "enviando";
  const invalido = Boolean(erroValor || erroData || !metodo || !fusoConfigurado);

  return (
    <B1Janela
      aberto={aberto}
      onFechar={onFechar}
      podeFechar={!enviando}
      titulo={pagar ? t("finance.registrarPagamento", "Registrar pagamento") : t("finance.registrarRecebimento", "Registrar recebimento")}
      descricao={t("finance.parcelaVencimentoSaldo", "Parcela {{numero_parcela}}/{{total_parcelas}}, vencimento {{vencimento}} — saldo {{saldo}}.", { numero_parcela: titulo?.numero_parcela, total_parcelas: titulo?.total_parcelas, vencimento: formatarDia(titulo?.vencimento, locale), saldo: formatarMoeda(titulo?.saldo, c) })}
      testId="dialogo-liquidacao"
      {...propsDaJanela(celular)}
      rodape={
        <>
          <BotaoVoltar onClick={onFechar} disabled={enviando} />
          <button
            type="button"
            className={BOTAO_PRIMARIO}
            disabled={enviando || invalido}
            data-testid="botao-registrar-liquidacao"
            onClick={() =>
              disparar({
                valor: lido.ok ? naEscala(lido.valor, casas) : "",
                data,
                metodo,
                ...(referencia.trim() ? { referencia: referencia.trim() } : {}),
                ...(observacao.trim() ? { observacao: observacao.trim() } : {}),
              })
            }
          >
            {enviando ? <Loader2 size={16} className="animate-spin" aria-hidden /> : null}
            {enviando ? t("finance.registrando", "Registrando…") : estado.fase === "incerto" ? t("finance.repetirOMesmoEnvio", "Repetir o mesmo envio") : pagar ? t("finance.registrarPagamento", "Registrar pagamento") : t("finance.registrarRecebimento", "Registrar recebimento")}
          </button>
        </>
      }
    >
      <p className="rounded-[var(--ds-r-card)] border border-[var(--ds-info-borda)] bg-[var(--ds-info-fundo)] p-2 text-[12px] text-[var(--ds-info)]" data-testid="aviso-liquidacao-gerencial">
        {t("finance.registroGerencialNaoHaConciliacaoBancariaIsto", "Registro gerencial: não há conciliação bancária. Isto não confirma o pagamento no banco.")}
      </p>
      {!fusoConfigurado ? (
        <p role="alert" className="rounded-[var(--ds-r-card)] border border-[var(--ds-aviso-borda)] bg-[var(--ds-aviso-fundo)] p-2 text-[12px] text-[var(--ds-aviso-texto)]">
          {t("finance.aEmpresaNaoTemFusoHorarioConfigurado", "A empresa não tem fuso horário configurado: o registro de baixa exige o fuso (Administração › Empresa).")}
        </p>
      ) : null}
      <div className="b1 mg-b1-form-grid">
        <CampoNumero
          label={t("finance.valor", "Valor")}
          sufixo={c.moeda}
          required
          span={6}
          value={valor}
          onChange={setValor}
          locale={locale}
          limites={{ casas, inteiros: LIMITES.DINHEIRO.inteiros }}
          casasMin={casas}
          error={erroValor}
          testId="liquidacao-valor"
        />
        <CampoDia label={t("finance.data", "Data")} required span={6} value={data} max={hoje} onChange={setData} error={erroData} testId="liquidacao-data" />
        <EscolhaSegmentada rotulo={t("finance.formaDaBaixa", "Forma da baixa")} testId="liquidacao-metodo" value={metodo} onChange={setMetodo} opcoes={opcoesDeMetodo(metodos)} />
        <CampoTexto label={t("finance.referencia", "Referência")} span={6} keepCase value={referencia} maxLength={120} onChange={setReferencia} testId="liquidacao-referencia" />
        <CampoTextoLongo label={t("finance.observacao", "Observação")} value={observacao} maxLength={500} onChange={setObservacao} />
      </div>
      <AvisoDoEnvio estado={estado} onConsultar={onConsultar} />
    </B1Janela>
  );
}

/**
 * Ação com motivo obrigatório (estornar baixa, cancelar, corrigir ou excluir
 * lançamento) ou sem motivo (descartar rascunho). O erro do servidor fica
 * DENTRO do diálogo. `conteudo`: o efeito da ação, abaixo da descrição.
 * `confirmacaoExplicita` (D-PROD-158, exclusão): caixa que precisa ser marcada
 * além do motivo — o primeiro clique nunca envia nada.
 * @param {{
 *   aberto: boolean,
 *   titulo: string,
 *   descricao: string,
 *   rotuloBotao: string,
 *   testId: string,
 *   comMotivo?: boolean,
 *   perigo?: boolean,
 *   contexto: { locale: string, moeda: string, casas: number, direcao?: string|null },
 *   onFechar: () => void,
 *   onEnviar: (motivo: string, opcoes: { retentativa: boolean }) => Promise<unknown>,
 *   onConsultar?: (() => void) | null,
 *   conteudo?: React.ReactNode,
 *   confirmacaoExplicita?: string | null,
 *   icone?: React.ReactNode,
 *   iconeBotao?: React.ReactNode,
 *   mensagemDoErro?: ((erro: unknown) => string) | null,
 *   rotuloEnviando?: string,
 *   rotuloMotivo?: string,
 *   bloqueio?: string,
 * }} props `bloqueio` (D-PROD-306): texto de uma pendência de quem abre o diálogo (o lote da correção); com ele, o botão
 *   de envio fica desabilitado (o texto aparece no próprio `conteudo`). `icone` (opcional): o selo ao lado do título (o "Concluir atividade" da D-PROD-232); `iconeBotao`: o ícone
 *   do botão de envio. Sem eles, o diálogo fica como sempre foi. A janela é sempre a padrão do Base1 (`B1Janela`: 680px,
 *   corpo que rola, título e ✕ em cima, botões embaixo; tela cheia no celular, acima do teclado) — D-PROD-252, emenda 3,
 *   e D-PROD-568 (antes, sem `janelaBase1`, era a caixa centrada da web). Vocabulário da tela que
 *   abre o diálogo (todos opcionais; sem eles, o diálogo fica como sempre foi): `mensagemDoErro` dá a frase da recusa
 *   definitiva no lugar de `mensagemErroGestao`; `rotuloEnviando` é o texto do botão durante o envio ("Enviando…");
 *   `rotuloMotivo` é o rótulo do campo de motivo ("Motivo", exibido como "<rótulo> (obrigatório)").
 */
export function DialogoAcao({
  aberto,
  titulo,
  descricao,
  rotuloBotao,
  testId,
  comMotivo = true,
  perigo = true,
  contexto,
  onFechar,
  onEnviar,
  onConsultar = null,
  conteudo = null,
  confirmacaoExplicita = null,
  icone = null,
  iconeBotao = null,
  mensagemDoErro = null,
  rotuloEnviando = t("finance.enviando", "Enviando…"),
  rotuloMotivo = t("finance.motivo3", "Motivo"),
  bloqueio = "",
}) {
  const celular = useCelular();
  const [motivo, setMotivo] = useState("");
  const [ciente, setCiente] = useState(false);
  const { estado, disparar } = useEnvioUnico(onEnviar, contexto, undefined, mensagemDoErro);
  const enviando = estado.fase === "enviando";
  const semMotivo = (comMotivo && !motivo.trim()) || (Boolean(confirmacaoExplicita) && !ciente) || Boolean(bloqueio);
  return (
    <B1Janela
      aberto={aberto}
      onFechar={onFechar}
      podeFechar={!enviando}
      titulo={
        icone ? (
          <span className="b1-tipo-titulo">
            <span className="b1-tipo-titulo__icone" aria-hidden>
              {icone}
            </span>
            {titulo}
          </span>
        ) : (
          titulo
        )
      }
      descricao={descricao || null}
      testId={testId}
      {...propsDaJanela(celular)}
      rodape={
        <>
          <BotaoVoltar onClick={onFechar} disabled={enviando} testId={`${testId}-voltar`} />
          <button
            type="button"
            className={perigo ? "tb-btn tb-btn-red" : "tb-btn tb-btn-green"}
            disabled={enviando || semMotivo}
            data-testid={`${testId}-enviar`}
            onClick={() => disparar(motivo.trim())}
          >
            {enviando ? <Loader2 size={16} className="animate-spin" aria-hidden /> : iconeBotao}
            {enviando ? rotuloEnviando : estado.fase === "incerto" ? t("finance.repetirOMesmoEnvio", "Repetir o mesmo envio") : rotuloBotao}
          </button>
        </>
      }
    >
      {conteudo ? <div className="min-w-0 text-[13px]">{conteudo}</div> : null}
      {comMotivo ? (
        <label className="b1-janela__rotulo">
          {tn("finance.obrigatorio", "{{rotuloMotivo}} (obrigatório)", { rotuloMotivo })}
          <textarea
            className="b1-janela__ctl"
            value={motivo}
            maxLength={500}
            onChange={(e) => setMotivo(e.target.value)}
            aria-label={rotuloMotivo}
            data-testid={`${testId}-motivo`}
          />
        </label>
      ) : null}
      {confirmacaoExplicita ? (
        <label className="mk-simnao flex min-w-0 items-start gap-2 text-[13px]">
          <SimNao
            className="mt-0.5 shrink-0 accent-[var(--ds-erro)]"
            style={{ width: 20, height: 20 }}
            checked={ciente}
            disabled={enviando}
            onChange={setCiente}
            testId={`${testId}-ciente`}
          />
          <span className="min-w-0 break-words">{confirmacaoExplicita}</span>
        </label>
      ) : null}
      <AvisoDoEnvio estado={estado} onConsultar={onConsultar} />
    </B1Janela>
  );
}

/**
 * Bloqueio de editar/excluir (D-PROD-158): os motivos LEGÍVEIS que a elegibilidade do servidor devolveu — nada é
 * aberto nem enviado. Sem permissão aparece como sem permissão; vínculo aparece como vínculo. Só informa, então é o
 * aviso do sistema (`avisar()`, botão "Entendi"; caixa do sistema no iPhone, D-PROD-568): um motivo por linha.
 * @param {{
 *   titulo: string,
 *   descricao: string,
 *   motivos: any[],
 *   contexto?: { locale?: string, moeda?: string, casas?: number, direcao?: string|null },
 *   rodape?: string | null,
 * }} p
 * @returns {Promise<void>}
 */
export function avisarBloqueio({ titulo, descricao, motivos, contexto = {}, rodape = null }) {
  const lista = Array.isArray(motivos) ? motivos : [];
  const linhas = lista.length
    ? lista.map((m) => `• ${mensagemDoMotivo(m, contexto)}`)
    : [`• ${t("finance.oServidorNaoLiberouEstaAcao", "O servidor não liberou esta ação agora. Recarregue o lançamento e tente de novo.")}`];
  return avisar(titulo, [descricao, linhas.join("\n"), rodape].filter(Boolean).join("\n\n"));
}
