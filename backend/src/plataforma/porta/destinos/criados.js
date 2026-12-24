/**
 * O que foi criado no MAK Studio como destino da planilha (D-PROD-796): cada módulo publicado que a pessoa pode lançar, e os
 * campos a mais dos cadastros do sistema. Montado a cada pedido, com a permissão de agora: nada fica guardado de uma pessoa
 * para outra.
 */
import { camposVivos, dataDoFato, tituloDoRegistro, vazio } from '../../../../../compartilhado/makStudio/index.js';
import { chaveDoTexto } from '../../../../../compartilhado/plataforma/importador/index.js';
import { agoraDoServidor } from '../../../modules/rebanhoLedger/rebanhoLedgerTempo.js';
import { lerAcesso } from '../acesso.js';
import { PREFIXO_DOS_EXTRAS, extensaoEmUso, extrasGuardados } from '../camposExtras.js';
import { SITUACOES_DA_ACAO } from '../../../../../compartilhado/makStudio/tela.js';
import { modulosDe } from '../leiturasStudio.js';
import { CRIAR_REGISTRO, MUDAR_REGISTRO, TETO_DE_REGISTROS, colunasDe, jaTem, linhaDoStudio, listasDe, mudancaDoStudio, valorParaComparar, valoresLidos } from './camposDoStudio.js';
import { MUDOU_DEPOIS, osQueExistem, porChave } from './comum.js';
import { desfazerRegistro } from './desfazer.js';

/** @typedef {import('../../importador/contratoDestino.js').Destino} Destino */
const DO_MODULO = 'm_';
/** O campo criado leva este começo: "marca" do cadastro e "marca" criada não se confundem. */
const DO_CADASTRO = PREFIXO_DOS_EXTRAS;
/** Importar é criar muitos de uma vez: pede as três. */
const PRECISA = Object.freeze(['visualizar', 'novo', 'importar']);

/** @param {string} id de um destino @returns {string|null} o módulo dele */
export const moduloDoDestino = (id) => (id.startsWith(DO_MODULO) ? id.slice(DO_MODULO.length) : null);

const sem = (/** @type {string} */ chave) => (/** @type {any} */ corpo) => Object.fromEntries(Object.entries(corpo).filter(([k]) => k !== chave));
/**
 * A chave de "os mesmos dados". O valor inicial entra sozinho na gravação: o campo que a planilha não trouxe não conta para
 * nenhum dos dois lados, e por isso vai escrito na própria chave.
 * @param {any[]} campos os da planilha @param {Record<string, any>} valores @param {readonly string[]} fora
 */
const chaveDosDados = (campos, valores, fora) => {
  const dados = campos.filter((c) => !fora.includes(c.id) && !vazio(valores[c.id])).map((c) => [c.id, valorParaComparar(c, valores[c.id])]);
  return dados.length ? `dados[${fora.join()}]=${JSON.stringify(dados)}` : null;
};
/** O que já está gravado, por chave. Cada conjunto de campos que falta numa planilha monta o seu índice, uma vez, quando a primeira linha pergunta. */
class JaGravados extends Map {
  /** @param {any[]} campos @param {any[]} registros @param {ReturnType<typeof porChave>} nomes @param {(r: any) => string} rotulo */
  constructor(campos, registros, nomes, rotulo) { super(nomes); Object.assign(this, { campos, registros, rotulo, feitos: new Set() }); }
  /** Um dos registros lidos, pelo id. @param {string} id */
  registro(id) { const eu = /** @type {any} */ (this); eu.porId ??= new Map(eu.registros.map((/** @type {any} */ r) => [r.id, r])); return eu.porId.get(id); }
  /** @param {string} chave */
  get(chave) {
    const { campos, registros, rotulo, feitos } = /** @type {any} */ (this);
    const fora = /^dados\[([^\]]*)\]=/.exec(chave)?.[1];
    if (fora !== undefined && !feitos.has(fora)) {
      feitos.add(fora);
      const ids = fora.split(',').filter(Boolean);
      for (const [k, l] of porChave(registros, (r) => { const c = chaveDosDados(campos, r.valores ?? {}, ids); return c ? [{ chave: c, nome: '', forca: 'parecida' }] : []; }, rotulo)) this.set(k, l);
    }
    return super.get(chave);
  }
}

/**
 * O registro que já existe, com o que a planilha traz por cima (D-PROD-806): o comando de alterar da tela, na versão em que ele está agora.
 * @param {{ id: string, versao: number, documento: any }} m @param {any[]} campos os que vêm da planilha @param {{ grupos: any, usuario: any }} pessoa
 */
const mudarRegistro = ({ id, versao, documento: doc }, campos, { grupos, usuario }) => {
  const titulo = (doc.titulo ?? []).filter((/** @type {string} */ c) => campos.some((x) => x.id === c));
  const semOTitulo = (/** @type {Record<string, any>} */ valores) => Object.fromEntries(Object.entries(valores).filter(([c]) => !titulo.includes(c)));
  return {
    op: MUDAR_REGISTRO, identifica: titulo, todas: titulo.length > 1,
    conferir: (/** @type {any} */ { valores }, /** @type {string} */ alvo, /** @type {any} */ contexto, /** @type {any} */ existentes) => {
      const atual = existentes.registro(alvo);
      if (!SITUACOES_DA_ACAO.alterar.includes(atual.situacao)) return { erros: [{ campo: null, codigo: 'NAO_MUDA_MAIS', mensagem: atual.situacao === 'confirmado' ? 'este registro já foi confirmado e não muda mais' : 'este registro espera aprovação e não pode mudar agora' }] };
      const novos = semOTitulo(valores);
      return jaTem(doc, novos, atual.valores ?? {}) ? {} : mudancaDoStudio(doc, novos, atual.valores ?? {}, { grupos, usuario, hoje: contexto.hoje, agora: contexto.agora, fuso: contexto.fuso });
    },
    montar: (/** @type {Record<string, any>} */ v, /** @type {any} */ { fuso }) => { const { valores, erros } = valoresLidos(doc, v, fuso); return { corpo: { modulo_id: id, versao_definicao: versao, valores }, erros }; },
    pedido: async (/** @type {any} */ db, /** @type {any} */ { clienteId, empresaId }, /** @type {any} */ { alvo, corpo, recibo, desde = null }) => {
      const agora = await db.registroStudio.findFirst({ where: { cliente_id: clienteId, id: alvo, definicao_id: id, empresa_id: empresaId, ambiente: 'real', excluido_em: null }, select: { versao: true, valores: true, updatedAt: true } });
      if (!agora) return null;
      // Só o que muda vai no pedido: o resto o comando mantém. Já igual (a queda foi depois de gravar), não há o que mandar.
      const novos = semOTitulo(corpo.valores);
      if (jaTem(doc, novos, agora.valores ?? {})) return {};
      if (desde && agora.updatedAt > desde) return MUDOU_DEPOIS;
      return { operation_id: recibo, acao: 'alterar', ambiente: 'real', empresa_id: empresaId, modulo_id: id, versao_definicao: corpo.versao_definicao, registro_id: alvo, versao_registro: agora.versao, valores: novos };
    },
  };
};

/**
 * @param {{ id: string, versao: number, documento: any }} m @param {{ acesso: any, pessoa: any, empresaId: string, modulos: ReadonlyMap<string, any> }} o @returns {Destino}
 */
const destinoDoModulo = (m, { acesso, pessoa, empresaId, modulos }) => {
  const { documento: doc } = m;
  const grupos = acesso.gruposDoModulo(m.id);
  const { campos, fora, impede, escondidos } = colunasDe(doc, grupos);
  const daPlanilha = new Set(campos.map((c) => c.id));
  // O nome só repete numa lista (talhões, rampas); num controle por data, a mesma praga aparece todo dia.
  const titulo = (doc.titulo ?? []).filter((/** @type {string} */ id) => daPlanilha.has(id));
  const temNome = !dataDoFato(doc, null) && titulo.length > 0;
  // O nome se compara pelo que cabe na planilha: o número que o sistema dá e o que ele calcula não vêm nela.
  const comparaveis = camposVivos(doc).filter((c) => daPlanilha.has(c.id));
  const peloNome = (/** @type {any} */ { valores }) => { const nome = temNome ? chaveDoTexto(tituloDoRegistro({ ...doc, nome: '', titulo }, valores)) : ''; return /** @type {any[]} */ (nome ? [{ chave: `nome~${nome}`, nome: 'mesmo nome', forca: 'parecida' }] : []); };
  const chaves = (/** @type {any} */ { valores }) => {
    const dados = chaveDosDados(comparaveis, valores, comparaveis.filter((c) => !vazio(c.padrao) && vazio(valores[c.id])).map((c) => c.id));
    return /** @type {any[]} */ ([...(dados ? [{ chave: dados, nome: 'mesmos dados', forca: 'parecida' }] : []), ...peloNome({ valores })]);
  };
  const rotulo = (/** @type {any} */ r) => `nº ${r.numero}`;
  return /** @type {any} */ ({
    id: `${DO_MODULO}${m.id}`, nome: doc.nome_plural ?? doc.nome, operacao: CRIAR_REGISTRO.id, op: CRIAR_REGISTRO, criado: true, campos, fora, so_de_quem_enviou: escondidos,
    impede: impede ? `"${impede}" é obrigatório e só se preenche na tela; deixe de ser obrigatório para importar` : null,
    ...(doc.fluxo?.confirmacao === true ? { depois: 'os registros entram abertos, para alguém confirmar' } : {}),
    listas: (/** @type {any} */ db) => listasDe(db, camposVivos(doc).filter((c) => daPlanilha.has(c.id)), { pessoa, empresaId, modulos }),
    existentes: async (/** @type {any} */ db, /** @type {any} */ _onde, /** @type {ReadonlySet<string>} */ desta = new Set()) => {
      const registros = (await db.registroStudio.findMany({ where: { cliente_id: pessoa.clienteId, definicao_id: m.id, empresa_id: empresaId, ambiente: 'real', excluido_em: null, situacao: { not: 'cancelado' } }, select: { id: true, numero: true, situacao: true, valores: true }, orderBy: { numero: 'desc' }, take: TETO_DE_REGISTROS })).filter((/** @type {any} */ r) => !desta.has(r.id));
      return new JaGravados(comparaveis, registros, porChave(registros, peloNome, rotulo), rotulo);
    },
    gravados: (/** @type {any} */ db, /** @type {any} */ onde, /** @type {string[]} */ recibos) => osQueExistem(db.registroStudio, onde, recibos),
    chaves,
    ...(temNome && acesso.acoesDoModulo(m.id).includes('editar') ? { mudar: mudarRegistro(m, comparaveis, { grupos, usuario: acesso.usuario }) } : {}),
    ...(acesso.acoesDoModulo(m.id).includes('excluir') ? { desfazer: desfazerRegistro(m, CRIAR_REGISTRO.rota) } : {}),
    montar: (/** @type {Record<string, any>} */ v, /** @type {any} */ contexto) => {
      const { valores, erros, avisos } = linhaDoStudio(doc, v, { grupos, hoje: contexto.hoje, agora: contexto.agora, fuso: contexto.fuso, usuario: acesso.usuario });
      return { corpo: { modulo_id: m.id, versao_definicao: m.versao, valores }, erros, avisos };
    },
    // Publicar de novo sem mexer nestes campos não invalida o que já foi conferido: o pedido vale na versão em que foi feito.
    paraComparar: sem('versao_definicao'),
  });
};

/** O destino do sistema com os campos que a fazenda criou nele. @param {Destino} d @param {any} x @param {{ pessoa: any, empresaId: string, modulos: ReadonlyMap<string, any> }} o @returns {Destino} */
const comCamposCriados = (d, x, { pessoa, empresaId, modulos }) => {
  const doc = x.atual.documento;
  const { campos, fora, impede, escondidos } = colunasDe(doc, x.grupos, DO_CADASTRO);
  const daPlanilha = new Set(campos.map((c) => c.id));
  const depende = camposVivos(doc).some((c) => c.visivel_se !== undefined);
  /** O que é campo criado e o que é do cadastro. @param {Record<string, any>} v */
  const repartir = (v) => {
    const [criados, doSistema] = [/** @type {Record<string, any>} */ ({}), /** @type {Record<string, any>} */ ({})];
    for (const [k, valor] of Object.entries(v)) if (daPlanilha.has(k)) criados[k.slice(DO_CADASTRO.length)] = valor; else doSistema[k] = valor;
    return [criados, doSistema];
  };
  return /** @type {any} */ ({
    ...d, campos: [...d.campos, ...campos], fora: [...fora, ...(d.fora ?? [])], so_de_quem_enviou: escondidos, impede: impede ? `"${impede}" é obrigatório e só se preenche na tela; deixe de ser obrigatório para importar` : null,
    listas: async (/** @type {any} */ db, /** @type {any} */ onde) => ({ ...await d.listas(db, onde), ...await listasDe(db, camposVivos(doc).filter((c) => daPlanilha.has(`${DO_CADASTRO}${c.id}`)), { pessoa, empresaId, modulos, prefixo: DO_CADASTRO }) }),
    montar: (/** @type {Record<string, any>} */ v, /** @type {any} */ contexto, /** @type {ReadonlySet<string>} */ dePadrao) => {
      const [criados, doSistema] = repartir(v);
      const r = d.montar(doSistema, contexto, dePadrao);
      // O dia, aqui, só preenche e confere campo criado: fazenda sem fuso não impede de cadastrar.
      const e = linhaDoStudio(doc, criados, { grupos: x.grupos, hoje: contexto.dia, agora: contexto.agora, fuso: contexto.fuso, usuario: x.acesso.usuario });
      return {
        corpo: { ...r.corpo, extras: e.valores, extras_versao: x.atual.numero }, avisos: [...(r.avisos ?? []), ...e.avisos],
        erros: [...(r.erros ?? []), ...e.erros.map((y) => ({ ...y, campo: y.campo && `${DO_CADASTRO}${y.campo}` }))],
      };
    },
    ...(d.mudar ? { mudar: {
      ...d.mudar,
      pedido: (/** @type {any} */ db, /** @type {any} */ onde, /** @type {any} */ l) => d.mudar.pedido(db, onde, { ...l, temExtras: (/** @type {any} */ guardados) => jaTem(doc, l.corpo.extras, guardados) }),
      montar: (/** @type {Record<string, any>} */ v, /** @type {any} */ contexto) => {
        const [criados, doSistema] = repartir(v);
        const r = d.mudar.montar(doSistema, contexto);
        const e = valoresLidos(doc, criados, contexto.fuso);
        return { ...r, corpo: { ...r.corpo, ...(Object.keys(e.valores).length ? { extras: e.valores, extras_versao: x.atual.numero } : {}) }, erros: [...(r.erros ?? []), ...e.erros.map((y) => ({ ...y, campo: y.campo && `${DO_CADASTRO}${y.campo}` }))] };
      },
      ...(depende ? { conferir: (/** @type {any} */ corpo, /** @type {string} */ alvo, /** @type {any} */ contexto, /** @type {any} */ existentes) => {
        if (!corpo.extras) return {};
        const r = mudancaDoStudio(doc, corpo.extras, existentes.extras?.get(alvo) ?? {}, { grupos: x.grupos, usuario: x.acesso.usuario, hoje: contexto.dia, agora: contexto.agora, fuso: contexto.fuso });
        return { ...r, erros: r.erros.map((y) => ({ ...y, campo: y.campo && `${DO_CADASTRO}${y.campo}` })) };
      } } : {}),
    } } : {}),
    // Campo que só vale às vezes: para dizer o que a mudança faz, é preciso o que o cadastro já tem.
    ...(d.mudar && depende ? { existentes: async (/** @type {any} */ db, /** @type {any} */ onde, /** @type {ReadonlySet<string>|undefined} */ desta) => Object.assign(await d.existentes(db, onde, desta), { extras: await extrasGuardados(db, /** @type {any} */ (d.cadastro), onde) }) } : {}),
    campoDaRota: (/** @type {string} */ campo) => `${DO_CADASTRO}${campo}`,
    paraComparar: sem('extras_versao'),
  });
};

/**
 * Os destinos desta pessoa nesta fazenda. `id`: só este, para não ler o que o pedido não usa.
 * @param {any} db @param {any} contexto @param {string} empresaId @param {{ id?: string|null, doSistema: readonly (Destino & { cadastro?: string })[] }} o @returns {Promise<Destino[]>}
 */
export const destinosCriados = async (db, contexto, empresaId, { id = null, doSistema }) => {
  const pessoa = await lerAcesso(contexto, db);
  const { acesso, modulos: meus } = await modulosDe(db, contexto, empresaId);
  const o = { acesso, pessoa, empresaId, modulos: new Map(meus.map((/** @type {any} */ m) => [m.id, m.documento])) };
  const prontos = [];
  for (const d of doSistema) {
    if (id && d.id !== id) continue;
    const x = d.cadastro ? await extensaoEmUso(contexto, d.cadastro, db, empresaId) : null;
    prontos.push(x ? comCamposCriados(d, x, o) : d);
  }
  for (const m of meus) if ((!id || moduloDoDestino(id) === m.id) && PRECISA.every((a) => acesso.acoesDoModulo(m.id).includes(a))) prontos.push(destinoDoModulo(m, o));
  return prontos;
};
/** @returns {string} */
export const agoraIso = () => new Date(agoraDoServidor()).toISOString();
