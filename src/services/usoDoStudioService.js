/** MAK Studio (D-PROD-744) — o que a tela de usar um módulo criado chama. */
import { reduzirFoto } from '@/lib/imagens/reduzirFoto';
import { conferirFotoEscolhida } from '@/lib/imagens/fotosDaTarefa';
import { operacoesDoStudio } from '@/apis/mak-studio';
import { usoDoStudio } from '@/makStudio/porta/usoNoMaike.js';
import { LIMITES } from '../../compartilhado/makStudio/constantes.js';
import { t } from '@/lib/i18n';

export { usoDoStudio };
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
