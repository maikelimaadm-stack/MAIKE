import React from "react";
import { Ban, Gauge, Pencil } from "lucide-react";
import { formatarInstante } from "@/lib/diaCivil";
import {
  UNIDADE_MEDIDOR,
  formatarCusto,
  formatarDiaAbastecimento,
  formatarLeitura,
  formatarLitros,
  formatarQuantidade,
  ehExterno,
  rotuloDaOrigem,
  rotuloDaUnidade,
  rotuloDoBem,
  rotuloDoCentroDeCusto,
  snapshotDoMedidor,
  textoDoIntervaloConfiavel,
} from "@/lib/abastecimentoRegras";
import { SeloAbastecimento } from "@/components/patrimonio/TabelaAbastecimentos";
import { BOTAO_PERIGO, BOTAO_SECUNDARIO } from "@/components/patrimonio/DialogosAbastecimento";
import { t, tn } from "@/lib/i18n";
import { mostrarGravado } from "@/lib/i18n/gravados";

/** Motivo legível de "dados insuficientes" / "não se aplica" no consumo. */
export const MOTIVO_CONSUMO = Object.freeze(
  /** @type {Record<string, string>} */ ({
    get sem_tanque_cheio_anterior() { return t("machinery.naoHaAbastecimentoAnteriorComTanqueCheio", "não há abastecimento anterior com tanque cheio"); },
    get nao_e_tanque_cheio() { return t("machinery.esteAbastecimentoNaoCompletouOTanque", "este abastecimento não completou o tanque"); },
    get medidor_trocado() { return t("machinery.oMedidorMudouEntreOsDoisTanques", "o medidor mudou entre os dois tanques cheios"); },
    get intervalo_nao_positivo() { return t("machinery.aLeituraNaoAvancouEntreOsDois", "a leitura não avançou entre os dois tanques cheios"); },
    get quantidade_nao_positiva() { return t("machinery.aQuantidadeAbastecidaEntreOsDoisTanques", "a quantidade abastecida entre os dois tanques cheios não é positiva"); },
    // D-PROD-162 (P-03): litros e quilos nunca se somam.
    get unidades_misturadas() { return t("machinery.oIntervaloTemAbastecimentosEmLitrosE", "o intervalo tem abastecimentos em litros e em quilos, que não se somam"); },
    get sem_medidor() { return t("machinery.oBemNaoTemMedidor", "o bem não tem medidor"); },
    // D-PROD-760: abastecido com o medidor quebrado.
    get sem_leitura() { return t("machinery.oAbastecimentoFoiGravadoSemALeitura", "o abastecimento foi gravado sem a leitura do medidor"); },
    get medidor_ciclos() { return t("machinery.oMedidorEDeCiclosSemMetrica", "o medidor é de ciclos (sem métrica de consumo)"); },
    get cancelado() { return t("machinery.oAbastecimentoFoiCancelado", "o abastecimento foi cancelado"); },
  }),
);

/** @param {{ rotulo: string, children: React.ReactNode, testId?: string, span?: string }} props */
function Campo({ rotulo, children, testId = undefined, span = "sm:col-span-1" }) {
  return (
    <div className={`min-w-0 ${span}`}>
      <dt className="text-[11px] font-semibold uppercase tracking-wide text-[var(--ds-texto-2)]">{rotulo}</dt>
      <dd className="min-w-0 break-words text-[13px]" data-testid={testId}>
        {children}
      </dd>
    </div>
  );
}

/** Unidade do intervalo do medidor (km no odômetro; h no horímetro), pela métrica. @param {unknown} metrica */
export const unidadeDoIntervalo = (metrica) => (typeof metrica === "string" && metrica.startsWith("KM_") ? "km" : "h");

/** @param {{ titulo: string, mov: any, testId: string, unidade: string|null }} props */
function Movimento({ titulo, mov, testId, unidade }) {
  if (!mov) return null;
  // O movimento rotula a sua unidade (`unidade_medida`); sem ela, a do abastecimento.
  const u = mov.unidade ?? unidade;
  const por = rotuloDaUnidade(u);
  return (
    <div className="min-w-0 rounded-[var(--ds-r-card)] border border-[var(--ds-borda)] p-2 text-[12px]" data-testid={testId}>
      <p className="font-semibold">
        {titulo} nº {mov.numero ?? "—"} · {mostrarGravado(mov.tipo_movimentacao) ?? ""} · {mostrarGravado(mov.status) ?? ""}
      </p>
      <p className="text-[var(--ds-texto-2)]">
        {formatarQuantidade(mov.quantidade, u)} × {formatarCusto(mov.valor_unitario)}
        {por ? `/${por}` : ""} = {formatarCusto(mov.valor_total)}
      </p>
    </div>
  );
}

/**
 * Bloco de consumo do abastecimento: valor e metodologia, ou "Dados insuficientes" + motivo.
 * @param {{ consumo: any }} props
 */
export function ConsumoDoAbastecimento({ consumo }) {
  if (!consumo || consumo.situacao !== "CALCULADO") {
    const naoAplica = consumo?.situacao === "NAO_APLICAVEL";
    return (
      <div className="min-w-0 rounded-[var(--ds-r-card)] border border-[var(--ds-borda)] bg-[var(--ds-superficie-2)] p-2 text-[12px]" data-testid="abastecimento-consumo">
        <p className="font-semibold">{naoAplica ? t("machinery.consumoNaoSeAplica", "Consumo não se aplica") : t("machinery.dadosInsuficientes", "Dados insuficientes")}</p>
        <p className="text-[var(--ds-texto-2)]">
          {MOTIVO_CONSUMO[String(consumo?.motivo ?? "")] ?? t("machinery.naoHaDoisTanquesCheiosConsecutivosCom", "não há dois tanques cheios consecutivos com leitura")}.
        </p>
        {consumo?.metodologia ? <p className="mt-1 text-[11px] text-[var(--ds-texto-2)]">{consumo.metodologia}</p> : null}
      </div>
    );
  }
  return (
    <div className="min-w-0 rounded-[var(--ds-r-card)] border border-[color-mix(in_srgb,var(--ds-acento)_35%,transparent)] bg-[color-mix(in_srgb,var(--ds-acento)_12%,transparent)] p-2 text-[12px]" data-testid="abastecimento-consumo">
      <p className="font-semibold">
        {tn("machinery.consumo", "Consumo: {{valor}} {{unidade_metrica}}", { valor: formatarLeitura(consumo.valor), unidade_metrica: consumo.unidade_metrica })}
      </p>
      <p className="text-[var(--ds-texto-2)]">
        {tn("machinery.emDesdeOTanqueCheioAnterior", "{{quantidade}} em {{intervalo}} {{metrica}} desde o tanque cheio anterior.", { quantidade: formatarQuantidade(consumo.quantidade, consumo.unidade), intervalo: formatarLeitura(consumo.intervalo), metrica: unidadeDoIntervalo(consumo.metrica) })}
      </p>
      {consumo.metodologia ? <p className="mt-1 text-[11px] text-[var(--ds-texto-2)]">{consumo.metodologia}</p> : null}
    </div>
  );
}

/**
 * Consulta de um abastecimento (fato confirmado ou cancelado):
 * máquina, PRODUTO (o da época: trocar os Produtos aceitos do tanque no
 * cadastro de Bens não reescreve o histórico), quantidade baixada na unidade
 * gravada no abastecimento (L ou kg), leitura do medidor, tanque, custo médio
 * FINAL (por L ou por kg), lotes, movimento e estorno; situação, cancelamento e
 * consumo. D-PROD-162: sem tipo de combustível e sem fator. D-PROD-211: origem
 * (estoque da fazenda ou posto externo, que não tem local nem movimento), o centro de custo (snapshot) e, com
 * contador, a leitura anterior, o avanço do medidor e o intervalo confiável. D-PROD-875: no fim, os campos criados no MAK Studio que estão preenchidos.
 * @param {{ detalhe: any, podeCancelar: boolean, onCancelar: () => void, onVerConsumo: () => void, mais?: import("@/components/makStudio/maisCampos").MaisCamposDoCadastro|null, onCorrigir?: (() => void)|null, fuso?: string|null }} props `onCorrigir` (D-PROD-760): só quando este registro se corrige
 */
export default function ConsultaAbastecimento({ detalhe: d, podeCancelar, onCancelar, onVerConsumo, mais = null, onCorrigir = null, fuso = null }) {
  const unidade = UNIDADE_MEDIDOR[String(d?.medidor?.tipo ?? "")] ?? "";
  const fatias = Array.isArray(d?.fatias) ? d.fatias : [];
  // A unidade GRAVADA no abastecimento (snapshot): a do Produto pode ter mudado depois.
  const porUnidade = rotuloDaUnidade(d?.unidade);
  const criados = mais ? mais.preenchidos(d) : [];
  const externo = ehExterno(d);
  const snapshot = d?.medidor?.leitura ? snapshotDoMedidor(d) : null;
  return (
    <div className="cadastro-b1 min-w-0 p-3" data-testid="abastecimento-consulta">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <SeloAbastecimento status={d.status} testId="abastecimento-consulta-situacao" />
        <span className="text-[13px] font-semibold">{tn("machinery.abastecimentoN", "Abastecimento nº {{numero}}", { numero: d.numero })}</span>
        <span className="text-[12px] text-[var(--ds-texto-2)]">{formatarDiaAbastecimento(d.data_operacional)}</span>
      </div>
      <dl className="grid min-w-0 grid-cols-1 gap-x-4 gap-y-2 sm:grid-cols-3">
        <Campo rotulo={t("machinery.maquinaVeiculo", "Máquina/Veículo")} testId="consulta-bem">
          {rotuloDoBem(d.bem)}
        </Campo>
        <Campo rotulo={t("machinery.responsavel", "Responsável")} testId="consulta-responsavel">
          {d.responsavel?.nome ?? "—"}
        </Campo>
        <Campo rotulo={t("machinery.atividade", "Atividade")} testId="consulta-atividade">
          {d.atividade?.nome ?? "—"}
        </Campo>
        <Campo rotulo={t("machinery.setorEArea", "Setor e área")} testId="consulta-lugar">
          {[d.setor?.nome, d.area?.nome].filter(Boolean).join(" · ") || "—"}
        </Campo>
        <Campo rotulo={t("machinery.produto", "Produto")} testId="consulta-produto">
          {d.produto?.nome ?? "—"}
        </Campo>
        <Campo rotulo={t("machinery.origem", "Origem")} testId="consulta-origem">
          {rotuloDaOrigem(d)}
        </Campo>
        <Campo rotulo={t("machinery.localDeEstoque", "Local de estoque")}>{externo ? t("machinery.postoExterno", "— (posto externo)") : (d.local_estoque?.nome ?? "—")}</Campo>
        <Campo rotulo={externo ? t("machinery.quantidadeAbastecida", "Quantidade abastecida") : t("machinery.quantidadeBaixada", "Quantidade baixada")} testId="consulta-quantidade">
          {formatarQuantidade(d.quantidade, d.unidade)}
        </Campo>
        <Campo rotulo={t("machinery.leituraDoMedidor", "Leitura do medidor")} testId="consulta-leitura">
          {d.medidor?.leitura ? `${formatarLeitura(d.medidor.leitura)} ${unidade}` : d.medidor?.tipo === "SEM_MEDIDOR" ? t("machinery.semMedidor", "Sem medidor") : "—"}
        </Campo>
        {snapshot ? (
          <>
            <Campo rotulo={t("machinery.leituraAnterior", "Leitura anterior")} testId="consulta-leitura-anterior">
              {snapshot.anterior ? `${formatarLeitura(snapshot.anterior)} ${unidade}` : "—"}
            </Campo>
            <Campo rotulo={t("machinery.avancoDoMedidor", "Avanço do medidor")} testId="consulta-medidor-delta">
              {snapshot.delta ? `${formatarLeitura(snapshot.delta)} ${unidade}` : "—"}
            </Campo>
            <Campo rotulo={t("machinery.intervaloConfiavel", "Intervalo confiável")} testId="consulta-intervalo-confiavel">
              {textoDoIntervaloConfiavel(snapshot)}
            </Campo>
          </>
        ) : null}
        <Campo rotulo={t("machinery.tanqueCheio", "Tanque cheio")}>{d.tanque_cheio ? t("common.sim", "Sim") : t("common.nao", "Não")}</Campo>
        {/* D-PROD-760: o lançamento novo não pede tanque, referência nem centro de custo; só o registro que os tem os mostra. */}
        {d.tanque?.identificador ? (
          <Campo rotulo={t("machinery.tanque", "Tanque")}>
            {d.tanque.identificador}
            {d.tanque.capacidade_litros ? ` (${formatarLitros(d.tanque.capacidade_litros)} L)` : ""}
          </Campo>
        ) : null}
        <Campo rotulo={externo ? t("machinery.valorDaNota", "Valor da nota") : t("machinery.custoMedio", "Custo médio")} testId="consulta-custo">
          {formatarCusto(d.custo_total)}
          {d.custo_unitario ? ` (${formatarCusto(d.custo_unitario)}${porUnidade ? `/${porUnidade}` : ""})` : ""}
        </Campo>
        {externo || d.referencia_externa ? (
          <Campo rotulo={externo ? t("machinery.numeroDaNotaOuCupom", "Número da nota ou cupom") : t("machinery.referenciaExterna", "Referência externa")}>{d.referencia_externa || "—"}</Campo>
        ) : null}
        {d.centro_custo ? (
          <Campo rotulo={t("machinery.centroDeCusto", "Centro de custo")} testId="consulta-centro-custo">
            {rotuloDoCentroDeCusto(d)}
          </Campo>
        ) : null}
        {d.observacao ? (
          <Campo rotulo={t("machinery.observacao", "Observação")} span="sm:col-span-3">
            {d.observacao}
          </Campo>
        ) : null}
        <Campo rotulo={t("machinery.registradoPor", "Registrado por")}>
          {d.criado_por?.login ?? "—"} {d.created_date ? t("machinery.em", "em {{created_date}}", { created_date: formatarInstante(d.created_date, undefined, fuso) }) : ""}
        </Campo>
        {criados.map((c) => <Campo key={c.id} rotulo={c.rotulo} testId={`consulta-extra-${c.id}`}>{c.texto}</Campo>)}
      </dl>

      {fatias.length ? (
        <div className="mt-3 min-w-0 shrink-0 overflow-x-auto">
          <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-[var(--ds-texto-2)]">{t("machinery.lotesConsumidosFifo", "Lotes consumidos (FIFO)")}</p>
          <table className="w-full text-[12px]" data-testid="consulta-fatias">
            <thead>
              <tr className="text-left text-[var(--ds-texto-2)]">
                <th className="py-1 pr-2">{t("machinery.ordem", "Ordem")}</th>
                <th className="py-1 pr-2">{t("machinery.loteDe", "Lote de")}</th>
                <th className="py-1 pr-2 text-right">{porUnidade ? t("machinery.quantidade3", "Quantidade ({{porUnidade}})", { porUnidade }) : t("machinery.quantidade2", "Quantidade")}</th>
                <th className="py-1 pr-2 text-right">{porUnidade ? t("machinery.custo2", "Custo/{{porUnidade}}", { porUnidade }) : t("machinery.custo", "Custo")}</th>
                <th className="py-1 text-right">{t("machinery.valor", "Valor")}</th>
              </tr>
            </thead>
            <tbody>
              {fatias.map((/** @type {any} */ f) => (
                <tr key={`${f.ordem}-${f.lote_id}`} className="border-t border-[var(--ds-linha)]">
                  <td className="py-1 pr-2">{f.ordem}</td>
                  <td className="py-1 pr-2">{formatarDiaAbastecimento(f.data_lote)}</td>
                  <td className="py-1 pr-2 text-right tabular-nums">{formatarQuantidade(f.quantidade, null)}</td>
                  <td className="py-1 pr-2 text-right tabular-nums">{formatarCusto(f.custo_unitario)}</td>
                  <td className="py-1 text-right tabular-nums">{formatarCusto(f.valor)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      <div className="mt-3 grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">
        <Movimento titulo={t("machinery.saidaDeEstoque", "Saída de estoque")} mov={d.movimentacao} testId="consulta-movimento" unidade={d.unidade ?? null} />
        <Movimento titulo={t("machinery.exclusao", "Exclusão")} mov={d.estorno} testId="consulta-estorno" unidade={d.unidade ?? null} />
      </div>

      {d.cancelamento ? (
        <div className="mt-3 min-w-0 rounded-[var(--ds-r-card)] border border-[var(--ds-borda)] bg-[var(--ds-superficie-2)] p-2 text-[12px]" data-testid="consulta-cancelamento">
          <p className="font-semibold">
            {d.cancelamento.cancelado_em ? tn("machinery.canceladoEm", "Cancelado em {{cancelado_em}}", { cancelado_em: formatarInstante(d.cancelamento.cancelado_em, undefined, fuso) }) : t("machinery.cancelado", "Cancelado ")}
            {d.cancelamento.cancelado_por?.login ? t("machinery.por", " por {{login}}", { login: d.cancelamento.cancelado_por.login }) : ""}
          </p>
          <p className="break-words">{tn("machinery.motivo2", "Motivo: {{motivo}}", { motivo: d.cancelamento.motivo })}</p>
        </div>
      ) : null}

      <div className="mt-3 min-w-0">
        <ConsumoDoAbastecimento consumo={d.consumo} />
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className={BOTAO_SECUNDARIO} onClick={onVerConsumo} data-testid="abastecimento-ver-consumo-bem">
          <Gauge size={16} className="mr-1" aria-hidden /> {t("machinery.consumoDoBem", "Consumo do bem")}
        </button>
        {onCorrigir ? (
          <button type="button" className={BOTAO_SECUNDARIO} onClick={onCorrigir} data-testid="abastecimento-corrigir">
            <Pencil size={16} className="mr-1" aria-hidden /> {t("machinery.corrigirAbastecimento", "Corrigir abastecimento")}
          </button>
        ) : null}
        {podeCancelar && d.status === "CONFIRMADO" ? (
          <button type="button" className={BOTAO_PERIGO} onClick={onCancelar} data-testid="abastecimento-cancelar">
            <Ban size={16} aria-hidden /> {t("machinery.cancelarAbastecimento", "Cancelar abastecimento")}
          </button>
        ) : null}
      </div>
    </div>
  );
}
