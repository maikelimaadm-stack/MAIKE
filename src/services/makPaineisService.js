/** MAK Studio, os painéis montados pela pessoa (D-PROD-857) — o que as telas chamam. */
import { paineisDoStudio as porta } from '@/apis/mak-relatorios';
import { linhasDosPaineis } from '@/domain/makRelatorios/meuPainel';
import { t } from '@/lib/i18n';
import { criarGuardadosEDeTodos } from './guardadosEDeTodos';

export { fraseDaRecusa } from './fraseDaRecusa';

/** @param {string} empresaId @returns {Promise<{ linhas: import('@/domain/makRelatorios/meuPainel').LinhaDoPainel[], pode: { ver: boolean, montar: boolean, publicar: boolean } }>} */
export const listarPaineis = async (empresaId) => { const r = await porta.listar(empresaId); return { linhas: linhasDosPaineis(r), pode: r.pode }; };
const doPainel = criarGuardadosEDeTodos({
  porta, linhasDe: linhasDosPaineis,
  textos: { emMudanca: () => '', mudou: () => t('reports.painelMudouAntes', 'Alguém mudou este painel. Confira como ele ficou antes de publicar.') },
});
export const { abrir: abrirPainel, guardarParaMim, excluirGuardado, publicar: publicarPainel, voltarParaVersao, mudarSituacao, listarArquivados, trazerDeVolta } = doPainel;
