/**
 * D-PROD-759 — o arquivo que a pessoa anexa na conversa, antes de sair do aparelho. Puro, fora a redução da foto.
 *
 * Quem decide se o arquivo serve é o servidor, pelos bytes. Aqui só se evita mandar o que ele vai recusar e se reduz a
 * foto sem perder a letra miúda da nota.
 */
import { reduzirFoto } from '@/lib/imagens/reduzirFoto';
import { t } from '@/lib/i18n';

/** Os mesmos tetos do servidor (`documentosService.js`). */
export const MAX_ARQUIVOS = 8;
export const MAX_BYTES = 3 * 1024 * 1024;
export const ACEITOS = 'image/*,application/pdf,.pdf,.csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
/** Nota fiscal tem letra pequena: lado maior e menos compressão que a foto da tarefa. */
const LADO_DO_PAPEL = 2200;
const QUALIDADE_DO_PAPEL = 0.85;
const IMAGENS_LIDAS = new Set(['image/jpeg', 'image/png', 'image/webp']);

/** @typedef {'imagem'|'pdf'|'planilha'} FormaDoArquivo */

/** @param {{ name?: string, type?: string }} arquivo @returns {FormaDoArquivo|null} */
export const formaDoArquivo = (arquivo) => {
  const tipo = String(arquivo?.type || '').toLowerCase();
  const nome = String(arquivo?.name || '').toLowerCase();
  if (tipo.startsWith('image/') || /\.(jpe?g|png|webp|heic|heif)$/.test(nome)) return 'imagem';
  if (tipo === 'application/pdf' || nome.endsWith('.pdf')) return 'pdf';
  return /\.(csv|xlsx)$/.test(nome) ? 'planilha' : null;
};

/** Erro com a frase que a pessoa lê. */
export class ArquivoRecusado extends Error {}

/**
 * O arquivo pronto para mandar.
 * @param {File} arquivo
 * @returns {Promise<File|Blob>}
 */
export const prepararArquivo = async (arquivo) => {
  const forma = formaDoArquivo(arquivo);
  if (!forma) throw new ArquivoRecusado(t('settings.anexoTipoNaoAceito', 'Mande foto, PDF ou planilha (CSV ou XLSX).'));
  let pronto = /** @type {File|Blob} */ (arquivo);
  if (forma === 'imagem') {
    const lida = IMAGENS_LIDAS.has(String(arquivo.type).toLowerCase());
    pronto = await reduzirFoto(arquivo.type ? arquivo : new File([arquivo], arquivo.name, { type: 'image/heic' }), { lado: LADO_DO_PAPEL, qualidade: QUALIDADE_DO_PAPEL, sempreJpeg: !lida });
    if (!IMAGENS_LIDAS.has(String(pronto.type).toLowerCase())) throw new ArquivoRecusado(t('settings.anexoFotoNaoAbre', 'Este aparelho não conseguiu converter a foto. Mande em JPEG ou PNG.'));
  }
  if (!pronto.size) throw new ArquivoRecusado(t('settings.anexoVazio', 'O arquivo está vazio.'));
  if (pronto.size > MAX_BYTES) throw new ArquivoRecusado(t('settings.anexoGrande', 'O arquivo passa de 3 MB. Mande uma foto por página ou um PDF menor.'));
  return pronto;
};

/** @param {Blob} arquivo @returns {Promise<string>} */
export const emBase64 = async (arquivo) => {
  const bytes = new Uint8Array(await arquivo.arrayBuffer());
  let texto = '';
  for (let i = 0; i < bytes.length; i += 0x8000) texto += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(texto);
};

/** "nota-4512.jpg", "nota-4512.jpg e mais 2". @param {ReadonlyArray<{ nome: string }>} arquivos */
export const nomeDosArquivos = (arquivos) =>
  arquivos.length > 1 ? t('settings.anexoEMais', '{{nome}} e mais {{count}}', { nome: arquivos[0].nome, count: arquivos.length - 1 }) : arquivos[0]?.nome ?? '';

/** "1 foto", "2 fotos", "PDF", "Planilha". @param {ReadonlyArray<{ forma: FormaDoArquivo }>} arquivos */
export const oQueSao = (arquivos) => {
  const formas = new Set(arquivos.map((a) => a.forma));
  if (formas.size > 1) return t('settings.anexoArquivos', { one: '{{count}} arquivo', other: '{{count}} arquivos' }, { count: arquivos.length });
  if (formas.has('imagem')) return t('settings.anexoFotos', { one: '{{count}} foto', other: '{{count}} fotos' }, { count: arquivos.length });
  return formas.has('pdf') ? 'PDF' : t('settings.anexoPlanilha', 'Planilha');
};
