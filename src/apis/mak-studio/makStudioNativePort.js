/**
 * MAK Studio — a porta HTTP dos módulos criados (D-PROD-741), do lado de quem USA (a de quem cria vem com as telas dela).
 *
 * Nada aqui é novo no jeito de funcionar sem internet: a cópia é a de `nativeRequest`, a lista que cresce é a
 * sincronização incremental, e o envio é UM tipo do motor de sincronização, que serve para qualquer módulo criado.
 */

import { nativeRequest } from '../_core/nativeHttpClient.js';
import { API_ERROR_CODES } from '../_core/ApiError.js';
import { comMotivo } from './motivoDoServidor.js';
import { horaDaResposta } from '@/lib/offline/horaDasRespostas';
import { getOfflineTenant } from '@/lib/offline/offlineTenant';
import { registrarLeiturasDependentes } from '@/lib/offline/leiturasOffline';
import { esquecerResposta, lerResposta, listarCaminhosGuardados } from '@/lib/offline/respostasOffline';
import { registrarFamiliaIncremental } from '@/lib/offline/sincronizacaoIncremental';
import { classificarFalhaDeEnvio, registrarTipoDeEnvio, registrosDoAparelhoDoTipo, sessaoDaFila } from '@/lib/offline/sincronizacao/motorDeSincronizacao';
import { pedidoDaPessoa } from '@/lib/offline/sincronizacao/pedidosDaPessoa';
import { TIPO_REGISTRO_STUDIO } from '@/lib/offline/sincronizacao/tiposDeEnvio';
import { bytesDoBlob, bytesParaBase64, eBlob } from '@/lib/arquivos/conteudoBinario';
import { tipoDeRede } from '@/lib/app/tipoDeRede';
import { contadorDeCopiasDoAparelho } from '@/lib/offline/copiasDoAparelho';
import { t } from '@/lib/i18n';
import { oQueSegura, temQueIrAntes, tipoDeEnvioDoStudio } from '../../../compartilhado/makStudio/aparelho.js';
import { camposVivos, politicaOffline } from '../../../compartilhado/makStudio/definicao.js';

const RESOURCE = 'RegistroStudio';
const ctx = (/** @type {string} */ operation) => ({ operation, resource: RESOURCE });
/** @typedef {{ empresa_id: string, ambiente: string }} Onde @typedef {Onde & { modulo_id: string }} OndeNoModulo */

/** Os parâmetros sempre na mesma ordem: a cópia do aparelho é achada pelo caminho. @param {Record<string, any>} p */
const consulta = (p) => new URLSearchParams(Object.entries(p).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => [k, String(v)])).toString();
const caminhoDisponiveis = (/** @type {Onde} */ { empresa_id, ambiente }) => `/studio/disponiveis?${consulta({ empresa_id, ambiente })}`;
const caminhoDaLista = (/** @type {OndeNoModulo & { visao: string }} */ { empresa_id, ambiente, modulo_id, visao }) => `/studio/aparelho/${[empresa_id, ambiente, modulo_id, visao].map(encodeURIComponent).join('/')}/registros`;
const caminhoDasOpcoes = (/** @type {OndeNoModulo & { campo_id: string, busca?: string }} */ { modulo_id, empresa_id, ambiente, campo_id, busca }) => `/studio/opcoes?${consulta({ modulo_id, empresa_id, ambiente, campo_id, busca })}`;

/** @param {string} caminho @param {Record<string, any>} opcoes @param {string} operacao @returns {Promise<any>} */
const pedir = (caminho, opcoes, operacao) => nativeRequest(caminho, { ...opcoes, autenticado: true }, ctx(operacao)).catch((e) => { throw comMotivo(e); });
/** Leitura que pode ser feita sem internet: sem cópia guardada, `null`. @param {string} caminho @param {string} operacao */
const lerComCopia = (caminho, operacao) => pedir(caminho, {}, operacao).catch((e) => { if (e?.code === API_ERROR_CODES.PROVIDER_UNAVAILABLE) return null; throw e; });

/**
 * De quem é a lista do que se usa: a cópia é achada pela conta da fazenda, e num aparelho dividido outra pessoa entra. Sem
 * internet, a de quem estava antes mostraria os módulos e os campos dela.
 */
const DONO = 'mak_studio_de:';
const donoDe = (/** @type {string} */ caminho) => { try { return window.localStorage.getItem(DONO + caminho); } catch { return null; } };
/** @param {string} caminho */
const marcarDono = (caminho) => { const eu = sessaoDaFila()?.usuario_id; if (eu) try { window.localStorage.setItem(DONO + caminho, eu); } catch { /* sem armazenamento, também não há cópia */ } };
/** @param {string} caminho */
const minhas = async (caminho) => {
  const copias = contadorDeCopiasDoAparelho();
  const r = await lerComCopia(caminho, 'disponiveisStudio');
  const [eu, dono] = [sessaoDaFila()?.usuario_id, donoDe(caminho)];
  if (r && contadorDeCopiasDoAparelho() === copias) marcarDono(caminho);
  else if (eu && dono && dono !== eu) return null;
  return r?.definicoes ?? null;
};

export const operacoesDoStudio = Object.freeze({
  /** @param {Onde} o */
  disponiveis: (o) => minhas(caminhoDisponiveis(o)),
  /** @param {OndeNoModulo & { visao: string }} o */
  lista: (o) => lerComCopia(caminhoDaLista(o), 'listaDoAparelhoStudio'),
  /** Quando saiu o pedido que trouxe a última `lista`. @param {OndeNoModulo & { visao: string }} o */
  listaLidaEm: (o) => horaDaResposta(getOfflineTenant(), caminhoDaLista(o)),
  /** @param {OndeNoModulo & { campo_id: string, busca?: string }} o */
  opcoes: (o) => lerComCopia(caminhoDasOpcoes(o), 'opcoesStudio'),
  /** Uma página direto do servidor, com o filtro inteiro. @param {Record<string, any>} o */
  consultar: ({ modulo_id, empresa_id, ambiente, situacoes, filtros, ordem, ...o }) => pedir(`/studio/registros?${consulta({
    modulo_id, empresa_id, ambiente, situacao: situacoes?.join(','), filtros: filtros?.length ? JSON.stringify(filtros) : null, ordem: ordem?.campo, direcao: ordem?.direcao, ...o,
  })}`, {}, 'consultarStudio'),
  /** @param {OndeNoModulo & { registro_id: string, arquivo_id: string }} o */
  foto: ({ registro_id, arquivo_id, ...o }) => pedir(`/studio/registros/${encodeURIComponent(registro_id)}/arquivos/${encodeURIComponent(arquivo_id)}?${consulta(o)}`, {}, 'fotoStudio'),
  /** O arquivo em bytes, sempre do servidor. @param {OndeNoModulo & { registro_id: string, arquivo_id: string }} o @returns {Promise<{ mime: string, conteudo: ArrayBuffer }>} */
  baixar: async ({ registro_id, arquivo_id, ...o }) => {
    const { tipo, bytes } = await pedir(`/studio/registros/${encodeURIComponent(registro_id)}/arquivos/${encodeURIComponent(arquivo_id)}/baixar?${consulta(o)}`, { arquivo: true, somenteRede: true }, 'baixarArquivoStudio');
    return { mime: tipo, conteudo: bytes };
  },
  /** @param {any} comando */
  executar: (comando) => pedir('/studio/registros', { method: 'POST', body: comando }, 'executarStudio'),
  /** O que o registro fez em outros módulos, agora. @param {OndeNoModulo & { registro_id: string }} o @returns {Promise<Array<{ chave: string, tipo: string, modo: string, estado: string, rascunho?: boolean, destino?: { id: string, numero: string|null } }>>} */
  efeitos: async ({ registro_id, ...o }) => (await pedir(`/studio/registros/${encodeURIComponent(registro_id)}?${consulta(o)}`, { somenteRede: true }, 'efeitosDoRegistroStudio')).efeitos,
  /** O que aconteceu com o registro, uma página por vez. @param {OndeNoModulo & { registro_id: string, cursor?: string|null }} o @returns {Promise<{ passos: import('../../../compartilhado/makStudio/servico/registros.js').Passo[], proximo: string|null }>} */
  historico: ({ registro_id, ...o }) => pedir(`/studio/registros/${encodeURIComponent(registro_id)}/historico?${consulta(o)}`, { somenteRede: true }, 'historicoDoRegistroStudio'),
  /** Os comentários do registro, uma página por vez. @param {OndeNoModulo & { registro_id: string, cursor?: string|null }} o @returns {Promise<{ disponivel: boolean, comentarios: import('../../../compartilhado/makStudio/servico/comentarios.js').Comentario[], proximo: string|null }>} */
  comentarios: ({ registro_id, ...o }) => pedir(`/studio/registros/${encodeURIComponent(registro_id)}/comentarios?${consulta(o)}`, { somenteRede: true }, 'comentariosDoRegistroStudio'),
  /** @param {OndeNoModulo & { operation_id: string, registro_id: string, texto: string, marcados: string[] }} o */
  comentar: ({ registro_id, ...o }) => pedir(`/studio/registros/${encodeURIComponent(registro_id)}/comentarios`, { method: 'POST', body: o }, 'comentarStudio'),
  /** @param {OndeNoModulo & { operation_id: string, registro_id: string, comentario_id: string }} o */
  apagarComentario: ({ comentario_id, ...o }) => pedir(`/studio/comentarios/${encodeURIComponent(comentario_id)}`, { method: 'DELETE', body: o }, 'apagarComentarioStudio'),
  /** Quem mais usa o módulo. @param {OndeNoModulo} o @returns {Promise<Array<{ id: string, nome: string }>>} */
  pessoas: async (o) => (await pedir(`/studio/pessoas?${consulta(o)}`, { somenteRede: true }, 'pessoasStudio')).pessoas,
  /** As visões guardadas. @param {OndeNoModulo} o @returns {Promise<{ disponivel: boolean, para_todos: boolean, visoes: import('../../../compartilhado/makStudio/servico/visoes.js').Visao[] }>} */
  visoes: (o) => pedir(`/studio/visoes?${consulta(o)}`, { somenteRede: true }, 'visoesStudio'),
  /** @param {OndeNoModulo & { operation_id: string, nome: string, de_todos: boolean, dados: any }} o */
  criarVisao: (o) => pedir('/studio/visoes', { method: 'POST', body: o }, 'criarVisaoStudio'),
  /** @param {OndeNoModulo & { operation_id: string, id: string, versao: number, nome?: string, dados?: any }} o */
  alterarVisao: ({ id, ...o }) => pedir(`/studio/visoes/${encodeURIComponent(id)}`, { method: 'PATCH', body: o }, 'alterarVisaoStudio'),
  /** @param {OndeNoModulo & { operation_id: string, id: string, versao: number }} o */
  apagarVisao: ({ id, ...o }) => pedir(`/studio/visoes/${encodeURIComponent(id)}`, { method: 'DELETE', body: o }, 'apagarVisaoStudio'),
  /** O nome de quem lançou; só o servidor sabe o das outras pessoas. @param {OndeNoModulo & { registro_id: string }} o @returns {Promise<string|null>} */
  lancadoPor: async ({ registro_id, ...o }) => (await pedir(`/studio/registros/${encodeURIComponent(registro_id)}?${consulta(o)}`, { somenteRede: true }, 'autorDoRegistroStudio')).lancado_por ?? null,
  /** Sempre o de agora, nunca o da cópia. @param {OndeNoModulo & { registro_id: string }} o */
  registro: async ({ registro_id, modulo_id, empresa_id, ambiente }) =>
    (await pedir(`/studio/registros/${encodeURIComponent(registro_id)}?${consulta({ modulo_id, empresa_id, ambiente })}`, { somenteRede: true }, 'registroStudio')).registro,
});

/** Registra o tipo no motor. Roda ao carregar este arquivo; exportado para os testes (que zeram o motor). */
export const registrarEnvioDoStudio = () => registrarTipoDeEnvio({
  ...tipoDeEnvioDoStudio({
    enviar: operacoesDoStudio.executar, versaoAtual: async (p) => (await operacoesDoStudio.registro(p)).versao,
    registroAtual: (p) => operacoesDoStudio.registro(p).catch((e) => { if (e?.details?.motivo === 'nao_encontrado') return null; throw e; }),
    // D-PROD-812: espera a pessoa mandar, o Wi-Fi, ou (as fotos) o registro delas subir.
    esperar: async (p, { operationId }) => oQueSegura(p, { rede: tipoDeRede(), pedido: pedidoDaPessoa(operationId) }) !== null
      || (p._fotos === true && temQueIrAntes(p, /** @type {any} */ (await registrosDoAparelhoDoTipo(TIPO_REGISTRO_STUDIO)))),
    paraTexto: async (conteudo) => {
      if (typeof conteudo === 'string') return conteudo;
      if (eBlob(conteudo)) return bytesParaBase64(await bytesDoBlob(conteudo));
      throw new Error('o arquivo não foi lido do aparelho para o envio');
    },
  }),
  rotulo: (/** @type {any} */ p) => `${p.rotulo ?? ''}${p._fotos ? ` (${t('common.fotos', 'Fotos').toLocaleLowerCase()})` : ''}`,
  tipo: TIPO_REGISTRO_STUDIO,
});
registrarEnvioDoStudio();

registrarFamiliaIncremental(/^\/studio\/aparelho\/[^/?]+\/(?:teste|real)\/[^/?]+\/[a-z0-9]+\/registros$/, {
  ordem: (a, b) => Number(b?.numero ?? 0) - Number(a?.numero ?? 0),
});

/**
 * O que precisa estar no aparelho para usar sem internet. Os campos criados num cadastro (D-PROD-749) seguem o cadastro, que
 * já se cria e edita sem sinal: deles, faltam só as listas que eles oferecem. @param {Onde} onde @param {any[]} definicoes
 */
const leiturasDosModulos = (onde, definicoes) => definicoes.filter((d) => d.tipo === 'modulo' || d.tipo === 'extensao').flatMap((d) => {
  const p = d.tipo === 'extensao' ? { consultar: false, criar: true, editar: true } : politicaOffline(d.documento);
  const noModulo = { ...onde, modulo_id: d.id };
  const campos = p.criar || p.editar ? camposVivos(d.documento).filter((c) => c.oculto !== true).flatMap((c) => [c, ...(c.campos ?? []).map((/** @type {any} */ f) => ({ ...f, id: `${c.id}.${f.id}` }))]).filter((c) => c.tipo === 'vinculo' && c.aposentado !== true) : [];
  return [...(p.consultar && d.visao ? [caminhoDaLista({ ...noModulo, visao: d.visao })] : []), ...campos.map((c) => caminhoDasOpcoes({ ...noModulo, campo_id: c.id }))];
});

/**
 * Traz agora o que os módulos desta empresa precisam para funcionar sem internet; depois disto, a sincronização do
 * aplicativo mantém. Falha de um não derruba os outros. @param {Onde} onde
 */
export const prepararStudioSemInternet = async (onde) => {
  const caminhos = leiturasDosModulos(onde, (await operacoesDoStudio.disponiveis(onde)) ?? []);
  const vieram = await Promise.all(caminhos.map((c) => lerComCopia(c, 'prepararStudio').then((r) => r !== null, () => false)));
  return { total: caminhos.length, vieram: vieram.filter(Boolean).length };
};

/**
 * Na sincronização: só quem já abriu o Studio neste aparelho faz pedidos dele. O que saiu do alcance da pessoa (módulo
 * retirado, versão trocada, consulta antiga) sai também do aparelho.
 */
registrarLeiturasDependentes(async ({ empresaId, ler }) => {
  const tenant = getOfflineTenant();
  /** @type {string[]} */ const ficam = [];
  let usa = false;
  for (const ambiente of ['real', 'teste']) {
    const onde = { empresa_id: empresaId, ambiente };
    const caminho = caminhoDisponiveis(onde);
    if (!(await lerResposta(tenant, caminho))) continue;
    usa = true;
    try {
      ficam.push(caminho, ...leiturasDosModulos(onde, (await ler(caminho)).definicoes));
      marcarDono(caminho);
    } catch (erro) {
      if (classificarFalhaDeEnvio(erro) !== 'recusado') return [];
    }
  }
  if (!usa) return [];
  const [daLista, daConsulta] = [`/studio/aparelho/${encodeURIComponent(empresaId)}/`, consulta({ empresa_id: empresaId })];
  const desta = (/** @type {string} */ c) => c.startsWith(daLista) || (/^\/studio\/(disponiveis|opcoes|registros)\b/.test(c) && c.slice(c.indexOf('?') + 1).split('&').includes(daConsulta));
  for (const c of await listarCaminhosGuardados(tenant)) if (desta(c) && !ficam.includes(c)) await esquecerResposta(tenant, c);
  return ficam;
});
