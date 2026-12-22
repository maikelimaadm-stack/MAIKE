import React from "react";
import { ArrowDownLeft, ArrowUpRight, Calendar } from "lucide-react";
import { ehCanonico, ehPositivo, formatarMoeda, formatarNumero, somar } from "@/lib/dinheiroDecimal";
import { diasEntre, ehDiaValido, formatarDia } from "@/lib/diaCivil";
import { ROTULO_DIRECAO } from "@/services/operacaoFinanceiraService";
import { ROTULO_SITUACAO_REGISTRO, Selo } from "@/components/financeiroGestao/SeloLancamento";
import { situacaoDoLancamento, situacaoNaLista } from "@/components/financeiroGestao/lancamentoModelo";
import { t } from "@/lib/i18n";

/**
 * As peças de leitura do lançamento na lista e no registro (D-PROD-727): a direção com a seta, o prazo do vencimento em
 * dias, o corpo do card e a soma do rodapé. Só mostram o que o servidor já manda; nenhuma regra muda aqui.
 */

/** Seta e rótulo de "A pagar" / "A receber". @param {{ direcao: string, tamanho?: number, children?: React.ReactNode }} props */
export function DirecaoLancamento({ direcao, tamanho = 14, children = undefined }) {
  const pagar = direcao === "PAGAR";
  const Seta = pagar ? ArrowUpRight : ArrowDownLeft;
  return (
    <span className="lf-direcao" data-direcao={direcao}>
      <Seta size={tamanho} aria-hidden />
      {children ?? <span>{ROTULO_DIRECAO[/** @type {keyof typeof ROTULO_DIRECAO} */ (direcao)] ?? direcao}</span>}
    </span>
  );
}

/** "há 2 dias", "hoje", "em 22 dias". @param {string|null|undefined} vencimento @param {string|null|undefined} hoje */
export const prazoDoVencimento = (vencimento, hoje) => {
  if (!ehDiaValido(vencimento) || !ehDiaValido(hoje)) return "";
  const dias = diasEntre(String(hoje), String(vencimento));
  if (dias === null) return "";
  if (dias === 0) return t("finance.hoje", "hoje");
  if (dias < 0) return t("finance.haDias", { one: "há {{count}} dia", other: "há {{count}} dias" }, { count: -dias });
  return t("finance.emDias", { one: "em {{count}} dia", other: "em {{count}} dias" }, { count: dias });
};

/** O lançamento ainda tem dinheiro a pagar ou receber? @param {any} item */
export const temSaldoAberto = (item) => situacaoDoLancamento(item) === "CONFIRMADO" && ehCanonico(item?.saldo_aberto) && ehPositivo(item.saldo_aberto);

/** Prazo só do que está em aberto: rascunho e quitado mostram a data sem contagem. @param {any} item @param {string} [hoje] */
const prazoDaLinha = (item, hoje) => (temSaldoAberto(item) ? prazoDoVencimento(item.proximo_vencimento, hoje) : "");

/** Valor na moeda do documento; sem o símbolo quando a coluna já diz tudo e a moeda é a da empresa. @param {any} item @param {string} campo @param {{ locale: string, moeda?: string }} c */
export const valorNaColuna = (item, campo, { locale, moeda }) => {
  const v = item?.[campo];
  if (v == null) return "–";
  const casas = Number.isInteger(item.moeda_casas) ? item.moeda_casas : 2;
  if (moeda && item.moeda && moeda !== item.moeda) return formatarMoeda(String(v), { locale, moeda: item.moeda, casas });
  return formatarNumero(String(v), { locale, casasMin: casas, casasMax: casas });
};

/** Data e prazo do vencimento na tabela: em duas linhas na tabela estreita. @param {{ item: any, locale: string, hoje?: string, duasLinhas?: boolean }} props */
export function VencimentoNaTabela({ item, locale, hoje = undefined, duasLinhas = false }) {
  if (!item.proximo_vencimento) return "–";
  const vencido = situacaoNaLista(item, hoje) === "VENCIDO";
  const prazo = prazoDaLinha(item, hoje);
  return (
    <span className={`lf-vencimento${vencido ? " is-vencido" : ""}${duasLinhas ? " lf-duas-linhas" : ""}`}>
      <span className="lf-vencimento__dia">{formatarDia(item.proximo_vencimento, locale)}</span>
      {prazo ? <span className="lf-vencimento__prazo">{vencido && !duasLinhas ? t("finance.vencidoPrazo", "vencido {{prazo}}", { prazo }) : prazo}</span> : null}
    </span>
  );
}

const CAMPOS_DO_DESENHO = new Set(["numero", "parceiro", "direcao", "status", "saldo_aberto", "valor_total", "proximo_vencimento"]);

/**
 * O corpo do card no computador e da linha no celular. Respeita os campos escolhidos em "Configurar campos dos cartões":
 * campo desligado some, e campo a mais entra embaixo, com o rótulo.
 * @param {{ item: any, locale: string, hoje?: string, campos: string[], colunas: Array<{ id: string, label: string }>, valorDoCampo: (item: any, id: string) => string, celular: boolean }} props
 */
export function CorpoDoCardLancamento({ item, locale, hoje = undefined, campos, colunas, valorDoCampo, celular }) {
  const tem = (/** @type {string} */ id) => campos.includes(id);
  const situacao = situacaoNaLista(item, hoje);
  const vencido = situacao === "VENCIDO";
  const aberto = tem("saldo_aberto") && temSaldoAberto(item);
  const comValor = aberto || tem("valor_total") || tem("saldo_aberto");
  const valor = aberto ? valorDoCampo(item, "saldo_aberto") : valorDoCampo(item, "valor_total") || "–";
  const prazo = prazoDaLinha(item, hoje);
  const dia = tem("proximo_vencimento") && item.proximo_vencimento ? formatarDia(item.proximo_vencimento, locale) : "";
  const nome = item.parceiro_nome || "–";
  const rotuloSituacao = ROTULO_SITUACAO_REGISTRO[situacao] ?? item.status ?? "";
  const extras = campos.filter((id) => !CAMPOS_DO_DESENHO.has(id)).map((id) => ({ id, rotulo: colunas.find((c) => c.id === id)?.label ?? "", valor: valorDoCampo(item, id) })).filter((x) => x.valor);

  if (celular) {
    // Vencido e a vencer já se leem no vencimento; as outras situações vão escritas.
    const detalhe = [
      dia && vencido ? t("finance.venceu", "Venceu {{dia}}", { dia }) : dia && aberto ? t("finance.vence", "Vence {{dia}}", { dia }) : tem("status") ? rotuloSituacao : "",
      dia && !vencido && !aberto ? dia : prazo && dia ? prazo : "",
      ...extras.map((x) => `${x.rotulo} ${x.valor}`),
    ].filter(Boolean);
    return (
      <span className="ds-linha__conteudo">
        <span className="ds-linha__texto">
          <span className="ds-linha__titulo">
            <span className="ds-linha__nome">{nome}</span>
          </span>
          {detalhe.length ? <span className={`ds-linha__detalhe${vencido ? " lf-vencida" : ""}`} data-testid={`lancamento-detalhe-${item.id}`}>{detalhe.join(" · ")}</span> : null}
        </span>
        <span className="ds-linha__valor">
          {comValor ? <span className={`ds-linha__numero${aberto ? "" : " lf-suave"}`}>{valor}</span> : null}
          {tem("direcao") ? <span className="ds-linha__rotulo"><DirecaoLancamento direcao={item.direcao} tamanho={12} /></span> : null}
        </span>
      </span>
    );
  }

  return (
    <>
      <span className="lf-card__topo">
        <span className="b1-card__avatar inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--mg-accent)] text-[11px] font-bold text-white" aria-hidden>{iniciais(nome)}</span>
        <span className="mg-b1-card__head">
          <span className="mg-b1-card__title">{nome}</span>
          <span className="mg-b1-card__sub b1-card__sub lf-card__sub">
            {tem("direcao") ? <DirecaoLancamento direcao={item.direcao} tamanho={12} /> : null}
            {tem("direcao") && item.numero != null ? <span aria-hidden>·</span> : null}
            {item.numero != null ? <span>{t("finance.numeroDoLancamento", "Nº {{numero}}", { numero: item.numero })}</span> : null}
          </span>
        </span>
      </span>
      {comValor || tem("status") ? (
        <span className="lf-card__meio">
          {comValor ? (
            <span className="lf-card__valor">
              <span className="lf-card__rotulo">{aberto ? t("finance.emAberto", "Em aberto") : t("finance.total", "Total")}</span>
              <span className={`lf-card__numero${aberto ? "" : " is-suave"}`}>{valor}</span>
            </span>
          ) : null}
          {tem("status") ? <Selo status={situacao} rotulo={rotuloSituacao} testId={`lancamento-situacao-${item.id}`} /> : null}
        </span>
      ) : null}
      {dia ? (
        <span className={`lf-card__pe${vencido ? " is-vencido" : ""}`}>
          <Calendar size={14} aria-hidden />
          <span className="lf-card__dia">{vencido ? t("finance.venceu", "Venceu {{dia}}", { dia }) : t("finance.vence", "Vence {{dia}}", { dia })}</span>
          {prazo ? <span className="lf-card__prazo">{prazo}</span> : null}
        </span>
      ) : null}
      {extras.length ? (
        <dl className="mg-b1-card__fields">
          {extras.map((x) => (
            <div className="b1-card__par" key={x.id}>
              <dt className="mg-b1-card__label">{x.rotulo}</dt>
              <dd className="mg-b1-card__value">{x.valor}</dd>
            </div>
          ))}
        </dl>
      ) : null}
    </>
  );
}

const iniciais = (/** @type {string} */ s) => s.replace(/[^\p{L}\p{N} ]/gu, "").trim().slice(0, 3).toUpperCase() || "—";

/** A cor do ponto da linha no celular: vencido, em rascunho (e fora de uso) ou em dia. @param {any} item @param {string} [hoje] */
export const corDoPonto = (item, hoje) => {
  const s = situacaoNaLista(item, hoje);
  if (s === "VENCIDO") return "var(--ds-erro)";
  return s === "CONFIRMADO" ? "var(--ds-acento)" : "var(--ds-texto-3)";
};

/**
 * Quanto falta pagar e receber nas linhas da lista (com os filtros da tela). Moedas diferentes não se somam: devolve null.
 * @param {any[]} linhas @param {string} moedaDaEmpresa
 * @returns {{ pagar: string, receber: string, moeda: string, casas: number } | null}
 */
export const somaEmAberto = (linhas, moedaDaEmpresa) => {
  const abertas = linhas.filter(temSaldoAberto);
  if (!abertas.length) return null;
  const moeda = abertas[0].moeda || moedaDaEmpresa;
  if (abertas.some((l) => (l.moeda || moedaDaEmpresa) !== moeda)) return null;
  const casas = Number.isInteger(abertas[0].moeda_casas) ? abertas[0].moeda_casas : 2;
  const de = (/** @type {string} */ d) => somar(abertas.filter((l) => l.direcao === d).map((l) => String(l.saldo_aberto)), casas);
  return { pagar: de("PAGAR"), receber: de("RECEBER"), moeda, casas };
};

/** O total do rodapé da tabela. `parcial`: ainda há páginas para carregar. @param {{ linhas: any[], locale: string, moeda: string, parcial?: boolean }} props */
export function TotaisEmAberto({ linhas, locale, moeda, parcial = false }) {
  const soma = somaEmAberto(linhas, moeda);
  if (!soma) return null;
  const dinheiro = (/** @type {string} */ v) => formatarMoeda(v, { locale, moeda: soma.moeda, casas: soma.casas });
  return (
    <span className="lf-totais" data-testid="lancamentos-totais" title={parcial ? t("finance.somaDosLancamentosCarregados", "Soma dos lançamentos já carregados na lista") : undefined}>
      <span className="lf-totais__item">
        <DirecaoLancamento direcao="PAGAR"><span>{parcial ? t("finance.aPagarCarregados", "A pagar (carregados)") : t("finance.aPagar2", "A pagar")}</span></DirecaoLancamento>
        <strong>{dinheiro(soma.pagar)}</strong>
      </span>
      <span className="lf-totais__item">
        <DirecaoLancamento direcao="RECEBER"><span>{parcial ? t("finance.aReceberCarregados", "A receber (carregados)") : t("finance.aReceber2", "A receber")}</span></DirecaoLancamento>
        <strong>{dinheiro(soma.receber)}</strong>
      </span>
    </span>
  );
}

