/**
 * MAK Studio — armazém em memória: para os testes do serviço e para demonstração com dados fictícios. Não é o banco: some
 * ao fechar. Obedece ao mesmo contrato (`porta.js`), com transação de verdade: falhou no meio, nada fica.
 */

import { decimal } from '../../plataforma/index.js';
import { semAcento } from '../constantes.js';
import { RecusaDoStudio } from './porta.js';

const copia = (/** @type {any} */ v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
/** Texto igual para conteúdo igual, em qualquer ordem de chave. @param {any} v @returns {string} */
const estavel = (v) => (Array.isArray(v) ? `[${v.map(estavel).join(',')}]` : v && typeof v === 'object' ? `{${Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${estavel(v[k])}`).join(',')}}` : JSON.stringify(v ?? null));

const coluna = (/** @type {any} */ l) => l?.numero ?? l?.data ?? l?.vinculo ?? l?.texto ?? null;
const compara = (/** @type {any} */ a, /** @type {any} */ b, /** @type {boolean} */ numero) => (a === b ? 0 : a === null ? 1 : b === null ? -1 : numero ? decimal.comparar(decimal.lerDecimal(a), decimal.lerDecimal(b)) : a < b ? -1 : 1);

export const criarArmazemEmMemoria = () => {
  /** @type {Map<string, any>} */
  const clientes = new Map();
  let vez = Promise.resolve();
  const novo = () => ({ definicoes: {}, versoes: [], registros: {}, efeitos: [], arquivos: {}, numeros: {}, operacoes: {}, trilha: [] });

  /** @param {any} e @returns {import('./porta.js').Armazem} */
  const armazem = (e) => ({
    lerDefinicao: async (id) => copia(e.definicoes[id] ?? null),
    listarDefinicoes: async () => copia(Object.values(e.definicoes)),
    criarDefinicao: async (d) => { e.definicoes[d.id] = copia(d); },
    alterarDefinicao: async (id, versao, dados) => { if (e.definicoes[id]?.versao !== versao) return false; Object.assign(e.definicoes[id], copia(dados)); return true; },
    lerVersao: async (id, numero) => copia(e.versoes.find((/** @type {any} */ v) => v.definicao_id === id && v.numero === numero) ?? null),
    listarVersoes: async (id) => copia(e.versoes.filter((/** @type {any} */ v) => v.definicao_id === id)),
    criarVersao: async (v) => { e.versoes.push(copia(v)); },
    lerRegistro: async (id) => copia(e.registros[id] ?? null),
    criarRegistro: async (r) => { e.registros[r.id] = copia(r); },
    alterarRegistro: async (id, versao, dados) => { if (e.registros[id]?.versao !== versao) return false; Object.assign(e.registros[id], copia(dados)); return true; },
    listarRegistros: async (f) => {
      const do_ = (/** @type {any} */ r, /** @type {string} */ campo) => r.indice.filter((/** @type {any} */ l) => l.campo_id === campo);
      const serve = (/** @type {any} */ r) => (f.filtros ?? []).every(({ campo, op, valor }) => do_(r, campo).some((/** @type {any} */ l) => {
        const v = coluna(l);
        const c = compara(v, l.data && String(valor).length === 10 ? `${valor}T00:00:00.000Z` : String(valor), l.numero !== null);
        return op === 'igual' ? c === 0 : op === 'maior_igual' ? c >= 0 : op === 'menor_igual' ? c <= 0 : op === 'em' ? valor.map(String).includes(String(v)) : false;
      }));
      const ordem = f.ordem ?? { campo: 'numero', direcao: 'desc' };
      const chave = (/** @type {any} */ r) => (ordem.campo === 'numero' ? String(r.numero) : ordem.campo === 'criado_em' ? r.criado_em : ordem.campo === 'atualizado_em' ? r.alterado_em : coluna(do_(r, ordem.campo)[0]));
      const numerica = (/** @type {any} */ r) => ordem.campo === 'numero' || (do_(r, ordem.campo)[0]?.numero ?? null) !== null;
      const sinal = ordem.direcao === 'desc' ? -1 : 1;
      const todos = Object.values(e.registros)
        .filter((r) => r.definicao_id === f.definicao_id && r.ambiente === f.ambiente && r.empresa_id === f.empresa_id && !r.excluido_em && (!f.busca || semAcento(f.busca).split(' ').every((p) => r.busca.includes(p))) && serve(r))
        .sort((a, b) => sinal * compara(chave(a), chave(b), numerica(a) && numerica(b)) || b.numero - a.numero);
      const inicio = f.cursor ? todos.findIndex((r) => r.id === f.cursor) + 1 : 0;
      const pagina = todos.slice(inicio, inicio + f.limite);
      return { registros: copia(pagina), proximo: inicio + f.limite < todos.length ? pagina[pagina.length - 1].id : null };
    },
    proximoNumero: async (chave) => { e.numeros[chave] = (e.numeros[chave] ?? 0) + 1; return e.numeros[chave]; },
    efeitosDoRegistro: async (id) => copia(e.efeitos.filter((/** @type {any} */ x) => x.registro_id === id)),
    criarEfeito: async (x) => { if (!e.efeitos.some((/** @type {any} */ y) => y.chave === x.chave)) e.efeitos.push(copia(x)); },
    desfazerEfeito: async (chave) => { const x = e.efeitos.find((/** @type {any} */ y) => y.chave === chave); if (x) x.estado = 'desfeito'; },
    lerArquivo: async (id) => copia(e.arquivos[id] ?? null),
    criarArquivo: async (f) => { e.arquivos[f.id] = copia(f); },
    umaVezSo: async (operationId, conteudo, fazer) => {
      const marca = estavel(conteudo);
      const antes = e.operacoes[operationId];
      if (antes) {
        if (antes.marca !== marca) throw new RecusaDoStudio('operacao_repetida', 'este código já foi usado com outro conteúdo', {}, 'conflito');
        return { repetido: true, resposta: copia(antes.resposta) };
      }
      const resposta = await fazer();
      e.operacoes[operationId] = { marca, resposta: copia(resposta) };
      return { repetido: false, resposta };
    },
    anotar: async (evento) => { e.trilha.push(copia(evento)); },
  });

  return Object.freeze({
    /** @template T @param {string} clienteId @param {(a: import('./porta.js').Armazem) => Promise<T>} fazer @returns {Promise<T>} */
    transacao: (clienteId, fazer) => {
      const rodar = async () => {
        const rascunho = copia(clientes.get(clienteId) ?? novo());
        const r = await fazer(armazem(rascunho));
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
