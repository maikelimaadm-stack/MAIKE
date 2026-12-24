/**
 * Automação — a rodada: as regras publicadas e ligadas, cada uma na sua transação, com a permissão de quem publicou,
 * relida na hora. Ela só grava avisos e propostas; lançamento nenhum nasce daqui.
 *
 *  - Uma regra roda num lugar só por vez (trava na linha dela) e o andamento é gravado junto com os avisos: ou os dois, ou nenhum.
 *  - Não repete: a situação que uma ação já atendeu não volta enquanto durar; quando acaba, o aviso fica resolvido e a
 *    proposta que ninguém decidiu é encerrada. Com `todo_dia`, o aviso lembra uma vez por dia; a proposta, não.
 *  - Não enche: há teto de avisos por dia e de propostas por vez. O que passa do teto não se perde: fica sem marcar (ou com o
 *    cursor parado, quando a regra é de fato) e sai na próxima. Aviso crítico não tem teto.
 *  - Não insiste: erro espera cada vez mais e, depois do limite, a regra é desligada, com aviso a quem a publicou e aos
 *    administradores.
 *  - Não entra em círculo: aviso e proposta não são fatos, e a proposta só vira lançamento com uma pessoa.
 */
import { ErroPlataforma, somarDias } from '../../../../compartilhado/plataforma/index.js';
import { SEPARADOS_POR_RODADA, camposDaFonteUsados, camposDaRegra, escrever, montarAvisos, oQueFalta, preencherCorpo } from '../../../../compartilhado/plataforma/automacoes/index.js';
import { LIMITE_DE_SITUACOES, exigirQueValha, lerSituacoes, origemDaRegra } from './situacoes.js';

export const AVISOS_POR_DIA = 50;
export const FALHAS_ATE_PARAR = 8;
/** O tempo de uma regra. Só começa outra se couber inteira no que resta da passada. */
export const TEMPO_DA_REGRA_MS = 10_000;
/** Minutos de espera depois da enésima falha seguida: 5, 10, 20… até 6 horas. @param {number} falhas */
export const esperaDepoisDaFalha = (falhas) => Math.min(5 * 2 ** Math.max(0, falhas - 1), 360);
const DIAS_DA_PROPOSTA = 7;
const DIA_MS = 86_400_000;

/**
 * O dia que esta rodada atende: a regra das 23h que falhou e só conseguiu depois da meia-noite ainda é a de ontem, e a do dia 31 que só
 * saiu no dia 1 fecha o mês que acabou, e não o que começa. @param {any} quando @param {{ hoje: string, hora: number }} f @param {(quando: any, dia: string) => boolean} [roda]
 */
export const diaDaRodada = (quando, { hoje, hora }, roda = () => true) => {
  if (quando.tipo !== 'horario') return hoje;
  let dia = hora < quando.hora ? somarDias(hoje, -1) : hoje;
  for (let n = 0; n < 31 && !roda(quando, dia); n += 1) dia = somarDias(dia, -1);
  return dia;
};

/**
 * Regra de fato com situações demais para uma vez: fica só com os primeiros fatos que cabem; os outros são da próxima.
 * @param {any[]} fatos @param {any} leitura @param {number} limite
 */
const queCabem = (fatos, leitura, limite) => {
  let lote = fatos;
  let situacoes = leitura.situacoes;
  while (situacoes.length > limite && lote.length > 1) {
    lote = lote.slice(0, Math.ceil(lote.length / 2));
    situacoes = leitura.dosFatos(lote);
  }
  return { lote, situacoes };
};

/**
 * A proposta que venceu sem ninguém ver não é uma resposta: se a situação continua, ela volta (D-PROD-856). A recusada é.
 * @param {any} g @param {any} doc @param {any[]} achadas @param {Record<string, any>} antes @param {(acao: any, s: any) => string} origemDe
 */
const semAsQueVenceram = async (g, doc, achadas, antes, origemDe) => {
  const pares = doc.entao.filter((/** @type {any} */ a) => a.tipo === 'propor').flatMap((/** @type {any} */ a) => achadas.filter((s) => antes[s.marca]?.[a.id]).map((s) => ({ acao: a.id, marca: s.marca, origem: origemDe(a, s) })));
  const venceram = pares.length ? await g.venceram(pares.map((/** @type {any} */ p) => p.origem)) : new Set();
  if (!venceram.size) return antes;
  const novo = { ...antes };
  for (const p of pares) if (venceram.has(p.origem)) { novo[p.marca] = Object.fromEntries(Object.entries(novo[p.marca]).filter(([acao]) => acao !== p.acao)); }
  return novo;
};

/** Os acontecimentos que desfazem os da regra, no mesmo registro. @param {Record<string, any>} todos @param {string[]} daRegra */
const queDesfazem = (todos, daRegra) => {
  const registros = new Set(daRegra.map((f) => todos[f]?.registro));
  return Object.keys(todos).filter((f) => todos[f].desfaz && registros.has(todos[f].registro) && !daRegra.includes(f));
};

/** @param {any} porta @param {any} regra @param {Date} agora */
const rodarUma = (porta, regra, agora) => porta.agendador.comTrava(regra, agora, TEMPO_DA_REGRA_MS, async (/** @type {any} */ g) => {
  const inicio = Date.now();
  const { linha, doc, contexto } = g;
  const pessoa = await porta.pessoaComModulos(contexto, linha.empresa_id);
  if (!pessoa.ativo) throw new ErroPlataforma('REGRA_NAO_VALE', 'quem publicou a automação está inativo');
  const existe = porta.existePara(pessoa);
  exigirQueValha(doc, existe);

  // Do fato, tudo é novo (o cursor não volta); dos dados, só o que cada ação ainda não atendeu.
  const doFato = !doc.olhar || doc.olhar.so_do_fato === true;
  // Quem saiu da conta não lê aviso. Se não sobra quem leia dos escolhidos, vai para quem publicou e para os administradores.
  const escolhidas = doc.entao.flatMap((/** @type {any} */ a) => (a.tipo === 'avisar' && a.para.quem === 'pessoas' ? a.para.pessoas ?? [] : []));
  const quemLe = escolhidas.length ? await g.quemLe(escolhidas) : null;
  const resumoDe = (/** @type {any} */ acao, /** @type {string} */ chave) => g.resumo(`${acao.id}|${chave}`);
  /** Do fato, o registro que tem várias linhas (um lançamento dividido por natureza) vem na frente de cada uma: é por ele que se acha o que ficou pronto (D-PROD-866). */
  const origemDe = (/** @type {any} */ acao, /** @type {any} */ s) => `${doFato && s.registro_id && s.registro_id !== s.chave ? resumoDe(acao, s.registro_id) : ''}${resumoDe(acao, s.chave)}`;
  /** Encerra o que cada ação deixou pronto por causa destes registros, menos o que ainda vale. */
  const encerrarDos = (/** @type {string[]} */ registros, /** @type {any[]} */ valem = []) => {
    const acoes = doc.entao.filter((/** @type {any} */ a) => a.tipo === 'propor');
    return g.encerrarDosRegistros(acoes.flatMap((/** @type {any} */ a) => registros.map((r) => resumoDe(a, r))), acoes.flatMap((/** @type {any} */ a) => valem.map((s) => origemDe(a, s))));
  };
  /** @type {any[]} */
  let fatos = [];
  let cursor = linha.cursor_eventos;
  const conhece = Object.keys(linha.situacoes).length > 0;
  if (doc.quando.tipo === 'fato') {
    // O cancelado também se lê, mesmo que a regra não fale dele: o que ela deixou por causa daquele registro não vale mais.
    const desfazem = doc.olhar && doFato ? queDesfazem(existe.fatos, doc.quando.fatos) : [];
    ({ fatos, cursor } = await porta.agendador.fatosNovos(contexto, { empresaId: linha.empresa_id, depois: cursor, tipos: [...doc.quando.fatos, ...desfazem] }));
    const desfeitos = fatos.filter((x) => desfazem.includes(x.tipo)).map((x) => x.entidade_id);
    if (desfeitos.length) {
      fatos = fatos.filter((x) => !desfazem.includes(x.tipo));
      await encerrarDos(desfeitos);
      await g.resolverDe(desfeitos);
    }
    // Sem fato novo, ela só confere se o que já avisou ainda vale: o que voltou ao normal e cair de novo é outra notícia.
    if (!fatos.length && (doFato || !conhece)) { await g.andar({ cursor_eventos: cursor }); return { nada: true, avisos: 0, propostas: 0 }; }
  }
  const { leitura, dia, formatar } = await porta.emLeitura(pessoa, linha.empresa_id, async (/** @type {any} */ f) => {
    const hoje = diaDaRodada(doc.quando, f, porta.rodaNoDia);
    // Do fato, quem corta é `queCabem`, por partes: mil lançamentos de uma vez não derrubam a regra.
    const r = await lerSituacoes({ doc, existe, porta, pessoa, f, fatos, hoje, sem_limite: doFato });
    return { leitura: r, dia: hoje, formatar: await porta.formatador(f, r.moeda) };
  }, { tempo_ms: TEMPO_DA_REGRA_MS });

  const propoe = doc.entao.some((/** @type {any} */ a) => a.tipo === 'propor');
  /** @type {any[]} */
  let achadas = leitura.situacoes;
  if (doFato) {
    const { lote, situacoes } = queCabem(fatos, leitura, propoe ? SEPARADOS_POR_RODADA : LIMITE_DE_SITUACOES);
    if (lote.length < fatos.length) cursor = porta.agendador.cursorDoFato(lote[lote.length - 1]);
    fatos = lote;
    achadas = situacoes;
  }
  const marcar = (/** @type {any[]} */ lista) => lista.map((s) => ({ ...s, marca: g.resumo(s.chave) }));
  achadas = marcar(achadas);
  if (!doFato) {
    // Versão nova, ou religada: o que ainda valer ela avisa de novo, e dois avisos do mesmo caso não ficam em aberto.
    if (!conhece) await g.recomecar();
    await g.resolver(achadas.map((s) => s.marca));
    // Também quando ela já não propõe nada: o que a versão anterior deixou pronto não fica para trás.
    await g.encerrar(doc.entao.filter((/** @type {any} */ a) => a.tipo === 'propor').flatMap((/** @type {any} */ a) => achadas.map((s) => origemDe(a, s))));
    if (doc.quando.tipo === 'fato' && !fatos.length) {
      await g.andar({ cursor_eventos: cursor, situacoes: Object.fromEntries(achadas.filter((s) => linha.situacoes[s.marca]).map((s) => [s.marca, linha.situacoes[s.marca]])) });
      return { nada: true, avisos: 0, propostas: 0 };
    }
  } else if (propoe && doc.olhar) {
    // Corrigido para o que não atende mais: o que estava pronto com o valor de antes não se confirma.
    await encerrarDos(fatos.map((x) => x.entidade_id), achadas);
  }

  // O que cada ação tem a fazer, antes de gravar qualquer coisa: o teto do dia decide o que sai agora.
  const campos = camposDaRegra(doc, existe);
  const antes = doFato ? {} : await semAsQueVenceram(g, doc, achadas, linha.situacoes, origemDe);
  const modulo = existe.fontes[doc.olhar?.fonte]?.modulo ?? existe.indicadores[doc.olhar?.indicador]?.modulo ?? 'automacoes';
  // Sem dados, não há o que esconder de ninguém: vale a origem dos fatos, sem nenhum citado.
  const fonte = origemDaRegra(doc, porta, pessoa);
  /** Quem foi escolhido e já não vê estes dados não leria o aviso: ele segue para quem lê. @type {Map<string, Set<string>>} */
  const semVer = new Map();
  for (const a of doc.olhar ? doc.entao : []) {
    if (a.tipo === 'avisar' && a.para.quem === 'pessoas' && oQueFalta(a, doc.repetir, achadas, antes, dia).length) semVer.set(a.id, new Set((await porta.quemNaoVe(pessoa, linha.empresa_id, a.para.pessoas ?? [], { fonte, campos: camposDaFonteUsados(doc, existe, a) })).map((/** @type {any} */ x) => x.id)));
  }
  const planejar = (/** @type {any[]} */ quais) => doc.entao.flatMap((/** @type {any} */ acao) => {
    const faltam = oQueFalta(acao, doc.repetir, quais, antes, dia);
    if (!faltam.length) return [];
    const usados = camposDaFonteUsados(doc, existe, acao);
    if (acao.tipo === 'avisar') {
      const { quem, pessoas = [] } = acao.para;
      const destinatarios = quem === 'eu' ? [linha.criado_por] : quem === 'pessoas' ? quemLe(pessoas.filter((/** @type {string} */ id) => !semVer.get(acao.id)?.has(id))) : [];
      // Só os fatos: um aviso por módulo, para cada um chegar a quem vê aquele módulo.
      const grupos = doc.olhar ? [{ modulo, fonte, campos: usados, lista: faltam }] : faltam.map((s) => ({ modulo: s.modulo, fonte: porta.ORIGEM_FATOS, campos: s.tipos, lista: [s] }));
      return grupos.flatMap(({ lista, ...deOnde }) => montarAvisos(acao, lista, { campos, formatar }).map((a) => ({
        acao, propor: [], marcas: a.situacoes.map(g.resumo),
        aviso: {
          ...a, ...deOnde, destinatarios, situacoes: doFato ? [] : a.situacoes.map(g.resumo),
          ...(acao.relatorio ? { registro_tipo: 'Relatorio', registro_id: acao.relatorio }
            // Pelo que a pessoa conhece: a parcela abre o lançamento, achado pelo número dele (D-PROD-853).
            : a.abre ? { registro_tipo: a.abre.tipo, registro_id: a.abre.id, dados: { ...a.dados, registro: { numero: a.abre.numero ?? null, titulo: a.abre.titulo ?? null } } }
              : { registro_tipo: a.registro_id ? existe.fontes[doc.olhar?.fonte]?.registro ?? null : null }), chave: `${acao.id}|${agora.toISOString()}|${a.situacoes.join('|')}`,
        },
      })));
    }
    // O fato não volta: as linhas de um lançamento só saem todas agora. Entre vários fatos, quem corta é `queCabem`.
    const lista = doFato ? faltam : faltam.slice(0, SEPARADOS_POR_RODADA);
    const sobra = faltam.length - lista.length;
    return [{
      acao, marcas: lista.map((s) => s.marca),
      propor: lista.map((s) => ({
        operacao: acao.operacao, titulo: escrever(acao.titulo, s.valores, campos, formatar), corpo: preencherCorpo(acao.corpo, s, { campos, formatar, hoje: dia }), fonte, campos: usados, origem: origemDe(acao, s), do_fato: doFato,
        vence_em: new Date(agora.getTime() + DIAS_DA_PROPOSTA * DIA_MS), chave: `${acao.id}|${agora.toISOString()}|${s.chave}`, pessoa,
      })),
      aviso: {
        modulo, fonte, titulo: lista.length === 1 ? escrever(acao.titulo, lista[0].valores, campos, formatar) : linha.nome, campos: usados, destinatarios: [], dados: null, registro_tipo: 'PropostaAutomacao', registro_id: null,
        texto: `${lista.length === 1 ? 'Um lançamento pronto' : `${lista.length} lançamentos prontos`} para você conferir e confirmar.${sobra ? ` Mais ${sobra} na próxima vez.` : ''}`,
        categoria: 'aprovacao', prioridade: 'alta', situacoes: doFato ? [] : lista.map((s) => s.marca), chave: `${acao.id}|${agora.toISOString()}`,
      },
    }];
  });

  let plano = planejar(achadas);
  const jaHoje = plano.length ? await g.avisosDesde(new Date(agora.getTime() - DIA_MS)) : 0;
  const critico = (/** @type {any} */ p) => p.aviso.prioridade === 'critica';
  const avisarDoTeto = () => g.avisar({ modulo: 'automacoes', fonte: null, campos: [], titulo: linha.nome, texto: `Passou de ${AVISOS_POR_DIA} avisos em um dia. Os outros saem quando o número baixar; aperte a condição ou junte num aviso só.`, categoria: 'sistema', prioridade: 'normal', destinatarios: [linha.criado_por], situacoes: [], dados: null, chave: `limite|${dia}` });
  // Regra de fato: só os primeiros fatos que cabem no que resta do dia; os outros são da próxima. Um fato sozinho que
  // passa do teto sai num dia ainda vazio, para a regra não ficar presa nele.
  const passa = () => doFato && jaHoje + plano.length > AVISOS_POR_DIA && !plano.some(critico);
  while (passa() && jaHoje < AVISOS_POR_DIA && fatos.length > 1) {
    fatos = fatos.slice(0, Math.ceil(fatos.length / 2));
    cursor = porta.agendador.cursorDoFato(fatos[fatos.length - 1]);
    achadas = marcar(leitura.dosFatos(fatos));
    plano = planejar(achadas);
  }
  if (jaHoje && passa()) {
    await avisarDoTeto();
    await g.andar({ cursor_eventos: linha.cursor_eventos });
    return { nada: true, avisos: 0, propostas: 0 };
  }
  /** @type {import('../../../../compartilhado/plataforma/automacoes/avaliar.js').Andamento} */
  const andamento = Object.fromEntries(achadas.map((s) => [s.marca, { ...(antes[s.marca] ?? {}) }]));
  let avisos = 0;
  let propostas = 0;
  let segurou = false;
  for (const p of plano) {
    if (!doFato && !critico(p) && jaHoje + avisos >= AVISOS_POR_DIA) { segurou = true; continue; }
    let novas = 0;
    for (const x of p.propor) novas += await g.propor(x);
    propostas += novas;
    if (!p.propor.length || novas) avisos += await g.avisar(p.aviso);
    for (const m of p.marcas) if (andamento[m]) andamento[m][p.acao.id] = dia;
  }
  if (segurou) await avisarDoTeto();
  await g.andar({ cursor_eventos: cursor, situacoes: doFato ? {} : andamento });
  if (avisos || propostas || linha.falhas) await g.anotar({ resultado: avisos || propostas ? 'AGIU' : 'VOLTOU', fatos: fatos.length, encontradas: achadas.length, avisos, propostas, duracao_ms: Date.now() - inicio });
  return { nada: !avisos && !propostas, avisos, propostas };
});

/**
 * Uma passada do agendador.
 * @param {any} porta @param {{ limite?: number, tempo_ms?: number, registrar?: (erro: unknown, regra: { id: string }) => void }} [o]  `registrar`: o erro inteiro, para o registro do servidor
 */
export const rodarRegras = async (porta, { limite = 50, tempo_ms = 30_000, registrar = () => undefined } = {}) => {
  const prazo = Date.now() + tempo_ms;
  const total = { rodadas: 0, avisos: 0, propostas: 0, erros: 0, puladas: 0, paradas: 0 };
  await porta.agendador.sincronizar();
  const agora = await porta.agendador.agora();
  for (const regra of await porta.agendador.devidas(agora, limite)) {
    if (Date.now() + TEMPO_DA_REGRA_MS > prazo) break;
    try {
      const r = await rodarUma(porta, regra, agora);
      if (!r) { total.puladas += 1; continue; }
      total.rodadas += 1;
      total.avisos += r.avisos;
      total.propostas += r.propostas;
    } catch (erro) {
      total.erros += 1;
      registrar(erro, { id: regra.id });
      const falhas = regra.falhas + 1;
      const parar = falhas >= FALHAS_ATE_PARAR;
      if (parar) total.paradas += 1;
      // A rodada voltou inteira; a falha é gravada à parte, para a próxima não tentar logo em seguida.
      await porta.agendador.anotarFalha(regra, { mensagem: porta.explicar(erro), falhas, parar, proxima: new Date(agora.getTime() + esperaDepoisDaFalha(falhas) * 60_000) }).catch((/** @type {unknown} */ e) => registrar(e, { id: regra.id }));
    }
  }
  return total;
};
