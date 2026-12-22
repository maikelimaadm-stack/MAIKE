/** Serviço da lixeira (D-PROD-730): a página no formato do motor Base1 e a volta de um item. */

import { listLixeira, restaurarItem } from '@/apis/lixeira';

/** O máximo que o servidor devolve por vez. */
const LIMITE_DO_SERVIDOR = 100;

export const NA_LIXEIRA = 'na_lixeira';
export const RESTAURADOS = 'restaurados';

/** @param {{ empresaId: string|null, tipo?: string, situacao?: string, limit?: number, cursor?: string|null, q?: string }} p */
export const listarLixeiraPagina = async ({ empresaId, tipo = '', situacao = NA_LIXEIRA, limit = LIMITE_DO_SERVIDOR, cursor = null, q = '' }) => {
  const limite = Math.min(limit, LIMITE_DO_SERVIDOR);
  const pagina = await listLixeira({
    empresa_id: empresaId ?? undefined,
    tipo: tipo || undefined,
    situacao: situacao === RESTAURADOS ? RESTAURADOS : undefined,
    busca: q?.trim().slice(0, 200) || undefined,
    cursor: cursor ?? undefined,
    limite,
  });
  return {
    items: pagina.itens,
    next_cursor: pagina.proximo_cursor,
    has_more: pagina.proximo_cursor !== null,
    total: pagina.total ?? pagina.itens.length,
    limit: limite,
    tipos: pagina.tipos,
  };
};

export { restaurarItem as restaurarDaLixeira };
