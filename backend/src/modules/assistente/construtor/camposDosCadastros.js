/**
 * MAK IA — os campos que a organização criou nos cadastros do MAIKE (D-PROD-748), pela conversa (D-PROD-781): aparecem no
 * formato do cadastro novo, entram pelo nome, saem no cartão e são lidos pelo nome nas consultas.
 *
 * A extensão e as opções vêm das rotas da tela, então só há aqui o que a pessoa vê. Quem confere e completa o valor é o
 * cadastro, no ensaio e no Confirmar.
 */
import { AppError } from '../../../shared/errors/AppError.js';
import { getPrismaClient } from '../../../database/prismaClient.js';
import { diaDaEmpresa } from '../../../plataforma/porta/acesso.js';
import { agoraDoServidor } from '../../rebanhoLedger/rebanhoLedgerTempo.js';
import { regionalDaFazenda } from '../../../plataforma/porta/formatador.js';
import { studioLigadoPara } from '../../../plataforma/porta/studioLigado.js';
import { TIPO_EXTENSAO, ehObjeto, vazio } from '../../../../../compartilhado/makStudio/index.js';
import { campoParaIA, camposVivos, criarLeitorDeCampos, pessoal, valorEscrito } from './valorDito.js';

/** O nome com que a conversa manda e recebe os campos criados. */
export const CAMPOS_CRIADOS = 'campos_criados';
/** A operação da conversa e o cadastro dela. @type {Readonly<Record<string, string>>} */
const CADASTRO_DA_OPERACAO = Object.freeze({
  'cadastros.produto.criar': 'produto', 'cadastros.parceiro.criar': 'parceiro', 'cadastros.local_estoque.criar': 'local_estoque', 'cadastros.setor.criar': 'setor', 'cadastros.bem.criar': 'bem_patrimonial',
  'maquinas.consultar': 'bem_patrimonial', 'maquinas.detalhar': 'bem_patrimonial',
  'abastecimento.confirmar': 'abastecimento', 'abastecimento.corrigir': 'abastecimento', 'abastecimento.consultar': 'abastecimento', 'abastecimento.detalhar': 'abastecimento',
  'cadastros.atividade.confirmar': 'atividade', 'atividades.varios_pastos.confirmar': 'atividade', 'atividades.consultar': 'atividade',
  'cadastros.lote.criar': 'entrada_animais',
});
/** Correção (D-PROD-875): sem campo criado dito, nada deles vai no pedido. No registro novo vai vazio, para os que já vêm preenchidos. */
const CORRECOES = Object.freeze(['abastecimento.corrigir']);
const erro = (/** @type {string} */ mensagem) => new AppError('REQUEST_VALIDATION_FAILED', mensagem);

/**
 * @param {any} contexto @param {string} empresaId empresa JÁ conferida no tenant
 * @param {((metodo: 'GET', url: string, query: Record<string, string>) => Promise<{ statusCode: number, body: string }>) | null | undefined} chamarRota
 */
export const criarCamposDosCadastros = (contexto, empresaId, chamarRota) => {
  /** @param {string} url @param {Record<string, string|undefined>} query */
  const ler = async (url, query) => {
    const r = await /** @type {any} */ (chamarRota)('GET', url, Object.fromEntries(Object.entries({ empresa_id: empresaId, ...query }).filter(([, v]) => v)));
    if (r.statusCode !== 200) throw erro('não consegui ler os campos criados deste cadastro; tente de novo');
    return JSON.parse(r.body);
  };
  /** @type {Promise<any>|null} */ let fazenda = null;
  // Sem a porta inteira da plataforma: ela conhece as operações da conversa, e um importaria o outro.
  const daFazenda = () => (fazenda ??= (async () => {
    const [tx, clienteId] = [getPrismaClient(), contexto.auth.clienteId];
    const e = await tx.empresa.findUnique({ where: { cliente_id_id: { cliente_id: clienteId, id: empresaId } }, select: { id: true, fuso_horario: true, perfilFinanceiro: { select: { moeda: true } } } });
    // Fazenda sem fuso não impede de cadastrar: o dia, aqui, só serve a quem disse "hoje" num campo criado.
    const hoje = (() => { try { return diaDaEmpresa(/** @type {any} */ (e)); } catch { return new Date(agoraDoServidor()).toISOString().slice(0, 10); } })();
    return { hoje, moeda: e?.perfilFinanceiro?.moeda ?? 'BRL', ...await regionalDaFazenda({ tx, clienteId, empresaId }) };
  })());
  /** @type {Promise<any[]>|null} */ let lidas = null;
  /** A extensão em uso do cadastro desta operação; `null` = nada muda. @param {string} operacao @returns {Promise<{ id: string, versao: number, campos: Record<string, any>[] }|null>} */
  const extensaoDe = async (operacao) => {
    const alvo = CADASTRO_DA_OPERACAO[operacao];
    if (!alvo || !chamarRota || !studioLigadoPara(contexto.auth?.usuarioId)) return null;
    const d = (await (lidas ??= ler('/studio/disponiveis', {}).then((r) => r.definicoes))).find((/** @type {any} */ x) => x.tipo === TIPO_EXTENSAO && x.documento.alvo === alvo);
    return d ? { id: d.id, versao: d.versao, campos: camposVivos(d.documento) } : null;
  };

  return {
    /** O que `formato_lancamento` ganha. @param {string} operacao */
    formato: async (operacao) => {
      const x = await extensaoDe(operacao);
      return x?.campos.length ? { [CAMPOS_CRIADOS]: { como: `campos que a fazenda criou neste cadastro; mande em corpo.${CAMPOS_CRIADOS}, pelo nome: { "Nome do campo": valor }; escolha e cadastro pelo nome, data AAAA-MM-DD. O obrigatório que ela não disse, pergunte`, campos: x.campos.map(campoParaIA) } } : {};
    },
    /**
     * Tira os campos criados do corpo que a IA mandou e devolve o que o cadastro recebe no lugar. Sem nenhum preenchido, vai
     * vazio: é o cadastro que põe os valores que já vêm e cobra os obrigatórios, como na tela.
     * @param {string} operacao @param {Record<string, any>} corpo
     */
    separar: async (operacao, corpo) => {
      const { [CAMPOS_CRIADOS]: ditos, ...resto } = corpo;
      const x = await extensaoDe(operacao);
      if (!x) {
        if (ditos !== undefined && Object.keys(ditos ?? {}).length) throw erro('este cadastro não tem campos criados; dá para propor um com propor_construcao, tipo extensao');
        return { corpo: resto, extras: null, linhas: () => [] };
      }
      if (ditos === undefined && CORRECOES.includes(operacao)) return { corpo: resto, extras: null, linhas: () => [] };
      if (ditos !== undefined && !ehObjeto(ditos)) throw erro(`${CAMPOS_CRIADOS} tem de ser um objeto, com o nome de cada campo`);
      const leitor = criarLeitorDeCampos({ daFazenda, opcoesDe: async (campo_id, busca) => (await ler('/studio/opcoes', { modulo_id: x.id, campo_id, busca })).itens });
      const valores = await leitor.lerValores(x.campos, ditos ?? {}, {});
      const r = await daFazenda();
      return {
        corpo: resto, extras: { extras: valores, extras_versao: x.versao },
        /** @param {any} resposta o cadastro como o ensaio o gravou, com os valores que já vêm e as contas */
        linhas: (resposta) => { const gravado = (resposta?.apontamentos?.[0] ?? resposta)?.extras ?? valores; return x.campos.map((c) => ({ rotulo: String(c.rotulo), valor: valorEscrito(c, gravado[c.id], r) })).filter((l) => l.valor); },
      };
    },
    /** Uma consulta que devolve o cadastro com os campos criados em código: a IA os recebe pelo nome, sem o dado pessoal. @param {string} operacao @param {any} resposta */
    traduzir: async (operacao, resposta) => {
      const linhas = Array.isArray(resposta) ? resposta : Array.isArray(resposta?.items) ? resposta.items : resposta?.extras ? [resposta] : [];
      if (!CADASTRO_DA_OPERACAO[operacao] || !linhas.some((/** @type {any} */ l) => l?.extras)) return resposta;
      const x = await extensaoDe(operacao).catch(() => null);
      const r = x && await daFazenda();
      const um = (/** @type {any} */ l) => {
        const { extras, ...resto } = l;
        delete resto.extras_versao;
        const cheios = (x?.campos ?? []).filter((c) => !vazio(extras?.[c.id]) && !pessoal(c));
        return cheios.length ? { ...resto, [CAMPOS_CRIADOS]: Object.fromEntries(cheios.map((c) => [c.rotulo, valorEscrito(c, extras[c.id], r)])) } : resto;
      };
      if (Array.isArray(resposta)) return resposta.map(um);
      return Array.isArray(resposta.items) ? { ...resposta, items: resposta.items.map(um) } : um(resposta);
    },
  };
};
