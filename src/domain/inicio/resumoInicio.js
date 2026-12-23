/**
 * D-PROD-504 — as contas da tela Início, sem rede e sem tela (testáveis à parte).
 *
 * Cada função recebe o que o servidor já devolve hoje (posições do rebanho, saldos por data, áreas, relatório do
 * estoque atual, produtos e tarefas) e devolve o que cada bloco desenha. Nada é inventado: sem dado, o bloco diz
 * que não há dado.
 */

import { somarUa } from '@/domain/pastagem/unidadeAnimal';
import { diasEntre } from '@/lib/diaCivil';
import { comSimbolo, dataPorExtenso, numeroNaTela } from '@/lib/regional/formato';
import { idiomaAtual, t } from '@/lib/i18n';
import { IDIOMA_PADRAO } from '@/lib/i18n/idiomas';
import { mostrarGravado } from '@/lib/i18n/gravados';

const num = (/** @type {unknown} */ v) => {
  const n = typeof v === 'number' ? v : Number.parseFloat(String(v ?? ''));
  return Number.isFinite(n) ? n : 0;
};

const ordemPt = (/** @type {string} */ a, /** @type {string} */ b) => a.localeCompare(b, 'pt-BR');

/** Nome da categoria de um grupo do rebanho (a de manejo; sem ela, a do cadastro). */
export const categoriaDoGrupo = (/** @type {any} */ item) =>
  String(item?.categoria_manejo_nome || mostrarGravado(item?.categoria, 'categoria') || '').trim() || t("common.semCategoria", "Sem categoria");

/**
 * Cabeças por categoria, da maior para a menor. Passando de `limite`, o resto vira "Outras".
 * @param {any[]} itens grupos de `GET /rebanho/posicoes`
 * @param {number} [limite]
 * @returns {{ nome: string, cabecas: number }[]}
 */
export const rebanhoPorCategoria = (itens, limite = 6) => {
  /** @type {Map<string, number>} */
  const soma = new Map();
  for (const item of Array.isArray(itens) ? itens : []) {
    const cabecas = num(item?.quantidade_cabecas);
    if (cabecas <= 0) continue;
    const nome = categoriaDoGrupo(item);
    soma.set(nome, (soma.get(nome) || 0) + cabecas);
  }
  const lista = [...soma.entries()]
    .map(([nome, cabecas]) => ({ nome, cabecas }))
    .sort((a, b) => b.cabecas - a.cabecas || ordemPt(a.nome, b.nome));
  if (lista.length <= limite) return lista;
  const resto = lista.slice(limite - 1).reduce((t, c) => t + c.cabecas, 0);
  return [...lista.slice(0, limite - 1), { nome: t("common.outras", "Outras"), cabecas: resto }];
};

/** @param {any[]} itens */
export const totalDeCabecas = (itens) =>
  (Array.isArray(itens) ? itens : []).reduce((t, item) => t + Math.max(0, num(item?.quantidade_cabecas)), 0);

/** Quantos grupos com cabeça e em quantos pastos diferentes. */
export const gruposEPastos = (/** @type {any[]} */ itens) => {
  const comCabeca = (Array.isArray(itens) ? itens : []).filter((i) => num(i?.quantidade_cabecas) > 0);
  const pastos = new Set(comCabeca.map((i) => i?.area_atual_id).filter(Boolean));
  return { grupos: comCabeca.length, pastos: pastos.size };
};

/** Data AAAA-MM-DD de `dias` atrás, no relógio do aparelho. */
export const diaIsoAtras = (/** @type {number} */ dias, agora = new Date()) => {
  const d = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() - dias);
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const dia = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${dia}`;
};

/** As datas da linha dos 30 dias: uma a cada 5 dias, da mais antiga para hoje (7 leituras). */
export const datasDaSerie = (agora = new Date()) => [30, 25, 20, 15, 10, 5, 0].map((d) => diaIsoAtras(d, agora));

/**
 * A régua do gráfico do rebanho: três marcas em números redondos (1.200 · 1.230 · 1.260) que cobrem todas as
 * leituras. O passo é 1, 2, 3 ou 5 vezes uma potência de 10, e nunca menor que 1% do rebanho, para uma cabeça a mais
 * não parecer um salto. Sem variação, a linha fica perto do meio.
 * @param {number[]} valores
 * @returns {{ min: number, max: number, marcas: number[] } | null} marcas de cima para baixo
 */
export const escalaDaSerie = (valores) => {
  const validos = (Array.isArray(valores) ? valores : []).filter((v) => Number.isFinite(v));
  if (!validos.length) return null;
  const menor = Math.min(...validos);
  const maior = Math.max(...validos);
  const passoMinimo = Math.max(1, maior * 0.01, (maior - menor) / 2);
  for (let potencia = 1; ; potencia *= 10) {
    for (const fator of [1, 2, 3, 5]) {
      const passo = fator * potencia;
      if (passo < passoMinimo) continue;
      let base = Math.floor(menor / passo) * passo;
      if (maior === menor) base = Math.max(0, base - passo);
      if (base + passo * 2 >= maior) return { min: base, max: base + passo * 2, marcas: [base + passo * 2, base + passo, base] };
    }
  }
};

/**
 * A linha do rebanho: os pontos (data, total) viram coordenadas do desenho.
 * D-PROD-567 (item 5): o X é pela DATA (`diasEntre`), não pela posição na lista: uma leitura que falhou deixa o
 * espaço dela, em vez de juntar os vizinhos e esticar o tempo. Sem datas válidas, volta ao espaço igual.
 * @param {{ data: string, total: number }[]} pontos
 * @param {{ largura: number, altura: number, escala?: { min: number, max: number } | null }} caixa com `escala`, a linha
 *   usa a régua (`escalaDaSerie`); sem ela, ocupa a altura toda com 15% de folga.
 */
export const caminhoDaSerie = (pontos, { largura, altura, escala = null }) => {
  const validos = (Array.isArray(pontos) ? pontos : []).filter((p) => Number.isFinite(p?.total));
  if (validos.length < 2) return null;
  const vao = diasEntre(validos[0].data, validos[validos.length - 1].data);
  const pelaData = vao != null && vao > 0 && validos.every((p) => diasEntre(validos[0].data, p.data) != null);
  const valores = validos.map((p) => p.total);
  let min = Math.min(...valores);
  let max = Math.max(...valores);
  if (max === min) {
    min -= 1;
    max += 1;
  }
  const folga = (max - min) * 0.15;
  min = escala ? escala.min : min - folga;
  max = escala ? escala.max : max + folga;
  const passo = largura / (validos.length - 1);
  const coords = validos.map((p, i) => ({
    x: Number((pelaData ? (/** @type {number} */ (diasEntre(validos[0].data, p.data)) / /** @type {number} */ (vao)) * largura : i * passo).toFixed(1)),
    y: Number((altura - ((p.total - min) / (max - min)) * altura).toFixed(1)),
  }));
  const linha = coords.map((c, i) => `${i ? 'L' : 'M'}${c.x} ${c.y}`).join(' ');
  return { linha, ultimo: coords[coords.length - 1], coords };
};

/**
 * D-PROD-567 (item 5): o rótulo do último ponto da linha — "hoje" só se ele É o dia de hoje; senão, o dia real dele
 * (a leitura de hoje pode ter falhado).
 * @param {{ data: string }|undefined} ultimo
 * @param {string} hoje AAAA-MM-DD
 */
export const rotuloDoUltimoPonto = (ultimo, hoje) => (ultimo?.data && ultimo.data === hoje ? t("livestock.hoje", "hoje") : diaCurto(ultimo?.data ?? null));

/**
 * D-PROD-567 (item 5): o intervalo real da variação do rebanho — " no mês" quando vai de 30 dias atrás até hoje;
 * com leituras que falharam nas pontas, " em N dias". Menos de 2 pontos → null.
 * @param {{ data: string }[]} pontos
 * @returns {string|null}
 */
export const periodoDaVariacao = (pontos) => {
  if (!Array.isArray(pontos) || pontos.length < 2) return null;
  const dias = diasEntre(pontos[0].data, pontos[pontos.length - 1].data);
  if (dias == null) return null;
  if (dias >= 30) return t("common.noMes", " no mês");
  return t("common.emDias", { one: " em {{count}} dia", other: " em {{count}} dias" }, { count: dias });
};

/** As quatro faixas do pasto, na ordem da barra, com o nome que a pessoa lê. */
export const FAIXAS_DE_OCUPACAO = Object.freeze([
  { status: 'Disponível', get nome() { return t("common.emDescanso", "Em descanso"); }, cor: 'var(--mk-inicio-descanso)' },
  { status: 'Médio', get nome() { return t("common.ocupacaoMedia", "Médio"); }, cor: 'var(--mk-inicio-medio)' },
  { status: 'Alto', get nome() { return t("common.ocupacaoAlta", "Alto"); }, cor: 'var(--mk-inicio-alto)' },
  { status: 'Sobrepastoreado', get nome() { return t("common.acimaDaCapacidade", "Acima da capacidade"); }, cor: 'var(--mk-inicio-acima)' },
]);

/**
 * Ocupação dos pastos da fazenda: quantos em cada faixa e os três mais carregados.
 *
 * A carga é UA ÷ capacidade (a capacidade do pasto é em UA): a UA vem dos grupos do rebanho no pasto
 * (cabeças × peso médio ÷ 450, a mesma conta do mapa, `somarUa`). Pasto sem peso conhecido fica fora do ranking.
 * @param {any[]} areas `GET /areas-pastagem` (todas do cliente — o recorte da fazenda é aqui)
 * @param {string|null} empresaId
 * @param {any[]} [grupos] grupos de `GET /rebanho/posicoes` (com `area_atual_id`)
 */
export const ocupacaoDosPastos = (areas, empresaId, grupos = []) => {
  const daFazenda = (Array.isArray(areas) ? areas : []).filter(
    (a) => a && !a.excluido && a.ativo !== false && (!empresaId || !a.empresa_id || a.empresa_id === empresaId),
  );
  /** @type {Record<string, number>} */
  const contagem = Object.fromEntries(FAIXAS_DE_OCUPACAO.map((f) => [f.status, 0]));
  for (const a of daFazenda) {
    const status = FAIXAS_DE_OCUPACAO.some((f) => f.status === a.status_ocupacao) ? a.status_ocupacao : 'Disponível';
    contagem[status] += 1;
  }
  /** @type {Map<string, any[]>} */
  const porArea = new Map();
  for (const g of Array.isArray(grupos) ? grupos : []) {
    if (!g?.area_atual_id) continue;
    if (!porArea.has(g.area_atual_id)) porArea.set(g.area_atual_id, []);
    /** @type {any[]} */ (porArea.get(g.area_atual_id)).push(g);
  }
  const maisCarregados = daFazenda
    .map((a) => {
      const capacidade = num(a.capacidade_maxima);
      const hectares = num(a.tamanho_hectares);
      const { ua, medidos } = somarUa(porArea.get(a.id) || []);
      return {
        id: a.id,
        nome: String(a.nome || a.nome_area || t("livestock.pasto3", "Pasto")),
        carga: capacidade > 0 && medidos > 0 ? ua / capacidade : null,
        uaPorHa: hectares > 0 && medidos > 0 ? ua / hectares : null,
      };
    })
    .filter((a) => a.carga !== null && /** @type {number} */ (a.carga) > 0)
    .sort((a, b) => /** @type {number} */ (b.carga) - /** @type {number} */ (a.carga))
    .slice(0, 3);
  return { total: daFazenda.length, contagem, maisCarregados };
};

/**
 * Estoque: valor por categoria (as maiores; o resto em "Outros"), zerados e abaixo do mínimo.
 * @param {any} relatorio `GET /estoque/relatorio/estoque-atual` (com os produtos sem saldo)
 * @param {any[]} produtos o cadastro, para o estoque mínimo
 * @param {string|null} empresaId
 */
export const resumoDoEstoque = (relatorio, produtos, empresaId, limite = 5) => {
  const categorias = (Array.isArray(relatorio?.categorias) ? relatorio.categorias : [])
    .map((c) => ({ nome: String(c.categoria || t("common.semCategoria", "Sem categoria")), valor: num(c.valor), produtos: num(c.produtos) }))
    .filter((c) => c.valor > 0)
    .sort((a, b) => b.valor - a.valor || ordemPt(a.nome, b.nome));
  const porValor =
    categorias.length <= limite
      ? categorias
      : [
          ...categorias.slice(0, limite - 1),
          { nome: t("common.outros", "Outros"), valor: categorias.slice(limite - 1).reduce((t, c) => t + c.valor, 0), produtos: 0 },
        ];
  /** @type {Map<string, { nome: string, unidade: string, saldo: number }>} */
  const saldoPorProduto = new Map();
  for (const c of Array.isArray(relatorio?.categorias) ? relatorio.categorias : []) {
    for (const i of Array.isArray(c.itens) ? c.itens : []) {
      saldoPorProduto.set(i.produto_id, { nome: String(i.nome || ''), unidade: String(i.unidade || ''), saldo: num(i.saldo) });
    }
  }
  /** @type {{ nome: string, situacao: 'zerado'|'abaixo', saldo: number, unidade: string }[]} */
  const alertas = [];
  for (const p of Array.isArray(produtos) ? produtos : []) {
    if (!p || p.excluido || p.ativo === false) continue;
    if (empresaId && p.empresa_id && p.empresa_id !== empresaId) continue;
    const minimo = num(p.estoque_minimo);
    if (minimo <= 0) continue;
    const s = saldoPorProduto.get(p.id);
    const saldo = s ? s.saldo : 0;
    const nome = s?.nome || String(p.nome_produto || p.nome || t("inventory.produto", "Produto"));
    const unidade = s?.unidade || '';
    if (saldo <= 0) alertas.push({ nome, situacao: 'zerado', saldo: 0, unidade });
    else if (saldo < minimo) alertas.push({ nome, situacao: 'abaixo', saldo, unidade });
  }
  alertas.sort((a, b) => Number(a.situacao === 'abaixo') - Number(b.situacao === 'abaixo') || ordemPt(a.nome, b.nome));
  const produtosComSaldo = [...saldoPorProduto.values()].filter((s) => s.saldo > 0).length;
  return { total: num(relatorio?.total?.valor ?? relatorio?.total), produtosComSaldo, porValor, alertas: alertas.slice(0, 4), totalDeAlertas: alertas.length };
};

/**
 * Peso projetado de hoje × objetivo, por categoria (média pesada pelas cabeças).
 * @param {any[]} itens grupos de `GET /rebanho/posicoes`
 * @returns {{ nome: string, pesoKg: number, objetivoKg: number|null, data: string|null, gmd: number|null, cabecas: number }[]}
 */
export const pesoPorCategoria = (itens, limite = 4) => {
  /** @type {Map<string, { cab: number, peso: number, cabObj: number, obj: number, data: string|null, cabGmd: number, gmd: number }>} */
  const soma = new Map();
  for (const item of Array.isArray(itens) ? itens : []) {
    const p = item?.projecao_peso;
    const cab = num(item?.quantidade_cabecas);
    if (!p?.disponivel || cab <= 0 || num(p.peso_kg) <= 0) continue;
    const nome = categoriaDoGrupo(item);
    const s = soma.get(nome) || { cab: 0, peso: 0, cabObj: 0, obj: 0, data: null, cabGmd: 0, gmd: 0 };
    s.cab += cab;
    s.peso += num(p.peso_kg) * cab;
    if (num(p.peso_objetivo_kg) > 0) {
      s.cabObj += cab;
      s.obj += num(p.peso_objetivo_kg) * cab;
      const data = typeof p.data_prevista_objetivo === 'string' ? p.data_prevista_objetivo.slice(0, 10) : null;
      if (data && (!s.data || data > s.data)) s.data = data;
    }
    if (p.gmd_hoje_kg != null && Number.isFinite(num(p.gmd_hoje_kg))) {
      s.cabGmd += cab;
      s.gmd += num(p.gmd_hoje_kg) * cab;
    }
    soma.set(nome, s);
  }
  return [...soma.entries()]
    .map(([nome, s]) => ({
      nome,
      cabecas: s.cab,
      pesoKg: s.peso / s.cab,
      objetivoKg: s.cabObj ? s.obj / s.cabObj : null,
      data: s.data,
      gmd: s.cabGmd ? s.gmd / s.cabGmd : null,
    }))
    .sort((a, b) => b.cabecas - a.cabecas || ordemPt(a.nome, b.nome))
    .slice(0, limite);
};

/**
 * D-PROD-567 (item 4): GMD médio do rebanho, com TODOS os grupos (não só as 4 maiores categorias do cartão),
 * ponderado pelas cabeças que TÊM GMD: Σ (gmd_hoje_kg × cabeças) ÷ Σ cabeças com GMD. Mesmos grupos de
 * `pesoPorCategoria` (projeção disponível, cabeças e peso). Nenhum com GMD → null.
 * @param {any[]} itens grupos de `GET /rebanho/posicoes`
 * @returns {number|null}
 */
export const gmdMedioDoRebanho = (itens) => {
  let cabecas = 0;
  let soma = 0;
  for (const item of Array.isArray(itens) ? itens : []) {
    const p = item?.projecao_peso;
    const cab = num(item?.quantidade_cabecas);
    if (!p?.disponivel || cab <= 0 || num(p.peso_kg) <= 0) continue;
    if (p.gmd_hoje_kg == null || !Number.isFinite(Number(p.gmd_hoje_kg))) continue;
    cabecas += cab;
    soma += num(p.gmd_hoje_kg) * cab;
  }
  return cabecas > 0 ? soma / cabecas : null;
};

const ESTADOS_FECHADOS = ['concluida', 'concluída', 'cancelada'];
const fechada = (/** @type {any} */ t) => ESTADOS_FECHADOS.includes(String(t?.status || '').trim().toLowerCase());

/**
 * As tarefas de hoje (por hora) e quantas estão atrasadas.
 * @param {any[]} tarefas `GET /lancamentos-tarefa` (todas do cliente — o recorte da fazenda é aqui)
 * @param {string|null} empresaId
 * @param {string} hoje AAAA-MM-DD
 * @param {(t: any) => boolean} estaAtrasada a regra do servidor (src/lib/tarefas/regrasDaTarefa.js)
 */
export const tarefasDeHoje = (tarefas, empresaId, hoje, estaAtrasada, limite = 4) => {
  const abertas = (Array.isArray(tarefas) ? tarefas : []).filter(
    (t) => t && !t.excluido && !fechada(t) && (!empresaId || !t.empresa_id || t.empresa_id === empresaId),
  );
  const atrasadas = abertas.filter((t) => estaAtrasada(t));
  const deHoje = abertas
    .filter((t) => String(t.data_prevista || '').slice(0, 10) === hoje)
    .sort((a, b) => String(a.hora_prevista || '99').localeCompare(String(b.hora_prevista || '99')));
  const lista = [...deHoje, ...atrasadas.filter((t) => !deHoje.includes(t))].slice(0, limite);
  return {
    atrasadas: atrasadas.length,
    deHoje: deHoje.length,
    lista: lista.map((tarefa) => ({
      id: tarefa.id,
      titulo: String(tarefa.titulo || tarefa.tipo_tarefa_nome || t("activities.tarefa3", "Tarefa")),
      quando: atrasadas.includes(tarefa) ? t("maps.atrasada", "atrasada") : String(tarefa.hora_prevista || '').slice(0, 5) || t("common.hojeMinusculo", "hoje"),
      atrasada: atrasadas.includes(tarefa),
    })),
  };
};

/** "1.248" */
export const inteiro = (/** @type {number} */ n) => numeroNaTela(Math.round(n));

/** 86400 → { valor: "R$ 86,4", unidade: "mil" }: no número grande do resumo, a unidade vai pequena ao lado. */
export const partesDoValor = (/** @type {number} */ v) => {
  const curto = (/** @type {number} */ n) => comSimbolo(numeroNaTela(n, { maximumFractionDigits: 1 }));
  if (Math.abs(v) >= 1e6) return { valor: curto(v / 1e6), unidade: t("common.milhoesCurto", "mi") };
  if (Math.abs(v) >= 1e3) return { valor: curto(v / 1e3), unidade: t("common.milCurto", "mil") };
  return { valor: comSimbolo(numeroNaTela(Math.round(v))), unidade: '' };
};

/** "R$ 37,1 mil" / "R$ 912" / "R$ 1,2 mi" */
export const reaisCurto = (/** @type {number} */ v) => {
  const { valor, unidade } = partesDoValor(v);
  return unidade ? `${valor} ${unidade}` : valor;
};

/** "segunda-feira, 21 de dezembro" */
export const diaPorExtenso = (agora = new Date()) =>
  dataPorExtenso(agora, { weekday: 'long', day: 'numeric', month: 'long' });

const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
/** "2026-02-12" → "12 de fev" */
export const diaCurto = (/** @type {string|null} */ iso) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
  if (!m) return '';
  return idiomaAtual() === IDIOMA_PADRAO ? `${Number(m[3])} de ${MESES[Number(m[2]) - 1]}` : dataPorExtenso(new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])), { day: 'numeric', month: 'short' });
};
