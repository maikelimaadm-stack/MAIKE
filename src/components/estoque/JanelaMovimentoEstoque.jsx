import React from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import B1Janela from "@/components/cadastro/base1/B1Janela";
import { SecaoForm } from "@/components/gestao/GestaoFormParts";
import { useCelular } from "@/components/common/MobileSheet";
import { getApiErrorMessage } from "@/apis/_core/ApiError";
import { detalharMovimentoEstoque } from "@/services/estoqueConsultaService";
import {
  ROTULO_ORIGEM,
  depositoDoMovimento,
  formatarCustoUnitario,
  formatarDia,
  formatarQtd,
  formatarReais,
  quantidadeComSinal,
  rotuloDoMovimento,
  rotuloSituacao,
} from "@/lib/estoqueConsultaRegras";
import { saidaDoMovimento } from "@/lib/estoqueSaidasRegras";
import { ajusteDoMovimento } from "@/lib/estoqueAjustesRegras";
import { createPageUrl } from "@/utils";
import { textoDaUnidadeDigitada } from "@/lib/unidadeLancamentoRegras";
import { t } from "@/lib/i18n";

/** Chave do detalhe (prefixo `estoque`: o que invalida o estoque invalida o detalhe). */
export const chaveDetalheMovimento = (/** @type {string|null} */ empresaId, /** @type {string|null} */ id) => ["estoque", "movimento", empresaId, id];

/** @param {{ rotulo: string, valor: React.ReactNode, testId?: string }} props */
function Linha({ rotulo, valor, testId = undefined }) {
  if (valor === null || valor === undefined || valor === "") return null;
  return (
    <div className="b1-janela__linha">
      <dt>{rotulo}</dt>
      <dd data-testid={testId}>{valor}</dd>
    </div>
  );
}

/** @param {{ titulo: string, children: React.ReactNode }} props */
function Grupo({ titulo, children }) {
  return (
    <div className="min-w-0" data-testid={`movimento-grupo-${titulo.toLowerCase().replace(/[^a-z]+/g, "-")}`}>
      <div className="mg-b1-form-grid grid grid-cols-12">
        <SecaoForm titulo={titulo} />
      </div>
      <dl className="min-w-0">{children}</dl>
    </div>
  );
}

/** D-PROD-581: o movimento (ou parente) é o registro interno que desfaz o saldo de uma exclusão? @param {any} p */
const ehDesfazimento = (p) => Boolean(p) && typeof p.tipo_detalhado === "string" && p.tipo_detalhado.startsWith("estorno_");
/** A outra perna da transferência (nunca o registro da exclusão). @param {any} p */
const parPelaTransferencia = (p) => (p && !ehDesfazimento(p) ? p : null);

/** Parente do movimento: "Nº 12 — Compra (20 L)". @param {any} p */
const textoDoParente = (p) => (p ? `Nº ${p.numero} — ${rotuloDoMovimento({ tipo_detalhado: p.tipo_detalhado, tipo: p.tipo })} (${formatarQtd(p.quantidade, p.unidade)})` : "");

/**
 * Detalhe de UM movimento do estoque (D-PROD-255), SOMENTE LEITURA, numa só janela: 680px no desktop e
 * `b1-janela--tela-cheia` no celular. Sem segundo diálogo: o documento de origem é um link de navegação; a ENTRADA do
 * estoque (D-PROD-259, sem página própria) fecha esta janela e abre a da entrada (`onAbrirEntrada`); a SAÍDA manual
 * (D-PROD-264, `origem_sistema = saida_estoque`) faz o mesmo com a da saída (`onAbrirSaida`), e o AJUSTE de inventário
 * (D-PROD-272, documento `AJUSTE_ESTOQUE`) com a do ajuste (`onAbrirAjuste`).
 * @param {{ movimento: any|null, empresaId: string|null, onFechar: () => void, onAbrirEntrada?: (doc: { id: string, numero: string }) => void,
 *   onAbrirSaida?: (doc: { id: string, numero: string }) => void, onAbrirAjuste?: (doc: { id: string, numero: string }) => void }} props
 */
export default function JanelaMovimentoEstoque({ movimento, empresaId, onFechar, onAbrirEntrada = undefined, onAbrirSaida = undefined, onAbrirAjuste = undefined }) {
  const celular = useCelular();
  const id = movimento?.id ? String(movimento.id) : null;
  const consulta = useQuery({
    queryKey: chaveDetalheMovimento(empresaId, id),
    queryFn: () => detalharMovimentoEstoque(empresaId, /** @type {string} */ (id)),
    enabled: Boolean(empresaId && id),
    staleTime: 30 * 1000,
    refetchOnWindowFocus: false,
  });
  const d = /** @type {any} */ (consulta.data ?? null);
  // Enquanto o detalhe não chega, a linha da lista já mostra o essencial.
  const m = d ?? movimento;
  const vinculos = d?.vinculos ?? {};
  const camadas = Array.isArray(d?.camadas_consumidas) ? d.camadas_consumidas : [];
  const unidade = m?.unidade;
  // A saída manual é achada pelo documento do detalhe ou, sem ele, pelo `lancamento_origem_id` do movimento.
  const saida = saidaDoMovimento(d) ?? saidaDoMovimento(movimento);
  const ajuste = ajusteDoMovimento(d) ?? ajusteDoMovimento(movimento);

  return (
    <B1Janela
      aberto={Boolean(movimento)}
      onFechar={onFechar}
      titulo={m ? t("inventory.movimentoN", "Movimento nº {{numero}}", { numero: m.numero }) : t("inventory.movimento", "Movimento")}
      testId="janela-movimento-estoque"
      className={celular ? "b1-janela--tela-cheia" : ""}
      contentProps={{ className: celular ? "b1-janela__camada--tela-cheia" : "" }}
    >
      {m ? (
        <div className="min-w-0" data-testid="movimento-detalhe">
          <Grupo titulo={t("inventory.movimento", "Movimento")}>
            <Linha rotulo={t("inventory.data", "Data")} valor={formatarDia(m.data)} testId="movimento-data" />
            <Linha rotulo={t("inventory.tipo", "Tipo")} valor={rotuloDoMovimento(m)} testId="movimento-tipo" />
            <Linha rotulo={t("inventory.produto", "Produto")} valor={m.produto_nome} />
            <Linha rotulo={t("inventory.codigo", "Código")} valor={m.produto_codigo || null} testId="movimento-codigo" />
            <Linha rotulo={t("common.categoria", "Categoria")} valor={m.produto_categoria || null} testId="movimento-categoria" />
            <Linha rotulo={t("inventory.quantidade", "Quantidade")} valor={quantidadeComSinal(m)} testId="movimento-quantidade" />
            <Linha rotulo={t("inventory.digitadoComo", "Digitado como")} valor={textoDaUnidadeDigitada(m) || null} testId="movimento-digitado" />
            <Linha rotulo={t("inventory.deposito", "Depósito")} valor={depositoDoMovimento(m)} />
            <Linha rotulo={t("inventory.origem2", "Origem")} valor={ROTULO_ORIGEM[m.origem_sistema] !== rotuloDoMovimento(m) ? (ROTULO_ORIGEM[m.origem_sistema] ?? m.origem_sistema) : null} />
            <Linha rotulo={t("common.situacao", "Situação")} valor={rotuloSituacao(m)} testId="movimento-situacao" />
          </Grupo>

          <Grupo titulo={t("inventory.saldoECusto", "Saldo e custo")}>
            <Linha rotulo={t("inventory.saldoAntes", "Saldo antes")} valor={m.saldo_antes ? formatarQtd(m.saldo_antes, unidade) : ""} testId="movimento-saldo-antes" />
            <Linha rotulo={t("inventory.saldoDepois", "Saldo depois")} valor={m.saldo_depois ? formatarQtd(m.saldo_depois, unidade) : ""} testId="movimento-saldo-depois" />
            <Linha rotulo={t("inventory.custoUnitario", "Custo unitário")} valor={m.valor_unitario ? formatarCustoUnitario(m.valor_unitario) : ""} testId="movimento-custo" />
            <Linha rotulo={t("inventory.valor3", "Valor")} valor={m.valor_total ? formatarReais(m.valor_total) : ""} testId="movimento-valor" />
          </Grupo>

          {consulta.isError ? (
            <p role="alert" className="mt-2 text-[13px] text-[var(--ds-erro)]" data-testid="movimento-erro">
              {getApiErrorMessage(consulta.error, t("inventory.naoFoiPossivelAbrirODetalheDo2", "Não foi possível abrir o detalhe do movimento."))}
              {" "}
              <button type="button" className="underline" onClick={() => consulta.refetch()}>
                {t("common.tentarNovamente", "Tentar novamente")}
              </button>
            </p>
          ) : null}

          {d ? (
            <>
              {d.documento || saida || ajuste || d.numero_documento || d.fornecedor_nome || d.motivo || d.observacoes || d.responsavel || Object.values(vinculos).some(Boolean) ? (
                <Grupo titulo={t("inventory.origemDoMovimento", "Origem do movimento")}>
                  <Linha
                    rotulo={t("inventory.documento", "Documento")}
                    testId="movimento-documento"
                    valor={
                      ajuste && onAbrirAjuste ? (
                        <button type="button" className="underline" onClick={() => onAbrirAjuste(ajuste)} data-testid="movimento-abrir-ajuste">
                          {ajuste.rotulo || (ajuste.numero ? t("inventory.ajusteDeInventarioN", "Ajuste de inventário nº {{numero}}", { numero: ajuste.numero }) : t("inventory.ajusteDeInventario", "Ajuste de inventário"))}
                        </button>
                      ) : saida && onAbrirSaida ? (
                        <button type="button" className="underline" onClick={() => onAbrirSaida(saida)} data-testid="movimento-abrir-saida">
                          {saida.rotulo || (saida.numero ? t("inventory.saidaN", "Saída nº {{numero}}", { numero: saida.numero }) : t("inventory.saidaManual", "Saída manual"))}
                        </button>
                      ) : d.documento?.tipo === "ENTRADA_ESTOQUE" && onAbrirEntrada ? (
                        <button type="button" className="underline" onClick={() => onAbrirEntrada(d.documento)} data-testid="movimento-abrir-entrada">
                          {d.documento.rotulo}
                        </button>
                      ) : d.documento?.pagina ? (
                        <Link className="underline" to={createPageUrl(d.documento.pagina)}>
                          {d.documento.rotulo}
                        </Link>
                      ) : d.documento ? (
                        d.documento.rotulo
                      ) : null
                    }
                  />
                  <Linha rotulo={t("inventory.nota", "Nota")} valor={[d.tipo_documento, d.numero_documento].filter(Boolean).join(" ")} />
                  <Linha rotulo={t("inventory.fornecedor", "Fornecedor")} valor={d.fornecedor_nome} />
                  <Linha rotulo={t("inventory.area", "Área")} valor={vinculos.area} />
                  <Linha rotulo={t("inventory.lote", "Lote")} valor={vinculos.lote} />
                  <Linha rotulo={t("inventory.maquina", "Máquina")} valor={vinculos.maquina} />
                  <Linha rotulo={t("inventory.centroDeCusto", "Centro de custo")} valor={vinculos.centro_custo} />
                  <Linha rotulo={t("inventory.motivo", "Motivo")} valor={d.motivo} />
                  <Linha rotulo={t("common.observacoes", "Observações")} valor={d.observacoes} />
                  <Linha rotulo={t("inventory.responsavel", "Responsável")} valor={d.responsavel} />
                </Grupo>
              ) : null}

              {camadas.length ? (
                <Grupo titulo={t("inventory.camadasConsumidas", "Camadas consumidas")}>
                  {camadas.map((/** @type {any} */ c, /** @type {number} */ i) => (
                    <Linha
                      key={`${c.lote_id ?? "lote"}-${i}`}
                      testId={`movimento-camada-${i}`}
                      rotulo={[c.numero_documento ? t("inventory.notaN", "Nota {{numero}}", { numero: c.numero_documento }) : t("inventory.camada", "Camada"), c.fornecedor_nome, c.data_documento ? formatarDia(c.data_documento) : null].filter(Boolean).join(" · ")}
                      valor={`${formatarQtd(c.quantidade, c.unidade)} × ${formatarCustoUnitario(c.custo_unitario)}`}
                    />
                  ))}
                </Grupo>
              ) : null}

              {/* D-PROD-581: excluir é excluir — o registro interno que desfaz o saldo não aparece como "estorno". */}
              {ehDesfazimento(d.filho) ? (
                <Grupo titulo={t("inventory.exclusao", "Exclusão")}>
                  <Linha rotulo={t("inventory.excluidoEm", "Excluído em")} valor={formatarDia(d.filho.data)} testId="movimento-excluido-em" />
                </Grupo>
              ) : null}
              {ehDesfazimento(d) && d.pai ? (
                <Grupo titulo={t("inventory.exclusao", "Exclusão")}>
                  <Linha rotulo={t("inventory.movimentoExcluido", "Movimento excluído")} valor={textoDoParente(d.pai)} testId="movimento-pai" />
                </Grupo>
              ) : null}
              {d.origem_sistema === "deposito" && !ehDesfazimento(d) && (parPelaTransferencia(d.pai) || parPelaTransferencia(d.filho)) ? (
                <Grupo titulo={t("inventory.transferencia", "Transferência")}>
                  <Linha rotulo={t("inventory.movimentoPar", "Movimento par")} valor={textoDoParente(parPelaTransferencia(d.filho) ?? parPelaTransferencia(d.pai))} testId="movimento-filho" />
                </Grupo>
              ) : null}

            </>
          ) : consulta.isLoading ? (
            <p role="status" className="mt-2 text-[13px] text-[var(--ds-texto-2)]" data-testid="movimento-carregando">
              {t("inventory.carregandoDetalhe", "Carregando detalhe…")}
            </p>
          ) : null}
        </div>
      ) : null}
    </B1Janela>
  );
}
