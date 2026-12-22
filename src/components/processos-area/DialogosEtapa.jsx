import React, { useEffect, useState } from "react";
import { Loader2, Plus, Trash2 } from "lucide-react";
import B1Select from "@/components/cadastro/base1/B1Select";
import B1Janela from "@/components/cadastro/base1/B1Janela";
import B1Field, { B1_FIELD_CTL_CLS, DENSIDADE_BASE1 } from "@/components/cadastro/base1/B1Field";
import { CampoDia } from "@/components/financeiroGestao/CamposLancamento";
import { useCelular } from "@/components/common/MobileSheet";
import { ehDiaValido, hojeNoFuso } from "@/lib/diaCivil";
import { parseDecimalPtBR } from "@/domain/numeroPtBR";
import {
  BOTAO_TOQUE,
  formatarData,
  formatarQuantidade,
  unidadeDaMedida,
} from "@/components/processos-area/opcoesProcessoArea";
import {
  SecaoMaoDeObra,
  SecaoMaquinas,
  assinaturaDaMaoDeObra,
  assinaturaDasMaquinas,
  contaDaMaquina,
  faltandoNaMaquina,
  faltandoNaPessoa,
  maoDeObraInicial,
  maquinasIniciais,
  useLeiturasDasMaquinas,
} from "@/components/processos-area/SecoesRecursos";
import SimNao from "@/components/common/SimNao";
import { depositoInicialDoProduto, depositosDoProduto } from "@/lib/depositosDoProduto";
import { opcoesDeUnidadeDoProduto, trocarUnidade, unidadeDaDose, unidadeInicialDoProduto } from "@/components/processos-area/unidadesDoProcesso";
import { B1BotaoDeApoio } from "@/components/cadastro/base1/B1Linha";
import { decimalNoCampo, soDecimal } from "@/lib/regional/formato";
import { t, tn } from "@/lib/i18n";

export const FORMULARIO_LANCAR_ETAPA_ID = "formulario-lancar-etapa";

const BOTAO = `tb-btn ${BOTAO_TOQUE}`;
const CTL_NUMERO = `${B1_FIELD_CTL_CLS} text-center tabular-nums`;

/** Número → texto pt-BR do campo ("12,5"); sem número, "". @param {unknown} valor */
const textoDoNumero = (valor) => {
  if (valor === null || valor === undefined || valor === "") return "";
  const n = Number(valor);
  return Number.isFinite(n) ? decimalNoCampo(n) : "";
};

/** Uma chave nova por linha (a lista muda de tamanho). */
let contadorLinhas = 0;
const novaChaveLinha = () => {
  contadorLinhas += 1;
  return `linha-produto-${contadorLinhas}`;
};

/** A chave de repetição do lançamento com produto: uma por janela aberta (o mesmo pedido repetido não baixa de novo). */
const novaOperationId = () =>
  `processo-${typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`}`;

/** Quantidade de estoque com até 4 casas, em texto pt-BR. @param {number} n */
const textoDaQuantidade = (n) => (Number.isFinite(n) && n > 0 ? decimalNoCampo(Math.round(n * 10000) / 10000) : "");

/**
 * ATIVIDADES-E1 — as linhas de produto do formulário. Ao editar, as gravadas; ao lançar, as previstas na etapa, com a
 * quantidade = dose × ha lançados (em outra unidade de medida, vazia) até a pessoa mexer nela, na unidade da dose
 * prevista. O depósito só vem escolhido quando o produto tem registro em um depósito só (src/lib/depositosDoProduto.js).
 * @param {any} etapa @param {any} apontamento @param {any[]} depositos @param {any[]} produtosDaFazenda
 */
export const linhasIniciais = (etapa, apontamento, depositos, produtosDaFazenda = []) => {
  if (apontamento?.id) {
    return (Array.isArray(apontamento.produtos) ? apontamento.produtos : []).map((l) => ({
      chave: novaChaveLinha(),
      produto_id: l.produto_id,
      produto_nome: l.produto_nome || "",
      local_estoque_id: l.local_estoque_id || "",
      unidade: l.unidade || l.unidade_estoque || "KG",
      quantidade: textoDoNumero(l.quantidade),
      dose: null,
      manual: true,
    }));
  }
  const porId = new Map((Array.isArray(produtosDaFazenda) ? produtosDaFazenda : []).map((p) => [String(p.id), p]));
  return (Array.isArray(etapa?.produtos_previstos) ? etapa.produtos_previstos : []).map((p) => {
    const produto = porId.get(String(p.produto_id)) ?? null;
    return {
      chave: novaChaveLinha(),
      produto_id: p.produto_id,
      produto_nome: p.produto_nome || "",
      local_estoque_id: depositoInicialDoProduto(depositos, produto),
      // A dose prevista está nesta unidade (a de estoque ou a conversão escolhida no planejamento).
      unidade: unidadeDaDose(p.unidade, produto),
      quantidade: "",
      dose: Number(p.dose_por_ha),
      manual: false,
    };
  });
};

/**
 * Os depósitos da linha do produto gasto: só os com registro do produto, mesmo com saldo zero; o já escolhido (o
 * gravado, ao editar) continua. Sem produto, nenhum. @param {any[]} depositos @param {any} produto @param {string} [gravado]
 */
export const depositosDaLinha = (depositos, produto, gravado = "") => depositosDoProduto(depositos, produto ?? null, { manter: gravado || null });

/**
 * Trocar o produto da linha: a unidade de estoque dele, o depósito escolhido só se ainda vale (senão o único com
 * registro do produto, ou nenhum) e a quantidade digitada de novo.
 * @param {any} linha @param {any} produto o novo (ou nulo) @param {any[]} depositos
 */
export const linhaComProduto = (linha, produto, depositos) => {
  const vale = produto && linha.local_estoque_id && depositosDaLinha(depositos, produto).some((d) => String(d.id) === String(linha.local_estoque_id));
  return {
    produto_id: produto ? String(produto.id) : "",
    produto_nome: produto?.nome || "",
    unidade: unidadeInicialDoProduto(produto),
    local_estoque_id: vale ? linha.local_estoque_id : depositoInicialDoProduto(depositos, produto),
    dose: null,
    manual: true,
  };
};

/** Texto que compara duas listas de linhas (produto, depósito, unidade e quantidade). @param {any[]} linhas */
const assinaturaDasLinhas = (linhas) =>
  JSON.stringify(linhas.map((l) => [l.produto_id, l.local_estoque_id, l.unidade, parseDecimalPtBR(l.quantidade)]));

/** "Etapa 2 · CALAGEM". @param {any} etapa */
const nomeDaEtapa = (etapa) => [`Etapa ${etapa?.ordem ?? ""}`.trim(), etapa?.tipo_atividade_nome].filter(Boolean).join(" · ");

/** A janela do motor: tela cheia no celular. @param {boolean} celular */
const janelaDoAparelho = (celular) =>
  celular ? { className: "b1-janela--tela-cheia", contentProps: { className: "b1-janela__camada--tela-cheia" } } : {};

/** A recusa do servidor, como ele disse (diz a etapa e quanto falta). @param {{ erro?: string|null, testId: string }} props */
function ErroDoServidor({ erro, testId }) {
  if (!erro) return null;
  return (
    <p role="alert" className="mt-2 text-[13px] text-[var(--ds-erro)]" data-testid={testId}>
      {erro}
    </p>
  );
}

/**
 * ATIVIDADES-D — "Lançar" (o apontamento do dia de uma etapa), curto e pensado para o celular; o mesmo formulário edita
 * um lançamento. Data (começa no "hoje" da fazenda), Quanto fez (com a unidade da medida; em ha, começa no que falta),
 * "Terminou a etapa?" (em ha, marcado quando a quantidade cobre o que falta, até a pessoa mexer nele) e Observação.
 * O app nunca manda a situação da etapa: o servidor decide pelo lançamento e pelo "Terminou a etapa?".
 *
 * @param {{
 *   aberto: boolean, processo: any, etapa: any, apontamento?: any, enviando?: boolean, erro?: string|null,
 *   produtosDaFazenda?: any[], depositos?: any[], maquinasDaFazenda?: any[], implementos?: any[], funcionarios?: any[],
 *   lerLeitura?: (bemId: string, data: string, apontamentoId?: string|null) => Promise<any>,
 *   onFechar: () => void, onConfirmar: (dados: Record<string, any>) => void,
 * }} props `apontamento` presente = editar.
 *
 * ATIVIDADES-E1: quando a etapa pede produto, as linhas de "Produtos gastos" (produto, depósito e quantidade na unidade
 * de estoque). Cada linha é uma saída do estoque: o estoque baixa ao gravar. A quantidade começa em dose × ha.
 *
 * ATIVIDADES-E2: quando a etapa pede máquina, "Máquinas" (só a leitura final; a inicial vem da série do bem); quando
 * pede mão de obra, "Mão de obra" (horas ou diárias). Ao editar, cada lista só vai ao servidor quando mudou.
 */
export function DialogoLancarEtapa({
  aberto,
  processo,
  etapa,
  apontamento = null,
  enviando = false,
  erro = null,
  produtosDaFazenda = [],
  depositos = [],
  maquinasDaFazenda = [],
  implementos = [],
  funcionarios = [],
  lerLeitura,
  onFechar,
  onConfirmar,
}) {
  const celular = useCelular();
  const editando = Boolean(apontamento?.id);
  const medidoEm = apontamento?.medido_em ?? etapa?.medido_em;
  const emHa = medidoEm === "HA";
  const unidade = unidadeDaMedida(medidoEm);
  const falta = emHa ? Number(etapa?.falta_ha ?? NaN) : NaN;
  const temFalta = Number.isFinite(falta) && falta > 0;

  const [data, setData] = useState(() => (editando ? apontamento.data : processo?.hoje || hojeNoFuso(null)) || "");
  const [quantidade, setQuantidade] = useState(() =>
    editando ? textoDoNumero(apontamento.quantidade) : temFalta ? textoDoNumero(falta) : "",
  );
  // Em ha, "Terminou" acompanha a quantidade (cobre o que falta) até a pessoa mexer nele; ao editar, fica o gravado.
  const [terminouManual, setTerminouManual] = useState(editando);
  const [terminouEscolhido, setTerminouEscolhido] = useState(() => (editando ? apontamento.concluiu_etapa === true : false));
  const [observacao, setObservacao] = useState(() => (editando ? apontamento.observacao || "" : ""));
  const [invalidos, setInvalidos] = useState(/** @type {string[]} */ ([]));
  const comProdutos = etapa?.pede_produto === true || (editando && (apontamento.produtos || []).length > 0);
  const [linhasIniciaisFixas] = useState(() => linhasIniciais(etapa, apontamento, depositos, produtosDaFazenda));
  const [linhas, setLinhas] = useState(linhasIniciaisFixas);
  const [operationId] = useState(novaOperationId);
  // ATIVIDADES-E2: máquinas e mão de obra.
  const comMaquinas = etapa?.pede_maquina === true || (editando && (apontamento.maquinas || []).length > 0);
  const comMaoDeObra = etapa?.pede_mao_de_obra === true || (editando && (apontamento.mao_de_obra || []).length > 0);
  const [maquinasFixas] = useState(() => maquinasIniciais(apontamento));
  const [maquinas, setMaquinas] = useState(maquinasFixas);
  const [pessoasFixas] = useState(() => maoDeObraInicial(apontamento));
  const [pessoas, setPessoas] = useState(pessoasFixas);
  const leituras = useLeiturasDasMaquinas({
    bemIds: maquinas.map((m) => String(m.bem_id || "")),
    data,
    apontamentoId: editando ? apontamento.id : null,
    lerLeitura,
  });
  /** @param {string} prefixo */
  const limparInvalido = (prefixo) => setInvalidos((p) => p.filter((c) => !c.startsWith(prefixo)));
  const produtosPorId = new Map(produtosDaFazenda.map((p) => [String(p.id), p]));
  // O produto com registro em um depósito só: ele vem escolhido nas linhas sem depósito (as opções podem chegar depois
  // da janela abrir). Com mais de um, a pessoa escolhe na lista do produto.
  const assinaturaDasOpcoes = JSON.stringify([
    depositos.map((d) => String(d.id)),
    produtosDaFazenda.map((p) => [String(p.id), Array.isArray(p.locais_estoque_ids) ? p.locais_estoque_ids.map(String) : null]),
  ]);
  useEffect(() => {
    const porId = new Map(produtosDaFazenda.map((p) => [String(p.id), p]));
    setLinhas((lista) => {
      let mudou = false;
      const nova = lista.map((l) => {
        if (l.local_estoque_id || !l.produto_id) return l;
        const id = depositoInicialDoProduto(depositos, porId.get(String(l.produto_id)) ?? null);
        if (!id) return l;
        mudou = true;
        return { ...l, local_estoque_id: id };
      });
      return mudou ? nova : lista;
    });
  }, [assinaturaDasOpcoes]);

  const numero = parseDecimalPtBR(quantidade);
  /** A quantidade da linha: a digitada ou, até a pessoa mexer, dose × ha. @param {any} l */
  const quantidadeDaLinha = (l) => (l.manual || !emHa || numero === null ? l.quantidade : textoDaQuantidade(l.dose * numero));
  /** @param {number} k @param {Record<string, any>} patch */
  const mudarLinha = (k, patch) => {
    setInvalidos((p) => p.filter((c) => !c.startsWith(`produtos.${k}`)));
    setLinhas((lista) => lista.map((l, j) => (j === k ? { ...l, ...patch } : l)));
  };
  const terminouAutomatico = emHa && temFalta && numero !== null && numero >= falta - 1e-9;
  const terminou = terminouManual ? terminouEscolhido : terminouAutomatico;

  const confirmar = () => {
    if (enviando) return;
    const faltando = [];
    if (!ehDiaValido(data)) faltando.push("data");
    if (numero === null || numero <= 0) faltando.push("quantidade");
    const finais = linhas.map((l) => ({ ...l, quantidade: quantidadeDaLinha(l) }));
    finais.forEach((l, k) => {
      if (!l.produto_id) faltando.push(`produtos.${k}.produto`);
      if (!l.local_estoque_id) faltando.push(`produtos.${k}.deposito`);
      const q = parseDecimalPtBR(l.quantidade);
      if (q === null || q <= 0) faltando.push(`produtos.${k}.quantidade`);
    });
    // Ao editar, uma lista que não vai ao servidor fica como está: não confere de novo as linhas gravadas
    // (a leitura de hoje pode já ser outra, e a inicial digitada não volta para a tela).
    const mudouData = editando && data !== apontamento.data;
    const vaiMaquinas = editando
      ? comMaquinas && (assinaturaDasMaquinas(maquinas) !== assinaturaDasMaquinas(maquinasFixas) || (mudouData && maquinas.length > 0))
      : maquinas.length > 0;
    const vaiPessoas = editando ? comMaoDeObra && assinaturaDaMaoDeObra(pessoas) !== assinaturaDaMaoDeObra(pessoasFixas) : pessoas.length > 0;
    if (vaiMaquinas) maquinas.forEach((m, k) => faltando.push(...faltandoNaMaquina(m, k, contaDaMaquina(m, leituras.get(String(m.bem_id))))));
    if (vaiPessoas) pessoas.forEach((p, k) => faltando.push(...faltandoNaPessoa(p, k)));
    setInvalidos(faltando);
    if (faltando.length) return;
    /** @type {Record<string, any>} */
    const dados = {
      data,
      quantidade: /** @type {number} */ (numero),
      concluiu_etapa: terminou,
      observacao: observacao.trim() ? observacao.trim().toUpperCase() : null,
    };
    // Ao lançar, as linhas vão quando há alguma. Ao editar, a lista inteira vai quando mudou ou quando a data mudou
    // (a saída do estoque tem a data do apontamento): o servidor estorna as linhas e lança as novas.
    const mudouLinhas = assinaturaDasLinhas(finais) !== assinaturaDasLinhas(linhasIniciaisFixas);
    if (editando ? comProdutos && (mudouLinhas || (mudouData && finais.length > 0)) : finais.length > 0) {
      dados.produtos = finais.map((l) => ({ produto_id: l.produto_id, local_estoque_id: l.local_estoque_id, unidade: l.unidade, quantidade: l.quantidade }));
    }
    // ATIVIDADES-E2: as máquinas vão quando mudaram ou quando a data mudou (a leitura é da data do lançamento).
    if (vaiMaquinas) {
      dados.maquinas = maquinas.map((m) => {
        const conta = contaDaMaquina(m, leituras.get(String(m.bem_id)));
        return {
          bem_id: m.bem_id,
          implemento_bem_id: m.implemento_bem_id || null,
          leitura_final: m.leitura_final,
          ...(conta.precisaInicial ? { leitura_inicial: m.leitura_inicial } : {}),
          ...(m.confirmar_salto ? { confirmar_salto: true } : {}),
        };
      });
    }
    if (vaiPessoas) {
      dados.mao_de_obra = pessoas.map((p) => ({ parceiro_id: p.parceiro_id, unidade: p.unidade, quantidade: p.quantidade }));
    }
    if (dados.produtos || dados.maquinas || dados.mao_de_obra) dados.operation_id = operationId;
    onConfirmar(dados);
  };

  return (
    <B1Janela
      aberto={aberto}
      onFechar={onFechar}
      podeFechar={!enviando}
      titulo={editando ? t("activities.editarLancamento", "Editar lançamento") : t("activities.lancar", "Lançar")}
      descricao={
        <>
          {nomeDaEtapa(etapa)} · {processo?.area_nome || "—"}
          {!editando && temFalta ? <> {tn("activities.falta2", "· falta {{falta}}", { falta: formatarQuantidade(falta, "HA") })}</> : null}
        </>
      }
      testId="dialogo-lancar-etapa"
      {...janelaDoAparelho(celular)}
      rodape={
        <>
          <button type="button" className={BOTAO} onClick={onFechar} disabled={enviando}>
            {t("common.voltar", "Voltar")}
          </button>
          <button
            type="button"
            className={`${BOTAO} tb-btn-green`}
            disabled={enviando}
            onClick={confirmar}
            data-testid="lancar-etapa-gravar"
          >
            {enviando ? <Loader2 size={16} className="animate-spin" aria-hidden /> : null}
            {enviando ? t("activities.gravando", "Gravando…") : editando ? t("activities.gravar", "Gravar") : t("activities.lancar", "Lançar")}
          </button>
        </>
      }
    >
      <form
        id={FORMULARIO_LANCAR_ETAPA_ID}
        className="b1 mg-b1-form-grid w-full min-w-0"
        data-densidade={DENSIDADE_BASE1}
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          confirmar();
        }}
        data-testid="lancar-etapa-form"
      >
        <CampoDia
          label={t("activities.data", "Data")}
          required
          span={6}
          value={data}
          onChange={(v) => {
            setInvalidos((p) => p.filter((c) => c !== "data"));
            setData(v);
          }}
          readOnly={enviando}
          error={invalidos.includes("data") ? t("activities.informeAData", "Informe a data") : null}
          testId="lancar-etapa-data"
        />
        <B1Field
          label={unidade ? t("activities.quantoFez2", "Quanto fez ({{unidade}})", { unidade }) : t("activities.quantoFez", "Quanto fez")}
          required
          span={6}
          hasValue={Boolean(quantidade)}
          disabled={enviando}
          error={invalidos.includes("quantidade") ? t("activities.maiorQueZero", "Maior que zero") : undefined}
        >
          <input
            type="text"
            inputMode="decimal"
            value={quantidade}
            onChange={(e) => {
              setInvalidos((p) => p.filter((c) => c !== "quantidade"));
              setQuantidade(e.target.value.replace(/[^\d.,]/g, ""));
            }}
            className={CTL_NUMERO}
            disabled={enviando}
            autoComplete="off"
            aria-label={unidade ? t("activities.quantoFez2", "Quanto fez ({{unidade}})", { unidade }) : t("activities.quantoFez", "Quanto fez")}
            data-testid="lancar-etapa-quantidade"
          />
        </B1Field>
        <label className="mk-simnao col-span-12 flex min-h-[40px] min-w-0 items-center gap-2 text-[13px] max-lg:min-h-[44px]">
          <SimNao
            className="shrink-0"
            style={{ width: 20, height: 20 }}
            checked={terminou}
            disabled={enviando}
            onChange={(v) => {
              setTerminouManual(true);
              setTerminouEscolhido(v);
            }}
            testId="lancar-etapa-terminou"
          />
          <span className="min-w-0">{t("activities.terminouAEtapa2", "Terminou a etapa?")}</span>
        </label>
        {comProdutos ? (
          <section className="col-span-12 min-w-0" aria-label={t("activities.produtosGastos", "Produtos gastos")} data-testid="lancar-etapa-produtos">
            <p className="mb-1 text-[12px] font-semibold uppercase text-[var(--mg-text-2,#475569)]">{t("activities.produtosGastos", "Produtos gastos")}</p>
            <p className="mb-2 text-[12px] text-[var(--mg-text-2,#475569)]">{t("activities.cadaProdutoSaiDoEstoqueAoGravar", "Cada produto sai do estoque ao gravar.")}</p>
            {linhas.length === 0 ? (
              <p className="text-[12px] text-[var(--mg-text-2,#475569)]">{t("activities.nenhumProduto", "Nenhum produto.")}</p>
            ) : (
              <div className="space-y-2">
                {linhas.map((l, k) => {
                  const opcao = produtosPorId.get(String(l.produto_id));
                  const unidadeLinha = l.unidade || opcao?.unidade_estoque || "KG";
                  // A unidade em lista: a de estoque e as conversões do produto, como no Lançar atividade.
                  const unidadesLinha = opcoesDeUnidadeDoProduto(opcao, unidadeLinha);
                  const opcoesProduto = produtosDaFazenda.map((p) => ({ value: String(p.id), label: String(p.nome || "").toUpperCase() }));
                  if (l.produto_id && !opcao) opcoesProduto.unshift({ value: String(l.produto_id), label: String(l.produto_nome || "PRODUTO").toUpperCase() });
                  return (
                    <div key={l.chave} className="grid grid-cols-12 items-start gap-2 rounded-lg border border-[var(--mg-divider,#cbd5e1)] p-2" data-testid={`lancar-etapa-produto-${k}`}>
                      <B1Field label={t("activities.produto", "Produto")} required span={12} hasValue={Boolean(l.produto_id)} disabled={enviando} error={invalidos.includes(`produtos.${k}.produto`) ? t("inventory.escolhaOProduto", "Escolha o produto") : undefined}>
                        <B1Select
                          value={l.produto_id}
                          onChange={(e) => {
                            const p = produtosPorId.get(e.target.value) ?? (e.target.value ? { id: e.target.value } : null);
                            mudarLinha(k, linhaComProduto(l, p, depositos));
                          }}
                          className={B1_FIELD_CTL_CLS}
                          aria-label={t("activities.produto2", "Produto {{k}}", { k: k + 1 })}
                          pesquisa="sempre"
                          maiusculas
                          disabled={enviando}
                        >
                          <option value="">{t("common.selecione", "Selecione")}</option>
                          {opcoesProduto.map((o) => (
                            <option key={o.value} value={o.value}>
                              {o.label}
                            </option>
                          ))}
                        </B1Select>
                      </B1Field>
                      <B1Field label={t("activities.deposito", "Depósito")} required span={6} hasValue={Boolean(l.local_estoque_id)} disabled={enviando} error={invalidos.includes(`produtos.${k}.deposito`) ? t("activities.escolhaODeposito", "Escolha o depósito") : undefined}>
                        <B1Select
                          value={l.local_estoque_id}
                          onChange={(e) => mudarLinha(k, { local_estoque_id: e.target.value })}
                          className={B1_FIELD_CTL_CLS}
                          aria-label={t("activities.depositoDoProduto", "Depósito do produto {{k}}", { k: k + 1 })}
                          disabled={enviando}
                        >
                          <option value="">{t("common.selecione", "Selecione")}</option>
                          {depositosDaLinha(depositos, opcao, l.local_estoque_id).map((d) => (
                            <option key={d.id} value={String(d.id)}>
                              {String(d.nome || "").toUpperCase()}
                            </option>
                          ))}
                        </B1Select>
                      </B1Field>
                      <B1Field label={t("common.unidade", "Unidade")} required span={6} hasValue={Boolean(unidadeLinha)} disabled={enviando || unidadesLinha.length <= 1}>
                        <B1Select
                          value={unidadeLinha}
                          onChange={(e) => mudarLinha(k, { unidade: e.target.value, quantidade: trocarUnidade(quantidadeDaLinha(l), opcao, unidadeLinha, e.target.value), manual: true })}
                          className={B1_FIELD_CTL_CLS}
                          aria-label={t("activities.unidadeDoProduto", "Unidade do produto {{k}}", { k: k + 1 })}
                          disabled={enviando || unidadesLinha.length <= 1}
                          data-testid={`lancar-etapa-produto-${k}-unidade`}
                        >
                          {unidadesLinha.map((o) => (
                            <option key={o.value} value={o.value}>
                              {o.label}
                            </option>
                          ))}
                        </B1Select>
                      </B1Field>
                      <B1Field label={t("activities.quantidade3", "Quantidade ({{unidadeLinha}})", { unidadeLinha })} required span={5} hasValue={Boolean(quantidadeDaLinha(l))} disabled={enviando} error={invalidos.includes(`produtos.${k}.quantidade`) ? t("activities.maiorQueZero", "Maior que zero") : undefined}>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={quantidadeDaLinha(l)}
                          onChange={(e) => mudarLinha(k, { quantidade: soDecimal(e.target.value), manual: true })}
                          className={CTL_NUMERO}
                          disabled={enviando}
                          autoComplete="off"
                          aria-label={t("activities.quantidadeDoProduto", "Quantidade do produto {{k}} ({{unidadeLinha}})", { k: k + 1, unidadeLinha })}
                          data-testid={`lancar-etapa-produto-${k}-quantidade`}
                        />
                      </B1Field>
                      <div className="col-span-1 flex items-end justify-end pt-5">
                        <button
                          type="button"
                          className="ds-botao ds-botao--icone ds-botao--perigo inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-red-200 text-red-700 hover:bg-red-50 max-lg:h-11 max-lg:w-11"
                          aria-label={t("activities.tirarOProduto", "Tirar o produto {{k}}", { k: k + 1 })}
                          title={t("activities.tirarProduto", "Tirar produto")}
                          disabled={enviando}
                          onClick={() => setLinhas((lista) => lista.filter((_, j) => j !== k))}
                        >
                          <Trash2 size={16} aria-hidden />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            {etapa?.pede_produto === true ? (
              <B1BotaoDeApoio
                rotulo={t("activities.porProduto", "Pôr produto")}
                onClick={() =>
                  setLinhas((lista) => [
                    ...lista,
                    { chave: novaChaveLinha(), produto_id: "", produto_nome: "", local_estoque_id: "", unidade: "KG", quantidade: "", dose: null, manual: true },
                  ])
                }
                comMais
                disabled={enviando || linhas.length >= 20}
                testId="lancar-etapa-produto-incluir"
                noComputador={
                  <button
                    type="button"
                    className={`${BOTAO} mt-2`}
                    disabled={enviando || linhas.length >= 20}
                    onClick={() =>
                      setLinhas((lista) => [
                        ...lista,
                        { chave: novaChaveLinha(), produto_id: "", produto_nome: "", local_estoque_id: "", unidade: "KG", quantidade: "", dose: null, manual: true },
                      ])
                    }
                    data-testid="lancar-etapa-produto-incluir"
                  >
                    <Plus size={16} aria-hidden /> {t("activities.porProduto", "Pôr produto")}
                  </button>
                }
              />
            ) : null}
          </section>
        ) : null}
        {comMaquinas ? (
          <SecaoMaquinas
            linhas={maquinas}
            setLinhas={setMaquinas}
            maquinas={maquinasDaFazenda}
            implementos={implementos}
            leituras={leituras}
            podeIncluir={etapa?.pede_maquina === true}
            enviando={enviando}
            invalidos={invalidos}
            limparInvalido={limparInvalido}
          />
        ) : null}
        {comMaoDeObra ? (
          <SecaoMaoDeObra
            linhas={pessoas}
            setLinhas={setPessoas}
            funcionarios={funcionarios}
            podeIncluir={etapa?.pede_mao_de_obra === true}
            enviando={enviando}
            invalidos={invalidos}
            limparInvalido={limparInvalido}
          />
        ) : null}
        <B1Field label={t("activities.observacao", "Observação")} span={12} hasValue={Boolean(observacao.trim())} disabled={enviando}>
          <textarea
            value={observacao}
            onChange={(e) => setObservacao(e.target.value.toUpperCase())}
            maxLength={2000}
            rows={2}
            className={`${B1_FIELD_CTL_CLS} uppercase min-h-[3rem] resize-y`}
            disabled={enviando}
            aria-label={t("activities.observacao", "Observação")}
            data-testid="lancar-etapa-observacao"
          />
        </B1Field>
      </form>
      <ErroDoServidor erro={erro} testId="lancar-etapa-erro" />
    </B1Janela>
  );
}

/**
 * ATIVIDADES-D — pular uma etapa: pede o motivo (obrigatório), como o cancelamento do processo.
 * @param {{ aberto: boolean, processo: any, etapa: any, enviando?: boolean, erro?: string|null, onFechar: () => void, onConfirmar: (motivo: string) => void }} props
 */
export function DialogoPularEtapa({ aberto, processo, etapa, enviando = false, erro = null, onFechar, onConfirmar }) {
  const [motivo, setMotivo] = useState("");
  const [tentou, setTentou] = useState(false);
  const motivoLimpo = motivo.trim();
  const semMotivo = motivoLimpo.length === 0;

  const confirmar = () => {
    setTentou(true);
    if (semMotivo || enviando) return;
    onConfirmar(motivoLimpo.toUpperCase());
  };

  return (
    <B1Janela
      aberto={aberto}
      onFechar={onFechar}
      podeFechar={!enviando}
      titulo={t("activities.pularEtapa", "Pular etapa")}
      descricao={
        <>
          {tn("activities.aEtapaPuladaNaoContaComoFeita", "{{etapa}} · {{area_nome}}. A etapa pulada não conta como feita; dá para desfazer o pulo depois.", { etapa: nomeDaEtapa(etapa), area_nome: processo?.area_nome || "—" })}
        </>
      }
      testId="dialogo-pular-etapa"
      rodape={
        <>
          <button type="button" className={BOTAO} onClick={onFechar} disabled={enviando}>
            {t("common.cancelar", "Cancelar")}
          </button>
          <button
            type="button"
            className={`${BOTAO} tb-btn-green`}
            disabled={enviando}
            onClick={confirmar}
            data-testid="pular-etapa-confirmar"
          >
            {enviando ? <Loader2 size={16} className="animate-spin" aria-hidden /> : null}
            {enviando ? t("activities.gravando", "Gravando…") : t("activities.pularEtapa", "Pular etapa")}
          </button>
        </>
      }
    >
      <label className="b1-janela__rotulo">
        {t("activities.motivoObrigatorio", "Motivo (obrigatório)")}
        <textarea
          className="b1-janela__ctl uppercase"
          value={motivo}
          maxLength={2000}
          onChange={(e) => setMotivo(e.target.value)}
          aria-label={t("activities.motivoDoPulo", "Motivo do pulo")}
          data-testid="pular-etapa-motivo"
          disabled={enviando}
        />
      </label>
      {tentou && semMotivo ? (
        <p className="text-[12px] text-[var(--ds-erro)]" role="alert" data-testid="pular-etapa-motivo-erro">
          {t("activities.informeOMotivoDoPulo", "Informe o motivo do pulo.")}
        </p>
      ) : null}
      <ErroDoServidor erro={erro} testId="pular-etapa-erro" />
    </B1Janela>
  );
}

/** Texto do lançamento na confirmação de exclusão ("10/01/2027 · 20 ha"). @param {any} apontamento @param {any} etapa */
export const resumoDoApontamento = (apontamento, etapa) =>
  [formatarData(apontamento?.data), formatarQuantidade(apontamento?.quantidade, apontamento?.medido_em ?? etapa?.medido_em)]
    .filter(Boolean)
    .join(" · ");
