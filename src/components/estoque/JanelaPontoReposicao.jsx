import React, { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import B1Janela from "@/components/cadastro/base1/B1Janela";
import { AvisoGestao } from "@/components/gestao/GestaoFormParts";
import { CampoNumero } from "@/components/financeiroGestao/CamposLancamento";
import SeletorPaginadoGestao from "@/components/financeiroGestao/SeletorPaginadoGestao";
import { useCelular } from "@/components/common/MobileSheet";
import BotaoVoltar from "@/components/common/BotaoVoltar";
import { getApiErrorMessage } from "@/apis/_core/ApiError";
import { lerNumeroLocal, comparar } from "@/lib/dinheiroDecimal";
import { lerErroGestao } from "@/lib/gestaoErros";
import { LIMITES_ENTRADA, LOCALE_ENTRADA } from "@/lib/estoqueEntradasRegras";
import { depositoValeParaProduto } from "@/lib/depositosDoProduto";
import { gravarReposicaoEstoque } from "@/services/estoqueConsultaService";
import { textoProdutoSemDeposito, listarDepositosDaSaida, listarProdutosDaEntrada } from "@/services/estoqueEntradasService";

import { B1TextoDeApoio } from "@/components/cadastro/base1/B1Linha";
import { t } from "@/lib/i18n";
/** Número gravado ("12.5000") → texto do campo ("12,5"). @param {unknown} v */
const paraCampo = (v) => {
  if (v === null || v === undefined || v === "") return "";
  const [inteiro, fracao = ""] = String(v).split(".");
  const casas = fracao.replace(/0+$/, "");
  return casas ? `${inteiro},${casas}` : inteiro;
};
const ler = (/** @type {string} */ t) => lerNumeroLocal(t, LOCALE_ENTRADA, LIMITES_ENTRADA);

/** @param {any} o */
const opcaoProduto = (o) => (o ? { id: String(o.id), rotulo: String(o.nome ?? o.rotulo ?? ""), ...(Array.isArray(o.locais_estoque_ids) ? { locais_estoque_ids: o.locais_estoque_ids.map(String) } : {}) } : null);
/** @param {any} o */
const opcaoSimples = (o) => (o ? { id: String(o.id), rotulo: String(o.nome ?? o.rotulo ?? "") } : null);

/** @param {unknown} erro */
const mensagemDoErro = (erro) => {
  const { code, reason } = lerErroGestao(erro);
  if (reason === "deposito_sem_o_produto") return t("inventory.esteDepositoNaoTemRegistroDesteProduto", "Este depósito não tem registro deste produto. Escolha um depósito da lista.");
  if (reason === "maximo_menor_ou_igual_ao_ponto") return t("inventory.oEstoqueMaximoPrecisaSerMaiorQue", "O estoque máximo precisa ser maior que o ponto de reposição.");
  if (code === "REPOSICAO_NOT_FOUND") return t("inventory.estePontoDeReposicaoNaoExisteMais", "Este ponto de reposição não existe mais. A lista será atualizada.");
  return getApiErrorMessage(erro, t("inventory.naoFoiPossivelSalvarOPontoDe", "Não foi possível salvar o ponto de reposição."));
};

/**
 * D-PROD-580 — o ponto de reposição (D-PROD-578) de um produto num depósito: novo ou editar. O depósito é escolhido na
 * lista dos depósitos que têm o produto (mesmo com saldo zero). Com o saldo no ponto ou abaixo, a tela avisa e diz
 * quanto repor (até o máximo, ou até o ponto quando não há máximo). Salvar fica no rodapé (no celular, no topo).
 * @param {{ empresaId: string|null, alvo: null | { novo: true } | { linha: any }, onFechar: () => void }} props
 */
export default function JanelaPontoReposicao({ empresaId, alvo, onFechar }) {
  const celular = useCelular();
  const queryClient = useQueryClient();
  const linha = alvo && "linha" in alvo ? alvo.linha : null;
  const [produto, setProduto] = useState(/** @type {any} */ (null));
  const [deposito, setDeposito] = useState(/** @type {any} */ (null));
  const [ponto, setPonto] = useState("");
  const [maximo, setMaximo] = useState("");
  const [erros, setErros] = useState(/** @type {Record<string, string>} */ ({}));
  const [erro, setErro] = useState(/** @type {string|null} */ (null));
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    setProduto(linha ? { id: String(linha.produto_id), rotulo: String(linha.produto_nome ?? "") } : null);
    setDeposito(linha ? { id: String(linha.local_estoque_id), rotulo: String(linha.local_nome ?? "") } : null);
    setPonto(linha ? paraCampo(linha.ponto_reposicao) : "");
    setMaximo(linha ? paraCampo(linha.estoque_maximo) : "");
    setErros({});
    setErro(null);
  }, [alvo, linha]);

  const salvar = async () => {
    if (enviando || !empresaId) return;
    /** @type {Record<string, string>} */
    const achados = {};
    if (!produto?.id) achados.produto = t("inventory.escolhaOProduto2", "Escolha o produto.");
    if (!deposito?.id) achados.deposito = t("inventory.escolhaODeposito", "Escolha o depósito.");
    const p = ler(ponto);
    if (!p.ok) achados.ponto = p.motivo === "vazio" ? t("inventory.informeOPontoDeReposicao", "Informe o ponto de reposição.") : t("inventory.quantidadeInvalidaAte4CasasDecimais", "Quantidade inválida (até 4 casas decimais).");
    const m = maximo.trim() ? ler(maximo) : null;
    if (m && !m.ok) achados.maximo = t("inventory.quantidadeInvalidaAte4CasasDecimais", "Quantidade inválida (até 4 casas decimais).");
    else if (m && p.ok && comparar(/** @type {any} */ (m).valor, /** @type {any} */ (p).valor) <= 0) achados.maximo = t("inventory.oMaximoPrecisaSerMaiorQueO", "O máximo precisa ser maior que o ponto.");
    setErros(achados);
    if (Object.keys(achados).length) return;
    setEnviando(true);
    setErro(null);
    try {
      await gravarReposicaoEstoque(empresaId, { produtoId: produto.id, localId: deposito.id, ponto: /** @type {any} */ (p).valor, maximo: m ? /** @type {any} */ (m).valor : null });
      await queryClient.invalidateQueries({ queryKey: ["estoque", "reposicao"] });
      onFechar();
    } catch (falha) {
      setErro(mensagemDoErro(falha));
    } finally {
      setEnviando(false);
    }
  };

  const rodape = (
    <>
      <BotaoVoltar onClick={onFechar} disabled={enviando} testId="reposicao-voltar" />
      <button type="button" className="tb-btn tb-btn-green" onClick={salvar} disabled={enviando} data-testid="reposicao-salvar">
        {enviando ? <Loader2 size={16} className="animate-spin" aria-hidden /> : null}
        {enviando ? t("common.salvando", "Salvando…") : t("common.salvar", "Salvar")}
      </button>
    </>
  );

  return (
    <B1Janela
      aberto={Boolean(alvo)}
      onFechar={onFechar}
      podeFechar={!enviando}
      titulo={linha ? t("inventory.pontoDeReposicao2", "Ponto de reposição — {{produto_nome}}", { produto_nome: linha.produto_nome }) : t("inventory.novoPontoDeReposicao", "Novo ponto de reposição")}
      testId="janela-ponto-reposicao"
      className={celular ? "b1-janela--tela-cheia" : ""}
      contentProps={{ className: celular ? "b1-janela__camada--tela-cheia" : "" }}
      rodape={rodape}
    >
      <div className="b1 mg-b1-form-grid grid grid-cols-12 gap-x-3 gap-y-2" data-testid="reposicao-form">
        <SeletorPaginadoGestao
          rotulo={t("inventory.produto", "Produto")}
          testId="reposicao-produto"
          chave={["estoque", "entrada-produtos", empresaId]}
          buscar={({ q, cursor, limit }) => listarProdutosDaEntrada(empresaId, { q, cursor, limit })}
          value={produto}
          onChange={(o) => {
            const novo = opcaoProduto(o);
            setProduto(novo);
            // A lista de depósitos é a do produto: trocar o produto tira o depósito que não tem registro dele.
            if (!depositoValeParaProduto(deposito?.id, novo)) setDeposito(null);
          }}
          obrigatorio
          erro={erros.produto}
          span={12}
          readOnly={Boolean(linha)}
        />
        <SeletorPaginadoGestao
          rotulo={t("inventory.deposito", "Depósito")}
          testId="reposicao-deposito"
          chave={["estoque", "saida-depositos", produto?.id ?? "", (produto?.locais_estoque_ids ?? []).join(",")]}
          buscar={({ q, cursor, limit }) => listarDepositosDaSaida(produto, { q, cursor, limit, empresaId })}
          textoSemOpcoes={produto ? textoProdutoSemDeposito() : t("inventory.escolhaOProdutoPrimeiro", "Escolha o produto primeiro.")}
          value={deposito}
          onChange={(o) => setDeposito(opcaoSimples(o))}
          obrigatorio
          erro={erros.deposito}
          span={12}
          readOnly={Boolean(linha)}
        />
        <CampoNumero
          label={t("inventory.pontoDeReposicao", "Ponto de reposição{{valor}}", { valor: linha?.unidade ? ` (${linha.unidade})` : "" })}
          value={ponto}
          onChange={setPonto}
          locale={LOCALE_ENTRADA}
          limites={LIMITES_ENTRADA}
          required
          error={erros.ponto}
          span={6}
          testId="reposicao-ponto"
        />
        <CampoNumero
          label={t("inventory.estoqueMaximo", "Estoque máximo{{valor}}", { valor: linha?.unidade ? ` (${linha.unidade})` : "" })}
          value={maximo}
          onChange={setMaximo}
          locale={LOCALE_ENTRADA}
          limites={LIMITES_ENTRADA}
          error={erros.maximo}
          span={6}
          testId="reposicao-maximo"
        />
        <B1TextoDeApoio classeNoComputador="col-span-12 text-[12px] text-[var(--ds-texto-2)]">
          {t("inventory.quandoOSaldoDoDepositoChegaAo", "Quando o saldo do depósito chega ao ponto, o produto aparece pedindo reposição, com quanto repor até o máximo (sem máximo, até o ponto).")}
        </B1TextoDeApoio>
        {erro ? (
          <div className="col-span-12" role="alert" data-testid="reposicao-erro">
            <AvisoGestao>{erro}</AvisoGestao>
          </div>
        ) : null}
      </div>
    </B1Janela>
  );
}
