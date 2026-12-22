/**
 * Automação — a rodada: as regras publicadas e ligadas, cada uma na sua transação, com a permissão de quem publicou,
 * relida na hora. Ela só grava avisos e propostas; lançamento nenhum nasce daqui.
 *
 *  - Uma regra roda num lugar só por vez (trava na linha dela) e o andamento é gravado junto com os avisos: ou os dois, ou nenhum.
 *  - Não repete: a situação que já valia na rodada anterior não avisa de novo enquanto durar; quando acaba, o aviso fica
 *    resolvido sozinho. Com `todo_dia`, lembra uma vez por dia.
 *  - Não enche: há teto de avisos por dia e de situações ao mesmo tempo.
 *  - Não insiste: erro espera cada vez mais e, depois do limite, a regra é desligada, com aviso a quem a publicou.
 *  - Não entra em círculo: aviso e proposta não são fatos, e a proposta só vira lançamento com uma pessoa.
 */
import { ErroPlataforma } from '../../../../compartilhado/plataforma/index.js';
import { SEPARADOS_POR_RODADA, camposDaFonteUsados, camposDaRegra, escrever, montarAvisos, oQueMudou, preencher } from '../../../../compartilhado/plataforma/automacoes/index.js';
import { exigirQueValha, lerSituacoes } from './situacoes.js';

export const AVISOS_POR_DIA = 50;
export const FALHAS_ATE_PARAR = 8;
/** Minutos de espera depois da enésima falha seguida: 5, 10, 20… até 6 horas. @param {number} falhas */
export const esperaDepoisDaFalha = (falhas) => Math.min(5 * 2 ** Math.max(0, falhas - 1), 360);
const DIAS_DA_PROPOSTA = 7;
const DIA_MS = 86_400_000;

/** @param {any} porta @param {any} regra @param {Date} agora */
const rodarUma = (porta, regra, agora) => porta.agendador.comTrava(regra, agora, async (/** @type {any} */ g) => {
  const inicio = Date.now();
  const { linha, doc, contexto } = g;
  const pessoa = await porta.pessoa(contexto);
  if (!pessoa.ativo) throw new ErroPlataforma('REGRA_NAO_VALE', 'quem publicou a automação está inativo');
  const existe = porta.existePara(pessoa);
  exigirQueValha(doc, existe);

  /** @type {any[]} */
  let fatos = [];
  let cursor = linha.cursor_eventos;
  if (doc.quando.tipo === 'fato') {
    ({ fatos, cursor } = await porta.agendador.fatosNovos(contexto, { empresaId: linha.empresa_id, depois: cursor, tipos: doc.quando.fatos }));
    if (!fatos.length) { await g.andar({ cursor_eventos: cursor }); return { nada: true, avisos: 0, propostas: 0 }; }
  }
  const { situacoes: achadas, dia, formatar } = await porta.emLeitura(pessoa, linha.empresa_id, async (/** @type {any} */ f) => {
    const r = await lerSituacoes({ doc, existe, porta, pessoa, f, fatos });
    return { ...r, dia: f.hoje, formatar: await porta.formatador(f, r.moeda) };
  });

  // O que é novo. Do fato, tudo é novo (o cursor não volta); dos dados, só o que não estava valendo.
  const doFato = !doc.olhar || doc.olhar.so_do_fato === true;
  const marca = (/** @type {any} */ s) => g.resumo(doc.repetir === 'todo_dia' ? `${dia}|${s.chave}` : s.chave);
  const mudou = oQueMudou(achadas.map((s) => ({ ...s, chave: marca(s) })), doFato ? [] : linha.situacoes);
  const novas = achadas.filter((s) => mudou.novas.some((n) => n.chave === marca(s)));
  if (!doFato) await g.resolver(achadas.map((s) => g.resumo(s.chave)));

  const campos = camposDaRegra(doc, existe);
  const deOnde = {
    modulo: existe.fontes[doc.olhar?.fonte]?.modulo ?? existe.indicadores[doc.olhar?.indicador]?.modulo ?? existe.fatos[doc.quando.fatos?.[0]]?.modulo,
    fonte: doc.olhar ? doc.olhar.fonte ?? `indicador:${doc.olhar.indicador}` : null,
  };
  let avisos = 0;
  let propostas = 0;
  const jaHoje = novas.length ? await g.avisosDesde(new Date(agora.getTime() - DIA_MS)) : 0;
  const avisar = async (/** @type {any} */ a) => {
    if (jaHoje + avisos >= AVISOS_POR_DIA) {
      await g.avisar({ ...deOnde, campos: a.campos, titulo: linha.nome, texto: `Passou de ${AVISOS_POR_DIA} avisos em um dia. Os próximos de hoje não aparecem; aperte a condição ou junte num aviso só.`, categoria: 'sistema', prioridade: 'normal', destinatarios: [linha.criado_por], situacoes: [], dados: null, chave: `limite|${dia}` });
      return;
    }
    avisos += await g.avisar({ ...deOnde, ...a });
  };
  for (const acao of novas.length ? doc.entao : []) {
    const usados = camposDaFonteUsados(doc, existe, acao);
    if (acao.tipo === 'avisar') {
      const { quem, pessoas = [] } = acao.para;
      for (const a of montarAvisos(acao, novas, { campos, formatar })) {
        await avisar({
          ...a, situacoes: doFato ? [] : a.situacoes.map(g.resumo), campos: usados, destinatarios: quem === 'eu' ? [linha.criado_por] : quem === 'pessoas' ? pessoas : [],
          registro_tipo: a.registro_id ? existe.fontes[doc.olhar.fonte]?.registro ?? null : null, chave: `${acao.id}|${agora.toISOString()}|${a.situacoes.join('|')}`,
        });
      }
      continue;
    }
    const lista = novas.slice(0, SEPARADOS_POR_RODADA);
    for (const s of lista) {
      propostas += await g.propor({
        operacao: acao.operacao, titulo: escrever(acao.titulo, s.valores, campos, formatar), corpo: preencher(acao.corpo, s, { campos, formatar, hoje: dia }),
        vence_em: new Date(agora.getTime() + DIAS_DA_PROPOSTA * DIA_MS), chave: `${acao.id}|${agora.toISOString()}|${s.chave}`, pessoa,
      });
    }
    await avisar({
      titulo: lista.length === 1 ? escrever(acao.titulo, lista[0].valores, campos, formatar) : linha.nome, campos: usados, destinatarios: [], dados: null, registro_tipo: 'PropostaAutomacao', registro_id: null,
      texto: `${lista.length === 1 ? 'Um lançamento pronto' : `${lista.length} lançamentos prontos`} para você conferir e confirmar.${novas.length > lista.length ? ` Faltaram ${novas.length - lista.length}, acima do limite por vez.` : ''}`,
      categoria: 'aprovacao', prioridade: 'alta', situacoes: doFato ? [] : novas.map((s) => g.resumo(s.chave)), chave: `${acao.id}|${agora.toISOString()}`,
    });
  }
  await g.andar({ cursor_eventos: cursor, situacoes: doFato ? [] : mudou.agora });
  if (avisos || propostas || linha.falhas) await g.anotar({ resultado: avisos || propostas ? 'AGIU' : 'VOLTOU', fatos: fatos.length, encontradas: achadas.length, avisos, propostas, duracao_ms: Date.now() - inicio });
  return { nada: !avisos && !propostas, avisos, propostas };
});

/**
 * Uma passada do agendador.
 * @param {any} porta @param {{ limite?: number, tempo_ms?: number }} [o]
 */
export const rodarRegras = async (porta, { limite = 50, tempo_ms = 30_000 } = {}) => {
  const prazo = Date.now() + tempo_ms;
  const total = { rodadas: 0, avisos: 0, propostas: 0, erros: 0, puladas: 0, paradas: 0 };
  await porta.agendador.sincronizar();
  const agora = await porta.agendador.agora();
  for (const regra of await porta.agendador.devidas(agora, limite)) {
    if (Date.now() > prazo) break;
    try {
      const r = await rodarUma(porta, regra, agora);
      if (!r) { total.puladas += 1; continue; }
      total.rodadas += 1;
      total.avisos += r.avisos;
      total.propostas += r.propostas;
    } catch (erro) {
      total.erros += 1;
      const falhas = regra.falhas + 1;
      const parar = falhas >= FALHAS_ATE_PARAR;
      if (parar) total.paradas += 1;
      // A rodada voltou inteira; a falha é gravada à parte, para a próxima não tentar logo em seguida.
      await porta.agendador.anotarFalha(regra, { mensagem: String(/** @type {any} */ (erro)?.message ?? erro), falhas, parar, proxima: new Date(agora.getTime() + esperaDepoisDaFalha(falhas) * 60_000) }).catch(() => undefined);
    }
  }
  return total;
};
