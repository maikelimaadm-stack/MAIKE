import React, { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { listarLotesDisponiveis } from "@/services/estoqueConsultaService";
import { Lock } from "lucide-react";
import { erroDaEscolha, fatiasMantidas, sugestaoFefo, textoDaQuantidadeDoLote, usaLoteVencidoNaEscolha } from "@/lib/estoqueLotesRegras";
import { API_ERROR_CODES, getApiErrorMessage, isApiError } from "@/apis/_core/ApiError";
import "@/styles/lancar-atividade.css";
import { LinhaItem, Resumo, Nota } from "@/components/lotes/LancLotePadrao";
import { decimalNoCampo, digitadoComVirgula, juntarData, numeroNaTela } from "@/lib/regional/formato";
import { t } from "@/lib/i18n";

/** AAAA-MM-DD → dd/mm/aaaa. @param {string} dia */
const diaBr = (dia) => (/^\d{4}-\d{2}-\d{2}/.test(dia) ? juntarData(dia.slice(8, 10), dia.slice(5, 7), dia.slice(0, 4)) : dia);

const fmt = (/** @type {unknown} */ v) => {
  const n = Number(v);
  return Number.isFinite(n) ? numeroNaTela(n, { maximumFractionDigits: 4 }) : "";
};

/**
 * Soma ao saldo de cada lote o que a saída gravada já baixou dele (edição: o servidor estorna antes de baixar de novo).
 * Lote que a linha esgotou (fora da lista) volta com o que ela usou, com o fabricante e a validade quando a fatia os diz
 * (e então entra na ordem do vencimento). @param {any[]} lotes
 * @param {Array<{ lote_id?: string, quantidade?: string|number, lote_fabricante?: string|null, data_validade?: string|null }>|null|undefined} devolvidos
 * @param {string|null} [hoje] AAAA-MM-DD, para dizer se o que voltou está vencido
 */
export const comDevolvidos = (lotes, devolvidos, hoje = null) => {
  if (!Array.isArray(devolvidos) || !devolvidos.length) return lotes;
  const porId = new Map();
  for (const f of devolvidos) {
    const id = String(f?.lote_id ?? "");
    const q = Number(f?.quantidade);
    if (!id || !Number.isFinite(q) || q <= 0) continue;
    porId.set(id, (porId.get(id) ?? 0) + q);
  }
  if (!porId.size) return lotes;
  const q4 = (/** @type {number} */ n) => (Math.round(n * 10000) / 10000).toFixed(4);
  const somados = lotes.map((l) => (porId.has(String(l.id)) ? { ...l, quantidade_disponivel: q4(Number(l.quantidade_disponivel) + porId.get(String(l.id))) } : l));
  const faltam = [...porId.entries()].filter(([id]) => !lotes.some((l) => String(l.id) === id));
  const voltaram = faltam.map(([id, q]) => {
    const f = devolvidos.find((d) => String(d?.lote_id ?? "") === id);
    const validade = f?.data_validade ?? null;
    return { id, lote_fabricante: f?.lote_fabricante ?? null, data_validade: validade, quantidade_disponivel: q4(q), vencido: Boolean(validade && hoje && validade < hoje), _daLinha: true };
  });
  if (!voltaram.some((l) => l.data_validade)) return [...somados, ...voltaram];
  const fim = (/** @type {any} */ l) => l.data_validade ?? "9999-12-31";
  return [...somados, ...voltaram].sort((a, b) => (fim(a) < fim(b) ? -1 : fim(a) > fim(b) ? 1 : 0));
};

/** Tamanho máximo da frase do servidor mostrada no aviso (uma linha, sem marcação). */
const MAX_FRASE_SERVIDOR = 200;

/**
 * O aviso de quando a lista dos lotes não veio, pelo tipo do erro: sem internet (sem resposta, ou o aparelho sem rede)
 * ou recusa/erro do servidor — com a frase do servidor quando ela serve para a tela (uma linha, curta, sem marcação),
 * senão a mensagem do catálogo do app. Nos dois casos o envio sai do lote que vence primeiro (o servidor confere).
 * `mantem`: a saída editada, que sem a lista fica nos lotes que já tinha.
 * @param {unknown} erro @param {boolean} [online] @param {boolean} [mantem]
 * @returns {{ tipo: "sem-internet" | "servidor", texto: string }}
 */
export const avisoSemLista = (erro, online = typeof navigator === "undefined" || navigator.onLine !== false, mantem = false) => {
  const fim = mantem ? t("livestock.aoSalvarFicaNosLotesDestaSaida", "Ao salvar, fica nos lotes desta saída.") : t("livestock.aoSalvarSaiDoLoteQueVence", "Ao salvar, sai do lote que vence primeiro.");
  const e = /** @type {any} */ (erro);
  const semRede = !online || !erro || e?.code === API_ERROR_CODES.PROVIDER_UNAVAILABLE || (!isApiError(erro) && e instanceof TypeError);
  if (semRede) return { tipo: "sem-internet", texto: t("livestock.semAListaDosLotesAgoraSem", "Sem a lista dos lotes agora (sem internet). {{fim}}", { fim }) };
  const bruta = typeof e?.cause?.message === "string" ? e.cause.message.trim() : "";
  const frase = bruta && bruta.length <= MAX_FRASE_SERVIDOR && !/[\r\n<>]/.test(bruta) ? bruta : getApiErrorMessage(erro, t("livestock.erroNoServidor", "Erro no servidor."));
  const motivo = `${frase.charAt(0).toUpperCase()}${frase.slice(1)}`.replace(/[.\s]+$/, "");
  return { tipo: "servidor", texto: t("livestock.oServidorNaoMandouAListaDos", "O servidor não mandou a lista dos lotes: {{motivo}}. {{fim}}", { motivo, fim }) };
};

/**
 * D-PROD-282 — campo "Lote" de QUALQUER tela que tira produto com lote do estoque (Saída e transferência do Estoque,
 * cocho, venda do financeiro, linha de produto da atividade, abastecimento). Mostra a sugestão FEFO (o lote que vence
 * primeiro; o servidor aplica a mesma sem a lista) e deixa trocar e dividir entre lotes ("Escolher lotes"). D-PROD-550:
 * o lote vencido entra sem pedir confirmação. Produto sem lote: não aparece e não lê nada.
 *
 * O estado vive em quem usa: `lotes` (null = FEFO; [{ id, quantidade }] = escolha manual) e `confirmaVencido`. O campo
 * devolve, por `onMudar`, o que só ele sabe: `loteVencido` (a escolha usa lote vencido) e `erroLote` (soma, saldo).
 * `quantidade` é NÚMERO na unidade de ESTOQUE do produto (kg ou L). Cabe em 390 px: lista empilhada, sem tabela.
 * @param {{
 *   empresaId: string|null|undefined, produto: any, localId: string|null|undefined, quantidade: number,
 *   lotes: Array<{ id: string, quantidade: string }>|null|undefined, confirmaVencido?: boolean,
 *   loteVencido?: boolean, erroLote?: string, onMudar: (patch: Record<string, unknown>) => void,
 *   testId: string, className?: string, desabilitado?: boolean, mantidos?: import("@/lib/estoqueLotesRegras").FatiaGravada[]|null,
 *   devolvidos?: Array<{ lote_id?: string, quantidade?: string|number, lote_fabricante?: string|null, data_validade?: string|null }>|null,
 * }} props
 * `mantidos` (edição de uma saída gravada): os lotes de onde a linha saiu. Sem escolha manual, a saída continua neles
 * (`fatiasMantidas`, a regra do servidor) e eles aparecem no lugar da sugestão. "Escolher lotes" parte deles.
 * `devolvidos` (edição, mesmo produto e local): as fatias que a própria saída gravada já baixou (`[{ lote_id,
 * quantidade }]`). O servidor estorna a saída antes de baixar de novo, então essas quantidades voltam ao saldo de cada
 * lote para conferir e escolher (um lote que a linha esgotou volta à lista).
 * Sem a lista dos lotes (sem internet, ou a leitura falhou), o campo não acusa saldo: diz que o lote que vence primeiro
 * é aplicado no envio e deixa a conferência para o servidor (o registro sem internet vai para a fila). O aviso diz o
 * motivo pelo tipo do erro (`avisoSemLista`: sem internet ou erro do servidor, com a frase dele) e "Tentar de novo"
 * relê a lista (o mesmo link de texto do "Escolher lotes").
 */
export default function CampoLotes({ empresaId, produto, localId, quantidade, lotes: escolha, loteVencido, erroLote, onMudar, testId, className = "col-span-12", desabilitado = false, mantidos = null, devolvidos = null }) {
  const produtoId = produto?.id;
  const ativo = Boolean(produto?.controla_lote && produtoId && localId && empresaId);
  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: ["estoque", "lotes-disponiveis", empresaId, produtoId, localId],
    queryFn: () => listarLotesDisponiveis(/** @type {string} */ (empresaId), produtoId, localId),
    enabled: ativo,
    staleTime: 15_000,
  });
  const lotes = comDevolvidos(/** @type {any[]} */ (data?.lotes ?? []), devolvidos, data?.hoje ?? null);
  // Sem a lista (consulta parada sem internet, ou com erro): nada a conferir aqui; o servidor aplica o FEFO no envio.
  const semLista = ativo && !isLoading && data === undefined;
  const total = Number.isFinite(Number(quantidade)) ? Number(quantidade) : 0;
  const mantem = Boolean(mantidos?.length) && !Array.isArray(escolha);
  const vencidoAgora = ativo && !mantem && !semLista && usaLoteVencidoNaEscolha(escolha, total, lotes);
  const erroAgora = ativo && !isLoading && !semLista ? erroDaEscolha(escolha, total, lotes) : "";
  // A validação de quem usa é pura: o campo devolve o que só ele sabe (vencido, erro dos lotes).
  useEffect(() => {
    if (!produto?.controla_lote) return;
    if (Boolean(loteVencido) !== Boolean(vencidoAgora) || (erroLote ?? "") !== (erroAgora || "")) {
      onMudar({ loteVencido: Boolean(vencidoAgora), erroLote: erroAgora || "" });
    }
  }, [vencidoAgora, erroAgora, produto?.controla_lote]);
  if (!produto?.controla_lote) return null;
  if (!localId) {
    return <p className={`${className} mk-lt__nota`} data-testid={`${testId}-sem-deposito`}>{t("livestock.escolhaODepositoParaVerOsLotes", "Escolha o depósito para ver os lotes.")}</p>;
  }
  // D-PROD-550: a unidade de estoque do cadastro (UN, SC, LT…), não só L ou kg.
  const unidade = !data?.unidade || data.unidade === "KG" ? "kg" : String(data.unidade);
  const manual = Array.isArray(escolha);
  const fatias = mantem ? fatiasMantidas(/** @type {any[]} */ (mantidos), total, lotes) : sugestaoFefo(lotes, total).fatias;
  const erro = mantem || semLista ? "" : erroDaEscolha(escolha, total, lotes);
  const nome = (/** @type {any} */ l) => l?.lote_fabricante ?? (l?._daLinha ? t("livestock.loteJaUsadoNestaLinha", "Lote já usado nesta linha") : t("livestock.semLote", "Sem lote"));
  const qtdManual = (/** @type {string} */ id) => escolha?.find((f) => f.id === id)?.quantidade ?? "";
  const mudarQtd = (/** @type {string} */ id, /** @type {string} */ valor) => {
    const outros = (escolha ?? []).filter((f) => f.id !== id);
    onMudar({ lotes: valor ? [...outros, { id, quantidade: valor }] : outros, confirmaVencido: false });
  };
  const soma = (escolha ?? []).reduce((t, f) => t + (Number(digitadoComVirgula(String(f.quantidade)).replace(",", ".")) || 0), 0);
  // D-PROD-556: o desenho do lote das atividades (D-PROD-540). Automático = caixa cinza com uma linha por lote usado;
  // o vencido só com o nome em vermelho, sem aviso. "Escolher lotes" = uma linha por lote, "X de 🔒saldo" e "Usando".
  return (
    <div className={`${className} mk-lotes`} data-testid={testId}>
      <div className="mk-lotes__topo">
        <span className="mk-lotes__tit">{t("livestock.lote", "Lote")}</span>
        <button
          type="button"
          className="mk-ati__link"
          disabled={desabilitado || (semLista && !manual)}
          onClick={() => onMudar({ lotes: manual ? null : fatias.map((f) => ({ id: f.id, quantidade: decimalNoCampo(f.quantidade) })), confirmaVencido: false })}
          data-testid={`${testId}-alternar`}
        >
          {manual ? t("livestock.voltarParaAutomatico", "Voltar para automático") : t("livestock.escolherLotes", "Escolher lotes")}
        </button>
      </div>
      {isLoading ? <Nota>{t("livestock.lendoOsLotes", "Lendo os lotes…")}</Nota> : null}
      {semLista ? (
        <>
          <Nota data-testid={`${testId}-sem-lista`} data-tipo={avisoSemLista(error, undefined, mantem).tipo}>{avisoSemLista(error, undefined, mantem).texto}</Nota>
          <button type="button" className="mk-ati__link" disabled={isFetching} onClick={() => { refetch(); }} data-testid={`${testId}-tentar-de-novo`}>
            {isFetching ? t("livestock.lendoOsLotes", "Lendo os lotes…") : t("livestock.tentarDeNovo", "Tentar de novo")}
          </button>
        </>
      ) : null}
      {!isLoading && !semLista && !lotes.length ? <Nota alerta data-testid={`${testId}-vazio`}>{t("livestock.nenhumLoteComSaldoNesteDeposito", "Nenhum lote com saldo neste depósito.")}</Nota> : null}
      {!manual && lotes.length ? (
        fatias.length ? (
          <div className="mk-ati__auto" data-testid={`${testId}-${mantem ? "mantidos" : "sugestao"}`}>
            <span className="mk-ati__auto-tit">{mantem ? t("livestock.osLotesDestaSaida", "Os lotes desta saída") : t("livestock.automaticoPeloVencimento", "Automático pelo vencimento")}</span>
            {fatias.map((f) => {
              const l = lotes.find((x) => x.id === f.id);
              return (
                <span key={f.id} className="mk-ati__auto-lin">
                  <b className={l?.vencido ? "is-vencido" : undefined}>{nome(l)}</b> · {fmt(f.quantidade)} {unidade}
                </span>
              );
            })}
          </div>
        ) : (
          <Nota testId={`${testId}-sugestao`}>{t("livestock.informeAQuantidadeParaVerDeQual", "Informe a quantidade para ver de qual lote sai.")}</Nota>
        )
      ) : null}
      {manual ? (
        <div className="mk-lotes__lista" data-testid={`${testId}-manual`}>
          {lotes.map((l) => (
            <LinhaItem
              key={l.id}
              className="mk-ati__lote"
              nome={nome(l)}
              sub={l.data_validade ? l.vencido ? t("livestock.vencidoEm", "Vencido em {{dia}}", { dia: diaBr(l.data_validade) }) : t("livestock.venceEm", "Vence {{dia}}", { dia: diaBr(l.data_validade) }) : t("livestock.semValidade", "Sem validade")}
              subClasse={`mk-ati__lote-venc${l.vencido ? " is-vencido" : ""}`}
              alerta={Boolean(l.vencido)}
              total={fmt(l.quantidade_disponivel)}
              totalRotulo={t("inventory.saldoDoLote", "saldo do lote {{saldo}}", { saldo: `${fmt(l.quantidade_disponivel)} ${unidade}` })}
            >
              <input
                type="text"
                inputMode="decimal"
                className="mk-mv__qtd-ed"
                value={qtdManual(l.id)}
                disabled={desabilitado}
                onChange={(e) => mudarQtd(l.id, textoDaQuantidadeDoLote(e.target.value))}
                placeholder="0"
                aria-label={t("inventory.quantidadeDoLoteN", "Quantidade do lote {{lote}}", { lote: l.lote_fabricante ?? "" }).trim()}
                data-testid={`${testId}-qtd-${l.id}`}
              />
            </LinhaItem>
          ))}
          <Resumo rotulo={t("livestock.usando", "Usando")} testId={`${testId}-usando`}>{t("livestock.de", "{{soma}} de {{total}} {{unidade}}", { soma: fmt(soma), total: fmt(total), unidade })}</Resumo>
        </div>
      ) : null}
      {erro ? <Nota alerta testId={`${testId}-erro`}>{erro}</Nota> : null}
    </div>
  );
}
