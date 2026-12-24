/**
 * A PORTA de mentira: tudo o que o Studio pede a quem o hospeda, escrito para um sistema que não é o MAIKE. A sessão é uma
 * chave no cabeçalho, a permissão é um campo da pessoa, o recibo, o histórico e a numeração são tabelas de três colunas.
 *
 * O que está aqui também é a medida do que falta: `doStudio.mjs`, ao lado, é o pedaço que qualquer outro sistema teria de
 * reescrever e que não é dele, porque hoje só existe dentro da porta do MAIKE.
 */
import { createHash, randomUUID } from 'node:crypto';

import { ACOES_DO_CONSTRUTOR, ACOES_DO_MODULO, TIPOS_DO_STUDIO, criarCicloDeDefinicoes, textoEstavel } from '../../../compartilhado/makStudio/index.js';
import { resolverPeriodo } from '../../../compartilhado/plataforma/index.js';
import { TIPO_DE_DEFINICAO_AUTOMACAO } from '../../../compartilhado/plataforma/automacoes/index.js';
import { TIPO_DE_DEFINICAO_RELATORIO } from '../../../compartilhado/plataforma/relatorios/index.js';
import { catalogoVisivel } from '../../src/plataforma/catalogoDados/catalogoDados.js';
import { criarArmazemDoBanco } from '../../src/plataforma/studio/armazem.js';
import { CATALOGO_DE_MENTIRA } from './catalogo.mjs';
import { criarPartesDoStudio } from './doStudio.mjs';

const MOEDA = 'BRL';
const STATUS = Object.freeze({ invalido: 400, proibido: 403, nao_encontrado: 404, conflito: 409 });
const novoId = () => `d${randomUUID().replaceAll('-', '')}`;
const sha256 = (/** @type {string} */ t) => createHash('sha256').update(t, 'utf8').digest('hex');

/** O "não" do sistema de mentira. */
class Recusa extends Error {
  constructor(motivo, mensagem, campo, { especie = 'invalido', detalhes = {} } = {}) {
    super(mensagem);
    this.statusCode = STATUS[especie];
    this.details = { ...detalhes, motivo: motivo.toLowerCase(), ...(campo ? { field: campo } : {}) };
  }
}
const recusa = (/** @type {string} */ motivo, /** @type {string} */ mensagem, campo = null, o = {}) => new Recusa(motivo, mensagem, campo, o);
const partesNoFuso = (/** @type {string} */ fuso, instante = new Date()) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: fuso, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(instante)).map((x) => [x.type, x.value]));
  return { dia: `${p.year}-${p.month}-${p.day}`, hora: Number(p.hour) };
};

/** @param {{ banco: any, Prisma: any }} o `banco`: o cliente do banco DELE @returns {{ porta: any, portaDoStudio: any, autenticar: any }} */
export const criarPorta = ({ banco, Prisma }) => {
  /** O que a pessoa pode no Studio, relido do banco a cada pedido. */
  const lerAcesso = async (db, { usuarioId }) => {
    const u = await db.usuario.findUnique({ where: { id: usuarioId } });
    if (!u?.ativo) throw recusa('SEM_ACESSO', 'pessoa sem acesso', null, { especie: 'proibido' });
    return acessoDe(u, await db.empresa.findMany({ where: { cliente_id: u.cliente_id }, orderBy: { id: 'asc' } }));
  };
  const acessoDe = (u, empresas) => {
    const empresa = (/** @type {string} */ id) => empresas.find((e) => e.id === id);
    const noModulo = (/** @type {string} */ id) => u.permissoes?.[id] ?? {};
    return {
      clienteId: u.cliente_id, usuario: { id: u.id, rotulo: u.nome }, dono: u.dono,
      construtor: u.dono ? [...ACOES_DO_CONSTRUTOR] : [],
      podeNaEmpresa: (id) => Boolean(empresa(id)), fazendaPadrao: () => empresas[0]?.id ?? '', empresas: empresas.map((e) => e.id),
      acoesDoModulo: (id) => (u.dono ? [...ACOES_DO_MODULO] : noModulo(id).acoes ?? []),
      gruposDoModulo: (id) => (u.dono ? null : noModulo(id).grupos ?? {}),
      acoesDoCadastro: () => ['visualizar'],
      hoje: (id, instante) => partesNoFuso(empresa(id).fuso, instante).dia, fuso: (id) => empresa(id)?.fuso ?? null,
    };
  };
  /** A mesma pessoa, como a parte de dados (relatórios, automações e avisos) a conhece: aqui não há nenhuma tela além do Studio. */
  const lerPessoa = async (contexto, db = banco) => {
    const acesso = await lerAcesso(db, contexto);
    return { clienteId: acesso.clienteId, usuarioId: acesso.usuario.id, ativo: true, administrador: acesso.dono, acesso, permite: () => false, podeFazer: () => false, fatos: () => [], modulos: () => [] };
  };

  // ── Os cadastros dele ──
  const item = (l) => ({ id: l.id, rotulo: l.nome, ativo: l.ativo ?? true, dados: l.dados ?? {} });
  const cadastro = (tx, alvo) => (alvo === 'usuario' ? tx.usuario : tx.cadastro);
  const daqui = (cliente_id, alvo) => ({ cliente_id, ...(alvo === 'usuario' ? {} : { alvo }) });
  const lerCadastro = (tx, cliente_id) => async (alvo, id) => { const l = await cadastro(tx, alvo).findFirst({ where: { ...daqui(cliente_id, alvo), id } }); return l && item(l); };
  const listarCadastro = (tx, cliente_id) => async (alvo, _empresa, { busca = '', limite }) => {
    const l = await cadastro(tx, alvo).findMany({ where: { ...daqui(cliente_id, alvo), nome: { contains: busca, mode: 'insensitive' } }, orderBy: { nome: 'asc' }, take: limite + 1 });
    return { itens: l.slice(0, limite).map(item), completo: l.length <= limite };
  };

  /** Uma transação dele: recibo contra repetição, histórico e numeração. */
  const gravar = (contexto, fazer) => banco.$transaction(async (tx) => {
    const acesso = await lerAcesso(tx, contexto);
    const cliente_id = acesso.clienteId;
    return fazer({
      tx, acesso, lerCadastro: lerCadastro(tx, cliente_id), listarCadastro: listarCadastro(tx, cliente_id), temTabela: async () => true,
      acessosDaConta: async () => { const todas = await tx.usuario.findMany({ where: { cliente_id, ativo: true }, orderBy: { nome: 'asc' } }); return Promise.all(todas.map((u) => lerAcesso(tx, { usuarioId: u.id }))); },
      umaVezSo: async (tipo, operacao, conteudo, executar) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${cliente_id}|${tipo}|${operacao}`}))`;
        const marca = sha256(textoEstavel(conteudo));
        const antes = await tx.recibo.findUnique({ where: { cliente_id_tipo_operacao: { cliente_id, tipo, operacao } } });
        if (antes && antes.marca !== marca) throw recusa('OPERACAO_REPETIDA', 'este código já foi usado para outra coisa', null, { especie: 'conflito' });
        if (antes) return { repetido: true, resposta: antes.resposta };
        const resposta = await executar();
        await tx.recibo.create({ data: { cliente_id, tipo, operacao, marca, resposta } });
        return { repetido: false, resposta };
      },
      anotar: async ({ acao, entidade, id, antes, depois }) => { await tx.auditLog.create({ data: { cliente_id, usuario_id: acesso.usuario.id, acao, entidade, entidade_id: id, dados_anteriores: antes, dados_novos: depois } }); },
      proximoNumero: async (nome) => (await tx.$queryRaw`INSERT INTO "Contador" (cliente_id, nome, valor) VALUES (${cliente_id}, ${nome}, 1) ON CONFLICT (cliente_id, nome) DO UPDATE SET valor = "Contador".valor + 1 RETURNING valor`)[0].valor,
    });
  }, { timeout: 20_000 });

  /** Uma leitura que não grava, numa fotografia só. */
  const emLeitura = (pessoa, empresaId, ler) => banco.$transaction(async (tx) => {
    await tx.$executeRaw`SET TRANSACTION READ ONLY`;
    const { dia: hoje, hora } = partesNoFuso(pessoa.acesso.fuso(empresaId));
    return ler({ tx, clienteId: pessoa.clienteId, empresaId, hoje, hora, moeda: MOEDA });
  }, { isolationLevel: 'RepeatableRead', timeout: 20_000 });

  const partes = criarPartesDoStudio({ banco, Prisma, lerPessoa, gravar, emLeitura, resumo: (t) => sha256(t).slice(0, 32), moeda: MOEDA });
  const porta = Object.freeze({
    ...partes, recusa, emLeitura, pessoa: lerPessoa, ligado: () => true, periodo: resolverPeriodo, casasDaMoeda: () => 2, resumo: (t) => sha256(t).slice(0, 32),
    empresa: async (pessoa, id) => { if (!pessoa.acesso.podeNaEmpresa(id)) throw recusa('EMPRESA', 'a empresa não existe', null, { especie: 'nao_encontrado' }); return id; },
    explicar: (erro) => String(erro?.message ?? erro),
  });

  const exigir = (acao) => async (request) => { if (!(await lerAcesso(banco, request.contexto)).construtor.includes(acao)) throw recusa('SEM_PERMISSAO', 'só quem monta', null, { especie: 'proibido' }); };
  const portaDoStudio = Object.freeze({
    recusa, exigirLigado: async () => undefined, guardas: { ver: exigir('visualizar'), configurar: exigir('configurar'), publicar: exigir('publicar') },
    fontes: async (contexto, empresaId) => { const pessoa = await partes.pessoaComModulos(contexto, empresaId); return catalogoVisivel(partes.oQueExiste(pessoa).catalogo, pessoa.permite); },
    sistema: Object.freeze({
      catalogo: CATALOGO_DE_MENTIRA, ciclo: criarCicloDeDefinicoes([...TIPOS_DO_STUDIO, TIPO_DE_DEFINICAO_AUTOMACAO, TIPO_DE_DEFINICAO_RELATORIO]),
      agora: () => new Date().toISOString(), novoId,
      // O caderno de vendas existe e aceita: a integração do modelo é só simulada, mas não impede publicar para todos.
      efeitoLigado: () => true,
      transacao: (contexto, fazer) => gravar(contexto, async (g) => fazer({
        ...criarArmazemDoBanco(g, { novoId, sha256, sql: Prisma.sql, juntar: Prisma.join }),
        contexto: async () => ({ existe: { ...partes.existePara(await partes.pessoaComModulos(contexto, null, g.tx)), pessoas: (await g.acessosDaConta()).map((a) => a.usuario.id), relatorios: {} } }),
      }, g.acesso)),
    }),
  });
  return {
    porta, portaDoStudio,
    autenticar: async (request) => {
      const u = await banco.usuario.findUnique({ where: { chave: String(request.headers['x-chave'] ?? '') } });
      if (!u?.ativo) { const e = recusa('SEM_ENTRADA', 'entre de novo', null, { especie: 'proibido' }); e.statusCode = 401; throw e; }
      request.contexto = { usuarioId: u.id };
    },
  };
};
