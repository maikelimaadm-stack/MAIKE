/** MAK Studio (D-PROD-744) — o que a tela de usar um módulo criado chama. */
import { reduzirFoto } from '@/lib/imagens/reduzirFoto';
import { conferirFotoEscolhida } from '@/lib/imagens/fotosDaTarefa';
import { usoDoStudio } from '@/makStudio/porta/usoNoMaike.js';
import { LIMITES } from '../../compartilhado/makStudio/constantes.js';
import { t } from '@/lib/i18n';

export { usoDoStudio };
/** @typedef {import('../../compartilhado/makStudio/uso.js').Disponivel} Disponivel */
/** @typedef {import('../../compartilhado/makStudio/uso.js').Quem} Quem */

export const CHAVE_DO_USO = 'mak-studio-uso';
/** A chave da consulta dos módulos que a pessoa usa: a mesma no menu e na tela. @param {string|null} empresaId @param {string} [ambiente] */
export const chaveDosModulos = (empresaId, ambiente = 'real') => [CHAVE_DO_USO, 'disponiveis', empresaId, ambiente];
/** Só os módulos: o aplicativo junta módulos que já estão na lista. @param {{ empresa_id: string, ambiente: 'teste'|'real' }} onde @returns {Promise<Disponivel[]>} */
export const listarModulosCriados = async (onde) => (await usoDoStudio.disponiveis(onde)).filter((d) => d.tipo === 'modulo');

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
