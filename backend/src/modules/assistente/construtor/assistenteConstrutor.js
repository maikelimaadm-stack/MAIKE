/**
 * MAK IA — criar e mudar definições pela conversa (D-PROD-751): módulo, aplicativo, campos num cadastro, relatório e
 * automação, cada um com o construtor da frente dona.
 *
 * Duas ferramentas, nenhuma grava:
 *  - `vocabulario_construcao`: as alterações aceitas e o que ESTA pessoa pode citar;
 *  - `propor_construcao`: aplica a lista de alterações numa cópia, confere, simula e prepara o cartão.
 *
 * Não há segundo caminho de gravação: o cartão, o vale assinado, o ensaio na rota real, o Confirmar e o recibo são os do
 * lançamento (assistenteLancamentos.js). O que muda é quem monta o corpo: o servidor, a partir da definição conferida,
 * e não a IA. Código, SQL ou texto executável não têm por onde entrar: só passa alteração da lista do construtor.
 */

import { AppError } from '../../../shared/errors/AppError.js';
import { carregarAutorizacao } from '../../../shared/auth/autorizacaoTela.js';
import { buscarOperacao, operacaoPermitida } from '../../../catalogoSistema/catalogoSistema.js';
import { buscarExecutavel } from '../../../plataforma/porta/executorDeOperacoes.js';
import { validarEntrada } from '../assistenteFiltros.js';
import { lerVale } from '../assistenteLancamentos.js';
import { carregarConversa, cartoesPendentes, revogarPendentesDaConversa } from '../assistenteConversa.js';
import { MAX_ALTERACOES, linhasDoConstrutor, mudancasDoResumo } from './contratoConstrutor.js';
import { CONSTRUTORES } from './construtores.js';
import { DEFINICOES_DOS_REGISTROS, INSTRUCAO_REGISTROS, NOMES_DOS_REGISTROS, criarExecutorDosRegistros } from './registrosDoStudio.js';

const erro = (/** @type {string} */ mensagem) => new AppError('REQUEST_VALIDATION_FAILED', mensagem);
/** Problemas devolvidos de uma vez à IA; o resto aparece na próxima conferência. */
const MAX_PROBLEMAS = 20;
const ID = { type: 'string', maxLength: 64, pattern: '^[A-Za-z0-9_-]+$' };

/** @param {ReadonlyMap<string, import('./contratoConstrutor.js').Construtor>} construtores */
export const definicoesDoConstrutor = (construtores = CONSTRUTORES) => {
  const tipo = { type: 'string', enum: [...construtores.keys()] };
  return [
    {
      name: 'vocabulario_construcao',
      description: `O que dá para criar pela conversa (${[...construtores.values()].map((c) => `${c.tipo}: ${c.descricao}`).join(' ')}) e com que peças: as alterações aceitas, com os campos de cada uma, e os fatos, dados e opções que ESTA pessoa pode usar. Para mudar uma que já existe, mande também o id: ela volta em atual. Relatório e automação: a resposta traz as listas de dados pelo nome; chame de novo com dados (até 3 ids) para ver os campos. Chame antes de propor_construcao; o que não vier aqui não existe.`,
      input_schema: { type: 'object', additionalProperties: false, required: ['tipo'], properties: { tipo, id: ID, dados: { type: 'array', maxItems: 3, items: { type: 'string', maxLength: 120 } } } },
    },
    {
      name: 'propor_construcao',
      description:
        'Cria ou muda uma definição (automação, relatório, módulo…) por uma lista de alterações do vocabulario_construcao. O sistema confere, simula e mostra à pessoa um cartão com Confirmar. NÃO grava. Para mudar uma que já existe, mande id (de uma consulta) e só o que muda. Para ajustar a proposta que ainda está esperando na conversa, mande continuar = true e só o ajuste. Para fazer um igual a outro ("um igual ao de pragas, só que para formiga"), mande copiar_de com o id do que já existe, o nome novo e só o que muda. Se voltar com problemas, corrija e mande a lista inteira de novo.',
      input_schema: {
        type: 'object',
        additionalProperties: false,
        required: ['tipo', 'alteracoes', 'resumo'],
        properties: {
          tipo,
          id: ID,
          continuar: { type: 'boolean' },
          copiar_de: { ...ID, description: 'cria um novo a partir de outro do mesmo tipo; o original não muda' },
          alteracoes: { type: 'array', maxItems: MAX_ALTERACOES, items: { type: 'object', required: ['op'], properties: { op: { type: 'string' } } } },
          resumo: { type: 'string', minLength: 1, maxLength: 200, description: 'uma frase curta do que vai ser criado ou mudado' },
        },
      },
    },
    // D-PROD-781: quem cria módulos também os usa pela conversa.
    ...(construtores.has('modulo') ? DEFINICOES_DOS_REGISTROS : []),
  ];
};
export const NOMES_CONSTRUTOR = Object.freeze(['vocabulario_construcao', 'propor_construcao', ...NOMES_DOS_REGISTROS]);

/** O que a IA lê de uma vez: acima disto a resposta seria cortada no meio, e ela leria uma lista pela metade. */
const LETRAS = 14_500;
/** Um campo numa linha, para quem tem muitos: "c_praga: Praga (lista: o_formiga, o_lagarta)". @param {any} c @returns {string} */
const campoCurto = (c) => {
  const dentro = Array.isArray(c.opcoes) ? c.opcoes.slice(0, 12).map((/** @type {any} */ o) => o.id) : Array.isArray(c.campos) ? c.campos.map(campoCurto) : [];
  return `${c.id}: ${c.rotulo} (${c.tipo}${c.aposentado ? ', retirado' : ''}${dentro.length ? `: ${dentro.join(', ')}` : ''})`;
};
/** Tira do vocabulário o que menos faz falta até caber; por último, os detalhes de cada campo. O que saiu é dito. @param {any} v */
export const queCabe = (v) => {
  const cabe = () => JSON.stringify(v).length <= LETRAS;
  const tirar = (/** @type {string} */ k) => { if (!cabe()) v = Object.fromEntries(Object.entries(v).filter(([x]) => x !== k)); };
  ['exemplo', 'icones', ...(v.atual ? ['categorias', 'ja_existem', 'nao_da'] : [])].forEach(tirar);
  if (cabe() || !Array.isArray(v.atual?.campos)) return v;
  v = { ...v, atual: { ...v.atual, campos: v.atual.campos.map(campoCurto) }, observacao: 'São muitos campos: de cada um vai só o código, o nome, o tipo e as opções. Para ver o resto, consultar_sistema com studio.definicao.abrir.' };
  tirar('tipos');
  if (cabe()) return v;
  const { campos, ...resto } = v.atual;
  while (!cabe() && campos.length) { campos.pop(); v = { ...v, atual: { ...resto, campos }, observacao: 'São campos demais para uma resposta: faltam os últimos. Para ver todos, consultar_sistema com studio.definicao.abrir.' }; }
  return v;
};

/** D-PROD-751 — vai junto só quando o pedido é de criar ou mudar uma definição e a pessoa tem algum construtor. */
export const INSTRUCAO_CONSTRUIR = `Instrução de criação. Para criar ou mudar o que o vocabulario_construcao listar, use vocabulario_construcao e propor_construcao, e não formato_lancamento nem preparar_lancamento (nem automacoes.criar); o resto, e excluir, continuam por preparar_lancamento. Traduza o pedido em alterações da lista; o que a lista não tem, diga em uma frase que ainda não dá e proponha o mais próximo. Falta algo que muda o resultado (que fato, que hora, que campo é obrigatório)? Pergunte uma vez, com opções, antes de propor. Voltou com problemas: corrija você mesmo e proponha de novo; só pergunte se depender da pessoa. Com o cartão na tela, diga em uma ou duas frases o que ele faz e o que a simulação mostrou, e peça para conferir e tocar em Confirmar. Se a pessoa pedir ajuste antes de confirmar, proponha com continuar = true. Nunca diga que criou, ligou ou publicou: só a pessoa confirma.`;

/** D-PROD-762 e 780 — a mais, para quem tem o MAK Studio: o que a pessoa pede é um controle ou um relatório, não uma "definição". */
export const INSTRUCAO_STUDIO = `Instrução do MAK Studio. Escolha o tipo pelo pedido, sem perguntar: "me crie um controle de…", "um cadastro de…", "um checklist": modulo. "Põe um campo novo em Produtos" (ou Máquinas, Parceiros, Setores, Depósitos): extensao. "Quero um relatório de…", "uma lista dos… por mês": relatorio; pergunta que você já responde agora não precisa de relatório. "Me avise quando…", "todo dia veja se…": automacao. Monte você, já na primeira resposta; a pessoa vê tudo no cartão e pede o ajuste. Controle: os campos que quem faz esse serviço na fazenda anotaria (data que já vem com hoje, área ou pasto, o que foi feito, produto, quantidade com unidade, quem fez, foto, observações), obrigatório só o que não pode faltar, nome curto e o que dá título ao lançamento. Relatório e automação: ache a lista de dados pelo nome, veja os campos dela e só então proponha. Não pergunte por "tipo", "definição", "documento", "vínculo", "fonte" nem "extensão", e não use essas palavras com ela: diga controle, campo, lista de opções, relatório, aviso. Pediu algo que está em nao_da: diga em uma frase o que ainda não dá e, na mesma resposta, já proponha o mais perto disso. Falta mesmo uma informação? Pergunte em palavras da fazenda, com opções. Para mudar um que já existe: ache o id (vocabulario_construcao traz ja_existem; se o contexto da tela traz um registro studio_modulo, studio_aplicativo, studio_extensao, studio_relatorio ou studio_automacao, é o que está aberto na frente dela, e um pedido de mudança sem nome fala dele), chame vocabulario_construcao com esse id e mande só o que muda. Para saber o que já foi criado: consultar_sistema com studio.definicao.listar. Automação que não aparece lá é das antigas, da tela Automações: essa se muda por preparar_lancamento. Com o cartão na tela, diga o principal em uma frase e que nasce como rascunho. Depois que ela confirmar, o próximo passo é tocar em Abrir no MAK Studio, no próprio cartão (também fica em Administração, Construir, MAK Studio): o controle, abrir e tocar em Testar e lançar, e depois em Publicar; os campos de um cadastro, abrir e tocar em Publicar; o relatório, na parte Relatórios, abrir, conferir e publicar para todos; a automação, na parte Automações, abrir e tocar em Publicar, que já pode ligar. Só o controle você também pode liberar para teste (studio.definicao.publicar, com a versão que studio.definicao.abrir traz); para todos é só na tela.`;

/** As instruções de criação desta pessoa. @param {ReadonlyMap<string, any> | null | undefined} construtores */
export const instrucaoDeConstruir = (construtores) => (construtores?.has('modulo') ? `${INSTRUCAO_CONSTRUIR}\n${INSTRUCAO_STUDIO}\n${INSTRUCAO_REGISTROS}` : INSTRUCAO_CONSTRUIR);

/**
 * @param {any} contexto
 * @param {string} empresaId empresa JÁ conferida no tenant (criarExecutor)
 * @param {{ chamarRota?: ((metodo: 'GET', url: string, query: Record<string, string>) => Promise<{ statusCode: number, body: string }>) | null, lancamentos: { preparar: (e: any, extra: { linhas: any }) => Promise<any> }, construtores?: ReadonlyMap<string, import('./contratoConstrutor.js').Construtor> }} portas
 */
export const criarExecutorConstrutor = (contexto, empresaId, { chamarRota = null, lancamentos, construtores = CONSTRUTORES }) => {
  const schemas = new Map(definicoesDoConstrutor(construtores).map((d) => [d.name, d.input_schema]));
  /** @type {Promise<any> | null} */
  let autorizacao = null;
  const aut = () => (autorizacao ??= carregarAutorizacao(contexto));
  /** Uma consulta do catálogo pela rota real, com a permissão da pessoa. Recusada ou fora do ar = `null`. @param {string} operacao @param {string} [id] */
  const consultar = async (operacao, id = '') => {
    const op = buscarOperacao(operacao);
    if (!op || !chamarRota) return null;
    const r = await chamarRota('GET', op.rota.url.replace(':id', id), { empresa_id: empresaId });
    try {
      return r.statusCode < 400 ? JSON.parse(r.body) : null;
    } catch {
      return null;
    }
  };
  /** O que não muda durante a pergunta se lê uma vez. @type {Map<string, Promise<any>>} */
  const lidas = new Map();
  const ler = (/** @type {string} */ operacao) => {
    const achada = lidas.get(operacao) ?? consultar(operacao);
    lidas.set(operacao, achada);
    return achada;
  };
  const ctxDe = async (/** @type {string | null} */ id = null, /** @type {{ dados?: string[], atual?: any, antes?: any }} */ extra = {}) => ({ contexto, empresaId, autorizacao: await aut(), id, ler, ...extra });

  /** @param {import('./contratoConstrutor.js').Construtor} c @param {boolean} alterando */
  const exigirPermissao = async (c, alterando) => {
    if (!c.operacoes) return null;
    const op = buscarExecutavel(alterando ? c.operacoes.alterar : c.operacoes.criar);
    if (!operacaoPermitida(await aut(), op)) throw erro(`você não tem permissão para ${alterando ? 'alterar' : 'criar'} isto; quem tem essa permissão pode`);
    return op;
  };

  /** @param {import('./contratoConstrutor.js').Construtor} c @param {string} id */
  const procurar = async (c, id) => (c.consulta && chamarRota ? c.consulta.achar(await consultar(c.consulta.operacao, id), id) ?? null : null);
  /** O registro da definição gravada, lido pela rota real com a permissão da pessoa. @param {import('./contratoConstrutor.js').Construtor} c @param {string} id */
  const carregar = async (c, id) => {
    if (!c.consulta || !c.operacoes || !chamarRota) throw erro('não dá para mudar uma definição gravada por aqui agora');
    const registro = await procurar(c, id);
    if (!registro) throw erro(`não achei ${c.nome.toLowerCase()} com o id ${id} nesta fazenda; consulte antes e use o id que a consulta devolver`);
    return registro;
  };

  /** A última proposta deste tipo que ainda espera o Confirmar na conversa. @param {import('./contratoConstrutor.js').Construtor} c */
  const esperando = async (c) => {
    const ops = c.operacoes ? [c.operacoes.criar, c.operacoes.alterar] : [];
    const pendentes = cartoesPendentes(await carregarConversa(contexto.auth, empresaId), contexto.auth).filter((p) => ops.includes(p.operacao));
    for (const p of pendentes.reverse()) {
      const vale = lerVale(p.vale, contexto.auth);
      const id = p.operacao === c.operacoes?.alterar ? String(vale.url.split('/').at(-1)) : null;
      const corpo = /** @type {any} */ (vale.corpo);
      // Módulo, relatório e automação gravam pela mesma operação: a proposta tem de ser deste tipo.
      if (c.meu && (id ? !(await procurar(c, id)) : !c.meu(corpo))) continue;
      return { vale: p.vale, corpo, id };
    }
    throw erro(`não há proposta de ${c.nome.toLowerCase()} esperando nesta conversa (ela vale 15 minutos); mande a lista inteira, ou o id se já foi gravada`);
  };

  const atualDe = (/** @type {any} */ c, /** @type {any} */ registro) => { const d = c.deRegistro(registro); return c.atual ? c.atual(d) : d; };

  const ferramentas = {
    vocabulario_construcao: async (/** @type {any} */ e) => {
      const c = /** @type {import('./contratoConstrutor.js').Construtor} */ (construtores.get(e.tipo));
      const registro = e.id ? await carregar(c, e.id) : null;
      const atual = registro ? atualDe(c, registro) : null;
      return queCabe({
        tipo: c.tipo,
        // Quem volta para ver os campos de uma lista já leu as alterações.
        ...(e.dados?.length ? {} : { alteracoes: c.alteracoes }),
        ...(await c.vocabulario(await ctxDe(e.id ?? null, { dados: e.dados, atual }))),
        ...(atual ? { atual } : {}),
        ...(c.operacoes ? {} : { observacao: 'Por enquanto dá para desenhar e mostrar a prévia; gravar ainda não está ligado. Diga isso à pessoa.' }),
      });
    },
    propor_construcao: async (/** @type {any} */ e) => {
      const c = /** @type {import('./contratoConstrutor.js').Construtor} */ (construtores.get(e.tipo));
      if (e.id && e.continuar) throw erro('mande id OU continuar, nunca os dois');
      if (e.copiar_de && (e.id || e.continuar)) throw erro('copiar_de cria um novo: não vai com id nem continuar');
      if (e.copiar_de && !c.copiar) throw erro(`${c.nome}: não dá para copiar`);
      if (!e.alteracoes.length && !e.copiar_de) throw erro('mande ao menos uma alteração');
      const pendente = e.continuar === true ? await esperando(c) : null;
      const pedidas = c.normalizar ? c.normalizar(e.alteracoes) : e.alteracoes;
      const id = e.id ?? pendente?.id ?? (pendente || e.copiar_de ? null : (await c.acharId?.(pedidas, await ctxDe())) ?? null);
      const op = await exigirPermissao(c, Boolean(id));
      const registro = id ? await carregar(c, id) : null;
      const gravada = registro ? /** @type {any} */ (c).deRegistro(registro) : null;
      const original = e.copiar_de ? /** @type {any} */ (c).deRegistro(await carregar(c, e.copiar_de)) : null;
      const copia = original ? /** @type {any} */ (c).copiar(original, e.copiar_de) : null;
      const partida = copia ? copia.definicao : pendente ? /** @type {any} */ (c).deCorpo(pendente.corpo, registro) : gravada ?? c.vazia();

      const devolver = (/** @type {import('./contratoConstrutor.js').Problema[]} */ problemas) => ({
        proposto: false,
        problemas: problemas.slice(0, MAX_PROBLEMAS),
        observacao: 'Nada foi mostrado à pessoa. Corrija e mande a lista inteira de novo; se a correção depender dela, pergunte.',
      });
      const { alteracoes, problemas: naoServem } = c.completar && pedidas.length ? c.completar(partida, pedidas, registro) : { alteracoes: pedidas };
      if (naoServem) return devolver(naoServem);
      const r = alteracoes.length ? c.aplicar(partida, alteracoes, registro) : { ok: /** @type {const} */ (true), definicao: partida };
      if (r.ok !== true) return devolver(r.problemas);
      const ctx = await ctxDe(id, { antes: gravada ?? original });
      const { problemas } = await c.conferir(r.definicao, ctx);
      const barram = problemas.filter((p) => p.impede !== 'publicacao');
      if (barram.length) return devolver(barram);

      const resumo = [...(original ? [{ rotulo: 'Cópia de', valor: `${original.nome}; ${copia.fica ?? 'o original não muda'}` }] : []), ...(copia?.fora?.length ? [{ rotulo: 'Fica de fora', valor: `${copia.fora.join(', ')}: aponta para o próprio original; inclua de novo depois, se precisar` }] : []), ...await c.resumir(r.definicao, ctx)];
      const mudancas = !gravada ? null : c.mudancas ? await c.mudancas(gravada, r.definicao, ctx) : mudancasDoResumo(await c.resumir(gravada, ctx), resumo);
      if (mudancas && !mudancas.length) throw erro('do jeito que está pedido, nada muda');
      /** @type {{ linhas: any[], avisos?: string[] }} */
      let simulacao = { linhas: [] };
      if (c.simular) {
        try {
          const s = await c.simular(r.definicao, ctx);
          simulacao = Array.isArray(s) ? { linhas: s } : s;
        } catch {
          simulacao = { linhas: [{ rotulo: 'Simulação', valor: 'não deu para simular agora' }] };
        }
      }
      const juntos = {
        ...(simulacao.avisos?.length ? { avisos: simulacao.avisos } : {}),
        ...(problemas.length ? { falta_para_publicar: problemas.slice(0, MAX_PROBLEMAS) } : {}),
      };
      if (!op) {
        return { proposto: true, so_desenho: true, previa: mudancas ?? resumo, simulacao: simulacao.linhas, ...juntos, observacao: 'É só o desenho: gravar isto ainda não está ligado e não há Confirmar. Mostre a prévia em palavras simples.' };
      }

      // Quem grava por alterações manda todas desde o que está guardado: as do cartão que espera e as de agora.
      const corpo = /** @type {any} */ (c).corpo(r.definicao, { registro, alteracoes: [...(pendente?.corpo?.alteracoes ?? []), ...alteracoes] });
      const preparado = await lancamentos.preparar({ operacao: op.id, ...(id ? { id } : {}), corpo, resumo: e.resumo }, { linhas: linhasDoConstrutor([...(mudancas ?? resumo), ...simulacao.linhas]) });
      if (!preparado?.preparado) return { proposto: false, ...preparado };
      // O cartão novo toma o lugar do que foi ajustado: o antigo deixa de valer em qualquer aba.
      if (pendente) await revogarPendentesDaConversa(contexto.auth, empresaId, { motivo: 'substituido', vales: new Set([pendente.vale]), requestId: contexto.requestId });
      return { proposto: true, passo: preparado.passo, cartao: preparado.cartao, acao: preparado.acao, ...juntos, observacao: preparado.observacao };
    },
  };

  const registros = criarExecutorDosRegistros(contexto, empresaId, { chamarRota, lancamentos, relatorio: { construtor: construtores.get('relatorio'), ctxDe } });

  return {
    /** @param {string} nome */
    tem: (nome) => NOMES_CONSTRUTOR.includes(nome),
    /** @param {string} nome @param {unknown} entrada */
    executar: async (nome, entrada) => {
      if (registros.tem(nome)) return registros.executar(nome, entrada);
      const fn = ferramentas[/** @type {keyof typeof ferramentas} */ (nome)];
      return fn(validarEntrada(schemas.get(nome), entrada ?? {}, nome));
    },
  };
};
