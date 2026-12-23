/**
 * MAK Studio — serviço das definições: rascunho, versões e publicação. Vale para qualquer tipo do ciclo.
 *
 * Toda gravação leva um código de operação: repetir o mesmo envio devolve o que já foi feito, sem gravar de novo.
 * Versão publicada nunca muda. Publicar para todos só promove uma versão que já foi testada. Voltar a uma versão antiga
 * é trazê-la para o rascunho e publicar de novo, para a história nunca andar para trás.
 */

import { definicaoVisivel } from '../acesso.js';
import { camposPublicados } from '../alteracoes.js';
import { LIMITES, ehObjeto } from '../constantes.js';
import { camposVivos, politicaOffline } from '../definicao.js';
import { CICLO_DO_STUDIO } from '../definicoes.js';
import { visaoDoModulo } from '../aparelho.js';
import { TIPO_EXTENSAO } from '../extensao.js';
import { RecusaDoStudio, naoAchei, negarAcao } from './porta.js';

/** @typedef {import('./porta.js').Acesso} Acesso @typedef {import('./porta.js').Armazem} Armazem @typedef {import('./porta.js').LinhaDaDefinicao} LinhaDaDefinicao @typedef {import('./porta.js').ResumoDaDefinicao} ResumoDaDefinicao */
/** @typedef {{ id: string, versao: number, numero?: number, mudancas?: any[] }} Feito  o que o recibo guarda: nunca o documento */

const copia = (/** @type {any} */ v) => JSON.parse(JSON.stringify(v));
/** Texto que o banco não guarda em JSON (caractere nulo, meio emoji), em qualquer canto do documento. */
const IMPOSSIVEL = /\\u(0000|d[89a-f][0-9a-f]{2})/i;
/** @param {any[]} mudancas @returns {any[]} */
const emResumo = (mudancas) => mudancas.slice(0, 50).map(({ nivel, codigo, campo, mensagem }) => ({ nivel, codigo, campo, mensagem }));

/** A pessoa recebe esta definição nesta empresa e neste ambiente? @param {ResumoDaDefinicao} d @param {Acesso} acesso @param {string} empresaId @param {'teste'|'real'} ambiente */
export const recebe = (d, acesso, empresaId, ambiente) => {
  if (d.situacao !== 'publicado' || !acesso.podeNaEmpresa(empresaId)) return false;
  if (Array.isArray(d.acesso?.empresas) && !d.acesso.empresas.includes(empresaId)) return false;
  if (ambiente === 'teste') return d.versao_teste !== null && (acesso.construtor.includes('configurar') || (d.acesso?.testadores ?? []).includes(acesso.usuario.id));
  return d.versao_real !== null;
};

/** O que se abre e se preenche. Automação e relatório rodam no servidor: o aparelho de quem usa não recebe a regra. */
const DO_APARELHO = new Set(['modulo', 'aplicativo', TIPO_EXTENSAO]);

/** Os tipos de operação do recibo: os três primeiros são os do catálogo do sistema. */
export const OPERACOES_DA_DEFINICAO = Object.freeze({
  criar: 'studio.definicao.criar', alterar: 'studio.definicao.alterar', publicar: 'studio.definicao.publicar',
  rascunho: 'studio.definicao.rascunho', situacao: 'studio.definicao.situacao', acesso: 'studio.definicao.acesso',
});

/** @param {import('./porta.js').PortaDoSistema} porta */
export const criarServicoDeDefinicoes = (porta) => {
  const ciclo = porta.ciclo ?? CICLO_DO_STUDIO;
  /** @param {Acesso} acesso @param {string} acao */
  const exigir = (acesso, acao) => { if (!acesso.construtor.includes(acao)) negarAcao(); };
  /** De onde a pessoa pediu, quando ela diz: a definição vale para o cliente, mas a empresa tem de ser dela. @param {Acesso} acesso @param {string} [empresaId] */
  const exigirEmpresa = (acesso, empresaId) => { if (empresaId !== undefined && !acesso.podeNaEmpresa(empresaId)) naoAchei('a empresa'); };
  /** @param {Armazem} a @param {string} id */
  const ler = async (a, id) => (await a.lerDefinicao(id)) ?? naoAchei('a definição');
  /** @param {Armazem} a @param {string} [proprioId] */
  const contexto = async (a, proprioId) => ({
    ...(await a.contexto?.()), catalogo: porta.catalogo, proprioId,
    modulos: new Map((await a.listarDefinicoes()).filter((d) => d.tipo === 'modulo').map((d) => [d.id, { nome: d.nome, publicado: d.situacao === 'publicado' }])),
  });
  /** @param {Armazem} a @param {Acesso} acesso @param {LinhaDaDefinicao} d @param {number} esperada @param {Partial<LinhaDaDefinicao>} dados @returns {Promise<Feito>} */
  const gravar = async (a, acesso, d, esperada, dados) => {
    if (d.versao !== esperada || !(await a.alterarDefinicao(d.id, esperada, { ...dados, versao: esperada + 1 }, acesso.usuario.id))) {
      throw new RecusaDoStudio('definicao_desatualizada', 'outra pessoa mudou esta definição; veja a versão atual antes de salvar', { versao: d.versao }, 'conflito');
    }
    return { id: d.id, versao: esperada + 1 };
  };
  /** Todo campo já publicado está na última versão: nenhum some, só se aposenta. @param {any} versao */
  const publicados = (versao) => camposPublicados(versao?.documento);
  /**
   * O que a última versão publicada tem e o documento antigo não conhece volta junto, sem aparecer: campo aposentado, também
   * dentro da lista de itens, e opção inativa. Há registro com eles.
   * @param {any[]} campos @param {any[]} publicado
   */
  const comOsPublicados = (campos, publicado) => {
    const depois = new Map(publicado.map((c) => [c.id, c]));
    const seus = campos.map((c) => {
      const p = depois.get(c?.id);
      if (!p) return c;
      const opcoes = (Array.isArray(c.opcoes) ? p.opcoes ?? [] : []).filter((/** @type {any} */ o) => !c.opcoes.some((/** @type {any} */ x) => x?.id === o.id)).map((/** @type {any} */ o) => ({ ...o, inativa: true }));
      return { ...c, ...(opcoes.length ? { opcoes: [...c.opcoes, ...opcoes] } : {}), ...(Array.isArray(c.campos) && Array.isArray(p.campos) ? { campos: comOsPublicados(c.campos, p.campos) } : {}) };
    });
    return [...seus, ...publicado.filter((p) => !campos.some((c) => c?.id === p.id)).map((p) => ({ ...p, aposentado: true }))];
  };
  /** @param {any} documento @param {any} ctx */
  const exigirGuardavel = (documento, ctx) => {
    const texto = JSON.stringify(documento) ?? '';
    if (texto.length > LIMITES.letrasDoDocumento) throw new RecusaDoStudio('definicao_grande_demais', 'a definição ficou grande demais; divida em dois módulos');
    if (IMPOSSIVEL.test(texto)) throw new RecusaDoStudio('definicao_invalida', 'a definição tem um caractere que não pode ser guardado');
    const r = ciclo.conferir(documento, ctx);
    if (!r.guardavel) throw new RecusaDoStudio('definicao_invalida', 'a definição tem problemas que impedem guardar', { problemas: r.problemas.filter((p) => p.impede === 'rascunho') });
    return r;
  };
  /** @param {any} base @param {any[]|undefined} alteracoes @param {string[]} campos */
  const comAlteracoes = (base, alteracoes, campos) => {
    if (alteracoes === undefined) return base;
    const r = ciclo.alterar(base, alteracoes, { publicados: campos });
    if (r.ok !== true) throw new RecusaDoStudio('alteracao_recusada', r.problemas[0].mensagem, { problemas: r.problemas });
    return r.definicao;
  };
  /** Documento pronto, ou em branco do tipo, com as alterações por cima. @param {{ documento?: any, tipo?: string, nome?: string, alteracoes?: any[] }} p */
  const nascer = ({ documento, tipo, nome, alteracoes }) => {
    const base = documento ?? ciclo.vazia(String(tipo ?? ''), String(nome ?? ''));
    if (!ehObjeto(base)) throw new RecusaDoStudio('definicao_invalida', 'envie o documento, ou o tipo e o nome');
    return comAlteracoes(base, alteracoes, []);
  };

  /**
   * `empresa_id` é só de onde a pessoa pediu (a definição vale para o cliente): se vier, tem de ser dela.
   * Toda gravação: permissão, recibo e a resposta montada com o que está guardado agora (o recibo não leva documento).
   * @template {{ operation_id: string, empresa_id?: string }} P
   * @param {keyof typeof OPERACOES_DA_DEFINICAO} operacao @param {string} permissao @param {(a: Armazem, acesso: Acesso, p: P) => Promise<Feito>} fazer
   */
  const comando = (operacao, permissao, fazer) => (/** @type {any} */ quem, /** @type {P} */ p) => porta.transacao(quem, async (a, acesso) => {
    exigir(acesso, permissao);
    const { operation_id, ...conteudo } = p;
    exigirEmpresa(acesso, p.empresa_id);
    const { repetido, resposta } = await a.umaVezSo(OPERACOES_DA_DEFINICAO[operacao], operation_id, conteudo, () => fazer(a, acesso, p));
    const definicao = await ler(a, resposta.id);
    const { problemas } = ciclo.conferir(definicao.rascunho, await contexto(a, definicao.id));
    return { definicao, problemas, mudancas: resposta.mudancas ?? [], numero: resposta.numero ?? null, repetido };
  });

  return Object.freeze({
    /** Os tipos que este sistema aceita e as alterações de cada um. */
    tipos: ciclo.tipos,

    /** De um documento, de um tipo em branco, ou dos dois com alterações por cima (módulo grande nasce em partes). */
    criar: comando('criar', 'configurar', async (a, acesso, /** @type {{ operation_id: string, empresa_id?: string, documento?: any, tipo?: string, nome?: string, alteracoes?: any[] }} */ p) => {
      const documento = nascer(p);
      // Um só por chave (uma extensão por cadastro): o id sai dela, e o próprio banco impede o segundo.
      const chave = ciclo.chave(documento);
      const id = chave ? a.idDaChave(chave) : porta.novoId();
      exigirGuardavel(documento, await contexto(a, id));
      if (chave && (await a.lerDefinicao(id))) throw new RecusaDoStudio('ja_existe', 'já existe uma definição para este cadastro; abra a que existe', { id }, 'conflito');
      const d = { id, tipo: documento.tipo, nome: String(documento.nome ?? ''), situacao: 'rascunho', rascunho: documento, versao: 1, versao_teste: null, versao_real: null, acesso: { empresas: null, testadores: [] } };
      await a.criarDefinicao(d, acesso.usuario.id);
      await a.anotar({ acao: 'definicao.criar', entidade: 'Definicao', id, depois: { nome: d.nome, tipo: d.tipo } });
      return { id, versao: 1 };
    }),

    /** Mudança declarativa no rascunho: da tela e da IA, pelo mesmo caminho. */
    alterar: comando('alterar', 'configurar', async (a, acesso, /** @type {{ operation_id: string, empresa_id?: string, id: string, versao: number, alteracoes: any[] }} */ { id, versao, alteracoes }) => {
      const d = await ler(a, id);
      const nova = comAlteracoes(d.rascunho, alteracoes, publicados(await a.ultimaVersao(id)));
      exigirGuardavel(nova, await contexto(a, id));
      const mudancas = emResumo(ciclo.comparar(d.rascunho, nova));
      const feito = await gravar(a, acesso, d, versao, { rascunho: nova, nome: String(nova.nome ?? '') });
      await a.anotar({ acao: 'definicao.alterar', entidade: 'Definicao', id, depois: { alteracoes: alteracoes.length, mudancas: mudancas.map((m) => m.mensagem).slice(0, 20) } });
      return { ...feito, mudancas };
    }),

    /** O mesmo que criar ou alterar, sem guardar nada. @param {any} quem @param {{ id?: string, documento?: any, tipo?: string, nome?: string, alteracoes?: any[] }} p */
    simular: (quem, p) => porta.transacao(quem, async (a, acesso) => {
      exigir(acesso, 'configurar');
      const antes = p.id === undefined ? null : (await ler(a, p.id)).rascunho;
      const documento = p.id === undefined ? nascer(p) : comAlteracoes(p.documento ?? antes, p.alteracoes, publicados(await a.ultimaVersao(p.id)));
      const { problemas } = exigirGuardavel(documento, await contexto(a, p.id));
      return { documento, problemas, mudancas: antes ? ciclo.comparar(antes, documento) : [] };
    }),

    /** Desfazer, colar ou voltar a uma versão: troca o rascunho inteiro. */
    trocarRascunho: comando('rascunho', 'configurar', async (a, acesso, /** @type {{ operation_id: string, empresa_id?: string, id: string, versao: number, documento?: any, da_versao?: number }} */ { id, versao, documento, da_versao }) => {
      const d = await ler(a, id);
      if ((documento === undefined) === (da_versao === undefined)) throw new RecusaDoStudio('definicao_invalida', 'envie o documento ou a versão para voltar');
      const antigo = da_versao === undefined ? documento : ((await a.lerVersoes([{ definicao_id: id, numero: da_versao }]))[0] ?? naoAchei('a versão')).documento;
      if (!ehObjeto(antigo) || antigo.tipo !== d.tipo) throw new RecusaDoStudio('definicao_invalida', 'o documento não é deste tipo');
      const novo = copia(antigo);
      if (Array.isArray(novo.campos)) novo.campos = comOsPublicados(novo.campos, (await a.ultimaVersao(id))?.documento.campos ?? []);
      exigirGuardavel(novo, await contexto(a, id));
      const mudancas = emResumo(ciclo.comparar(d.rascunho, novo));
      const feito = await gravar(a, acesso, d, versao, { rascunho: novo, nome: String(novo.nome ?? '') });
      await a.anotar({ acao: 'definicao.trocar_rascunho', entidade: 'Definicao', id, depois: { da_versao: da_versao ?? null } });
      return { ...feito, mudancas };
    }),

    /** Publica para teste (cria a versão) ou para todos (promove a versão testada). */
    publicar: comando('publicar', 'publicar', async (a, acesso, /** @type {{ operation_id: string, empresa_id?: string, id: string, versao: number, para: 'teste'|'todos' }} */ { id, versao, para }) => {
      const d = await ler(a, id);
      if (d.situacao === 'arquivado') throw new RecusaDoStudio('arquivada', 'a definição está arquivada');
      if (para === 'todos') {
        const [v] = d.versao_teste === null ? [] : await a.lerVersoes([{ definicao_id: id, numero: d.versao_teste }]);
        if (!v) throw new RecusaDoStudio('sem_teste', 'publique primeiro para teste');
        if ((v.documento.integracoes ?? []).some((/** @type {any} */ x) => x.ativa !== false && !porta.efeitoLigado?.(x.tipo))) throw new RecusaDoStudio('integracao_so_simulada', 'as integrações ainda são simuladas; desligue-as para publicar para todos');
        // O que o destino só exige de verdade: quem simulava pode não ter ligado.
        for (const x of (v.documento.integracoes ?? []).filter((/** @type {any} */ i) => i.ativa !== false)) {
          const solta = Object.entries(porta.catalogo.integracoes[x.tipo].parametros).find(([k, p]) => p.para_lancar && x.liga?.[k] === undefined);
          if (solta) throw new RecusaDoStudio('integracao_incompleta', `falta ligar "${solta[1].nome}" em "${porta.catalogo.integracoes[x.tipo].nome}"`);
        }
        // Ligação obrigatória com um módulo que ainda não chegou a todos: ninguém conseguiria lançar.
        const paraTodos = new Set([id, ...(await a.listarDefinicoes()).filter((x) => x.situacao === 'publicado' && x.versao_real !== null).map((x) => x.id)]);
        const preso = camposVivos(v.documento).flatMap((c) => [c, ...camposVivos(c)]).find((c) => c.tipo === 'vinculo' && c.obrigatorio === true && String(c.alvo).startsWith('modulo:') && !paraTodos.has(String(c.alvo).slice(7)));
        if (preso) throw new RecusaDoStudio('alvo_nao_publicado', `"${preso.rotulo}" é obrigatório e aponta para um módulo que ainda não foi publicado para todos; publique aquele primeiro`, { alvo: preso.alvo });
        const feito = await gravar(a, acesso, d, versao, { versao_real: v.numero, situacao: 'publicado' });
        await a.anotar({ acao: 'definicao.publicar', entidade: 'Definicao', id, depois: { versao: v.numero, para } });
        return { ...feito, numero: v.numero };
      }
      const anterior = await a.ultimaVersao(id);
      const r = ciclo.paraPublicar(d.rascunho, anterior?.documento ?? null, await contexto(a, id));
      if (r.igual) throw new RecusaDoStudio('sem_mudanca', 'nada mudou desde a última versão');
      if (!r.ok) throw new RecusaDoStudio('definicao_nao_publica', (r.problemas[0] ?? r.quebram[0]).mensagem, { problemas: r.problemas, quebram: r.quebram });
      const numero = (anterior?.numero ?? 0) + 1;
      // Primeiro a trava da definição, depois a versão: dois publicando ao mesmo tempo, um só passa.
      // Desativado continua desativado: a situação vale para todos, e testar não religa.
      const feito = await gravar(a, acesso, d, versao, { versao_teste: numero, ...(d.situacao === 'desativado' ? {} : { situacao: 'publicado' }) });
      await a.criarVersao({ definicao_id: id, numero, documento: copia(d.rascunho), criado_por: acesso.usuario.id, criado_em: porta.agora() });
      await a.anotar({ acao: 'definicao.publicar', entidade: 'Definicao', id, depois: { versao: numero, para } });
      return { ...feito, numero, mudancas: emResumo(r.mudancas) };
    }),

    mudarSituacao: comando('situacao', 'publicar', async (a, acesso, /** @type {{ operation_id: string, empresa_id?: string, id: string, versao: number, situacao: 'publicado'|'desativado'|'arquivado'|'rascunho' }} */ { id, versao, situacao }) => {
      const d = await ler(a, id);
      // O arquivado que nunca teve versão volta como nasceu, em rascunho; o que já teve volta fora do ar, e nada recomeça sozinho.
      const volta = situacao === 'rascunho' && d.situacao === 'arquivado' && d.versao_teste === null;
      if (!volta && (!['publicado', 'desativado', 'arquivado'].includes(situacao) || (situacao !== 'arquivado' && d.versao_teste === null))) throw new RecusaDoStudio('situacao_invalida', 'a definição ainda não tem versão publicada');
      const feito = await gravar(a, acesso, d, versao, { situacao });
      await a.anotar({ acao: 'definicao.situacao', entidade: 'Definicao', id, antes: { situacao: d.situacao }, depois: { situacao } });
      return feito;
    }),

    /** Quem recebe: empresas (nulo = todas) e quem testa. */
    definirAcesso: comando('acesso', 'publicar', async (a, acesso, /** @type {{ operation_id: string, empresa_id?: string, id: string, versao: number, empresas: string[]|null, testadores: string[] }} */ { id, versao, empresas, testadores }) => {
      if (empresas?.some((e) => !acesso.podeNaEmpresa(e))) naoAchei('a empresa');
      const quem = [...new Set(testadores)];
      if (quem.length > LIMITES.testadores) throw new RecusaDoStudio('acesso_invalido', `até ${LIMITES.testadores} pessoas testando`);
      const d = await ler(a, id);
      // Quem já estava na lista e foi desativado depois não impede de salvar: sem entrar no sistema, ele não testa.
      const novos = quem.filter((x) => !d.acesso.testadores.includes(x));
      if ((await a.pessoasQueExistem(novos)).length !== novos.length) naoAchei('a pessoa');
      const feito = await gravar(a, acesso, d, versao, { acesso: { empresas: empresas && [...new Set(empresas)], testadores: quem } });
      await a.anotar({ acao: 'definicao.acesso', entidade: 'Definicao', id, antes: { empresas: d.acesso.empresas, testadores: d.acesso.testadores.length }, depois: { empresas, testadores: quem.length } });
      return feito;
    }),

    /**
     * Tudo o que existe, sem os documentos: com o que a lista mostra (os módulos que um aplicativo junta, se funciona sem
     * internet, quando mudou e quantos registros reais há nas empresas da pessoa). @param {any} quem @param {{ empresa_id?: string }} [de]
     */
    listar: (quem, de = {}) => porta.transacao(quem, async (a, acesso) => {
      exigir(acesso, 'visualizar');
      exigirEmpresa(acesso, de.empresa_id);
      const detalhes = new Map((await a.detalhesDaLista()).map((x) => [x.id, x]));
      return (await a.listarDefinicoes()).map((d) => {
        const x = detalhes.get(d.id);
        const doc = x?.rascunho ?? {};
        return {
          ...d, alterado_em: x?.alterado_em ?? null, categoria: doc.categoria ?? null,
          modulos: (Array.isArray(doc.itens) ? doc.itens : []).map((/** @type {any} */ i) => i?.modulo).filter(Boolean),
          ...(d.tipo === TIPO_EXTENSAO ? { alvo: doc.alvo ?? null } : {}),
          sem_internet: d.tipo === TIPO_EXTENSAO || (d.tipo === 'aplicativo' ? doc.funcionamento !== 'online' : politicaOffline(doc).consultar),
          registros: (x?.registros ?? []).filter((r) => acesso.podeNaEmpresa(r.empresa_id)).reduce((n, r) => n + r.quantos, 0),
        };
      });
    }),

    /** A definição com o que mudaria ao publicar, os campos já publicados (que só se aposentam) e as versões que ela tem. @param {any} quem @param {string} id @param {{ empresa_id?: string }} [de] */
    abrir: (quem, id, de = {}) => porta.transacao(quem, async (a, acesso) => {
      exigir(acesso, 'visualizar');
      exigirEmpresa(acesso, de.empresa_id);
      const [definicao, ultima] = [await ler(a, id), await a.ultimaVersao(id)];
      return { definicao, publicados: publicados(ultima), publicacao: ciclo.paraPublicar(definicao.rascunho, ultima?.documento ?? null, await contexto(a, id)), versoes: await a.listarVersoes(id), efeitos_ligados: Object.keys(porta.catalogo.integracoes).filter((t) => porta.efeitoLigado?.(t)) };
    }),

    /** O que mudou entre duas versões: sem `de`, desde a última publicada; sem `ate`, até o rascunho. @param {any} quem @param {{ id: string, de?: number, ate?: number, empresa_id?: string }} p */
    comparar: (quem, { id, de, ate, empresa_id }) => porta.transacao(quem, async (a, acesso) => {
      exigir(acesso, 'visualizar');
      exigirEmpresa(acesso, empresa_id);
      const d = await ler(a, id);
      const doc = async (/** @type {number|undefined} */ n) => ((n === undefined ? await a.ultimaVersao(id) : (await a.lerVersoes([{ definicao_id: id, numero: n }]))[0]) ?? naoAchei('a versão')).documento;
      return { mudancas: ciclo.comparar(await doc(de), ate === undefined ? d.rascunho : await doc(ate)) };
    }),

    /**
     * O que a pessoa pode usar numa empresa: é o que o aparelho baixa para trabalhar sem internet. Só versão publicada,
     * sem os campos que ela não vê. @param {any} quem @param {{ empresa_id: string, ambiente: 'teste'|'real' }} p
     */
    disponiveis: (quem, { empresa_id, ambiente }) => porta.transacao(quem, async (a, acesso) => {
      // Campo a mais grava no cadastro de verdade: a versão de teste dele só existe na prévia do Studio.
      const minhas = (await a.listarDefinicoes()).filter((d) => DO_APARELHO.has(d.tipo) && recebe(d, acesso, empresa_id, ambiente) && !(d.tipo === TIPO_EXTENSAO && ambiente === 'teste'))
        .map((d) => ({ d, numero: /** @type {number} */ (ambiente === 'teste' ? d.versao_teste : d.versao_real) }))
        .filter(({ d }) => d.tipo !== 'modulo' || acesso.acoesDoModulo(d.id).includes('visualizar'));
      const versoes = new Map((await a.lerVersoes(minhas.map((x) => ({ definicao_id: x.d.id, numero: x.numero })))).map((v) => [v.definicao_id, v]));
      const saida = minhas.filter((x) => versoes.has(x.d.id)).map(({ d, numero }) => {
        const { documento } = /** @type {any} */ (versoes.get(d.id));
        // A extensão vale o que a pessoa já pode no cadastro; o módulo tem permissão própria.
        const acoes = d.tipo === 'modulo' ? acesso.acoesDoModulo(d.id) : d.tipo === TIPO_EXTENSAO ? acesso.acoesDoCadastro(documento.alvo) : ['visualizar'];
        // Quem só vê um campo não pode preenchê-lo sem internet para ser recusado depois: os grupos vão junto.
        const comGrupos = d.tipo === 'modulo' || d.tipo === TIPO_EXTENSAO;
        const grupos = comGrupos ? acesso.gruposDoModulo(d.id) : null;
        const x = { id: d.id, tipo: d.tipo, versao: numero, acoes, documento: definicaoVisivel(documento, grupos), grupos };
        return comGrupos ? { ...x, visao: visaoDoModulo(x, acesso.usuario.id) } : x;
      }).filter((x) => x.acoes.includes('visualizar'));
      // O aplicativo só mostra o módulo que a própria pessoa recebeu.
      const meus = new Set(saida.filter((x) => x.tipo === 'modulo').map((x) => x.id));
      return saida.map((x) => (x.tipo === 'aplicativo' ? { ...x, documento: { ...x.documento, itens: x.documento.itens.filter((/** @type {any} */ i) => !i.modulo || meus.has(i.modulo)) } } : x));
    }),
  });
};
