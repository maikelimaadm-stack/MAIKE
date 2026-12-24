import React from "react";
import { Plus } from "lucide-react";
import B1Field from "@/components/cadastro/base1/B1Field";
import { CampoTexto, CartaoForm } from "@/components/gestao/GestaoFormParts";
import CampoEscolhaCurta from "@/components/estoque/CampoEscolhaCurta";
import { CampoDia, CampoNumero, ValorCalculado } from "@/components/financeiroGestao/CamposLancamento";
import SeletorPaginadoGestao from "@/components/financeiroGestao/SeletorPaginadoGestao";
import { useCelular } from "@/components/common/MobileSheet";
import TabelaProdutosMovimento from "@/components/estoque/TabelaProdutosMovimento";
import { formatarCustoUnitario, formatarDia, formatarQtd } from "@/lib/estoqueConsultaRegras";
import { LIMITES_ENTRADA, LOCALE_ENTRADA, comProduto, custoPorUnidadeDeEstoque, equivalenciaDaLinha, unidadeEstoqueDe, unidadesDoProduto } from "@/lib/estoqueEntradasRegras";
import { FALTA, MAX_ITENS_AJUSTE, ROTULO_TIPO_AJUSTE, SEM_DIFERENCA, SOBRA, diferencaDaLinha, formatarDiferenca, linhaVaziaAjuste, loteDigitado, loteNoDeposito, precisaCusto, precisaLote, precisaValidade } from "@/lib/estoqueAjustesRegras";
import { textoProdutoSemDeposito, listarCentrosDaEntrada, listarDepositosDaSaida, listarProdutosDaEntrada } from "@/services/estoqueEntradasService";
import { depositoValeParaProduto } from "@/lib/depositosDoProduto";
import { B1BotaoDeApoio, B1TextoDeApoio } from "@/components/cadastro/base1/B1Linha";
import { simboloDaEmpresa } from "@/lib/regional/formato";
import { t, tn } from "@/lib/i18n";

/** @param {any} o */
const opcaoProduto = (o) => (o ? { id: String(o.id), rotulo: String(o.nome ?? ""), unidade_estoque: o.unidade_estoque, peso_por_saco_kg: o.peso_por_saco_kg ?? null, unidades_conversao: Array.isArray(o.unidades_conversao) ? o.unidades_conversao : [], ...(Array.isArray(o.locais_estoque_ids) ? { locais_estoque_ids: o.locais_estoque_ids.map(String) } : {}) } : null);
/** @param {any} o */
const opcaoSimples = (o) => (o ? { id: String(o.id), rotulo: String(o.nome ?? "") } : null);

const COR_DIFERENCA = /** @type {Record<string, string>} */ ({
  [SOBRA]: "text-[var(--ds-acento-texto)]",
  [FALTA]: "text-[var(--ds-erro)]",
});

const COLUNAS_AJUSTE = [
  { id: "produto", get titulo() { return t("inventory.produto", "Produto"); }, largura: 220 },
  { id: "unidade", get titulo() { return t("common.unidade", "Unidade"); }, largura: 100 },
  { id: "deposito", get titulo() { return t("inventory.localDeEstoque", "Local de estoque"); }, largura: 190 },
  { id: "contado", get titulo() { return t("inventory.contado", "Contado"); }, numero: true, largura: 120 },
  { id: "saldo", get titulo() { return t("inventory.saldoAtual", "Saldo atual"); }, numero: true, largura: 120 },
  { id: "diferenca", get titulo() { return t("inventory.diferenca", "Diferença"); }, numero: true, largura: 150 },
];

/**
 * O que a linha do AJUSTE (D-PROD-272) calcula: o saldo atual do depósito e a diferença (sobra +, falta −, sem
 * diferença). @param {any} linha @param {{ data?: any, isLoading?: boolean, isError?: boolean } | undefined} saldo
 */
function contaDaLinha(linha, saldo) {
  const info = saldo?.data ?? null;
  const unidadeEstoque = info?.unidade_estoque ?? unidadeEstoqueDe(linha.produto);
  const dif = diferencaDaLinha(linha, info);
  return { info, unidadeEstoque, dif, pedeCusto: precisaCusto(linha, info) };
}

/**
 * Uma célula da linha do AJUSTE: produto, unidade, depósito, o saldo CONTADO e, ao lado, o saldo atual do depósito e
 * a diferença. A linha é uma linha da `TabelaProdutosMovimento` (D-PROD-285), no desenho da tabela "Áreas".
 * @param {{ linha: any, indice: number, empresaId: string, erros: Record<string, string>,
 *   saldo: { data?: any, isLoading?: boolean, isError?: boolean } | undefined, onMudar: (l: any) => void }} p
 * @param {string} coluna
 */
function celulaDeAjuste({ linha, indice, empresaId, erros, saldo, onMudar }, coluna) {
  const e = (/** @type {string} */ campo) => erros[`itens.${indice}.${campo}`] || undefined;
  const unidades = unidadesDoProduto(linha.produto);
  const { info, unidadeEstoque, dif } = contaDaLinha(linha, saldo);
  switch (coluna) {
    case "produto":
      return (
        <SeletorPaginadoGestao
          rotulo={t("inventory.produto", "Produto")}
          testId={`ajuste-linha-${indice}-produto`}
          chave={["estoque", "entrada-produtos", empresaId]}
          buscar={({ q, cursor, limit }) => listarProdutosDaEntrada(empresaId, { q, cursor, limit })}
          value={linha.produto ? { id: linha.produto.id, rotulo: linha.produto.rotulo } : null}
          onChange={(o) => {
            // O ajuste mexe num saldo que já existe: trocar o produto tira o depósito sem registro dele.
            const produto = opcaoProduto(o);
            const nova = { ...comProduto(linha, produto), ...(produto?.id === linha.produto?.id ? {} : { lote: "", validade: "" }) };
            onMudar({ ...nova, deposito: depositoValeParaProduto(linha.deposito?.id, produto) ? linha.deposito : null });
          }}
          detalheDaOpcao={(o) => (o?.codigo ? String(o.codigo) : null)}
          obrigatorio
          erro={e("produto")}
          span={12}
        />
      );
    case "unidade":
      return (
        <CampoEscolhaCurta
          label={t("common.unidade", "Unidade")}
          value={linha.unidade}
          onChange={(v) => onMudar({ ...linha, unidade: v })}
          options={unidades}
          readOnly={unidades.length <= 1}
          required
          error={e("unidade")}
          span={4}
          placeholder={linha.produto ? undefined : t("inventory.escolhaOProduto", "Escolha o produto")}
        />
      );
    case "deposito":
      return (
        <SeletorPaginadoGestao
          rotulo={t("inventory.localDeEstoque", "Local de estoque")}
          testId={`ajuste-linha-${indice}-deposito`}
          // Só os depósitos com registro do produto da linha, mesmo com saldo zero (src/lib/depositosDoProduto.js).
          chave={["estoque", "ajuste-depositos", linha.produto?.id ?? "", (linha.produto?.locais_estoque_ids ?? []).join(",")]}
          buscar={({ q, cursor, limit }) => listarDepositosDaSaida(linha.produto, { q, cursor, limit, empresaId })}
          textoSemOpcoes={linha.produto ? textoProdutoSemDeposito() : t("inventory.escolhaOProdutoPrimeiro", "Escolha o produto primeiro.")}
          value={linha.deposito}
          onChange={(o) => onMudar({ ...linha, deposito: opcaoSimples(o) })}
          obrigatorio
          erro={e("deposito")}
          span={8}
        />
      );
    case "contado":
      return (
        <>
        <CampoNumero
          label={t("inventory.contado", "Contado")}
          value={linha.contado}
          onChange={(v) => onMudar({ ...linha, contado: v })}
          locale={LOCALE_ENTRADA}
          limites={LIMITES_ENTRADA}
          required
          error={e("contado")}
          span={4}
          testId={`ajuste-linha-${indice}-contado`}
        />
        {/* D-PROD-288: a contagem em outra unidade mostra a equivalência ("8 SACO = 200 kg"). */}
        {equivalenciaDaLinha({ ...linha, quantidade: linha.contado }) ? (
          <p className="mt-1 text-[12px] text-[var(--ds-texto-2)]" role="status" data-testid={`ajuste-linha-${indice}-equivalencia`}>{equivalenciaDaLinha({ ...linha, quantidade: linha.contado })}</p>
        ) : null}
        </>
      );
    case "saldo": {
      const textoSaldo = !linha.produto || !linha.deposito ? "—" : saldo?.isLoading ? t("common.carregando", "Carregando…") : saldo?.isError ? t("common.naoFoiPossivelLer", "Não foi possível ler") : info ? formatarQtd(info.saldo, unidadeEstoque) : "—";
      return <ValorCalculado label={t("inventory.saldoAtual", "Saldo atual")} valor={textoSaldo} span={4} testId={`ajuste-linha-${indice}-saldo`} />;
    }
    case "diferenca": {
      const textoDiferenca = dif ? `${formatarDiferenca(dif.diferenca, unidadeEstoque)} · ${ROTULO_TIPO_AJUSTE[dif.tipo]}` : "—";
      return (
        <B1Field label={t("inventory.diferenca", "Diferença")} span={4} hasValue locked>
          <output
            data-testid={`ajuste-linha-${indice}-diferenca`}
            data-tipo={dif?.tipo ?? ""}
            aria-label={t("inventory.diferenca", "Diferença")}
            className={`mg-input min-w-0 font-semibold ${dif ? COR_DIFERENCA[dif.tipo] ?? "" : ""}`}
          >
            <span className="block min-w-0 truncate">{textoDiferenca}</span>
          </output>
        </B1Field>
      );
    }
    default:
      return null;
  }
}

/**
 * D-PROD-820 — a sobra de produto que controla lote: o lote em que ela entra. Lote que já entrou no depósito traz o
 * custo e a validade dele; lote novo pede os dois.
 * @param {{ linha: any, indice: number, erros: Record<string, string>,
 *   saldo: { data?: any, isLoading?: boolean, isError?: boolean } | undefined, onMudar: (l: any) => void }} p
 */
function loteDaSobra({ linha, indice, erros, saldo, onMudar }) {
  const { info, unidadeEstoque, pedeCusto } = contaDaLinha(linha, saldo);
  const lote = loteNoDeposito(linha, info);
  const e = (/** @type {string} */ campo) => erros[`itens.${indice}.${campo}`] || undefined;
  const porUnidade = custoPorUnidadeDeEstoque(unidadeEstoque);
  const texto = !loteDigitado(linha)
    ? t("inventory.digaEmQualLoteASobraEntra", "Diga em qual lote a sobra entra. Se o lote já entrou neste depósito, o custo e a validade vêm dele.")
    : !lote
      ? t("inventory.conferindoOLote", "Conferindo o lote…")
      : !lote.existe
        ? t("inventory.esteLoteAindaNaoEntrouNesteDeposito", "Este lote ainda não entrou neste depósito.")
        : lote.data_validade
          ? t("inventory.aSobraEntraPeloCustoDoLoteComValidade", "A sobra entra pelo custo deste lote ({{custo}} por {{unidadeEstoque}}), com validade {{validade}}.", { custo: formatarCustoUnitario(lote.custo_unitario), unidadeEstoque: porUnidade, validade: formatarDia(lote.data_validade) })
          : t("inventory.aSobraEntraPeloCustoDoLote", "A sobra entra pelo custo deste lote ({{custo}} por {{unidadeEstoque}}).", { custo: formatarCustoUnitario(lote.custo_unitario), unidadeEstoque: porUnidade });
  return (
    <>
      <CampoTexto label={t("inventory.lote", "Lote")} value={linha.lote} onChange={(v) => onMudar({ ...linha, lote: v })} maxLength={64} span={4} error={e("lote")} required keepCase />
      {lote && precisaValidade(linha, info) ? (
        <CampoDia
          label={t("inventory.dataDeValidade", "Data de validade")}
          value={linha.validade}
          onChange={(v) => onMudar({ ...linha, validade: v })}
          error={e("validade")}
          required
          span={4}
          testId={`ajuste-linha-${indice}-validade`}
        />
      ) : null}
      {pedeCusto ? (
        <CampoNumero
          label={t("inventory.custoDaSobraPor", "Custo da sobra ({{valor}} por {{unidadeEstoque}})", { valor: simboloDaEmpresa(), unidadeEstoque: porUnidade })}
          value={linha.custo}
          onChange={(v) => onMudar({ ...linha, custo: v })}
          locale={LOCALE_ENTRADA}
          limites={LIMITES_ENTRADA}
          casasMin={2}
          required
          error={e("custo")}
          span={4}
          testId={`ajuste-linha-${indice}-custo`}
        />
      ) : null}
      <B1TextoDeApoio classeNoComputador="col-span-12 text-[12px] text-[var(--ds-texto-2)]" data-testid={`ajuste-linha-${indice}-aviso-lote`}>
        {texto}
      </B1TextoDeApoio>
    </>
  );
}

/**
 * O detalhe da linha do AJUSTE: o custo unitário só aparece (e é obrigatório) na sobra de um depósito sem saldo, que
 * não tem custo médio; senão, a nota do custo médio usado. Nada a dizer, sem detalhe.
 * @param {{ linha: any, indice: number, erros: Record<string, string>,
 *   saldo: { data?: any, isLoading?: boolean, isError?: boolean } | undefined, onMudar: (l: any) => void }} p
 */
function detalheDoAjuste({ linha, indice, erros, saldo, onMudar }) {
  const { info, unidadeEstoque, dif, pedeCusto } = contaDaLinha(linha, saldo);
  if (precisaLote(linha, info)) return loteDaSobra({ linha, indice, erros, saldo, onMudar });
  if (pedeCusto) {
    return (
      <>
        <CampoNumero
          label={t("inventory.custoDaSobraPor", "Custo da sobra ({{valor}} por {{unidadeEstoque}})", { valor: simboloDaEmpresa(), unidadeEstoque: custoPorUnidadeDeEstoque(unidadeEstoque) })}
          value={linha.custo}
          onChange={(v) => onMudar({ ...linha, custo: v })}
          locale={LOCALE_ENTRADA}
          limites={LIMITES_ENTRADA}
          casasMin={2}
          required
          error={erros[`itens.${indice}.custo`] || undefined}
          span={6}
          testId={`ajuste-linha-${indice}-custo`}
        />
        <B1TextoDeApoio classeNoComputador="col-span-12 text-[12px] text-[var(--ds-texto-2)] md:col-span-6" data-testid={`ajuste-linha-${indice}-aviso-custo`}>
          {t("inventory.esteDepositoNaoTemSaldoDesteProduto", "Este depósito não tem saldo deste produto, então não há custo médio: informe o custo da sobra.")}
        </B1TextoDeApoio>
      </>
    );
  }
  // A falta de produto com lote sai dos lotes, pelo custo de cada um: o custo médio do depósito não vale para ela.
  if (info?.controla_lote && dif?.tipo === FALTA) {
    return (
      <B1TextoDeApoio classeNoComputador="col-span-12 text-[12px] text-[var(--ds-texto-2)]" data-testid={`ajuste-linha-${indice}-falta-lote`}>
        {t("inventory.aFaltaSaiDosLotesQueVencemPrimeiro", "A falta sai dos lotes que vencem primeiro, pelo custo de cada lote.")}
      </B1TextoDeApoio>
    );
  }
  if (info?.custo_medio && dif && dif.tipo !== SEM_DIFERENCA) {
    return (
      <B1TextoDeApoio classeNoComputador="col-span-12 text-[12px] text-[var(--ds-texto-2)]" data-testid={`ajuste-linha-${indice}-custo-medio`}>
        {tn("inventory.valorizadoPeloCustoMedioDoDepositoPor", "Valorizado pelo custo médio do depósito: {{custo_medio}} por {{unidadeEstoque}}.", { custo_medio: formatarCustoUnitario(info.custo_medio), unidadeEstoque: custoPorUnidadeDeEstoque(unidadeEstoque) })}
      </B1TextoDeApoio>
    );
  }
  return null;
}

/**
 * Os campos do tipo AJUSTE na tela "Novo movimento" (D-PROD-272): data fixa (hoje na fazenda, só informação),
 * centros, observação e as linhas de contagem. `saldos[i]` é a consulta do saldo do depósito da linha `i` (feita
 * por quem usa, que também valida e monta o corpo).
 * @param {{ ajuste: any, empresaId: string, hoje: string, erros: Record<string, string>,
 *   saldos: Array<{ data?: any, isLoading?: boolean, isError?: boolean } | undefined>,
 *   observacao: React.ReactNode, onMudar: (mudanca: Record<string, any>) => void }} props
 */
export default function CamposAjusteEstoque({ ajuste, empresaId, hoje, erros, saldos, observacao, onMudar }) {
  const celular = useCelular();
  /** @param {number} i @param {any} linha */
  const mudarLinha = (i, linha) => onMudar({ itens: ajuste.itens.map((/** @type {any} */ l, /** @type {number} */ j) => (j === i ? linha : l)) });
  return (
    <>
      <CartaoForm titulo={t("inventory.ajusteDeInventario", "Ajuste de inventário")} testId="ajuste-cartao">
        <ValorCalculado label={t("inventory.data", "Data")} valor={`Hoje (${formatarDia(hoje)})`} span={4} testId="ajuste-data" />
        <B1TextoDeApoio classeNoComputador="col-span-12 self-end text-[12px] text-[var(--ds-texto-2)] md:col-span-8">
          {t("inventory.digiteOSaldoContadoDeCadaProduto", "Digite o saldo CONTADO de cada produto no depósito. A diferença para o saldo atual entra como sobra ou sai como falta, pelo custo médio do depósito.")}
        </B1TextoDeApoio>
        <SeletorPaginadoGestao
          rotulo={t("inventory.centroDeResultado", "Centro de resultado")}
          testId="ajuste-centro-resultado"
          chave={["estoque", "entrada-centros-resultado", empresaId]}
          buscar={({ q, cursor, limit }) => listarCentrosDaEntrada("resultado", empresaId, { q, cursor, limit })}
          value={ajuste.centro_resultado}
          onChange={(o) => onMudar({ centro_resultado: opcaoSimples(o) })}
          permitirLimpar
          span={6}
        />
        <SeletorPaginadoGestao
          rotulo={t("inventory.centroDeCusto", "Centro de custo")}
          testId="ajuste-centro-custo"
          chave={["estoque", "entrada-centros-custo", empresaId]}
          buscar={({ q, cursor, limit }) => listarCentrosDaEntrada("custo", empresaId, { q, cursor, limit })}
          value={ajuste.centro_custo}
          onChange={(o) => onMudar({ centro_custo: opcaoSimples(o) })}
          permitirLimpar
          span={6}
        />
        {/* Celular: a Observação é o último campo da tela, num cartão só dela (como na Transferência). */}
        {celular ? null : observacao}
      </CartaoForm>

      <CartaoForm titulo={t("inventory.contagem", "Contagem")} testId="ajuste-cartao-contagem">
        <TabelaProdutosMovimento
          prefixo="ajuste"
          linhas={ajuste.itens}
          colunas={COLUNAS_AJUSTE}
          celula={(linha, i, coluna) => celulaDeAjuste({ linha, indice: i, empresaId, erros, saldo: saldos[i], onMudar: (l) => mudarLinha(i, l) }, coluna)}
          detalhe={(linha, i) => detalheDoAjuste({ linha, indice: i, erros, saldo: saldos[i], onMudar: (l) => mudarLinha(i, l) })}
          podeRemover={ajuste.itens.length > 1}
          onRemover={(i) => onMudar({ itens: ajuste.itens.filter((/** @type {any} */ _, /** @type {number} */ j) => j !== i) })}
          total={{ rotulo: t("inventory.totalProdutos", { one: "Total · {{count}} produto", other: "Total · {{count}} produtos" }, { count: ajuste.itens.length }) }}
          celular={celular}
        />
        {erros.itens ? <B1TextoDeApoio classeNoComputador="col-span-12 text-[12px] text-[var(--ds-erro)]" alerta>{erros.itens}</B1TextoDeApoio> : null}
        <div className="col-span-12 flex flex-wrap items-center justify-between gap-2">
          <B1BotaoDeApoio
            rotulo={t("inventory.adicionarProduto", "Adicionar produto")}
            onClick={() => onMudar({ itens: [...ajuste.itens, linhaVaziaAjuste()] })}
            comMais
            disabled={ajuste.itens.length >= MAX_ITENS_AJUSTE}
            testId="ajuste-adicionar-produto"
            noComputador={
              <button
                type="button"
                className="tb-btn"
                disabled={ajuste.itens.length >= MAX_ITENS_AJUSTE}
                onClick={() => onMudar({ itens: [...ajuste.itens, linhaVaziaAjuste()] })}
                data-testid="ajuste-adicionar-produto"
              >
                <Plus size={14} aria-hidden /> {t("inventory.adicionarProduto", "Adicionar produto")}
              </button>
            }
          />
        </div>
      </CartaoForm>
      {celular ? <CartaoForm testId="ajuste-cartao-observacao">{observacao}</CartaoForm> : null}
    </>
  );
}
