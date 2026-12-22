/**
 * Corpo do comando atômico do rebanho (R2B-P1, D-PROD-101) a partir dos
 * formulários do Mapa. Funções puras: nada de rede, cache ou React.
 *
 * O navegador só DESCREVE a intenção (linhas, ids, pesos digitados). Cabeças,
 * categorias de destino, lotes de filhotes e derivados são decididos pelo
 * servidor numa transação — nada aqui é verdade sobre saldo.
 */

import { categoriaDoGrupo } from '@/domain/rebanho/nomeDoGrupo';
import { t } from '@/lib/i18n';
import { mostrarGravado } from '@/lib/i18n/gravados';

export const NASCIMENTO = 'Nascimento';
export const JUNCAO = 'Junção de Lotes';
export const MORTE = 'Morte';
export const ABATE = 'Abate';
export const PESAGEM = 'Pesagem';
export const MUDANCA_CATEGORIA = 'Mudança de Categoria';
export const RENOMEACAO_LOTE = 'Renomeação de Lote';
export const ALTERACAO_LOTE = 'Alteração de Lote';
export const ATRIBUICAO_LOTE = 'Atribuição de Lote';

const SEM_CATEGORIA = 'SEM CATEGORIA';

/** Política materna (PR168-R2) — espelho de `CATEGORIAS_MATERNAS` do servidor. */
export const CATEGORIAS_MATERNAS = Object.freeze(['Vaca 25 a 36 meses', 'Vaca + 36 meses', 'Novilha 13 a 24 meses']);
const semAcento = (v) => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toUpperCase();
/** Lote pode ser "categoria da mãe"? Categoria oficial de matriz E sexo Fêmea. */
export const ehLoteDeMatriz = (lote) =>
  CATEGORIAS_MATERNAS.some((c) => semAcento(c) === semAcento(lote?.categoria)) && semAcento(lote?.sexo) === 'FEMEA';

const numeroPositivo = (valor) => {
  const n = typeof valor === 'number' ? valor : parseFloat(String(valor ?? ''));
  return Number.isFinite(n) && n > 0 ? n : null;
};

/** Meio-dia UTC da data local (mesma convenção dos demais manejos). */
export const dataOperacional = (data) => `${String(data).slice(0, 10)}T12:00:00.000Z`;

const base = ({ tipo, empresaId, areaId, data, observacoes }) => ({
  tipo,
  empresa_id: empresaId,
  area_id: areaId,
  data_movimentacao: dataOperacional(data),
  ...(typeof observacoes === 'string' && observacoes.trim() ? { observacoes: observacoes.trim() } : {}),
});

/**
 * @param {{ empresaId: string, areaId: string, formData: { data_nascimento: string, observacoes?: string,
 *   linhas: Array<{ categoria_mae: string, quantidade: number, sexo: string, peso_medio?: number|null }> } }} p
 */
export const corpoNascimento = ({ empresaId, areaId, formData }) => ({
  ...base({ tipo: NASCIMENTO, empresaId, areaId, data: formData.data_nascimento, observacoes: formData.observacoes }),
  linhas: (formData.linhas || []).map((l) => ({
    sexo: l.sexo,
    categoria_mae: l.categoria_mae,
    quantidade: Number(l.quantidade),
    peso_medio_kg: numeroPositivo(l.peso_medio),
  })),
});

/**
 * Pesagem nos três modos do formulário. Cada lote recebe a SUA linha (lotes da
 * mesma categoria nunca viram "um lote só"). No modo por lote, só entram os
 * lotes com peso digitado — nada de peso da categoria como substituto.
 *
 * @param {{ empresaId: string, areaId: string, lotes: any[], formData: any }} p
 */
export const corpoPesagem = ({ empresaId, areaId, lotes, formData }) => {
  const elegiveis = (lotes || []).filter((l) => l?.status === 'Ativo' && Number(l.quantidade_cabecas) > 0 && l.area_atual_id === areaId);
  const modo = formData.modo === 'todos' ? 'todos' : formData.modo === 'por_lote' ? 'por_lote' : 'por_categoria';
  /** @type {Array<{lote_id: string, categoria?: string, peso_medio_kg: number}>} */
  const linhas = [];
  if (modo === 'por_lote') {
    for (const [loteId, valor] of Object.entries(formData.pesos_por_lote || {})) {
      const peso = numeroPositivo(valor);
      if (peso === null) continue;
      linhas.push({ lote_id: loteId, peso_medio_kg: peso });
    }
  } else {
    for (const categoria of formData.categorias_selecionadas || []) {
      const peso = numeroPositivo((formData.pesos_por_categoria || {})[categoria]);
      if (peso === null) continue;
      for (const lote of elegiveis.filter((l) => (l.categoria || SEM_CATEGORIA) === categoria)) {
        linhas.push({ lote_id: lote.id, ...(lote.categoria ? { categoria: lote.categoria } : {}), peso_medio_kg: peso });
      }
    }
  }
  return {
    ...base({ tipo: PESAGEM, empresaId, areaId, data: formData.data_pesagem, observacoes: formData.observacoes }),
    modo_pesagem: modo,
    linhas,
  };
};

/**
 * @param {{ empresaId: string, areaId: string, formData: { data_mudanca: string, observacoes?: string, mudancas: any[] }, loteIds?: string[] }} p
 */
export const corpoMudancaCategoria = ({ empresaId, areaId, formData, loteIds }) => ({
  ...base({ tipo: MUDANCA_CATEGORIA, empresaId, areaId, data: formData.data_mudanca, observacoes: formData.observacoes }),
  ...(Array.isArray(loteIds) && loteIds.length ? { lotes_selecionados: [...new Set(loteIds.filter(Boolean))].sort() } : {}),
  linhas: (formData.mudancas || []).map((m) => ({
    categoria_atual: m.categoria_atual,
    categoria_nova: m.categoria_nova,
    quantidade: Number(m.quantidade),
    ...(m.categoria_manejo_id_atual ? { categoria_manejo_id_atual: m.categoria_manejo_id_atual } : {}),
    ...(m.categoria_manejo_id_novo ? { categoria_manejo_id_novo: m.categoria_manejo_id_novo } : {}),
    peso_medio_kg: numeroPositivo(m.peso_medio),
  })),
});

/**
 * Baixa multi-lote — Morte/Abate (R2D-P1, D-PROD-105): UMA confirmação do
 * formulário (todas as categorias dela) vira UM corpo. Só categoria,
 * quantidade e os metadados digitados; lotes e distribuição são do servidor.
 * Pesos são TOTAIS da linha (como digitados), nunca por lote.
 * @param {{ tipo: 'Morte'|'Abate', empresaId: string, areaId: string, data: string, observacoes?: string,
 *   linhas: Array<Record<string, any>>, loteIds?: string[] }} p
 */
export const corpoBaixa = ({ tipo, empresaId, areaId, data, observacoes, linhas, loteIds }) => ({
  ...base({ tipo, empresaId, areaId, data, observacoes }),
  // Lotes que a tela mostrava: só filtro (o servidor relê e revalida cada um).
  ...(Array.isArray(loteIds) && loteIds.length ? { lotes_selecionados: [...new Set(loteIds.filter(Boolean))].sort() } : {}),
  linhas: (linhas || []).map((l) => {
    const linha = { categoria: l.categoria, quantidade: Number(l.quantidade) };
    if (tipo === MORTE) return { ...linha, causa_morte: l.causa_morte };
    const pv = numeroPositivo(l.peso_vivo_total);
    const pc = numeroPositivo(l.peso_carcaca_total);
    return {
      ...linha,
      ...(pv !== null ? { peso_vivo_total_kg: pv } : {}),
      ...(pc !== null ? { peso_carcaca_total_kg: pc } : {}),
      ...(l.destino ? { destino: l.destino } : {}),
      ...(l.destino && typeof l.destino_nome === 'string' && l.destino_nome.trim() ? { destino_nome: l.destino_nome.trim() } : {}),
    };
  }),
});

/**
 * Grupo do modelo novo (pasto + categoria, etapa 3A/4)? O servidor publica
 * `modelo: 'pasto_categoria'` só nesses itens; os do modelo antigo não têm `modelo`.
 * Nele não há "entrada" (lote_entrada_id/numero_lote nulos): a origem é só
 * rastreio automático (`origens`), nunca escolhida por ninguém.
 */
export const ehGrupoPastoCategoria = (item) => item?.modelo === 'pasto_categoria';

/** Movimento do comando "Identificador" (ponte da movimentação). */
export const IDENTIFICADOR = 'Identificador';

const textoAparado = (v) => (typeof v === 'string' ? v.trim() : '');

/**
 * Corpo do comando do identificador (etapa 4). `identificador: null` = remover.
 * Sigla e nome vão em maiúsculas (como o Cadastro de Lotes grava); campo vazio
 * não vai. Nenhum campo de origem: a origem é do servidor.
 * @param {{ empresaId: string, posicaoId: string, quantidade: number|string, data: string,
 *   identificador: { nome?: string, sigla?: string, cor?: string } | null, observacoes?: string }} p
 */
export const corpoIdentificador = ({ empresaId, posicaoId, quantidade, data, identificador, observacoes }) => {
  let ident = null;
  if (identificador) {
    const nome = textoAparado(identificador.nome).toUpperCase();
    const sigla = textoAparado(identificador.sigla).toUpperCase();
    const cor = textoAparado(identificador.cor);
    ident = { ...(nome ? { nome } : {}), ...(sigla ? { sigla } : {}), ...(cor ? { cor } : {}) };
  }
  return {
    empresa_id: empresaId,
    posicao_id: posicaoId,
    quantidade: Number(quantidade),
    data_movimentacao: String(data ?? '').slice(0, 10),
    identificador: ident,
    ...(typeof observacoes === 'string' && observacoes.trim() ? { observacoes: observacoes.trim() } : {}),
  };
};

/** Posição do ledger (R2E-P1) vinda do mapa, e não um Lote de cadastro? */
export const ehPosicaoDoLedger = (item) => item?.__posicao === true && typeof item?.id === 'string';

const ordemDasPosicoes = (a, b) => {
  const n = (p) => (/^\d+$/.test(String(p.numero_lote ?? '')) ? Number(p.numero_lote) : Number.POSITIVE_INFINITY);
  return n(a) - n(b) || String(a.numero_lote ?? '').localeCompare(String(b.numero_lote ?? '')) || String(a.id).localeCompare(String(b.id));
};

/**
 * Transferência no ledger (R2E-P1, D-PROD-107): UMA confirmação = UM corpo com
 * as posições e quantidades. "Mover todos" leva cada posição inteira; por
 * categoria, distribui pela ordem estável das posições (número do lote, id).
 * O servidor revalida tudo contra a linha do tempo; nada aqui é saldo.
 * @returns {{ corpo: Record<string, any>, faltando: Array<{categoria: string, faltam: number}> }}
 */
export const corpoTransferenciaLedger = ({ empresaId, areaDestinoId, data, posicoes, formData }) => {
  const ativas = (posicoes || []).filter((p) => ehPosicaoDoLedger(p) && Number(p.quantidade_cabecas) > 0);
  const qtd = new Map();
  const faltando = [];
  if (formData?.mover_todos === 'sim') {
    for (const p of ativas) qtd.set(p.id, Number(p.quantidade_cabecas));
  } else {
    for (const mov of formData?.movimentacoes || []) {
      let restante = Number(mov?.quantidade || 0);
      if (!(restante > 0)) continue;
      for (const p of ativas.filter((x) => semAcento(categoriaDoGrupo(x)) === semAcento(mov.categoria)).sort(ordemDasPosicoes)) {
        if (restante <= 0) break;
        const livre = Number(p.quantidade_cabecas) - (qtd.get(p.id) ?? 0);
        const q = Math.min(livre, restante);
        if (q <= 0) continue;
        qtd.set(p.id, (qtd.get(p.id) ?? 0) + q);
        restante -= q;
      }
      if (restante > 0) faltando.push({ categoria: mov.categoria, faltam: restante });
    }
  }
  return {
    corpo: {
      empresa_id: empresaId,
      area_destino_id: areaDestinoId,
      data_movimentacao: dataOperacional(data),
      itens: [...qtd.entries()].map(([posicao_id, quantidade]) => ({ posicao_id, quantidade })),
    },
    faltando,
  };
};

/** Lotes de matrizes considerados no nascimento (categoria/área; não é a mãe individual). */
export const idsDeMatrizesDoMovimento = (mov) => [
  ...new Set((Array.isArray(mov?.linhas) ? mov.linhas : []).flatMap((l) => (Array.isArray(l?.maes_lote_ids) ? l.maes_lote_ids : [])).filter((id) => typeof id === 'string' && id)),
];

/** Participantes de um movimento (agregado R2B ou simples): primário + `lote_ids` + efeitos. */
export const idsDeLotesDoMovimento = (mov) => {
  const ids = new Set();
  if (typeof mov?.lote_id === 'string' && mov.lote_id) ids.add(mov.lote_id);
  for (const id of Array.isArray(mov?.lote_ids) ? mov.lote_ids : []) if (typeof id === 'string' && id) ids.add(id);
  for (const ef of Array.isArray(mov?.efeito_servidor?.efeitos) ? mov.efeito_servidor.efeitos : []) {
    if (typeof ef?.lote_id === 'string' && ef.lote_id) ids.add(ef.lote_id);
  }
  return [...ids];
};

const kg = (v) => (typeof v === 'number' && Number.isFinite(v) ? `${Number(v.toFixed(2))} kg` : '—');

/** Linhas legíveis do movimento agregado para o histórico (uma string por linha). */
export const descreverLinhasDoMovimento = (mov) => {
  const linhas = Array.isArray(mov?.linhas) ? mov.linhas : [];
  if (mov?.tipo === NASCIMENTO) {
    return linhas.map(
      (l) => {
        const vars = { quantidade: l.quantidade, categoria_mae: mostrarGravado(l.categoria_mae, 'categoria'), categoria_filhote: mostrarGravado(l.categoria_filhote, 'categoria') };
        const nascidos = l.sexo === 'Macho'
          ? t("livestock.machosDeCategoria", "{{quantidade}} macho(s) de {{categoria_mae}} → {{categoria_filhote}}", vars)
          : t("livestock.femeasDeCategoria", "{{quantidade}} fêmea(s) de {{categoria_mae}} → {{categoria_filhote}}", vars);
        return `${nascidos}${l.peso_medio_kg ? ` (${kg(l.peso_medio_kg)})` : ''}${l.lote_criado ? t("livestock.loteNovoNoFim", " · lote novo") : ''}`;
      }
    );
  }
  if (mov?.tipo === PESAGEM) {
    return linhas.map(
      (l) => t("livestock.cab3", "{{lote_nome}} ({{quantidade_cabecas}} cab): {{peso_anterior_kg}} → {{peso_novo_kg}}{{valor}}", { lote_nome: l.lote_nome, quantidade_cabecas: l.quantidade_cabecas, peso_anterior_kg: kg(l.peso_anterior_kg), peso_novo_kg: kg(l.peso_novo_kg), valor: typeof l.ganho_kg === 'number' ? ` (${l.ganho_kg >= 0 ? '+' : ''}${kg(l.ganho_kg)})` : '' })
    );
  }
  if (mov?.tipo === JUNCAO) {
    const j = mov.juncao || {};
    const saida = linhas.map((l) => (typeof l.peso_medio_kg === 'number' ? t("livestock.cab2", "{{nome}} ({{quantidade}} cab, {{peso_medio_kg}}) → {{nome2}}", { nome: l.nome, quantidade: l.quantidade, peso_medio_kg: kg(l.peso_medio_kg), nome2: j.principal?.nome || mov.lote || t("livestock.lotePrincipal", "lote principal") }) : t("livestock.cabPesoDesconhecido", "{{nome}} ({{quantidade}} cab, peso desconhecido) → {{nome2}}", { nome: l.nome, quantidade: l.quantidade, nome2: j.principal?.nome || mov.lote || t("livestock.lotePrincipal", "lote principal") })));
    if (j.principal) {
      saida.push(t("livestock.cab", "{{nome}}: {{quantidade_antes}} → {{quantidade_depois}} cab", { nome: j.principal.nome, quantidade_antes: j.principal.quantidade_antes, quantidade_depois: j.principal.quantidade_depois }));
      saida.push(j.politica_peso === 'media_ponderada' ? t("livestock.pesoMedioAntesEDepois", "Peso médio: {{antes}} → {{depois}}", { antes: kg(j.principal.peso_antes_kg), depois: kg(j.principal.peso_depois_kg) }) : t("livestock.pesoMedioNaoDemonstravelAlgumLoteSem", "Peso médio não demonstrável (algum lote sem peso): ficou sem peso"));
    }
    return saida;
  }
  if ((mov?.tipo === MORTE || mov?.tipo === ABATE) && linhas.length && linhas.every((l) => Array.isArray(l?.distribuicao))) {
    return linhas.map((l) => {
      const dist = l.distribuicao.map((d) => t("livestock.nomeQuantidadeCab", "{{nome}} {{quantidade}} cab", { nome: d.nome, quantidade: d.quantidade })).join(', ');
      const extra =
        mov.tipo === MORTE
          ? l.causa_morte ? t("livestock.causaNoFim", " · causa: {{causa}}", { causa: mostrarGravado(l.causa_morte) }) : ''
          : [
              typeof l.peso_vivo_total_kg === 'number' ? t("livestock.pesoVivoTotal", "peso vivo total {{peso}}", { peso: kg(l.peso_vivo_total_kg) }) : null,
              typeof l.peso_carcaca_total_kg === 'number' ? t("livestock.carcacaTotal", "carcaça total {{peso}}", { peso: kg(l.peso_carcaca_total_kg) }) : null,
              l.destino ? t("livestock.destinoDaBaixa", "destino: {{destino}}", { destino: `${mostrarGravado(l.destino)}${l.destino_nome ? ` (${l.destino_nome})` : ''}` }) : null,
            ].filter(Boolean).map((parte) => ` · ${parte}`).join('');
      return t("livestock.quantidadeDeCategoriaPara", "{{quantidade}} de {{categoria}} → {{para}}", { quantidade: l.quantidade, categoria: mostrarGravado(l.categoria, 'categoria'), para: `${dist}${extra}` });
    });
  }
  if (mov?.tipo === MUDANCA_CATEGORIA) {
    return linhas.map((l) => {
      const partes = (l.partes || []).map((p) => (p.modo === 'total' ? t("livestock.noMesmoLote", "{{quantidade}} no mesmo lote", { quantidade: p.quantidade }) : t("livestock.paraLoteNovo", "{{quantidade}} para lote novo", { quantidade: p.quantidade }))).join(', ');
      return t("livestock.quantidadeDeCategoriaPara", "{{quantidade}} de {{categoria}} → {{para}}", { quantidade: l.quantidade, categoria: mostrarGravado(l.categoria_atual, 'categoria'), para: `${mostrarGravado(l.categoria_nova, 'categoria')}${l.categoria_manejo_nome ? ` (${l.categoria_manejo_nome})` : ''}${partes ? ` · ${partes}` : ''}` });
    });
  }
  return [];
};
