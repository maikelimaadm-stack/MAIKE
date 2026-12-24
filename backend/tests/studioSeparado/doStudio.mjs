/**
 * O que NÃO é do sistema de mentira, e mesmo assim ele teve de escrever: ler os módulos criados como dados, dizer o que se pode
 * citar, andar com as automações, guardar e filtrar os avisos, achar os relatórios publicados. No MAIKE isto existe, só que
 * dentro de `backend/src/plataforma/porta/`, junto com o que é dele. Aqui está a versão mínima, só com o que a história usa.
 *
 * Quando um destes pedaços sair da porta do MAIKE para `backend/src/plataforma/`, ele some daqui.
 */
import { EVENTOS_DO_STUDIO, diaDoRegistro, fatosDoModulo, fonteDoModulo, leitorDasLinhas, podeVerCampo } from '../../../compartilhado/makStudio/index.js';
import { ENTIDADE_DO_REGISTRO, recebe } from '../../../compartilhado/makStudio/servico/index.js';
import { ehNumerico, lerGrandeza, unidadeEscrita } from '../../../compartilhado/plataforma/index.js';
import { nomeDaOpcao } from '../../../compartilhado/plataforma/opcoes.js';
import { TIPO_AUTOMACAO } from '../../../compartilhado/plataforma/automacoes/index.js';
import { TIPO_RELATORIO } from '../../../compartilhado/plataforma/relatorios/index.js';
import { unidadeDoValor } from '../../src/plataforma/automacoes/situacoes.js';
import { camposPermitidos, datasDaFonte } from '../../src/plataforma/catalogoDados/catalogoDados.js';

export const ORIGEM_FATOS = 'fatos';
const naoTem = (/** @type {string} */ oque) => () => { throw new Error(`o sistema de mentira não tem ${oque}`); };

/** @param {{ banco: any, Prisma: any, lerPessoa: any, gravar: any, emLeitura: any, resumo: (t: string) => string, moeda: string }} o */
export const criarPartesDoStudio = ({ banco, Prisma, lerPessoa, gravar, resumo, moeda }) => {
  // ── 1. Os módulos criados, como fonte de dados e de fatos (porta/leiturasStudio.js e porta/fontesDaPessoa.js) ──
  const publicadas = async (db, { acesso, clienteId }, tipo, empresaId, ambiente = 'real') => {
    const onde = empresaId ? [empresaId] : acesso.empresas;
    const vivas = (await db.definicao.findMany({ where: { cliente_id: clienteId, tipo, situacao: 'publicado' }, orderBy: [{ nome: 'asc' }, { id: 'asc' }] })).filter((d) => onde.some((e) => recebe(d, acesso, e, ambiente)));
    const lidas = await Promise.all(vivas.map((d) => db.definicaoVersao.findFirst({ where: { cliente_id: clienteId, definicao_id: d.id, numero: ambiente === 'teste' ? d.versao_teste : d.versao_real } })));
    return lidas.map((v) => ({ id: v.definicao_id, versao: v.numero, documento: v.documento, autor: v.criado_por }));
  };
  const fontes = async (db, pessoa, empresaId) => (await publicadas(db, pessoa, 'modulo', empresaId)).filter((m) => pessoa.acesso.acoesDoModulo(m.id).includes('visualizar')).map((m) => {
    const grupos = pessoa.acesso.gruposDoModulo(m.id);
    const fonte = fonteDoModulo(m, grupos, []);
    return {
      ...fonte, registro: fonte.id, por_registro: true, exportavel: pessoa.acesso.acoesDoModulo(m.id).includes('exportar'),
      no_registro: m.documento.campos.filter((c) => podeVerCampo(c, grupos)).map((c) => c.id),
      fatos: fatosDoModulo(m.id, m.documento, grupos).map((f) => ({ ...f, nome: `${fonte.nome}: ${f.nome}`, modulo: 'studio', registro: fonte.id, de: fonte.nome })),
      ler: async ({ tx, clienteId, empresaId: empresa, periodo, registros = null, campos = null }) => {
        const linhas = await tx.registroStudio.findMany({ where: { cliente_id: clienteId, empresa_id: empresa, definicao_id: m.id, ambiente: 'real', excluido_em: null, ...(registros ? { id: { in: registros } } : { situacao: { not: 'cancelado' } }) }, orderBy: { id: 'asc' } });
        const diaDe = (/** @type {string} */ instante) => pessoa.acesso.hoje(empresa, instante);
        const lerLinha = leitorDasLinhas(m.documento, grupos, diaDe, campos);
        return linhas.filter((r) => { const dia = periodo && diaDoRegistro(m.documento, r, periodo.campo ?? fonte.data, diaDe); return !periodo || (dia && dia <= periodo.ate && (!periodo.de || dia >= periodo.de)); })
          .map((r) => ({ _id: r.id, ...lerLinha({ ...r, criado_em: r.criado_em.toISOString(), alterado_em: r.alterado_em.toISOString() }) }));
      },
    };
  });
  const pessoaComModulos = async (contexto, empresaId, tx) => { const pessoa = await lerPessoa(contexto, tx); return { ...pessoa, fontesCriadas: await fontes(tx ?? banco, pessoa, empresaId) }; };
  const oQueExiste = (pessoa) => ({ catalogo: new Map((pessoa?.fontesCriadas ?? []).map((f) => [f.id, f])), indicadores: new Map() });

  // ── 2. O que se pode citar numa regra ou num relatório (porta/existePara.js) ──
  const existePara = (pessoa) => {
    const todas = [...oQueExiste(pessoa).catalogo.values()];
    const paraMostrar = ({ id, nome, tipo, casas, grandeza, unidade, unidade_de, opcoes, opcoes_da_pessoa, calculado, leitura, interno }) => ({ id, nome, tipo, casas, grandeza, unidade, unidade_de, opcoes, opcoes_da_pessoa, calculado, leitura, interno });
    return {
      fontes: Object.fromEntries(todas.map((f) => [f.id, { nome: f.nome, modulo: f.modulo, natureza: f.natureza, data: f.data ?? null, datas: datasDaFonte(f), periodo_livre: true, registro: f.registro, chave: f.chave, campos: camposPermitidos(f, pessoa.permite).map(paraMostrar) }])),
      fatos: Object.fromEntries(todas.flatMap((f) => f.fatos).map(({ tipo, ...f }) => [tipo, f])), indicadores: {}, operacoes: {},
    };
  };

  // ── 3. Escrever um valor no idioma de quem lê (porta/formatador.js) ──
  const criarFormatador = (fuso, qual = moeda) => (campo, valor, linha) => {
    if (ehNumerico(campo.tipo)) {
      const dinheiro = Boolean(lerGrandeza(campo.grandeza, campo.unidade).dinheiro);
      const numero = new Intl.NumberFormat('pt-BR', dinheiro ? { style: 'currency', currency: qual } : { maximumFractionDigits: Math.min(campo.casas ?? 0, 2) }).format(String(valor));
      return dinheiro ? numero : [numero, unidadeEscrita(unidadeDoValor(campo, linha))].filter(Boolean).join(' ');
    }
    if (campo.tipo === 'data') return String(valor).split('-').reverse().join('/');
    if (campo.tipo === 'instante') return new Date(valor).toLocaleString('pt-BR', { timeZone: fuso });
    return campo.tipo === 'opcao' ? nomeDaOpcao(valor, campo) : String(valor);
  };

  // ── 4. Os avisos, só para quem vê os dados de que falam (porta/avisos.js e porta/visibilidade.js) ──
  const oQueVe = (pessoa) => [...oQueExiste(pessoa).catalogo.values()].map((f) => ({ id: f.id, campos: [...camposPermitidos(f, pessoa.permite).map((c) => c.id), ...f.no_registro] }));
  const veOrigem = (visivel, { fonte, campos }) => visivel.some((f) => f.id === fonte && campos.every((c) => f.campos.includes(c)));
  const avisosDe = async ({ pessoa, empresaId, visivel }) => (await banco.avisoInterno.findMany({ where: { cliente_id: pessoa.clienteId, empresa_id: empresaId }, orderBy: { createdAt: 'desc' } }))
    .filter((a) => (!a.destinatarios.length || a.destinatarios.includes(pessoa.usuarioId)) && veOrigem(visivel, a));
  const avisos = {
    oQueVe, preferencias: async () => null, guardarPreferencias: naoTem('preferência de aviso'), marcar: naoTem('aviso lido'), cursorDe: naoTem('página de aviso'), horaDaFazenda: async () => 12,
    listar: async (p) => (await avisosDe(p)).slice(0, p.limite).map(({ createdAt, ...a }) => ({ ...a, criado_em: createdAt.toISOString(), novo: true })),
    contar: async (p) => ({ total: (await avisosDe(p)).length, criticos: 0 }), queVe: async (p, ids) => (await avisosDe(p)).map((a) => a.id).filter((id) => ids.includes(id)),
  };

  // ── 5. A rodada das automações (porta/agendador.js e porta/regrasPublicadas.js) ──
  const lerRegra = async (db, { cliente_id, definicao_id, definicao_versao }) => (await db.definicaoVersao.findFirst({ where: { cliente_id, definicao_id, numero: definicao_versao } })).documento;
  const ultimaDaTrilha = async (cliente_id) => String((await banco.auditLog.aggregate({ where: { cliente_id }, _max: { ordem: true } }))._max.ordem ?? 0);
  const PASSO = Object.fromEntries(Object.values(EVENTOS_DO_STUDIO).map((acao) => [acao, acao.slice(acao.lastIndexOf('.') + 1)]));
  const agendador = {
    agora: async () => new Date(),
    sincronizar: async () => {
      for (const d of await banco.definicao.findMany({ where: { tipo: TIPO_AUTOMACAO, situacao: 'publicado', versao_real: { not: null } }, include: { cliente: { include: { empresas: true } } } })) {
        const v = await banco.definicaoVersao.findFirst({ where: { cliente_id: d.cliente_id, definicao_id: d.id, numero: d.versao_real } });
        for (const e of d.cliente.empresas) {
          const dados = { nome: d.nome, definicao_versao: v.numero, criado_por: v.criado_por, eventos: v.documento.quando.fatos ?? [], gatilho: 'evento', acao: 'regra' };
          await banco.automacao.upsert({ where: { cliente_id_definicao_id_empresa_id: { cliente_id: d.cliente_id, definicao_id: d.id, empresa_id: e.id } }, create: { ...dados, cliente_id: d.cliente_id, empresa_id: e.id, definicao_id: d.id, ativo: false }, update: dados });
        }
      }
    },
    devidas: (_agora, limite) => banco.automacao.findMany({ where: { ativo: true }, take: limite, orderBy: { id: 'asc' } }),
    cursorDoFato: (fato) => fato.id,
    /** A trilha que a gravação deixou é a fila dos fatos: não há fato sem gravação, nem gravação sem fato. */
    fatosNovos: async (contexto, { empresaId, tipos, depois }) => {
      const pessoa = await lerPessoa(contexto);
      const linhas = await banco.auditLog.findMany({ where: { cliente_id: pessoa.clienteId, entidade: ENTIDADE_DO_REGISTRO, ordem: { gt: Number(depois ?? 0) } }, orderBy: { ordem: 'asc' } });
      const registros = new Map((await banco.registroStudio.findMany({ where: { cliente_id: pessoa.clienteId, empresa_id: empresaId, ambiente: 'real', id: { in: linhas.map((l) => l.entidade_id) } } })).map((r) => [r.id, r]));
      const fatos = linhas.flatMap((l) => { const r = registros.get(l.entidade_id); const tipo = r && `studio.${r.definicao_id}.${PASSO[l.acao]}`; return tipos.includes(tipo) ? [{ id: String(l.ordem), tipo, entidade_id: r.id, ocorrido_em: l.createdAt.toISOString() }] : []; });
      return { fatos, cursor: String(linhas.at(-1)?.ordem ?? depois) };
    },
    fatosRecentes: async (contexto, p) => ({ ...await agendador.fatosNovos(contexto, { ...p, depois: '0' }), cortado: false }),
    /** Aviso, histórico e andamento entram juntos, com a linha da regra travada. */
    comTrava: (regra, agora, _tempo, rodar) => banco.$transaction(async (tx) => {
      const [travada] = await tx.$queryRaw(Prisma.sql`SELECT id FROM "Automacao" WHERE id = ${regra.id} AND ativo FOR UPDATE SKIP LOCKED`);
      if (!travada) return null;
      const linha = await tx.automacao.findUnique({ where: { id: regra.id } });
      const daRegra = { cliente_id: linha.cliente_id, empresa_id: linha.empresa_id, automacao_id: linha.id };
      return rodar({
        linha, doc: await lerRegra(tx, linha), contexto: { usuarioId: linha.criado_por }, resumo,
        quemLe: async () => (quais) => quais, venceram: async () => new Set(), propor: naoTem('proposta'),
        avisar: async ({ chave, ...a }) => (await tx.avisoInterno.createMany({ skipDuplicates: true, data: [{ ...daRegra, modulo: a.modulo, titulo: a.titulo, texto: a.texto, chave: resumo(`${linha.id}|${chave}`), categoria: a.categoria, prioridade: a.prioridade, fonte: a.fonte, campos: a.campos, destinatarios: a.destinatarios, dados: a.dados ?? Prisma.DbNull, situacoes: a.situacoes, registro_tipo: a.registro_tipo, registro_id: a.registro_id }] })).count,
        avisosDesde: (desde) => tx.avisoInterno.count({ where: { ...daRegra, createdAt: { gte: desde } } }),
        resolver: async () => undefined, recomecar: async () => undefined, resolverDe: async () => undefined, encerrar: async () => undefined, encerrarDosRegistros: async () => undefined,
        anotar: async (e) => { await tx.automacaoExecucao.create({ data: { ...daRegra, versao: linha.definicao_versao, ...e } }); },
        andar: async (dados) => { await tx.automacao.update({ where: { id: linha.id }, data: { ...dados, ultima_em: agora, falhas: 0, ultimo_erro: null } }); },
      });
    }, { timeout: 20_000 }),
    anotarFalha: async (regra, { mensagem, falhas }) => { await banco.automacao.update({ where: { id: regra.id }, data: { falhas, ultimo_erro: mensagem.slice(0, 500) } }); },
  };
  const regras = {
    definicoes: naoTem('lista de automações'), listar: naoTem('lista de automações'), ligar: naoTem('ligar pela linha'), historico: naoTem('histórico de automação'),
    /** Fato antigo não dispara regra nova: ela começa do fim da trilha. */
    ligarPelaDefinicao: async (contexto, { definicaoId, empresaId, ativo }) => {
      await agendador.sincronizar();
      return gravar(contexto, async ({ tx, acesso }) => {
        const { count } = await tx.automacao.updateMany({ where: { cliente_id: acesso.clienteId, definicao_id: definicaoId, empresa_id: empresaId }, data: { ativo, cursor_eventos: await ultimaDaTrilha(acesso.clienteId) } });
        return { ativo: count === 1 && ativo };
      });
    },
  };

  // ── 6. Os relatórios publicados (porta/relatorios.js) ──
  const relatorios = {
    publicados: async (pessoa, empresaId, ambiente, id) => (await publicadas(banco, pessoa, TIPO_RELATORIO, empresaId, ambiente)).filter((r) => !id || r.id === id),
    montados: async () => [], poderes: () => ({ ver: false, montar: false, publicar: false }),
    salvos: { listar: async () => [], abrir: async () => null, guardar: naoTem('relatório guardado'), excluir: naoTem('relatório guardado') },
    anotarExportacao: (contexto, { id, ...depois }) => gravar(contexto, ({ anotar }) => anotar({ acao: 'relatorio.exportar', entidade: 'Relatorio', id, depois })),
  };

  return {
    ORIGEM_FATOS, origemDoIndicador: naoTem('indicador'), pessoaComModulos, oQueExiste, existePara, existeParaPublicar: async (pessoa) => existePara(pessoa),
    avisos, agendador, regras, relatorios, rodaNoDia: () => true, fazerZip: naoTem('planilha compactada'),
    propostas: { pagina: naoTem('proposta'), listar: naoTem('proposta'), confirmar: naoTem('proposta'), recusar: naoTem('proposta') },
    pessoasDaConta: async (pessoa) => banco.usuario.findMany({ where: { cliente_id: pessoa.clienteId, ativo: true }, select: { id: true, nome: true } }),
    formatador: async (f, qual) => criarFormatador('UTC', qual),
    regional: async (f, qual) => ({ locale: 'pt-BR', fuso: 'UTC', nome: (await f.tx.empresa.findUnique({ where: { id: f.empresaId } })).nome, formatar: criarFormatador('UTC', qual) }),
    quemNaoVe: async (_pessoa, empresaId, ids, origem) => {
      const quais = [];
      for (const id of ids) { const p = await pessoaComModulos({ usuarioId: id }, empresaId); if (!veOrigem(oQueVe(p), origem)) quais.push({ id, nome: p.acesso.usuario.rotulo }); }
      return quais;
    },
  };
};
