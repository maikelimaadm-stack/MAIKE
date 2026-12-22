/**
 * MAK Studio — serviço das definições: rascunho, versões e publicação. Vale para qualquer tipo do ciclo.
 *
 * Versão publicada nunca muda. Publicar para todos só promove uma versão que já foi testada. Voltar a uma versão antiga
 * é trazê-la para o rascunho e publicar de novo, para a história nunca andar para trás.
 */

import { definicaoVisivel } from '../acesso.js';
import { ehObjeto } from '../constantes.js';
import { CICLO_DO_STUDIO } from '../definicoes.js';
import { RecusaDoStudio, naoAchei, negarAcao } from './porta.js';

/** @typedef {import('./porta.js').Acesso} Acesso @typedef {import('./porta.js').Armazem} Armazem @typedef {import('./porta.js').LinhaDaDefinicao} LinhaDaDefinicao */

const copia = (/** @type {any} */ v) => JSON.parse(JSON.stringify(v));

/** A pessoa recebe esta definição nesta empresa e neste ambiente? @param {LinhaDaDefinicao} d @param {Acesso} acesso @param {string} empresaId @param {'teste'|'real'} ambiente */
export const recebe = (d, acesso, empresaId, ambiente) => {
  if (d.situacao !== 'publicado' || !acesso.podeNaEmpresa(empresaId)) return false;
  if (Array.isArray(d.acesso?.empresas) && !d.acesso.empresas.includes(empresaId)) return false;
  if (ambiente === 'teste') return d.versao_teste !== null && (acesso.construtor.includes('configurar') || (d.acesso?.testadores ?? []).includes(acesso.usuario.id));
  return d.versao_real !== null;
};

/** @param {import('./porta.js').PortaDoSistema} porta */
export const criarServicoDeDefinicoes = (porta) => {
  const ciclo = porta.ciclo ?? CICLO_DO_STUDIO;
  /** @param {Acesso} acesso @param {string} acao */
  const exigir = (acesso, acao) => { if (!acesso.construtor.includes(acao)) negarAcao(); };
  /** @param {Armazem} a @param {string} id */
  const ler = async (a, id) => (await a.lerDefinicao(id)) ?? naoAchei('a definição');
  /** @param {Armazem} a @param {string} proprioId */
  const contexto = async (a, proprioId) => ({
    catalogo: porta.catalogo, proprioId,
    modulos: new Map((await a.listarDefinicoes()).filter((d) => d.tipo === 'modulo').map((d) => [d.id, { nome: d.nome, publicado: d.situacao === 'publicado' }])),
  });
  /** @param {Armazem} a @param {LinhaDaDefinicao} d @param {number} esperada @param {Partial<LinhaDaDefinicao>} dados */
  const gravar = async (a, d, esperada, dados) => {
    if (d.versao !== esperada || !(await a.alterarDefinicao(d.id, esperada, { ...dados, versao: esperada + 1 }))) {
      throw new RecusaDoStudio('definicao_desatualizada', 'outra pessoa mudou esta definição; veja a versão atual antes de salvar', { versao: d.versao }, 'conflito');
    }
    return { ...d, ...dados, versao: esperada + 1 };
  };
  /** Ids de campo de qualquer versão já publicada (nunca se apagam, só se aposentam). @param {Armazem} a @param {string} id */
  const publicados = async (a, id) => (await a.listarVersoes(id)).flatMap((v) => (v.documento.campos ?? []).map((/** @type {any} */ c) => c.id));
  /** @param {Armazem} a @param {LinhaDaDefinicao} d */
  const ultima = async (a, d) => (await a.listarVersoes(d.id)).sort((x, y) => y.numero - x.numero)[0] ?? null;
  /** @param {any} documento @param {any} ctx */
  const exigirGuardavel = (documento, ctx) => {
    const r = ciclo.conferir(documento, ctx);
    if (!r.guardavel) throw new RecusaDoStudio('definicao_invalida', 'a definição tem problemas que impedem guardar', { problemas: r.problemas.filter((p) => p.impede === 'rascunho') });
    return r;
  };

  return Object.freeze({
    /** @param {Acesso} acesso @param {{ documento: any }} p */
    criar: (acesso, { documento }) => porta.transacao(acesso.clienteId, async (a) => {
      exigir(acesso, 'configurar');
      const id = porta.novoId();
      const { problemas } = exigirGuardavel(documento, await contexto(a, id));
      const d = { id, tipo: documento.tipo, nome: String(documento.nome), situacao: 'rascunho', rascunho: documento, versao: 1, versao_teste: null, versao_real: null, acesso: { empresas: null, testadores: [] } };
      await a.criarDefinicao(d);
      await a.anotar({ acao: 'criar', entidade: 'definicao', id, depois: { nome: d.nome, tipo: d.tipo } });
      return { definicao: d, problemas };
    }),

    /** Mudança declarativa no rascunho: da tela e da IA, pelo mesmo caminho. `so_simular` mostra sem guardar. @param {Acesso} acesso @param {{ id: string, versao: number, alteracoes: any[], so_simular?: boolean }} p */
    alterar: (acesso, { id, versao, alteracoes, so_simular = false }) => porta.transacao(acesso.clienteId, async (a) => {
      exigir(acesso, 'configurar');
      const d = await ler(a, id);
      const r = ciclo.alterar(d.rascunho, alteracoes, { publicados: await publicados(a, id) });
      if (r.ok !== true) throw new RecusaDoStudio('alteracao_recusada', r.problemas[0].mensagem, { problemas: r.problemas });
      const { problemas } = exigirGuardavel(r.definicao, await contexto(a, id));
      const mudancas = ciclo.comparar(d.rascunho, r.definicao);
      if (so_simular) return { definicao: { ...d, rascunho: r.definicao }, problemas, mudancas, guardado: false };
      const nova = await gravar(a, d, versao, { rascunho: r.definicao, nome: String(r.definicao.nome) });
      await a.anotar({ acao: 'alterar', entidade: 'definicao', id, depois: { alteracoes: alteracoes.length, mudancas: mudancas.map((m) => m.mensagem).slice(0, 20) } });
      return { definicao: nova, problemas, mudancas, guardado: true };
    }),

    /** Desfazer, colar ou voltar a uma versão: troca o rascunho inteiro. @param {Acesso} acesso @param {{ id: string, versao: number, documento?: any, da_versao?: number }} p */
    trocarRascunho: (acesso, { id, versao, documento, da_versao }) => porta.transacao(acesso.clienteId, async (a) => {
      exigir(acesso, 'configurar');
      const d = await ler(a, id);
      const antigo = da_versao === undefined ? documento : ((await a.lerVersao(id, da_versao)) ?? naoAchei('a versão')).documento;
      if (!ehObjeto(antigo) || antigo.tipo !== d.tipo) throw new RecusaDoStudio('definicao_invalida', 'o documento não é deste tipo');
      // Campo criado depois da versão antiga continua na definição, aposentado: há registro com ele.
      const novo = copia(antigo);
      if (Array.isArray(novo.campos)) {
        const tem = new Set(novo.campos.map((/** @type {any} */ c) => c?.id));
        const ultimaVersao = await ultima(a, d);
        for (const c of ultimaVersao?.documento.campos ?? []) if (!tem.has(c.id)) novo.campos.push({ ...c, aposentado: true });
      }
      const { problemas } = exigirGuardavel(novo, await contexto(a, id));
      const nova = await gravar(a, d, versao, { rascunho: novo, nome: String(novo.nome) });
      await a.anotar({ acao: 'trocar_rascunho', entidade: 'definicao', id, depois: { da_versao: da_versao ?? null } });
      return { definicao: nova, problemas };
    }),

    /** O que mudaria ao publicar. @param {Acesso} acesso @param {string} id */
    conferir: (acesso, id) => porta.transacao(acesso.clienteId, async (a) => {
      exigir(acesso, 'visualizar');
      const d = await ler(a, id);
      return ciclo.paraPublicar(d.rascunho, (await ultima(a, d))?.documento ?? null, await contexto(a, id));
    }),

    /** Publica para teste (cria a versão) ou para todos (promove a versão testada). @param {Acesso} acesso @param {{ id: string, versao: number, para: 'teste'|'todos' }} p */
    publicar: (acesso, { id, versao, para }) => porta.transacao(acesso.clienteId, async (a) => {
      exigir(acesso, 'publicar');
      const d = await ler(a, id);
      if (d.situacao === 'arquivado') throw new RecusaDoStudio('arquivada', 'a definição está arquivada');
      if (para === 'todos') {
        const v = d.versao_teste === null ? null : await a.lerVersao(id, d.versao_teste);
        if (!v) throw new RecusaDoStudio('sem_teste', 'publique primeiro para teste');
        if ((v.documento.integracoes ?? []).some((/** @type {any} */ x) => x.ativa !== false)) throw new RecusaDoStudio('integracao_so_simulada', 'as integrações ainda são simuladas; desligue-as para publicar para todos');
        const nova = await gravar(a, d, versao, { versao_real: v.numero, situacao: 'publicado' });
        await a.anotar({ acao: 'publicar', entidade: 'definicao', id, depois: { versao: v.numero, para } });
        return { definicao: nova, numero: v.numero, mudancas: [] };
      }
      const anterior = await ultima(a, d);
      const r = ciclo.paraPublicar(d.rascunho, anterior?.documento ?? null, await contexto(a, id));
      if (r.igual) throw new RecusaDoStudio('sem_mudanca', 'nada mudou desde a última versão');
      if (!r.ok) throw new RecusaDoStudio('definicao_nao_publica', (r.problemas[0] ?? r.quebram[0]).mensagem, { problemas: r.problemas, quebram: r.quebram });
      const numero = (anterior?.numero ?? 0) + 1;
      await a.criarVersao({ definicao_id: id, numero, documento: copia(d.rascunho), criado_por: acesso.usuario.id, criado_em: porta.agora() });
      const nova = await gravar(a, d, versao, { versao_teste: numero, situacao: 'publicado' });
      await a.anotar({ acao: 'publicar', entidade: 'definicao', id, depois: { versao: numero, para } });
      return { definicao: nova, numero, mudancas: r.mudancas };
    }),

    /** @param {Acesso} acesso @param {{ id: string, versao: number, situacao: 'publicado'|'desativado'|'arquivado' }} p */
    mudarSituacao: (acesso, { id, versao, situacao }) => porta.transacao(acesso.clienteId, async (a) => {
      exigir(acesso, 'publicar');
      const d = await ler(a, id);
      if (!['publicado', 'desativado', 'arquivado'].includes(situacao) || (situacao === 'publicado' && d.versao_teste === null)) throw new RecusaDoStudio('situacao_invalida', 'a definição ainda não tem versão publicada');
      const nova = await gravar(a, d, versao, { situacao });
      await a.anotar({ acao: 'situacao', entidade: 'definicao', id, antes: { situacao: d.situacao }, depois: { situacao } });
      return { definicao: nova };
    }),

    /** Quem recebe: empresas (nulo = todas) e quem testa. @param {Acesso} acesso @param {{ id: string, versao: number, empresas: string[]|null, testadores: string[] }} p */
    definirAcesso: (acesso, { id, versao, empresas, testadores }) => porta.transacao(acesso.clienteId, async (a) => {
      exigir(acesso, 'publicar');
      const nova = await gravar(a, await ler(a, id), versao, { acesso: { empresas, testadores } });
      await a.anotar({ acao: 'acesso', entidade: 'definicao', id, depois: { empresas, testadores: testadores.length } });
      return { definicao: nova };
    }),

    /**
     * O que a pessoa pode usar numa empresa: é o que o aparelho baixa para trabalhar sem internet. Só versão publicada,
     * sem os campos que ela não vê. @param {Acesso} acesso @param {{ empresa_id: string, ambiente: 'teste'|'real' }} p
     */
    disponiveis: (acesso, { empresa_id, ambiente }) => porta.transacao(acesso.clienteId, async (a) => {
      const saida = [];
      for (const d of await a.listarDefinicoes()) {
        if (!recebe(d, acesso, empresa_id, ambiente)) continue;
        const acoes = d.tipo === 'modulo' ? acesso.acoesDoModulo(d.id) : ['visualizar'];
        if (!acoes.includes('visualizar')) continue;
        const v = await a.lerVersao(d.id, /** @type {number} */ (ambiente === 'teste' ? d.versao_teste : d.versao_real));
        if (v) saida.push({ id: d.id, tipo: d.tipo, versao: v.numero, acoes, documento: definicaoVisivel(v.documento, acesso.gruposDoModulo(d.id)) });
      }
      // O aplicativo só mostra o módulo que a própria pessoa recebeu.
      const meus = new Set(saida.filter((x) => x.tipo === 'modulo').map((x) => x.id));
      return saida.map((x) => (x.tipo === 'aplicativo' ? { ...x, documento: { ...x.documento, itens: x.documento.itens.filter((/** @type {any} */ i) => !i.modulo || meus.has(i.modulo)) } } : x));
    }),
  });
};
