import { t } from "@/lib/i18n";
/**
 * D-PROD-429 — os manejos do rebanho feitos SEM internet, aplicados por cima da lista de grupos (pasto × categoria)
 * que o servidor mandou, para o mapa, o resumo e os formulários já contarem com eles.
 *
 * Puro: não lê fila nem grava nada. Quem chama passa os grupos (a cópia do servidor) e os manejos que esperam envio,
 * na ordem em que foram feitos. A cópia do aparelho continua só com o que o servidor respondeu: excluir um manejo da
 * fila desfaz o efeito na tela, e a lista nova do servidor entra no lugar quando ele confirma.
 *
 * Espelha as regras do servidor (`backend/src/modules/rebanhoLedger/rebanhoLedgerPastoCategoria.js`) o bastante para
 * a tela; quem decide é o servidor:
 *  - o destino é o grupo do MESMO molde (categoria, categoria de manejo, sexo, identificador, lote) no pasto de destino;
 *    sem ele, nasce um grupo novo — com o id provisório que `referencia` dá (o motor troca pelo id real quando o manejo anterior sobe);
 *  - a saída escolhe os grupos da categoria em ordem de id (como o servidor);
 *  - o peso do destino é a média ponderada; peso desconhecido entre os que têm cabeças deixa o peso desconhecido;
 *  - a procedência (`origens`) sai na proporção do que o grupo tinha (maiores restos levam o arredondamento).
 */

/** Categoria dos bezerros do nascimento, por sexo (a mesma do servidor: é dado, não se traduz). */
export const CATEGORIA_DO_NASCIDO = Object.freeze({ Macho: 'Bezerro 0 a 12 meses', 'Fêmea': 'Bezerra 0 a 12 meses' });

/** Os quatro comandos do rebanho que podem esperar envio. */
export const COMANDOS_DO_REBANHO = Object.freeze(['transferencia', 'baixa', 'manejo', 'identificador']);

/** @param {unknown} v */
const aparado = (v) => (typeof v === 'string' ? v.trim() : v === null || v === undefined ? '' : String(v).trim());

/** Sem acento, aparado, em maiúsculas (para comparar categoria e sexo). @param {unknown} v */
export const normalizar = (v) =>
  aparado(v)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase();

/**
 * O identificador do grupo como o servidor o compara: a sigla e, sem sigla, o nome; vazio = sem identificador.
 * @param {{ identificador_sigla?: unknown, identificador_nome?: unknown } | null | undefined} g
 */
export const identificadorDoGrupo = (g) => aparado(g?.identificador_sigla).toUpperCase() || aparado(g?.identificador_nome).toUpperCase() || '';

/**
 * Chave do grupo no pasto. Sem ponto: vai dentro do caminho da referência ao resultado (`grupos.<chave>`), que o motor
 * separa por pontos. A categoria de manejo entra quando é conhecida: duas categorias da mesma faixa são dois grupos no
 * servidor. Sem ela, a chave é a de sempre — o grupo sem categoria de manejo, o nascimento (quem escolhe a categoria é
 * o servidor) e os manejos que o app de antes já deixou guardados na fila.
 * @param {unknown} areaId
 * @param {{ categoria?: unknown, sexo?: unknown, identificador_sigla?: unknown, identificador_nome?: unknown, lote_operacional_id?: unknown, categoria_manejo_id?: unknown }} molde
 */
export const chaveDoGrupo = (areaId, molde) =>
  encodeURIComponent([
    aparado(areaId),
    normalizar(molde?.categoria),
    normalizar(molde?.sexo),
    identificadorDoGrupo(molde),
    aparado(molde?.lote_operacional_id),
    ...(aparado(molde?.categoria_manejo_id) ? [aparado(molde?.categoria_manejo_id)] : []),
  ].join('|')).replace(
    /\./g,
    '%2E'
  );

/** A chave sem a categoria de manejo (a de sempre). @param {unknown} areaId @param {any} molde */
const chaveSemCategoriaDeManejo = (areaId, molde) => chaveDoGrupo(areaId, { ...molde, categoria_manejo_id: null });

/**
 * Os grupos que a resposta do servidor trouxe, pela chave do aparelho → id. Vai junto com o resultado guardado do
 * manejo: o manejo seguinte, feito sem internet num grupo que ainda não existia, cita `grupos.<chave>` e recebe o id real.
 * @param {any} resposta
 * @returns {Record<string, string>}
 */
export const gruposDaResposta = (resposta) => {
  /** @type {Record<string, string>} */
  const grupos = {};
  /** @type {Map<string, any[]>} */
  const porChaveSemCategoria = new Map();
  const lista = Array.isArray(resposta?.posicoes) ? resposta.posicoes : Array.isArray(resposta?.lotes) ? resposta.lotes : [];
  for (const g of lista) {
    if (!g?.id) continue;
    if (aparado(g.categoria_manejo_id)) grupos[chaveDoGrupo(g.area_atual_id, g)] = String(g.id);
    const semCategoria = chaveSemCategoriaDeManejo(g.area_atual_id, g);
    porChaveSemCategoria.set(semCategoria, [...(porChaveSemCategoria.get(semCategoria) ?? []), g]);
  }
  // A chave sem a categoria (nascimento, grupo sem categoria e filas de antes): o grupo com cabeças. Com duas
  // categorias com cabeças ela não diz qual é: fica de fora, e o manejo que a cita vai para "precisa de atenção" em vez
  // de tirar o gado da categoria errada.
  for (const [chave, doMolde] of porChaveSemCategoria) {
    const comCabecas = doMolde.filter((g) => Number(g.quantidade_cabecas) > 0);
    const candidatos = comCabecas.length ? comCabecas : doMolde.slice(0, 1);
    const achado = candidatos.find((g) => !aparado(g.categoria_manejo_id)) ?? (candidatos.length === 1 ? candidatos[0] : null);
    if (achado) grupos[chave] = String(achado.id);
  }
  return grupos;
};

/**
 * Peso médio de várias entradas `[cabeças, peso]`: média ponderada; peso desconhecido entre as que têm cabeças deixa
 * o resultado desconhecido (como o servidor, `combinarPesos`).
 * @param {Array<[number, unknown]>} entradas
 * @returns {number|null}
 */
export const combinarPesos = (entradas) => {
  let cabecas = 0;
  let soma = 0;
  for (const [qtd, peso] of entradas) {
    const q = Number(qtd);
    if (!(q > 0)) continue;
    const p = Number(peso);
    if (peso === null || peso === undefined || !(p > 0)) return null;
    cabecas += q;
    soma += q * p;
  }
  return cabecas > 0 ? Math.round((soma / cabecas) * 10000) / 10000 : null;
};

/**
 * Tira `quantidade` cabeças da procedência, na proporção de cada uma (maiores restos levam o arredondamento).
 * @param {any[]} origens @param {number} quantidade
 * @returns {{ ficam: any[], saem: any[] }}
 */
export const repartirOrigens = (origens, quantidade) => {
  const lista = (Array.isArray(origens) ? origens : []).filter((o) => Number(o?.cabecas) > 0);
  const total = lista.reduce((s, o) => s + Number(o.cabecas), 0);
  if (!total || !(quantidade > 0)) return { ficam: lista.map((o) => ({ ...o })), saem: [] };
  const alvo = Math.min(quantidade, total);
  const partes = lista.map((o, i) => {
    const exato = (Number(o.cabecas) * alvo) / total;
    return { i, inteiro: Math.floor(exato), resto: exato - Math.floor(exato) };
  });
  let faltam = alvo - partes.reduce((s, p) => s + p.inteiro, 0);
  [...partes]
    .sort((a, b) => b.resto - a.resto || a.i - b.i)
    .forEach((p) => {
      if (faltam > 0) {
        p.inteiro += 1;
        faltam -= 1;
      }
    });
  const saem = [];
  const ficam = [];
  for (const p of partes) {
    const o = lista[p.i];
    if (p.inteiro > 0) saem.push({ ...o, cabecas: p.inteiro });
    if (Number(o.cabecas) - p.inteiro > 0) ficam.push({ ...o, cabecas: Number(o.cabecas) - p.inteiro });
  }
  return { ficam, saem };
};

/** @param {any[]} destino @param {any[]} entrando */
const somarOrigens = (destino, entrando) => {
  const lista = (Array.isArray(destino) ? destino : []).map((o) => ({ ...o }));
  for (const o of entrando) {
    const igual = lista.find((d) => d.origem_id === o.origem_id);
    if (igual) igual.cabecas = Number(igual.cabecas) + Number(o.cabecas);
    else lista.push({ ...o });
  }
  return lista;
};

/** Nome do grupo como o servidor monta: "Pasto · Categoria[ · IDENT]". @param {any} g */
const nomeDoGrupo = (g) => {
  const partes = [aparado(g.area_atual_nome) || 'Pasto', aparado(g.categoria) || 'Sem categoria'];
  const ident = identificadorDoGrupo(g);
  if (ident) partes.push(ident);
  return partes.join(' · ');
};

/** O molde do grupo (o que o destino herda). @param {any} g */
const moldeDe = (g) => ({
  empresa_id: g.empresa_id ?? null,
  lote_operacional_id: g.lote_operacional_id ?? null,
  lote_operacional_nome: g.lote_operacional_nome ?? null,
  categoria: g.categoria ?? null,
  sexo: g.sexo ?? null,
  categoria_manejo_id: g.categoria_manejo_id ?? null,
  categoria_manejo_nome: g.categoria_manejo_nome ?? null,
  identificador_nome: g.identificador_nome ?? null,
  identificador_sigla: g.identificador_sigla ?? null,
  identificador_cor: g.identificador_cor ?? null,
  sistema_produtivo: g.sistema_produtivo ?? null,
});

/** Ordem de escolha dos grupos na saída (a do servidor: por id). @param {any} a @param {any} b */
const porId = (a, b) => (String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0);

/**
 * @typedef {{ comando: string, corpo: Record<string, any>, tela?: Record<string, any> }} ManejoNoAparelho
 *   `tela`: o que só a tela usa (nomes dos pastos, rótulo); não vai ao servidor.
 */

/**
 * Aplica os manejos que esperam envio por cima dos grupos do servidor.
 *
 * @param {any[]} grupos a lista do servidor (`GET /rebanho/posicoes`, só os com cabeças)
 * @param {Array<{ operationId: string, payload: ManejoNoAparelho }>} manejos na ordem em que foram feitos
 * @param {{ referencia: (operationId: string, caminho: string) => string }} opcoes
 *   `referencia`: o id provisório de um grupo que nasce com o manejo (o motor troca pelo id real no envio)
 * @returns {any[]} os grupos com cabeças; os mexidos levam `_aguardandoEnvio: true`
 */
export const aplicarManejosNoAparelho = (grupos, manejos, { referencia }) => {
  const base = Array.isArray(grupos) ? grupos : [];
  if (!Array.isArray(manejos) || !manejos.length) return base;
  /** @type {any[]} */
  const lista = base.map((g) => ({ ...g, origens: Array.isArray(g?.origens) ? g.origens.map((/** @type {any} */ o) => ({ ...o })) : g?.origens }));
  /** @type {Map<string, any>} */
  const doId = new Map(lista.map((g) => [String(g.id), g]));
  /** @type {Set<any>} */
  const mexidos = new Set();
  /** Grupos cujo peso por cabeça mudou: a projeção do servidor não vale mais. */
  /** @type {Set<any>} */
  const pesoMudou = new Set();

  /**
   * @param {unknown} areaId @param {any} molde @param {string} operationId @param {string|null} areaNome @param {string|null} data
   * @param {boolean} [servidorEscolhe] a categoria de manejo do destino é o servidor que escolhe (nascimento, mudança sem
   *   a categoria do cadastro): vale o primeiro grupo do mesmo molde com cabeças. Sem isso, só o da MESMA categoria.
   */
  const acharOuCriar = (areaId, molde, operationId, areaNome, data, servidorEscolhe = false) => {
    const chave = chaveDoGrupo(areaId, molde);
    const semCategoria = chaveSemCategoriaDeManejo(areaId, molde);
    const iguais = lista.filter((g) => chaveSemCategoriaDeManejo(g.area_atual_id, g) === semCategoria);
    const achado = servidorEscolhe
      ? iguais.find((g) => Number(g.quantidade_cabecas) > 0) ?? iguais[0]
      : iguais.find((g) => !g._categoriaManejoDoServidor && aparado(g.categoria_manejo_id) === aparado(molde.categoria_manejo_id));
    if (achado) return achado;
    const id = referencia(operationId, `grupos.${chave}`);
    const novo = {
      ...moldeDe(molde),
      id,
      posicao_id: id,
      modelo: 'pasto_categoria',
      __posicao: true,
      lote_entrada_id: null,
      origem: null,
      numero_lote: null,
      linhagem: [],
      area_atual_id: areaId,
      area_atual_nome: areaNome ?? null,
      quantidade_cabecas: 0,
      peso_medio_kg: null,
      status: 'Ativo',
      data_entrada: data ?? null,
      origens: [],
      projecao_peso: null,
      _grupoNovoNoAparelho: true,
      ...(servidorEscolhe ? { _categoriaManejoDoServidor: true } : {}),
    };
    lista.push(novo);
    doId.set(String(id), novo);
    // O manejo guardado pelo app de antes cita este grupo pela chave sem a categoria de manejo.
    const idDeAntes = String(referencia(operationId, `grupos.${semCategoria}`));
    if (!doId.has(idDeAntes)) doId.set(idDeAntes, novo);
    return novo;
  };

  /**
   * Passa cabeças de um grupo para outro.
   * @param {any} de @param {any} para @param {number} quantidade @param {unknown} [pesoInformado] peso de quem entra
   * @returns {number} quantas passaram
   */
  const mover = (de, para, quantidade, pesoInformado = undefined) => {
    const q = Math.min(Math.max(0, Math.floor(Number(quantidade) || 0)), Math.max(0, Number(de.quantidade_cabecas) || 0));
    if (!(q > 0) || de === para) return 0;
    const pesoQueEntra = pesoInformado !== undefined && pesoInformado !== null ? pesoInformado : de.peso_medio_kg;
    const pesoAntes = para.peso_medio_kg;
    // Como o servidor: grupos que se juntam ficam com a data da última pesagem da maior parte.
    if (de.sem_pesar_desde && q > (Number(para.quantidade_cabecas) || 0)) para.sem_pesar_desde = de.sem_pesar_desde;
    para.peso_medio_kg = combinarPesos([
      [Number(para.quantidade_cabecas) || 0, para.peso_medio_kg],
      [q, pesoQueEntra],
    ]);
    if (para.peso_medio_kg !== pesoAntes || !(Number(para.quantidade_cabecas) > 0)) pesoMudou.add(para);
    const { ficam, saem } = repartirOrigens(de.origens, q);
    if (Array.isArray(de.origens)) de.origens = ficam;
    para.origens = somarOrigens(para.origens, saem);
    de.quantidade_cabecas = (Number(de.quantidade_cabecas) || 0) - q;
    para.quantidade_cabecas = (Number(para.quantidade_cabecas) || 0) + q;
    mexidos.add(de);
    mexidos.add(para);
    return q;
  };

  /** Os grupos com cabeças de uma categoria no pasto, na ordem em que o servidor os escolhe. */
  const daCategoriaNoPasto = (/** @type {unknown} */ areaId, /** @type {unknown} */ categoria, /** @type {Set<string>|null} */ so = null) =>
    lista
      .filter(
        (g) =>
          String(g.area_atual_id) === String(areaId) &&
          normalizar(g.categoria) === normalizar(categoria) &&
          Number(g.quantidade_cabecas) > 0 &&
          (!so || so.has(String(g.id)))
      )
      .sort(porId);

  for (const { operationId, payload } of manejos) {
    const corpo = payload?.corpo ?? {};
    const tela = payload?.tela ?? {};
    const data = typeof corpo.data_movimentacao === 'string' ? corpo.data_movimentacao.slice(0, 10) : null;

    if (payload?.comando === 'transferencia') {
      for (const item of Array.isArray(corpo.itens) ? corpo.itens : []) {
        const de = doId.get(String(item?.posicao_id));
        if (!de) continue;
        const para = acharOuCriar(corpo.area_destino_id, moldeDe(de), operationId, tela.area_destino_nome ?? null, data, de._categoriaManejoDoServidor === true);
        if (para !== de) mover(de, para, Number(item.quantidade));
      }
    } else if (payload?.comando === 'baixa') {
      const so = Array.isArray(corpo.lotes_selecionados) && corpo.lotes_selecionados.length ? new Set(corpo.lotes_selecionados.map(String)) : null;
      for (const linha of Array.isArray(corpo.linhas) ? corpo.linhas : []) {
        let faltam = Math.max(0, Math.floor(Number(linha?.quantidade) || 0));
        for (const g of daCategoriaNoPasto(corpo.area_id, linha?.categoria, so)) {
          if (faltam <= 0) break;
          const q = Math.min(faltam, Number(g.quantidade_cabecas));
          const { ficam } = repartirOrigens(g.origens, q);
          if (Array.isArray(g.origens)) g.origens = ficam;
          g.quantidade_cabecas = Number(g.quantidade_cabecas) - q;
          faltam -= q;
          mexidos.add(g);
        }
      }
    } else if (payload?.comando === 'manejo' && corpo.tipo === 'Nascimento') {
      for (const linha of Array.isArray(corpo.linhas) ? corpo.linhas : []) {
        const categoria = CATEGORIA_DO_NASCIDO[/** @type {'Macho'|'Fêmea'} */ (linha?.sexo)];
        const q = Math.max(0, Math.floor(Number(linha?.quantidade) || 0));
        if (!categoria || !(q > 0)) continue;
        const molde = { empresa_id: corpo.empresa_id ?? null, categoria, sexo: linha.sexo };
        const para = acharOuCriar(corpo.area_id, molde, operationId, tela.area_nome ?? null, data, true);
        const pesoAntes = para.peso_medio_kg;
        para.peso_medio_kg = combinarPesos([
          [Number(para.quantidade_cabecas) || 0, para.peso_medio_kg],
          [q, linha.peso_medio_kg ?? null],
        ]);
        if (para.peso_medio_kg !== pesoAntes || !(Number(para.quantidade_cabecas) > 0)) pesoMudou.add(para);
        para.origens = somarOrigens(para.origens, [
          { origem_id: `nascimento:${operationId}`, cabecas: q, numero_entrada: null, tipo: 'NASCIMENTO', data_entrada: data, rotulo: t("livestock.nascimentoAguardandoEnvio", "Nascimento (aguardando envio)") },
        ]);
        para.quantidade_cabecas = (Number(para.quantidade_cabecas) || 0) + q;
        mexidos.add(para);
      }
    } else if (payload?.comando === 'manejo' && corpo.tipo === 'Pesagem') {
      for (const linha of Array.isArray(corpo.linhas) ? corpo.linhas : []) {
        const g = doId.get(String(linha?.lote_id));
        const peso = Number(linha?.peso_medio_kg);
        if (!g || !(peso > 0)) continue;
        g.peso_medio_kg = peso;
        if (data) g.sem_pesar_desde = { dia: data, pesagem: true };
        pesoMudou.add(g);
        mexidos.add(g);
      }
    } else if (payload?.comando === 'manejo' && corpo.tipo === 'Mudança de Categoria') {
      const so = Array.isArray(corpo.lotes_selecionados) && corpo.lotes_selecionados.length ? new Set(corpo.lotes_selecionados.map(String)) : null;
      for (const linha of Array.isArray(corpo.linhas) ? corpo.linhas : []) {
        let faltam = Math.max(0, Math.floor(Number(linha?.quantidade) || 0));
        for (const de of daCategoriaNoPasto(corpo.area_id, linha?.categoria_atual, so)) {
          if (faltam <= 0) break;
          // Como o servidor (D-PROD-435): com a categoria do cadastro de onde sai, só os grupos dela.
          if (linha.categoria_manejo_id_atual && aparado(de.categoria_manejo_id) !== aparado(linha.categoria_manejo_id_atual)) continue;
          const molde = {
            ...moldeDe(de),
            categoria: linha.categoria_nova,
            categoria_manejo_id: linha.categoria_manejo_id_novo ?? null,
            categoria_manejo_nome: tela.categorias_manejo_nome?.[linha.categoria_manejo_id_novo] ?? null,
          };
          const para = acharOuCriar(corpo.area_id, molde, operationId, tela.area_nome ?? de.area_atual_nome ?? null, data, !linha.categoria_manejo_id_novo);
          faltam -= mover(de, para, faltam, linha.peso_medio_kg ?? undefined);
        }
      }
    } else if (payload?.comando === 'identificador') {
      const de = doId.get(String(corpo.posicao_id));
      if (!de) continue;
      const ident = corpo.identificador ?? null;
      const molde = {
        ...moldeDe(de),
        identificador_nome: ident?.nome ?? null,
        identificador_sigla: ident?.sigla ?? null,
        identificador_cor: ident?.cor ?? null,
      };
      const para = acharOuCriar(de.area_atual_id, molde, operationId, de.area_atual_nome ?? null, data, de._categoriaManejoDoServidor === true);
      mover(de, para, Number(corpo.quantidade));
    }
  }

  if (!mexidos.size) return base;
  return lista
    .filter((g) => Number(g.quantidade_cabecas) > 0)
    .map((g) =>
      mexidos.has(g)
        ? {
            ...g,
            nome: nomeDoGrupo(g),
            status: 'Ativo',
            ...(pesoMudou.has(g) ? { projecao_peso: null } : {}),
            _aguardandoEnvio: true,
            _isOffline: true,
          }
        : g
    );
};
