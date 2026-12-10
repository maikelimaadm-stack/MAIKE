import React, { useEffect, useLayoutEffect, useState } from "react";
import { Loader2, Plus, Trash2 } from "lucide-react";
import B1Select from "@/components/cadastro/base1/B1Select";
import B1Janela from "@/components/cadastro/base1/B1Janela";
import B1Field, { B1_FIELD_CTL_CLS, DENSIDADE_BASE1 } from "@/components/cadastro/base1/B1Field";
import LancField from "@/components/cadastro/base1/LancField";
import { LancLoteDialogo, LancLoteForm, LancLoteRodape, LL_CTL, useLancLoteDialogo } from "@/components/lotes/LancamentoLoteUi";
import { CardData } from "@/components/lotes/LancLotePadrao";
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
import { avisoDoHorimetro, avisosDeEstoque, montarRepeticao, quantidadeDoInsumo } from "@/domain/atividades/lancarAtividadeLogica";
import { listarSaldoEstoque } from "@/services/estoqueConsultaService";

export const FORMULARIO_LANCAR_ETAPA_ID = "formulario-lancar-etapa";

const BOTAO = `tb-btn ${BOTAO_TOQUE}`;
const CTL_NUMERO = `${B1_FIELD_CTL_CLS} text-center tabular-nums`;

/** Número → texto pt-BR do campo ("12,5"); sem número, "". @param {unknown} valor */
const textoDoNumero = (valor) => {
  if (valor === null || valor === undefined || valor === "") return "";
  const n = Number(valor);
  return Number.isFinite(n) ? String(n).replace(".", ",") : "";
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
const textoDaQuantidade = (n) => (Number.isFinite(n) && n > 0 ? String(Math.round(n * 10000) / 10000).replace(".", ",") : "");

/**
 * ATIVIDADES-E1 — as linhas de produto do formulário. Ao editar, as gravadas; ao lançar, as previstas na etapa, com a
 * quantidade = dose × ha lançados (em outra unidade de medida, vazia) até a pessoa mexer nela.
 * @param {any} etapa @param {any} apontamento @param {any[]} depositos
 */
const linhasIniciais = (etapa, apontamento, depositos) => {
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
  const unico = depositos.length === 1 ? String(depositos[0].id) : "";
  return (Array.isArray(etapa?.produtos_previstos) ? etapa.produtos_previstos : []).map((p) => ({
    chave: novaChaveLinha(),
    produto_id: p.produto_id,
    produto_nome: p.produto_nome || "",
    local_estoque_id: unico,
    unidade: p.unidade || "KG",
    quantidade: "",
    dose: Number(p.dose_por_ha),
    manual: false,
  }));
};

/** Texto que compara duas listas de linhas (produto, depósito, unidade e quantidade). @param {any[]} linhas */
const assinaturaDasLinhas = (linhas) =>
  JSON.stringify(linhas.map((l) => [l.produto_id, l.local_estoque_id, l.unidade, parseDecimalPtBR(l.quantidade)]));

/** "Etapa 2 · CALAGEM". @param {any} etapa */
// ATIVIDADES-G1: o lançamento avulso não tem etapa (sem ordem): mostra só o tipo.
const nomeDaEtapa = (etapa) =>
  etapa?.ordem === null || etapa?.ordem === undefined
    ? etapa?.tipo_atividade_nome || "Sem planejamento"
    : [`Etapa ${etapa.ordem}`.trim(), etapa?.tipo_atividade_nome].filter(Boolean).join(" · ");

/** Chave de React para uma linha copiada (a lista muda de tamanho). @param {string} prefixo @param {number} k */
const chaveCopiada = (prefixo, k) => `${prefixo}-${Date.now()}-${k}`;

/**
 * Publica o cabeçalho do lançamento no diálogo do lote (título e sub, como o "Detalhes" do lote, D-PROD-218).
 * @param {{ titulo: string, sub: string }} props
 */
function CabecalhoDoLancamento({ titulo, sub }) {
  const ctx = useLancLoteDialogo();
  const setCabecalho = ctx?.setCabecalho;
  useLayoutEffect(() => {
    if (!setCabecalho) return undefined;
    setCabecalho({ titulo, sub });
    return () => setCabecalho(null);
  }, [setCabecalho, titulo, sub]);
  return null;
}

/** A recusa do servidor, como ele disse (diz a etapa e quanto falta). @param {{ erro?: string|null, testId: string }} props */
function ErroDoServidor({ erro, testId }) {
  if (!erro) return null;
  return (
    <p role="alert" className="mt-2 text-[13px] text-red-800" data-testid={testId}>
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
 *   avulsa?: boolean, empresaId?: string|null, ultimoLancamento?: any, buscarSaldo?: (filtros: Record<string, any>) => Promise<any>,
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
  avulsa = false,
  empresaId = null,
  ultimoLancamento = null,
  // ATIVIDADES-G1: o saldo do par insumo × depósito, pelo serviço de consulta do estoque (só leitura).
  buscarSaldo = (filtros) =>
    listarSaldoEstoque(filtros.empresa_id, { produtoId: filtros.produto_id, localId: filtros.local_estoque_id, somenteComSaldo: false }),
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
  // ATIVIDADES-G1: avisos de estoque (travam o envio até a pessoa conferir).
  const [avisosEstoque, setAvisosEstoque] = useState(/** @type {string[]} */ ([]));
  const comProdutos = etapa?.pede_produto === true || (editando && (apontamento.produtos || []).length > 0);
  const [linhasIniciaisFixas] = useState(() => linhasIniciais(etapa, apontamento, depositos));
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
  // Um depósito só: ele vem escolhido nas linhas sem depósito (as opções podem chegar depois da janela abrir).
  const depositoUnico = depositos.length === 1 ? String(depositos[0].id) : "";
  useEffect(() => {
    if (depositoUnico) setLinhas((lista) => lista.map((l) => (l.local_estoque_id ? l : { ...l, local_estoque_id: depositoUnico })));
  }, [depositoUnico]);

  const numero = parseDecimalPtBR(quantidade);
  /** A quantidade da linha: a digitada ou, até a pessoa mexer, dose × ha. @param {any} l */
  // ATIVIDADES-G1: a quantidade prevista = dose/ha × a base: os ha lançados (em hectare) ou a área trabalhada (outra unidade).
  const baseDoInsumo = emHa ? numero : Number(processo?.area_trabalhada_ha ?? NaN);
  const quantidadeDaLinha = (l) => {
    if (l.manual) return l.quantidade;
    const previsto = quantidadeDoInsumo(l.dose, baseDoInsumo);
    return previsto === null ? l.quantidade : textoDaQuantidade(previsto);
  };
  /** @param {number} k @param {Record<string, any>} patch */
  const mudarLinha = (k, patch) => {
    setInvalidos((p) => p.filter((c) => !c.startsWith(`produtos.${k}`)));
    setLinhas((lista) => lista.map((l, j) => (j === k ? { ...l, ...patch } : l)));
  };
  const terminouAutomatico = emHa && temFalta && numero !== null && numero >= falta - 1e-9;
  const terminou = terminouManual ? terminouEscolhido : terminouAutomatico;

  /** ATIVIDADES-G1 — o saldo de cada par insumo × depósito (sem permissão ou sem rede, não entra: o servidor confere). */
  const saldosDosInsumos = async (linhasEstoque) => {
    const mapa = new Map();
    if (!empresaId) return mapa;
    const pares = [...new Map(linhasEstoque.map((l) => [`${l.produto_id}|${l.local_estoque_id}`, l])).values()];
    await Promise.all(
      pares.map(async (l) => {
        try {
          const resposta = await buscarSaldo({ empresa_id: String(empresaId), produto_id: l.produto_id, local_estoque_id: l.local_estoque_id, somente_com_saldo: false });
          mapa.set(`${l.produto_id}|${l.local_estoque_id}`, (resposta?.items ?? []).reduce((soma, i) => soma + Number(i.quantidade ?? 0), 0));
        } catch {
          // Sem o saldo: não avisa. O servidor confere e recusa ao gravar.
        }
      })
    );
    return mapa;
  };

  const confirmar = async () => {
    if (enviando) return;
    setAvisosEstoque([]);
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
    // ATIVIDADES-G1: estoque insuficiente aparece ANTES de salvar (o motor recusaria do mesmo jeito).
    const linhasEstoque = finais.flatMap((l) => {
      const p = produtosPorId.get(String(l.produto_id));
      const q = parseDecimalPtBR(l.quantidade);
      if (!p || q === null || String(l.unidade || "").toUpperCase() !== String(p.unidade_estoque || "").toUpperCase()) return [];
      const deposito = depositos.find((d) => String(d.id) === String(l.local_estoque_id));
      return [{ produto_id: String(l.produto_id), produto_nome: p.nome, local_estoque_id: String(l.local_estoque_id), local_nome: deposito?.nome ?? "", quantidade_estoque: q }];
    });
    if (linhasEstoque.length) {
      const avisos = avisosDeEstoque(linhasEstoque, await saldosDosInsumos(linhasEstoque));
      if (avisos.length) {
        setAvisosEstoque(avisos);
        return;
      }
    }
    /** @type {Record<string, any>} */
    const dados = {
      data,
      quantidade: /** @type {number} */ (numero),
      // ATIVIDADES-G1: o avulso não tem etapa, então nunca "termina" uma.
      concluiu_etapa: avulsa ? false : terminou,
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

  // ATIVIDADES-G1 — aviso do horímetro (não trava): leitura final que não passa da inicial, ou uso acima de 24 h por dia.
  const avisosHorimetro = maquinas.flatMap((m) => {
    const info = leituras.get(String(m.bem_id));
    const conta = contaDaMaquina(m, info);
    const aviso = avisoDoHorimetro({ inicial: conta.inicial, final: conta.final, dataAnterior: info?.info?.leitura_inicial?.data ?? null, data });
    return aviso ? [`${m.bem_nome || "Máquina"}: ${aviso}`] : [];
  });

  // ATIVIDADES-G1 — "Repetir último lançamento": máquina, implemento, funcionários e insumos (a dose por ha vem do último).
  const repetirUltimo = () => {
    if (!ultimoLancamento || enviando) return;
    const copia = montarRepeticao(ultimoLancamento);
    setData(processo?.hoje || hojeNoFuso(null) || "");
    setLinhas(copia.produtos.map((p, k) => ({ ...p, chave: chaveCopiada("rep-produto", k) })));
    setMaquinas(copia.maquinas.map((m, k) => ({ ...m, chave: chaveCopiada("rep-maquina", k) })));
    setPessoas(copia.mao_de_obra.map((p, k) => ({ ...p, chave: chaveCopiada("rep-pessoa", k) })));
    setInvalidos([]);
    setAvisosEstoque([]);
  };

  const tituloDoLancamento = editando ? "Editar lançamento" : "Lançar";
  const subtituloDoLancamento = [processo?.area_nome || "—", nomeDaEtapa(etapa), !editando && temFalta ? `falta ${formatarQuantidade(falta, "HA")}` : null]
    .filter(Boolean)
    .join(" · ");
  const rotuloQuantidade = unidade ? `Quanto fez (${unidade})` : "Quanto fez";

  // Mesmo contêiner do lançamento de lote (LancLoteDialogo): cartões de data e de quantidade, rodapé com ✓ no topo.
  return (
    <LancLoteDialogo open={aberto} onOpenChange={(v) => !v && !enviando && onFechar()} titulo={tituloDoLancamento}>
      <CabecalhoDoLancamento titulo={tituloDoLancamento} sub={subtituloDoLancamento} />
      <LancLoteForm
        onSubmit={(e) => {
          e.preventDefault();
          confirmar();
        }}
        data-testid="dialogo-lancar-etapa"
      >
        {!editando && ultimoLancamento ? (
          <section className="mk-mv__card">
            <button type="button" className={BOTAO} onClick={repetirUltimo} disabled={enviando} data-testid="lancar-etapa-repetir">
              Repetir último lançamento
            </button>
            <p className="mt-1 text-[12px] text-[var(--mg-text-2,#475569)]">Copia máquina, funcionários e insumos do último. A data é hoje; a leitura você digita.</p>
          </section>
        ) : null}
        <CardData
          rotulo="Data"
          testId="lancar-etapa-data"
          value={data}
          onChange={(v) => {
            setInvalidos((p) => p.filter((c) => c !== "data"));
            setData(v);
          }}
        >
          {invalidos.includes("data") ? <p role="alert" className="mt-1 text-[12px] text-[var(--ds-erro)]">Informe a data</p> : null}
        </CardData>
        <section className="mk-mv__card" data-testid="lancar-etapa-quantidade-cartao">
          <LancField label={rotuloQuantidade} required error={invalidos.includes("quantidade")}>
            <input
              type="text"
              inputMode="decimal"
              value={quantidade}
              onChange={(e) => {
                setInvalidos((p) => p.filter((c) => c !== "quantidade"));
                setQuantidade(e.target.value.replace(/[^\d.,]/g, ""));
              }}
              className={`${LL_CTL} text-center tabular-nums`}
              disabled={enviando}
              autoComplete="off"
              aria-label={rotuloQuantidade}
              data-testid="lancar-etapa-quantidade"
            />
          </LancField>
          {invalidos.includes("quantidade") ? <p role="alert" className="mt-1 text-[12px] text-[var(--ds-erro)]">Maior que zero</p> : null}
          {avulsa ? null : (
            <label className="mk-simnao mt-2 flex min-h-[40px] min-w-0 items-center gap-2 text-[13px] max-lg:min-h-[44px]">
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
              <span className="min-w-0">Terminou a etapa?</span>
            </label>
          )}
        </section>
        <div className="b1 mg-b1-form-grid w-full min-w-0" data-densidade={DENSIDADE_BASE1}>
        {comProdutos ? (
          <section className="col-span-12 min-w-0" aria-label="Produtos gastos" data-testid="lancar-etapa-produtos">
            <p className="mb-1 text-[12px] font-semibold uppercase text-[var(--mg-text-2,#475569)]">Produtos gastos</p>
            <p className="mb-2 text-[12px] text-[var(--mg-text-2,#475569)]">Cada produto sai do estoque ao gravar.</p>
            {linhas.length === 0 ? (
              <p className="text-[12px] text-[var(--mg-text-2,#475569)]">Nenhum produto.</p>
            ) : (
              <div className="space-y-2">
                {linhas.map((l, k) => {
                  const opcao = produtosPorId.get(String(l.produto_id));
                  const unidadeLinha = l.unidade || opcao?.unidade_estoque || "KG";
                  const opcoesProduto = produtosDaFazenda.map((p) => ({ value: String(p.id), label: String(p.nome || "").toUpperCase() }));
                  if (l.produto_id && !opcao) opcoesProduto.unshift({ value: String(l.produto_id), label: String(l.produto_nome || "PRODUTO").toUpperCase() });
                  return (
                    <div key={l.chave} className="grid grid-cols-12 items-start gap-2 rounded-lg border border-[var(--mg-divider,#cbd5e1)] p-2" data-testid={`lancar-etapa-produto-${k}`}>
                      <B1Field label="Produto" required span={12} hasValue={Boolean(l.produto_id)} disabled={enviando} error={invalidos.includes(`produtos.${k}.produto`) ? "Escolha o produto" : undefined}>
                        <B1Select
                          value={l.produto_id}
                          onChange={(e) => {
                            const p = produtosPorId.get(e.target.value);
                            mudarLinha(k, { produto_id: e.target.value, produto_nome: p?.nome || "", unidade: p?.unidade_estoque || "KG", dose: null, manual: true });
                          }}
                          className={B1_FIELD_CTL_CLS}
                          aria-label={`Produto ${k + 1}`}
                          pesquisa="sempre"
                          maiusculas
                          disabled={enviando}
                        >
                          <option value="">SELECIONE</option>
                          {opcoesProduto.map((o) => (
                            <option key={o.value} value={o.value}>
                              {o.label}
                            </option>
                          ))}
                        </B1Select>
                      </B1Field>
                      <B1Field label="Depósito" required span={6} hasValue={Boolean(l.local_estoque_id)} disabled={enviando} error={invalidos.includes(`produtos.${k}.deposito`) ? "Escolha o depósito" : undefined}>
                        <B1Select
                          value={l.local_estoque_id}
                          onChange={(e) => mudarLinha(k, { local_estoque_id: e.target.value })}
                          className={B1_FIELD_CTL_CLS}
                          aria-label={`Depósito do produto ${k + 1}`}
                          disabled={enviando}
                        >
                          <option value="">SELECIONE</option>
                          {depositos.map((d) => (
                            <option key={d.id} value={String(d.id)}>
                              {String(d.nome || "").toUpperCase()}
                            </option>
                          ))}
                        </B1Select>
                      </B1Field>
                      <B1Field label={`Quantidade (${unidadeLinha})`} required span={5} hasValue={Boolean(quantidadeDaLinha(l))} disabled={enviando} error={invalidos.includes(`produtos.${k}.quantidade`) ? "Maior que zero" : undefined}>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={quantidadeDaLinha(l)}
                          onChange={(e) => mudarLinha(k, { quantidade: e.target.value.replace(/[^\d,]/g, ""), manual: true })}
                          className={CTL_NUMERO}
                          disabled={enviando}
                          autoComplete="off"
                          aria-label={`Quantidade do produto ${k + 1} (${unidadeLinha})`}
                          data-testid={`lancar-etapa-produto-${k}-quantidade`}
                        />
                      </B1Field>
                      <div className="col-span-1 flex items-end justify-end pt-5">
                        <button
                          type="button"
                          className="ds-botao ds-botao--icone ds-botao--perigo inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-red-200 text-red-700 hover:bg-red-50 max-lg:h-11 max-lg:w-11"
                          aria-label={`Tirar o produto ${k + 1}`}
                          title="Tirar produto"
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
              <button
                type="button"
                className={`${BOTAO} mt-2`}
                disabled={enviando || linhas.length >= 20}
                onClick={() =>
                  setLinhas((lista) => [
                    ...lista,
                    { chave: novaChaveLinha(), produto_id: "", produto_nome: "", local_estoque_id: depositos.length === 1 ? String(depositos[0].id) : "", unidade: "KG", quantidade: "", dose: null, manual: true },
                  ])
                }
                data-testid="lancar-etapa-produto-incluir"
              >
                <Plus size={16} aria-hidden /> Pôr produto
              </button>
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
        {avisosHorimetro.length ? (
          <ul className="col-span-12 space-y-1 rounded-lg border border-amber-300 bg-amber-50 p-2 text-[12px] text-amber-900" role="status" data-testid="lancar-etapa-avisos-horimetro">
            {avisosHorimetro.map((texto) => (
              <li key={texto}>{texto}</li>
            ))}
          </ul>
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
        <B1Field label="Observação" span={12} hasValue={Boolean(observacao.trim())} disabled={enviando}>
          <textarea
            value={observacao}
            onChange={(e) => setObservacao(e.target.value.toUpperCase())}
            maxLength={2000}
            rows={2}
            className={`${B1_FIELD_CTL_CLS} uppercase min-h-[3rem] resize-y`}
            disabled={enviando}
            aria-label="Observação"
            data-testid="lancar-etapa-observacao"
          />
        </B1Field>
        </div>
        <LancLoteRodape onCancelar={onFechar} cancelarDesabilitado={enviando} textoAcao={editando ? "Gravar" : "Lançar"} textoEnviando="Gravando…" enviando={enviando} />
      </LancLoteForm>
      {avisosEstoque.length ? (
        <ul className="mt-2 space-y-1 rounded-lg border border-red-300 bg-red-50 p-2 text-[13px] text-red-800" role="alert" data-testid="lancar-etapa-avisos-estoque">
          {avisosEstoque.map((texto) => (
            <li key={texto}>{texto} Não foi gravado: ajuste a quantidade ou o depósito.</li>
          ))}
        </ul>
      ) : null}
      <ErroDoServidor erro={erro} testId="lancar-etapa-erro" />
    </LancLoteDialogo>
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
      titulo="Pular etapa"
      descricao={
        <>
          {nomeDaEtapa(etapa)} · {processo?.area_nome || "—"}. A etapa pulada não conta como feita; dá para desfazer o pulo
          depois.
        </>
      }
      testId="dialogo-pular-etapa"
      rodape={
        <>
          <button type="button" className={BOTAO} onClick={onFechar} disabled={enviando}>
            Voltar
          </button>
          <button
            type="button"
            className={`${BOTAO} tb-btn-green`}
            disabled={enviando}
            onClick={confirmar}
            data-testid="pular-etapa-confirmar"
          >
            {enviando ? <Loader2 size={16} className="animate-spin" aria-hidden /> : null}
            {enviando ? "Gravando…" : "Pular etapa"}
          </button>
        </>
      }
    >
      <label className="b1-janela__rotulo">
        Motivo (obrigatório)
        <textarea
          className="b1-janela__ctl uppercase"
          value={motivo}
          maxLength={2000}
          onChange={(e) => setMotivo(e.target.value)}
          aria-label="Motivo do pulo"
          data-testid="pular-etapa-motivo"
          disabled={enviando}
        />
      </label>
      {tentou && semMotivo ? (
        <p className="text-[12px] text-red-700" role="alert" data-testid="pular-etapa-motivo-erro">
          Informe o motivo do pulo.
        </p>
      ) : null}
      <ErroDoServidor erro={erro} testId="pular-etapa-erro" />
    </B1Janela>
  );
}

/**
 * ATIVIDADES-D — confirmação simples (reabrir a etapa, desfazer o pulo, excluir um lançamento).
 * @param {{
 *   aberto: boolean, titulo: string, texto: React.ReactNode, rotuloConfirmar: string, perigo?: boolean,
 *   enviando?: boolean, erro?: string|null, onFechar: () => void, onConfirmar: () => void,
 * }} props
 */
export function DialogoConfirmarEtapa({
  aberto,
  titulo,
  texto,
  rotuloConfirmar,
  perigo = false,
  enviando = false,
  erro = null,
  onFechar,
  onConfirmar,
}) {
  return (
    <B1Janela
      aberto={aberto}
      onFechar={onFechar}
      podeFechar={!enviando}
      titulo={titulo}
      descricao={texto}
      testId="dialogo-confirmar-etapa"
      rodape={
        <>
          <button type="button" className={BOTAO} onClick={onFechar} disabled={enviando}>
            Voltar
          </button>
          <button
            type="button"
            className={`${BOTAO} ${perigo ? "tb-btn-red" : "tb-btn-green"}`}
            disabled={enviando}
            onClick={onConfirmar}
            data-testid="confirmar-etapa-confirmar"
          >
            {enviando ? <Loader2 size={16} className="animate-spin" aria-hidden /> : null}
            {enviando ? "Gravando…" : rotuloConfirmar}
          </button>
        </>
      }
    >
      <ErroDoServidor erro={erro} testId="confirmar-etapa-erro" />
    </B1Janela>
  );
}

/** Texto do lançamento na confirmação de exclusão ("10/01/2027 · 20 ha"). @param {any} apontamento @param {any} etapa */
export const resumoDoApontamento = (apontamento, etapa) =>
  [formatarData(apontamento?.data), formatarQuantidade(apontamento?.quantidade, apontamento?.medido_em ?? etapa?.medido_em)]
    .filter(Boolean)
    .join(" · ");
