/** MAK Studio (D-PROD-744) — o que a tela de usar um módulo criado chama. */
import { reduzirFoto } from '@/lib/imagens/reduzirFoto';
import { conferirFotoEscolhida, emMegas } from '@/lib/imagens/fotosDaTarefa';
import { bytesDoBlob, bytesParaBase64, comoDataUrl } from '@/lib/arquivos/conteudoBinario';
import { baixarArquivo } from '@/lib/baixarArquivo';
import { operacoesDoStudio } from '@/apis/mak-studio';
import { usoDoStudio } from '@/makStudio/porta/usoNoMaike.js';
import { LIMITES } from '../../compartilhado/makStudio/constantes.js';
import { IMAGEM, nomeDoArquivo, tipoDoConteudo } from '../../compartilhado/makStudio/arquivos.js';
import { DEFAULT_MENU, findMenuItemByUrl } from '@/lib/menuConfig';
import { canAccessPage } from '@/lib/permissions';
import { ehAdministrador, getCachedUser, permissaoEfetivaGuardada } from '@/services/sessionService';
import { enviarEstes } from '@/services/sincronizacaoService';
import { t } from '@/lib/i18n';

export { usoDoStudio };
/** Manda estes já: os que esperavam a pessoa e, com `fotos`, também os que esperavam o Wi-Fi. @param {string[]} ids @param {{ fotos?: boolean }} [o] */
export const enviarDoStudio = (ids, o) => enviarEstes(ids, o);
/** Esta pessoa abre a tela do sistema? A mesma permissão do menu, a que já está no aparelho. @param {string} tela a página */
export const podeAbrirTela = (tela) => {
  const usuario = getCachedUser();
  const item = findMenuItemByUrl(DEFAULT_MENU, tela);
  return !item || ehAdministrador(usuario) || canAccessPage(permissaoEfetivaGuardada(usuario), item.id, item.moduleId);
};
/** @typedef {import('../../compartilhado/makStudio/uso.js').Disponivel} Disponivel */
/** @typedef {import('../../compartilhado/makStudio/uso.js').Quem} Quem */

export { CHAVE_DO_USO } from '@/domain/makStudio/chaves';
/** Tudo o que a pessoa usa: módulos, aplicativos e os campos a mais dos cadastros. @param {{ empresa_id: string, ambiente: 'teste'|'real' }} onde @returns {Promise<Disponivel[]>} */
export const listarDisponiveis = async (onde) => {
  const todos = await usoDoStudio.disponiveis(onde);
  // Sem internet nem cópia não se sabe quais são: dizer "nenhum" esconderia o menu até recarregar a página.
  if (!todos) throw new Error('sem a lista do que foi criado neste aparelho');
  return todos;
};

/** O que o registro deixou em outros módulos; só com internet. @param {{ modulo_id: string, empresa_id: string, ambiente: 'teste'|'real', registro_id: string }} onde */
export const efeitosDoRegistro = (onde) => operacoesDoStudio.efeitos(onde);

/** O que aconteceu com o registro, do mais novo para o mais antigo; só com internet. @param {{ modulo_id: string, empresa_id: string, ambiente: 'teste'|'real', registro_id: string, cursor?: string|null }} onde */
export const historicoDoRegistro = (onde) => operacoesDoStudio.historico(onde);

/** Os comentários e as visões guardadas (D-PROD-817); só com internet. */
export const { comentarios: comentariosDoRegistro, comentar, apagarComentario, pessoas: pessoasDoModulo, visoes: visoesGuardadas, criarVisao, alterarVisao, apagarVisao } = operacoesDoStudio;
/** A recusa do servidor como a tela a diz; nulo quando ele nem respondeu. @param {any} erro @returns {{ codigo: string, mensagem: string }|null} */
export const recusaDoServidor = (erro) => (typeof erro?.details?.motivo === 'string' ? { codigo: erro.details.motivo, mensagem: String(erro.mensagemDaFila ?? '') } : null);

/** Quem lançou o registro, ou nulo quando não dá para saber agora. O que ainda não subiu é de quem está no aparelho. @param {Disponivel} modulo @param {Quem} quem @param {any} registro @returns {Promise<string|null>} */
export const quemLancou = async (modulo, quem, registro) => {
  if (!registro.criado_por || registro.criado_por === quem.usuario.id) return quem.usuario.rotulo;
  return operacoesDoStudio.lancadoPor({ modulo_id: modulo.id, empresa_id: quem.empresa_id, ambiente: quem.ambiente, registro_id: registro.id }).catch(() => null);
};

/**
 * A imagem de um arquivo do registro, pronta para mostrar (`data:`); nulo quando ela não está neste aparelho nem ao alcance.
 * @param {{ modulo: Disponivel, quem: Quem, registroId: string|null, novas?: { get: (id: string) => any } }} uso @param {{ arquivo_id: string, mime: string }} arquivo @returns {Promise<string|null>}
 */
export const imagemDoArquivo = async ({ modulo, quem, registroId, novas }, arquivo) => {
  const nova = novas?.get(arquivo.arquivo_id);
  const r = nova ? { conteudo: nova } : registroId ? await usoDoStudio.foto(modulo, quem, registroId, arquivo.arquivo_id).catch(() => null) : null;
  if (!r?.conteudo) return null;
  return typeof r.conteudo === 'string' ? `data:${r.mime ?? arquivo.mime};base64,${r.conteudo}` : comoDataUrl(r.conteudo);
};

/** Do tamanho de sempre ao menor que ainda se lê: a foto precisa caber num envio, que pode sair de um sinal fraco. */
const REDUCOES = [{}, { lado: 1280, qualidade: 0.7 }, { lado: 1024, qualidade: 0.6 }];
/**
 * Confere e reduz uma foto escolhida. @param {File} arquivo @returns {Promise<{ ok: true, foto: File|Blob, nome: string }|{ ok: false, motivo: string }>}
 */
export const prepararFoto = async (arquivo) => {
  const conferida = /** @type {any} */ (conferirFotoEscolhida(arquivo));
  if (conferida.ok === false) return { ok: false, motivo: conferida.motivo };
  /** @type {File|Blob} */ let foto = conferida.arquivo;
  for (const como of REDUCOES) {
    foto = await reduzirFoto(foto, como);
    if (foto.size <= LIMITES.bytesPorArquivo) return { ok: true, foto, nome: String(arquivo.name || 'foto.jpg').slice(0, 120) };
  }
  return { ok: false, motivo: t('studio.fotoGrande', 'Esta foto é grande demais mesmo depois de reduzida. Tire de novo ou escolha outra.') };
};

/**
 * Confere um documento escolhido pelos bytes dele; imagem passa pela mesma redução da foto.
 * @param {File} arquivo @returns {Promise<{ ok: true, foto: File|Blob, nome: string }|{ ok: false, motivo: string }>}
 */
export const prepararDocumento = async (arquivo) => {
  const nome = String(arquivo.name || '');
  // Reduzida, a imagem vira JPEG: o nome acompanha.
  const comoFoto = async (/** @type {File} */ imagem) => { const r = await prepararFoto(imagem); return r.ok ? { ...r, nome: nomeDoArquivo(nome.replace(/\.(jpe?g|png|webp)$/i, ''), r.foto.type) } : r; };
  if (String(arquivo.type).startsWith('image/') || /\.(jpe?g|png|webp|hei[cf])$/i.test(nome)) return comoFoto(arquivo);
  if (arquivo.size > LIMITES.bytesPorDocumento) return { ok: false, motivo: t('studio.documentoGrande', '"{{nome}}" tem {{tamanho}}, e o limite é {{limite}}. Diminua o arquivo ou divida em partes.', { nome, tamanho: emMegas(arquivo.size), limite: emMegas(LIMITES.bytesPorDocumento) }) };
  const bytes = await bytesDoBlob(arquivo);
  const mime = tipoDoConteudo(bytesParaBase64(bytes));
  // Todo texto solto pareceria uma tabela: aqui o nome também conta.
  if (!mime || (mime === 'text/csv' && !/\.csv$/i.test(nome))) return { ok: false, motivo: t('studio.documentoOutroTipo', '"{{nome}}" não é um arquivo aceito. Escolha um PDF, uma planilha (XLSX ou CSV) ou uma imagem.', { nome }) };
  const certo = new File([/** @type {ArrayBuffer} */ (bytes.buffer)], nome, { type: mime });
  return IMAGEM.test(mime) ? comoFoto(certo) : { ok: true, foto: certo, nome: nomeDoArquivo(nome, mime) };
};

/**
 * Entrega um documento do registro ao navegador, para guardar; nada se abre no site. Falso quando ele não está ao alcance.
 * @param {{ modulo: Disponivel, quem: Quem, registroId: string|null, novas?: { get: (id: string) => any } }} uso @param {{ arquivo_id: string, nome: string, mime: string }} arquivo
 */
export const baixarDocumento = async ({ modulo, quem, registroId, novas }, arquivo) => {
  const nova = novas?.get(arquivo.arquivo_id);
  const r = nova ? { conteudo: nova } : registroId ? await usoDoStudio.foto(modulo, quem, registroId, arquivo.arquivo_id, { baixar: true }).catch(() => null) : null;
  if (!r?.conteudo) return false;
  baixarArquivo(nomeDoArquivo(arquivo.nome, arquivo.mime), 'application/octet-stream', r.conteudo);
  return true;
};
