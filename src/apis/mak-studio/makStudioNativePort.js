/**
 * MAK Studio — a porta HTTP dos módulos criados (D-PROD-741), do lado de quem USA (a de quem cria vem com as telas dela).
 *
 * Nada aqui é novo no jeito de funcionar sem internet: a cópia é a de `nativeRequest`, a lista que cresce é a
 * sincronização incremental, e o envio é UM tipo do motor de sincronização, que serve para qualquer módulo criado.
 */

import { nativeRequest } from '../_core/nativeHttpClient.js';
import { API_ERROR_CODES, ApiError } from '../_core/ApiError.js';
import { getOfflineTenant } from '@/lib/offline/offlineTenant';
import { registrarLeiturasDependentes } from '@/lib/offline/leiturasOffline';
import { esquecerResposta, lerResposta, listarCaminhosGuardados } from '@/lib/offline/respostasOffline';
import { registrarFamiliaIncremental } from '@/lib/offline/sincronizacaoIncremental';
import { classificarFalhaDeEnvio, registrarTipoDeEnvio } from '@/lib/offline/sincronizacao/motorDeSincronizacao';
import { TIPO_REGISTRO_STUDIO } from '@/lib/offline/sincronizacao/tiposDeEnvio';
import { bytesDoBlob, bytesParaBase64, eBlob } from '@/lib/arquivos/conteudoBinario';
import { tipoDeEnvioDoStudio } from '../../../compartilhado/makStudio/aparelho.js';
import { camposVivos, politicaOffline } from '../../../compartilhado/makStudio/definicao.js';

const RESOURCE = 'RegistroStudio';
const ctx = (/** @type {string} */ operation) => ({ operation, resource: RESOURCE });
/** @typedef {{ empresa_id: string, ambiente: string }} Onde @typedef {Onde & { modulo_id: string }} OndeNoModulo */

/** Os parâmetros sempre na mesma ordem: a cópia do aparelho é achada pelo caminho. @param {Record<string, any>} p */
const consulta = (p) => new URLSearchParams(Object.entries(p).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => [k, String(v)])).toString();
const caminhoDisponiveis = (/** @type {Onde} */ { empresa_id, ambiente }) => `/studio/disponiveis?${consulta({ empresa_id, ambiente })}`;
const caminhoDaLista = (/** @type {OndeNoModulo & { visao: string }} */ { empresa_id, ambiente, modulo_id, visao }) => `/studio/aparelho/${[empresa_id, ambiente, modulo_id, visao].map(encodeURIComponent).join('/')}/registros`;
const caminhoDasOpcoes = (/** @type {OndeNoModulo & { campo_id: string, busca?: string }} */ { modulo_id, empresa_id, ambiente, campo_id, busca }) => `/studio/opcoes?${consulta({ modulo_id, empresa_id, ambiente, campo_id, busca })}`;

/**
 * O servidor diz o motivo em `details.motivo` e a frase pronta para a pessoa; a fila guarda os dois.
 * @param {unknown} erro
 */
const comMotivo = (erro) => {
  const { code, cause, details, operation, resource } = /** @type {any} */ (erro) ?? {};
  const motivo = cause?.details?.motivo;
  if (typeof motivo !== 'string') return erro;
  const novo = new ApiError(code, { operation, resource, details, cause: { ...cause, code: motivo } });
  const frase = typeof cause.message === 'string' ? cause.message.trim() : '';
  return frase ? Object.assign(novo, { mensagemDaFila: `${frase.charAt(0).toUpperCase()}${frase.slice(1)}.`.replace(/\.\.$/, '.') }) : novo;
};
/** @param {string} caminho @param {Record<string, any>} opcoes @param {string} operacao @returns {Promise<any>} */
const pedir = (caminho, opcoes, operacao) => nativeRequest(caminho, { ...opcoes, autenticado: true }, ctx(operacao)).catch((e) => { throw comMotivo(e); });
/** Leitura que pode ser feita sem internet: sem cópia guardada, `null`. @param {string} caminho @param {string} operacao */
const lerComCopia = (caminho, operacao) => pedir(caminho, {}, operacao).catch((e) => { if (e?.code === API_ERROR_CODES.PROVIDER_UNAVAILABLE) return null; throw e; });

export const operacoesDoStudio = Object.freeze({
  /** @param {Onde} o */
  disponiveis: async (o) => (await lerComCopia(caminhoDisponiveis(o), 'disponiveisStudio'))?.definicoes ?? null,
  /** @param {OndeNoModulo & { visao: string }} o */
  lista: (o) => lerComCopia(caminhoDaLista(o), 'listaDoAparelhoStudio'),
  /** @param {OndeNoModulo & { campo_id: string, busca?: string }} o */
  opcoes: (o) => lerComCopia(caminhoDasOpcoes(o), 'opcoesStudio'),
  /** Uma página direto do servidor, com o filtro inteiro. @param {Record<string, any>} o */
  consultar: ({ modulo_id, empresa_id, ambiente, situacoes, filtros, ordem, ...o }) => pedir(`/studio/registros?${consulta({
    modulo_id, empresa_id, ambiente, situacao: situacoes?.join(','), filtros: filtros?.length ? JSON.stringify(filtros) : null, ordem: ordem?.campo, direcao: ordem?.direcao, ...o,
  })}`, {}, 'consultarStudio'),
  /** @param {OndeNoModulo & { registro_id: string, arquivo_id: string }} o */
  foto: ({ registro_id, arquivo_id, ...o }) => pedir(`/studio/registros/${encodeURIComponent(registro_id)}/arquivos/${encodeURIComponent(arquivo_id)}?${consulta(o)}`, {}, 'fotoStudio'),
  /** @param {any} comando */
  executar: (comando) => pedir('/studio/registros', { method: 'POST', body: comando }, 'executarStudio'),
  /** Sempre o de agora, nunca o da cópia. @param {OndeNoModulo & { registro_id: string }} o */
  registro: async ({ registro_id, modulo_id, empresa_id, ambiente }) =>
    (await pedir(`/studio/registros/${encodeURIComponent(registro_id)}?${consulta({ modulo_id, empresa_id, ambiente })}`, { somenteRede: true }, 'registroStudio')).registro,
});

/** Registra o tipo no motor. Roda ao carregar este arquivo; exportado para os testes (que zeram o motor). */
export const registrarEnvioDoStudio = () => registrarTipoDeEnvio({
  ...tipoDeEnvioDoStudio({
    enviar: operacoesDoStudio.executar, versaoAtual: async (p) => (await operacoesDoStudio.registro(p)).versao,
    paraTexto: async (conteudo) => {
      if (typeof conteudo === 'string') return conteudo;
      if (eBlob(conteudo)) return bytesParaBase64(await bytesDoBlob(conteudo));
      throw new Error('a foto não foi lida do aparelho para o envio');
    },
  }),
  tipo: TIPO_REGISTRO_STUDIO,
});
registrarEnvioDoStudio();

registrarFamiliaIncremental(/^\/studio\/aparelho\/[^/?]+\/(?:teste|real)\/[^/?]+\/[a-z0-9]+\/registros$/, {
  ordem: (a, b) => Number(b?.numero ?? 0) - Number(a?.numero ?? 0),
});

/** O que o módulo precisa ter no aparelho para ser usado sem internet. @param {Onde} onde @param {any[]} definicoes */
const leiturasDosModulos = (onde, definicoes) => definicoes.filter((d) => d.tipo === 'modulo').flatMap((d) => {
  const p = politicaOffline(d.documento);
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
