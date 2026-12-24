/**
 * Desfazer uma importação (D-PROD-859): tira do cadastro só o que ela criou, linha por linha, pela rota de excluir de cada
 * cadastro. O que já foi usado em outro lugar, ou alguém mudou depois, fica, e a linha guarda o motivo. Quem já existia e a planilha
 * mudou não volta: o histórico dele diz como era.
 *
 * Em chamadas curtas, como a gravação: cada uma anda até onde dá e diz de que linha continuar. Repetir não faz nada de novo.
 */
import { LIMITES } from '../../../../compartilhado/plataforma/importador/index.js';
import { LINHAS_POR_CHAMADA, RESERVA_DA_COTA, TEMPO_MS } from './gravar.js';

const ESPERA_DO_LIMITE_S = 30;
const MARCAS = Object.freeze(['DESFEITA', 'FICOU']);
const tem = (/** @type {any} */ l, /** @type {string} */ codigo) => l.avisos.some((/** @type {any} */ a) => a.codigo === codigo);

/** @param {any} porta @param {ReturnType<typeof import('./importador.js').criarImportador>} importador */
export const criarDesfazer = (porta, importador) => {
  const { importador: base, recusa } = porta;
  /**
   * @param {any} contexto @param {any} pessoa @param {string} empresaId @param {string} id @param {{ depois?: number, limite?: number, escreverRota: any, agora?: () => number }} p `depois`: a última linha já vista nesta vez
   */
  return async (contexto, pessoa, empresaId, id, { depois = 0, limite = LINHAS_POR_CHAMADA, escreverRota, agora = Date.now }) => {
    const { i, d } = await importador.abrir(contexto, pessoa, empresaId, id);
    if (!['CONCLUIDA', 'CANCELADA'].includes(i.situacao)) throw recusa('NAO_TERMINOU', 'termine ou cancele esta importação antes de desfazer', null, { especie: 'conflito' });
    if (!d.desfazer) throw recusa('NAO_DESFAZ', 'você não pode excluir deste cadastro', null, { especie: 'proibido' });
    // Quem está gravando já olhou o que existe: tirar agora faria a outra planilha pular linhas por nada.
    if (await base.banco.alguemGravando(i, d.do_cliente === true)) throw recusa('OUTRA_GRAVANDO', 'há outra importação gravando neste cadastro; espere ela terminar', null, { especie: 'conflito' });
    const feitas = { desfeitas: 0, ficaram: 0 };
    /** @type {string|null} */ let parou = null;
    /** @type {number|null} */ let esperar = null;
    let ultima = depois;
    const ate = agora() + TEMPO_MS;
    const todas = await base.banco.linhas(i, { situacoes: ['GRAVADA'], depois, limite: LIMITES.lidas });
    const vez = todas.filter((/** @type {any} */ l) => !l.alvo && !tem(l, 'DESFEITA')).slice(0, limite);
    /** As que entraram juntas têm um registro só: a resposta da primeira vale para as outras. @type {Map<string, any>} */
    const doRegistro = new Map();
    for (const l of vez) {
      if (agora() > ate) break;
      const r = doRegistro.get(l.registro_id) ?? await base.desfazerLinha(d, { id: l.registro_id, recibo: l.recibo, empresaId, clienteId: pessoa.clienteId }, escreverRota);
      if (r.status === 401 || r.status === 403) { parou = 'sem_permissao'; break; }
      if (r.status === 429) { parou = 'limite'; esperar = r.cota?.renova_s || ESPERA_DO_LIMITE_S; break; }
      doRegistro.set(l.registro_id, r);
      const saiu = r.ja || r.status < 400;
      const aviso = saiu ? { codigo: 'DESFEITA', mensagem: d.desfazer.jeito === 'inativa' ? 'desfeita: ficou inativa' : 'desfeita: saiu do cadastro' } : { codigo: 'FICOU', mensagem: r.status >= 500 ? 'o sistema falhou nesta linha; desfaça de novo' : r.fica ?? r.mensagem };
      await base.banco.marcarLinhas(i, [l.id], { avisos: [...l.avisos.filter((/** @type {any} */ a) => !MARCAS.includes(a.codigo)), aviso] });
      feitas[saiu ? 'desfeitas' : 'ficaram'] += 1;
      ultima = l.numero;
      // A linha que derruba o cadastro não segura as outras: fica com o motivo, e a próxima chamada segue depois dela.
      if (r.status >= 500) { parou = 'sistema'; break; }
      if (r.cota && r.cota.restam < r.cota.de * RESERVA_DA_COTA) { parou = 'limite'; esperar = r.cota.renova_s || ESPERA_DO_LIMITE_S; break; }
    }
    if (feitas.desfeitas || feitas.ficaram) await base.banco.anotarDesfazer(contexto, i, feitas);
    const terminou = !todas.some((/** @type {any} */ l) => l.numero > ultima && !l.alvo && !tem(l, 'DESFEITA'));
    return { ...feitas, terminou, depois: ultima, parou: terminou ? null : parou, esperar_s: terminou ? null : esperar, importacao: await importador.publica(await base.banco.abrir(pessoa, id), d) };
  };
};
