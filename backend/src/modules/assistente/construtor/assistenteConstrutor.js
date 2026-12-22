/**
 * MAK IA — criar e mudar definições pela conversa (D-PROD-751): automação hoje; relatório, indicador, módulo e
 * aplicativo quando a frente dona entregar o construtor dela.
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
import { MAX_ALTERACOES, caberNoCartao, mudancasDoResumo } from './contratoConstrutor.js';
import { CONSTRUTORES } from './construtores.js';

const erro = (/** @type {string} */ mensagem) => new AppError('REQUEST_VALIDATION_FAILED', mensagem);
/** Problemas devolvidos de uma vez à IA; o resto aparece na próxima conferência. */
const MAX_PROBLEMAS = 20;

/** @param {ReadonlyMap<string, import('./contratoConstrutor.js').Construtor>} construtores */
export const definicoesDoConstrutor = (construtores = CONSTRUTORES) => {
  const tipo = { type: 'string', enum: [...construtores.keys()] };
  return [
    {
      name: 'vocabulario_construcao',
      description: `O que dá para criar pela conversa (${[...construtores.values()].map((c) => `${c.tipo}: ${c.descricao}`).join(' ')}) e com que peças: as alterações aceitas, com os campos de cada uma, e os fatos, dados e opções que ESTA pessoa pode usar. Chame antes de propor_construcao; o que não vier aqui não existe.`,
      input_schema: { type: 'object', additionalProperties: false, required: ['tipo'], properties: { tipo } },
    },
    {
      name: 'propor_construcao',
      description:
        'Cria ou muda uma definição (automação, relatório, módulo…) por uma lista de alterações do vocabulario_construcao. O sistema confere, simula e mostra à pessoa um cartão com Confirmar. NÃO grava. Para mudar uma que já existe, mande id (de uma consulta) e só o que muda. Para ajustar a proposta que ainda está esperando na conversa, mande continuar = true e só o ajuste. Se voltar com problemas, corrija e mande a lista inteira de novo.',
      input_schema: {
        type: 'object',
        additionalProperties: false,
        required: ['tipo', 'alteracoes', 'resumo'],
        properties: {
          tipo,
          id: { type: 'string', maxLength: 64, pattern: '^[A-Za-z0-9_-]+$' },
          continuar: { type: 'boolean' },
          alteracoes: { type: 'array', maxItems: MAX_ALTERACOES, items: { type: 'object', required: ['op'], properties: { op: { type: 'string' } } } },
          resumo: { type: 'string', minLength: 1, maxLength: 200, description: 'uma frase curta do que vai ser criado ou mudado' },
        },
      },
    },
  ];
};
export const NOMES_CONSTRUTOR = Object.freeze(['vocabulario_construcao', 'propor_construcao']);

/** D-PROD-751 — vai junto só quando o pedido é de criar ou mudar uma definição e a pessoa está no piloto. */
export const INSTRUCAO_CONSTRUIR = `Instrução de criação. Para criar ou mudar automação (e o que mais o vocabulario_construcao listar), use vocabulario_construcao e propor_construcao, e não formato_lancamento nem preparar_lancamento; excluir continua por preparar_lancamento. Traduza o pedido em alterações da lista; o que a lista não tem, diga em uma frase que ainda não dá e proponha o mais próximo. Falta algo que muda o resultado (que fato, que hora, que campo é obrigatório)? Pergunte uma vez, com opções, antes de propor. Voltou com problemas: corrija você mesmo e proponha de novo; só pergunte se depender da pessoa. Com o cartão na tela, diga em uma ou duas frases o que ele faz e o que a simulação mostrou, e peça para conferir e tocar em Confirmar. Se a pessoa pedir ajuste antes de confirmar, proponha com continuar = true. Nunca diga que criou, ligou ou publicou: só a pessoa confirma.`;

/**
 * @param {any} contexto
 * @param {string} empresaId empresa JÁ conferida no tenant (criarExecutor)
 * @param {{ chamarRota?: ((metodo: 'GET', url: string, query: Record<string, string>) => Promise<{ statusCode: number, body: string }>) | null, lancamentos: { preparar: (e: any, extra: { linhas: any[] }) => Promise<any> }, construtores?: ReadonlyMap<string, import('./contratoConstrutor.js').Construtor> }} portas
 */
export const criarExecutorConstrutor = (contexto, empresaId, { chamarRota = null, lancamentos, construtores = CONSTRUTORES }) => {
  const schemas = new Map(definicoesDoConstrutor(construtores).map((d) => [d.name, d.input_schema]));
  /** @type {Promise<any> | null} */
  let autorizacao = null;
  const aut = () => (autorizacao ??= carregarAutorizacao(contexto));

  /** @param {import('./contratoConstrutor.js').Construtor} c @param {boolean} alterando */
  const exigirPermissao = async (c, alterando) => {
    if (!c.operacoes) return null;
    const op = buscarExecutavel(alterando ? c.operacoes.alterar : c.operacoes.criar);
    if (!operacaoPermitida(await aut(), op)) throw erro(`você não tem permissão para ${alterando ? 'alterar' : 'criar'} isto; quem tem essa permissão pode`);
    return op;
  };

  /** A definição gravada, lida pela rota real com a permissão da pessoa. @param {import('./contratoConstrutor.js').Construtor} c @param {string} id */
  const carregar = async (c, id) => {
    const consulta = c.consulta && c.operacoes ? buscarOperacao(c.consulta.operacao) : null;
    if (!consulta || !chamarRota) throw erro('não dá para mudar uma definição gravada por aqui agora');
    const r = await chamarRota('GET', consulta.rota.url.replace(':id', id), { empresa_id: empresaId });
    let corpo = null;
    try {
      corpo = JSON.parse(r.body);
    } catch { /* resposta sem JSON: tratada como não achada */ }
    const registro = r.statusCode < 400 ? c.consulta?.achar(corpo, id) : null;
    if (!registro) throw erro(`não achei ${c.nome.toLowerCase()} com o id ${id} nesta fazenda; consulte antes e use o id que a consulta devolver`);
    return /** @type {any} */ (c).deRegistro(registro);
  };

  /** A última proposta deste tipo que ainda espera o Confirmar na conversa. @param {import('./contratoConstrutor.js').Construtor} c */
  const esperando = async (c) => {
    const ops = c.operacoes ? [c.operacoes.criar, c.operacoes.alterar] : [];
    const achada = cartoesPendentes(await carregarConversa(contexto.auth, empresaId), contexto.auth).filter((p) => ops.includes(p.operacao)).at(-1);
    if (!achada) throw erro('não há proposta esperando nesta conversa (ela vale 15 minutos); mande a lista inteira, ou o id se já foi gravada');
    const vale = lerVale(achada.vale, contexto.auth);
    const definicao = /** @type {any} */ (c).deCorpo(vale.corpo);
    return { vale: achada.vale, definicao, id: achada.operacao === c.operacoes?.alterar ? String(vale.url.split('/').at(-1)) : null };
  };

  const ferramentas = {
    vocabulario_construcao: async (/** @type {any} */ e) => {
      const c = /** @type {import('./contratoConstrutor.js').Construtor} */ (construtores.get(e.tipo));
      return {
        tipo: c.tipo,
        alteracoes: c.alteracoes,
        ...(await c.vocabulario({ contexto, empresaId, autorizacao: await aut() })),
        ...(c.operacoes ? {} : { observacao: 'Por enquanto dá para desenhar e mostrar a prévia; gravar ainda não está ligado. Diga isso à pessoa.' }),
      };
    },
    propor_construcao: async (/** @type {any} */ e) => {
      const c = /** @type {import('./contratoConstrutor.js').Construtor} */ (construtores.get(e.tipo));
      if (e.id && e.continuar) throw erro('mande id OU continuar, nunca os dois');
      if (!e.alteracoes.length) throw erro('mande ao menos uma alteração');
      const pendente = e.continuar === true ? await esperando(c) : null;
      const id = e.id ?? pendente?.id ?? null;
      const op = await exigirPermissao(c, Boolean(id));
      const gravada = id ? await carregar(c, id) : null;

      const devolver = (/** @type {import('./contratoConstrutor.js').Problema[]} */ problemas) => ({
        proposto: false,
        problemas: problemas.slice(0, MAX_PROBLEMAS),
        observacao: 'Nada foi mostrado à pessoa. Corrija e mande a lista inteira de novo; se a correção depender dela, pergunte.',
      });
      const r = c.aplicar(pendente?.definicao ?? gravada ?? c.vazia(), e.alteracoes);
      if (r.ok !== true) return devolver(r.problemas);
      const ctx = { contexto, empresaId, autorizacao: await aut() };
      const { problemas } = c.conferir(r.definicao, ctx);
      const barram = problemas.filter((p) => p.impede !== 'publicacao');
      if (barram.length) return devolver(barram);

      const resumo = c.resumir(r.definicao);
      const mudancas = gravada ? mudancasDoResumo(c.resumir(gravada), resumo) : null;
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

      const preparado = await lancamentos.preparar({ operacao: op.id, ...(id ? { id } : {}), corpo: /** @type {any} */ (c).corpo(r.definicao), resumo: e.resumo }, { linhas: caberNoCartao(mudancas ?? resumo, simulacao.linhas) });
      if (!preparado?.preparado) return { proposto: false, ...preparado };
      // O cartão novo toma o lugar do que foi ajustado: o antigo deixa de valer em qualquer aba.
      if (pendente) await revogarPendentesDaConversa(contexto.auth, empresaId, { motivo: 'substituido', vales: new Set([pendente.vale]), requestId: contexto.requestId });
      return { proposto: true, passo: preparado.passo, cartao: preparado.cartao, acao: preparado.acao, ...juntos, observacao: preparado.observacao };
    },
  };

  return {
    /** @param {string} nome */
    tem: (nome) => NOMES_CONSTRUTOR.includes(nome),
    /** @param {string} nome @param {unknown} entrada */
    executar: async (nome, entrada) => {
      const fn = ferramentas[/** @type {keyof typeof ferramentas} */ (nome)];
      return fn(validarEntrada(schemas.get(nome), entrada ?? {}, nome));
    },
  };
};
