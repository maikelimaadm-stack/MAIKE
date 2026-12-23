/**
 * Central de avisos: um lugar só para o que as automações e o sistema avisam. Cada pessoa vê o que é para ela E o que ela
 * pode ver: o aviso guarda de que dados veio e que campos cita, e a permissão é relida a cada consulta.
 *
 * Situação de um aviso para uma pessoa: novo → lido; arquivado (sai da lista); adiado (volta no dia marcado). `resolvido` é
 * do aviso, não da pessoa: a situação que o causou acabou.
 */
import { CATEGORIAS } from '../../../../compartilhado/plataforma/automacoes/index.js';

export const MOSTRAR = Object.freeze(['novos', 'todos', 'arquivados', 'adiados']);
export const ACOES_NO_AVISO = Object.freeze(['ler', 'nao_ler', 'arquivar', 'restaurar', 'adiar']);
export const LIMITE_PADRAO = 50;
export const LIMITE_MAXIMO = 100;
const ADIAR_ATE_DIAS = 90;

/** Agora está no silêncio da pessoa? O fim é aberto: 22 a 6 vale das 22h até 5h59. @param {{ silencio_de: number|null, silencio_ate: number|null }|null} pref @param {number} hora */
export const emSilencio = (pref, hora) => {
  const { silencio_de: de, silencio_ate: ate } = pref ?? {};
  if (de === null || de === undefined || ate === null || ate === undefined) return false;
  return de < ate ? hora >= de && hora < ate : hora >= de || hora < ate;
};

/** @param {any} porta */
export const criarCentralDeAvisos = (porta) => {
  const recusar = (/** @type {string} */ motivo, /** @type {string} */ mensagem, /** @type {string} */ campo) => porta.recusa(motivo, mensagem, campo);
  return Object.freeze({
    /**
     * @param {any} contexto @param {string} empresaPedida
     * @param {{ mostrar?: string, categoria?: string|null, prioridade?: string|null, limite?: number, depois?: string|null }} [o]
     */
    listar: async (contexto, empresaPedida, { mostrar = 'todos', categoria = null, prioridade = null, limite = LIMITE_PADRAO, depois = null } = {}) => {
      const pessoa = await porta.pessoaComModulos(contexto, empresaPedida);
      const empresaId = await porta.empresa(pessoa, empresaPedida);
      const visivel = porta.avisos.oQueVe(pessoa);
      const preferencias = await porta.avisos.preferencias(pessoa);
      const pedido = { pessoa, empresaId, visivel, desligadas: preferencias?.desligadas ?? [] };
      const quantos = Math.min(Math.max(limite, 1), LIMITE_MAXIMO);
      const itens = await porta.avisos.listar({ ...pedido, mostrar, categoria, prioridade, limite: quantos + 1, depois });
      const novos = await porta.avisos.contar(pedido);
      const pagina = itens.slice(0, quantos);
      return {
        itens: pagina, proximo: itens.length > quantos ? porta.avisos.cursorDe(pagina[pagina.length - 1]) : null,
        novos: novos.total, criticos: novos.criticos, em_silencio: emSilencio(preferencias, await porta.avisos.horaDaFazenda(pessoa, empresaId)),
      };
    },

    /** Marca avisos que a pessoa vê. Id que ela não vê é ignorado, e a resposta diz quantos valeram. @param {any} contexto @param {{ empresa_id: string, ids: string[], acao: string, ate?: string }} p */
    marcar: async (contexto, { empresa_id: empresaPedida, ids, acao, ate }) => {
      const pessoa = await porta.pessoaComModulos(contexto, empresaPedida);
      const empresaId = await porta.empresa(pessoa, empresaPedida);
      if (!ACOES_NO_AVISO.includes(acao)) throw recusar('ACAO_DESCONHECIDA', 'ação desconhecida', 'acao');
      const quando = ate === undefined ? null : new Date(ate);
      if (acao === 'adiar') {
        const daqui = quando ? (quando.getTime() - Date.now()) / 86_400_000 : NaN;
        if (!(daqui > 0 && daqui <= ADIAR_ATE_DIAS)) throw recusar('DATA_INVALIDA', `adie para depois de agora, até ${ADIAR_ATE_DIAS} dias`, 'ate');
      } else if (quando) throw recusar('DATA_INVALIDA', 'a data só vale para adiar', 'ate');
      const visiveis = await porta.avisos.queVe({ pessoa, empresaId, visivel: porta.avisos.oQueVe(pessoa) }, [...new Set(ids)]);
      if (visiveis.length) await porta.avisos.marcar(pessoa, visiveis, acao, quando);
      return { marcados: visiveis.length };
    },

    /** @param {any} contexto */
    preferencias: async (contexto) => {
      const p = await porta.avisos.preferencias(await porta.pessoa(contexto));
      return { categorias: CATEGORIAS, desligadas: p?.desligadas ?? [], silencio_de: p?.silencio_de ?? null, silencio_ate: p?.silencio_ate ?? null };
    },
    /** Aviso crítico aparece mesmo com a categoria desligada. @param {any} contexto @param {{ desligadas: string[], silencio_de: number|null, silencio_ate: number|null }} p */
    guardarPreferencias: async (contexto, { desligadas, silencio_de, silencio_ate }) => {
      const pessoa = await porta.pessoa(contexto);
      if ((silencio_de === null) !== (silencio_ate === null) || (silencio_de !== null && silencio_de === silencio_ate)) throw recusar('SILENCIO_INVALIDO', 'o silêncio leva o começo e o fim, em horas diferentes', 'silencio_ate');
      await porta.avisos.guardarPreferencias(pessoa, { desligadas: [...new Set(desligadas)], silencio_de, silencio_ate });
      return { ok: true };
    },
  });
};
