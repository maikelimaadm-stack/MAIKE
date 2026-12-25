import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import "@/styles/lancar-atividade.css";
import { useAuth } from "@/lib/AuthContext";
import ToggleSwitch from "@/components/common/ToggleSwitch";
import { ICONE_DO_CONTROLE } from "@/lib/icones/iconesDoSistema";
import { textoDeLinha } from "@/components/cadastro/base1/B1Linhas";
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
  assinaturaDasMaquinasDoLancamento,
  contaDaMaquina,
  faltandoNaMaquina,
  faltandoNaPessoa,
  maoDeObraInicial,
  maquinasDoLancamento,
  useLeiturasDasMaquinas,
} from "@/components/processos-area/SecoesRecursos";
import { RAIZ_ATIVIDADES, useCentrosDeCustoDaAtividade } from "@/components/lancar-atividade/useLancarAtividadeDados";
import OndeFoiFeita, { ONDE_COM_AREAS, ONDE_SEM_AREAS, haDoPasto } from "@/components/lancar-atividade/OndeFoiFeita";
import { useSaldosDoProduto } from "@/components/lancar-atividade/useEstoqueDaAtividade";
import { operadorDoLancamento, particularDaMaquina } from "@/components/lancar-atividade/montarLancamento";
import CampoEscolha from "@/components/lancar-atividade/CampoEscolha";
import {
  BotaoDeTexto,
  CampoNumero,
  Dado,
  Embrulho,
  LinhaDaChave,
  LinhaDoServico,
  TelaMaquina,
  TelaPessoa,
  TelaProduto,
  TotalTravado,
} from "@/components/lancar-atividade/TelasDosItens";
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
  diaBr,
  textosDoMedidor,
} from "@/components/lancar-atividade/regrasDaTela";
import { decimalNoCampo } from "@/lib/regional/formato";
import { t, tn } from "@/lib/i18n";

/**
 * D-PROD-540 — "Lançar atividade" no desenho aprovado: tela cheia (no computador, diálogo), com o cartão fixo do
 * serviço (a etapa do planejamento ou o tipo da Nova atividade, travados), a Data no campo de calendário (no iPhone,
 * o do sistema), a Área feita (opcional) "de 🔒" com "Usar o que falta", "Terminou a etapa" (só do planejamento) e Produtos,
 * Máquinas e Mão de obra em linhas curtas numeradas; cada item abre a sua tela cheia por cima (‹ volta). Sem resumo
 * no rodapé: o ✓ do cabeçalho lança. Grava pela mesma mutação da tela Atividades (`useLancarAtividadeDados`).
 *
 * Lote: no automático o servidor tira pelo vencimento (a tela não manda `lotes`); escolhido, a linha leva `lotes`.
 *
 * D-PROD-561 — no lançamento novo sem planejamento, o cartão "Onde foi feita" (Com áreas | Sem áreas) vem logo depois
 * do cartão da atividade. Com 1 pasto, o POST de sempre; com 2 ou mais, o POST em lote (sem a escolha de lote à mão e
 * com "Usar a área toda"). Sem áreas, o centro de custo (obrigatório; vem da primeira máquina que tem um). A hora da
 * máquina é opcional: a inicial já vem com a última lançada e dá para trocar; sem a final, a linha fica "Sem horas".
 *
 * Máquinas do serviço: o cartão "Operador responsável" (já vem com quem está lançando; a lista traz a pessoa e os
 * funcionários) e, em cada máquina, quem operou, o serviço (do mesmo grupo da atividade) e quanto ela fez. A linha da
 * máquina mostra "OPERADOR · SERVIÇO · área". `lancamento.pastoFixo`: o pasto fica no cartão da atividade, sem "Onde
 * foi feita"; `lancamento.iniciar`: só a atividade, a data e o operador (sem quantidade nem recursos);
 * `lancamento.semMaquinas`: sem o cartão das máquinas.
 *
 * D-PROD-880: os campos criados no MAK Studio (`mais`) ficam num cartão no fim, antes da observação. Em vários pastos, o
 * valor vai igual para cada um. Corrigindo só eles, só eles vão no pedido: é o que o servidor aceita na etapa terminada.
 *
 * No celular as peças pequenas (serviço, pasto, área feita, chave, botões de texto) são as linhas do modelo Base1; as
 * linhas de produto, máquina e pessoa são as mesmas em todo lugar.
 */

// R17: os ícones vêm da biblioteca única.
const ChevronRight = ICONE_DO_CONTROLE.seguinte.web;

/** Opções das contas da máquina nesta tela (D-PROD-561). */
const CONTA_EDITAVEL = { inicialEditavel: true };
const HORAS_OPCIONAIS = { horasOpcionais: true };

/** A frase da hora inicial menor que a última lançada. @param {number|null} anterior */
export const fraseDaInicialMenor = (anterior) => t("activities.aHoraInicialNaoPodeSerMenor", "A hora inicial não pode ser menor que a última lançada{{valor}}.", { valor: anterior !== null && anterior !== undefined ? ` (${numeroBr(anterior)})` : "" });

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
  inicial_mexida: [],
  inicial_auto: [],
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
      ? {
          chave: novaChave("maquina"),
          bem_id: "",
          bem_nome: "",
          implemento_bem_id: "",
          implemento_nome: "",
          leitura_inicial: "",
          leitura_final: "",
          confirmar_salto: false,
          operador_id: "",
          operador_nome: "",
          servico_tipo_id: "",
          servico_nome: "",
          area_feita: "",
        }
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
    // A dose prevista pode estar numa conversão do produto (o planejamento escolhe a unidade em lista).
    dose_unidade: p.unidade || "",
    manual: !(Number(p.dose_por_ha) > 0),
    lotes: null,
  }));
};

/**
 * As máquinas gravadas (editar), com o que cada uma fez: quem operou, o serviço e a área feita (no campo, com vírgula).
 * @param {any} apontamento
 */
const maquinasIniciais = (apontamento) => {
  const gravadas = Array.isArray(apontamento?.maquinas) ? apontamento.maquinas : [];
  return maquinasDoLancamento(apontamento).map((/** @type {any} */ m, /** @type {number} */ k) => {
    const g = gravadas[k] ?? {};
    return {
      ...m,
      operador_id: String(g.operador_id || ""),
      operador_nome: String(g.operador_nome || ""),
      servico_tipo_id: String(g.servico_tipo_id || ""),
      servico_nome: String(g.servico_nome || ""),
      area_feita: g.area_feita !== null && g.area_feita !== undefined && g.area_feita !== "" ? decimalNoCampo(g.area_feita) : "",
    };
  });
};

/** Texto que compara listas de produto (o que vai ao servidor). @param {any[]} linhas @param {number|null} ha @param {Map<string, any>} porId */
const assinaturaDosProdutos = (linhas, ha, porId) =>
  JSON.stringify(linhas.map((l) => [l.produto_id, l.local_estoque_id, l.unidade, parseDecimalPtBR(quantidadeDaLinha(l, porId.get(String(l.produto_id)), ha)), l.lotes ?? null]));

/** O título da tela: "Editar lançamento", "Iniciar atividade" ou "Lançar atividade". @param {any} lancamento */
const tituloDaTela = (lancamento) => (lancamento?.tipo === "editar" ? t("activities.editarLancamento", "Editar lançamento") : lancamento?.iniciar ? t("activities.iniciarAtividade", "Iniciar atividade") : t("activities.lancarAtividade", "Lançar atividade"));

/**
 * @param {{ lancamento: any, dados: ReturnType<typeof import("./useLancarAtividadeDados").useLancarAtividadeDados>, fazenda: string, onFechar: () => void, onGravado?: (resposta: any) => void }} props
 *   `lancamento`: o que `montarLancamento` devolve (do planejamento, sem planejamento ou editar). `onGravado` (D-PROD-565):
 *   recebe o que o servidor devolveu (no planejamento, o processo atualizado), antes de fechar — a tela Planejamento
 *   troca o processo aberto por ele.
 */

export default function TelaLancarAtividade({ lancamento, dados, fazenda, onFechar, onGravado }) {
  return (
    <LancLoteDialogo open={Boolean(lancamento)} onOpenChange={(v) => (v ? null : onFechar())} titulo={tituloDaTela(lancamento)} telaCheia largo>
      {lancamento ? <CorpoDoLancamento key={lancamento.chave} lancamento={lancamento} dados={dados} fazenda={fazenda} onFechar={onFechar} onGravado={onGravado} /> : null}
    </LancLoteDialogo>
  );
}

/** @param {{ lancamento: any, dados: any, fazenda: string, onFechar: () => void, onGravado?: (resposta: any) => void }} props */
function CorpoDoLancamento({ lancamento, dados, fazenda, onFechar, onGravado }) {
  const dialogo = useLancLoteDialogo();
  const queryClient = useQueryClient();
  const editando = lancamento.tipo === "editar";
  const planejado = lancamento.origem === "planejamento";
  const etapa = lancamento.etapa ?? null;
  const processo = lancamento.processo ?? null;
  const apontamento = lancamento.apontamento ?? null;
  // D-PROD-561: onde foi feita (só sem planejamento). Novo: escolhe; editando: fica como foi gravado.
  const novoSemPlano = !planejado && !editando;
  const [onde, setOnde] = useState(() => (!planejado && lancamento.onde === ONDE_SEM_AREAS ? ONDE_SEM_AREAS : ONDE_COM_AREAS));
  const [areaIds, setAreaIds] = useState(() => {
    const id = String(planejado ? "" : lancamento.areaId ?? apontamento?.area_id ?? "");
    return id ? [id] : [];
  });
  const [centro, setCentro] = useState(() => ({ id: String(lancamento.centroCusto?.id ?? ""), nome: lancamento.centroCusto?.nome || "" }));
  const [centroDaMaquina, setCentroDaMaquina] = useState(/** @type {string|null} */ (null));
  const semAreas = !planejado && onde === ONDE_SEM_AREAS;
  // O lançamento aberto num pasto (o pasto fixo) mostra o pasto no cartão da atividade, sem "Onde foi feita".
  const pastoFixo = lancamento.pastoFixo === true && !semAreas;
  const mostraOnde = !pastoFixo && (novoSemPlano || (editando && semAreas));
  const { centros, carregando: carregandoCentros } = useCentrosDeCustoDaAtividade(fazenda, novoSemPlano && semAreas);
  const escolhidas = useMemo(
    () => areaIds.map((id) => (dados.areas ?? []).find((/** @type {any} */ a) => String(a.id) === String(id))).filter(Boolean),
    [areaIds, dados.areas],
  );
  const varios = novoSemPlano && !semAreas && areaIds.length >= 2;
  const semTamanho = varios ? escolhidas.filter((/** @type {any} */ a) => haDoPasto(a) === null) : [];
  const areaId = String(planejado ? processo?.area_id ?? "" : novoSemPlano ? (semAreas ? "" : areaIds[0] ?? "") : lancamento.areaId ?? apontamento?.area_id ?? "");
  const area = (dados.areas ?? []).find((/** @type {any} */ a) => String(a.id) === areaId) || null;
  const nomeDoPasto = semAreas
    ? String(centro.nome || t("activities.semAreas", "Sem áreas")).toUpperCase()
    : varios
      ? t("common.pastos", "{{total}} pastos", { total: areaIds.length })
      : novoSemPlano
        ? area?.nome || ""
        : area?.nome || processo?.area_nome || apontamento?.area_nome || "";
  const tamanhoHa = semAreas
    ? null
    : varios
      ? semTamanho.length
        ? null
        : q4(escolhidas.reduce((/** @type {number} */ t, /** @type {any} */ a) => t + (haDoPasto(a) ?? 0), 0))
      : Number(area?.tamanho_hectares) > 0
        ? Number(area.tamanho_hectares)
        : null;
  const medidoEm = apontamento?.medido_em ?? etapa?.medido_em ?? "HA";
  const emHa = medidoEm === "HA";
  const falta = planejado && !editando && emHa && Number(etapa?.falta_ha) > 0 ? Number(etapa.falta_ha) : null;
  const feitos = planejado ? (etapa?.apontamentos ?? []).reduce((/** @type {number} */ t, /** @type {any} */ a) => t + (Number(a.quantidade) || 0), 0) : 0;
  const tipoNome = String(etapa?.tipo_atividade_nome || lancamento.tipoNome || "Atividade").toUpperCase();

  // D-PROD-567: "hoje" é o da fazenda (o fuso da empresa, o mesmo do servidor); a data começa nele e não passa dele.
  const hoje = (dados.fuso ? dados.hoje : null) || processo?.hoje || dados.hoje || hojeNoFuso(null) || "";
  const [data, setData] = useState(() => (editando ? apontamento?.data : hoje) || "");
  const [dataMexida, setDataMexida] = useState(false);
  useEffect(() => {
    // O fuso da fazenda chegou depois (ou o dia virou): a data que a tela trouxe acompanha, se a pessoa não mexeu.
    if (!editando && !dataMexida && hoje && data !== hoje) setData(hoje);
  }, [editando, dataMexida, hoje, data]);
  const [quantidade, setQuantidade] = useState(() => (editando ? numeroNoCampo(apontamento?.quantidade) : falta ? numeroNoCampo(falta) : ""));
  const [terminouManual, setTerminouManual] = useState(/** @type {boolean|null} */ (editando ? apontamento?.concluiu_etapa === true : null));
  const [observacao, setObservacao] = useState(() => (editando ? apontamento?.observacao || "" : ""));
  // O operador responsável: ao lançar, quem está lançando; ao editar, o gravado (ou quem lançou). Quem lança é uma
  // pessoa da sessão, não um funcionário do cadastro: fica como "usuario:<id>", o mesmo id da linha "Você" da lista.
  const { user } = useAuth();
  const [operadorDeAntes] = useState(() => {
    if (!editando) return { id: user?.id ? `usuario:${user.id}` : "", nome: String(user?.nome || "") };
    if (apontamento?.operador_id) return { id: String(apontamento.operador_id), nome: String(apontamento.operador_nome || "") };
    return { id: apontamento?.usuario_id ? `usuario:${apontamento.usuario_id}` : "", nome: String(apontamento?.usuario_nome || "") };
  });
  const [operador, setOperador] = useState(operadorDeAntes);
  const operadores = useMemo(() => {
    /** @type {Array<{ id: string, rotulo: string, detalhe: string|null }>} */
    const lista = [];
    if (user?.id) lista.push({ id: `usuario:${user.id}`, rotulo: String(user.nome || "").toUpperCase(), detalhe: t("activities.voce", "Você") });
    for (const f of dados.funcionarios ?? []) lista.push({ id: String(f.id), rotulo: String(f.nome || "").toUpperCase(), detalhe: f.funcao || f.cargo || t("activities.funcionario", "Funcionário") });
    if (operador.id && !lista.some((o) => o.id === operador.id)) lista.push({ id: operador.id, rotulo: String(operador.nome || "").toUpperCase(), detalhe: null });
    return lista;
  }, [user, dados.funcionarios, operador.id, operador.nome]);
  // Os serviços que a máquina pode ter feito: os tipos ativos do mesmo grupo da atividade que pedem máquina.
  const servicos = useMemo(() => {
    const tipos = dados.tipos ?? [];
    const id = String(lancamento.tipoId || etapa?.tipo_atividade_id || apontamento?.tipo_atividade_id || "");
    const doLancamento = tipos.find((/** @type {any} */ t) => String(t.id) === id) || tipos.find((/** @type {any} */ t) => String(t.nome || "") === String(etapa?.tipo_atividade_nome || ""));
    if (!doLancamento?.grupo_atividade_id) return [];
    return tipos
      .filter((/** @type {any} */ t) => t.ativo !== false && String(t.grupo_atividade_id) === String(doLancamento.grupo_atividade_id) && t.pede_maquina !== false)
      .map((/** @type {any} */ tt) => ({ id: String(tt.id), rotulo: String(tt.nome || "").toUpperCase(), detalhe: String(tt.id) === String(doLancamento.id) ? t("activities.oDestaAtividade", "O desta atividade") : null }));
  }, [dados.tipos, lancamento.tipoId, etapa, apontamento]);
  // A unidade do que a máquina fez: "ha" ou a do tipo (ex.: "km").
  const unidadeFeita = String(etapa?.medido_em || "HA") === "HA" ? "ha" : String(etapa?.medido_em || "").toLowerCase();
  const [produtosFixos] = useState(() => produtosIniciais(lancamento));
  const [produtos, setProdutos] = useState(produtosFixos);
  const [maquinasFixas] = useState(() => maquinasIniciais(apontamento));
  const [maquinas, setMaquinas] = useState(maquinasFixas);
  const [pessoasFixas] = useState(() => maoDeObraInicial(apontamento));
  const [pessoas, setPessoas] = useState(pessoasFixas);
  // Iniciar a atividade: só o começo (sem a quantidade e sem os recursos).
  const iniciar = lancamento.iniciar === true && !editando;
  // D-PROD-565: só mostra o recurso que a etapa pede (o servidor recusa o resto); no editar, também o que já veio.
  const pedeProdutos = !iniciar && (etapa?.pede_produto === true || produtosFixos.length > 0);
  const pedeMaquinas = !iniciar && !lancamento.semMaquinas && (etapa?.pede_maquina === true || maquinasFixas.length > 0);
  const pedePessoas = !iniciar && (etapa?.pede_mao_de_obra === true || pessoasFixas.length > 0);
  const [invalidos, setInvalidos] = useState(/** @type {string[]} */ ([]));
  const [erro, setErro] = useState(/** @type {string|null} */ (null));
  const [operationId] = useState(novaOperationId);
  const mais = iniciar ? null : dados.mais ?? null;
  const maisRef = useRef(/** @type {import("@/components/makStudio/maisCampos").ControleDoBloco|null} */ (null));
  // A tela de um produto ou máquina abre no lugar do formulário: o que se digitou nos campos criados espera aqui.
  const maisDigitado = useRef(/** @type {Record<string, any>|null} */ (null));
  /** @type {[null | { lista: "produtos"|"maquinas"|"mao_de_obra", indice: number|null, rascunho: any, erros: string[], aviso: string|null }, Function]} */
  const [tela, setTela] = useState(/** @type {any} */ (null));

  const produtosPorId = useMemo(() => new Map((dados.produtos ?? []).map((/** @type {any} */ p) => [String(p.id), p])), [dados.produtos]);
  const ha = emHa ? parseDecimalPtBR(quantidade) : null;
  const numero = parseDecimalPtBR(quantidade);
  const terminouAuto = falta !== null && numero !== null && numero >= falta - 1e-9;
  const terminou = terminouManual ?? terminouAuto;
  const passaDoPasto = !semAreas && emHa && tamanhoHa !== null && numero !== null && numero > tamanhoHa + 1e-9;

  // As doses previstas da etapa, com a unidade delas (para a conta dose × ha quando o produto é escolhido de novo).
  const doses = useMemo(
    () =>
      new Map(
        (Array.isArray(etapa?.produtos_previstos) ? etapa.produtos_previstos : [])
          .filter((/** @type {any} */ p) => Number(p.dose_por_ha) > 0)
          .map((/** @type {any} */ p) => [String(p.produto_id), { dose: Number(p.dose_por_ha), unidade: p.unidade || "" }]),
      ),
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
  const tituloDoItem = () => {
    const novo = tela?.indice === null;
    if (tela?.lista === "produtos") return novo ? t("activities.adicionarProduto", "Adicionar produto") : t("activities.editarProduto", "Editar produto");
    if (tela?.lista === "maquinas") return novo ? t("activities.adicionarMaquina", "Adicionar máquina") : t("activities.editarMaquina", "Editar máquina");
    return novo ? t("activities.adicionarPessoa", "Adicionar pessoa") : t("activities.editarPessoa", "Editar pessoa");
  };
  const tituloItem = tela ? tituloDoItem() : "";
  useEffect(() => {
    if (!setCabecalho) return undefined;
    setCabecalho(tela ? { titulo: tituloItem, sub: `${tipoNome} · ${nomeDoPasto}`, voltar } : { titulo: tituloDaTela(lancamento), sub: nomeDoPasto });
    return undefined;
  }, [setCabecalho, tela, tituloItem, tipoNome, nomeDoPasto, lancamento, voltar]);
  useEffect(() => () => setCabecalho?.(null), [setCabecalho]);

  /** @param {"produtos"|"maquinas"|"mao_de_obra"} lista @param {number|null} indice */
  const abrirItem = (lista, indice) => {
    const atual = indice === null ? itemVazio(lista) : { ...(lista === "produtos" ? produtos : lista === "maquinas" ? maquinas : pessoas)[indice] };
    // A primeira máquina já vem com o operador do lançamento.
    if (lista === "maquinas" && indice === null && maquinas.length === 0) Object.assign(atual, { operador_id: operador.id, operador_nome: String(operador.nome || "").toUpperCase() });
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
      if (Array.isArray(r.lotes) && p?.controla_lote && !varios) {
        const lotes = queryClient.getQueryData([RAIZ_ATIVIDADES, "lotes", fazenda, String(r.produto_id), String(r.local_estoque_id)]);
        const conta = contaDosLotes({ lotes: Array.isArray(lotes) ? lotes : [], total: emEstoque(texto, p, r.unidade || unidadeDeEstoqueDoProduto(p)), escolha: r.lotes });
        if (conta.erro) f.push("lote");
      }
      return f;
    }
    if (t.lista === "maquinas") return faltandoNaMaquina(r, 0, contaDaMaquina(r, leituras.get(String(r.bem_id)), CONTA_EDITAVEL), HORAS_OPCIONAIS).map((c) => c.replace("maquinas.0.", ""));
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
      const nome = String(r.produto_nome || r.bem_nome || r.parceiro_nome || t("activities.item", "Item")).toUpperCase();
      setTela({ lista: tela.lista, indice: null, rascunho: itemVazio(tela.lista), erros: [], aviso: t("activities.adicionadoNoLancamento", "{{nome}} adicionado · {{nNova}} no lançamento", { nome, nNova: nova.length }) });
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
    if (pedeProdutos) setProdutos(r.produtos.map((p) => ({ ...p, chave: novaChave("produto"), produto_id: String(p.produto_id), local_estoque_id: p.local_estoque_id ? String(p.local_estoque_id) : "", local_nome: "", lotes: null })));
    if (pedeMaquinas) setMaquinas(r.maquinas.map((m) => ({ ...m, chave: novaChave("maquina") })));
    if (pedePessoas) setPessoas(r.mao_de_obra.map((p) => ({ ...p, chave: novaChave("pessoa") })));
    setInvalidos([]);
  };

  /** O centro de custo da máquina (o primeiro que aparece), se o campo está vazio. @param {any} m */
  const centroDaMaquinaSeVazio = (m) => {
    if (!m?.centro_custo_id || editando) return false;
    setCentro({ id: String(m.centro_custo_id), nome: m.centro_custo_nome || "" });
    setCentroDaMaquina(String(m.nome || m.bem_nome || "").toUpperCase());
    setInvalidos((p) => p.filter((c) => c !== "centro"));
    return true;
  };
  /** Escolheu a máquina na tela dela: no Sem áreas, o centro vem dela se o campo está vazio. @param {any} m */
  const centroDaPrimeiraMaquina = (m) => {
    if (!semAreas || centro.id) return;
    centroDaMaquinaSeVazio(m);
  };
  /** Trocou o segmento. Indo para Sem áreas com o campo vazio, o centro vem da primeira máquina que tem um. @param {string} v */
  const trocarOnde = (v) => {
    if (v === onde || editando) return;
    setOnde(v);
    setInvalidos((p) => p.filter((c) => c !== "pastos" && c !== "centro"));
    if (v === ONDE_SEM_AREAS && !centro.id) {
      const porId = new Map((dados.maquinas ?? []).map((/** @type {any} */ x) => [String(x.id), x]));
      for (const linha of maquinas) if (centroDaMaquinaSeVazio(porId.get(String(linha.bem_id)))) break;
    }
  };

  const enviando = dados.salvar.isPending;
  const confirmar = () => {
    if (enviando) return;
    setErro(null);
    /** @type {string[]} */
    const faltando = [];
    // A data gravada do lançamento em edição fica como veio (quem confere é o servidor); escolher dia futuro não vale.
    const dataFutura = ehDiaValido(data) && Boolean(hoje) && data > hoje && !(editando && data === apontamento?.data);
    if (!ehDiaValido(data) || dataFutura) faltando.push("data");
    // D-PROD-567: a área maior que o pasto (o servidor recusa) não deixa enviar; a nota vermelha diz o tamanho.
    if (!planejado && passaDoPasto) faltando.push("quantidade");
    if (novoSemPlano && semAreas && !centro.id) faltando.push("centro");
    if (novoSemPlano && !semAreas && (!areaIds.length || semTamanho.length)) faltando.push("pastos");
    // A área é opcional (D-PROD-531): vazia vai `null`; digitada, tem de ser um número maior que zero.
    if (String(quantidade).trim() && (numero === null || numero <= 0)) faltando.push("quantidade");
    // O operador responsável é opcional (D-PROD-616): sem ele, o lançamento vai sem operador.
    produtos.forEach((l, k) => {
      if (faltandoNoItem({ lista: "produtos", rascunho: l }).length) faltando.push(`produtos.${k}`);
    });
    const mudouData = editando && data !== apontamento?.data;
    const vaiProdutos = editando ? assinaturaDosProdutos(produtos, ha, produtosPorId) !== assinaturaDosProdutos(produtosFixos, ha, produtosPorId) || (mudouData && produtos.length > 0) : produtos.length > 0;
    const vaiMaquinas = editando ? assinaturaDasMaquinasDoLancamento(maquinas) !== assinaturaDasMaquinasDoLancamento(maquinasFixas) || (mudouData && maquinas.length > 0) : maquinas.length > 0;
    const vaiPessoas = editando ? assinaturaDaMaoDeObra(pessoas) !== assinaturaDaMaoDeObra(pessoasFixas) : pessoas.length > 0;
    if (vaiMaquinas) maquinas.forEach((m, k) => faltandoNaMaquina(m, k, contaDaMaquina(m, leituras.get(String(m.bem_id)), CONTA_EDITAVEL), HORAS_OPCIONAIS).length && faltando.push(`maquinas.${k}`));
    if (vaiPessoas) pessoas.forEach((p, k) => faltandoNaPessoa(p, k).length && faltando.push(`mao_de_obra.${k}`));
    // O que falta nos campos criados já fica vermelho lá.
    const doStudio = maisRef.current ? maisRef.current.conferir() : {};
    const mexeuNoResto = !editando || vaiProdutos || vaiMaquinas || vaiPessoas || mudouData || numero !== parseDecimalPtBR(numeroNoCampo(apontamento?.quantidade)) || observacao !== (apontamento?.observacao || "")
      || operador !== operadorDeAntes || (planejado && terminou !== (apontamento?.concluiu_etapa === true));
    if (doStudio?.extras && !mexeuNoResto) faltando.length = 0;
    setInvalidos(faltando);
    if (dataFutura) setErro(t("activities.aDataNaoPodeSerDepoisDe", "A data não pode ser depois de hoje ({{hoje}}).", { hoje: diaBr(hoje) }));
    if (faltando.length) return;
    if (!doStudio) {
      setErro(t("activities.confiraOsCamposDeMaisCampos", "Confira os campos marcados em Mais campos."));
      return;
    }
    if (doStudio.extras && !mexeuNoResto) {
      enviar(doStudio);
      return;
    }
    /** @type {Record<string, any>} */
    const corpo = { data, quantidade: numero, observacao: observacao.trim() ? observacao.trim().toUpperCase() : null, ...operadorDoLancamento(operador, editando ? apontamento?.operador_id : null) };
    if (planejado) corpo.concluiu_etapa = terminou;
    if (vaiProdutos) {
      corpo.produtos = produtos.map((l) => {
        const p = produtosPorId.get(String(l.produto_id));
        // Vários pastos: o lote sai sempre no automático (o servidor divide e tira pelo vencimento).
        const lotes = ESCOLHA_DE_LOTE && p?.controla_lote && !varios ? lotesDeEnvio(l.lotes) : null;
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
      // D-PROD-561: sem a hora final, só a máquina; com a final, a inicial vai junto (a digitada ou a última lançada).
      corpo.maquinas = maquinas.map((m) => {
        const conta = contaDaMaquina(m, leituras.get(String(m.bem_id)), CONTA_EDITAVEL);
        const base = { bem_id: m.bem_id, implemento_bem_id: m.implemento_bem_id || null, ...particularDaMaquina(m) };
        if (conta.final === null) return base;
        const inicial = String(m.leitura_inicial || "").trim() ? m.leitura_inicial : conta.inicial !== null ? numeroNoCampo(conta.inicial) : null;
        return {
          ...base,
          leitura_final: m.leitura_final,
          ...(inicial !== null ? { leitura_inicial: inicial } : {}),
          ...(m.confirmar_salto ? { confirmar_salto: true } : {}),
        };
      });
    }
    if (vaiPessoas) corpo.mao_de_obra = pessoas.map((p) => ({ parceiro_id: p.parceiro_id, unidade: p.unidade, quantidade: p.quantidade }));
    // D-PROD-567: a chave de repetição vai sempre (também sem recursos): a resposta perdida e o ✓ de novo não gravam duas vezes.
    corpo.operation_id = operationId;
    enviar({ ...corpo, ...doStudio });
  };

  /** Grava e fecha; a recusa fica na tela. @param {Record<string, any>} corpo */
  const enviar = (corpo) => {
    const onde_ = novoSemPlano ? { onde, areaId: semAreas ? "" : areaIds[0] ?? "", areaIds: semAreas ? [] : areaIds, centroCustoId: semAreas ? centro.id : null } : {};
    dados.salvar.mutate(
      { ...lancamento, ...onde_, dados: corpo },
      {
        onSuccess: (/** @type {any} */ resposta) => {
          onGravado?.(resposta);
          onFechar();
        },
        onError: (/** @type {unknown} */ e) => {
          // D-PROD-561: o servidor recusa a hora inicial menor que a última lançada: a frase vai no campo da máquina.
          const det = /** @type {any} */ (e)?.details ?? null;
          if (det?.reason === "leitura_inicial_menor_que_anterior") {
            const k = Number.isInteger(Number(det.indice)) ? Number(det.indice) : maquinas.findIndex((m) => String(m.bem_id) === String(det.bem_id ?? ""));
            const anterior = Number.isFinite(Number(det.leitura_anterior)) && det.leitura_anterior !== null ? Number(det.leitura_anterior) : null;
            const linhas = k >= 0 ? [k] : maquinas.map((_, j) => j);
            const conhecida = anterior ?? (linhas.length ? contaDaMaquina(maquinas[linhas[0]], leituras.get(String(maquinas[linhas[0]].bem_id)), CONTA_EDITAVEL).anterior : null);
            setInvalidos(linhas.map((j) => `maquinas.${j}`));
            setErro(fraseDaInicialMenor(conhecida));
            return;
          }
          setErro(getApiErrorMessage(e, t("activities.naoFoiPossivelGravarConfiraETente", "Não foi possível gravar. Confira e tente de novo.")));
        },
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
          <TelaProduto {...comuns} produtos={dados.produtos ?? []} depositos={dados.depositos ?? []} fazenda={fazenda} ha={ha} doses={doses} devolve={devolve} outrosUsos={usosDasOutras(tela.indice)} escolhaDeLote={ESCOLHA_DE_LOTE && !varios} />
        ) : tela.lista === "maquinas" ? (
          <TelaMaquina
            {...comuns}
            maquinas={dados.maquinas ?? []}
            implementos={dados.implementos ?? []}
            leitura={leituras.get(String(tela.rascunho.bem_id))}
            data={data}
            onEscolherMaquina={centroDaPrimeiraMaquina}
            operadores={operadores}
            servicos={servicos}
            unidadeFeita={unidadeFeita}
          />
        ) : (
          <TelaPessoa {...comuns} funcionarios={dados.funcionarios ?? []} />
        )}
        {tela.erros.length ? <LancLoteAviso tom="vermelho" role="alert">{t("activities.faltaPreencherOQueEstaMarcado", "Falta preencher o que está marcado.")}</LancLoteAviso> : null}
        <LancLoteRodape onCancelar={voltar} textoAcao={tela.indice === null ? t("common.adicionar", "Adicionar") : t("common.salvar", "Salvar")} tipoAcao="button" onAcao={() => gravarItem(false)} />
      </LancLoteForm>
    );
  }

  // ── formulário ──
  const sub = planejado
    ? [t("activities.doPlanejamento2", "Do planejamento"), etapa?.ordem ? t("inventory.etapa", "Etapa {{numero}}", { numero: etapa.ordem }) : null, emHa && (feitos > 0 || falta) ? t("activities.haFeitos", "{{feitos}} de {{total}} ha feitos", { feitos: numeroBr(q4(feitos)), total: numeroBr(q4(feitos + (falta ?? 0))) }) : null].filter(Boolean).join(" · ")
    : semAreas
      ? t("activities.semPlanejamentoSemAreas", "Sem planejamento · Sem áreas")
      : t("activities.semPlanejamento", "Sem planejamento");
  const alvo = falta ?? tamanhoHa;
  const sobra = falta !== null && numero !== null ? Math.max(0, q4(falta - numero)) : falta;

  return (
    <LancLoteForm onSubmit={(e) => { e.preventDefault(); confirmar(); }} noValidate data-testid="atividade-lancar">
      <Cartao
        titulo={t("activities.atividade", "Atividade")}
        acao={!editando && !iniciar && lancamento.ultimo ? <button type="button" className="mk-ati__link" onClick={repetir} data-testid="atividade-repetir">{t("activities.repetirUltimo", "Repetir último")}</button> : null}
        testId="atividade-servico"
      >
        <LinhaDoServico nome={textoDeLinha(String((planejado ? nomeDaEtapa(etapa) : tipoNome) || ""))} sub={sub} />
        {pastoFixo ? (
          <Dado rotulo={t("activities.pasto", "Pasto")} testId="atividade-pasto-fixo" classeNoComputador="mk-ati__pasto-fixo">
            {String(processo?.area_nome || "")}
            {tamanhoHa ? ` · ${numeroBr(tamanhoHa)} ha` : ""}
          </Dado>
        ) : null}
      </Cartao>
      {mostraOnde ? (
        <OndeFoiFeita
          onde={onde}
          onOnde={trocarOnde}
          travado={editando}
          areas={dados.areas ?? []}
          areaIds={areaIds}
          onAreaIds={(ids) => {
            setAreaIds(ids);
            setInvalidos((p) => p.filter((c) => c !== "pastos"));
          }}
          centros={centros}
          carregandoCentros={carregandoCentros}
          centroId={centro.id}
          centroNome={centro.nome}
          onCentro={(c) => {
            setCentro(c);
            setCentroDaMaquina(null);
            setInvalidos((p) => p.filter((x) => x !== "centro"));
          }}
          notaDaMaquina={semAreas ? centroDaMaquina : null}
          erroPastos={invalidos.includes("pastos")}
          erroCentro={invalidos.includes("centro")}
          avisoPastos={semTamanho.length ? t("activities.semOTamanhoComVariosPastosCada", "{{pastos}} sem o tamanho. Com vários pastos, cada um precisa do tamanho.", { pastos: semTamanho.map((/** @type {any} */ a) => String(a.nome || "").toUpperCase()).join(", ") }) : null}
        />
      ) : null}
      <CardData rotulo={t("activities.data", "Data")} value={data} max={hoje || undefined} onChange={(v) => { setData(v); setDataMexida(true); setInvalidos((p) => p.filter((c) => c !== "data")); }} />
      <Cartao titulo={t("activities.operadorResponsavel", "Operador responsável")} testId="atividade-operador">
        <CampoEscolha
          rotulo={t("activities.operador", "Operador")}
          valor={operador.id}
          opcoes={operadores}
          onEscolher={(id) => {
            setOperador({ id, nome: operadores.find((o) => o.id === id)?.rotulo || "" });
            setInvalidos((p) => p.filter((c) => c !== "operador"));
          }}
          vazio={t("activities.escolherOOperador", "Escolher o operador")}
          erro={invalidos.includes("operador")}
          testId="atividade-operador-campo"
          dica={t("activities.pesquisarOperador", "Pesquisar operador…")}
          textoVazio={t("activities.nenhumOperador", "Nenhum operador")}
        />
      </Cartao>
      {iniciar ? null : (
        <Cartao titulo={semAreas ? (emHa ? t("activities.quantidadeFeitaHa", "Quantidade feita (ha)") : t("activities.quantidadeFeita", "Quantidade feita")) : emHa ? t("activities.areaFeitaHa", "Área feita (ha)") : t("activities.quantidadeFeita", "Quantidade feita")}>
          <Embrulho className="mk-ati__de">
            <CampoNumero rotulo={emHa && !semAreas ? t("activities.areaFeita", "Área feita") : t("activities.quantidade", "Quantidade")} placeholder={t("activities.opcional", "Opcional")} valor={quantidade} onMudar={(v) => { setQuantidade(v); setInvalidos((p) => p.filter((c) => c !== "quantidade")); }} erro={invalidos.includes("quantidade")} testId="atividade-area" />
            {emHa && alvo ? <TotalTravado texto={`${numeroBr(alvo)} ha`} rotulo={falta !== null ? t("activities.faltaNaEtapa", "Falta na etapa") : varios ? t("activities.areaDosPastos", "Área dos pastos") : t("activities.areaDoPasto", "Área do pasto")} /> : null}
          </Embrulho>
          {emHa && alvo ? (
            <BotaoDeTexto classeNoComputador="mk-ati__link" onClick={() => { setQuantidade(numeroNoCampo(alvo)); setInvalidos((p) => p.filter((c) => c !== "quantidade")); }} testId="atividade-usar-falta">
              {falta !== null ? t("activities.usarOQueFaltaHa", "Usar o que falta: {{alvo}} ha", { alvo: numeroBr(alvo) }) : varios ? t("activities.usarAAreaTodaHa", "Usar a área toda: {{alvo}} ha", { alvo: numeroBr(alvo) }) : t("activities.usarOPastoTodoHa", "Usar o pasto todo: {{alvo}} ha", { alvo: numeroBr(alvo) })}
            </BotaoDeTexto>
          ) : null}
          {passaDoPasto ? <Nota alerta>{varios ? t("activities.passaDaAreaDosPastosHa", "Passa da área dos pastos ({{tamanhoHa}} ha).", { tamanhoHa: numeroBr(tamanhoHa) }) : t("activities.passaDaAreaDoPastoHa", "Passa da área do pasto ({{tamanhoHa}} ha).", { tamanhoHa: numeroBr(tamanhoHa) })}</Nota> : null}
          {planejado ? (
            <LinhaDaChave testId="atividade-terminou" nome={t("activities.terminouAEtapa", "Terminou a etapa")} nota={terminou ? t("activities.aEtapaSaiDoPlanejamento", "A etapa sai do planejamento") : (sobra ? t("activities.aEtapaContinuaAbertaFaltando", "A etapa continua aberta, faltando {{sobra}} ha", { sobra: numeroBr(sobra) }) : t("activities.aEtapaContinuaAberta", "A etapa continua aberta"))}>
              <ToggleSwitch checked={terminou} onChange={(v) => setTerminouManual(Boolean(v))} ariaLabel={t("activities.terminouAEtapa", "Terminou a etapa")} />
            </LinhaDaChave>
          ) : null}
        </Cartao>
      )}

      {pedeProdutos ? (
      <Cartao titulo={<>{tn("activities.produtos2", "Produtos{{valor}}", { valor: produtos.length ? <span className="mk-ati__conta-tit">{produtos.length}</span> : null })}</>} testId="atividade-produtos">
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
          <Nota>{t("activities.nenhumProdutoCadaProdutoSaiDoEstoque", "Nenhum produto. Cada produto sai do estoque ao lançar.")}</Nota>
        )}
        <LancLoteAdicionar onClick={() => abrirItem("produtos", null)} testId="atividade-add-produto">{t("activities.adicionarProduto", "Adicionar produto")}</LancLoteAdicionar>
      </Cartao>
      ) : null}

      {pedeMaquinas ? (
      <Cartao titulo={<>{tn("activities.maquinas2", "Máquinas{{valor}}", { valor: maquinas.length ? <span className="mk-ati__conta-tit">{maquinas.length}</span> : null })}</>} testId="atividade-maquinas">
        {maquinas.length ? (
          <div className="mk-ati__linhas">
            {maquinas.map((m, k) => {
              const conta = contaDaMaquina(m, leituras.get(String(m.bem_id)), CONTA_EDITAVEL);
              // D-PROD-567: "Sem horas" só no horímetro; odômetro e ciclos dizem "Sem leitura".
              const medidor = textosDoMedidor(leituras.get(String(m.bem_id))?.info?.medidor_tipo || (dados.maquinas ?? []).find((/** @type {any} */ x) => String(x.id) === String(m.bem_id))?.medidor_tipo, conta.unidade);
              const marcado = invalidos.includes(`maquinas.${k}`);
              const faltaHora = faltandoNaMaquina(m, k, conta, HORAS_OPCIONAIS).length > 0;
              const implemento = m.implemento_bem_id ? ` · + ${String(m.implemento_nome || t("activities.implemento3", "implemento")).toUpperCase()}` : "";
              // O que a máquina fez: "JOÃO · GRADAGEM · 12 ha" (com o implemento no fim).
              const feito = [m.operador_nome ? String(m.operador_nome).toUpperCase() : "", m.servico_nome ? String(m.servico_nome).toUpperCase() : "", String(m.area_feita || "").trim() ? `${m.area_feita} ${unidadeFeita}` : ""]
                .filter(Boolean)
                .join(" · ");
              const subDaHora = conta.menorQueAnterior
                ? t("activities.horaInicialMenorQueAUltima", "Hora inicial menor que a última")
                : faltaHora
                  ? t("activities.confiraAHora", "Confira a hora")
                  : conta.semHoras
                    ? `${medidor.sem}${implemento}`
                    : m.implemento_bem_id
                      ? `+ ${String(m.implemento_nome || t("activities.implemento3", "implemento")).toUpperCase()}`
                      : t("activities.soAMaquina", "Só a máquina");
              return (
                <LinhaCurta
                  key={m.chave}
                  numero={k + 1}
                  nome={String(m.bem_nome || t("activities.maquina", "Máquina")).toUpperCase()}
                  sub={feito && !conta.menorQueAnterior && !faltaHora ? `${feito}${implemento}` : subDaHora}
                  tom={marcado ? "erro" : faltaHora || conta.menorQueAnterior ? "falta" : ""}
                  quantidade={conta.uso !== null && conta.uso > 0 ? `${numeroBr(conta.uso)} ${conta.unidade || "h"}` : ""}
                  onAbrir={() => abrirItem("maquinas", k)}
                  testId="atividade-linha-maquina"
                />
              );
            })}
          </div>
        ) : (
          <Nota>{t("activities.nenhumaMaquina", "Nenhuma máquina.")}</Nota>
        )}
        <LancLoteAdicionar onClick={() => abrirItem("maquinas", null)} disabled={maquinas.length >= MAQUINAS_MAX} testId="atividade-add-maquina">{maquinas.length ? t("activities.adicionarOutraMaquina", "Adicionar outra máquina") : t("activities.adicionarMaquina", "Adicionar máquina")}</LancLoteAdicionar>
      </Cartao>
      ) : null}

      {pedePessoas ? (
      <Cartao titulo={<>{tn("activities.maoDeObra2", "Mão de obra{{valor}}", { valor: pessoas.length ? <span className="mk-ati__conta-tit">{pessoas.length}</span> : null })}</>} testId="atividade-pessoas">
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
                  nome={String(p.parceiro_nome || t("activities.pessoa", "Pessoa")).toUpperCase()}
                  sub={sem ? t("activities.faltaAQuantidade", "Falta a quantidade") : diaria ? t("activities.porDiaria", "Por diária") : t("activities.porHora", "Por hora")}
                  tom={sem ? (marcado ? "erro" : "falta") : marcado ? "erro" : ""}
                  quantidade={sem ? "" : diaria ? t("activities.nDiarias", { one: "{{n}} diária", other: "{{n}} diárias" }, { count: q, n: numeroBr(q) }) : `${numeroBr(q)} h`}
                  onAbrir={() => abrirItem("mao_de_obra", k)}
                  testId="atividade-linha-pessoa"
                />
              );
            })}
          </div>
        ) : (
          <Nota>{t("activities.ninguemLancado", "Ninguém lançado.")}</Nota>
        )}
        <LancLoteAdicionar onClick={() => abrirItem("mao_de_obra", null)} disabled={pessoas.length >= MAO_DE_OBRA_MAX} testId="atividade-add-pessoa">{t("activities.adicionarPessoa", "Adicionar pessoa")}</LancLoteAdicionar>
      </Cartao>
      ) : null}

      {mais ? (
        <Cartao titulo={t("studio.maisCampos", "Mais campos")} testId="atividade-mais-campos">
          <mais.Bloco ref={maisRef} mais={mais} registro={editando ? apontamento : null} editando solto className="mk-ati__mais" rascunho={maisDigitado} />
          {varios ? <Nota>{t("activities.oMesmoValorVaiParaCadaPasto", "O mesmo valor vai para cada pasto, sem dividir.")}</Nota> : null}
        </Cartao>
      ) : null}
      <CardObservacoes value={observacao} onChange={setObservacao} />
      {invalidos.length ? <LancLoteAviso tom="vermelho" role="alert" data-testid="atividade-faltando">{t("activities.confiraOQueEstaMarcadoEmVermelho", "Confira o que está marcado em vermelho.")}</LancLoteAviso> : null}
      {erro ? <LancLoteAviso tom="vermelho" role="alert" data-testid="atividade-erro">{erro}</LancLoteAviso> : null}
      <LancLoteRodape onCancelar={onFechar} textoAcao={editando ? t("common.salvar", "Salvar") : t("activities.lancar", "Lançar")} textoEnviando={t("activities.gravando", "Gravando…")} enviando={enviando} tipoAcao="button" onAcao={confirmar} cancelarDesabilitado={enviando} />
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
  const s = subDoProduto({ deposito: linha.local_estoque_id ? nomeDep || t("activities.deposito", "Depósito") : "", quantidade: texto, unidade, produto, faltaSaldo, marcado });
  return <LinhaCurta numero={numero} nome={String(linha.produto_nome || produto?.nome || t("activities.produto", "Produto")).toUpperCase()} sub={s.texto} tom={s.tom} quantidade={s.quantidade} onAbrir={onAbrir} testId="atividade-linha-produto" />;
}
