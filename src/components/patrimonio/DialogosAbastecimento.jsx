import React, { useRef, useState } from "react";
import { AlertTriangle, Loader2 } from "lucide-react";
import B1Janela from "@/components/cadastro/base1/B1Janela";
import PreviaRecalculoExclusao from "@/components/estoque/PreviaRecalculoExclusao";
import { mensagemErroAbastecimento } from "@/lib/patrimonioErros";
import {
  UNIDADE_MEDIDOR,
  formatarDiaAbastecimento,
  formatarLeitura,
  formatarQuantidade,
  ehExterno,
} from "@/lib/abastecimentoRegras";
import { CODIGO_ENVIO_PENDENTE, codigoDoServidor, ehRecusaDefinitiva, ehResultadoIncerto } from "@/services/operacaoFinanceiraService";
import SimNao from "@/components/common/SimNao";
import BotaoVoltar from "@/components/common/BotaoVoltar";
import { t, tn } from "@/lib/i18n";

/** Campo de texto das janelas (motivo do cancelamento): o desenho do campo do motor Base1. */
export const CTL_DIALOGO = "b1-janela__ctl";
// Botões do motor Base1 (D-PROD-169): verde = confirmar, vermelho = ação destrutiva (como "Excluir" da barra), neutro.
export const BOTAO_PRIMARIO = "tb-btn tb-btn-green";
export const BOTAO_PERIGO = "tb-btn tb-btn-red";
export const BOTAO_SECUNDARIO = "tb-btn";

/**
 * Estado do envio: "incerto" = sem resposta definitiva (rede/prazo/5xx) — NUNCA
 * vira "sucesso"; o usuário consulta ou repete o MESMO envio (mesma chave).
 * @typedef {{ fase: 'pronto'|'enviando'|'incerto'|'erro', mensagem?: string, consulta?: string|null }} EstadoEnvio
 */

/**
 * Um envio por vez (duplo clique = 1 envio). O 2º argumento de `enviar` diz se
 * este clique é a RETENTATIVA do envio que ficou sem resposta NESTE diálogo
 * ("Repetir o mesmo envio"): só ela reaproveita a chave pendente sem perguntar.
 * @param {(arg: any, opcoes: { retentativa: boolean }) => Promise<unknown>} enviar
 * @param {string} fallback
 */
export function useEnvioAbastecimento(enviar, fallback) {
  const [estado, setEstado] = useState(/** @type {EstadoEnvio} */ ({ fase: "pronto" }));
  const emCurso = useRef(false);
  const repetir = useRef(false);
  const disparar = async (/** @type {any} */ arg) => {
    if (emCurso.current) return;
    emCurso.current = true;
    setEstado({ fase: "enviando" });
    try {
      await enviar(arg, { retentativa: repetir.current });
      repetir.current = false;
      setEstado({ fase: "pronto" });
    } catch (erro) {
      // "Manter" o envio anterior sem resposta: nada saiu agora; aquele envio continua incerto.
      const manteve = /** @type {any} */ (erro)?.code === CODIGO_ENVIO_PENDENTE;
      // O MESMO envio ainda em processamento no servidor: pode virar gravado a qualquer momento — segue incerto.
      const processando = codigoDoServidor(erro) === "IDEMPOTENCY_IN_PROGRESS";
      repetir.current = manteve || !ehRecusaDefinitiva(erro);
      if (processando) setEstado({ fase: "incerto", consulta: mensagemErroAbastecimento(erro, fallback) });
      else if (manteve || ehResultadoIncerto(erro)) setEstado({ fase: "incerto", consulta: null });
      else setEstado({ fase: "erro", mensagem: mensagemErroAbastecimento(erro, fallback) });
    } finally {
      emCurso.current = false;
    }
  };
  return { estado, disparar, setEstado };
}

/**
 * Aviso do envio: resultado incerto (com "Repetir o mesmo envio" e "Consultar")
 * ou a recusa legível do servidor.
 * @param {{ estado: EstadoEnvio, onRepetir?: (() => void) | null, onConsultar?: (() => void) | null, objeto: string }} props
 */
export function AvisoEnvioAbastecimento({ estado, onRepetir = null, onConsultar = null, objeto }) {
  if (estado.fase === "incerto") {
    return (
      <div role="alert" data-testid="resultado-incerto" className="min-w-0 rounded-[var(--ds-r-card)] border border-[var(--ds-aviso-borda)] bg-[var(--ds-aviso-fundo)] p-3 text-[13px] text-[var(--ds-aviso-texto)]">
        <p className="flex items-center gap-1.5 font-semibold">
          <AlertTriangle size={16} aria-hidden /> {t("machinery.resultadoIncertoConsulteAntesDeRepetir", "Resultado incerto — consulte antes de repetir")}
        </p>
        <p className="mt-1 break-words">
          {tn("machinery.naoRecebemosARespostaDoServidorPode", "Não recebemos a resposta do servidor: {{objeto}} PODE ter sido gravado. Consulte antes. Se repetir, o MESMO envio é reaproveitado e o estoque não é baixado duas vezes.", { objeto })}
        </p>
        {estado.consulta ? (
          <p className="mt-1 break-words font-medium" data-testid="consulta-resultado">
            {estado.consulta}
          </p>
        ) : null}
        <div className="mt-2 flex flex-wrap gap-2">
          {onConsultar ? (
            <button type="button" className={BOTAO_SECUNDARIO} onClick={onConsultar} data-testid="botao-consultar-resultado">
              {t("machinery.consultar", "Consultar")}
            </button>
          ) : null}
          {onRepetir ? (
            <button type="button" className={BOTAO_SECUNDARIO} onClick={onRepetir} data-testid="botao-repetir-envio">
              {t("machinery.repetirOMesmoEnvio", "Repetir o mesmo envio")}
            </button>
          ) : null}
        </div>
      </div>
    );
  }
  if (estado.fase === "erro") {
    return (
      <p role="alert" data-testid="erro-envio" className="min-w-0 break-words rounded-[var(--ds-r-card)] border border-[var(--ds-erro-borda)] bg-[var(--ds-erro-fundo)] p-3 text-[13px] text-[var(--ds-erro)]">
        {estado.mensagem}
      </p>
    );
  }
  return null;
}

/** "1.550,5 h em 10/06/2027" (ou o texto do cadastro). @param {any} ponto @param {string} unidade */
const textoDoPonto = (ponto, unidade) =>
  ponto && ponto.leitura ? `${formatarLeitura(ponto.leitura)}${unidade ? ` ${unidade}` : ""} (${formatarDiaAbastecimento(ponto.data)})` : null;

/**
 * Cancelamento com estorno exato: motivo (3..500) e ciência obrigatórios; avisa
 * quando a leitura operacional do medidor vai mudar.
 * @param {{
 *   aberto: boolean,
 *   registro: any,
 *   onFechar: () => void,
 *   onEnviar: (motivo: string, opcoes: { retentativa: boolean }) => Promise<unknown>,
 *   onConsultar: () => Promise<string|null>,
 * }} props
 */
export function DialogoCancelarAbastecimento({ aberto, registro, onFechar, onEnviar, onConsultar }) {
  const [motivo, setMotivo] = useState("");
  const [ciente, setCiente] = useState(false);
  const { estado, disparar, setEstado } = useEnvioAbastecimento(onEnviar, t("machinery.naoFoiPossivelCancelarOAbastecimentoNada", "Não foi possível cancelar o abastecimento. Nada foi alterado."));
  const enviando = estado.fase === "enviando";
  const motivoLimpo = motivo.trim();
  const motivoCurto = motivoLimpo.length > 0 && motivoLimpo.length < 3;
  const bloqueado = motivoLimpo.length < 3 || motivoLimpo.length > 500 || !ciente;
  const efeito = registro?.efeito_cancelamento_medidor ?? null;
  const unidade = UNIDADE_MEDIDOR[String(registro?.medidor?.tipo ?? "")] ?? "";
  const antes = textoDoPonto(efeito?.leitura_operacional_antes, unidade);
  const depois = efeito?.leitura_operacional_depois ?? null;
  // D-PROD-211: o posto externo não baixou estoque — não há o que devolver.
  const externo = ehExterno(registro);
  const textoDepois =
    !depois || depois.origem === "CADASTRO"
      ? `${t("machinery.paraALeituraDoCadastro", "para a leitura do cadastro")}${depois?.leitura ? `, ${textoDoPonto(depois, unidade)}` : ""}`
      : t("machinery.paraPonto", "para {{ponto}}", { ponto: textoDoPonto(depois, unidade) });

  const consultar = async () => {
    const texto = await onConsultar();
    if (texto) setEstado((e) => ({ ...e, consulta: texto }));
  };

  return (
    <B1Janela
      aberto={aberto}
      onFechar={onFechar}
      podeFechar={!enviando}
      titulo={`Cancelar abastecimento ${registro?.numero ? `nº ${registro.numero}` : ""}`.trim()}
      descricao={
        externo ? (
          <>
            {tn("machinery.abastecimentoNoPostoExternoDeNaoHouve", "Abastecimento no posto externo ({{quantidade}} de {{nome}}): não houve baixa do estoque, então nada volta ao estoque. Ele deixa de contar no consumo e nos custos e continua no histórico como cancelado; nada é apagado.", { quantidade: formatarQuantidade(registro?.quantidade, registro?.unidade), nome: registro?.produto?.nome ?? t("machinery.produto2", "produto") })}
          </>
        ) : (
          <>
            {tn("machinery.oCancelamentoEstornaABaixaOEstoque", "O cancelamento estorna a baixa: o estoque volta aos lotes de origem ({{quantidade}} de{{valor}}", { quantidade: formatarQuantidade(registro?.quantidade, registro?.unidade), valor: " " })}
            {tn("machinery.seHouveOutrosMovimentosDoProdutoNo", "{{nome}}); se houve outros movimentos do produto no depósito depois, o custo médio deles é recalculado. O abastecimento continua no histórico como cancelado; nada é apagado.", { nome: registro?.produto?.nome ?? t("machinery.produto2", "produto") })}
          </>
        )
      }
      testId="dialogo-cancelamento-abastecimento"
      contentProps={{ "data-permissao-explicita": "" }}
      rodape={
        <>
          <BotaoVoltar onClick={onFechar} disabled={enviando} />
          <button type="button" className={BOTAO_PERIGO} disabled={enviando || bloqueado} data-testid="cancelamento-enviar" onClick={() => disparar(motivoLimpo)}>
            {enviando ? <Loader2 size={16} className="animate-spin" aria-hidden /> : null}
            {enviando ? t("machinery.cancelando", "Cancelando…") : estado.fase === "incerto" ? t("machinery.repetirOMesmoEnvio", "Repetir o mesmo envio") : t("machinery.cancelarAbastecimento", "Cancelar abastecimento")}
          </button>
        </>
      }
    >
      {!externo && registro?.movimentacao?.id ? (
        <div className="grid grid-cols-12">
          <PreviaRecalculoExclusao empresaId={registro?.empresa_id ?? null} movimentoIds={[registro.movimentacao.id]} />
        </div>
      ) : null}
      {efeito?.muda ? (
        <p role="status" data-testid="cancelamento-aviso-medidor" className="min-w-0 break-words rounded-[var(--ds-r-card)] border border-[var(--ds-aviso-borda)] bg-[var(--ds-aviso-fundo)] p-3 text-[13px] text-[var(--ds-aviso-texto)]">
          {tn("machinery.aLeituraOperacionalDoMedidorPassaraDe", "A leitura operacional do medidor passará de {{antes}} {{textoDepois}}.", { antes: antes ?? "—", textoDepois })}
        </p>
      ) : null}
      <label className="b1-janela__rotulo">
        {t("machinery.motivoObrigatorioDe3A500Caracteres", "Motivo (obrigatório, de 3 a 500 caracteres)")}
        <textarea
          className={CTL_DIALOGO}
          value={motivo}
          maxLength={500}
          onChange={(e) => setMotivo(e.target.value)}
          aria-label={t("machinery.motivoDoCancelamento", "Motivo do cancelamento")}
          data-testid="cancelamento-motivo"
          disabled={enviando}
        />
      </label>
      {motivoCurto ? <p className="text-[12px] text-[var(--ds-erro)]">{t("machinery.informePeloMenos3Caracteres", "Informe pelo menos 3 caracteres.")}</p> : null}
      <label className="mk-simnao flex min-w-0 items-start gap-2 text-[13px]">
        <SimNao
          className="mt-0.5 shrink-0 accent-[var(--ds-erro)]"
          style={{ width: 20, height: 20 }}
          checked={ciente}
          disabled={enviando}
          onChange={setCiente}
          testId="cancelamento-ciente"
        />
        <span className="min-w-0 break-words">
          {externo
            ? t("machinery.estouCienteEsteAbastecimentoDoPostoExterno", "Estou ciente: este abastecimento do posto externo deixa de contar no consumo e nos custos.")
            : t("machinery.estouCienteOEstoqueBaixadoVoltaAos", "Estou ciente: o estoque baixado volta aos lotes de origem e este abastecimento deixa de contar no consumo.")}
        </span>
      </label>
      <AvisoEnvioAbastecimento estado={estado} objeto="o cancelamento" onConsultar={consultar} onRepetir={bloqueado ? null : () => disparar(motivoLimpo)} />
    </B1Janela>
  );
}
