/**
 * MAK Studio — armazém em memória: para os testes do serviço e para demonstração com dados fictícios. Não é o banco: some
 * ao fechar. Obedece ao mesmo contrato (`porta.js`), com transação de verdade: falhou no meio, nada fica.
 */

import { semAcento, textoEstavel } from '../constantes.js';
import { consultarPeloIndice } from '../consulta.js';
import { RecusaDoStudio } from './porta.js';

/** Como o banco: o que se lê volta igual, mas com as chaves em outra ordem. */
const copia = (/** @type {any} */ v) => (v === undefined ? undefined : JSON.parse(textoEstavel(v)));
const sem = (/** @type {any} */ o, /** @type {string} */ chave) => Object.fromEntries(Object.entries(o).filter(([k]) => k !== chave));

/** @param {any} e @param {import('./porta.js').Escopo} f @returns {any[]} */
const doEscopo = (e, f) => Object.values(e.registros).filter((r) => r.definicao_id === f.definicao_id && r.ambiente === f.ambiente && r.empresa_id === f.empresa_id && !r.excluido_em);
/** @param {any} e @param {import('./porta.js').Escopo & { sem_busca_em?: number[] }} f */
const procuraveis = (e, f) => doEscopo(e, f).filter((r) => !f.sem_busca_em?.includes(r.versao_indice));
/** @param {any} e @param {import('./porta.js').Recorte} f @returns {Set<string>} */
const noRecorte = (e, f) => new Set(f.nenhum ? [] : doEscopo(e, f).filter((r) => (f.mexido_desde === null || r.alterado_em >= f.mexido_desde || f.pendentes.includes(r.situacao)) && (f.criado_por === null || r.criado_por === f.criado_por))
  .sort((a, b) => (a.alterado_em < b.alterado_em ? 1 : -1)).slice(0, f.maximo).map((r) => r.id));

/** @param {{ cadastros?: Record<string, Record<string, any>>, pessoas?: string[], acessos?: import('./porta.js').Acesso[], semTabelas?: boolean }} [o] `cadastros`: alvo → id → cadastro; `pessoas`: ids que existem (sem a lista, qualquer um); `acessos`: o de cada pessoa da conta; `semTabelas`: como um banco sem os comentários e as visões */
export const criarArmazemEmMemoria = ({ cadastros = {}, pessoas, acessos = [], semTabelas = false } = {}) => {
  /** @type {Map<string, any>} */
  const clientes = new Map();
  let vez = Promise.resolve();
  const novo = () => ({ definicoes: {}, versoes: [], registros: {}, efeitos: [], arquivos: {}, numeros: {}, operacoes: {}, trilha: [], comentarios: [], visoes: {}, avisos: [] });

  /** @param {any} e @param {import('./porta.js').Acesso} acesso @returns {import('./porta.js').Armazem} */
  const armazem = (e, { usuario }) => ({
    lerDefinicao: async (id) => copia(e.definicoes[id] ?? null),
    listarDefinicoes: async () => copia(Object.values(e.definicoes).map((d) => sem(d, 'rascunho'))),
    detalhesDaLista: async () => copia(Object.values(e.definicoes).map((d) => {
      const reais = Object.values(e.registros).filter((x) => x.definicao_id === d.id && x.ambiente === 'real' && !x.excluido_em);
      return { id: d.id, rascunho: d.rascunho, alterado_em: '1970-01-01T00:00:00.000Z', registros: [...new Set(reais.map((x) => x.empresa_id))].map((empresa_id) => ({ empresa_id, quantos: reais.filter((x) => x.empresa_id === empresa_id).length })) };
    })),
    idDaChave: (chave) => `x_${chave.replace(/[^a-z0-9]+/g, '_')}`,
    criarDefinicao: async (d) => { e.definicoes[d.id] = copia(d); },
    alterarDefinicao: async (id, versao, dados) => { if (e.definicoes[id]?.versao !== versao) return false; Object.assign(e.definicoes[id], copia(dados)); return true; },
    lerVersoes: async (quais) => copia(e.versoes.filter((/** @type {any} */ v) => quais.some((q) => q.definicao_id === v.definicao_id && q.numero === v.numero))),
    ultimaVersao: async (id) => copia(e.versoes.filter((/** @type {any} */ v) => v.definicao_id === id).sort((/** @type {any} */ x, /** @type {any} */ y) => y.numero - x.numero)[0] ?? null),
    listarVersoes: async (id) => copia(e.versoes.filter((/** @type {any} */ v) => v.definicao_id === id).map((/** @type {any} */ v) => sem(v, 'documento')).reverse()),
    criarVersao: async (v) => { e.versoes.push(copia(v)); },
    pessoasQueExistem: async (ids) => ids.filter((id) => !pessoas || pessoas.includes(id)),
    lerCadastro: async (alvo, id) => copia(cadastros[alvo]?.[id] ?? null),
    listarCadastro: async (alvo, _empresaId, { busca, limite }) => {
      const todos = Object.values(cadastros[alvo] ?? {}).filter((c) => c.ativo !== false && semAcento(c.rotulo).includes(semAcento(busca)));
      return { itens: copia(todos.slice(0, limite)), completo: todos.length <= limite };
    },
    lerRegistro: async (id) => copia(e.registros[id] ?? null),
    lerRegistros: async (ids) => copia(ids.map((id) => e.registros[id]).filter(Boolean)),
    criarRegistro: async (r) => { e.registros[r.id] = copia(r); },
    alterarRegistro: async (id, versao, dados) => { if (e.registros[id]?.versao !== versao) return false; Object.assign(e.registros[id], copia(dados)); return true; },
    listarRegistros: async (f) => {
      const { registros, proximo } = consultarPeloIndice(procuraveis(e, f), f.consulta, f);
      return { registros: copia(registros), proximo };
    },
    somarRegistros: async (f) => {
      const { quantidade, totais } = consultarPeloIndice(procuraveis(e, f), f.consulta, { limite: 1 });
      return { quantidade, totais };
    },
    mudancasDosRegistros: async (f) => {
      const cabe = noRecorte(e, f);
      const todos = Object.values(e.registros).filter((r) => r.definicao_id === f.definicao_id && r.ambiente === f.ambiente && r.empresa_id === f.empresa_id && (f.desde ? r.alterado_em >= f.desde : cabe.has(r.id)))
        .sort((x, y) => (x.alterado_em < y.alterado_em ? -1 : x.alterado_em > y.alterado_em ? 1 : x.id < y.id ? -1 : 1));
      const inicio = f.cursor ? todos.findIndex((r) => r.id === f.cursor) + 1 : 0;
      const pagina = todos.slice(inicio, inicio + f.limite);
      return { registros: copia(pagina.filter((r) => cabe.has(r.id))), excluidos: pagina.filter((r) => !cabe.has(r.id)).map((r) => r.id), proximo: inicio + f.limite < todos.length ? pagina[pagina.length - 1].id : null };
    },
    registrosNoRecorte: async (f) => { const cabe = noRecorte(e, f); return f.ids.filter((id) => cabe.has(id)); },
    versoesDoIndice: async (id, ambiente) => [...new Set(Object.values(e.registros).filter((r) => r.definicao_id === id && r.ambiente === ambiente && !r.excluido_em).map((r) => r.versao_indice))],
    registrosPorVersao: async (id, ambiente, versoes, limite) => {
      const todos = Object.values(e.registros).filter((r) => r.definicao_id === id && r.ambiente === ambiente && !r.excluido_em && versoes.includes(r.versao_indice));
      return { registros: copia(todos.slice(0, Math.max(0, limite))), quantos: todos.length };
    },
    guardarIndice: async (id, versao, dados) => { if (e.registros[id]?.versao === versao) Object.assign(e.registros[id], copia(dados)); },
    proximoNumero: async (chave) => { e.numeros[chave] = (e.numeros[chave] ?? 0) + 1; return e.numeros[chave]; },
    efeitosDoRegistro: async (id) => copia(e.efeitos.filter((/** @type {any} */ x) => x.registro_id === id)),
    criarEfeito: async (x) => { if (!e.efeitos.some((/** @type {any} */ y) => y.chave === x.chave)) e.efeitos.push(copia(x)); },
    desfazerEfeito: async (chave) => { const x = e.efeitos.find((/** @type {any} */ y) => y.chave === chave); if (x) x.estado = 'desfeito'; },
    donoDoArquivo: async (id) => e.arquivos[id]?.registro_id ?? null,
    lerArquivo: async (id) => copia(e.arquivos[id] ?? null),
    criarArquivo: async (f) => { e.arquivos[f.id] = copia(f); },
    acessosDaConta: async () => acessos,
    nomesDasPessoas: async (ids) => Object.fromEntries([...acessos.map((x) => x.usuario), usuario].filter((u) => ids.includes(u.id)).map((u) => [u.id, u.rotulo])),
    temComentarios: async () => !semTabelas,
    comentariosDoRegistro: async (id, { cursor, limite }) => {
      const todos = e.comentarios.filter((/** @type {any} */ c) => c.registro_id === id).reverse();
      const inicio = cursor ? todos.findIndex((/** @type {any} */ c) => c.id === cursor) + 1 : 0;
      const linhas = todos.slice(inicio, inicio + limite);
      return { linhas: copia(linhas), proximo: inicio + limite < todos.length ? linhas[linhas.length - 1].id : null };
    },
    lerComentario: async (id) => copia(e.comentarios.find((/** @type {any} */ c) => c.id === id) ?? null),
    criarComentario: async (c) => { e.comentarios.push(copia(c)); },
    apagarComentario: async (id, em) => { const c = e.comentarios.find((/** @type {any} */ x) => x.id === id); if (c) Object.assign(c, { apagado_em: em, texto: '', marcados: [] }); },
    avisarMarcados: async (o) => { e.avisos.push(copia(o)); },
    temVisoes: async () => !semTabelas,
    visoesDoModulo: async (f) => copia(Object.values(e.visoes).filter((v) => v.definicao_id === f.definicao_id && v.empresa_id === f.empresa_id && v.ambiente === f.ambiente && (v.de_todos || v.dono_id === f.pessoa))),
    lerVisao: async (id) => copia(e.visoes[id] ?? null),
    criarVisao: async (v) => { e.visoes[v.id] = copia(v); },
    alterarVisao: async (id, versao, dados) => { if (e.visoes[id]?.versao !== versao) return false; Object.assign(e.visoes[id], copia(dados)); return true; },
    apagarVisao: async (id) => { delete e.visoes[id]; },
    umaVezSo: async (tipo, operationId, conteudo, fazer) => {
      const marca = textoEstavel(conteudo);
      const chave = `${tipo}:${operationId}`;
      const antes = e.operacoes[chave];
      if (antes) {
        if (antes.marca !== marca) throw new RecusaDoStudio('operacao_repetida', 'este código já foi usado com outro conteúdo', {}, 'conflito');
        return { repetido: true, resposta: copia(antes.resposta) };
      }
      const resposta = await fazer();
      e.operacoes[chave] = { marca, resposta: copia(resposta) };
      return { repetido: false, resposta };
    },
    anotar: async (evento) => { e.trilha.push(copia(evento)); },
    // Como no banco: a trilha diz quem e quando; aqui, o que o evento já traz e quem abriu a transação.
    trilhaDoRegistro: async (id, { entidade, cursor, limite }) => {
      const todas = e.trilha.map((/** @type {any} */ x, /** @type {number} */ i) => ({ ...x, n: i })).filter((/** @type {any} */ x) => x.entidade === entidade && x.id === id).reverse();
      const daqui = todas.filter((/** @type {any} */ x) => cursor === null || x.n < Number(cursor));
      const pagina = daqui.slice(0, limite);
      const alterado = e.registros[id]?.alterado_em ?? '1970-01-01T00:00:00.000Z';
      return { linhas: copia(pagina.map((/** @type {any} */ x) => ({ id: String(x.n), acao: x.acao, quem: usuario.rotulo, em: alterado, antes: x.antes ?? null, depois: x.depois ?? null }))), proximo: daqui.length > limite ? String(pagina[pagina.length - 1].n) : null };
    },
  });

  return Object.freeze({
    /** `quem` é o próprio acesso, já pronto. @template T @param {import('./porta.js').Acesso} acesso @param {(a: import('./porta.js').Armazem, acesso: import('./porta.js').Acesso) => Promise<T>} fazer @returns {Promise<T>} */
    transacao: (acesso, fazer) => {
      const { clienteId } = acesso;
      const rodar = async () => {
        const rascunho = copia(clientes.get(clienteId) ?? novo());
        const r = await fazer(armazem(rascunho, acesso), acesso);
        clientes.set(clienteId, rascunho);
        return r;
      };
      const minha = vez.then(rodar);
      vez = minha.then(() => undefined, () => undefined);
      return minha;
    },
    /** Só para conferir nos testes. @param {string} clienteId */
    ver: (clienteId) => copia(clientes.get(clienteId) ?? novo()),
  });
};
