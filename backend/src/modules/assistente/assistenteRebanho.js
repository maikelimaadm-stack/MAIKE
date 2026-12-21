/**
 * MAK IA — conferência dos lançamentos do rebanho ANTES do cartão (D-PROD-607).
 *
 * O grupo do rebanho tem DUAS categorias: a oficial (`categoria`, ex.: "Bezerro 0 a 12 meses"), que é a chave do
 * pasto × categoria e é o que o servidor compara, e a do cadastro da fazenda (`categoria_manejo_nome`, ex.:
 * "BEZERRO 09 A 12 MESES"), que é o nome que a pessoa usa. O chat lia a do cadastro e mandava ela como
 * `categoria_atual`: o servidor não achava nenhum grupo e recusava com "saldo insuficiente na categoria nesta área",
 * sempre, mesmo com o saldo certo no pasto.
 *
 * Aqui o corpo que a IA montou é acertado pela MESMA regra do servidor, lendo o pasto do banco no tenant:
 *  - mudança de categoria: a categoria de onde sai vira a oficial do grupo (e o cadastro dele), a nova vira a
 *    oficial + o cadastro escolhido (aceita o nome do cadastro), os grupos vão em `lotes_selecionados`, e o saldo na
 *    data é conferido antes de mostrar o cartão;
 *  - pesagem: cada grupo tem de estar no pasto e ter cabeças na data; a categoria da linha vira a do grupo;
 *  - morte e abate: a categoria da linha vira a oficial do grupo que tem esse nome no pasto;
 *  - transferência e pesagem também aceitam o grupo pela categoria (sem id): `area_origem_id` + `itens[].categoria` na
 *    transferência, `linhas[].categoria` na pesagem. É assim que o chat prepara uma SEQUÊNCIA (ex.: apartação) de uma
 *    vez: o grupo do curral só passa a existir depois do 1º cartão, então os seguintes o citam pelo pasto e pela
 *    categoria, e o id é achado na conferência (no ensaio, depois dos passos anteriores; e de novo no Confirmar).
 * Quando não fecha, a recusa diz o que o pasto tem na data, para a IA corrigir sem chutar.
 *
 * A gravação continua sendo da rota real, na hora do Confirmar (que confere tudo de novo).
 */

import { AppError } from '../../shared/errors/AppError.js';
import { categoriaOficialDaCategoriaManejo, derivaCategoriaOficial } from '../movimentacoesMapa/categoriaOficialDerivada.js';

export const OPERACOES_CONFERIDAS = Object.freeze([
  'rebanho.transferencia.confirmar',
  'rebanho.mudanca_categoria.confirmar',
  'rebanho.pesagem.confirmar',
  'rebanho.morte.confirmar',
  'rebanho.abate.confirmar',
]);

/** O que o chat pode mandar além do formato da rota (o sistema acerta antes de gravar). */
/**
 * Os pastos que um cartão do rebanho mexe: o do manejo (`area_id`) e o de destino da transferência. O de origem da
 * transferência não entra: sair de um pasto não depende do que vai ser feito nele depois.
 * @param {any} corpo @returns {string[]}
 */
export const pastosDoCorpo = (corpo) => [corpo?.area_id, corpo?.area_destino_id].filter((a) => typeof a === 'string' && a !== '');

export const REFERENCIAS_REBANHO = Object.freeze({
  'rebanho.transferencia.confirmar': 'Cada item pode citar o grupo pelo id (posicao_id) OU pela categoria: { categoria: nome do cadastro, quantidade } com area_origem_id no corpo (o pasto de onde saem). Use a categoria quando o grupo só vai existir depois de um cartão anterior desta resposta (ex.: os animais que acabaram de ir para o curral).',
  'rebanho.mudanca_categoria.confirmar': 'categoria_atual e categoria_nova podem ser o nome do cadastro; lote_id é opcional (sem ele, o grupo é achado pela categoria_atual no pasto). Peso dos animais que mudaram vai em peso_medio_kg da linha.',
  'rebanho.pesagem.confirmar': 'Cada linha pode citar o grupo pelo lote_id OU pela categoria (nome do cadastro). A pesagem vale para o grupo inteiro.',
  'rebanho.morte.confirmar': 'categoria pode ser o nome do cadastro.',
  'rebanho.abate.confirmar': 'categoria pode ser o nome do cadastro.',
});

const normal = (v) => String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toUpperCase();
const erro = (mensagem) => new AppError('REQUEST_VALIDATION_FAILED', mensagem);
const diaDe = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);
const NUM = (n) => Number(n).toLocaleString('pt-BR');

/**
 * @typedef {{ id: string, nome: string, categoria: string|null, categoria_manejo_id: string|null, categoria_manejo_nome: string|null, sexo: string|null, saldo: number }} GrupoNoPasto
 * @typedef {{ id: string, nome: string, sexo: string|null, idade_minima_meses: number|null, idade_maxima_meses: number|null }} CadastroCategoria
 */

/** Como o grupo aparece para a pessoa: o nome do cadastro e, se for outro, a oficial entre parênteses. @param {GrupoNoPasto} g */
const rotuloGrupo = (g) => {
  const cad = g.categoria_manejo_nome;
  const ofi = g.categoria;
  if (cad && ofi && normal(cad) !== normal(ofi)) return `${cad} (${ofi})`;
  return cad ?? ofi ?? g.nome;
};

/** O que o pasto tem na data, em uma linha. @param {GrupoNoPasto[]} grupos */
export const descreverPasto = (grupos) => {
  const vivos = grupos.filter((g) => g.saldo > 0);
  if (!vivos.length) return 'o pasto não tem cabeças nessa data';
  return `o pasto tem nessa data: ${vivos.map((g) => `${rotuloGrupo(g)} ${NUM(g.saldo)} cab.`).join('; ')}`;
};

/** O grupo casa com o nome dito: a oficial OU o nome do cadastro. @param {GrupoNoPasto} g @param {unknown} nome */
const casaCategoria = (g, nome) => normal(nome) !== '' && (normal(g.categoria) === normal(nome) || normal(g.categoria_manejo_nome) === normal(nome));

/**
 * O grupo com cabeças que tem essa categoria (oficial ou do cadastro). Mais de um = pede o id.
 * @param {GrupoNoPasto[]} grupos @param {unknown} nome
 */
const grupoPelaCategoria = (grupos, nome) => {
  if (normal(nome) === '') throw erro(`diga o grupo (id ou categoria); ${descreverPasto(grupos)}`);
  const achados = grupos.filter((g) => g.saldo > 0 && casaCategoria(g, nome));
  if (!achados.length) throw erro(`não achei ${nome} com cabeças neste pasto na data; ${descreverPasto(grupos)}`);
  if (achados.length > 1) throw erro(`há mais de um grupo de ${nome} neste pasto: ${achados.map((g) => `${g.nome} ${NUM(g.saldo)} cab. (id ${g.id})`).join('; ')}; mande o id do grupo`);
  return achados[0];
};

/**
 * Transferência: item com `posicao_id` passa como veio (a rota confere); item com `categoria` (e `area_origem_id` no
 * corpo) vira o grupo da origem, com o saldo na data conferido. O corpo sai só com o que a rota aceita.
 * @param {any} novo @param {GrupoNoPasto[]} grupos
 */
const ajustarTransferencia = (novo, grupos) => {
  const usado = new Map();
  novo.itens = novo.itens.map((i) => {
    if (i?.posicao_id) return { posicao_id: i.posicao_id, quantidade: i.quantidade };
    const g = grupoPelaCategoria(grupos, i?.categoria);
    const total = (usado.get(g.id) ?? 0) + Number(i?.quantidade ?? 0);
    if (total > g.saldo) throw erro(`${rotuloGrupo(g)} tem só ${NUM(g.saldo)} cab. no pasto de origem na data e a transferência pede ${NUM(total)}; ${descreverPasto(grupos)}`);
    usado.set(g.id, total);
    return { posicao_id: g.id, quantidade: i.quantidade };
  });
  delete novo.area_origem_id;
  return novo;
};

/**
 * A categoria nova: aceita o id do cadastro, o nome do cadastro ou a oficial. Devolve a oficial e o cadastro.
 * Oficial com mais de um cadastro ativo que a deriva (ex.: dois de garrote) = pergunta qual.
 * @param {any} linha @param {CadastroCategoria[]} cadastros @param {string|null} sexoDaFonte
 */
const resolverNova = (linha, cadastros, sexoDaFonte) => {
  if (linha.categoria_manejo_id_novo) {
    const c = cadastros.find((x) => x.id === linha.categoria_manejo_id_novo);
    if (!c) throw erro('a categoria nova não está ativa no cadastro desta fazenda; consulte as categorias e use o id certo');
    const oficial = categoriaOficialDaCategoriaManejo(c);
    if (!oficial) throw erro(`a categoria ${c.nome} do cadastro não tem sexo e faixa de idade completos; corrija o cadastro antes`);
    return { oficial, cadastro: c };
  }
  const pedida = linha.categoria_nova;
  const porNome = cadastros.filter((c) => normal(c.nome) === normal(pedida));
  if (porNome.length === 1) {
    const oficial = categoriaOficialDaCategoriaManejo(porNome[0]);
    if (!oficial) throw erro(`a categoria ${porNome[0].nome} do cadastro não tem sexo e faixa de idade completos; corrija o cadastro antes`);
    return { oficial, cadastro: porNome[0] };
  }
  const candidatas = cadastros.filter((c) => derivaCategoriaOficial(c, pedida) && (!sexoDaFonte || normal(c.sexo) === normal(sexoDaFonte)));
  if (candidatas.length === 1) return { oficial: /** @type {string} */ (categoriaOficialDaCategoriaManejo(candidatas[0])), cadastro: candidatas[0] };
  if (candidatas.length > 1) throw erro(`há mais de uma categoria no cadastro para ${pedida}: ${candidatas.map((c) => c.nome).join(', ')}; pergunte à pessoa qual e mande o nome dela em categoria_nova`);
  throw erro(`não achei a categoria ${pedida} no cadastro desta fazenda; use o nome de uma categoria do cadastro`);
};

/**
 * Acerta o corpo de um lançamento do rebanho pela regra do servidor. Pura: recebe o pasto (grupos com o saldo na
 * data) e o cadastro de categorias já lidos. Devolve um corpo NOVO; recusa com o que o pasto tem quando não fecha.
 * @param {string} opId @param {any} corpo @param {{ grupos: GrupoNoPasto[], cadastros: CadastroCategoria[] }} pasto
 */
export const ajustarCorpoRebanho = (opId, corpo, { grupos, cadastros }) => {
  if (opId === 'rebanho.transferencia.confirmar') return Array.isArray(corpo?.itens) ? ajustarTransferencia(structuredClone(corpo), grupos) : corpo;
  if (!OPERACOES_CONFERIDAS.includes(opId) || !Array.isArray(corpo?.linhas)) return corpo;
  const novo = structuredClone(corpo);
  const porId = new Map(grupos.map((g) => [g.id, g]));
  // Campos que só a mudança de categoria aceita (a rota recusa o resto com "só é aceito em Mudança de Categoria").
  if (opId !== 'rebanho.mudanca_categoria.confirmar') {
    delete novo.lotes_selecionados;
    novo.linhas = novo.linhas.map((/** @type {any} */ l) => {
      const linha = { ...(l ?? {}) };
      if (linha.categoria === undefined && linha.categoria_atual !== undefined) linha.categoria = linha.categoria_atual;
      for (const c of ['categoria_atual', 'categoria_nova', 'categoria_manejo_id_novo', 'categoria_manejo_id_atual']) delete linha[c];
      return linha;
    });
  }

  if (opId === 'rebanho.pesagem.confirmar') {
    novo.linhas = novo.linhas.map((l) => {
      const g = l?.lote_id ? porId.get(l.lote_id) : grupoPelaCategoria(grupos, l?.categoria);
      if (!g) throw erro(`o grupo ${l?.lote_id ?? ''} não está neste pasto; ${descreverPasto(grupos)}. Use o id do grupo de rebanho_por_pasto deste pasto`);
      if (g.saldo <= 0) throw erro(`o grupo ${rotuloGrupo(g)} não tinha cabeças neste pasto na data da pesagem; ${descreverPasto(grupos)}`);
      return { ...l, lote_id: g.id, categoria: g.categoria ?? undefined };
    });
    return novo;
  }

  if (opId === 'rebanho.morte.confirmar' || opId === 'rebanho.abate.confirmar') {
    novo.linhas = novo.linhas.map((l) => {
      const achados = grupos.filter((g) => g.saldo > 0 && casaCategoria(g, l?.categoria));
      const oficiais = [...new Set(achados.map((g) => g.categoria).filter(Boolean))];
      if (oficiais.length !== 1) throw erro(`não achei a categoria ${l?.categoria ?? ''} neste pasto; ${descreverPasto(grupos)}`);
      const saldo = achados.reduce((t, g) => t + g.saldo, 0);
      if (Number(l.quantidade) > saldo) throw erro(`${rotuloGrupo(achados[0])} tem só ${NUM(saldo)} cab. neste pasto na data; ${descreverPasto(grupos)}`);
      return { ...l, categoria: oficiais[0] };
    });
    return novo;
  }

  // Mudança de categoria.
  const selecionadosPedidos = Array.isArray(novo.lotes_selecionados) ? new Set(novo.lotes_selecionados) : null;
  const selecionados = new Set();
  novo.linhas = novo.linhas.map((l) => {
    let fontes;
    if (l?.lote_id && porId.has(l.lote_id)) fontes = [porId.get(l.lote_id)];
    else {
      if (l?.lote_id) throw erro(`o grupo ${l.lote_id} não está neste pasto; ${descreverPasto(grupos)}. A mudança de categoria é feita no pasto onde os animais estão`);
      fontes = grupos.filter((g) => casaCategoria(g, l?.categoria_atual) && (!selecionadosPedidos || selecionadosPedidos.has(g.id)));
    }
    fontes = /** @type {GrupoNoPasto[]} */ (fontes).filter((g) => g.saldo > 0);
    const cadastrosDaFonte = [...new Set(fontes.map((g) => g.categoria_manejo_id ?? ''))];
    const oficiais = [...new Set(fontes.map((g) => g.categoria).filter(Boolean))];
    if (!fontes.length || oficiais.length !== 1) throw erro(`não achei ${l?.categoria_atual ?? 'essa categoria'} com cabeças neste pasto na data; ${descreverPasto(grupos)}`);
    const saldo = fontes.reduce((t, g) => t + g.saldo, 0);
    if (Number(l.quantidade) > saldo) throw erro(`${rotuloGrupo(fontes[0])} tem só ${NUM(saldo)} cab. neste pasto na data e a mudança pede ${NUM(l.quantidade)}; ${descreverPasto(grupos)}`);
    const { oficial, cadastro } = resolverNova(l, cadastros, fontes[0].sexo);
    if (fontes[0].sexo && cadastro.sexo && normal(fontes[0].sexo) !== normal(cadastro.sexo)) throw erro(`a categoria ${cadastro.nome} não combina com o sexo do grupo ${rotuloGrupo(fontes[0])}`);
    if (cadastrosDaFonte.length === 1 && cadastrosDaFonte[0] === cadastro.id) throw erro(`o grupo já está na categoria ${cadastro.nome}`);
    for (const g of fontes) selecionados.add(g.id);
    const linha = { ...l, categoria_atual: /** @type {string} */ (oficiais[0]), categoria_nova: oficial, categoria_manejo_id_novo: cadastro.id };
    if (cadastrosDaFonte.length === 1 && cadastrosDaFonte[0]) linha.categoria_manejo_id_atual = cadastrosDaFonte[0];
    else delete linha.categoria_manejo_id_atual;
    // `lote_id` não faz parte da mudança (só mostra o grupo no cartão); fica o do grupo achado.
    linha.lote_id = fontes[0].id;
    return linha;
  });
  novo.lotes_selecionados = [...selecionados];
  return novo;
};

/**
 * Grupos (posições) com o saldo NA DATA, pela mesma soma de partidas do servidor.
 * @param {any} prisma @param {string} clienteId @param {any} where @param {string} dia
 * @returns {Promise<Array<GrupoNoPasto & { area_id: string, chave_identidade: string|null }>>}
 */
const gruposComSaldo = async (prisma, clienteId, where, dia) => {
  const posicoes = await prisma.posicaoRebanho.findMany({
    where: { cliente_id: clienteId, ...where },
    select: { id: true, nome: true, area_id: true, chave_identidade: true, categoria: true, categoria_manejo_id: true, categoria_manejo_nome: true, sexo: true },
    orderBy: { id: 'asc' },
  });
  const saldos = posicoes.length
    ? await prisma.partidaRebanho.groupBy({
      by: ['posicao_id'],
      where: { cliente_id: clienteId, posicao_id: { in: posicoes.map((/** @type {any} */ p) => p.id) }, ativa: true, data_operacional: { lte: new Date(`${dia}T00:00:00.000Z`) } },
      _sum: { delta: true },
    })
    : [];
  const saldoDe = new Map(saldos.map((/** @type {any} */ x) => [x.posicao_id, Number(x._sum?.delta ?? 0)]));
  // O nome do cadastro pode não estar copiado no grupo: vem do cadastro (o mesmo que a lista do rebanho mostra).
  const semNome = [...new Set(posicoes.filter((/** @type {any} */ p) => p.categoria_manejo_id && !p.categoria_manejo_nome).map((/** @type {any} */ p) => p.categoria_manejo_id))];
  const nomes = semNome.length
    ? new Map((await prisma.categoriaManejo.findMany({ where: { cliente_id: clienteId, id: { in: semNome } }, select: { id: true, nome: true } })).map((/** @type {any} */ c) => [c.id, c.nome]))
    : new Map();
  return posicoes.map((/** @type {any} */ p) => ({ ...p, categoria_manejo_nome: p.categoria_manejo_nome ?? nomes.get(p.categoria_manejo_id) ?? null, saldo: saldoDe.get(p.id) ?? 0 }));
};

/**
 * O que a transferência faz no destino: o grupo que chega se JUNTA ao grupo de mesma chave (pasto × categoria ×
 * cadastro × identificador) que já tem cabeças lá, e o peso médio passa a ser a média dos dois. Pura.
 * @param {Array<{ posicao_id: string, quantidade: number }>} itens @param {Map<string, any>} fontes @param {any[]} destino
 */
export const juntasNoDestino = (itens, fontes, destino) => {
  /** @type {string[]} */
  const avisos = [];
  for (const i of itens) {
    const f = fontes.get(i.posicao_id);
    if (!f?.chave_identidade) continue;
    const d = destino.find((g) => g.chave_identidade === f.chave_identidade && g.saldo > 0);
    if (d) avisos.push(`${NUM(i.quantidade)} cab. de ${rotuloGrupo(f)} se juntam ao grupo que já está no destino (${NUM(d.saldo)} cab.); o peso médio vira a média dos dois`);
  }
  return avisos;
};

/**
 * Lê do banco, no tenant e na empresa, o pasto (grupos com o saldo NA DATA, pela mesma soma de partidas do servidor)
 * e o cadastro de categorias ativas, e acerta o corpo. Corpo sem pasto ou sem data = fica para a rota recusar.
 * Na transferência, `avisos` (se vier) recebe o que acontece no destino (grupo que se junta a outro).
 * @param {any} prisma @param {string} clienteId @param {string} empresaId @param {string} opId @param {any} corpo
 * @param {string[]} [avisos]
 */
export const conferirRebanho = async (prisma, clienteId, empresaId, opId, corpo, avisos) => {
  if (!OPERACOES_CONFERIDAS.includes(opId)) return corpo;
  const transferencia = opId === 'rebanho.transferencia.confirmar';
  if (transferencia ? !Array.isArray(corpo?.itens) : !Array.isArray(corpo?.linhas)) return corpo;
  const dia = diaDe(corpo.data_movimentacao);
  if (transferencia) {
    const origem = typeof corpo.area_origem_id === 'string' ? corpo.area_origem_id : null;
    const porCategoria = corpo.itens.some((i) => !i?.posicao_id);
    if (porCategoria && !origem) throw erro('para citar o grupo pela categoria na transferência, mande area_origem_id (o pasto de onde os animais saem)');
    if (!dia) return ajustarTransferencia(structuredClone(corpo), []);
    const ids = corpo.itens.map((i) => i?.posicao_id).filter((x) => typeof x === 'string');
    const daOrigem = porCategoria ? await gruposComSaldo(prisma, clienteId, { empresa_id: empresaId, area_id: origem }, dia) : [];
    const porId = ids.length ? await gruposComSaldo(prisma, clienteId, { empresa_id: empresaId, id: { in: ids } }, dia) : [];
    const novo = ajustarTransferencia(structuredClone(corpo), daOrigem);
    if (avisos && typeof corpo.area_destino_id === 'string') {
      const fontes = new Map([...daOrigem, ...porId].map((g) => [g.id, g]));
      const destino = await gruposComSaldo(prisma, clienteId, { empresa_id: empresaId, area_id: corpo.area_destino_id }, dia);
      avisos.push(...juntasNoDestino(novo.itens, fontes, destino));
    }
    return novo;
  }
  const areaId = typeof corpo.area_id === 'string' ? corpo.area_id : null;
  if (!areaId || !dia) return corpo;
  const grupos = await gruposComSaldo(prisma, clienteId, { empresa_id: empresaId, area_id: areaId }, dia);
  const cadastros = opId === 'rebanho.mudanca_categoria.confirmar'
    ? await prisma.categoriaManejo.findMany({
      where: { cliente_id: clienteId, empresa_id: empresaId, ativo: true },
      select: { id: true, nome: true, sexo: true, idade_minima_meses: true, idade_maxima_meses: true },
    })
    : [];
  return ajustarCorpoRebanho(opId, corpo, { grupos, cadastros });
};
