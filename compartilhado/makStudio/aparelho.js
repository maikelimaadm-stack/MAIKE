/**
 * MAK Studio — o lado do aparelho: montar o comando, mostrar o que ainda não subiu e dizer em que pé está.
 *
 * Não há fila aqui. A fila, a ordem, as tentativas e o "Tentar de novo" são do motor de sincronização que o sistema já
 * tem: o Studio só declara UM tipo de envio (`studio.registro`), que serve para qualquer módulo criado.
 */

import { textoEstavel } from './constantes.js';
import { podeVerCampo } from './acesso.js';
import { ACOES_DA_PASSAGEM, campoDe, etapasDe } from './definicao.js';
import { passarDeEtapa } from './etapas.js';
import { fotosQueFaltam, juntarFotos } from './fotosDepois.js';
import { prepararRegistro, tituloDoRegistro } from './registro.js';

/** Nome guardado na fila dos celulares: nunca muda. */
export const TIPO_DE_ENVIO = 'studio.registro';

export const ESTADOS_DA_OPERACAO = Object.freeze({
  local: 'Só neste aparelho', pendente: 'Esperando enviar', sincronizando: 'Enviando', sincronizado: 'Sincronizado',
  em_conflito: 'Em conflito', rejeitado: 'Recusado', aguardando_aprovacao: 'Aguardando aprovação', necessita_revisao: 'Precisa de revisão',
});

/**
 * @typedef {import('./servico/registros.js').Comando} Comando
 * @typedef {Omit<Comando, 'operation_id'> & { rotulo?: string, copias?: Record<string, any> } & Espera} EnvioGuardado
 * @typedef {{ _antes?: Record<string, any>, _manual?: boolean, _so_wifi?: boolean, _fotos?: boolean, _depois_das_fotos?: string[] }} Espera o que é só daqui, e não vai ao servidor
 *   `_antes`: o registro como a pessoa o via ao mexer nele; a cópia daqui é um recorte (dias, só os meus) e pode não o ter
 *   `_manual`: só sobe quando a pessoa pede; `_so_wifi`: espera o Wi-Fi; `_fotos`: só as fotos de um registro que sobe antes; `_depois_das_fotos`: os envios de foto por que espera
 * @typedef {{ operationId: string, payload: any, estado: string, criado_em: string, tentado?: boolean, enviado_em?: string|null, resultado?: any, ultimo_erro?: { codigo: string, mensagem?: string }|null, enviando?: boolean }} ItemDaFila
 */

/** Só as fotos de um registro, que vão depois dele? @param {{ payload?: any }} i */
export const soFotos = (i) => i.payload?._fotos === true;
/** As fotos vão depois de tudo o que espera do registro delas, menos o que espera por elas. @param {EnvioGuardado} p @param {ItemDaFila[]} fila */
export const temQueIrAntes = (p, fila) => p._fotos === true && fila.some((i) => i.estado !== 'enviado' && (i.estado !== 'atencao' || i.payload?.acao === 'criar') && i.payload?.registro_id === p.registro_id && !soFotos(i) && !i.payload._depois_das_fotos);
/** O que segura um envio, além da internet. @param {any} p @param {{ rede?: string, pedido?: { manual: boolean, fotos: boolean } }} o `rede`: o que o aparelho diz dela; `pedido`: a pessoa já mandou enviar @returns {'pessoa'|'wifi'|null} */
export const oQueSegura = (p, { rede, pedido }) => (p?._manual && !pedido?.manual ? 'pessoa' : p?._so_wifi && rede === 'movel' && !pedido?.fotos ? 'wifi' : null);

/**
 * O tipo de envio, no contrato do motor de sincronização.
 * @param {{ enviar: (c: Comando) => Promise<any>, versaoAtual: (p: EnvioGuardado) => Promise<number>, registroAtual?: (p: EnvioGuardado) => Promise<any>, paraTexto?: (conteudo: any) => Promise<string>, esperar?: (p: EnvioGuardado, o: { operationId: string }) => Promise<boolean> }} o
 *   `versaoAtual`: relê a versão do registro para o "Tentar de novo" de um conflito; `registroAtual`: o registro no servidor, nulo se ele ainda não chegou lá;
 *   `paraTexto`: foto guardada → base64; `esperar`: ver `oQueSegura`
 */
export const tipoDeEnvioDoStudio = ({ enviar, versaoAtual, registroAtual, paraTexto = async (x) => x, esperar }) => ({
  tipo: TIPO_DE_ENVIO,
  versao: 1,
  offline: true,
  // As fotos que esperam o Wi-Fi não seguram as outras mudanças do mesmo registro.
  recursos: (/** @type {EnvioGuardado} */ p) => [p._fotos ? `studio-fotos:${p.arquivos?.[0]?.arquivo_id}` : `studio:${p.registro_id}`],
  ...(esperar ? { esperar } : {}),
  rotulo: (/** @type {EnvioGuardado} */ p) => p.rotulo ?? '',
  enviar: async (/** @type {any} */ p, /** @type {{ operationId: string }} */ { operationId }) => {
    const comando = { ...p, operation_id: operationId };
    for (const k of ['rotulo', 'copias', '_antes', '_manual', '_so_wifi', '_fotos', '_depois_das_fotos']) delete comando[k];
    if (p._fotos) {
      const r = await registroAtual?.(p);
      // Sem código, o motor tenta de novo antes de pedir atenção: o registro ainda pode estar a caminho.
      if (!r) throw new Error('o registro destas fotos ainda não chegou ao servidor');
      comando.valores = fotosQueFaltam(r.valores, p.valores ?? {});
      // A resposta se perdeu e elas já estão lá: mandar de novo seria outra mudança.
      if (!comando.valores) return { registro: r, versao: r.versao, avisos: [] };
      comando.versao_registro = r.versao;
    }
    if (p.arquivos?.length) comando.arquivos = await Promise.all(p.arquivos.map(async (/** @type {any} */ f) => ({ ...f, conteudo: await paraTexto(f.conteudo) })));
    return enviar(comando);
  },
  // "Tentar de novo" num conflito é a pessoa dizendo que o dela vale, depois de ver o que mudou.
  reajustar: async (/** @type {EnvioGuardado} */ p, /** @type {{ ultimoErro: any }} */ { ultimoErro }) => (ultimoErro?.codigo === 'registro_desatualizado' ? { ...p, versao_registro: await versaoAtual(p) } : p),
});

/**
 * O que se guarda para enviar. Um registro que ainda tem envio esperando cita a versão que ele VAI ter.
 * @param {{ acao: Comando['acao'], modulo: { id: string, versao: number, documento: any }, empresa_id: string, ambiente: 'teste'|'real', registro: { id: string, versao?: number, titulo?: string }, valores?: Record<string, any>, copias?: Record<string, any>, arquivos?: any[], motivo?: string, etapa?: string, agora: string, aparelho: string, usuario_id: string, aplicativo_id?: string|null, arquivos_depois?: string[], espera?: Espera }} o
 *   `arquivos_depois`: as fotos que vão num envio próprio; `copias`: o que veio do cadastro escolhido, só para mostrar aqui; o servidor relê
 * @param {{ pendentes?: ItemDaFila[], referenciar?: (operationId: string, caminho: string) => string }} [fila]
 * @returns {EnvioGuardado}
 */
export const montarEnvio = (o, { pendentes = [], referenciar } = {}) => {
  const deste = pendentes.filter((i) => i.payload?.registro_id === o.registro.id && i.estado !== 'enviado');
  // Confirmado, o registro não recebe mais fotos: a confirmação vai depois de todas.
  const fotos = o.acao === 'confirmar' && referenciar ? deste.filter(soFotos) : [];
  const anterior = fotos.at(-1) ?? deste.filter((i) => !soFotos(i)).pop();
  /** @type {any} */
  const versao = anterior && referenciar ? referenciar(anterior.operationId, 'versao') : o.registro.versao;
  return {
    acao: o.acao, modulo_id: o.modulo.id, versao_definicao: o.modulo.versao, empresa_id: o.empresa_id, ambiente: o.ambiente, registro_id: o.registro.id,
    ...(o.acao === 'criar' ? {} : { versao_registro: versao }),
    ...(o.valores ? { valores: o.valores } : {}), ...(o.copias && Object.keys(o.copias).length ? { copias: o.copias } : {}), ...(o.arquivos?.length ? { arquivos: o.arquivos } : {}), ...(o.arquivos_depois?.length ? { arquivos_depois: o.arquivos_depois } : {}), ...o.espera, ...(fotos.length ? { _depois_das_fotos: fotos.map((i) => /** @type {any} */ (referenciar)(i.operationId, 'versao')) } : {}), ...(o.motivo ? { motivo: o.motivo } : {}), ...(o.etapa ? { etapa: o.etapa } : {}),
    criado_no_aparelho: o.agora, aparelho: o.aparelho, usuario_no_aparelho: o.usuario_id, ...(o.aplicativo_id ? { aplicativo_id: o.aplicativo_id } : {}),
    rotulo: `${o.modulo.documento.nome}${o.registro.titulo ? `: ${o.registro.titulo}` : ''}`,
  };
};

/** @param {any} r registro que o servidor já tem @returns {keyof typeof ESTADOS_DA_OPERACAO} */
const estadoNoServidor = (r) => (r?.revisar?.length ? 'necessita_revisao' : r?.situacao === 'aguardando_aprovacao' ? 'aguardando_aprovacao' : 'sincronizado');

/** Em que pé está um envio. @param {ItemDaFila} i @param {{ online?: boolean }} [o] @returns {keyof typeof ESTADOS_DA_OPERACAO} */
export const estadoDaOperacao = (i, { online = true } = {}) => {
  if (i.estado === 'enviado') return estadoNoServidor(i.resultado?.registro);
  if (i.estado === 'atencao') return i.ultimo_erro?.codigo === 'registro_desatualizado' ? 'em_conflito' : 'rejeitado';
  if (i.enviando) return 'sincronizando';
  return i.tentado || online ? 'pendente' : 'local';
};

/**
 * A versão do registro depois do que ESTE aparelho já mandou: a tela pode estar aberta desde antes de o envio subir. Só vale
 * em sequência; uma mudança de outra pessoa no meio quebra a conta, e o servidor responde que mudou.
 * @param {{ id: string, versao?: number }} registro @param {ItemDaFila[]} itens
 */
export const versaoDepoisDosMeus = (registro, itens) => {
  const minhas = new Set(itens.filter((i) => i.estado === 'enviado' && i.payload?.registro_id === registro.id).map((i) => i.resultado?.versao));
  let versao = registro.versao ?? 0;
  while (minhas.has(versao + 1)) versao += 1;
  return versao;
};

/** O último envio deste registro foi recusado e espera a pessoa? @param {any} r */
export const envioParado = (r) => Boolean(r?._operacao) && (r._estado === 'em_conflito' || r._estado === 'rejeitado');

/** O registro já na etapa que a pessoa escolheu aqui. O que as regras de hoje não aceitam fica à vista até o servidor responder. @param {any} def @param {any} r @param {string} etapa @param {any} ctx */
const naEtapa = (def, r, etapa, ctx) => {
  const e = etapasDe(def);
  const p = passarDeEtapa(def, r, etapa, { ...ctx, grupos: null, acoes: ACOES_DA_PASSAGEM });
  return p.ok === true ? p.valores : e ? { ...r.valores, [e.campo]: etapa } : r.valores;
};

/**
 * As fotos que ainda esperam, à vista no registro delas. Ele já pode ter subido: a situação continua a dele.
 * @param {any} def @param {any} antes @param {ItemDaFila} i @param {any} grupos
 */
const comAsFotosQueEsperam = (def, antes, i, grupos) => {
  const vem = Object.entries(i.payload.valores ?? {}).filter(([id]) => { const c = campoDe(def, id); return c && podeVerCampo(c, grupos); });
  const r = { ...antes, valores: { ...antes.valores, ...Object.fromEntries(vem.map(([id, v]) => [id, juntarFotos(antes.valores?.[id], v)])) }, revisar: (antes.revisar ?? []).filter((/** @type {string} */ id) => !Object.hasOwn(i.payload.valores ?? {}, id)), _fotos_esperando: (antes._fotos_esperando ?? 0) + (i.payload.arquivos?.length ?? 0) };
  if (i.estado === 'atencao' && !antes._operacao) return { ...r, _estado: estadoDaOperacao(i), _operacao: i.operationId, _codigo: i.ultimo_erro?.codigo ?? null, _motivo: i.ultimo_erro?.mensagem ?? null };
  return antes._estado === 'necessita_revisao' ? { ...r, _estado: estadoNoServidor(r) } : r;
};

/** O que se digitou, sem o que é de um campo que esta pessoa não vê: num aparelho dividido, pode ter sido outra. @param {any} def @param {Record<string, any>|undefined} valores @param {any} grupos */
const soOQueVe = (def, valores, grupos) => Object.fromEntries(Object.entries(valores ?? {}).filter(([id]) => podeVerCampo(campoDe(def, id) ?? {}, grupos)));
/** O registro que a cópia daqui não tem, como estava ao ser mexido. O que o servidor diz que não existe não volta. @param {any} def @param {ItemDaFila} i @param {any} grupos */
const deAntes = (def, i, grupos) => {
  const antes = i.payload._antes;
  if (!antes || i.ultimo_erro?.codigo === 'nao_encontrado') return undefined;
  const valores = soOQueVe(def, antes.valores, grupos);
  // O nome guardado pode trazer um campo que deixou de ser visto: sai de novo do que se vê hoje.
  return { ...antes, valores, titulo: tituloDoRegistro(def, valores, antes.numero ?? null) };
};

/**
 * A lista como a pessoa espera ver: o que veio do servidor mais o que ela fez aqui e ainda não subiu. Não altera nada
 * guardado; a conta e as regras são as mesmas do servidor.
 * @param {any} def @param {any[]} doServidor @param {ItemDaFila[]} itens em ordem de criação
 * @param {{ hoje: string, fuso?: string|null, usuario?: { id: string, rotulo: string }, grupos?: import('./acesso.js').GruposDaPessoa, online?: boolean, sumiu?: (i: ItemDaFila) => boolean }} ctx
 *   `sumiu`: o que este envio gravou devia estar em `doServidor`; não estando, alguém o excluiu depois
 */
export const comOsDoAparelho = (def, doServidor, itens, ctx) => {
  const porId = new Map(doServidor.map((r) => [r.id, { ...r, _estado: estadoNoServidor(r) }]));
  /** O que espera atrás de um envio recusado não sobe sozinho: continua valendo a recusa, e não "vai subir". @type {Map<string, Record<string, any>>} */
  const parados = new Map();
  const esperando = new Set(itens.filter((i) => i.estado !== 'enviado' && !soFotos(i)).map((i) => i.payload.registro_id));
  // As fotos vão depois do registro, mesmo guardadas antes dele.
  for (const i of [...itens.filter((x) => !soFotos(x)), ...itens.filter(soFotos)]) {
    const c = i.payload;
    const antes = porId.get(c.registro_id) ?? (i.estado === 'enviado' || soFotos(i) ? undefined : deAntes(def, i, ctx.grupos ?? null));
    if (soFotos(i) && i.estado !== 'enviado') { if (antes) porId.set(c.registro_id, comAsFotosQueEsperam(def, antes, i, ctx.grupos ?? null)); continue; }
    const estado = estadoDaOperacao(i, { online: ctx.online });
    if (i.estado === 'enviado') {
      const r = i.resultado?.registro;
      if (r && !antes && !esperando.has(r.id) && ctx.sumiu?.(i)) continue;
      if (r && (!antes || antes.versao < r.versao)) { if (r.excluido_em) porId.delete(r.id); else porId.set(r.id, { ...r, _estado: estado }); }
      continue;
    }
    const atras = parados.get(c.registro_id);
    const parou = !atras && (estado === 'rejeitado' || estado === 'em_conflito');
    if (parou) parados.set(c.registro_id, { _estado: estado, _operacao: i.operationId, _codigo: i.ultimo_erro?.codigo ?? null, _motivo: i.ultimo_erro?.mensagem ?? null });
    const falta = parados.get(c.registro_id) ?? { _estado: estado };
    // Recusado: vale o que o servidor tem, e o que a pessoa digitou fica guardado para ela corrigir. O que nem chegou a existir lá continua à vista.
    if ((parou && c.acao !== 'criar') || (falta._operacao && antes?.versao)) {
      if (antes) porId.set(c.registro_id, { ...antes, ...falta, _digitado: { ...antes._digitado, ...soOQueVe(def, c.valores, ctx.grupos ?? null) }, _copias: { ...antes._copias, ...c.copias } });
      continue;
    }
    if (c.acao === 'excluir') { if (!atras) porId.delete(c.registro_id); continue; }
    const mexe = ['criar', 'alterar', 'confirmar'].includes(c.acao);
    const r = mexe ? prepararRegistro(def, c.valores ?? {}, { grupos: ctx.grupos ?? null, anteriores: c.acao === 'criar' ? null : antes?.valores ?? {}, hoje: ctx.hoje, fuso: ctx.fuso, agora: c.criado_no_aparelho ?? i.criado_em, usuario: ctx.usuario, copias: c.copias }) : null;
    const valores = r?.valores ?? (c.acao === 'passar' && antes ? naEtapa(def, antes, c.etapa, { ...ctx, agora: i.criado_em }) : antes?.valores) ?? {};
    const situacao = c.acao === 'confirmar' ? (r?.pedeAprovacao || r?.soNoServidor.includes('aprovacao') ? 'aguardando_aprovacao' : 'confirmado')
      : { aprovar: 'confirmado', recusar: 'recusado', cancelar: 'cancelado' }[/** @type {string} */ (c.acao)] ?? antes?.situacao ?? 'aberto';
    porId.set(c.registro_id, {
      id: c.registro_id, numero: null, versao: 0, revisar: [], criado_em: c.criado_no_aparelho ?? i.criado_em, ...antes,
      situacao, valores, titulo: tituloDoRegistro(def, valores, antes?.numero ?? null), ...falta,
    });
  }
  // O que só existe aqui vem primeiro, do mais novo para o mais antigo.
  const novos = [...porId.values()].filter((r) => r.numero === null).reverse();
  return [...novos, ...[...porId.values()].filter((r) => r.numero !== null)];
};

/**
 * O nome da cópia que o aparelho guarda de uma lista. Muda quando muda a versão, o que a pessoa vê ou a própria pessoa:
 * assim a cópia antiga, que pode ter campo a mais ou a menos, nunca é continuada, e sim trocada por uma nova.
 * @param {{ versao: number, documento: any, grupos?: any }} modulo @param {string} usuarioId
 */
export const visaoDoModulo = (modulo, usuarioId) => {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (const letra of textoEstavel([modulo.versao, modulo.grupos ?? null, usuarioId, modulo.documento])) {
    const n = /** @type {number} */ (letra.codePointAt(0));
    a = Math.imul(a ^ n, 2654435761);
    b = Math.imul(b ^ n, 1597334677);
  }
  return `v${modulo.versao}x${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`;
};
