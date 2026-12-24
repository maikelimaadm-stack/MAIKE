/**
 * Importador de planilhas (D-PROD-733): ler o arquivo, sugerir e guardar a correspondência, simular e contar o que houve.
 * Gravar está em `gravar.js`.
 *
 * A ordem não se pula: LIDA → MAPEADA (a pessoa confirmou a correspondência) → SIMULADA → GRAVANDO → CONCLUIDA. Mudar a
 * correspondência volta para MAPEADA, e a simulação anterior deixa de valer. Em toda etapa a pessoa precisa poder fazer a
 * operação do destino; quem não pode, ou é de outra fazenda ou cliente, não fica sabendo que a importação existe.
 */
import { ErroPlataforma } from '../../../../compartilhado/plataforma/index.js';
import {
  LIMITES, acertarGrupos, acharCabecalho, acharModelo, avisosDaSimulacao, avisosDasLinhas, conferirCorrespondencia, conferirLinhas, cortar, lerColunas, lerPlanilha, paraModelo, semSujeira, sugerirCorrespondencia, textoDaCelula,
} from '../../../../compartilhado/plataforma/importador/index.js';
import { destinoPublico } from './contratoDestino.js';
import { DESTINOS_PREPARADOS } from './destinosPreparados.js';

/** Quantas importações sem gravar cabem em cada cadastro da fazenda. */
export const ABERTAS_POR_CADASTRO = 20;
/**
 * Importação que ninguém gravou vence: deixa de contar no limite e não anda mais, só pode ser cancelada. As linhas ficam no
 * banco até alguém cancelar, porque apagar dado sozinho depende do sim do proprietário.
 */
export const DIAS_ABERTA = 7;
const venceEm = (/** @type {any} */ i) => new Date(i.createdAt.getTime() + DIAS_ABERTA * 86_400_000);
const aberta = (/** @type {any} */ i) => ['LIDA', 'MAPEADA', 'SIMULADA'].includes(i.situacao);
export const LINHAS_DA_PREVIA = 10;
/** Entre quais linhas a pessoa escolhe a dos títulos, e quantas células mostram cada uma. */
const LINHAS_DE_TITULO = 20;
const CELULAS_DO_TITULO = 4;
/** O que não entra no cadastro, para ver junto. Linha vazia não é erro de ninguém e fica fora daqui. */
const DE_FORA = Object.freeze(['ERRO', 'DUPLICADA', 'RECUSADA']);
/** Quantas linhas passam pela gravação de verdade, desfeita, na simulação; as outras passam pela conferência de campos. */
export const LINHAS_ENSAIADAS = 5;
const TEMPO_DO_ENSAIO_MS = 8000;
/** Em que colunas a célula é número de verdade, e não texto: só assim a planilha de correção sabe que "1.234" é um e pouco. @param {any[]} celulas */
const comNumeros = (celulas) => {
  const numeros = celulas.flatMap((c, n) => (c && typeof c === 'object' && 'n' in c && !c.t ? [n] : []));
  return numeros.length ? { numeros } : {};
};
const iso = (/** @type {Date|null} */ d) => d?.toISOString() ?? null;

/** @param {any} porta */
export const criarImportador = (porta) => {
  const { importador: base, recusa } = porta;
  const naoAchei = () => recusa('IMPORTACAO_NAO_ENCONTRADA', 'importação não encontrada', null, { especie: 'nao_encontrado' });
  /** Os que a pessoa pode importar nesta fazenda, do sistema e os criados. @param {any} contexto @param {any} pessoa @param {string} empresaId @returns {Promise<any[]>} */
  const destinosDe = (contexto, pessoa, empresaId) => base.destinosDe(contexto, pessoa, empresaId);

  /** @param {any} contexto @param {any} pessoa @param {string} empresaId @param {string} id */
  const destinoDe = async (contexto, pessoa, empresaId, id) => {
    const [d] = await base.destinosDe(contexto, pessoa, empresaId, id);
    if (d?.impede) throw recusa('DESTINO_IMPEDIDO', `ainda não dá para importar para ${d.nome}: ${d.impede}`, 'destino');
    if (d) return d;
    const preparado = DESTINOS_PREPARADOS.find((p) => p.id === id);
    if (preparado) throw recusa('DESTINO_AINDA_NAO', `ainda não dá para importar ${preparado.nome.toLowerCase()} por planilha`, 'destino');
    const doSistema = base.destinos().get(id);
    if (doSistema) throw recusa('SEM_PERMISSAO', `você não pode cadastrar em ${doSistema.nome}`, null, { especie: 'proibido' });
    throw recusa('DESTINO_DESCONHECIDO', 'este cadastro não recebe planilha, ou não está liberado para você', 'destino');
  };
  /** @param {any} contexto @param {any} pessoa @param {string} empresaId @param {string} id */
  const abrir = async (contexto, pessoa, empresaId, id) => {
    const i = await base.banco.abrir(pessoa, id);
    const [d] = i && i.empresa_id === empresaId ? await base.destinosDe(contexto, pessoa, empresaId, i.destino) : [];
    // As células são as que a pessoa enviou, com o que a outra não pode ver.
    if (!d || (d.so_de_quem_enviou && i.criado_por !== pessoa.usuarioId)) throw naoAchei();
    return { i, d };
  };

  /** A correspondência muda cadastros: quem confere ou grava tem de poder editar, senão a linha viraria cadastro novo. @param {any} i @param {any} d */
  const exigirEditar = (i, d) => { if (i.correspondencia?.atualizar && !d.mudar) throw recusa('SEM_PERMISSAO', 'esta planilha muda cadastros que já existem, e você não pode editá-los', null, { especie: 'proibido' }); };
  /** Vencida, só se cancela. @param {any} i */
  const exigirNoPrazo = (i) => { if (aberta(i) && venceEm(i) <= new Date()) throw recusa('IMPORTACAO_VENCIDA', `esta importação tem mais de ${DIAS_ABERTA} dias; cancele e envie a planilha de novo`, null, { especie: 'conflito' }); };

  /** A situação, os totais e o relatório de uma importação. @param {any} i @param {any} d o destino dela @param {{ por_situacao: Record<string, number>, motivos?: any[] }} [contada] */
  const publica = async (i, d, contada) => {
    const contadas = /** @type {any} */ (contada ?? await base.banco.contar(i));
    const { por_situacao: n, motivos } = contadas;
    const total = Object.values(n).reduce((t, x) => t + Number(x), 0);
    return {
      id: i.id, destino: i.destino, destino_nome: d.nome, ...(d.criado ? { destino_criado: true } : {}), situacao: i.situacao,
      arquivo: { nome: i.arquivo_nome, formato: i.arquivo_formato, bytes: i.arquivo_bytes }, abas: i.abas, avisos: i.avisos,
      aba: i.aba, cabecalho: i.cabecalho, correspondencia: i.correspondencia,
      simulacao: i.simulacao ? { ...i.simulacao, digest: i.simulacao_digest, em: iso(i.simulada_em) } : null,
      relatorio: { linhas: total, gravadas: n.GRAVADA ?? 0, ...(contadas.atualizadas ? { atualizadas: contadas.atualizadas, iguais: contadas.iguais } : {}), ...(contadas.desfeitas || contadas.ficaram ? { desfeitas: contadas.desfeitas, ficaram: contadas.ficaram ?? 0 } : {}), repetidas: n.DUPLICADA ?? 0, com_erro: n.ERRO ?? 0, recusadas: n.RECUSADA ?? 0, puladas: n.PULADA ?? 0, por_gravar: n.PRONTA ?? 0, motivos, avisos: i.simulacao?.avisos ?? [] },
      // Só o que ela criou: quem já existia e mudou continua como a planilha deixou.
      desfazer: d.desfazer && ['CONCLUIDA', 'CANCELADA'].includes(i.situacao) && (n.GRAVADA ?? 0) - (contadas.atualizadas ?? 0) - (contadas.desfeitas ?? 0) > 0 ? { jeito: d.desfazer.jeito, quantas: (n.GRAVADA ?? 0) - (contadas.atualizadas ?? 0) - (contadas.desfeitas ?? 0) } : null,
      vence_em: aberta(i) ? iso(venceEm(i)) : null, vencida: aberta(i) && venceEm(i) <= new Date(),
      criado_por: i.criado_por, criado_em: iso(i.createdAt), confirmado_por: i.confirmado_por, confirmado_em: iso(i.confirmado_em), concluida_em: iso(i.concluida_em),
    };
  };

  /**
   * As colunas, a sugestão e a prévia de uma aba. Só sugere: quem confirma é a pessoa, em `corresponder`.
   * @param {any} contexto @param {any} pessoa @param {any} i @param {any} d @param {{ aba?: number, cabecalho?: number }} o
   */
  const sugerir = async (contexto, pessoa, i, d, { aba, cabecalho }) => {
    const qual = aba ?? i.aba ?? abaSugerida(i.abas);
    if (!i.abas[qual]) throw recusa('ABA_DESCONHECIDA', 'esta aba não existe no arquivo', 'aba');
    const linhas = await base.banco.celulas(i, qual);
    const achado = acharCabecalho(linhas, d);
    const linha = cabecalho ?? (qual === i.aba ? i.cabecalho : null) ?? achado?.linha ?? linhas[0]?.numero ?? 1;
    if (!linhas.some((l) => l.numero === linha)) throw recusa('CABECALHO_DESCONHECIDO', 'esta linha está vazia ou não existe na aba', 'cabecalho');
    const colunas = lerColunas(linhas, linha, base.documentos);
    const sugestao = new Map(sugerirCorrespondencia(colunas, d).map(({ coluna, ...s }) => [coluna, s]));
    const modelo = acharModelo((await base.banco.modelos.listar(pessoa, [d.id])).map((/** @type {any} */ m) => ({ id: m.id, nome: m.nome, documento: m.documento })), colunas, d);
    return {
      aba: qual, cabecalho: linha, cabecalho_confianca: linha === achado?.linha ? achado.confianca : null,
      colunas: colunas.map((c) => ({ ...c, sugestao: sugestao.get(c.coluna) })), modelo,
      linhas: linhas.filter((/** @type {any} */ l) => l.numero > linha).length,
      primeiras: linhas.slice(0, LINHAS_DE_TITULO).map((/** @type {any} */ l) => ({ numero: l.numero, celulas: l.celulas.map(textoDaCelula).filter(Boolean).slice(0, CELULAS_DO_TITULO) })),
      previa: linhas.filter((/** @type {any} */ l) => l.numero > linha).slice(0, LINHAS_DA_PREVIA).map((/** @type {any} */ l) => ({ numero: l.numero, celulas: l.celulas.map(textoDaCelula) })),
      destino: destinoPublico(d, (await base.contexto(contexto, pessoa, i.empresa_id, d)).listas),
    };
  };

  /** Destas linhas, as que já viraram registro: o id dele, por recibo. As que entraram juntas têm um recibo só no cadastro, o da primeira. @param {any} pessoa @param {string} empresaId @param {any} d @param {Array<{ recibo: string, corpo: any }>} linhas @param {any} [tx] @returns {Promise<Map<string, string>>} */
  const osGravados = async (pessoa, empresaId, d, linhas, tx) => {
    const recibos = linhas.map((l) => l.recibo);
    if (!d.junta) return new Map((await base.gravados(pessoa, empresaId, d, recibos, tx)).map((/** @type {string} */ r) => [r, r]));
    const daPrimeira = await base.registros(pessoa, empresaId, d, recibos, tx);
    const doGrupo = new Map(linhas.filter((l) => l.corpo && daPrimeira.has(l.recibo)).map((l) => [d.junta.chave(l.corpo), daPrimeira.get(l.recibo)]));
    return new Map(linhas.flatMap((l) => { const id = l.corpo ? doGrupo.get(d.junta.chave(l.corpo)) : undefined; return id ? [[l.recibo, id]] : []; }));
  };

  return {
    abrir, exigirNoPrazo, exigirEditar, publica, destinoDe, destinosDe,
    destinos: async (/** @type {any} */ contexto, /** @type {any} */ pessoa, /** @type {string} */ empresaId) => ({ destinos: (await destinosDe(contexto, pessoa, empresaId)).map((d) => destinoPublico(d)), limites: { bytes: LIMITES.bytes, linhas: LIMITES.linhas, colunas: LIMITES.colunas, abas: LIMITES.abas } }),

    /** @param {any} contexto @param {any} pessoa @param {string} empresaId @param {{ destino: string, nome: string, conteudo: string, separador?: string|null, operation_id: string }} p */
    ler: async (contexto, pessoa, empresaId, { destino, nome, conteudo, separador = null, operation_id: operationId }) => {
      const d = await destinoDe(contexto, pessoa, empresaId, destino);
      const bytes = base.bytes(conteudo);
      if (!bytes) throw recusa('ARQUIVO_NAO_LIDO', 'o arquivo chegou incompleto; envie de novo', 'conteudo');
      const lida = lerPlanilha(bytes, nome, { limites: LIMITES, separador, abrirZip: base.abrirZip });
      const digest = base.digestDoArquivo(bytes);
      const nomeDaAba = (/** @type {number|null} */ n) => lida.abas[n ?? 0]?.nome ?? '';
      const variasAbas = lida.abas.filter((a) => a.linhas.length).length > 1;
      const antes = await base.banco.jaImportado(pessoa, { empresa_id: empresaId, destino: d.id, arquivo_digest: digest });
      const idsDeAntes = antes.map((x) => x.id);
      const [entraram, sairam] = antes.length ? [await base.banco.contarVarias(pessoa, idsDeAntes), await base.banco.desfeitas(pessoa, idsDeAntes)] : [new Map(), new Map()];
      const desfeita = (/** @type {string} */ de) => Boolean(sairam.get(de)) && sairam.get(de) === entraram.get(de)?.GRAVADA;
      const diasDeAntes = await Promise.all(antes.map((x) => (x.confirmado_em ? base.diaNaFazenda(pessoa, empresaId, x.confirmado_em) : null)));
      const id = await base.banco.criar(contexto, {
        operationId, separador,
        limite: {
          abertas: ABERTAS_POR_CADASTRO, desde: new Date(Date.now() - DIAS_ABERTA * 86_400_000),
          erro: () => recusa('IMPORTACOES_DEMAIS', `há ${ABERTAS_POR_CADASTRO} importações de ${d.nome} abertas nesta fazenda; termine ou cancele uma`, null, { especie: 'conflito' }),
        },
        dados: {
          empresa_id: empresaId, destino: d.id, operacao: d.operacao, arquivo_nome: nomeLimpo(nome), arquivo_formato: lida.formato, arquivo_bytes: bytes.length, arquivo_digest: digest,
          abas: lida.abas.map((a) => { const c = acharCabecalho(a.linhas, d); return { nome: a.nome, oculta: a.oculta, linhas: a.linhas.length, ocultas: (a.ocultas ?? []).filter((n) => n > (c?.linha ?? 0)).length, cabecalho: c?.linha ?? null, confianca: c?.confianca ?? null }; }),
          avisos: [
            ...lida.avisos,
            ...lida.abas.filter((a) => a.ocultas?.length).map((a) => `a aba "${a.nome}" tem linhas ocultas na planilha, e elas entram na importação: ${numeros(a.ocultas ?? [])}`),
            ...antes.map((x, n) => `${variasAbas ? `a aba "${nomeDaAba(x.aba)}" deste mesmo arquivo já foi importada` : 'este mesmo arquivo já foi importado'} em ${diasDeAntes[n]?.split('-').reverse().join('/')}${desfeita(x.id) ? ', e desfeito depois' : ''}`),
          ],
        },
        linhas: lida.abas.flatMap((a, aba) => a.linhas.map((l) => ({ aba, numero: l.numero, celulas: l.celulas }))),
      });
      const i = await base.banco.abrir(pessoa, id);
      // O recibo é de um envio que já foi cancelado: as linhas não existem mais.
      if (i.situacao === 'CANCELADA') throw recusa('IMPORTACAO_CANCELADA', 'este envio já foi cancelado; envie a planilha de novo', null, { especie: 'conflito' });
      return { importacao: await publica(i, d), sugestao: await sugerir(contexto, pessoa, i, d, {}) };
    },

    /** @param {any} contexto @param {any} pessoa @param {string} empresaId @param {string} id @param {{ aba?: number, cabecalho?: number }} o */
    sugestao: async (contexto, pessoa, empresaId, id, o) => { const { i, d } = await abrir(contexto, pessoa, empresaId, id); return sugerir(contexto, pessoa, i, d, o); },

    /** @param {any} contexto @param {any} pessoa @param {string} empresaId @param {string} id @param {{ aba: number, cabecalho: number, colunas: any[], padroes?: Record<string, string>, gravar_parecidas?: boolean, atualizar?: boolean }} p */
    corresponder: async (contexto, pessoa, empresaId, id, { aba, cabecalho, ...pedida }) => {
      const { i, d } = await abrir(contexto, pessoa, empresaId, id);
      exigirNoPrazo(i);
      if (!i.abas[aba]) throw recusa('ABA_DESCONHECIDA', 'esta aba não existe no arquivo', 'aba');
      const linhas = await base.banco.celulas(i, aba);
      if (!linhas.some((/** @type {any} */ l) => l.numero === cabecalho)) throw recusa('CABECALHO_DESCONHECIDO', 'esta linha está vazia ou não existe na aba', 'cabecalho');
      const { problemas, mapa } = conferirCorrespondencia(pedida, { destino: d, colunas: lerColunas(linhas, cabecalho, base.documentos), contexto: await base.contexto(contexto, pessoa, empresaId, d) });
      if (problemas.length) return { ok: false, problemas, importacao: null };
      if (!(await base.banco.mapear(contexto, i, { aba, cabecalho, correspondencia: mapa }))) throw recusa('IMPORTACAO_FECHADA', 'esta importação já começou a gravar ou terminou; a correspondência não muda mais', null, { especie: 'conflito' });
      return { ok: true, problemas: [], importacao: await publica(await base.banco.abrir(pessoa, id), d) };
    },

    /**
     * Confere todas as linhas e ensaia algumas na rota real, sem deixar nada gravado no cadastro.
     * @param {any} contexto @param {any} pessoa @param {string} empresaId @param {string} id
     * @param {{ validar: (corpo: any, mudar?: boolean) => Array<{ campo: string|null, mensagem: string }>, escreverRota: any }} rota
     */
    simular: async (contexto, pessoa, empresaId, id, { validar, escreverRota }) => {
      const { i, d } = await abrir(contexto, pessoa, empresaId, id);
      exigirNoPrazo(i);
      if (!['MAPEADA', 'SIMULADA'].includes(i.situacao)) throw recusa(i.situacao === 'LIDA' ? 'FALTA_CORRESPONDENCIA' : 'IMPORTACAO_FECHADA', i.situacao === 'LIDA' ? 'confirme antes a correspondência das colunas' : 'esta importação já começou a gravar ou terminou', null, { especie: 'conflito' });
      exigirEditar(i, d);
      const guardadas = await base.banco.celulas(i, i.aba);
      const { linhas, nao_cadastrados: faltando } = conferirLinhas({
        linhas: guardadas, cabecalho: i.cabecalho, mapa: i.correspondencia, destino: d, validar,
        contexto: await base.contexto(contexto, pessoa, empresaId, d), existentes: await base.existentes(pessoa, empresaId, d),
      });
      const por = new Map(guardadas.map((/** @type {any} */ l) => [l.numero, l]));
      const juntas = (/** @type {any} */ l) => (d.junta ? d.junta.corpo(linhas.filter((x) => x.situacao === 'PRONTA' && x.grupo === l.grupo).map((x) => x.corpo)) : l.corpo);
      const ensaio = await ensaiar(linhas.filter((l) => l.situacao === 'PRONTA'), (/** @type {any} */ l) => base.ensaiar(d, { corpo: juntas(l), recibo: por.get(l.numero).recibo, empresaId, clienteId: pessoa.clienteId, alvo: l.alvo }, escreverRota), recusa);
      acertarGrupos(linhas, d.junta);
      /** @type {Record<string, number>} */
      const contagem = {};
      for (const l of linhas) contagem[l.situacao] = (contagem[l.situacao] ?? 0) + 1;
      const avisos = [...avisosDasLinhas(linhas, i.correspondencia, d.junta), ...avisosDaSimulacao({ aba: i.aba, mapa: i.correspondencia, abas: i.abas, colunas: lerColunas(guardadas, i.cabecalho, base.documentos) })];
      const simulacao = { por_situacao: contagem, nao_cadastrados: faltando, ensaio, avisos, ...(i.correspondencia.atualizar ? { atualizam: linhas.filter((l) => l.situacao === 'PRONTA' && l.alvo).length } : {}) };
      const digest = base.digest({ arquivo: i.arquivo_digest, aba: i.aba, cabecalho: i.cabecalho, correspondencia: i.correspondencia, vez: i.simulacoes + 1, corpos: linhas.map((l) => [l.numero, l.situacao, l.corpo, ...(l.alvo ? [l.alvo] : [])]) });
      const ok = await base.banco.guardarSimulacao(contexto, i, { digest, simulacao, linhas: linhas.map((l) => ({ id: por.get(l.numero).id, situacao: l.situacao, corpo: l.situacao === 'PRONTA' ? l.corpo : null, alvo: l.situacao === 'PRONTA' ? l.alvo : null, motivos: l.motivos, avisos: l.avisos })) });
      if (!ok) throw recusa('IMPORTACAO_MUDOU', 'a importação mudou enquanto era conferida; confira de novo', null, { especie: 'conflito' });
      return { importacao: await publica(await base.banco.abrir(pessoa, id), d) };
    },

    /**
     * Refaz a conversão destas linhas com as listas e as regras de agora. Volta o motivo de cada uma que não daria mais o
     * mesmo registro que a pessoa confirmou (a categoria mudou de nome, a unidade foi desativada).
     * @param {any} contexto @param {any} pessoa @param {string} empresaId @param {any} i @param {any} d @param {any[]} linhas @returns {Promise<Map<string, import('../../../../compartilhado/plataforma/importador/conferir.js').Motivo[]>>}
     */
    reconferir: async (contexto, pessoa, empresaId, i, d, linhas) => {
      if (!linhas.length) return new Map();
      const paraComparar = d.paraComparar ?? ((/** @type {any} */ corpo) => corpo);
      const { linhas: agora } = conferirLinhas({ linhas, cabecalho: i.cabecalho, mapa: i.correspondencia, destino: d, contexto: await base.contexto(contexto, pessoa, empresaId, d), existentes: new Map(), escolhidos: new Map(linhas.map((l) => [l.numero, l.alvo ?? null])), validar: () => [] });
      const mudaram = linhas.map((l, n) => ({ id: l.id, recibo: l.recibo, corpo: l.corpo, igual: Boolean(agora[n].corpo) && base.digest(paraComparar(agora[n].corpo)) === base.digest(paraComparar(l.corpo)), motivos: agora[n].motivos })).filter((x) => !x.igual);
      // A que já está no cadastro (o servidor caiu antes de marcar) só precisa ser reconhecida.
      const jaGravadas = await osGravados(pessoa, empresaId, d, mudaram);
      return new Map(mudaram.filter((x) => !jaGravadas.has(x.recibo)).map((x) => /** @type {[string, any[]]} */ ([x.id, x.motivos])));
    },

    /** @param {any} contexto @param {any} pessoa @param {string} empresaId @param {{ destino?: string, limite?: number, antes?: string }} o */
    historico: async (contexto, pessoa, empresaId, { destino, limite = 30, antes }) => {
      const destinos = new Map((await base.destinosDe(contexto, pessoa, empresaId, destino ?? null)).map((/** @type {any} */ d) => [d.id, d]));
      const linhas = destinos.size ? await base.banco.listar(pessoa, empresaId, { destinos: [...destinos.keys()], so_minhas: [...destinos.values()].filter((d) => d.so_de_quem_enviou).map((d) => d.id), limite: limite + 1, antes: antes ?? null }) : [];
      const pagina = linhas.slice(0, limite);
      const ids = pagina.map((/** @type {any} */ i) => i.id);
      const [contadas, desfeitas] = [await base.banco.contarVarias(pessoa, ids), await base.banco.desfeitas(pessoa, ids)];
      return { importacoes: await Promise.all(pagina.map((/** @type {any} */ i) => publica(i, destinos.get(i.destino), { por_situacao: contadas.get(i.id), .../** @type {any} */ ({ desfeitas: desfeitas.get(i.id) ?? 0 }) }))), proxima: linhas.length > limite ? pagina[pagina.length - 1].id : null };
    },

    /** As linhas com o motivo de cada uma: é o relatório por linha. @param {any} contexto @param {any} pessoa @param {string} empresaId @param {string} id @param {{ situacao?: string, depois?: number, limite?: number }} o */
    linhas: async (contexto, pessoa, empresaId, id, { situacao, depois = 0, limite = 100 }) => {
      const { i } = await abrir(contexto, pessoa, empresaId, id);
      const linhas = await base.banco.linhas(i, { situacoes: situacao === 'FORA' ? DE_FORA : situacao === 'FICOU' ? ['GRAVADA'] : situacao ? [situacao] : null, com_aviso: situacao === 'FICOU' ? situacao : null, depois, limite: limite + 1 });
      const pagina = linhas.slice(0, limite);
      return {
        linhas: pagina.map((/** @type {any} */ l) => ({ numero: l.numero, situacao: l.situacao, celulas: l.celulas.map(textoDaCelula), ...comNumeros(l.celulas), motivos: l.motivos, avisos: l.avisos, registro_id: l.registro_id, ...(l.alvo ? { muda: l.alvo } : {}) })),
        proxima: linhas.length > limite ? pagina[pagina.length - 1].numero : null,
      };
    },

    /** @param {any} contexto @param {any} pessoa @param {string} empresaId @param {string} id */
    cancelar: async (contexto, pessoa, empresaId, id) => {
      const { i, d } = await abrir(contexto, pessoa, empresaId, id);
      if (!(await base.banco.cancelar(contexto, i, (tx, linhas) => osGravados(pessoa, empresaId, d, linhas, tx)))) throw recusa('IMPORTACAO_FECHADA', 'esta importação já terminou, ou está gravando agora; espere alguns segundos e tente de novo', null, { especie: 'conflito' });
      return { importacao: await publica(await base.banco.abrir(pessoa, id), d) };
    },

    modelos: {
      /** @param {any} contexto @param {any} pessoa @param {string} empresaId @param {string} [destino] */
      listar: async (contexto, pessoa, empresaId, destino) => {
        const destinos = new Map((await base.destinosDe(contexto, pessoa, empresaId, destino ?? null)).map((/** @type {any} */ d) => [d.id, new Set(d.campos.map((/** @type {any} */ c) => c.id))]));
        // O valor para todas as linhas, ou a coluna, de um campo que esta pessoa não vê fica com quem o guardou.
        const doCampo = (/** @type {any} */ m) => ({ ...m, documento: { ...m.documento, colunas: m.documento.colunas.filter((/** @type {any} */ c) => destinos.get(m.destino)?.has(c.campo)), padroes: Object.fromEntries(Object.entries(m.documento.padroes ?? {}).filter(([k]) => destinos.get(m.destino)?.has(k))) } });
        return { modelos: (await base.banco.modelos.listar(pessoa, [...destinos.keys()])).map((/** @type {any} */ m) => modeloPublico(doCampo(m))) };
      },
      /** Guarda com nome a correspondência já confirmada desta importação. @param {any} contexto @param {any} pessoa @param {string} empresaId @param {{ importacao_id: string, nome: string }} p */
      salvar: async (contexto, pessoa, empresaId, { importacao_id: id, nome }) => {
        const { i, d } = await abrir(contexto, pessoa, empresaId, id);
        const limpo = cortar(semSujeira(nome).replace(/\s+/g, ' ').trim(), 80);
        if (!limpo) throw recusa('NOME_INVALIDO', 'dê um nome ao modelo', 'nome');
        if (!i.correspondencia || i.situacao === 'CANCELADA') throw recusa('FALTA_CORRESPONDENCIA', 'confirme antes a correspondência das colunas', null, { especie: 'conflito' });
        const documento = paraModelo(i.correspondencia, lerColunas(await base.banco.celulas(i, i.aba), i.cabecalho, base.documentos), d.campos);
        if (documento.colunas.some((/** @type {any} */ c) => !c.titulo)) throw recusa('COLUNA_SEM_TITULO', 'há uma coluna sem título; o modelo acha as colunas pelo título');
        return { modelo: modeloPublico(await base.banco.modelos.salvar(contexto, { destino: d.id, nome: limpo, documento })) };
      },
      /** @param {any} contexto @param {any} pessoa @param {string} empresaId @param {string} id */
      excluir: async (contexto, pessoa, empresaId, id) => {
        if (!(await base.banco.modelos.excluir(contexto, id, (await destinosDe(contexto, pessoa, empresaId)).map((d) => d.id)))) throw recusa('MODELO_NAO_ENCONTRADO', 'modelo não encontrado', null, { especie: 'nao_encontrado' });
        return { excluido: true };
      },
    },
  };
};

const modeloPublico = (/** @type {any} */ m) => ({ id: m.id, destino: m.destino, nome: m.nome, documento: m.documento, criado_por: m.criado_por, atualizado_em: iso(m.updatedAt) });
/** Só o nome, sem pasta nem caractere de controle. @param {string} nome */
const nomeLimpo = (nome) => cortar(semSujeira((nome.split(/[\\/]/).pop() ?? '').replace(/[\t\n\r]/g, ' ')).trim(), 255) || 'planilha';
/** "linhas 3, 7 e mais 4". @param {number[]} l */
const numeros = (l) => (l.length === 1 ? `linha ${l[0]}` : `linhas ${l.slice(0, 10).join(', ')}${l.length > 10 ? ` e mais ${l.length - 10}` : ''}`);

/** A aba que mais parece ser a dos dados: à vista, com títulos conhecidos e mais linhas. @param {any[]} abas */
const abaSugerida = (abas) => abas.map((a, n) => ({ n, nota: (a.oculta ? 0 : 1e6) + (a.confianca === 'alta' ? 1e5 : 0) + a.linhas })).filter((a) => abas[a.n].linhas).sort((a, b) => b.nota - a.nota || a.n - b.n)[0]?.n ?? 0;

/**
 * Ensaia poucas linhas, as mais diferentes entre si (cada conjunto de campos uma vez, os mais cheios antes). A recusada
 * vira erro com o motivo do cadastro.
 * @param {any[]} prontas @param {(l: any) => Promise<{ status: number, mensagem: string|null, campo: string|null }|null>} rodar @param {any} recusa
 */
const ensaiar = async (prontas, rodar, recusa) => {
  /** @type {Map<string, any>} */
  const formas = new Map();
  for (const l of prontas) { const k = Object.keys(l.corpo).sort().join(); if (!formas.has(k)) formas.set(k, l); }
  const amostra = [...formas.values()].sort((a, b) => Object.keys(b.corpo).length - Object.keys(a.corpo).length);
  for (const l of prontas) { if (amostra.length >= LINHAS_ENSAIADAS) break; if (!amostra.includes(l)) amostra.push(l); }
  const ate = Date.now() + TEMPO_DO_ENSAIO_MS;
  const r = { ensaiadas: 0, recusadas: 0 };
  for (const l of amostra.slice(0, LINHAS_ENSAIADAS)) {
    if (Date.now() > ate) break;
    const e = await rodar(l);
    if (!e || e.status === 409 && !e.campo || e.status === 429) continue;
    if (e.status === 401 || e.status === 403) throw recusa('SEM_PERMISSAO', 'você não pode mais fazer este cadastro', null, { especie: 'proibido' });
    r.ensaiadas += 1;
    if (e.status < 400) continue;
    r.recusadas += 1;
    l.situacao = 'ERRO';
    l.motivos.push({ codigo: 'CADASTRO_RECUSOU', mensagem: e.mensagem, campo: e.campo, coluna: null });
  }
  return r;
};

/** Erro de leitura do arquivo vira recusa com o motivo. @template T @param {any} porta @param {() => Promise<T>} fn @returns {Promise<T>} */
export const comRecusa = async (porta, fn) => {
  try { return await fn(); } catch (e) {
    if (e instanceof ErroPlataforma) throw porta.recusa(e.codigo, e.message, e.caminho || null);
    throw e;
  }
};
