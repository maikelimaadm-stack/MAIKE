import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import "@/styles/lancar-atividade.css";
import ToggleSwitch from "@/components/common/ToggleSwitch";
import { LancLoteAdicionar, LancLoteAviso, LancLoteDialogo, LancLoteForm, LancLoteRodape, useLancLoteDialogo } from "@/components/lotes/LancamentoLoteUi";
import { CardData, CardObservacoes, Cartao, Nota } from "@/components/lotes/LancLotePadrao";
import { getApiErrorMessage } from "@/apis/_core/ApiError";
import { parseDecimalPtBR } from "@/domain/numeroPtBR";
import { ehDiaValido, hojeNoFuso } from "@/lib/diaCivil";
import { montarRepeticao } from "@/domain/atividades/lancarAtividadeLogica";
import { unidadeDeEstoqueDoProduto } from "@/lib/unidadeLancamentoRegras";
import { lerLeituraDaMaquina } from "@/services/tarefaCadastroService";
import {
  MAO_DE_OBRA_MAX,
  MAQUINAS_MAX,
  assinaturaDaMaoDeObra,
  assinaturaDasMaquinas,
  contaDaMaquina,
  faltandoNaMaquina,
  faltandoNaPessoa,
  maoDeObraInicial,
  maquinasIniciais,
  useLeiturasDasMaquinas,
} from "@/components/processos-area/SecoesRecursos";
import { RAIZ_ATIVIDADES } from "@/components/lancar-atividade/useLancarAtividadeDados";
import { useSaldosDoProduto } from "@/components/lancar-atividade/useEstoqueDaAtividade";
import { TelaMaquina, TelaPessoa, TelaProduto, CampoNumero, TotalTravado } from "@/components/lancar-atividade/TelasDosItens";
import {
  contaDosLotes,
  depositoPadrao,
  depositosDoProduto,
  emEstoque,
  lotesDeEnvio,
  nomeDaEtapa,
  numeroBr,
  numeroNoCampo,
  q4,
  quantidadeDaLinha,
  subDoProduto,
} from "@/components/lancar-atividade/regrasDaTela";

/**
 * D-PROD-533 — "Lançar atividade" no desenho aprovado: tela cheia (no computador, diálogo), com o cartão fixo do
 * serviço (a etapa do planejamento ou o tipo da Nova atividade, travados), a Data no campo de calendário (no iPhone,
 * o do sistema), a Área feita (opcional) "de 🔒" com "Usar o que falta", "Terminou a etapa" (só do planejamento) e Produtos,
 * Máquinas e Mão de obra em linhas curtas numeradas; cada item abre a sua tela cheia por cima (‹ volta). Sem resumo
 * no rodapé: o ✓ do cabeçalho lança. Grava pela mesma mutação da tela Atividades (`useLancarAtividadeDados`).
 *
 * Lote: no automático o servidor tira pelo vencimento (a tela não manda `lotes`); escolhido, a linha leva `lotes`.
 */

/**
 * Escolher o lote à mão ("Escolher lote"): a linha leva `lotes` (`[{ estoque_lote_nota_id, quantidade }]`, na unidade
 * de estoque) ao servidor, que tira exatamente desses lotes (D-PROD-531: a soma tem de fechar com a quantidade; o
 * vencido entra sem confirmação). No automático nada vai e o servidor tira pelo vencimento.
 */
export const ESCOLHA_DE_LOTE = true;

/** O campo do rascunho → as marcas de erro que ele limpa. @type {Record<string, string[]>} */
const CAMPO_DO_ERRO = {
  produto_id: ["produto"],
  local_estoque_id: ["deposito", "lote"],
  quantidade: ["quantidade", "lote"],
  lotes: ["lote"],
  bem_id: ["bem"],
  leitura_inicial: ["inicial"],
  leitura_final: ["final"],
  confirmar_salto: ["salto"],
  parceiro_id: ["pessoa"],
};

let contador = 0;
const novaChave = (/** @type {string} */ prefixo) => {
  contador += 1;
  return `${prefixo}-${contador}`;
};

const novaOperationId = () =>
  `atividade-${typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`}`;

/** @param {string} lista */
const itemVazio = (lista) =>
  lista === "produtos"
    ? { chave: novaChave("produto"), produto_id: "", produto_nome: "", local_estoque_id: "", local_nome: "", unidade: "", quantidade: "", dose: null, manual: true, lotes: null }
    : lista === "maquinas"
      ? { chave: novaChave("maquina"), bem_id: "", bem_nome: "", implemento_bem_id: "", implemento_nome: "", leitura_inicial: "", leitura_final: "", confirmar_salto: false }
      : { chave: novaChave("pessoa"), parceiro_id: "", parceiro_nome: "", unidade: "HORA", quantidade: "" };

/** As linhas de produto ao abrir: as gravadas (editar) ou as previstas na etapa (dose × ha). @param {any} lancamento */
const produtosIniciais = (lancamento) => {
  const a = lancamento?.apontamento;
  if (lancamento?.tipo === "editar") {
    return (Array.isArray(a?.produtos) ? a.produtos : []).map((/** @type {any} */ l) => ({
      chave: novaChave("produto"),
      produto_id: String(l.produto_id),
      produto_nome: l.produto_nome || "",
      local_estoque_id: l.local_estoque_id ? String(l.local_estoque_id) : "",
      local_nome: l.local_nome || "",
      unidade: l.unidade || l.unidade_estoque || "",
      quantidade: numeroNoCampo(l.quantidade),
      quantidade_estoque: Number(l.quantidade_estoque ?? l.quantidade) || 0,
      dose: null,
      manual: true,
      lotes: null,
    }));
  }
  return (Array.isArray(lancamento?.etapa?.produtos_previstos) ? lancamento.etapa.produtos_previstos : []).map((/** @type {any} */ p) => ({
    chave: novaChave("produto"),
    produto_id: String(p.produto_id),
    produto_nome: p.produto_nome || "",
    local_estoque_id: "",
    local_nome: "",
    unidade: "",
    quantidade: "",
    dose: Number(p.dose_por_ha) > 0 ? Number(p.dose_por_ha) : null,
    manual: !(Number(p.dose_por_ha) > 0),
    lotes: null,
  }));
};

/** Texto que compara listas de produto (o que vai ao servidor). @param {any[]} linhas @param {number|null} ha @param {Map<string, any>} porId */
const assinaturaDosProdutos = (linhas, ha, porId) =>
  JSON.stringify(linhas.map((l) => [l.produto_id, l.local_estoque_id, l.unidade, parseDecimalPtBR(quantidadeDaLinha(l, porId.get(String(l.produto_id)), ha)), l.lotes ?? null]));

/**
 * @param {{ lancamento: any, dados: ReturnType<typeof import("./useLancarAtividadeDados").useLancarAtividadeDados>, fazenda: string, onFechar: () => void }} props
 *   `lancamento`: o que `montarLancamento` devolve (do planejamento, sem planejamento ou editar).
 */
export default function TelaLancarAtividade({ lancamento, dados, fazenda, onFechar }) {
  const editando = lancamento?.tipo === "editar";
  return (
    <LancLoteDialogo open={Boolean(lancamento)} onOpenChange={(v) => (v ? null : onFechar())} titulo={editando ? "Editar lançamento" : "Lançar atividade"} telaCheia largo>
      {lancamento ? <CorpoDoLancamento key={lancamento.chave} lancamento={lancamento} dados={dados} fazenda={fazenda} onFechar={onFechar} /> : null}
    </LancLoteDialogo>
  );
}

/** @param {{ lancamento: any, dados: any, fazenda: string, onFechar: () => void }} props */
function CorpoDoLancamento({ lancamento, dados, fazenda, onFechar }) {
  const dialogo = useLancLoteDialogo();
  const queryClient = useQueryClient();
  const editando = lancamento.tipo === "editar";
  const planejado = lancamento.origem === "planejamento";
  const etapa = lancamento.etapa ?? null;
  const processo = lancamento.processo ?? null;
  const apontamento = lancamento.apontamento ?? null;
  const areaId = String(planejado ? processo?.area_id ?? "" : lancamento.areaId ?? apontamento?.area_id ?? "");
  const area = (dados.areas ?? []).find((/** @type {any} */ a) => String(a.id) === areaId) || null;
  const nomeDoPasto = area?.nome || processo?.area_nome || apontamento?.area_nome || "";
  const tamanhoHa = Number(area?.tamanho_hectares) > 0 ? Number(area.tamanho_hectares) : null;
  const medidoEm = apontamento?.medido_em ?? etapa?.medido_em ?? "HA";
  const emHa = medidoEm === "HA";
  const falta = planejado && !editando && emHa && Number(etapa?.falta_ha) > 0 ? Number(etapa.falta_ha) : null;
  const feitos = planejado ? (etapa?.apontamentos ?? []).reduce((/** @type {number} */ t, /** @type {any} */ a) => t + (Number(a.quantidade) || 0), 0) : 0;
  const tipoNome = String(etapa?.tipo_atividade_nome || lancamento.tipoNome || "Atividade").toUpperCase();

  const [data, setData] = useState(() => (editando ? apontamento?.data : processo?.hoje || hojeNoFuso(null)) || "");
  const [quantidade, setQuantidade] = useState(() => (editando ? numeroNoCampo(apontamento?.quantidade) : falta ? numeroNoCampo(falta) : ""));
  const [terminouManual, setTerminouManual] = useState(/** @type {boolean|null} */ (editando ? apontamento?.concluiu_etapa === true : null));
  const [observacao, setObservacao] = useState(() => (editando ? apontamento?.observacao || "" : ""));
  const [produtosFixos] = useState(() => produtosIniciais(lancamento));
  const [produtos, setProdutos] = useState(produtosFixos);
  const [maquinasFixas] = useState(() => maquinasIniciais(apontamento));
  const [maquinas, setMaquinas] = useState(maquinasFixas);
  const [pessoasFixas] = useState(() => maoDeObraInicial(apontamento));
  const [pessoas, setPessoas] = useState(pessoasFixas);
  const [invalidos, setInvalidos] = useState(/** @type {string[]} */ ([]));
  const [erro, setErro] = useState(/** @type {string|null} */ (null));
  const [operationId] = useState(novaOperationId);
  /** @type {[null | { lista: "produtos"|"maquinas"|"mao_de_obra", indice: number|null, rascunho: any, erros: string[], aviso: string|null }, Function]} */
  const [tela, setTela] = useState(/** @type {any} */ (null));

  const produtosPorId = useMemo(() => new Map((dados.produtos ?? []).map((/** @type {any} */ p) => [String(p.id), p])), [dados.produtos]);
  const ha = emHa ? parseDecimalPtBR(quantidade) : null;
  const numero = parseDecimalPtBR(quantidade);
  const terminouAuto = falta !== null && numero !== null && numero >= falta - 1e-9;
  const terminou = terminouManual ?? terminouAuto;

  // As doses previstas da etapa (para a conta dose × ha quando o produto é escolhido de novo).
  const doses = useMemo(
    () => new Map((Array.isArray(etapa?.produtos_previstos) ? etapa.produtos_previstos : []).filter((/** @type {any} */ p) => Number(p.dose_por_ha) > 0).map((/** @type {any} */ p) => [String(p.produto_id), Number(p.dose_por_ha)])),
    [etapa],
  );
  // Ao editar, o saldo já tem a saída deste lançamento: ela volta para a conta da barra.
  const devolve = useMemo(() => {
    /** @type {Map<string, number>} */
    const m = new Map();
    for (const l of produtosFixos) if (editando) m.set(`${l.produto_id}|${l.local_estoque_id}`, q4((m.get(`${l.produto_id}|${l.local_estoque_id}`) ?? 0) + (l.quantidade_estoque || 0)));
    return m;
  }, [produtosFixos, editando]);
  /** O que as outras linhas deste lançamento já tiram do mesmo produto × depósito. @param {number|null} fora */
  const usosDasOutras = (fora) => {
    /** @type {Map<string, number>} */
    const m = new Map();
    produtos.forEach((l, k) => {
      if (k === fora) return;
      const p = produtosPorId.get(String(l.produto_id));
      const est = emEstoque(quantidadeDaLinha(l, p, ha), p, l.unidade || (p ? unidadeDeEstoqueDoProduto(p) : ""));
      if (est) m.set(`${l.produto_id}|${l.local_estoque_id}`, q4((m.get(`${l.produto_id}|${l.local_estoque_id}`) ?? 0) + est));
    });
    return m;
  };

  const bemIds = [...maquinas.map((m) => String(m.bem_id || "")), tela?.lista === "maquinas" ? String(tela.rascunho.bem_id || "") : ""];
  const leituras = useLeiturasDasMaquinas({ bemIds, data, apontamentoId: editando ? apontamento?.id ?? null : null, lerLeitura: lerLeituraDaMaquina });

  // O cabeçalho: no formulário, o título e o pasto; na tela do item, "Adicionar/Editar …" com ‹ Voltar.
  const setCabecalho = dialogo?.setCabecalho;
  const voltar = useCallback(() => setTela(null), []);
  const nomeDaLista = tela?.lista === "produtos" ? "produto" : tela?.lista === "maquinas" ? "máquina" : "pessoa";
  const tituloItem = tela ? `${tela.indice === null ? "Adicionar" : "Editar"} ${nomeDaLista}` : "";
  useEffect(() => {
    if (!setCabecalho) return undefined;
    setCabecalho(tela ? { titulo: tituloItem, sub: `${tipoNome} · ${nomeDoPasto}`, voltar } : { titulo: editando ? "Editar lançamento" : "Lançar atividade", sub: nomeDoPasto });
    return undefined;
  }, [setCabecalho, tela, tituloItem, tipoNome, nomeDoPasto, editando, voltar]);
  useEffect(() => () => setCabecalho?.(null), [setCabecalho]);

  /** @param {"produtos"|"maquinas"|"mao_de_obra"} lista @param {number|null} indice */
  const abrirItem = (lista, indice) => {
    const atual = indice === null ? itemVazio(lista) : { ...(lista === "produtos" ? produtos : lista === "maquinas" ? maquinas : pessoas)[indice] };
    setTela({ lista, indice, rascunho: atual, erros: [], aviso: null });
  };
  const mudarRascunho = useCallback(
    (/** @type {Record<string, any>} */ patch) =>
      setTela((/** @type {any} */ t) => {
        if (!t) return t;
        // Mexeu no campo: some a marca dele (e a do lote, que depende da quantidade).
        const limpos = new Set(Object.keys(patch).flatMap((k) => CAMPO_DO_ERRO[k] ?? [k]));
        return { ...t, rascunho: { ...t.rascunho, ...patch }, erros: t.erros.filter((/** @type {string} */ c) => !limpos.has(c)) };
      }),
    [],
  );

  /** Os campos que faltam no item da tela. @param {any} t */
  const faltandoNoItem = (t) => {
    const r = t.rascunho;
    if (t.lista === "produtos") {
      const p = produtosPorId.get(String(r.produto_id));
      const f = [];
      if (!r.produto_id) f.push("produto");
      if (!r.local_estoque_id) f.push("deposito");
      const texto = quantidadeDaLinha(r, p, ha);
      const q = parseDecimalPtBR(texto);
      if (q === null || q <= 0) f.push("quantidade");
      if (Array.isArray(r.lotes) && p?.controla_lote) {
        const lotes = queryClient.getQueryData([RAIZ_ATIVIDADES, "lotes", fazenda, String(r.produto_id), String(r.local_estoque_id)]);
        const conta = contaDosLotes({ lotes: Array.isArray(lotes) ? lotes : [], total: emEstoque(texto, p, r.unidade || unidadeDeEstoqueDoProduto(p)), escolha: r.lotes });
        if (conta.erro) f.push("lote");
      }
      return f;
    }
    if (t.lista === "maquinas") return faltandoNaMaquina(r, 0, contaDaMaquina(r, leituras.get(String(r.bem_id)))).map((c) => c.replace("maquinas.0.", ""));
    return faltandoNaPessoa(r, 0).map((c) => c.replace("mao_de_obra.0.", ""));
  };

  /** Grava o item da tela na lista. `outro`: abre a tela vazia de novo, com o aviso verde. @param {boolean} outro */
  const gravarItem = (outro) => {
    if (!tela) return;
    const faltando = faltandoNoItem(tela);
    if (faltando.length) {
      setTela({ ...tela, erros: faltando });
      return;
    }
    const setLista = tela.lista === "produtos" ? setProdutos : tela.lista === "maquinas" ? setMaquinas : setPessoas;
    const lista = tela.lista === "produtos" ? produtos : tela.lista === "maquinas" ? maquinas : pessoas;
    const nova = tela.indice === null ? [...lista, tela.rascunho] : lista.map((l, k) => (k === tela.indice ? tela.rascunho : l));
    setLista(/** @type {any} */ (nova));
    setInvalidos((p) => p.filter((c) => !c.startsWith(`${tela.lista}.`)));
    if (outro) {
      const r = tela.rascunho;
      const nome = String(r.produto_nome || r.bem_nome || r.parceiro_nome || "Item").toUpperCase();
      setTela({ lista: tela.lista, indice: null, rascunho: itemVazio(tela.lista), erros: [], aviso: `${nome} adicionado · ${nova.length} no lançamento` });
    } else setTela(null);
  };
  const tirarItem = () => {
    if (!tela || tela.indice === null) return;
    const k = tela.indice;
    if (tela.lista === "produtos") setProdutos((l) => l.filter((_, j) => j !== k));
    else if (tela.lista === "maquinas") setMaquinas((l) => l.filter((_, j) => j !== k));
    else setPessoas((l) => l.filter((_, j) => j !== k));
    setInvalidos([]);
    setTela(null);
  };

  const repetir = () => {
    const r = montarRepeticao(lancamento.ultimo);
    setProdutos(r.produtos.map((p) => ({ ...p, chave: novaChave("produto"), produto_id: String(p.produto_id), local_estoque_id: p.local_estoque_id ? String(p.local_estoque_id) : "", local_nome: "", lotes: null })));
    setMaquinas(r.maquinas.map((m) => ({ ...m, chave: novaChave("maquina") })));
    setPessoas(r.mao_de_obra.map((p) => ({ ...p, chave: novaChave("pessoa") })));
    setInvalidos([]);
  };

  const enviando = dados.salvar.isPending;
  const confirmar = () => {
    if (enviando) return;
    setErro(null);
    /** @type {string[]} */
    const faltando = [];
    if (!ehDiaValido(data)) faltando.push("data");
    // A área é opcional (D-PROD-531): vazia vai `null`; digitada, tem de ser um número maior que zero.
    if (String(quantidade).trim() && (numero === null || numero <= 0)) faltando.push("quantidade");
    produtos.forEach((l, k) => {
      if (faltandoNoItem({ lista: "produtos", rascunho: l }).length) faltando.push(`produtos.${k}`);
    });
    const mudouData = editando && data !== apontamento?.data;
    const vaiProdutos = editando ? assinaturaDosProdutos(produtos, ha, produtosPorId) !== assinaturaDosProdutos(produtosFixos, ha, produtosPorId) || (mudouData && produtos.length > 0) : produtos.length > 0;
    const vaiMaquinas = editando ? assinaturaDasMaquinas(maquinas) !== assinaturaDasMaquinas(maquinasFixas) || (mudouData && maquinas.length > 0) : maquinas.length > 0;
    const vaiPessoas = editando ? assinaturaDaMaoDeObra(pessoas) !== assinaturaDaMaoDeObra(pessoasFixas) : pessoas.length > 0;
    if (vaiMaquinas) maquinas.forEach((m, k) => faltandoNaMaquina(m, k, contaDaMaquina(m, leituras.get(String(m.bem_id)))).length && faltando.push(`maquinas.${k}`));
    if (vaiPessoas) pessoas.forEach((p, k) => faltandoNaPessoa(p, k).length && faltando.push(`mao_de_obra.${k}`));
    setInvalidos(faltando);
    if (faltando.length) return;
    /** @type {Record<string, any>} */
    const corpo = { data, quantidade: numero, observacao: observacao.trim() ? observacao.trim().toUpperCase() : null };
    if (planejado) corpo.concluiu_etapa = terminou;
    if (vaiProdutos) {
      corpo.produtos = produtos.map((l) => {
        const p = produtosPorId.get(String(l.produto_id));
        const lotes = ESCOLHA_DE_LOTE && p?.controla_lote ? lotesDeEnvio(l.lotes) : null;
        const estoque = p ? unidadeDeEstoqueDoProduto(p) : "";
        const unidade = l.unidade || estoque || "KG";
        const texto = quantidadeDaLinha(l, p, ha);
        // D-PROD-531: na unidade convertida, vai como nos outros lançamentos (unidade de lançamento + a conta em estoque).
        const linha = p && unidade !== estoque
          ? { unidade_lancamento: unidade, quantidade_lancamento: texto, quantidade_estoque: emEstoque(texto, p, unidade) }
          : { unidade, quantidade: texto };
        return { produto_id: l.produto_id, local_estoque_id: l.local_estoque_id, ...linha, ...(lotes && lotes.length ? { lotes } : {}) };
      });
    }
    if (vaiMaquinas) {
      corpo.maquinas = maquinas.map((m) => {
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
    if (vaiPessoas) corpo.mao_de_obra = pessoas.map((p) => ({ parceiro_id: p.parceiro_id, unidade: p.unidade, quantidade: p.quantidade }));
    if (corpo.produtos || corpo.maquinas || corpo.mao_de_obra) corpo.operation_id = operationId;
    dados.salvar.mutate(
      { ...lancamento, dados: corpo },
      {
        onSuccess: () => onFechar(),
        onError: (/** @type {unknown} */ e) => setErro(getApiErrorMessage(e, "Não foi possível gravar. Confira e tente de novo.")),
      },
    );
  };

  // ── tela do item ──
  if (tela) {
    const comuns = {
      rascunho: tela.rascunho,
      mudar: mudarRascunho,
      erros: tela.erros,
      adicionando: tela.indice === null,
      avisoAdicionado: tela.aviso,
      onIncluirOutro: () => gravarItem(true),
      onTirar: tirarItem,
    };
    return (
      <LancLoteForm onSubmit={(e) => { e.preventDefault(); gravarItem(false); }} noValidate data-testid="atividade-item">
        {tela.lista === "produtos" ? (
          <TelaProduto {...comuns} produtos={dados.produtos ?? []} depositos={dados.depositos ?? []} fazenda={fazenda} ha={ha} doses={doses} devolve={devolve} outrosUsos={usosDasOutras(tela.indice)} escolhaDeLote={ESCOLHA_DE_LOTE} />
        ) : tela.lista === "maquinas" ? (
          <TelaMaquina {...comuns} maquinas={dados.maquinas ?? []} implementos={dados.implementos ?? []} leitura={leituras.get(String(tela.rascunho.bem_id))} data={data} />
        ) : (
          <TelaPessoa {...comuns} funcionarios={dados.funcionarios ?? []} />
        )}
        {tela.erros.length ? <LancLoteAviso tom="vermelho" role="alert">Falta preencher o que está marcado.</LancLoteAviso> : null}
        <LancLoteRodape onCancelar={voltar} textoAcao={tela.indice === null ? "Adicionar" : "Salvar"} tipoAcao="button" onAcao={() => gravarItem(false)} />
      </LancLoteForm>
    );
  }

  // ── formulário ──
  const sub = planejado
    ? ["Do planejamento", etapa?.ordem ? `Etapa ${etapa.ordem}` : null, emHa && (feitos > 0 || falta) ? `${numeroBr(q4(feitos))} de ${numeroBr(q4(feitos + (falta ?? 0)))} ha feitos` : null].filter(Boolean).join(" · ")
    : "Sem planejamento";
  const alvo = falta ?? tamanhoHa;
  const passaDoPasto = emHa && tamanhoHa !== null && numero !== null && numero > tamanhoHa + 1e-9;
  const sobra = falta !== null && numero !== null ? Math.max(0, q4(falta - numero)) : falta;

  return (
    <LancLoteForm onSubmit={(e) => { e.preventDefault(); confirmar(); }} noValidate data-testid="atividade-lancar">
      <Cartao
        titulo="Atividade"
        acao={!editando && lancamento.ultimo ? <button type="button" className="mk-ati__link" onClick={repetir} data-testid="atividade-repetir">Repetir último</button> : null}
        testId="atividade-servico"
      >
        <div className="mk-ati__servico">
          <span className="mk-ati__servico-nome">{planejado ? nomeDaEtapa(etapa) : tipoNome}</span>
          <span className="mk-ati__servico-sub">{sub}</span>
        </div>
      </Cartao>
      <CardData rotulo="Data" value={data} onChange={(v) => { setData(v); setInvalidos((p) => p.filter((c) => c !== "data")); }} />
      <Cartao titulo={emHa ? "Área feita (ha)" : "Quantidade feita"}>
        <div className="mk-ati__de">
          <CampoNumero rotulo={emHa ? "Área feita" : "Quantidade"} placeholder="Opcional" valor={quantidade} onMudar={(v) => { setQuantidade(v); setInvalidos((p) => p.filter((c) => c !== "quantidade")); }} erro={invalidos.includes("quantidade")} testId="atividade-area" />
          {emHa && alvo ? <TotalTravado texto={`${numeroBr(alvo)} ha`} rotulo={falta !== null ? "Falta na etapa" : "Área do pasto"} /> : null}
        </div>
        {emHa && alvo ? (
          <button type="button" className="mk-ati__link" onClick={() => { setQuantidade(numeroNoCampo(alvo)); setInvalidos((p) => p.filter((c) => c !== "quantidade")); }} data-testid="atividade-usar-falta">
            {falta !== null ? `Usar o que falta: ${numeroBr(alvo)} ha` : `Usar o pasto todo: ${numeroBr(alvo)} ha`}
          </button>
        ) : null}
        {passaDoPasto ? <Nota alerta>Passa da área do pasto ({numeroBr(tamanhoHa)} ha).</Nota> : null}
        {planejado ? (
          <div className="mk-ati__chave" data-testid="atividade-terminou">
            <span className="mk-ati__chave-txt">
              <span className="mk-ati__chave-nome">Terminou a etapa</span>
              <span className="mk-ati__chave-nota">{terminou ? "A etapa sai do planejamento" : `A etapa continua aberta${sobra ? `, faltando ${numeroBr(sobra)} ha` : ""}`}</span>
            </span>
            <ToggleSwitch checked={terminou} onChange={(v) => setTerminouManual(Boolean(v))} ariaLabel="Terminou a etapa" />
          </div>
        ) : null}
      </Cartao>

      <Cartao titulo={<>Produtos{produtos.length ? <span className="mk-ati__conta-tit">{produtos.length}</span> : null}</>} testId="atividade-produtos">
        {produtos.length ? (
          <div className="mk-ati__linhas">
            {produtos.map((l, k) => (
              <LinhaProduto
                key={l.chave}
                numero={k + 1}
                linha={l}
                produto={produtosPorId.get(String(l.produto_id))}
                depositos={dados.depositos ?? []}
                fazenda={fazenda}
                ha={ha}
                marcado={invalidos.includes(`produtos.${k}`)}
                outrosUsos={usosDasOutras(k)}
                devolve={devolve}
                onDepositoPadrao={(id) => setProdutos((lista) => lista.map((x, j) => (j === k && !x.local_estoque_id ? { ...x, local_estoque_id: id } : x)))}
                onAbrir={() => abrirItem("produtos", k)}
              />
            ))}
          </div>
        ) : (
          <Nota>Nenhum produto. Cada produto sai do estoque ao lançar.</Nota>
        )}
        <LancLoteAdicionar onClick={() => abrirItem("produtos", null)} testId="atividade-add-produto">Adicionar produto</LancLoteAdicionar>
      </Cartao>

      <Cartao titulo={<>Máquinas{maquinas.length ? <span className="mk-ati__conta-tit">{maquinas.length}</span> : null}</>} testId="atividade-maquinas">
        {maquinas.length ? (
          <div className="mk-ati__linhas">
            {maquinas.map((m, k) => {
              const conta = contaDaMaquina(m, leituras.get(String(m.bem_id)));
              const marcado = invalidos.includes(`maquinas.${k}`);
              const semFinal = conta.final === null || (conta.precisaInicial && conta.inicial === null);
              return (
                <LinhaCurta
                  key={m.chave}
                  numero={k + 1}
                  nome={String(m.bem_nome || "Máquina").toUpperCase()}
                  sub={semFinal ? "Falta o horímetro" : m.implemento_bem_id ? `+ ${String(m.implemento_nome || "implemento").toUpperCase()}` : "Só a máquina"}
                  tom={semFinal ? (marcado ? "erro" : "falta") : marcado ? "erro" : ""}
                  quantidade={conta.uso !== null && conta.uso > 0 ? `${numeroBr(conta.uso)} ${conta.unidade || "h"}` : ""}
                  onAbrir={() => abrirItem("maquinas", k)}
                  testId="atividade-linha-maquina"
                />
              );
            })}
          </div>
        ) : (
          <Nota>Nenhuma máquina.</Nota>
        )}
        <LancLoteAdicionar onClick={() => abrirItem("maquinas", null)} disabled={maquinas.length >= MAQUINAS_MAX} testId="atividade-add-maquina">Adicionar máquina</LancLoteAdicionar>
      </Cartao>

      <Cartao titulo={<>Mão de obra{pessoas.length ? <span className="mk-ati__conta-tit">{pessoas.length}</span> : null}</>} testId="atividade-pessoas">
        {pessoas.length ? (
          <div className="mk-ati__linhas">
            {pessoas.map((p, k) => {
              const q = parseDecimalPtBR(p.quantidade);
              const marcado = invalidos.includes(`mao_de_obra.${k}`);
              const sem = q === null || q <= 0;
              const diaria = p.unidade === "DIARIA";
              return (
                <LinhaCurta
                  key={p.chave}
                  numero={k + 1}
                  nome={String(p.parceiro_nome || "Pessoa").toUpperCase()}
                  sub={sem ? "Falta a quantidade" : diaria ? "Por diária" : "Por hora"}
                  tom={sem ? (marcado ? "erro" : "falta") : marcado ? "erro" : ""}
                  quantidade={sem ? "" : diaria ? `${numeroBr(q)} ${q === 1 ? "diária" : "diárias"}` : `${numeroBr(q)} h`}
                  onAbrir={() => abrirItem("mao_de_obra", k)}
                  testId="atividade-linha-pessoa"
                />
              );
            })}
          </div>
        ) : (
          <Nota>Ninguém lançado.</Nota>
        )}
        <LancLoteAdicionar onClick={() => abrirItem("mao_de_obra", null)} disabled={pessoas.length >= MAO_DE_OBRA_MAX} testId="atividade-add-pessoa">Adicionar pessoa</LancLoteAdicionar>
      </Cartao>

      <CardObservacoes value={observacao} onChange={setObservacao} />
      {invalidos.length ? <LancLoteAviso tom="vermelho" role="alert" data-testid="atividade-faltando">Confira o que está marcado em vermelho.</LancLoteAviso> : null}
      {erro ? <LancLoteAviso tom="vermelho" role="alert" data-testid="atividade-erro">{erro}</LancLoteAviso> : null}
      <LancLoteRodape onCancelar={onFechar} textoAcao={editando ? "Salvar" : "Lançar"} textoEnviando="Gravando…" enviando={enviando} tipoAcao="button" onAcao={confirmar} cancelarDesabilitado={enviando} />
    </LancLoteForm>
  );
}

/**
 * Uma linha curta do item: número, nome, a linha de baixo (âmbar quando falta; vermelha marcada), a quantidade e ›.
 * @param {{ numero: number, nome: string, sub: string, tom: ""|"falta"|"erro", quantidade: string, onAbrir: () => void, testId: string }} props
 */
function LinhaCurta({ numero, nome, sub, tom, quantidade, onAbrir, testId }) {
  return (
    <button type="button" className="mk-ati__linha" onClick={onAbrir} data-testid={testId}>
      <span className="mk-ati__num" aria-hidden="true">{numero}</span>
      <span className="mk-ati__linha-txt">
        <span className="mk-ati__linha-nome">{nome}</span>
        <span className={`mk-ati__linha-sub${tom === "falta" ? " is-falta" : tom === "erro" ? " is-erro" : ""}`}>{sub}</span>
      </span>
      <span className="mk-ati__linha-qtd">{quantidade}</span>
      <ChevronRight size={16} className="mk-ati__linha-chev" aria-hidden />
    </button>
  );
}

/**
 * A linha do produto: lê o saldo (o mesmo cache da tela do produto) para dizer "saldo não dá" e, na linha prevista
 * sem depósito, escolher o depósito padrão (o único ou o de maior saldo).
 * @param {{ numero: number, linha: any, produto: any, depositos: any[], fazenda: string, ha: number|null, marcado: boolean,
 *   outrosUsos: Map<string, number>, devolve: Map<string, number>, onDepositoPadrao: (id: string) => void, onAbrir: () => void }} props
 */
function LinhaProduto({ numero, linha, produto, depositos, fazenda, ha, marcado, outrosUsos, devolve, onDepositoPadrao, onAbrir }) {
  const { saldos, carregando } = useSaldosDoProduto(fazenda, String(linha.produto_id || ""));
  const lista = depositosDoProduto(saldos, depositos, produto);
  const padrao = depositoPadrao(lista);
  useEffect(() => {
    if (!linha.local_estoque_id && padrao && !carregando) onDepositoPadrao(padrao);
  }, [linha.local_estoque_id, padrao, carregando, onDepositoPadrao]);
  const dep = lista.find((d) => d.id === String(linha.local_estoque_id));
  const nomeDep = String(dep?.nome || depositos.find((d) => String(d.id) === String(linha.local_estoque_id))?.nome || linha.local_nome || "").toUpperCase();
  const unidade = linha.unidade || (produto ? unidadeDeEstoqueDoProduto(produto) : "");
  const texto = quantidadeDaLinha(linha, produto, ha);
  const est = emEstoque(texto, produto, unidade);
  const chave = `${linha.produto_id}|${linha.local_estoque_id}`;
  const disponivel = dep && dep.saldo !== null ? dep.saldo + (devolve.get(chave) ?? 0) - (outrosUsos.get(chave) ?? 0) : null;
  const faltaSaldo = disponivel !== null && est !== null && est > disponivel + 1e-9;
  const s = subDoProduto({ deposito: linha.local_estoque_id ? nomeDep || "Depósito" : "", quantidade: texto, unidade, produto, faltaSaldo, marcado });
  return <LinhaCurta numero={numero} nome={String(linha.produto_nome || produto?.nome || "Produto").toUpperCase()} sub={s.texto} tom={s.tom} quantidade={s.quantidade} onAbrir={onAbrir} testId="atividade-linha-produto" />;
}
