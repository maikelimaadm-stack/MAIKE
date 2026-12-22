/**
 * D-PROD-758 — os avisos do sistema também pelo canal. Não há outro motor: quem decide que há um aviso são as automações e a
 * central de avisos; aqui só se entrega, a quem pediu, o que a central mostraria a essa pessoa agora.
 *
 *  - pediu: o vínculo nasce sem avisos; a pessoa liga (todos ou só os críticos) e desliga com uma mensagem;
 *  - pode ver: a permissão, a categoria desligada e o que já foi lido são os da central, relidos na hora;
 *  - hora: no silêncio da pessoa nada sai, nem o crítico; quando acaba, vai o que ainda está sem ler;
 *  - enxurrada: os avisos vão juntos numa mensagem, com espaço entre uma e outra e um teto por dia;
 *  - 24 horas: depois disso sem conversa, a Meta só aceita modelo aprovado. Sem modelo configurado, nada sai.
 *
 * O aviso nunca sai da central por causa daqui: com o canal parado ou recusado, ele continua sem ler no sistema.
 */
import { randomUUID } from 'node:crypto';

import { getPrismaClient } from '../../database/prismaClient.js';
import { construirAuthContext } from '../../shared/auth/authContext.js';
import { ORIGENS } from '../../shared/request/origemDaRequisicao.js';
import { avisosNovosDaPessoa } from '../../plataforma/porta/index.js';
import { dizer } from '../../../../compartilhado/interacoes/textos.js';
import { emPartes, montarEnvios, montarModelo } from '../../../../compartilhado/interacoes/canais/whatsapp.js';
import { CANAL, configDoCanal } from './canaisConfig.js';
import { JANELA_MS } from './canalFila.js';
import { lerPessoa } from './vinculoService.js';

export const ESCOLHAS_DE_AVISO = Object.freeze(['nenhum', 'criticos', 'todos']);
const MINUTO = 60_000;
const DIA = 86_400_000;
/** Aviso mais velho que isto já não é novidade: fica só na central. */
const VALE_POR_MS = DIA;
/** Entre uma mensagem de avisos e outra; o crítico não espera. */
export const ESPACO_MS = 30 * MINUTO;
export const MENSAGENS_POR_DIA = 6;
const AVISOS_NA_MENSAGEM = 5;
const LETRAS_DO_AVISO = 300;
const PESO = Object.freeze(/** @type {Record<string, number>} */ ({ critica: 0, alta: 1, normal: 2, baixa: 3 }));

const curto = (/** @type {string} */ t) => { const s = t.replace(/\s+/g, ' ').trim(); return s.length <= LETRAS_DO_AVISO ? s : `${emPartes(s, LETRAS_DO_AVISO - 1)[0]}…`; };
/** @param {readonly any[]} avisos @param {boolean} variasEmpresas */
const escrever = (avisos, variasEmpresas) => {
  const linhas = avisos.slice(0, AVISOS_NA_MENSAGEM).map((a) => `• *${curto(a.titulo).replace(/\*/g, '')}*${variasEmpresas ? ` (${a.empresa})` : ''}: ${curto(a.texto)}`);
  const resto = avisos.length - linhas.length;
  return [dizer({}, 'avisos_titulo'), ...linhas, ...(resto > 0 ? [dizer({}, 'avisos_mais', { quantos: String(resto) })] : []), dizer({}, 'avisos_como_parar')].join('\n\n');
};

/** O que há para dizer a esta pessoa agora. @param {any} v @param {Date} agora @param {string} requestId */
const oQueDizer = async (v, agora, requestId) => {
  const prisma = getPrismaClient();
  const dela = { cliente_id: v.cliente_id, vinculo_id: v.id };
  const enviados = await prisma.envioCanal.findMany({ where: { ...dela, createdAt: { gt: new Date(agora.getTime() - VALE_POR_MS - DIA) }, NOT: { avisos: { isEmpty: true } } }, select: { avisos: true, createdAt: true }, orderBy: { createdAt: 'desc' } });
  if (enviados.filter((e) => e.createdAt.getTime() > agora.getTime() - DIA).length >= MENSAGENS_POR_DIA) return null;
  const pessoa = await lerPessoa(v);
  if (!pessoa) return null;
  const contexto = { requestId, origem: ORIGENS.WHATSAPP, auth: construirAuthContext({ cliente_id: v.cliente_id, usuario_id: v.usuario_id, login: pessoa.login }) };
  const ja = new Set(enviados.flatMap((e) => e.avisos));
  const desde = Math.max(agora.getTime() - VALE_POR_MS, v.avisos_desde?.getTime() ?? agora.getTime());
  const avisos = [];
  for (const e of pessoa.empresas) {
    const { itens, em_silencio } = await avisosNovosDaPessoa(contexto, e.id);
    if (!em_silencio) avisos.push(...itens.filter((a) => Date.parse(a.criado_em) >= desde && !ja.has(a.id) && (v.avisos === 'todos' || a.prioridade === 'critica')).map((a) => ({ ...a, empresa: e.nome })));
  }
  if (!avisos.length) return null;
  avisos.sort((a, b) => (PESO[a.prioridade] ?? 2) - (PESO[b.prioridade] ?? 2) || a.criado_em.localeCompare(b.criado_em));
  if (avisos[0].prioridade !== 'critica' && enviados[0] && enviados[0].createdAt.getTime() > agora.getTime() - ESPACO_MS) return null;
  // A mensagem do código que ligou o número também abre a conversa, e ela não fica guardada.
  const aberta = new Date(agora.getTime() - JANELA_MS);
  const falou = v.createdAt > aberta || await prisma.mensagemCanal.findFirst({ where: { ...dela, enviada_em: { gt: aberta } }, select: { id: true } });
  return { avisos, variasEmpresas: pessoa.empresas.length > 1, conversaAberta: Boolean(falou) };
};

/**
 * Uma passada: põe na saída os avisos de cada pessoa que pediu. Quem manda é `enviarPendentes`, com as mesmas regras de não
 * repetir. Uma pessoa com problema não segura as outras.
 * @param {{ agora?: Date, prazoMs?: number, log?: any }} [o]
 */
export const prepararAvisos = async ({ agora = new Date(), prazoMs = 10_000, log } = {}) => {
  const config = configDoCanal();
  const feito = { preparados: 0, sem_modelo: 0, falhas: 0 };
  if (!config) return feito;
  const prisma = getPrismaClient();
  const inicio = Date.now();
  const requestId = randomUUID();
  // Quem foi olhado há mais tempo vem primeiro: se o prazo acabar, a próxima passada continua dali.
  // gate-tenancy-ok: passada do agendador, por todos os clientes; cada pessoa só recebe o que é dela.
  const vinculos = await prisma.vinculoCanal.findMany({ where: { canal: CANAL, conta: config.conta, revogado_em: null, avisos: { in: ['criticos', 'todos'] } }, orderBy: [{ avisos_olhado_em: { sort: 'asc', nulls: 'first' } }, { id: 'asc' }], take: 500 });
  for (const v of vinculos) {
    if (Date.now() - inicio > prazoMs) break;
    const { id, cliente_id } = v;
    try {
      await prisma.vinculoCanal.updateMany({ where: { id, cliente_id }, data: { avisos_olhado_em: agora } });
      const dizerAgora = await oQueDizer(v, agora, requestId);
      if (!dizerAgora) continue;
      const { avisos, variasEmpresas, conversaAberta } = dizerAgora;
      if (!conversaAberta && !config.modeloDeAviso) { feito.sem_modelo += 1; continue; }
      const para = { usuario: v.usuario_canal, telefone: v.telefone };
      const corpos = conversaAberta || !config.modeloDeAviso ? montarEnvios({ texto: escrever(avisos, variasEmpresas) }, para) : [montarModelo({ ...config.modeloDeAviso, valores: [String(avisos.length), curto(avisos[0].titulo)] }, para)];
      // Todos os avisos ficam anotados, também os que couberam só no "e mais": eles estão na central.
      const ids = avisos.map((a) => a.id);
      const foi = await prisma.$transaction(async (tx) => {
        // Duas passadas juntas, ou a pessoa que parou neste instante: com a linha travada, confere de novo antes de gravar.
        const [ainda] = /** @type {any[]} */ (await tx.$queryRaw`SELECT "id" FROM "VinculoCanal" WHERE "cliente_id" = ${cliente_id} AND "id" = ${id} AND "revogado_em" IS NULL AND "avisos" = ${v.avisos} FOR UPDATE`);
        if (!ainda || (await tx.envioCanal.count({ where: { cliente_id, vinculo_id: id, avisos: { hasSome: ids } } }))) return false;
        await tx.envioCanal.createMany({ data: corpos.map((corpo, ordem) => ({ cliente_id, empresa_id: v.empresa_id, vinculo_id: id, canal: CANAL, modo: config.modo, ordem, avisos: ordem ? [] : ids, createdAt: agora, corpo: /** @type {any} */ (corpo) })) });
        return true;
      });
      if (foi) feito.preparados += 1;
    } catch (err) {
      feito.falhas += 1;
      log?.warn({ err, vinculo_id: id }, 'whatsapp: avisos de uma pessoa não foram preparados');
    }
  }
  return feito;
};
