/**
 * SQLite no app — etapa 1b: a fila de envio do motor (D-PROD-295) na tabela própria `fila_envio`.
 *
 * A mesma porta da fila (`listar`, `listarResumo`, `ler`, `gravar`, `remover`), com o que cada um precisa passando
 * pela ponte, e só isso:
 *  - `listarResumo`: os itens SEM o payload (meta e resultado) — para contar, mostrar e decidir a ordem;
 *  - `listar`/`ler` com `semArquivos`: o payload, mas as fotos e os áudios ficam como `ArquivoGuardado` (sem bytes);
 *  - `listar`/`ler` completos: com os bytes (só quem vai ENVIAR o item precisa).
 * `listar` aceita filtro por tipo e "sem os já enviados", resolvido no banco.
 *
 * Os arquivos de um item ficam na tabela `arquivos` com banco `maike_fila_envio`, loja `itens` e a chave = id do item.
 * Gravar de volta um item lido "sem arquivos" mantém os mesmos arquivos (nada é lido nem escrito de novo).
 */
import { naFilaDoBanco } from './bancoSQLite.js';
import { acertarArquivos, gravacaoComArquivos, opcoesDaTransacao, soltarArquivos } from './lojaGenerica.js';
import { BANCO_DA_FILA, GRAVAR_LINHA_DA_FILA, LOJA_DA_FILA, itemDaLinhaDaFila, linhaDaFila } from './tabelasProprias.js';
import { carregarArquivos } from './serializacao.js';
import { lerArquivo } from './arquivosDoAparelho.js';

/**
 * Marca do item que veio do RESUMO (sem o payload). Fica no item e nas cópias dele (`{...item}`): gravar um item
 * assim apagaria o payload, e a porta recusa.
 */
export const SEM_PAYLOAD = Symbol.for('maike.filaDeEnvio.semPayload');

/**
 * @typedef {{semArquivos?: boolean, tipo?: string, semEnviados?: boolean}} OpcoesDeListar
 *   `tipo`: só os itens deste tipo; `semEnviados`: sem os já confirmados pelo servidor
 */

const erroDoResumo = () => new Error('item da fila sem o payload (veio do resumo): não pode ser gravado');

/**
 * Linhas → itens. Sem arquivos, decodifica fora da fila do banco; completo, lê os arquivos no mesmo trabalho.
 * @param {(ex: import('./bancoSQLite.js').Executor) => Promise<Record<string, any>[]>} consultar
 * @param {{semArquivos?: boolean, nome: string}} opcoes
 */
const lerItens = async (consultar, opcoes) => {
  const r = await naFilaDoBanco(
    async (ex) => {
      const linhas = await consultar(ex);
      if (opcoes.semArquivos) return { linhas };
      const itens = [];
      for (const linha of linhas) {
        const { item, arquivos } = itemDaLinhaDaFila(linha);
        itens.push(await carregarArquivos(item, arquivos, lerArquivo));
      }
      return { itens };
    },
    { nome: opcoes.nome },
  );
  return r.itens ?? r.linhas.map((l) => itemDaLinhaDaFila(l).item);
};

/** @returns {import('../offline/sincronizacao/filaDeEnvio.js').PortaDaFila} */
export const criarFilaNoSQLite = () => ({
  listar: (opcoes = {}) => {
    const filtros = [];
    const valores = [];
    if (opcoes.tipo !== undefined) {
      filtros.push('tipo = ?');
      valores.push(String(opcoes.tipo));
    }
    if (opcoes.semEnviados) filtros.push("(estado IS NULL OR estado <> 'enviado')");
    const onde = filtros.length ? ` WHERE ${filtros.join(' AND ')}` : '';
    return lerItens((ex) => ex.consultar(`SELECT id, meta, payload, resultado FROM fila_envio${onde} ORDER BY id`, valores), {
      semArquivos: opcoes.semArquivos,
      nome: 'listar a fila de envio',
    });
  },
  listarResumo: async () => {
    const linhas = await naFilaDoBanco((ex) => ex.consultar('SELECT id, meta, resultado FROM fila_envio ORDER BY id'), { nome: 'resumo da fila de envio' });
    return linhas.map((l) => ({ ...itemDaLinhaDaFila(l).item, [SEM_PAYLOAD]: true }));
  },
  ler: async (id, opcoes = {}) => {
    const [item] = await lerItens((ex) => ex.consultar('SELECT id, meta, payload, resultado FROM fila_envio WHERE id = ?', [String(id)]), {
      semArquivos: opcoes.semArquivos,
      nome: 'ler item da fila de envio',
    });
    return item;
  },
  gravar: async (item) => {
    if (/** @type {any} */ (item)?.[SEM_PAYLOAD]) throw erroDoResumo();
    const id = String(item.id);
    await gravacaoComArquivos(
      [item],
      async (ex, contexto) => {
        const linha = linhaDaFila(item, opcoesDaTransacao(contexto));
        const comandos = await acertarArquivos(ex, contexto, BANCO_DA_FILA, LOJA_DA_FILA, id, [...linha.novos.map((a) => a.caminho), ...linha.mantidos]);
        await ex.rodarVarios([{ statement: GRAVAR_LINHA_DA_FILA, values: linha.valores }, ...comandos]);
      },
      { nome: 'gravar item da fila de envio' },
    );
  },
  remover: async (id) => {
    await gravacaoComArquivos(
      [],
      async (ex, contexto) => {
        await soltarArquivos(ex, contexto, BANCO_DA_FILA, LOJA_DA_FILA, String(id));
        await ex.rodar('DELETE FROM fila_envio WHERE id = ?', [String(id)]);
      },
      { nome: 'remover item da fila de envio' },
    );
  },
});

/** Migração do IndexedDB: começa a cópia da fila (a tabela fica vazia, com os arquivos dela). */
export const comecarCopiaDaFila = () =>
  gravacaoComArquivos([], async (ex, contexto) => {
    await soltarArquivos(ex, contexto, BANCO_DA_FILA, LOJA_DA_FILA);
    await ex.rodar('DELETE FROM fila_envio');
  });

/**
 * Migração do IndexedDB: uma fatia de itens (com as mesmas chaves e os arquivos), numa transação.
 * @param {Record<string, any>[]} itens
 */
export const acrescentarNaFila = (itens) =>
  gravacaoComArquivos(
    itens,
    async (ex, contexto) => {
      for (const item of itens) {
        const id = String(item.id);
        const linha = linhaDaFila(item, opcoesDaTransacao(contexto));
        const comandos = await acertarArquivos(ex, contexto, BANCO_DA_FILA, LOJA_DA_FILA, id, [...linha.novos.map((a) => a.caminho), ...linha.mantidos]);
        await ex.rodarVarios([{ statement: GRAVAR_LINHA_DA_FILA, values: linha.valores }, ...comandos]);
      }
    },
    { nome: 'cópia da fila de envio' },
  );
