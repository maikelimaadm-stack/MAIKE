/**
 * MAK IA — usar pela conversa o que foi criado no MAK Studio (D-PROD-781): ver os lançamentos de um módulo criado, fazer uma
 * conta sobre qualquer lista de dados e preparar um lançamento.
 *
 * Quatro ferramentas, nenhuma grava:
 *  - `consultar_controle`: os módulos que ESTA pessoa usa, os campos e os lançamentos, pelas rotas reais;
 *  - `calcular_dados`: um relatório montado na hora, sem guardar, ou um indicador que já existe;
 *  - `lancamentos_prontos`: o que uma automação ou um controle deixou esperando a confirmação, e o que já se decidiu (D-PROD-835);
 *  - `preparar_registro`: monta o comando do registro e mostra o cartão. A gravação é a de sempre: cartão, vale assinado, ensaio
 *    na rota real, Confirmar.
 *
 * A pessoa fala por nomes ("praga Formiga", "8,5 litros", "Pasto da Sede"); aqui os nomes viram os códigos do módulo. O que
 * não se acha, ou que serve para dois, volta à IA com as opções: nunca se escolhe por ela.
 */
import { randomUUID } from 'node:crypto';
import { AppError } from '../../../shared/errors/AppError.js';
import { portaMaike } from '../../../plataforma/porta/portaMaike.js';
import { gerarRelatorio } from '../../../plataforma/relatorios/gerar.js';
import { ehNumerico } from '../../../../../compartilhado/plataforma/index.js';
import { TIPOS_COMPARACAO } from '../../../../../compartilhado/plataforma/periodos.js';
import { PERMISSAO_DA_ACAO, SITUACOES_DO_REGISTRO, acoesPossiveis, campoAutomatico, ehObjeto, etapaDoRegistro, etapasDe, iguais, passagensPossiveis, semAcento, tipoDe, tituloDoRegistro, vazio } from '../../../../../compartilhado/makStudio/index.js';
import { validarEntrada } from '../assistenteFiltros.js';
import { linhasDoConstrutor } from './contratoConstrutor.js';
import { verIndicadores } from './indicadoresNaConversa.js';
import { campoParaIA, camposVivos, criarLeitorDeCampos, listar, pessoal, porNome, semPessoal, valorEscrito } from './valorDito.js';

/** @typedef {{ id: string, versao: number, acoes: string[], grupos?: any, documento: any, ambiente: 'real'|'teste' }} ModuloEmUso */
const erro = (/** @type {string} */ mensagem) => new AppError('REQUEST_VALIDATION_FAILED', mensagem);
const ID = { type: 'string', minLength: 1, maxLength: 80 };
const ACOES = Object.keys(PERMISSAO_DA_ACAO);
const OPERADORES = Object.freeze(['igual', 'em', 'maior_igual', 'menor_igual', 'vazio']);
const REGISTROS_POR_VEZ = 50;
const LINHAS_DA_CONTA = 60;
/** Folga sobre o teto da resposta de uma ferramenta: o que não cabe sai da lista, nunca cortado no meio. */
const LETRAS = 12_000;

export const NOMES_DOS_REGISTROS = Object.freeze(['consultar_controle', 'calcular_dados', 'lancamentos_prontos', 'preparar_registro']);

export const DEFINICOES_DOS_REGISTROS = Object.freeze([
  {
    name: 'consultar_controle',
    description: 'O que foi lançado nos controles criados no MAK Studio (controle de pragas, saída de madeira, checklist…). Sem controle: os que ESTA pessoa usa. Com controle (id ou nome): os campos dele e os últimos lançamentos. Com busca, situacao, filtros ou ordem: os lançamentos que servem, a quantidade e os totais do filtro inteiro. Com registro (id de um lançamento): ele completo e o que dá para fazer com ele. Para somar, agrupar ou comparar, use calcular_dados.',
    input_schema: {
      type: 'object', additionalProperties: false,
      properties: {
        controle: ID, registro: ID, busca: { type: 'string', maxLength: 100 }, situacao: { type: 'array', maxItems: 5, items: { type: 'string', enum: [...SITUACOES_DO_REGISTRO] } },
        filtros: { type: 'array', maxItems: 10, items: { type: 'object', additionalProperties: false, required: ['campo', 'op'], properties: { campo: ID, op: { type: 'string', enum: [...OPERADORES] }, valor: {} } }, description: 'campo pelo nome ou código; op em aceita lista de valores; escolha e cadastro pelo nome; data AAAA-MM-DD' },
        ordem: { type: 'object', additionalProperties: false, required: ['campo'], properties: { campo: ID, direcao: { type: 'string', enum: ['asc', 'desc'] } } },
        limite: { type: 'integer', minimum: 1, maximum: REGISTROS_POR_VEZ },
      },
    },
  },
  {
    name: 'calcular_dados',
    description: 'Faz a conta agora sobre qualquer lista de dados do sistema ou de um controle criado, sem guardar nada: soma, média, quantos, por mês, por comprador, comparado com outro período. Recebe as mesmas alteracoes de um relatório (vocabulario_construcao com tipo relatorio, e dados com o id da lista; a de um controle criado é studio. seguido do id dele). Use para "quantos m³ saíram este mês", "quanto gastei por fornecedor". Quando ela quiser ver sempre, ofereça criar o relatório. Para um indicador que já existe ("como está a minha meta de diesel?"), mande só indicadores, pelo nome, no lugar das alteracoes; lista vazia traz os que ela criou.',
    input_schema: {
      type: 'object', additionalProperties: false,
      properties: { indicadores: { type: 'array', maxItems: 10, items: ID }, periodo: { type: 'object', description: 'só com indicadores: { "tipo": "mes_anterior" }; sem ele, o do próprio indicador, que é onde a meta vale' }, comparar: { type: 'string', enum: [...TIPOS_COMPARACAO], description: 'só com indicadores' }, alteracoes: { type: 'array', minItems: 1, maxItems: 40, items: { type: 'object', required: ['op'], properties: { op: { type: 'string' } } } }, limite: { type: 'integer', minimum: 1, maximum: LINHAS_DA_CONTA } },
    },
  },
  {
    name: 'lancamentos_prontos',
    description: 'Os lançamentos que uma automação ou um controle criado deixou prontos. Sem situacao, os que esperam alguém confirmar; lancados: os que já foram confirmados, com quem e quando; nao_lancados: os recusados, vencidos ou cuja situação acabou. Só leitura: confirmar, corrigir ou recusar é na tela.',
    input_schema: {
      type: 'object', additionalProperties: false,
      properties: { situacao: { type: 'string', enum: ['esperando', 'lancados', 'nao_lancados'] }, busca: { type: 'string', maxLength: 100, description: 'só os que têm estas palavras no título ou no que levam' } },
    },
  },
  {
    name: 'preparar_registro',
    description: 'Prepara um lançamento num controle criado no MAK Studio, ou uma mudança num que já existe: criar, alterar, confirmar, aprovar, recusar, cancelar, excluir ou passar (de etapa, com etapa: "Entregue"). Mostra à pessoa um cartão com Confirmar; NÃO grava. valores vai por campo, pelo nome ou código, como a pessoa disse: { "Praga": "Formiga", "Quantidade": "8,5" }; escolha e cadastro pelo nome, data AAAA-MM-DD, data e hora AAAA-MM-DDTHH:MM no horário da fazenda, sim ou não como true ou false, lista de itens como [{ "Produto": …, "Quantidade": … }]. O que o controle preenche sozinho não vai. Para mexer num que existe, mande registro (de consultar_controle).',
    input_schema: {
      type: 'object', additionalProperties: false, required: ['controle', 'acao', 'resumo'],
      properties: { controle: ID, acao: { type: 'string', enum: ACOES }, registro: ID, valores: { type: 'object' }, etapa: { type: 'string', maxLength: 80, description: 'só com acao passar: para qual etapa, pelo nome' }, motivo: { type: 'string', maxLength: 300 }, resumo: { type: 'string', minLength: 1, maxLength: 200, description: 'uma frase curta do que vai ser lançado ou mudado' } },
    },
  },
]);

/** Vai junto da instrução do Studio. */
export const INSTRUCAO_REGISTROS = 'Controle criado no MAK Studio já em uso: para ver o que foi lançado, consultar_controle; para somar, contar ou agrupar, ou ver como está um indicador ou a meta dele, calcular_dados; para lançar ou mudar um lançamento, consultar_controle (para ver os campos) e preparar_registro. "Lança no controle de pragas…" é preparar_registro, não propor_construcao: propor muda o próprio controle. Só pergunte o que for obrigatório e ela não disse. "Ficou algo para confirmar?", "o que a automação deixou pronto?" e "quem confirmou aquela saída?" são lancamentos_prontos: conte o que espera e diga onde se decide; não prepare outro lançamento igual. Relatório ou automação arquivado (studio.definicao.listar traz a situação) volta só pela tela: na parte Relatórios ou Automações, em Mais opções, Arquivados. Se o contexto da tela traz um registro studio_uso, é o controle aberto na frente dela, e "lança aqui", "quanto deu?" falam dele (studio_uso_teste: é a versão de teste; mande controle como teste: seguido do id). Foto, documento e posição se põem na tela. Depois que ela confirmar, Ver os lançamentos, no próprio cartão, abre a lista.';

const SITUACAO = Object.freeze(/** @type {Record<string, string>} */ ({ aberto: 'Aberto', aguardando_aprovacao: 'Esperando aprovação', recusado: 'Recusado', confirmado: 'Confirmado', cancelado: 'Cancelado' }));
/** Como a rota chama cada lista de lançamentos prontos. */
const PRONTOS = Object.freeze(/** @type {Record<string, string>} */ ({ esperando: 'PENDENTE', lancados: 'LANCADA', nao_lancados: 'NAO_LANCADA' }));
const COMO_TERMINOU = Object.freeze(/** @type {Record<string, string>} */ ({ RECUSADA: 'recusado', VENCIDA: 'venceu sem ninguém decidir', ENCERRADA: 'a situação que pediu acabou' }));
/** Páginas lidas quando se procura uma palavra. */
const PAGINAS_DA_BUSCA = 5;
const DEPOIS = Object.freeze(/** @type {Record<string, string>} */ ({ cancelar: 'Cancelado', excluir: 'Excluído', recusar: 'Recusado', aprovar: 'Confirmado' }));

/**
 * @param {any} contexto @param {string} empresaId empresa JÁ conferida no tenant
 * @param {{ chamarRota: ((metodo: 'GET', url: string, query: Record<string, string>) => Promise<{ statusCode: number, body: string }>) | null, lancamentos: any, relatorio: { construtor: any, ctxDe: () => Promise<any> } }} portas
 */
export const criarExecutorDosRegistros = (contexto, empresaId, { chamarRota, lancamentos, relatorio }) => {
  const schemas = new Map(DEFINICOES_DOS_REGISTROS.map((d) => [d.name, d.input_schema]));
  /** O que já foi preparado nesta resposta: o passo seguinte pode ser sobre ele. @type {Map<string, { modulo: string, registro: any }>} */
  const preparados = new Map();

  /** @param {string} url @param {Record<string, any>} query */
  const ler = async (url, query) => {
    if (!chamarRota) throw erro('não dá para ler os controles agora');
    const r = await chamarRota('GET', url, Object.fromEntries(Object.entries({ empresa_id: empresaId, ...query }).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => [k, String(v)])));
    let corpo = null;
    try { corpo = JSON.parse(r.body); } catch { /* sem corpo legível */ }
    if (r.statusCode !== 200) throw erro(corpo?.message ?? `o sistema recusou a consulta (${r.statusCode})`);
    return corpo;
  };

  /** @type {Promise<{ hoje: string, moeda: string, locale: string, fuso: string, formatar: (campo: any, valor: any, linha: any) => string }>|null} */
  let fazendaLida = null;
  const daFazenda = () => (fazendaLida ??= portaMaike.pessoa(contexto).then((p) => portaMaike.emLeitura(p, empresaId, async (f) => ({ hoje: f.hoje, moeda: f.moeda, ...await portaMaike.regional(f, f.moeda) }))));

  /** @type {Promise<{ todos: ModuloEmUso[], testes: ModuloEmUso[] }>|null} */
  let lidos = null;
  /** `todos`: os que valem para todos e, de quem só tem versão em teste, a de teste. `testes`: todas as versões em teste. */
  const lerModulos = () => (lidos ??= (async () => {
    const de = async (/** @type {'real'|'teste'} */ ambiente) => (await ler('/studio/disponiveis', { ambiente })).definicoes.filter((/** @type {any} */ d) => d.tipo === 'modulo').map((/** @type {any} */ d) => ({ ...d, ambiente }));
    const [reais, testes] = [await de('real'), await de('teste')];
    return { todos: [...reais, ...testes.filter((/** @type {any} */ t) => !reais.some((/** @type {any} */ r) => r.id === t.id))], testes };
  })());
  const modulos = async () => (await lerModulos()).todos;
  const nomesDo = (/** @type {ModuloEmUso} */ m) => [m.id, m.documento.nome, m.documento.nome_plural].filter(Boolean);
  /** @param {string} dito @returns {Promise<ModuloEmUso>} */
  const acharModulo = async (dito) => {
    // "teste:<id>" é a versão em teste, mesmo quando já existe uma valendo: quem está na tela de teste não lança no de verdade.
    const [, soTeste, nome] = /** @type {RegExpExecArray} */ (/^(teste:)?(.*)$/s.exec(dito));
    const todos = soTeste ? (await lerModulos()).testes : await modulos();
    const achados = porNome(todos, nome.replace(/^studio\./, ''), nomesDo);
    if (achados.length === 1) return achados[0];
    if (achados.length) throw erro(`"${dito}" serve para mais de um: ${listar(achados.map((m) => `${m.documento.nome} (${m.id})`))}. Pergunte qual e mande o id`);
    throw erro(todos.length ? `não achei o controle "${dito}" entre os que esta pessoa usa nesta fazenda: ${listar(todos.map((m) => m.documento.nome))}. Um que ainda é rascunho não recebe lançamento: antes, tocar em Testar e lançar ou Publicar, no MAK Studio` : 'esta pessoa ainda não usa nenhum controle criado nesta fazenda. O que é rascunho só recebe lançamento depois de Testar e lançar ou Publicar, no MAK Studio');
  };
  const onde = (/** @type {ModuloEmUso} */ m) => ({ modulo_id: m.id, ambiente: m.ambiente });
  const leitorDe = (/** @type {ModuloEmUso} */ m) => criarLeitorDeCampos({ daFazenda, opcoesDe: async (campo_id, busca) => (await ler('/studio/opcoes', { ...onde(m), campo_id, busca })).itens });

  // ─── o que a IA lê ─────────────────────────────────────────────────────────

  /** O título sem o campo que a IA não lê. @param {ModuloEmUso} m @param {any} r */
  const tituloParaIA = ({ documento: def }, r) => {
    const livres = (def.titulo ?? []).filter((/** @type {string} */ id) => !camposVivos(def).some((c) => c.id === id && pessoal(c)));
    return livres.length === (def.titulo ?? []).length ? r.titulo : tituloDoRegistro({ ...def, titulo: livres }, r.valores ?? {}, r.numero ?? null);
  };
  /** @param {ModuloEmUso} m @param {any} r @param {any} fazenda @param {boolean} [comLinhas] */
  const registroParaIA = (m, r, fazenda, comLinhas = false) => ({
    id: r.id, numero: r.numero, titulo: tituloParaIA(m, r), ...(m.documento.fluxo?.confirmacao === true ? { situacao: SITUACAO[r.situacao] } : {}), ...(r.motivo ? { motivo: r.motivo } : {}), ...(r.revisar?.length ? { falta_revisar: r.revisar.map((/** @type {string} */ id) => camposVivos(m.documento).find((c) => c.id === id)?.rotulo ?? id) } : {}),
    valores: Object.fromEntries(camposVivos(m.documento).filter((c) => !vazio(r.valores?.[c.id]) && !pessoal(c)).map((c) => [c.rotulo, comLinhas && c.tipo === 'subtabela'
      ? r.valores[c.id].map((/** @type {any} */ l) => ({ linha_id: l.linha_id, ...Object.fromEntries(camposVivos(c).filter((f) => !vazio(l.valores?.[f.id]) && !pessoal(f)).map((f) => [f.rotulo, valorEscrito(f, l.valores[f.id], fazenda)])) }))
      : valorEscrito(semPessoal(c), r.valores[c.id], fazenda)])),
  });
  /** Em que etapa está e para quais esta pessoa pode passar. @param {ModuloEmUso} m @param {any} r */
  const etapasAqui = (m, r) => passagensPossiveis(m.documento, r, { acoes: m.acoes, grupos: m.grupos ?? null });
  const comEtapas = (/** @type {ModuloEmUso} */ m, /** @type {any} */ r) => (etapasDe(m.documento) ? { passa_para: etapasAqui(m, r).map((o) => o.rotulo) } : {});
  /** Quantos cabem na resposta. @param {Record<string, any>} base @param {string} chave @param {any[]} lista */
  const queCabem = (base, chave, lista) => {
    let sobra = LETRAS - JSON.stringify(base).length;
    const cabem = lista.findIndex((x) => { sobra -= JSON.stringify(x).length + 1; return sobra < 0; });
    return cabem < 0 ? { ...base, [chave]: lista } : { ...base, [chave]: lista.slice(0, Math.max(cabem, 1)), cortado: `mostrei ${Math.max(cabem, 1)} de ${lista.length}; use um filtro para ver o resto` };
  };
  const cabecalho = (/** @type {ModuloEmUso} */ m) => ({ id: m.id, nome: m.documento.nome, ...(m.ambiente === 'teste' ? { em_teste: 'o que se lança aqui é só teste' } : {}) });

  /** Um lançamento pelo código, com o que os passos anteriores desta resposta já mudariam. @param {ModuloEmUso} m @param {string} id */
  const lerRegistro = async (m, id) => {
    const p = preparados.get(id);
    if (p?.modulo === m.id) return p.registro;
    return (await ler(`/studio/registros/${encodeURIComponent(id)}`, onde(m))).registro;
  };

  const ferramentas = {
    consultar_controle: async (/** @type {any} */ e) => {
      if (!e.controle) {
        const todos = await modulos();
        return queCabem(todos.length ? {} : { observacao: 'Nenhum controle criado em uso nesta fazenda. O que é rascunho aparece em studio.definicao.listar, e só recebe lançamento depois de Testar e lançar ou Publicar, no MAK Studio.' }, 'controles', todos.map((m) => ({
          ...cabecalho(m), ...(m.documento.descricao ? { descricao: String(m.documento.descricao).slice(0, 160) } : {}), campos: camposVivos(m.documento).length, pode_lancar: acoesPossiveis(m.documento, null, m.acoes).includes('criar'),
        })));
      }
      const m = await acharModulo(e.controle);
      const fazenda = await daFazenda();
      const campos = camposVivos(m.documento);
      if (e.registro) {
        const r = await lerRegistro(m, e.registro);
        return { controle: cabecalho(m), registro: registroParaIA(m, r, fazenda, true), da_para: acoesPossiveis(m.documento, r, m.acoes), ...comEtapas(m, r) };
      }
      const { acharCampo, umaEscolha, lerDito } = leitorDe(m);
      const filtros = [];
      for (const f of e.filtros ?? []) {
        const c = acharCampo(campos, f.campo);
        const base = tipoDe(c.tipo)?.base;
        const um = async (/** @type {any} */ v) => { const x = await (base === 'opcoes' ? umaEscolha(c, v, c.id) : lerDito({ ...c, multiplo: undefined, copiado_de: undefined, ...(campoAutomatico(c) ? { tipo: 'decimal' } : {}) }, v, null)); return ehObjeto(x) ? x.id : x; };
        const ditos = Array.isArray(f.valor) ? f.valor : [f.valor];
        const valores = [];
        if (f.op !== 'vazio') for (const v of ditos) valores.push(await um(v));
        filtros.push({ campo: c.id, op: f.op, ...(f.op === 'vazio' ? {} : { valor: f.op === 'em' ? valores : valores[0] }) });
      }
      const ordem = e.ordem ? (['numero', 'criado_em', 'atualizado_em'].includes(e.ordem.campo) ? e.ordem.campo : acharCampo(campos, e.ordem.campo).id) : undefined;
      const escolheu = Boolean(e.busca || e.situacao?.length || filtros.length || ordem);
      const r = await ler('/studio/registros', { ...onde(m), busca: e.busca, situacao: e.situacao?.join(','), filtros: filtros.length ? JSON.stringify(filtros) : undefined, ordem, direcao: ordem ? e.ordem.direcao ?? 'desc' : undefined, limite: e.limite ?? (escolheu ? 20 : 5), com_totais: true });
      const base = {
        controle: cabecalho(m), ...(escolheu ? {} : { campos: campos.map(campoParaIA), pode: acoesPossiveis(m.documento, null, m.acoes), ...(m.documento.fluxo?.confirmacao === true ? { depois_de_lancar: 'o lançamento nasce aberto e só vale depois de confirmado (outro passo, com acao confirmar)' } : {}), para_calcular: `studio.${m.id}` }),
        quantidade: r.quantidade, ...(Object.keys(r.totais ?? {}).length ? { totais: Object.fromEntries(Object.entries(r.totais).map(([id, v]) => { const c = campos.find((x) => x.id === id); return [c?.rotulo ?? id, c ? valorEscrito(c, v, fazenda) : v]; })) } : {}),
        ...(r.indice_atrasado ? { aviso: 'lançamentos antigos ainda estão sendo reorganizados: a busca e os totais podem não ter todos' } : {}),
      };
      return queCabem(base, 'lancamentos', r.registros.map((/** @type {any} */ x) => registroParaIA(m, x, fazenda)));
    },

    calcular_dados: async (/** @type {any} */ e) => {
      if (Boolean(e.indicadores) === Boolean(e.alteracoes)) throw erro('mande alteracoes, para fazer uma conta, ou indicadores, para ver um que já existe');
      if (e.indicadores) return verIndicadores(e, { contexto, empresaId, ler, formatar: async () => (await daFazenda()).formatar });
      const { construtor: c } = relatorio;
      const ctx = await relatorio.ctxDe();
      // Nome não importa numa conta que não se guarda: sem ele, o relatório não abriria.
      const vazia = { ...c.vazia(), nome: 'Conta' };
      const { alteracoes } = await c.completar(vazia, c.normalizar(e.alteracoes), null, ctx);
      const feito = c.aplicar(vazia, alteracoes);
      const devolver = (/** @type {any[]} */ problemas) => ({ calculado: false, problemas: problemas.slice(0, 10), observacao: 'Corrija e mande a lista inteira de novo.' });
      if (feito.ok !== true) return devolver(feito.problemas);
      // O nome repetido só impede quem guarda.
      const problemas = (await c.conferir(feito.definicao, ctx)).problemas.filter((/** @type {any} */ p) => p.codigo !== 'nome_repetido');
      if (problemas.length) return devolver(problemas);
      const r = await gerarRelatorio({ porta: portaMaike, pessoa: await portaMaike.pessoaComModulos(contexto, empresaId), empresaId, documento: feito.definicao, com_regional: true });
      /** O mês e o ano de um grupo não são uma data inteira. @param {any} k @param {any} v @param {string} [u] */
      const valorDe = (k, v, u) => (v === null ? null : k.tipo === 'data' && v.length < 10 ? v.split('-').reverse().join('/') : r.regional.formatar({ ...k, unidade_de: u ? 'u' : undefined }, v, { u }));
      // Cruzado, a mesma medida vem uma vez para cada mês: sem o mês no nome, uma ficaria por cima da outra.
      const nomeDa = (/** @type {any} */ k) => (!k.cruza ? k.nome : k.cruza.total ? `${k.nome}, ao todo` : `${k.nome}, ${valorDe(k.cruza.de, k.cruza.valor) ?? `sem ${k.cruza.de.nome.toLowerCase()}`}`);
      const escrever = (/** @type {any} */ l) => Object.fromEntries(r.colunas.map((/** @type {any} */ k) => [nomeDa(k), valorDe(k, l.valores[k.id] ?? null, l.unidades[k.id])]).filter((/** @type {any[]} */ [, v], /** @type {number} */ i) => v !== null || !r.colunas[i].cruza));
      const linhas = r.linhas.filter((/** @type {any} */ l) => l.tipo === 'linha');
      const limite = e.limite ?? 30;
      const semTotal = r.total && r.colunas.some((/** @type {any} */ k) => ehNumerico(k.tipo) && r.total.motivos[k.id]);
      return queCabem({
        calculado: true, dados: r.dados, registros_lidos: r.registros, ...(r.periodo ? { periodo: r.periodo } : {}), ...(r.total ? { total: escrever(r.total) } : {}), ...(semTotal ? { aviso_do_total: 'há coluna sem total porque junta unidades ou moedas diferentes' } : {}),
        ...(linhas.length > limite || r.cortadas ? { linhas_no_total: linhas.length + (r.cortadas ?? 0) } : {}), ...(r.escondidas ? { escondidas: `${r.escondidas} coluna(s) de fora: esta pessoa não pode ver` } : {}),
      }, 'linhas', linhas.slice(0, limite).map(escrever));
    },

    lancamentos_prontos: async (/** @type {any} */ e) => {
      const qual = e.situacao ?? 'esperando';
      const todos = [...(await lerModulos()).todos, ...(await lerModulos()).testes];
      /** O campo que a IA não lê, neste módulo ou em algum de mesmo nome: na dúvida, fica de fora. @param {any} p */
      const soNaTela = (p) => {
        if (p.operacao !== 'studio.registro.criar') return () => false;
        const daqui = todos.filter((m) => (p.corpo?.modulo_id ? m.id === p.corpo.modulo_id : m.documento.nome === p.operacao_nome));
        const campos = daqui.flatMap((m) => m.documento.campos ?? []);
        return (/** @type {string} */ rotulo) => { const c = campos.filter((x) => x.rotulo === rotulo); return !c.length || c.some((x) => pessoal(x) || x.campos?.some(pessoal)); };
      };
      const fazenda = await daFazenda();
      const quando = (/** @type {string|null} */ v) => (v ? valorEscrito({ id: 'quando', tipo: 'data_hora' }, v, fazenda) : null);
      const paraIA = (/** @type {any} */ p) => {
        const fora = soNaTela(p);
        const escondidas = p.linhas.filter((/** @type {any} */ l) => fora(l.rotulo));
        const noTitulo = escondidas.some((/** @type {any} */ l) => l.valor && p.titulo.includes(l.valor));
        return {
          ...(noTitulo ? {} : { titulo: p.titulo }), lancamento: p.operacao_nome, leva: Object.fromEntries(p.linhas.filter((/** @type {any} */ l) => !fora(l.rotulo)).map((/** @type {any} */ l) => [l.rotulo, l.valor])),
          ...(escondidas.length ? { so_na_tela: escondidas.map((/** @type {any} */ l) => l.rotulo) } : {}),
          ...(qual === 'esperando' ? { ficou_pronto_em: quando(p.criado_em), vence_em: quando(p.vence_em), ...(p.resultado?.recusa ? { ultima_recusa: p.resultado.recusa } : {}) }
            : { em: quando(p.decidida_em), ...(p.decidida_por_nome ? { por: p.decidida_por_nome } : {}), ...(qual === 'lancados' ? { ...(p.registro?.numero ? { numero: p.registro.numero } : {}), ...(p.desfeita ? { depois: 'foi desfeito' } : {}) } : { terminou: COMO_TERMINOU[p.situacao] ?? p.situacao }) }),
        };
      };
      const palavras = semAcento(e.busca ?? '').split(/\s+/).filter(Boolean);
      const serve = (/** @type {any} */ x) => { const texto = semAcento(JSON.stringify(x)); return palavras.every((p) => texto.includes(p)); };
      const achados = [];
      let depois;
      for (let i = 0; i < (palavras.length ? PAGINAS_DA_BUSCA : 1); i++) {
        const r = await ler('/plataforma/propostas', { situacao: PRONTOS[qual], depois });
        achados.push(...r.propostas.map(paraIA).filter(serve));
        depois = r.proximo;
        if (!depois) break;
      }
      const onde = 'MAK Studio, Automações, menu Mais opções, Lançamentos prontos';
      return queCabem({ quantidade: achados.length, ...(depois ? { ha_mais: true } : {}), ...(achados.length ? {} : { observacao: 'nenhum entre os que esta pessoa pode decidir, nesta fazenda' }), ...(qual === 'esperando' && achados.length ? { para_decidir: `${onde}: confirmar, corrigir quantidade, valor, data ou texto antes, ou recusar` } : { onde }) }, 'lancamentos', achados);
    },

    preparar_registro: async (/** @type {any} */ e) => {
      const m = await acharModulo(e.controle);
      const def = m.documento;
      const novo = e.acao === 'criar';
      if (novo && e.registro) throw erro('lançamento novo não leva registro; para mudar um que existe, use acao alterar');
      if (!novo && !e.registro) throw erro('diga qual lançamento (registro, de consultar_controle)');
      const comValores = Object.keys(e.valores ?? {}).length > 0;
      if (comValores && !['criar', 'alterar', 'confirmar'].includes(e.acao)) throw erro(`${e.acao} não leva valores`);
      if (e.acao === 'alterar' && !comValores) throw erro('diga o que muda em valores');
      if (['recusar', 'cancelar'].includes(e.acao) && !String(e.motivo ?? '').trim()) throw erro('falta o motivo; pergunte à pessoa');
      const antes = novo ? null : await lerRegistro(m, e.registro);
      const pode = acoesPossiveis(def, antes, m.acoes);
      if (!pode.includes(e.acao)) throw erro(`não dá para ${e.acao} ${antes ? `este lançamento (${SITUACAO[antes.situacao]?.toLowerCase() ?? antes.situacao})` : 'neste controle'}; ${pode.length ? `dá para: ${pode.join(', ')}` : 'esta pessoa não pode mudar nada aqui'}`);
      const etapas = etapasDe(def);
      if (e.etapa && e.acao !== 'passar') throw erro('etapa só vai com acao passar');
      /** @type {string|undefined} */ let etapa;
      if (e.acao === 'passar') {
        const podem = etapasAqui(m, antes);
        const [para, ...mais] = porNome(podem, String(e.etapa ?? ''), (o) => [o.id, o.rotulo]);
        if (!e.etapa || !para || mais.length) throw erro(podem.length ? `diga a etapa; daqui dá para passar para: ${podem.map((o) => o.rotulo).join(', ')}` : 'este lançamento não passa para nenhuma etapa por esta pessoa agora');
        etapa = para.id;
      }
      const fazenda = await daFazenda();
      const valores = comValores ? await leitorDe(m).lerValores(camposVivos(def), e.valores, antes?.valores ?? {}) : undefined;
      if (antes && etapas && valores?.[etapas.campo] !== undefined && !iguais(valores[etapas.campo], etapaDoRegistro(def, antes.valores))) throw erro('a etapa não muda junto com os outros campos; use acao passar, num cartão só dela');
      const id = antes?.id ?? randomUUID();

      /**
       * @param {any} resposta o que a rota respondeu no ensaio (desfeito): é o que vai ser gravado, com contas e valores que já vêm
       * @param {boolean} [paraIA] a pessoa vê tudo no cartão; a IA, o mesmo sem o dado pessoal, nem dentro de uma lista de itens
       */
      const linhas = (resposta, paraIA = false) => {
        const depois = resposta?.registro ?? null;
        const l = [{ rotulo: 'Controle', valor: `${def.nome}${m.ambiente === 'teste' ? ' (em teste: não conta como de verdade)' : ''}` }];
        if (antes) { const titulo = paraIA ? tituloParaIA(m, antes) : antes.titulo; l.push({ rotulo: 'Lançamento', valor: antes.numero ? `nº ${antes.numero} · ${titulo}` : titulo }); }
        if (novo || comValores || etapa) {
          const [era, fica] = [antes && etapas ? { ...antes.valores, [etapas.campo]: etapaDoRegistro(def, antes.valores) } : antes?.valores ?? {}, depois?.valores ?? { ...(antes?.valores ?? {}), ...valores }];
          for (const c of camposVivos(def)) {
            if (paraIA && pessoal(c)) continue;
            const [de, para] = [era, fica].map((v) => valorEscrito(paraIA ? semPessoal(c) : c, v[c.id], fazenda));
            if (novo ? para : de !== para || (depois && !iguais(era[c.id] ?? null, fica[c.id] ?? null))) l.push({ rotulo: c.rotulo, valor: novo ? para : `${de || 'vazio'} → ${para || 'vazio'}` });
          }
        }
        const situacao = DEPOIS[e.acao] ?? (def.fluxo?.confirmacao === true && depois ? SITUACAO[depois.situacao] : null);
        if (situacao) l.push({ rotulo: 'Fica', valor: situacao });
        if (e.motivo) l.push({ rotulo: 'Motivo', valor: String(e.motivo).trim() });
        for (const a of resposta?.avisos ?? []) l.push({ rotulo: 'Atenção', valor: String(a.mensagem) });
        return linhasDoConstrutor(l);
      };
      const corpo = { modulo_id: m.id, ambiente: m.ambiente, versao_definicao: m.versao, registro_id: id, ...(antes ? { versao_registro: antes.versao } : {}), ...(valores ? { valores } : {}), ...(etapa ? { etapa } : {}), ...(e.motivo ? { motivo: String(e.motivo).trim() } : {}) };
      /** @type {any} */ let ensaio = null;
      const feito = await lancamentos.preparar({ operacao: `studio.registro.${e.acao}`, corpo, resumo: e.resumo }, { linhas: (/** @type {any} */ resposta) => { ensaio = resposta; return linhas(resposta); } });
      if (!feito?.preparado) return feito;
      // O número que o ensaio deu não é o que vai valer.
      if (ensaio?.registro) preparados.set(id, { modulo: m.id, registro: { ...ensaio.registro, numero: antes?.numero ?? null } });
      const cartao = feito.cartao && { ...feito.cartao, linhas: linhas(ensaio, true).slice(0, 20) };
      const falta = novo && def.fluxo?.confirmacao === true;
      return { ...feito, cartao, registro: id, ...(falta ? { depois: 'Este lançamento nasce aberto. Se a pessoa já pediu para confirmar, prepare agora o passo seguinte com acao confirmar e este registro; senão, só avise.' } : {}) };
    },
  };

  return {
    /** @param {string} nome */
    tem: (nome) => NOMES_DOS_REGISTROS.includes(nome),
    /** @param {string} nome @param {unknown} entrada */
    executar: async (nome, entrada) => ferramentas[/** @type {keyof typeof ferramentas} */ (nome)](validarEntrada(schemas.get(nome), entrada ?? {}, nome)),
  };
};
