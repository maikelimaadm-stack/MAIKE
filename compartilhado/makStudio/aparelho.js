/**
 * MAK Studio — o lado do aparelho: montar o comando, mostrar o que ainda não subiu e dizer em que pé está.
 *
 * Não há fila aqui. A fila, a ordem, as tentativas e o "Tentar de novo" são do motor de sincronização que o sistema já
 * tem: o Studio só declara UM tipo de envio (`studio.registro`), que serve para qualquer módulo criado.
 */

import { prepararRegistro, tituloDoRegistro } from './registro.js';

/** Nome guardado na fila dos celulares: nunca muda. */
export const TIPO_DE_ENVIO = 'studio.registro';

export const ESTADOS_DA_OPERACAO = Object.freeze({
  local: 'Só neste aparelho', pendente: 'Esperando enviar', sincronizando: 'Enviando', sincronizado: 'Sincronizado',
  em_conflito: 'Em conflito', rejeitado: 'Recusado', aguardando_aprovacao: 'Aguardando aprovação', necessita_revisao: 'Precisa de revisão',
});

/**
 * @typedef {import('./servico/registros.js').Comando} Comando
 * @typedef {Omit<Comando, 'operation_id'> & { rotulo?: string }} EnvioGuardado
 * @typedef {{ operationId: string, payload: any, estado: string, criado_em: string, tentado?: boolean, resultado?: any, codigo?: string|null, enviando?: boolean }} ItemDaFila
 */

/**
 * O tipo de envio, no contrato do motor de sincronização.
 * @param {{ enviar: (c: Comando) => Promise<any>, versaoAtual: (p: EnvioGuardado) => Promise<number>, paraTexto?: (conteudo: any) => Promise<string> }} o
 *   `versaoAtual`: relê a versão do registro para o "Tentar de novo" de um conflito; `paraTexto`: foto guardada → base64.
 */
export const tipoDeEnvioDoStudio = ({ enviar, versaoAtual, paraTexto = async (x) => x }) => ({
  tipo: TIPO_DE_ENVIO,
  versao: 1,
  offline: true,
  recursos: (/** @type {EnvioGuardado} */ p) => [`studio:${p.registro_id}`],
  rotulo: (/** @type {EnvioGuardado} */ p) => p.rotulo ?? '',
  enviar: async (/** @type {any} */ p, /** @type {{ operationId: string }} */ { operationId }) => {
    const comando = { ...p, operation_id: operationId };
    delete comando.rotulo;
    if (p.arquivos?.length) comando.arquivos = await Promise.all(p.arquivos.map(async (/** @type {any} */ f) => ({ ...f, conteudo: await paraTexto(f.conteudo) })));
    return enviar(comando);
  },
  // "Tentar de novo" num conflito é a pessoa dizendo que o dela vale, depois de ver o que mudou.
  reajustar: async (/** @type {EnvioGuardado} */ p, /** @type {{ ultimoErro: any }} */ { ultimoErro }) => (ultimoErro?.codigo === 'registro_desatualizado' ? { ...p, versao_registro: await versaoAtual(p) } : p),
});

/**
 * O que se guarda para enviar. Um registro que ainda tem envio esperando cita a versão que ele VAI ter.
 * @param {{ acao: Comando['acao'], modulo: { id: string, versao: number, documento: any }, empresa_id: string, ambiente: 'teste'|'real', registro: { id: string, versao?: number, titulo?: string }, valores?: Record<string, any>, arquivos?: any[], motivo?: string, agora: string, aparelho: string, usuario_id: string, aplicativo_id?: string|null }} o
 * @param {{ pendentes?: ItemDaFila[], referenciar?: (operationId: string, caminho: string) => string }} [fila]
 * @returns {EnvioGuardado}
 */
export const montarEnvio = (o, { pendentes = [], referenciar } = {}) => {
  const anterior = pendentes.filter((i) => i.payload?.registro_id === o.registro.id && i.estado !== 'enviado').pop();
  /** @type {any} */
  const versao = anterior && referenciar ? referenciar(anterior.operationId, 'versao') : o.registro.versao;
  return {
    acao: o.acao, modulo_id: o.modulo.id, versao_definicao: o.modulo.versao, empresa_id: o.empresa_id, ambiente: o.ambiente, registro_id: o.registro.id,
    ...(o.acao === 'criar' ? {} : { versao_registro: versao }),
    ...(o.valores ? { valores: o.valores } : {}), ...(o.arquivos?.length ? { arquivos: o.arquivos } : {}), ...(o.motivo ? { motivo: o.motivo } : {}),
    criado_no_aparelho: o.agora, aparelho: o.aparelho, usuario_no_aparelho: o.usuario_id, ...(o.aplicativo_id ? { aplicativo_id: o.aplicativo_id } : {}),
    rotulo: `${o.modulo.documento.nome}${o.registro.titulo ? `: ${o.registro.titulo}` : ''}`,
  };
};

/** @param {any} r registro que o servidor já tem @returns {keyof typeof ESTADOS_DA_OPERACAO} */
const estadoNoServidor = (r) => (r?.revisar?.length ? 'necessita_revisao' : r?.situacao === 'aguardando_aprovacao' ? 'aguardando_aprovacao' : 'sincronizado');

/** Em que pé está um envio. @param {ItemDaFila} i @param {{ online?: boolean }} [o] @returns {keyof typeof ESTADOS_DA_OPERACAO} */
export const estadoDaOperacao = (i, { online = true } = {}) => {
  if (i.estado === 'enviado') return estadoNoServidor(i.resultado?.registro);
  if (i.estado === 'atencao') return i.codigo === 'registro_desatualizado' ? 'em_conflito' : 'rejeitado';
  if (i.enviando) return 'sincronizando';
  return i.tentado || online ? 'pendente' : 'local';
};

/**
 * A lista como a pessoa espera ver: o que veio do servidor mais o que ela fez aqui e ainda não subiu. Não altera nada
 * guardado; a conta e as regras são as mesmas do servidor.
 * @param {any} def @param {any[]} doServidor @param {ItemDaFila[]} itens em ordem de criação
 * @param {{ hoje: string, usuario?: { id: string, rotulo: string }, grupos?: import('./acesso.js').GruposDaPessoa, online?: boolean }} ctx
 */
export const comOsDoAparelho = (def, doServidor, itens, ctx) => {
  const porId = new Map(doServidor.map((r) => [r.id, { ...r, _estado: estadoNoServidor(r) }]));
  for (const i of itens) {
    const c = i.payload;
    const antes = porId.get(c.registro_id);
    const estado = estadoDaOperacao(i, { online: ctx.online });
    if (i.estado === 'enviado') {
      const r = i.resultado?.registro;
      if (r && (!antes || antes.versao < r.versao)) { if (r.excluido_em) porId.delete(r.id); else porId.set(r.id, { ...r, _estado: estado }); }
      continue;
    }
    if (estado === 'rejeitado' || estado === 'em_conflito') { if (antes) porId.set(c.registro_id, { ...antes, _estado: estado }); continue; }
    if (c.acao === 'excluir') { porId.delete(c.registro_id); continue; }
    const mexe = ['criar', 'alterar', 'confirmar'].includes(c.acao);
    const r = mexe ? prepararRegistro(def, c.valores ?? {}, { grupos: ctx.grupos ?? null, anteriores: c.acao === 'criar' ? null : antes?.valores ?? {}, hoje: ctx.hoje, agora: c.criado_no_aparelho ?? i.criado_em, usuario: ctx.usuario }) : null;
    const valores = r?.valores ?? antes?.valores ?? {};
    const situacao = c.acao === 'confirmar' ? (r?.pedeAprovacao || r?.soNoServidor.includes('aprovacao') ? 'aguardando_aprovacao' : 'confirmado')
      : { aprovar: 'confirmado', recusar: 'recusado', cancelar: 'cancelado' }[/** @type {string} */ (c.acao)] ?? antes?.situacao ?? 'aberto';
    porId.set(c.registro_id, {
      id: c.registro_id, numero: null, versao: 0, revisar: [], criado_em: c.criado_no_aparelho ?? i.criado_em, ...antes,
      situacao, valores, titulo: tituloDoRegistro(def, valores, antes?.numero ?? null), _estado: estado,
    });
  }
  // O que só existe aqui vem primeiro, do mais novo para o mais antigo.
  const novos = [...porId.values()].filter((r) => r.numero === null).reverse();
  return [...novos, ...[...porId.values()].filter((r) => r.numero !== null)];
};
