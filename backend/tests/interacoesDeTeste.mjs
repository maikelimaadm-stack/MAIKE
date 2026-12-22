/**
 * Apoio dos testes das interações: um módulo que NÃO existe no MAIKE (irrigação), um hospedeiro em memória e uma conversa
 * de mentira no lugar da IA. O módulo é declarado aqui e em mais lugar nenhum: é a prova de que motor e canais o descobrem.
 */
import { chaveDoTexto } from '../../compartilhado/plataforma/importador/celulas.js';
import { criarMotor, descobrir, maisProvaveis } from '../../compartilhado/interacoes/index.js';

export const SCHEMAS = {
  'irrigacao.registrar': {
    type: 'object', additionalProperties: false, required: ['empresa_id', 'operation_id', 'pivo_id', 'horas'],
    properties: { empresa_id: { type: 'string' }, operation_id: { type: 'string' }, pivo_id: { type: 'string', maxLength: 64 }, horas: { type: 'string', maxLength: 20 }, data: { type: 'string', format: 'date' }, turno: { enum: ['dia', 'noite', null], type: ['string', 'null'] } },
  },
  'irrigacao.excluir': { type: 'object', required: ['operation_id'], properties: { operation_id: { type: 'string' } } },
};
export const IRRIGACAO = {
  id: 'irrigacao', nome: 'Irrigação', versao: 1, descricao: 'Horas de irrigação por pivô.', dados: [], eventos: [],
  operacoes: [
    { id: 'irrigacao.consultar', tipo: 'leitura', descricao: 'Lista as irrigações.', recibo: null },
    { id: 'irrigacao.registrar', tipo: 'confirmacao', descricao: 'Registra horas de irrigação.', recibo: { campo: 'operation_id', tipo_operacao: 'irrigacao_registrar' } },
    { id: 'irrigacao.excluir', tipo: 'exclusao', descricao: 'Exclui uma irrigação.', recibo: { campo: 'operation_id', tipo_operacao: 'irrigacao_excluir' } },
  ],
  conversa: {
    nomes: { 'pt-BR': 'Irrigação', en: 'Irrigation' }, sinonimos: { 'pt-BR': ['pivô', 'irrigar'], en: ['pivot'] },
    operacoes: {
      'irrigacao.registrar': {
        nomes: { 'pt-BR': 'Registrar irrigação', en: 'Log irrigation' },
        campos: {
          pivo_id: { nomes: { 'pt-BR': 'Pivô', en: 'Pivot' }, tipo: 'registro', cadastro: 'pivo' },
          horas: { nomes: { 'pt-BR': 'Horas', en: 'Hours' }, tipo: 'decimal', grandeza: 'tempo', unidade: 'h' },
        },
        documentos: [{ tipo: 'painel_do_pivo', formas: ['imagem'], campos: ['horas'] }],
      },
    },
  },
};
export const schemaDe = (op) => SCHEMAS[op.id] ?? null;

/** Faz as vezes da IA: acha a operação pelo catálogo e os valores pelos campos que o catálogo descreve. Não cita irrigação. */
const conversaDeMentira = async ({ mensagem, capacidades, pendente }) => {
  if (mensagem.midia) return { texto: `Recebi ${mensagem.midia.mime}.` };
  const alvo = pendente ? capacidades.find((c) => c.operacao === pendente.operacao) : maisProvaveis(mensagem.texto ?? '', capacidades.filter((c) => c.grava))[0];
  if (!alvo) return { texto: 'Não entendi.' };
  const corpo = { ...(pendente?.corpo ?? {}) };
  for (const c of alvo.campos) {
    const dito = chaveDoTexto(mensagem.texto);
    const nome = chaveDoTexto(c.nome);
    const m = c.tipo === 'registro' ? new RegExp(`${nome} (\\d+)`).exec(dito) : c.tipo === 'decimal' ? new RegExp(`(\\d+) ${nome}`).exec(dito) : null;
    if (m) corpo[c.id] = c.tipo === 'registro' ? `${c.cadastro}-${m[1]}` : m[1];
  }
  return { proposta: { operacao: alvo.operacao, corpo, linhas: alvo.campos.filter((c) => corpo[c.id]).map((c) => `${c.nome}: ${corpo[c.id]}${c.unidade ? ` ${c.unidade}` : ''}`) } };
};

/** @param {{ modulos?: any[], permitida?: (op: any) => boolean, conversar?: any, executar?: any, idioma?: string, textos?: any }} [o] */
export const montarHospedeiro = (o = {}) => {
  const estado = {
    agora: '2026-12-22T12:00:00.000Z', modulos: o.modulos ?? [IRRIGACAO], permitida: o.permitida ?? (() => true), recebidas: new Set(), propostas: new Map(), gravados: [], respostas: [], falhas: [],
    vinculos: [{ id: 'v1', chaves: ['usuario:BR.simulado1'], pessoa: 'ana', empresa: 'f1', ativo: true }], codigos: new Map(), empresas: [{ id: 'f1', nome: 'Fazenda Sol' }, { id: 'f2', nome: 'Fazenda Lua' }],
  };
  const vinculo = (id) => estado.vinculos.find((v) => v.id === id);
  const abertas = (pessoa, canal) => [...estado.propostas.values()].filter((p) => p.pessoa === pessoa && p.canal === canal && ['aberta', 'corrigindo'].includes(p.estado));
  const motor = criarMotor({
    agora: () => estado.agora,
    registrar: async (m) => (estado.recebidas.has(m.id) ? false : Boolean(estado.recebidas.add(m.id))),
    acharVinculo: async (_canal, _conta, remetente) => estado.vinculos.find((v) => v.chaves.some((c) => remetente.includes(c))) ?? null,
    tentarVincular: async (m) => {
      if (!/^\d{8}$/.test(m.texto)) return 'nao_e_codigo';
      const pessoa = estado.codigos.get(m.texto);
      if (!pessoa) return 'recusado';
      estado.codigos.delete(m.texto);
      estado.vinculos.push({ id: `v${estado.vinculos.length + 1}`, chaves: [...m.remetente], pessoa, empresa: null, ativo: true });
      return 'feito';
    },
    lerAcesso: async (id) => { const v = vinculo(id); return v?.ativo ? { pessoa: v.pessoa, empresa: v.empresa, empresas: estado.empresas, idioma: o.idioma ?? 'pt-BR', textos: o.textos } : null; },
    trocarEmpresa: async (id, empresa) => { const v = vinculo(id); for (const p of abertas(v.pessoa, 'whatsapp')) p.estado = 'substituida'; v.empresa = empresa; },
    capacidades: async (a) => descobrir({ modulos: estado.modulos, schemaDe, permitida: estado.permitida, idioma: a.idioma }),
    conversar: o.conversar ?? conversaDeMentira,
    guardarProposta: async (p) => {
      for (const velha of abertas(p.pessoa, p.canal)) velha.estado = 'substituida';
      const nova = { ...p, id: `proposta-${estado.propostas.size + 1}`, versao: 1, estado: 'aberta' };
      estado.propostas.set(nova.id, nova);
      return { ...nova };
    },
    lerProposta: async (id) => (estado.propostas.has(id) ? { ...estado.propostas.get(id) } : null),
    propostaPendente: async (pessoa, canal) => { const p = abertas(pessoa, canal)[0]; return p ? { ...p } : null; },
    mudarEstado: async (p, novo) => { const atual = estado.propostas.get(p.id); if (atual.estado !== p.estado) return false; atual.estado = novo; return true; },
    executar: o.executar ?? (async (p, a) => { estado.gravados.push({ operacao: p.operacao, corpo: p.corpo, pessoa: a.pessoa, empresa: a.empresa }); return { situacao: 'feita' }; }),
    responder: async (m, r) => { estado.respostas.push({ para: m.id, ...r }); },
    anotarFalha: async (m, e) => { estado.falhas.push(String(e?.message ?? e)); },
  });
  return { estado, motor, ultima: () => estado.respostas.at(-1) };
};
