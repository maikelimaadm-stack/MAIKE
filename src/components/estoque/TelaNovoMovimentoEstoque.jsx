import React, { useEffect, useRef, useState } from "react";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Plus } from "lucide-react";
import B1Field from "@/components/cadastro/base1/B1Field";
import CadastroFormShell from "@/components/cadastro/base1/CadastroFormShell";
import DetalheDeValores from "@/components/valores/DetalheDeValores";
import CamposAjuste from "@/components/valores/CamposAjuste";
import ResumoDeValores from "@/components/valores/ResumoDeValores";
import CadastroMotivosEstoque from "@/components/estoque/CadastroMotivosEstoque";
import CamposAjusteEstoque from "@/components/estoque/CamposAjusteEstoque";
import CamposDespesasEntrada from "@/components/estoque/CamposDespesasEntrada";
import CampoLotesSaida from "@/components/estoque/CampoLotesSaida";
import CartaoContaDoEstoque from "@/components/estoque/CartaoContaDoEstoque";
import { useContaDoEstoque } from "@/components/estoque/useContaDoEstoque";
import TabelaProdutosMovimento from "@/components/estoque/TabelaProdutosMovimento";
import GradeProdutosEntrada from "@/components/estoque/GradeProdutosEntrada";
import { AvisoGestao, CampoSelect, CampoTexto, CartaoForm } from "@/components/gestao/GestaoFormParts";
import CampoEscolhaCurta from "@/components/estoque/CampoEscolhaCurta";
import { CampoDia, CampoNumero, EscolhaSegmentada } from "@/components/financeiroGestao/CamposLancamento";
import SeletorPaginadoGestao from "@/components/financeiroGestao/SeletorPaginadoGestao";
import { useCelular } from "@/components/common/MobileSheet";
import { codigoDoServidor, detalhesDoServidor, mensagemDaRecusaTransferencia } from "@/components/mapa/deposito/CancelarTransferenciaDeposito";
import { cancelarTransferenciaEntreDepositos } from "@/services/suplementacaoEstoqueService";
import { formatarCustoUnitario, formatarReais } from "@/lib/estoqueConsultaRegras";
import { lerNumeroLocal, somar } from "@/lib/dinheiroDecimal";
import { depositoValeParaProduto } from "@/lib/depositosDoProduto";
import { devolvidosDaEdicao } from "@/lib/estoqueLotesRegras";
import { ehErroDaConta, mensagemErroGestao } from "@/lib/gestaoErros";
import {
  LIMITES_AJUSTE_VALOR,
  LIMITES_CUSTO,
  LIMITES_ENTRADA,
  LIMITES_TOTAL,
  LOCALE_ENTRADA,
  MAX_ITENS_ENTRADA,
  MOTIVO_IMPLANTACAO,
  TIPO_ENTRADA,
  TIPO_AJUSTE,
  TIPO_SAIDA,
  TIPO_TRANSFERENCIA,
  chaveDeOperacao,
  comProduto,
  comValor,
  dadosDaTransferenciaVarios,
  linhaVaziaTransferencia,
  MAX_ITENS_TRANSFERENCIA,
  transferenciaDaLinha,
  ehImplantacao,
  erroDoMotivoDaEdicao,
  formularioDaEntrada,
  formularioVazioEntrada,
  formularioDaEdicaoDaTransferencia,
  formularioDaTransferencia,
  lotesNaQuantidade,
  formularioVazioTransferencia,
  quantidadeDaTransferencia,
  paraCampo,
  linhaVaziaEntrada,
  mensagemErroEdicaoEntrada,
  mensagemErroEntrada,
  montarCorpoEdicaoEntrada,
  montarCorpoEntrada,
  tiposPermitidos,
  unidadesDoProduto,
  unidadeEstoqueDe,
  nomeDaUnidadeDeEstoque,
  equivalenciaDaLinha,
  ajusteDoCampo,
  comAjuste,
  custoPorUnidadeDeEstoque,
  previaDoFormulario,
  avisoDoTotalDaLinha,
  totalGravadoDaLinha,
  validarFormularioEntrada,
  validarTransferenciaVarios,
} from "@/lib/estoqueEntradasRegras";
import {
  criarEntradaEstoque,
  criarMotivoEntrada,
  editarMotivoEntrada,
  listarCentrosDaEntrada,
  listarDepositosDaEntrada,
  listarDepositosDaSaida,
  listarOrigensDaTransferencia,
  listarFornecedoresDaEntrada,
  listarMotivosEntrada,
  listarProdutosDaEntrada,
  substituirEntradaEstoque,
  excluirTransferenciaGrupo,
  transferirVariosEntreDepositos,
  textoProdutoSemDeposito,
} from "@/services/estoqueEntradasService";
import {
  MAX_ITENS_SAIDA,
  formularioDaCopiaDaSaida,
  formularioDaSaida,
  formularioVazioSaida,
  linhaVaziaSaida,
  mensagemErroEdicaoSaida,
  mensagemErroSaida,
  montarCorpoEdicaoSaida,
  montarCorpoSaida,
  validarFormularioSaida,
} from "@/lib/estoqueSaidasRegras";
import { criarMotivoSaida, criarSaidaEstoque, editarMotivoSaida, listarMotivosSaida, substituirSaidaEstoque } from "@/services/estoqueSaidasService";
import SimNao from "@/components/common/SimNao";
import { formularioVazioAjuste, loteDigitado, mensagemErroAjuste, montarCorpoAjuste, precisaLote, validarFormularioAjuste } from "@/lib/estoqueAjustesRegras";
import { criarAjusteEstoque, saldoParaAjuste } from "@/services/estoqueAjustesService";
import { confirmar } from "@/lib/maikeConfirmar";
import { limparOperacaoPersistente, operacaoPersistente } from "@/lib/operacaoPendenteEstoque";
import B1Linha, { B1BotaoDeApoio, B1TextoDeApoio } from "@/components/cadastro/base1/B1Linha";
import { casasDaEmpresa, juntarData, numeroNaTela, simboloDaEmpresa } from "@/lib/regional/formato";
import { t, tn } from "@/lib/i18n";

export const FORMULARIO_NOVO_MOVIMENTO_ID = "formulario-novo-movimento-estoque";

/**
 * O título da tela (o cabeçalho do registro Base1). D-PROD-382: a cópia ("Duplicar") é um movimento NOVO que diz de
 * qual documento veio.
 * @param {{ tipo: string, documento: any } | null | undefined} edicao @param {{ tipo: string, documento: any } | null | undefined} [copia]
 */
export const tituloDoMovimento = (edicao, copia = null) => {
  const nome = (/** @type {string} */ tipo) => (tipo === TIPO_SAIDA ? t("inventory.saida2", "saída") : tipo === TIPO_TRANSFERENCIA ? t("inventory.transferencia2", "transferência") : t("inventory.entrada2", "entrada"));
  if (edicao) return t("inventory.editarN", "Editar {{tipo}} nº {{numero}}", { tipo: nome(edicao.tipo), numero: edicao.documento?.numero ?? "" });
  if (copia) return t("inventory.novoMovimentoCopiaDaN", "Novo movimento (cópia da {{tipo}} nº {{numero}})", { tipo: nome(copia.tipo), numero: copia.documento?.numero ?? "" });
  return t("inventory.novoMovimentoDeEstoque", "Novo movimento de estoque");
};

/**
 * D-PROD-382 — "Duplicar": o formulário de um movimento NOVO com os dados do documento copiado, com a data de hoje e
 * (na entrada) sem o número do documento, porque a nota da cópia é outra. Nada da versão, do id ou do histórico vai junto.
 * @param {any} documento @param {string} hoje
 */
export const formularioDaCopiaEntrada = (documento, hoje) => ({ ...formularioDaEntrada(documento), data_entrada: hoje, documento_numero: "" });
/** @param {any} documento @param {string} hoje */
export const formularioDaCopiaSaida = formularioDaCopiaDaSaida;
const CHAVE_MOTIVOS = ["estoque", "motivos-entrada"];
const CHAVE_MOTIVOS_SAIDA = ["estoque", "motivos-saida"];

/** Área de texto Base1. @param {{ label: string, value: string, onChange: (v: string) => void, testId?: string, required?: boolean, erro?: string }} props */
function Observacao({ label, value, onChange, testId = undefined, required = false, erro = undefined }) {
  return (
    <B1Field label={label} span={12} required={required} error={erro} hasValue={Boolean(String(value ?? "").trim())}>
      <textarea value={value} onChange={(e) => onChange(e.target.value)} maxLength={500} rows={2} data-testid={testId} className="mg-input min-w-0 w-full normal-case" />
    </B1Field>
  );
}

/** @param {any} o */
// D-PROD-282: o produto leva o controle de lote/validade (a entrada exige; a saída oferece a escolha de lote).
const opcaoProduto = (o) => (o ? { id: String(o.id), rotulo: String(o.nome ?? ""), ...(o.codigo != null && o.codigo !== "" ? { codigo: String(o.codigo) } : {}), unidade_estoque: o.unidade_estoque, peso_por_saco_kg: o.peso_por_saco_kg ?? null, unidades_conversao: Array.isArray(o.unidades_conversao) ? o.unidades_conversao : [], controla_lote: o.controla_lote === true, controla_validade: o.controla_validade === true, ...(Array.isArray(o.locais_estoque_ids) ? { locais_estoque_ids: o.locais_estoque_ids.map(String) } : {}) } : null);
/** @param {any} o */
const opcaoSimples = (o) => (o ? { id: String(o.id), rotulo: String(o.nome ?? "") } : null);

/**
 * O motivo vigente entra nas opções mesmo se foi desativado depois (na edição, o seletor mostra o que está gravado).
 * @param {any[]} motivos @param {{ id: string, nome: string } | null} atual
 */
const opcoesDeMotivo = (motivos, atual) => {
  const opcoes = motivos.map((/** @type {any} */ m) => ({ value: m.id, label: m.nome }));
  return atual?.id && !opcoes.some((o) => o.value === atual.id) ? [{ value: atual.id, label: atual.nome }, ...opcoes] : opcoes;
};

/**
 * Soma dos totais das linhas (texto canônico), ou "" se faltar algum. D-PROD-551: o total de cada linha é o que o
 * servidor GRAVA (quantidade × unitário de 4 casas), não o digitado; sem unitário ainda, o digitado.
 * @param {any[]} itens
 */
const totalDasLinhas = (itens) => {
  const valores = [];
  for (const l of itens) {
    if (l.custo_zero) continue;
    const gravado = totalGravadoDaLinha(l);
    if (gravado != null) {
      valores.push(gravado);
      continue;
    }
    const t = lerNumeroLocal(l.total, LOCALE_ENTRADA, LIMITES_TOTAL);
    if (!t.ok) return "";
    valores.push(t.valor);
  }
  try {
    return somar(valores, 4);
  } catch {
    return "";
  }
};

/** "Total · 2 produtos". @param {number} n */
const rotuloTotal = (n) => t("inventory.totalProdutos", { one: "Total · {{count}} produto", other: "Total · {{count}} produtos" }, { count: n });

// D-PROD-583: a ordem da grade de itens do app de referência (local, código, produto, unidade, números, lote, validade).
const COLUNAS_ENTRADA = [
  { id: "deposito", get titulo() { return t("inventory.localDeEstoque", "Local de estoque"); }, largura: 170 },
  { id: "codigo", get titulo() { return t("inventory.codigo", "Código"); }, largura: 72 },
  { id: "produto", get titulo() { return t("inventory.produto", "Produto"); }, largura: 220 },
  { id: "unidade", get titulo() { return t("common.unidade", "Unidade"); }, largura: 110 },
  { id: "quantidade", get titulo() { return t("inventory.quantidade", "Quantidade"); }, numero: true, largura: 100 },
  { id: "custo", get titulo() { return t("inventory.valorUnitario", "Valor unitário"); }, numero: true, largura: 110 },
  { id: "total", get titulo() { return t("inventory.total2", "Total"); }, numero: true, largura: 110 },
  { id: "sem_custo", get titulo() { return t("inventory.semCusto", "Sem custo"); }, largura: 84 },
  { id: "lote", get titulo() { return t("inventory.lote", "Lote"); }, largura: 100 },
  { id: "validade", get titulo() { return t("inventory.validade", "Validade"); }, largura: 130 },
];

/** "2027-03-31" → "31/03/2027". @param {string} dia */
const diaBr = (dia) => (/^\d{4}-\d{2}-\d{2}$/.test(String(dia ?? "")) ? juntarData(dia.slice(8, 10), dia.slice(5, 7), dia.slice(0, 4)) : String(dia ?? ""));

/** O nome de cada campo da linha na lista "Item N: ..." da grade (D-PROD-583). */
const NOME_DO_CAMPO_ENTRADA = {
  get produto() { return t("inventory.produto3", "produto"); },
  get deposito() { return t("inventory.localDeEstoque2", "local de estoque"); },
  get unidade() { return t("inventory.unidade2", "unidade"); },
  get quantidade() { return t("inventory.quantidade4", "quantidade"); },
  get custo() { return t("inventory.valorUnitario2", "valor unitário"); },
  get total() { return t("inventory.total3", "total"); },
  get lote() { return t("inventory.lote2", "lote"); },
  get validade() { return t("inventory.validade2", "validade"); },
  get desconto() { return t("inventory.desconto2", "desconto"); },
  get acrescimo() { return t("inventory.acrescimo2", "acréscimo"); },
};

/**
 * O texto de uma célula da linha da ENTRADA quando ela não está marcada (D-PROD-583): o que foi digitado ou escolhido.
 * @param {any} linha @param {string} coluna
 */
function textoDeEntrada(linha, coluna) {
  switch (coluna) {
    case "codigo":
      return linha.produto?.codigo ?? "";
    case "produto":
      return linha.produto?.rotulo ?? "";
    case "unidade": {
      if (!linha.unidade) return "";
      const u = unidadesDoProduto(linha.produto, "compra").find((o) => o.value === linha.unidade);
      return u ? String(u.label) : String(linha.unidade);
    }
    case "deposito":
      return linha.deposito?.rotulo ?? "";
    case "quantidade":
      return String(linha.quantidade ?? "");
    case "custo":
      return linha.custo_zero ? "" : String(linha.custo ?? "");
    case "total":
      return linha.custo_zero ? "" : String(linha.total ?? "");
    case "sem_custo":
      return linha.custo_zero ? t("common.sim", "Sim") : "";
    case "lote":
      return String(linha.lote ?? "");
    case "validade":
      return diaBr(linha.validade);
    default:
      return "";
  }
}

/**
 * "Sem custo" da linha de produto. No celular é a linha de chave do modelo (nome à esquerda, chave à direita); no
 * computador, a caixa de marcar com o nome ao lado. O valor e a troca são os mesmos.
 * @param {{ linha: any, indice: number, onMudar: (l: any) => void }} props
 */
function ChaveSemCusto({ linha, indice, onMudar }) {
  const celular = useCelular();
  const chave = (
    <SimNao
      checked={linha.custo_zero}
      onChange={(v) => onMudar({ ...linha, custo_zero: v, custo: "", total: "", ...SEM_AJUSTES_DA_LINHA })}
      ariaLabel={celular ? t("inventory.semCusto", "Sem custo") : undefined}
      testId={`entrada-linha-${indice}-sem-custo`}
    />
  );
  if (celular) {
    return (
      <div className="col-span-12" data-b1-campo="" data-testid={`entrada-linha-${indice}-sem-custo-rotulo`}>
        <B1Linha rotulo={t("inventory.semCusto", "Sem custo")} tipo="chave">{chave}</B1Linha>
      </div>
    );
  }
  return (
    <label className="mk-simnao col-span-12 flex min-h-9 items-center gap-2 text-[13px]" data-testid={`entrada-linha-${indice}-sem-custo-rotulo`}>
      {chave}
      <span>{t("inventory.semCusto", "Sem custo")}</span>
    </label>
  );
}

/**
 * Uma célula da linha de produto da ENTRADA: produto, unidade, depósito, quantidade, valor unitário, valor total (um
 * calcula o outro), "Sem custo", lote e validade. A linha é uma linha da `TabelaProdutosMovimento` (D-PROD-285).
 * @param {{ linha: any, indice: number, empresaId: string, erros: Record<string, string>, onMudar: (l: any) => void }} p
 * @param {string} coluna
 */
function celulaDeEntrada({ linha, indice, empresaId, erros, onMudar }, coluna) {
  const e = (/** @type {string} */ campo) => erros[`itens.${indice}.${campo}`] || undefined;
  // D-PROD-288: a de estoque e as unidades de conversão com uso em compra/entrada.
  const unidades = unidadesDoProduto(linha.produto, "compra");
  const por = linha.unidade === "SACO" ? "saco" : linha.unidade === "L" ? "litro" : linha.unidade && linha.unidade !== "KG" ? linha.unidade : "kg";
  switch (coluna) {
    case "codigo":
      return <span className="b1-grade__texto" data-testid={`entrada-linha-${indice}-codigo`}>{linha.produto?.codigo ?? ""}</span>;
    case "produto":
      return (
        <SeletorPaginadoGestao
          rotulo={t("inventory.produto", "Produto")}
          testId={`entrada-linha-${indice}-produto`}
          chave={["estoque", "entrada-produtos", empresaId]}
          buscar={({ q, cursor, limit }) => listarProdutosDaEntrada(empresaId, { q, cursor, limit })}
          value={linha.produto ? { id: linha.produto.id, rotulo: linha.produto.rotulo } : null}
          onChange={(o) => onMudar(comProduto(linha, opcaoProduto(o), "compra"))}
          detalheDaOpcao={(o) => (o?.codigo ? String(o.codigo) : null)}
          obrigatorio
          erro={e("produto")}
          span={12}
        />
      );
    case "unidade":
      return (
        <CampoSelect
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
          testId={`entrada-linha-${indice}-deposito`}
          chave={["estoque", "entrada-depositos"]}
          buscar={({ q, cursor, limit }) => listarDepositosDaEntrada({ q, cursor, limit })}
          value={linha.deposito}
          onChange={(o) => onMudar({ ...linha, deposito: opcaoSimples(o) })}
          obrigatorio
          erro={e("deposito")}
          span={8}
        />
      );
    case "quantidade":
      return (
        <>
        <CampoNumero
          label={t("inventory.quantidade", "Quantidade")}
          value={linha.quantidade}
          onChange={(v) => onMudar(comValor(linha, "quantidade", v))}
          locale={LOCALE_ENTRADA}
          limites={LIMITES_ENTRADA}
          required
          error={e("quantidade")}
          span={4}
          testId={`entrada-linha-${indice}-quantidade`}
        />
        {/* D-PROD-288: "10 SACO = 250 kg". */}
        {equivalenciaDaLinha(linha) ? (
          <p className="mt-1 text-[12px] text-[var(--ds-texto-2)]" role="status" data-testid={`entrada-linha-${indice}-equivalencia`}>{equivalenciaDaLinha(linha)}</p>
        ) : null}
        </>
      );
    case "custo":
      return (
        <CampoNumero
          label={t("inventory.valorUnitarioPor", "Valor unitário ({{valor}} por {{por}})", { valor: simboloDaEmpresa(), por })}
          value={linha.custo_zero ? "" : linha.custo}
          onChange={(v) => onMudar(comValor(linha, "custo", v))}
          locale={LOCALE_ENTRADA}
          limites={LIMITES_CUSTO}
          casasMin={casasDaEmpresa()}
          readOnly={linha.custo_zero}
          required={!linha.custo_zero}
          error={e("custo")}
          span={4}
          testId={`entrada-linha-${indice}-custo`}
        />
      );
    case "total":
      return (
        <>
        <CampoNumero
          label={t("inventory.valorTotal2", "Valor total ({{valor}})", { valor: simboloDaEmpresa() })}
          value={linha.custo_zero ? "" : linha.total}
          onChange={(v) => onMudar(comValor(linha, "total", v))}
          locale={LOCALE_ENTRADA}
          limites={LIMITES_TOTAL}
          casasMin={casasDaEmpresa()}
          readOnly={linha.custo_zero}
          error={e("total")}
          span={4}
          testId={`entrada-linha-${indice}-total`}
        />
        {/* D-PROD-551: o total digitado não cabe em quantidade × unitário de 4 casas: diz o que será gravado. */}
        {avisoDoTotalDaLinha(linha) ? (
          <p className="mt-1 text-[12px] text-[var(--ds-texto-2)]" role="status" data-testid={`entrada-linha-${indice}-total-gravado`}>{avisoDoTotalDaLinha(linha)}</p>
        ) : null}
        </>
      );
    case "sem_custo":
      return <ChaveSemCusto linha={linha} indice={indice} onMudar={onMudar} />;
    case "lote":
      return <CampoTexto label={t("inventory.lote", "Lote")} value={linha.lote} onChange={(v) => onMudar({ ...linha, lote: v })} maxLength={64} span={6} error={e("lote")} required={linha.produto?.controla_lote === true} keepCase />;
    case "validade":
      return (
        <CampoDia
          label={t("inventory.dataDeValidade", "Data de validade")}
          value={linha.validade}
          onChange={(v) => onMudar({ ...linha, validade: v })}
          error={e("validade")}
          required={linha.produto?.controla_validade === true}
          span={6}
          testId={`entrada-linha-${indice}-validade`}
        />
      );
    default:
      return null;
  }
}

/**
 * D-PROD-721 — o detalhe de valores da linha da ENTRADA: desconto e acréscimo do produto e, com tudo preenchido, o
 * líquido e o custo final (com a parte do desconto geral e das despesas). A linha "Sem custo" não tem detalhe.
 * @param {{ linha: any, indice: number, erros: Record<string, string>, previa: any, onMudar: (l: any) => void }} p
 */
function detalheDaEntrada({ linha, indice, erros, previa, onMudar }) {
  if (linha.custo_zero) return null;
  const conta = previa?.itens?.[indice] ?? null;
  return (
    <DetalheDeValores
      prefixo={`entrada-linha-${indice}`}
      desconto={ajusteDoCampo(linha, "desconto")}
      acrescimo={ajusteDoCampo(linha, "acrescimo")}
      onMudar={(campo, ajuste) => onMudar(comAjuste(linha, campo, ajuste))}
      locale={LOCALE_ENTRADA}
      limites={LIMITES_AJUSTE_VALOR}
      casasMin={casasDaEmpresa()}
      simbolo={simboloDaEmpresa()}
      erros={{ desconto: erros[`itens.${indice}.desconto`], acrescimo: erros[`itens.${indice}.acrescimo`] }}
      calculados={[
        { rotulo: t("inventory.valorLiquido", "Valor líquido"), valor: conta ? formatarReais(conta.liquido) : "—", testId: `entrada-linha-${indice}-liquido` },
        { rotulo: t("inventory.custoTotal", "Custo total"), valor: conta ? formatarReais(conta.custo_total) : "—", testId: `entrada-linha-${indice}-custo-total` },
        ...(conta?.custo_kg ? [{ rotulo: t("inventory.custoPor", "Custo por {{unidade_estoque}}", { unidade_estoque: custoPorUnidadeDeEstoque(linha.produto?.unidade_estoque) }), valor: formatarCustoUnitario(conta.custo_kg), testId: `entrada-linha-${indice}-custo-final` }] : []),
      ]}
    />
  );
}

/** O saldo de implantação não tem compra: escolhido esse motivo, os ajustes saem (o servidor recusa). */
const SEM_AJUSTES_GERAIS = { desconto_geral: null, desconto_geral_digitado: undefined, acrescimo_geral: null, acrescimo_geral_digitado: undefined };
const SEM_AJUSTES_DA_LINHA = { desconto: null, desconto_digitado: undefined, acrescimo: null, acrescimo_digitado: undefined };

const temValor = (/** @type {unknown} */ v) => /[1-9]/.test(String(v ?? ""));

/**
 * D-PROD-721 — "Totais" da entrada: desconto e acréscimo gerais (rateados entre os produtos com custo) e o resumo, que
 * só mostra as linhas que têm valor.
 * @param {{ entrada: any, erros: Record<string, string>, previa: any, onMudar: (mudanca: Record<string, any>) => void }} props
 */
function TotaisDaEntrada({ entrada, erros, previa, onMudar }) {
  const mudar = (/** @type {'desconto_geral'|'acrescimo_geral'} */ campo) => (/** @type {{ tipo: string, texto: string }} */ ajuste) => {
    const novo = comAjuste(entrada, campo, ajuste);
    onMudar({ [campo]: novo[campo], [`${campo}_digitado`]: ajuste });
  };
  const r = previa?.resumo ?? null;
  const linha = (/** @type {string} */ rotulo, /** @type {string} */ campo, /** @type {string} */ sinal, /** @type {string} */ testId) =>
    r && temValor(r[campo]) ? { rotulo, valor: `${sinal}${formatarReais(r[campo])}`, testId } : null;
  return (
    <>
      <CamposAjuste rotulo={t("inventory.descontoGeral", "Desconto geral")} ajuste={ajusteDoCampo(entrada, "desconto_geral")} onMudar={mudar("desconto_geral")} locale={LOCALE_ENTRADA} limites={LIMITES_AJUSTE_VALOR} casasMin={casasDaEmpresa()} simbolo={simboloDaEmpresa()} erro={erros.desconto_geral} testId="entrada-desconto-geral" />
      <CamposAjuste rotulo={t("inventory.acrescimoGeral", "Acréscimo geral")} ajuste={ajusteDoCampo(entrada, "acrescimo_geral")} onMudar={mudar("acrescimo_geral")} locale={LOCALE_ENTRADA} limites={LIMITES_AJUSTE_VALOR} casasMin={casasDaEmpresa()} simbolo={simboloDaEmpresa()} erro={erros.acrescimo_geral} testId="entrada-acrescimo-geral" />
      <ResumoDeValores
        linhas={[
          { rotulo: t("inventory.somaDosProdutos", "Soma dos produtos"), valor: r ? formatarReais(r.subtotal_bruto) : "—", testId: "entrada-resumo-bruto" },
          linha(t("inventory.descontosDosProdutos", "Descontos dos produtos"), "descontos_itens", "− ", "entrada-resumo-descontos"),
          linha(t("inventory.acrescimosDosProdutos", "Acréscimos dos produtos"), "acrescimos_itens", "+ ", "entrada-resumo-acrescimos"),
          linha(t("inventory.descontoGeral", "Desconto geral"), "desconto_geral", "− ", "entrada-resumo-desconto-geral"),
          linha(t("inventory.acrescimoGeral", "Acréscimo geral"), "acrescimo_geral", "+ ", "entrada-resumo-acrescimo-geral"),
          linha(t("inventory.despesas", "Despesas"), "despesas", "+ ", "entrada-resumo-despesas"),
          { rotulo: t("inventory.custoTotalDaEntrada", "Custo total da entrada"), valor: r ? formatarReais(r.custo_total_aquisicao) : "—", testId: "entrada-resumo-custo-total", destaque: true },
        ]}
      />
    </>
  );
}

const COLUNAS_SAIDA = [
  { id: "produto", get titulo() { return t("inventory.produto", "Produto"); }, largura: 240 },
  { id: "unidade", get titulo() { return t("common.unidade", "Unidade"); }, largura: 100 },
  { id: "deposito", get titulo() { return t("inventory.localDeEstoque", "Local de estoque"); }, largura: 200 },
  { id: "quantidade", get titulo() { return t("inventory.quantidade", "Quantidade"); }, numero: true, largura: 120 },
];

/**
 * Uma célula da linha de produto da SAÍDA (D-PROD-264): produto, unidade, depósito e quantidade. Sem valor: o servidor
 * valoriza pelo custo médio do depósito. Os lotes (D-PROD-282) vão na linha de detalhe (`detalheDaSaida`).
 * @param {{ linha: any, indice: number, empresaId: string, erros: Record<string, string>, onMudar: (l: any) => void }} p
 * @param {string} coluna
 */
function celulaDeSaida({ linha, indice, empresaId, erros, onMudar }, coluna) {
  const e = (/** @type {string} */ campo) => erros[`itens.${indice}.${campo}`] || undefined;
  // D-PROD-288: a de estoque e as unidades de conversão com uso em saída.
  const unidades = unidadesDoProduto(linha.produto, "venda");
  switch (coluna) {
    case "produto":
      return (
        <SeletorPaginadoGestao
          rotulo={t("inventory.produto", "Produto")}
          testId={`saida-linha-${indice}-produto`}
          chave={["estoque", "entrada-produtos", empresaId]}
          buscar={({ q, cursor, limit }) => listarProdutosDaEntrada(empresaId, { q, cursor, limit })}
          value={linha.produto ? { id: linha.produto.id, rotulo: linha.produto.rotulo } : null}
          onChange={(o) => {
            // D-PROD-550: trocar o produto tira o depósito que não tem registro dele (a lista é do produto).
            const produto = opcaoProduto(o);
            const nova = comProduto(linha, produto, "venda");
            onMudar({ ...nova, deposito: depositoValeParaProduto(linha.deposito?.id, produto) ? linha.deposito : null, lotes: null, confirmaVencido: false });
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
          testId={`saida-linha-${indice}-deposito`}
          // D-PROD-550: só os depósitos com registro do produto, mesmo com saldo zero (D-PROD-531).
          chave={["estoque", "saida-depositos", linha.produto?.id ?? "", (linha.produto?.locais_estoque_ids ?? []).join(",")]}
          buscar={({ q, cursor, limit }) => listarDepositosDaSaida(linha.produto, { q, cursor, limit, empresaId })}
          textoSemOpcoes={linha.produto ? textoProdutoSemDeposito() : t("inventory.escolhaOProdutoPrimeiro", "Escolha o produto primeiro.")}
          value={linha.deposito}
          onChange={(o) => onMudar({ ...linha, deposito: opcaoSimples(o), lotes: null, confirmaVencido: false })}
          obrigatorio
          erro={e("deposito")}
          span={8}
        />
      );
    case "quantidade":
      return (
        <>
        <CampoNumero
          label={t("inventory.quantidade", "Quantidade")}
          value={linha.quantidade}
          onChange={(v) => onMudar({ ...linha, quantidade: v })}
          locale={LOCALE_ENTRADA}
          limites={LIMITES_ENTRADA}
          required
          error={e("quantidade")}
          span={12}
          testId={`saida-linha-${indice}-quantidade`}
        />
        {/* D-PROD-288: "10 SACO = 250 kg". */}
        {equivalenciaDaLinha(linha) ? (
          <p className="mt-1 text-[12px] text-[var(--ds-texto-2)]" role="status" data-testid={`saida-linha-${indice}-equivalencia`}>{equivalenciaDaLinha(linha)}</p>
        ) : null}
        </>
      );
    default:
      return null;
  }
}

/**
 * D-PROD-282: produto com lote — sugestão FEFO, troca, divisão e aviso de vencido, na linha de detalhe da saída.
 * Sem lote (e sem erro de lote), não há detalhe.
 * @param {{ linha: any, indice: number, empresaId: string, erros: Record<string, string>, devolvidos: any, onMudar: (l: any) => void }} p
 */
function detalheDaSaida({ linha, indice, empresaId, erros, devolvidos, onMudar }) {
  const erroLotes = erros[`itens.${indice}.lotes`] || undefined;
  if (!linha?.produto?.controla_lote && !erroLotes) return null;
  return (
    <>
      <CampoLotesSaida empresaId={empresaId} linha={linha} onMudar={(patch) => onMudar({ ...linha, ...patch })} testId={`saida-linha-${indice}-lotes`} devolvidos={devolvidos} mantem />
      {erroLotes ? <B1TextoDeApoio classeNoComputador="col-span-12 text-[12px] text-[var(--ds-erro)]" alerta role="alert">{erroLotes}</B1TextoDeApoio> : null}
    </>
  );
}

/**
 * "Novo movimento" do Estoque (D-PROD-259): UMA tela em que se escolhe o TIPO de
 * movimento — Entrada ou Transferência — e preenche o formulário daquele tipo. Tudo aparece junto na lista de
 * Movimentos (não há aba separada). A Entrada tem cabeçalho (data, motivo do cadastro, fornecedor, documento, centro
 * de resultado, centro de custo, observação) e vários produtos; o saldo de implantação esconde fornecedor e documento.
 * A Transferência leva o saldo de um depósito para outro (o mesmo comando do Mapa). Enviar grava de uma vez; o
 * servidor confere tudo e é quem bloqueia. Um reenvio sem resposta reaproveita a mesma `operation_id`.
 * D-PROD-264: a Saída (ação própria `saida`) tem cabeçalho (data, motivo do cadastro de SAÍDA, centros, observação)
 * e vários produtos (produto, depósito, unidade, quantidade), SEM valor: o servidor valoriza pelo custo médio do
 * depósito. O seletor de tipo só oferece o que as ações permitem (Entrada e Transferência com `entrada`, Saída com
 * `saida`); só com `saida`, a janela abre direto na Saída.
 * D-PROD-272: o Ajuste de inventário (ação própria `ajuste`): o usuário digita o saldo CONTADO de cada produto no
 * depósito e vê o saldo atual e a diferença (sobra/falta); sem data (é hoje na fazenda) e sem valor, exceto o custo da
 * sobra num depósito sem saldo. Com um tipo só, a janela já abre nele.
 * D-PROD-271 — MODO EDIÇÃO (`edicao`): a mesma janela abre uma entrada ou uma saída CONFIRMADA com o tipo fixo (sem
 * trocar de tipo), o título "Editar entrada nº N"/"Editar saída nº N", todos os campos preenchidos com a versão
 * vigente e o "Motivo da edição" obrigatório. "Salvar edição" manda o corpo da criação + `versao`, `motivo_edicao` e
 * uma `operation_id` própria (`ent-ed-`/`sai-ed-`), reaproveitada no reenvio do mesmo conteúdo. O servidor estorna e
 * refaz os lançamentos só se nada mexeu depois; se só a observação mudou, ele grava como edição de observação.
 * O Ajuste não tem modo edição (não há edição física do ajuste: só o estorno integral).
 * D-PROD-285: deixou de ser janela (popup): é uma TELA CHEIA no padrão do Motor Base1 — o corpo do registro da
 * `CadastroBase1Screen` de Movimentos (cabeçalho do registro, ✕/✓ na barra, corpo no cartão Base1), como os outros
 * cadastros Base1. Os produtos de Entrada, Saída e Ajuste ficam na tabela da `TabelaProdutosMovimento` (o desenho da
 * tabela "Áreas" da atividade; cartões no celular). Regras, validações e chamadas ao servidor não mudaram.
 * `onEnviando` avisa quem monta a tela quando um envio começa e termina (para travar o ✕/✓ da barra).
 * D-PROD-567: `pedidoDeFecharRef` recebe o "fechar com cuidado" da tela, que o ✕ da barra chama: em "Motivos" ele só
 * volta ao movimento; com algo preenchido, pergunta "Descartar lançamento?" antes de fechar. Em "Motivos", o ✓ da barra
 * também volta ao movimento (o formulário do movimento não está na tela).
 * @param {{ empresaId: string, hoje: string, podeEntrada?: boolean, podeSaida?: boolean, podeAjuste?: boolean, onFechar: () => void,
 *   onEnviando?: (enviando: boolean) => void, pedidoDeFecharRef?: { current: null | (() => void) },
 *   edicao?: { tipo: 'entrada'|'saida'|'transferencia', documento: any } | null,
 *   copia?: { tipo: 'entrada'|'saida'|'transferencia', documento: any } | null,
 *   onLancado: (r: { tipo: string, entrada?: any, saida?: any, ajuste?: any, editada?: boolean }) => void }} props
 */
export default function TelaNovoMovimentoEstoque({ empresaId, hoje, podeEntrada = true, podeSaida = false, podeAjuste = false, edicao = null, copia = null, onFechar, onLancado, onEnviando = undefined, pedidoDeFecharRef = undefined }) {
  const celular = useCelular();
  const tipos = tiposPermitidos({ entrada: podeEntrada, saida: podeSaida, ajuste: podeAjuste });
  const [tipo, setTipo] = useState(() => edicao?.tipo ?? copia?.tipo ?? tipos[0]?.value ?? TIPO_ENTRADA);
  const [modoMotivos, setModoMotivos] = useState(/** @type {null | 'entrada' | 'saida'} */ (null));
  const [entrada, setEntrada] = useState(() =>
    edicao?.tipo === TIPO_ENTRADA ? formularioDaEntrada(edicao.documento) : copia?.tipo === TIPO_ENTRADA ? formularioDaCopiaEntrada(copia.documento, hoje) : formularioVazioEntrada(hoje));
  const [saida, setSaida] = useState(() =>
    edicao?.tipo === TIPO_SAIDA ? formularioDaSaida(edicao.documento) : copia?.tipo === TIPO_SAIDA ? formularioDaCopiaSaida(copia.documento, hoje) : formularioVazioSaida(hoje));
  const [ajuste, setAjuste] = useState(() => formularioVazioAjuste());
  const [motivoEdicao, setMotivoEdicao] = useState("");
  // D-PROD-417: a transferência também se edita (a data dela) e se duplica (hoje), a partir da linha de Movimentos.
  const [transf, setTransf] = useState(() =>
    edicao?.tipo === TIPO_TRANSFERENCIA ? formularioDaEdicaoDaTransferencia(edicao.documento, edicao.documento?.data || hoje)
      : copia?.tipo === TIPO_TRANSFERENCIA ? formularioDaTransferencia(copia.documento, hoje) : formularioVazioTransferencia(hoje));
  // A transferência antiga já foi excluída nesta edição (o novo lançamento falhou): o reenvio não exclui de novo.
  const antigaExcluida = useRef(false);
  const queryClient = useQueryClient();
  const idDaExclusao = useRef(/** @type {string|null} */ (null));
  // D-PROD-310: as unidades do produto da transferência e a conta da quantidade para a unidade de estoque.
  const [erros, setErros] = useState(/** @type {Record<string, string>} */ ({}));
  // D-PROD-583: a linha marcada da grade de produtos da entrada (só ela vira campos).
  const [linhaEntrada, setLinhaEntrada] = useState(0);
  const [enviando, setEnviando] = useState(false);
  const [erroEnvio, setErroEnvio] = useState(/** @type {string|null} */ (null));
  const operacao = useRef(/** @type {{ conteudo: string, id: string, tipo: string, alvo: string } | null} */ (null));
  const implantacao = ehImplantacao(entrada);
  // D-PROD-724: "Gerar conta a pagar" (entrada) ou "a receber" (saída), só ao lançar (não na edição).
  const [tentouConta, setTentouConta] = useState(false);
  const conta = useContaDoEstoque({
    empresaId, hoje, tipo, movimento: tipo === TIPO_SAIDA ? saida : entrada,
    permitido: !edicao && (tipo === TIPO_SAIDA || (tipo === TIPO_ENTRADA && !implantacao)),
  });
  // D-PROD-567: o que a tela tinha ao abrir; fechar com algo diferente disso pergunta antes de descartar.
  // (a `chave` das linhas é só da tela: trocar o tipo recomeça a conta com outras chaves e nada preenchido.)
  const preenchido = JSON.stringify({ entrada, saida, ajuste, transf, motivoEdicao, conta: conta.conta }, (k, v) => (k === "chave" ? undefined : v));
  const inicial = useRef(preenchido);

  const editando = Boolean(edicao);
  const motivosQuery = useQuery({ queryKey: [...CHAVE_MOTIVOS, "ativos"], queryFn: () => listarMotivosEntrada({ ativos: true }), staleTime: 30 * 1000, enabled: podeEntrada && (!editando || tipo === TIPO_ENTRADA) });
  const motivos = motivosQuery.data ?? [];
  const motivosSaidaQuery = useQuery({ queryKey: [...CHAVE_MOTIVOS_SAIDA, "ativos"], queryFn: () => listarMotivosSaida({ ativos: true }), staleTime: 30 * 1000, enabled: podeSaida && (!editando || tipo === TIPO_SAIDA) });
  const motivosSaida = motivosSaidaQuery.data ?? [];
  // Saldo atual (e custo médio) de cada linha do ajuste que já tem produto e depósito.
  const saldosQueries = useQueries({
    queries: ajuste.itens.map((/** @type {any} */ l) => ({
      queryKey: ["estoque", "ajuste-saldo", empresaId, l.produto?.id ?? null, l.deposito?.id ?? null],
      queryFn: () => saldoParaAjuste(empresaId, l.produto.id, l.deposito.id),
      enabled: podeAjuste && tipo === TIPO_AJUSTE && Boolean(l.produto?.id && l.deposito?.id),
      staleTime: 15 * 1000,
      refetchOnWindowFocus: false,
    })),
  });
  // D-PROD-820: o lote da sobra, conferido no depósito depois de uma pausa na digitação (`null` até a resposta).
  const [lotesPausados, setLotesPausados] = useState(/** @type {string[]} */ ([]));
  const lotesDigitados = ajuste.itens.map((/** @type {any} */ l, /** @type {number} */ i) => (precisaLote(l, saldosQueries[i]?.data) ? loteDigitado(l) : ""));
  const chaveDosLotes = JSON.stringify(lotesDigitados);
  useEffect(() => {
    const id = setTimeout(() => setLotesPausados(JSON.parse(chaveDosLotes)), 300);
    return () => clearTimeout(id);
  }, [chaveDosLotes]);
  const lotesQueries = useQueries({
    queries: ajuste.itens.map((/** @type {any} */ l, /** @type {number} */ i) => {
      const lote = lotesDigitados[i] === lotesPausados[i] ? lotesDigitados[i] : "";
      return {
        queryKey: ["estoque", "ajuste-saldo", empresaId, l.produto?.id ?? null, l.deposito?.id ?? null, lote],
        queryFn: async () => (await saldoParaAjuste(empresaId, l.produto.id, l.deposito.id, lote)).lote,
        enabled: podeAjuste && tipo === TIPO_AJUSTE && Boolean(l.produto?.id && l.deposito?.id && lote),
        staleTime: 15 * 1000,
        refetchOnWindowFocus: false,
      };
    }),
  });
  const consultasAjuste = saldosQueries.map((q, i) => ({ isLoading: q.isLoading, isError: q.isError, data: q.data ? { ...q.data, lote: lotesQueries[i]?.data ?? null } : undefined }));
  const saldosAjuste = consultasAjuste.map((q) => q.data ?? null);

  /** @param {Record<string, any>} mudanca */
  const mudarEntrada = (mudanca) => {
    setEntrada((f) => ({ ...f, ...mudanca }));
    setErroEnvio(null);
  };
  /** @param {Record<string, any>} mudanca */
  const mudarTransf = (mudanca) => {
    setTransf((f) => ({ ...f, ...mudanca }));
    setErroEnvio(null);
  };
  /** @param {number} i @param {any} linha */
  const mudarLinha = (i, linha) => mudarEntrada({ itens: entrada.itens.map((l, j) => (j === i ? linha : l)) });
  const marcadaEntrada = Math.min(linhaEntrada, entrada.itens.length - 1);
  const adicionarLinhaEntrada = () => {
    mudarEntrada({ itens: [...entrada.itens, linhaVaziaEntrada()] });
    setLinhaEntrada(entrada.itens.length);
  };
  /** @param {number} i */
  const duplicarLinhaEntrada = (i) => {
    const copiaDaLinha = { ...entrada.itens[i], chave: linhaVaziaEntrada().chave };
    mudarEntrada({ itens: [...entrada.itens.slice(0, i + 1), copiaDaLinha, ...entrada.itens.slice(i + 1)] });
    setLinhaEntrada(i + 1);
  };
  /** @param {number} i */
  const removerLinhaEntrada = (i) => {
    mudarEntrada({ itens: entrada.itens.filter((_, j) => j !== i) });
    setLinhaEntrada(Math.max(0, Math.min(i, entrada.itens.length - 2)));
  };
  /** @param {number} i @returns {string[]} */
  const errosDaLinhaEntrada = (i) =>
    Object.entries(erros)
      .filter(([k, v]) => v && k.startsWith(`itens.${i}.`))
      .map(([k, v]) => {
        const campo = k.slice(`itens.${i}.`.length);
        const nome = NOME_DO_CAMPO_ENTRADA[/** @type {keyof typeof NOME_DO_CAMPO_ENTRADA} */ (campo)];
        return nome ? `${nome}: ${v}` : String(v);
      });
  // Recusada a entrada, a grade marca a primeira linha com falta (se a marcada não tiver nenhuma).
  useEffect(() => {
    if (tipo !== TIPO_ENTRADA) return;
    const comFalta = entrada.itens.map((_, i) => i).filter((i) => Object.keys(erros).some((k) => erros[k] && k.startsWith(`itens.${i}.`)));
    if (comFalta.length && !comFalta.includes(marcadaEntrada)) setLinhaEntrada(comFalta[0]);
  }, [erros]);
  /** @param {Record<string, any>} mudanca */
  const mudarSaida = (mudanca) => {
    setSaida((f) => ({ ...f, ...mudanca }));
    setErroEnvio(null);
  };
  /** @param {Record<string, any>} mudanca */
  const mudarAjuste = (mudanca) => {
    setAjuste((f) => ({ ...f, ...mudanca }));
    setErroEnvio(null);
  };
  /** @param {(c: any) => any} fn */
  const mudarConta = (fn) => {
    conta.mudar(fn);
    setErroEnvio(null);
  };
  /** @param {number} i @param {any} linha */
  const mudarLinhaSaida = (i, linha) => mudarSaida({ itens: saida.itens.map((l, j) => (j === i ? linha : l)) });

  /**
   * D-PROD-671 (J21): a `operation_id` do envio fica também no aparelho (`operacaoPersistente`): depois de recarregar a
   * tela, o reenvio do MESMO conteúdo usa a mesma chave e o servidor devolve o replay (não lança duas vezes).
   * @param {string} prefixo @param {unknown} conteudo
   */
  const idDaOperacao = (prefixo, conteudo) => {
    const texto = JSON.stringify(conteudo);
    if (!operacao.current || operacao.current.conteudo !== texto) {
      const alvo = edicao?.documento?.id ? String(edicao.documento.id) : "novo";
      const id = operacaoPersistente({ tipo: prefixo, empresaId, alvo, conteudo: texto, gerar: () => chaveDeOperacao(prefixo) });
      operacao.current = { conteudo: texto, id, tipo: prefixo, alvo };
    }
    return operacao.current.id;
  };
  /** D-PROD-671 (J21): gravou — a pendência sai do aparelho (o próximo lançamento igual é um fato novo). */
  const concluida = () => {
    if (operacao.current) limparOperacaoPersistente({ tipo: operacao.current.tipo, empresaId, alvo: operacao.current.alvo });
    operacao.current = null;
  };

  const enviar = async (/** @type {React.FormEvent} */ evento) => {
    evento.preventDefault();
    if (enviando) return;
    if (tipo === TIPO_ENTRADA || tipo === TIPO_SAIDA) {
      const { erros: achados, ok } = tipo === TIPO_ENTRADA ? validarFormularioEntrada(entrada, hoje) : validarFormularioSaida(saida, hoje);
      const faltaMotivo = editando ? erroDoMotivoDaEdicao(motivoEdicao) : null;
      const faltaFornecedor = conta.ativa && tipo === TIPO_ENTRADA && !entrada.fornecedor;
      setErros({ ...achados, ...(faltaMotivo ? { motivo_edicao: faltaMotivo } : {}), ...(faltaFornecedor ? { fornecedor: t("inventory.escolhaOFornecedorParaGerarAConta", "Escolha o fornecedor para gerar a conta a pagar.") } : {}) });
      setTentouConta(conta.ativa);
      if (!ok || faltaMotivo) return;
      // D-PROD-724: com a conta ligada, os dois são gravados juntos ou nenhum.
      if (conta.ativa && !conta.preparada?.financeiro) {
        setErroEnvio((tipo === TIPO_ENTRADA ? t("inventory.confiraAContaAPagarFaltaAlgum", "Confira a conta a pagar: falta algum dado. Nada foi gravado.") : t("inventory.confiraAContaAReceberFaltaAlgum", "Confira a conta a receber: falta algum dado. Nada foi gravado.")));
        return;
      }
    } else if (tipo === TIPO_AJUSTE) {
      const { erros: achados, ok } = validarFormularioAjuste(ajuste, saldosAjuste);
      setErros(achados);
      if (!ok) return;
    } else {
      const { erros: achados, ok } = validarTransferenciaVarios(transf, hoje);
      setErros(achados);
      if (!ok) return;
    }
    setEnviando(true);
    setErroEnvio(null);
    const comConta = (/** @type {Record<string, any>} */ corpo) => (conta.ativa && conta.preparada?.financeiro ? { ...corpo, financeiro: conta.preparada.financeiro } : corpo);
    try {
      if (edicao && tipo === TIPO_TRANSFERENCIA) {
        // D-PROD-417: editar a transferência = excluir a antiga (o estorno seguro do servidor) e lançar a nova.
        if (!antigaExcluida.current) {
          const operationId = idDaExclusao.current ?? (idDaExclusao.current = chaveDeOperacao("trf-ed"));
          const grupoId = edicao.documento?.transferencia_grupo_id;
          // D-PROD-421: a transferência de vários produtos sai inteira; a de um produto, pelo par (como antes).
          if (grupoId) await excluirTransferenciaGrupo({ grupoId: String(grupoId), empresaId, motivo: "Edição da transferência", operationId });
          else await cancelarTransferenciaEntreDepositos({ movimentacaoId: String(edicao.documento.id), empresaId, motivo: "Edição da transferência", operationId });
          antigaExcluida.current = true;
          // Os lotes já voltaram à origem: se a nova for recusada, a conferência é pelo saldo de agora.
          queryClient.invalidateQueries({ queryKey: ["estoque", "lotes-disponiveis"] });
        }
        const id = idDaOperacao("trf", dadosDaTransferenciaVarios(transf, ""));
        await transferirVariosEntreDepositos(empresaId, dadosDaTransferenciaVarios(transf, id));
        concluida();
        onLancado({ tipo, editada: true });
      } else if (edicao && tipo === TIPO_ENTRADA) {
        const dados = { versao: edicao.documento.versao, motivoEdicao };
        const id = idDaOperacao("ent-ed", montarCorpoEdicaoEntrada(empresaId, entrada, dados, ""));
        const editada = await substituirEntradaEstoque(String(edicao.documento.id), montarCorpoEdicaoEntrada(empresaId, entrada, dados, id));
        concluida();
        onLancado({ tipo, entrada: editada, editada: true });
      } else if (edicao && tipo === TIPO_SAIDA) {
        const dados = { versao: edicao.documento.versao, motivoEdicao };
        const id = idDaOperacao("sai-ed", montarCorpoEdicaoSaida(empresaId, saida, dados, ""));
        const editada = await substituirSaidaEstoque(String(edicao.documento.id), montarCorpoEdicaoSaida(empresaId, saida, dados, id));
        concluida();
        onLancado({ tipo, saida: editada, editada: true });
      } else if (tipo === TIPO_ENTRADA) {
        const id = idDaOperacao("ent", comConta(montarCorpoEntrada(empresaId, entrada, "")));
        const criada = await criarEntradaEstoque(comConta(montarCorpoEntrada(empresaId, entrada, id)));
        concluida();
        onLancado({ tipo, entrada: criada });
      } else if (tipo === TIPO_SAIDA) {
        const id = idDaOperacao("sai", comConta(montarCorpoSaida(empresaId, saida, "")));
        const criada = await criarSaidaEstoque(comConta(montarCorpoSaida(empresaId, saida, id)));
        concluida();
        onLancado({ tipo, saida: criada });
      } else if (tipo === TIPO_AJUSTE) {
        const id = idDaOperacao("aju", montarCorpoAjuste(empresaId, ajuste, "", saldosAjuste));
        const criado = await criarAjusteEstoque(montarCorpoAjuste(empresaId, ajuste, id, saldosAjuste));
        concluida();
        onLancado({ tipo, ajuste: criado });
      } else {
        const id = idDaOperacao("trf", dadosDaTransferenciaVarios(transf, ""));
        await transferirVariosEntreDepositos(empresaId, dadosDaTransferenciaVarios(transf, id));
        concluida();
        onLancado({ tipo });
      }
    } catch (erro) {
      const oQue = { [TIPO_ENTRADA]: t("inventory.aEntrada", "a entrada"), [TIPO_SAIDA]: t("inventory.aSaida", "a saída"), [TIPO_AJUSTE]: t("inventory.oAjuste", "o ajuste") }[tipo] ?? t("inventory.aTransferencia", "a transferência");
      const padrao = editando
        ? t("inventory.naoFoiPossivelSalvarAEdicaoD", "Não foi possível salvar a edição d{{oQue}}. Verifique a conexão e tente de novo.", { oQue })
        : t("inventory.naoFoiPossivelLancarVerifiqueAConexao", "Não foi possível lançar {{oQue}}. Verifique a conexão e tente de novo.", { oQue });
      const vigentes = Array.isArray(edicao?.documento?.itens) ? edicao.documento.itens : [];
      if (tipo === TIPO_TRANSFERENCIA && edicao) {
        setErroEnvio(antigaExcluida.current
          ? t("inventory.aTransferenciaAntigaJaFoiExcluidaMas", "A transferência antiga já foi excluída, mas a nova não foi lançada: {{erro}} Corrija e salve de novo; sem isso, o produto fica no depósito de origem.", { erro: mensagemErroEntrada(erro, t("inventory.verifiqueOsDadosEAConexao", "verifique os dados e a conexão")) })
          : (codigoDoServidor(erro) ? mensagemDaRecusaTransferencia(codigoDoServidor(erro), detalhesDoServidor(erro)) : padrao));
      } else if (editando) setErroEnvio(tipo === TIPO_SAIDA ? mensagemErroEdicaoSaida(erro, padrao, saida.itens, vigentes) : mensagemErroEdicaoEntrada(erro, padrao, vigentes));
      else if (conta.ativa && ehErroDaConta(erro)) setErroEnvio(mensagemErroGestao(erro, padrao, { ...conta.contexto, comandoIdempotente: true }));
      else {
        setErroEnvio(
          tipo === TIPO_SAIDA ? mensagemErroSaida(erro, padrao, saida.itens) : tipo === TIPO_AJUSTE ? mensagemErroAjuste(erro, padrao, ajuste.itens) : mensagemErroEntrada(erro, padrao),
        );
      }
    } finally {
      setEnviando(false);
    }
  };

  useEffect(() => {
    onEnviando?.(enviando);
  }, [enviando, onEnviando]);

  /** D-PROD-567: o ✕ (barra ou "Cancelar"): em Motivos, volta ao movimento; com algo preenchido, pergunta antes. */
  const fecharComCuidado = async () => {
    if (enviando) return;
    if (modoMotivos) {
      setModoMotivos(null);
      return;
    }
    if (preenchido !== inicial.current) {
      const descartar = await confirmar({
        titulo: editando ? t("inventory.descartarEdicao", "Descartar edição?") : t("inventory.descartarLancamento", "Descartar lançamento?"),
        descricao: editando ? t("inventory.asAlteracoesFeitasAquiSeraoPerdidas", "As alterações feitas aqui serão perdidas.") : t("inventory.oQueFoiPreenchidoNesteMovimentoSera", "O que foi preenchido neste movimento será perdido."),
        textoConfirmar: t("inventory.descartar", "Descartar"),
        textoCancelar: t("inventory.continuarEditando", "Continuar editando"),
        perigo: true,
      });
      if (!descartar) return;
    }
    onFechar();
  };
  useEffect(() => {
    if (!pedidoDeFecharRef) return undefined;
    pedidoDeFecharRef.current = () => void fecharComCuidado();
    return () => {
      pedidoDeFecharRef.current = null;
    };
  });

  const totalEntrada = tipo === TIPO_ENTRADA ? totalDasLinhas(entrada.itens) : "";
  // D-PROD-721: a conta de descontos, acréscimos e despesas do que está na tela (a mesma do servidor).
  const previaEntrada = tipo === TIPO_ENTRADA ? previaDoFormulario(entrada) : null;

  // D-PROD-568 (D-PROD-467): no celular, Cancelar e Lançar ficam só no topo (o ✕ e o ✓ da barra); o rodapé é do computador.
  const rodape = modoMotivos || celular ? null : (
    <div className="mt-3 flex flex-wrap items-center justify-end gap-2 border-t border-[var(--ds-linha)] pt-3" data-testid="movimento-acoes">
      <button type="button" className="tb-btn" onClick={() => void fecharComCuidado()} disabled={enviando} data-testid="movimento-cancelar">
        {t("common.cancelar", "Cancelar")}
      </button>
      <button type="submit" form={FORMULARIO_NOVO_MOVIMENTO_ID} className="tb-btn tb-btn-green" disabled={enviando} data-testid="movimento-lancar">
        {enviando ? <Loader2 size={16} className="animate-spin" aria-hidden /> : null}
        {editando
          ? enviando ? t("common.salvando", "Salvando…") : t("inventory.salvarEdicao", "Salvar edição")
          : enviando ? t("inventory.lancando", "Lançando…") : tipo === TIPO_ENTRADA ? t("inventory.lancarEntrada", "Lançar entrada") : tipo === TIPO_SAIDA ? t("inventory.lancarSaida", "Lançar saída") : tipo === TIPO_AJUSTE ? t("inventory.lancarAjuste", "Lançar ajuste") : t("inventory.lancarTransferencia", "Lançar transferência")}
      </button>
    </div>
  );

  const titulo = tituloDoMovimento(edicao, copia);
  return (
    <div className="min-w-0" data-testid="tela-novo-movimento-estoque" aria-label={titulo}>
      <CadastroFormShell embedded>
      {/* Registro sem abas: no computador a Base1 tira a faixa do cabeçalho, então o título fica no cartão; no celular ele já está na casca. */}
      {celular ? null : (
        <div className="mg-b1-form-header mb-2">
          <h2 className="mg-card-title" data-testid="movimento-titulo">{titulo}</h2>
        </div>
      )}
      {/* D-PROD-567: em Motivos o formulário do movimento sai da tela; o ✓ da barra (submit deste id) volta ao movimento. */}
      {modoMotivos ? (
        <form
          id={FORMULARIO_NOVO_MOVIMENTO_ID}
          hidden
          onSubmit={(e) => {
            e.preventDefault();
            setModoMotivos(null);
          }}
          data-testid="motivos-volta-ao-movimento"
        />
      ) : null}
      {modoMotivos === "entrada" ? (
        <CadastroMotivosEstoque
          titulo={t("inventory.motivosDeEntrada", "Motivos de entrada")}
          explicacao={t("inventory.oMotivoDizPorQueOProduto", 'O motivo diz por que o produto entrou. "Saldo de implantação" é fixo e só vale para produto que ainda não tem movimento.')}
          chave={CHAVE_MOTIVOS}
          listar={() => listarMotivosEntrada()}
          criar={criarMotivoEntrada}
          editar={editarMotivoEntrada}
          mensagemErro={mensagemErroEntrada}
          rotuloVoltar={t("inventory.voltarParaAEntrada", "Voltar para a entrada")}
          testId="motivos-entrada"
          onVoltar={() => setModoMotivos(null)}
        />
      ) : modoMotivos === "saida" ? (
        <CadastroMotivosEstoque
          titulo={t("inventory.motivosDeSaida", "Motivos de saída")}
          explicacao={t("inventory.oMotivoDizPorQueOProduto2", "O motivo diz por que o produto saiu do estoque (perda, consumo interno, doação, vencimento…). Desative o que não usa; o que já foi lançado continua com o motivo dele.")}
          chave={CHAVE_MOTIVOS_SAIDA}
          listar={() => listarMotivosSaida()}
          criar={criarMotivoSaida}
          editar={editarMotivoSaida}
          mensagemErro={(erro, padrao) => mensagemErroSaida(erro, padrao)}
          rotuloVoltar={t("inventory.voltarParaASaida", "Voltar para a saída")}
          testId="motivos-saida"
          onVoltar={() => setModoMotivos(null)}
        />
      ) : (
        <form id={FORMULARIO_NOVO_MOVIMENTO_ID} onSubmit={enviar} noValidate className="b1 mg-b1-form-grid mk-gf__cartoes grid grid-cols-12 gap-x-3 gap-y-2" data-testid="formulario-novo-movimento">
          {/* Com um tipo só (só a ação `saida`), não há o que escolher: a janela já abre nele. Na edição o tipo é fixo. */}
          {tipos.length > 1 && !editando ? (
            <CartaoForm testId="movimento-cartao-tipo">
              <EscolhaSegmentada
                rotulo={t("inventory.tipoDeMovimento", "Tipo de movimento")}
                testId="movimento-tipo"
                segmentado
                opcoes={tipos.map((t) => ({ value: t.value, label: t.label }))}
                value={tipo}
                onChange={(v) => {
                  setTipo(v);
                  if (v !== tipo) conta.recomecar();
                  setTentouConta(false);
                  setErros({});
                  setErroEnvio(null);
                }}
              />
            </CartaoForm>
          ) : null}

          {tipo === TIPO_ENTRADA ? (
            <>
              <CartaoForm titulo={t("inventory.entrada", "Entrada")} testId="entrada-cartao">
                <CampoDia label={t("inventory.dataDeEntrada", "Data de entrada")} value={entrada.data_entrada} onChange={(v) => mudarEntrada({ data_entrada: v })} max={hoje} required error={erros.data_entrada} span={4} testId="entrada-data" />
                <CampoEscolhaCurta
                  label={t("inventory.motivo", "Motivo")}
                  value={entrada.motivo?.id ?? ""}
                  onChange={(v) => {
                    const m = motivos.find((/** @type {any} */ x) => x.id === v) ?? null;
                    const proximo = m ? { id: m.id, nome: m.nome, natureza: m.natureza } : null;
                    mudarEntrada(proximo?.natureza === MOTIVO_IMPLANTACAO ? { motivo: proximo, fornecedor: null, documento_numero: "", despesas: [], ...SEM_AJUSTES_GERAIS, itens: entrada.itens.map((l) => ({ ...l, ...SEM_AJUSTES_DA_LINHA })) } : { motivo: proximo });
                  }}
                  options={opcoesDeMotivo(motivos, entrada.motivo)}
                  required
                  error={erros.motivo}
                  span={6}
                  placeholder={motivosQuery.isLoading ? t("common.carregando", "Carregando…") : undefined}
                />
                <B1BotaoDeApoio
                  rotulo={t("inventory.motivos", "Motivos…")}
                  onClick={() => setModoMotivos("entrada")}
                  testId="entrada-gerenciar-motivos"
                  noComputador={
                    <div className="col-span-12 flex items-end md:col-span-2">
                      <button type="button" className="tb-btn w-full" onClick={() => setModoMotivos("entrada")} data-testid="entrada-gerenciar-motivos">
                        {t("inventory.motivos", "Motivos…")}
                      </button>
                    </div>
                  }
                />
                {implantacao ? (
                  <B1TextoDeApoio classeNoComputador="col-span-12 text-[12px] text-[var(--ds-texto-2)]" data-testid="entrada-aviso-implantacao">
                    {t("inventory.saldoDeImplantacaoOEstoqueQueJa", "Saldo de implantação: o estoque que já existia quando o produto passou a ser controlado aqui. Sem fornecedor e sem documento; só para produto que ainda não tem movimento.")}
                  </B1TextoDeApoio>
                ) : (
                  <>
                    <SeletorPaginadoGestao
                      rotulo={t("inventory.fornecedor", "Fornecedor")}
                      testId="entrada-fornecedor"
                      chave={["estoque", "entrada-fornecedores", empresaId]}
                      buscar={({ q, cursor, limit }) => listarFornecedoresDaEntrada(empresaId, { q, cursor, limit })}
                      value={entrada.fornecedor}
                      onChange={(o) => mudarEntrada({ fornecedor: opcaoSimples(o) })}
                      permitirLimpar
                      erro={erros.fornecedor || undefined}
                      span={8}
                    />
                    <CampoTexto label={t("inventory.documento", "Documento")} value={entrada.documento_numero} onChange={(v) => mudarEntrada({ documento_numero: v })} maxLength={64} span={4} error={erros.documento_numero} keepCase />
                  </>
                )}
                <SeletorPaginadoGestao
                  rotulo={t("inventory.centroDeResultado", "Centro de resultado")}
                  testId="entrada-centro-resultado"
                  chave={["estoque", "entrada-centros-resultado", empresaId]}
                  buscar={({ q, cursor, limit }) => listarCentrosDaEntrada("resultado", empresaId, { q, cursor, limit })}
                  value={entrada.centro_resultado}
                  onChange={(o) => mudarEntrada({ centro_resultado: opcaoSimples(o) })}
                  permitirLimpar
                  span={6}
                />
                <SeletorPaginadoGestao
                  rotulo={t("inventory.centroDeCusto", "Centro de custo")}
                  testId="entrada-centro-custo"
                  chave={["estoque", "entrada-centros-custo", empresaId]}
                  buscar={({ q, cursor, limit }) => listarCentrosDaEntrada("custo", empresaId, { q, cursor, limit })}
                  value={entrada.centro_custo}
                  onChange={(o) => mudarEntrada({ centro_custo: opcaoSimples(o) })}
                  permitirLimpar
                  span={6}
                />
                {/* Celular: a Observação é o último campo da tela, num cartão só dela (como na Transferência). */}
                {celular ? null : <Observacao label={t("inventory.observacao", "Observação")} value={entrada.observacao} onChange={(v) => mudarEntrada({ observacao: v })} testId="entrada-observacao" />}
              </CartaoForm>

              <CartaoForm titulo={t("inventory.produtos", "Produtos")} testId="entrada-cartao-produtos">
                <GradeProdutosEntrada
                  prefixo="entrada"
                  linhas={entrada.itens}
                  colunas={COLUNAS_ENTRADA}
                  celula={(linha, i, coluna) => celulaDeEntrada({ linha, indice: i, empresaId, erros, onMudar: (l) => mudarLinha(i, l) }, coluna)}
                  texto={(linha, _i, coluna) => textoDeEntrada(linha, coluna)}
                  selecionada={marcadaEntrada}
                  onSelecionar={setLinhaEntrada}
                  onAdicionar={adicionarLinhaEntrada}
                  onDuplicar={duplicarLinhaEntrada}
                  onRemover={removerLinhaEntrada}
                  podeAdicionar={entrada.itens.length < MAX_ITENS_ENTRADA}
                  errosDaLinha={errosDaLinhaEntrada}
                  total={totalEntrada ? formatarReais(totalEntrada) : "—"}
                  rotuloTotal={t("inventory.totalDaEntrada", "Total da entrada")}
                  celular={celular}
                  detalhe={implantacao ? null : (linha, i) => detalheDaEntrada({ linha, indice: i, erros, previa: previaEntrada, onMudar: (l) => mudarLinha(i, l) })}
                />
                {erros.itens ? <B1TextoDeApoio classeNoComputador="col-span-12 text-[12px] text-[var(--ds-erro)]" alerta>{erros.itens}</B1TextoDeApoio> : null}
              </CartaoForm>

              {/* D-PROD-580: as despesas da entrada (D-PROD-576); o saldo de implantação não tem despesas. */}
              {implantacao ? null : (
                <CartaoForm titulo={t("inventory.despesas", "Despesas")} testId="entrada-cartao-despesas">
                  <CamposDespesasEntrada empresaId={empresaId} linhas={entrada.despesas ?? []} onMudar={(despesas) => mudarEntrada({ despesas })} erros={erros} escolheCobranca={conta.ativa} />
                </CartaoForm>
              )}
              {implantacao ? null : (
                <CartaoForm titulo={t("inventory.totais", "Totais")} testId="entrada-cartao-totais">
                  <TotaisDaEntrada entrada={entrada} erros={erros} previa={previaEntrada} onMudar={mudarEntrada} />
                </CartaoForm>
              )}
              {conta.mostrar ? (
                <CartaoContaDoEstoque venda={false} empresaId={empresaId} conta={conta.conta} onMudar={mudarConta} perfil={conta.perfil} carregando={conta.carregando} preparada={conta.preparada} tentou={tentouConta} mostrarOutros={tentouConta && !Object.keys(erros).length} />
              ) : null}
              {celular ? (
                <CartaoForm testId="entrada-cartao-observacao">
                  <Observacao label={t("inventory.observacao", "Observação")} value={entrada.observacao} onChange={(v) => mudarEntrada({ observacao: v })} testId="entrada-observacao" />
                </CartaoForm>
              ) : null}
            </>
          ) : tipo === TIPO_SAIDA ? (
            <>
              <CartaoForm titulo={t("inventory.saida", "Saída")} testId="saida-cartao">
                <CampoDia label={t("inventory.dataDeSaida", "Data de saída")} value={saida.data_saida} onChange={(v) => mudarSaida({ data_saida: v })} max={hoje} required error={erros.data_saida} span={4} testId="saida-data" />
                <CampoEscolhaCurta
                  label={t("inventory.motivo", "Motivo")}
                  value={saida.motivo?.id ?? ""}
                  onChange={(v) => {
                    const m = motivosSaida.find((/** @type {any} */ x) => x.id === v) ?? null;
                    mudarSaida({ motivo: m ? { id: m.id, nome: m.nome } : null });
                  }}
                  options={opcoesDeMotivo(motivosSaida, saida.motivo)}
                  required
                  error={erros.motivo}
                  span={6}
                  placeholder={motivosSaidaQuery.isLoading ? t("common.carregando", "Carregando…") : undefined}
                />
                <B1BotaoDeApoio
                  rotulo={t("inventory.motivos", "Motivos…")}
                  onClick={() => setModoMotivos("saida")}
                  testId="saida-gerenciar-motivos"
                  noComputador={
                    <div className="col-span-12 flex items-end md:col-span-2">
                      <button type="button" className="tb-btn w-full" onClick={() => setModoMotivos("saida")} data-testid="saida-gerenciar-motivos">
                        {t("inventory.motivos", "Motivos…")}
                      </button>
                    </div>
                  }
                />
                <CampoTexto label={t("inventory.documento", "Documento")} value={saida.documento_numero} onChange={(v) => mudarSaida({ documento_numero: v })} maxLength={64} span={4} error={erros.documento_numero} keepCase testId="saida-documento" />
                <SeletorPaginadoGestao
                  rotulo={t("inventory.centroDeResultado", "Centro de resultado")}
                  testId="saida-centro-resultado"
                  chave={["estoque", "entrada-centros-resultado", empresaId]}
                  buscar={({ q, cursor, limit }) => listarCentrosDaEntrada("resultado", empresaId, { q, cursor, limit })}
                  value={saida.centro_resultado}
                  onChange={(o) => mudarSaida({ centro_resultado: opcaoSimples(o) })}
                  permitirLimpar
                  span={4}
                />
                <SeletorPaginadoGestao
                  rotulo={t("inventory.centroDeCusto", "Centro de custo")}
                  testId="saida-centro-custo"
                  chave={["estoque", "entrada-centros-custo", empresaId]}
                  buscar={({ q, cursor, limit }) => listarCentrosDaEntrada("custo", empresaId, { q, cursor, limit })}
                  value={saida.centro_custo}
                  onChange={(o) => mudarSaida({ centro_custo: opcaoSimples(o) })}
                  permitirLimpar
                  span={4}
                />
                {celular ? null : <Observacao label={t("inventory.observacao", "Observação")} value={saida.observacao} onChange={(v) => mudarSaida({ observacao: v })} testId="saida-observacao" />}
              </CartaoForm>

              <CartaoForm titulo={t("inventory.produtos", "Produtos")} testId="saida-cartao-produtos">
                <TabelaProdutosMovimento
                  prefixo="saida"
                  linhas={saida.itens}
                  colunas={COLUNAS_SAIDA}
                  celula={(linha, i, coluna) => celulaDeSaida({ linha, indice: i, empresaId, erros, onMudar: (l) => mudarLinhaSaida(i, l) }, coluna)}
                  detalhe={(linha, i) => detalheDaSaida({ linha, indice: i, empresaId, erros, devolvidos: devolvidosDaEdicao(saida, i), onMudar: (l) => mudarLinhaSaida(i, l) })}
                  podeRemover={saida.itens.length > 1}
                  onRemover={(i) => mudarSaida({ itens: saida.itens.filter((_, j) => j !== i) })}
                  total={{ rotulo: rotuloTotal(saida.itens.length) }}
                  celular={celular}
                />
                {erros.itens ? <B1TextoDeApoio classeNoComputador="col-span-12 text-[12px] text-[var(--ds-erro)]" alerta>{erros.itens}</B1TextoDeApoio> : null}
                <div className="col-span-12 flex flex-wrap items-center justify-between gap-2">
                  <B1BotaoDeApoio
                    rotulo={t("inventory.adicionarProduto", "Adicionar produto")}
                    onClick={() => mudarSaida({ itens: [...saida.itens, linhaVaziaSaida()] })}
                    comMais
                    disabled={saida.itens.length >= MAX_ITENS_SAIDA}
                    testId="saida-adicionar-produto"
                    noComputador={
                      <button
                        type="button"
                        className="tb-btn"
                        disabled={saida.itens.length >= MAX_ITENS_SAIDA}
                        onClick={() => mudarSaida({ itens: [...saida.itens, linhaVaziaSaida()] })}
                        data-testid="saida-adicionar-produto"
                      >
                        <Plus size={14} aria-hidden /> {t("inventory.adicionarProduto", "Adicionar produto")}
                      </button>
                    }
                  />
                </div>
                <B1TextoDeApoio classeNoComputador="col-span-12 text-[12px] text-[var(--ds-texto-2)]" data-testid="saida-aviso-custo">
                  {tn("inventory.peloCustoMedioDoProduto", "{{oQue}} pelo custo médio do produto no depósito. O servidor confere se há saldo suficiente.", { oQue: conta.mostrar ? t("inventory.naoSeDigitaValorBaixado", "Aqui não se digita valor: o estoque é baixado") : t("inventory.naoSeDigitaValorValorizada", "Não se digita valor: a saída é valorizada") })}
                </B1TextoDeApoio>
              </CartaoForm>
              {conta.mostrar ? (
                <CartaoContaDoEstoque venda empresaId={empresaId} conta={conta.conta} onMudar={mudarConta} perfil={conta.perfil} carregando={conta.carregando} preparada={conta.preparada} tentou={tentouConta} mostrarOutros={tentouConta && !Object.keys(erros).length} />
              ) : null}
              {celular ? (
                <CartaoForm testId="saida-cartao-observacao">
                  <Observacao label={t("inventory.observacao", "Observação")} value={saida.observacao} onChange={(v) => mudarSaida({ observacao: v })} testId="saida-observacao" />
                </CartaoForm>
              ) : null}
            </>
          ) : tipo === TIPO_AJUSTE ? (
            <CamposAjusteEstoque
              ajuste={ajuste}
              empresaId={empresaId}
              hoje={hoje}
              erros={erros}
              saldos={consultasAjuste}
              observacao={<Observacao label={t("inventory.observacao", "Observação")} value={ajuste.observacao} onChange={(v) => mudarAjuste({ observacao: v })} testId="ajuste-observacao" />}
              onMudar={mudarAjuste}
            />
          ) : (
            <>
              <CartaoForm titulo={t("inventory.transferencia", "Transferência")} testId="transferencia-cartao">
                <CampoDia label={t("inventory.data", "Data")} value={transf.data} onChange={(v) => mudarTransf({ data: v })} max={hoje} required error={erros.data} span={4} testId="transferencia-data" />
                <SeletorPaginadoGestao
                  rotulo={t("inventory.localDeOrigem", "Local de origem")}
                  testId="transferencia-origem"
                  // D-PROD-550: só os depósitos com registro de todos os produtos escolhidos (D-PROD-531).
                  chave={["estoque", "transferencia-origens", transf.itens.map((l) => `${l.produto?.id ?? ""}:${(l.produto?.locais_estoque_ids ?? []).join(",")}`).join("|")]}
                  buscar={({ q, cursor, limit }) => listarOrigensDaTransferencia(transf.itens.map((l) => l.produto), { q, cursor, limit, empresaId })}
                  textoSemOpcoes={transf.itens.filter((l) => l.produto).length > 1 ? t("inventory.nenhumDepositoTemRegistroDeTodos", "Nenhum depósito tem registro de todos estes produtos.") : transf.itens.some((l) => l.produto) ? textoProdutoSemDeposito() : undefined}
                  value={transf.origem}
                  onChange={(o) => mudarTransf({ origem: opcaoSimples(o), itens: transf.itens.map((l) => ({ ...l, lotes: null, confirmaVencido: false })) })}
                  obrigatorio
                  erro={erros.origem || undefined}
                  span={4}
                />
                <SeletorPaginadoGestao
                  rotulo={t("inventory.localDeDestino", "Local de destino")}
                  testId="transferencia-destino"
                  chave={["estoque", "entrada-depositos"]}
                  buscar={({ q, cursor, limit }) => listarDepositosDaEntrada({ q, cursor, limit })}
                  value={transf.destino}
                  onChange={(o) => mudarTransf({ destino: opcaoSimples(o) })}
                  obrigatorio
                  erro={erros.destino || undefined}
                  span={4}
                />
              </CartaoForm>
              {/* D-PROD-421: vários produtos entre os mesmos dois depósitos (um documento, como a entrada). */}
              <CartaoForm titulo={t("inventory.produtos", "Produtos")} testId="transferencia-cartao-produtos">
                {transf.itens.map((linha, k) => {
                  const sufixo = k === 0 ? "" : `-${k}`;
                  const unidades = unidadesDoProduto(linha.produto);
                  const conta = quantidadeDaTransferencia(transferenciaDaLinha(transf, linha));
                  const mudarLinha = (/** @type {any} */ patch) => mudarTransf({ itens: transf.itens.map((l) => (l.chave === linha.chave ? { ...l, ...patch } : l)) });
                  // D-PROD-422: a unidade de estoque do cadastro (LT, UN, SC…), não só L ou kg.
                  const sigla = unidadeEstoqueDe(linha.produto);
                  const estoque = sigla === "KG" ? "kg" : sigla;
                  return (
                    <div key={linha.chave} className="col-span-12 grid grid-cols-12 gap-3 border-b border-[var(--ds-linha)] pb-3" data-testid={`transferencia-linha-${k}`}>
                      <SeletorPaginadoGestao
                        rotulo={t("inventory.produto", "Produto")}
                        testId={`transferencia-produto${sufixo}`}
                        chave={["estoque", "entrada-produtos", empresaId]}
                        buscar={({ q, cursor, limit }) => listarProdutosDaEntrada(empresaId, { q, cursor, limit })}
                        value={linha.produto ? { id: linha.produto.id, rotulo: linha.produto.rotulo } : null}
                        onChange={(o) => {
                          // D-PROD-550: a origem que não tem registro do produto sai (a lista da origem é dos produtos).
                          const produto = opcaoProduto(o);
                          const origemVale = !transf.origem || depositoValeParaProduto(transf.origem.id, produto);
                          if (origemVale) mudarLinha({ produto, unidade: "", lotes: null, confirmaVencido: false });
                          else mudarTransf({ origem: null, itens: transf.itens.map((l) => (l.chave === linha.chave ? { ...l, produto, unidade: "", lotes: null, confirmaVencido: false } : { ...l, lotes: null, confirmaVencido: false })) });
                        }}
                        obrigatorio
                        erro={erros[`linha-${k}-produto`] || undefined}
                        span={unidades.length > 1 ? 5 : 7}
                      />
                      {/* D-PROD-310: a unidade ao lado da quantidade — a de estoque e as conversões ATIVAS do produto. */}
                      {unidades.length > 1 ? (
                        <CampoEscolhaCurta
                          label={t("common.unidade", "Unidade")}
                          value={conta.unidade ?? unidades[0].value}
                          onChange={(v) => mudarLinha({ unidade: v, lotes: null, confirmaVencido: false, ...lotesNaQuantidade({ ...linha, unidade: v }) })}
                          options={unidades}
                          span={2}
                        />
                      ) : null}
                      <CampoNumero
                        label={t("inventory.quantidade2", "Quantidade ({{unidade}})", { unidade: conta.unidade ?? nomeDaUnidadeDeEstoque(sigla) })}
                        value={linha.quantidade}
                        onChange={(v) => mudarLinha({ quantidade: v, ...lotesNaQuantidade({ ...linha, quantidade: v }) })}
                        locale={LOCALE_ENTRADA}
                        limites={LIMITES_ENTRADA}
                        required
                        error={erros[`linha-${k}-quantidade`]}
                        span={transf.itens.length > 1 ? 3 : 5}
                        testId={`transferencia-quantidade${sufixo}`}
                      />
                      {transf.itens.length > 1 ? (
                        // D-PROD-568: no celular o "Remover" fica numa linha só dele, alinhado à direita (não espremido).
                        <B1BotaoDeApoio
                          rotulo={t("common.remover", "Remover")}
                          tom="erro"
                          onClick={() => mudarTransf({ itens: transf.itens.filter((l) => l.chave !== linha.chave) })}
                          testId={`transferencia-remover${sufixo}`}
                          noComputador={
                            <div className="col-span-12 flex items-end justify-end md:col-span-2 md:justify-start">
                              <button type="button" className="tb-btn" onClick={() => mudarTransf({ itens: transf.itens.filter((l) => l.chave !== linha.chave) })} data-testid={`transferencia-remover${sufixo}`}>
                                {t("common.remover", "Remover")}
                              </button>
                            </div>
                          }
                        />
                      ) : null}
                      {conta.unidade && conta.quantidade ? (
                        <B1TextoDeApoio classeNoComputador="col-span-12 text-[12px] text-[var(--ds-texto-2)]" data-testid={`transferencia-conversao${sufixo}`}>
                          = {numeroNaTela(Number(conta.quantidade), { maximumFractionDigits: 4 })} {estoque}
                        </B1TextoDeApoio>
                      ) : null}
                      {/* D-PROD-282: a transferência leva o lote (e a validade) para o destino. D-PROD-310: os lotes são na unidade de estoque.
                          D-PROD-567: a quantidade já vai convertida, então a unidade é a de estoque do produto (nunca um "KG" fixo,
                          que uma conversão "KG" do produto converteria de novo). */}
                      <CampoLotesSaida
                        empresaId={empresaId}
                        linha={{ ...linha, deposito: transf.origem, unidade: sigla, quantidade: conta.unidade ? (conta.quantidade ? paraCampo(conta.quantidade) : "") : linha.quantidade }}
                        onMudar={(patch) => mudarLinha(patch)}
                        devolvidos={antigaExcluida.current ? null : devolvidosDaEdicao(transf, k)}
                        testId={`transferencia-lotes${sufixo}`}
                      />
                      {conta.unidade && linha.produto?.controla_lote ? (
                        <B1TextoDeApoio classeNoComputador="col-span-12 text-[12px] text-[var(--ds-texto-2)]" data-testid={`transferencia-lotes-em-estoque${sufixo}`}>
                          {tn("inventory.asQuantidadesDosLotesSaoEmA", "As quantidades dos lotes são em {{estoque}} (a unidade de estoque).", { estoque })}
                        </B1TextoDeApoio>
                      ) : null}
                      {erros[`linha-${k}-lotes`] ? <B1TextoDeApoio classeNoComputador="col-span-12 text-[12px] text-[var(--ds-erro)]" alerta role="alert">{erros[`linha-${k}-lotes`]}</B1TextoDeApoio> : null}
                    </div>
                  );
                })}
                {erros.itens ? <B1TextoDeApoio classeNoComputador="col-span-12 text-[12px] text-[var(--ds-erro)]" alerta>{erros.itens}</B1TextoDeApoio> : null}
                <div className="col-span-12">
                  <B1BotaoDeApoio
                    rotulo={t("inventory.adicionarProduto", "Adicionar produto")}
                    onClick={() => mudarTransf({ itens: [...transf.itens, linhaVaziaTransferencia()] })}
                    comMais
                    disabled={transf.itens.length >= MAX_ITENS_TRANSFERENCIA}
                    testId="transferencia-adicionar-produto"
                    noComputador={
                      <button
                        type="button"
                        className="tb-btn"
                        disabled={transf.itens.length >= MAX_ITENS_TRANSFERENCIA}
                        onClick={() => mudarTransf({ itens: [...transf.itens, linhaVaziaTransferencia()] })}
                        data-testid="transferencia-adicionar-produto"
                      >
                        <Plus size={14} aria-hidden /> {t("inventory.adicionarProduto", "Adicionar produto")}
                      </button>
                    }
                  />
                </div>
              </CartaoForm>
              <CartaoForm testId="transferencia-cartao-observacao">
                <Observacao label={t("inventory.observacao", "Observação")} value={transf.observacao} onChange={(v) => mudarTransf({ observacao: v })} testId="transferencia-observacao" />
                <B1TextoDeApoio classeNoComputador="col-span-12 text-[12px] text-[var(--ds-texto-2)]">
                  {t("inventory.oSaldoSaiDoLocalDeOrigem", "O saldo sai do local de origem e entra no de destino com o mesmo custo médio. O servidor confere se há saldo suficiente.")}
                </B1TextoDeApoio>
              </CartaoForm>
            </>
          )}

          {editando && tipo === TIPO_TRANSFERENCIA ? (
            <B1TextoDeApoio classeNoComputador="col-span-12 text-[12px] text-[var(--ds-texto-2)]" data-testid="transferencia-aviso-edicao">
              {t("inventory.aoSalvarATransferenciaAntigaEExcluida", "Ao salvar, a transferência antiga é excluída (o produto volta ao depósito de origem) e a nova é lançada com estes dados.")}
            </B1TextoDeApoio>
          ) : editando ? (
            <>
              <CartaoForm titulo={t("inventory.edicao", "Edição")} testId="movimento-cartao-edicao">
                <Observacao
                  label={t("inventory.motivoDaEdicao", "Motivo da edição")}
                  value={motivoEdicao}
                  onChange={(v) => {
                    setMotivoEdicao(v);
                    setErroEnvio(null);
                  }}
                  required
                  erro={erros.motivo_edicao || undefined}
                  testId="movimento-motivo-edicao"
                />
                <B1TextoDeApoio classeNoComputador="col-span-12 text-[12px] text-[var(--ds-texto-2)]" data-testid="movimento-aviso-edicao">
                  {tipo === TIPO_SAIDA
                    ? t("inventory.aoSalvarOsLancamentosDeEstoqueDesta2", "Ao salvar, os lançamentos de estoque desta saída são desfeitos e refeitos com os dados novos. Só é possível se o produto não teve outro movimento naquele depósito depois dela.")
                    : t("inventory.aoSalvarOsLancamentosDeEstoqueDesta", "Ao salvar, os lançamentos de estoque desta entrada são desfeitos e refeitos com os dados novos. Só é possível se nada mexeu no estoque dela depois.")}{" "}
                  {t("inventory.oNumeroContinuaOMesmo", "O número continua o mesmo.")}
                </B1TextoDeApoio>
              </CartaoForm>
            </>
          ) : null}

          {erroEnvio ? (
            <div className="col-span-12" role="alert" data-testid="movimento-erro">
              <AvisoGestao>{erroEnvio}</AvisoGestao>
            </div>
          ) : null}
        </form>
      )}
      {rodape}
      </CadastroFormShell>
    </div>
  );
}

