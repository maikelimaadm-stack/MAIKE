/**
 * O que um registro do MAK Studio faz noutro módulo (D-PROD-775): ao ser confirmado, ele deixa um LANÇAMENTO PRONTO, igual ao
 * que as automações deixam. Nada é gravado no destino daqui: quem grava é a rota real, com a sessão de quem confirmar.
 * Um destino só entra em `DESTINOS` com o tradutor dele, e só vale com a chave `MAK_STUDIO_EFEITOS_LIGADOS`.
 */
import { MOTIVOS_SAIDA_PADRAO, garantirMotivosSaidaPadrao } from '../../modules/estoqueSaidas/motivoSaidaEstoqueService.js';
import { unidadeEstoqueEfetiva } from '../../modules/produtos/produtoUnidadesConversao.js';
import { fonteDoModulo } from '../../../../compartilhado/makStudio/fonte.js';
import { podeVerCampo } from '../../../../compartilhado/makStudio/acesso.js';
import { campoDe } from '../../../../compartilhado/makStudio/definicao.js';
import { buscarExecutavel, montarPedido } from './executorDeOperacoes.js';
import { portaMaike } from './portaMaike.js';
import { efeitoLigado } from './studioLigado.js';

/** O registro já aconteceu: a pessoa tem tempo para confirmar, e a proposta não fica para sempre. */
const DIAS = 90;
const DIA_MS = 86_400_000;
const recusa = (/** @type {string} */ motivo, /** @type {string} */ mensagem) => portaMaike.recusa(motivo, mensagem, null, { especie: 'conflito' });
/** A medida do campo, como o estoque a escreve; a que ele não conhece vai como está, e a rota diz se o produto a aceita. */
const UNIDADE_NO_ESTOQUE = Object.freeze(/** @type {Record<string, string>} */ ({ l: 'L', kg: 'KG', un: 'UN' }));

/** @typedef {{ tx: any, clienteId: string, empresaId: string, pedido: any, unidades: Record<string, string>, hoje: string, nota: string }} ParaTraduzir */
const DESTINOS = Object.freeze({
  'estoque.saida': {
    operacao: 'estoque.saida.confirmar',
    /** @param {ParaTraduzir} p */
    corpo: async ({ tx, clienteId, empresaId, pedido, unidades, hoje, nota }) => {
      const produto = await tx.produto.findFirst({ where: { cliente_id: clienteId, empresa_id: empresaId, id: pedido.produto.id }, select: { unidade_principal_estoque: true } });
      if (!produto) throw recusa('efeito_sem_produto', 'o produto deste registro não existe nesta fazenda');
      await garantirMotivosSaidaPadrao(tx, clienteId);
      const motivos = await tx.motivoSaidaEstoque.findMany({ where: { cliente_id: clienteId, ativo: true }, select: { id: true, nome: true }, orderBy: [{ chave: 'asc' }, { id: 'asc' }] });
      const pedida = String(pedido.motivo ?? '').trim() || MOTIVOS_SAIDA_PADRAO[1];
      const motivo = motivos.find((/** @type {any} */ m) => m.nome.toLowerCase() === pedida.toLowerCase());
      if (!motivo) throw recusa('efeito_sem_motivo', `o Estoque não tem o motivo de saída "${pedida}" ativo; crie esse motivo no Estoque ou escolha outro no módulo`);
      const unidade = unidades.quantidade;
      return {
        motivo_id: motivo.id, data_saida: pedido.data ?? hoje, observacao: nota,
        itens: [{ produto_id: pedido.produto.id, local_estoque_id: pedido.deposito.id, unidade: unidade ? UNIDADE_NO_ESTOQUE[unidade] ?? unidade.toUpperCase() : unidadeEstoqueEfetiva(produto), quantidade: String(pedido.quantidade) }],
      };
    },
    /** O que ainda vale no destino, em palavras; nulo quando já foi desfeito lá. @param {any} tx @param {string} clienteId @param {string} id */
    emVigor: async (tx, clienteId, id) => {
      const ler = (/** @type {string} */ qual) => tx.saidaEstoque.findUnique({ where: { cliente_id_id: { cliente_id: clienteId, id: qual } }, select: { numero: true, status: true } });
      let s = await ler(id);
      // Restaurada da lixeira, a saída volta com outro código: segue-se até a que vale agora.
      for (let atual = id, voltas = 0; s?.status !== 'CONFIRMADA' && voltas < 50; voltas += 1) {
        const item = await tx.itemLixeira.findFirst({ where: { cliente_id: clienteId, entidade: 'SaidaEstoque', registro_id: atual, restaurado_como_id: { not: null } }, select: { restaurado_como_id: true }, orderBy: { excluido_em: 'desc' } });
        if (!item) break;
        atual = item.restaurado_como_id;
        s = await ler(atual);
      }
      return s?.status === 'CONFIRMADA' ? `a saída ${s.numero} deste registro já está no Estoque; exclua a saída lá e depois cancele aqui` : null;
    },
  },
});
const destinoDe = (/** @type {string} */ tipo) => /** @type {Record<string, any>} */ (DESTINOS)[tipo] ?? null;
/** Ligado de verdade: há tradutor para o destino, e a chave o cita. @param {string} tipo */
export const efeitoDeVerdade = (tipo) => Boolean(destinoDe(tipo)) && efeitoLigado(tipo);

const chaveDaProposta = (/** @type {string} */ chave) => `studio:${chave}`;
const ESTADO = Object.freeze(/** @type {Record<string, string>} */ ({ PENDENTE: 'proposto', CONFIRMANDO: 'proposto', CONFIRMADA: 'lancado', RECUSADA: 'recusado', VENCIDA: 'vencido', ENCERRADA: 'desfeito' }));

/**
 * O pedaço do armazém que cuida dos efeitos de verdade, na transação do registro. @param {{ tx: any, acesso: { clienteId: string } }} g @param {any} armazem
 */
export const efeitosNoMaike = ({ tx, acesso }, armazem) => {
  const cliente_id = acesso.clienteId;
  return {
    /** O simulado tem tabela própria, que só aceita simulado; o de verdade É a proposta: um lugar só diz se foi lançado. @param {string} id */
    efeitosDoRegistro: async (id) => {
      const propostas = await tx.propostaAutomacao.findMany({ where: { cliente_id, origem: id, automacao_id: null, chave: { startsWith: chaveDaProposta(`${id}:`) } }, orderBy: [{ createdAt: 'asc' }, { chave: 'asc' }] });
      return [...await armazem.efeitosDoRegistro(id), ...propostas.map((/** @type {any} */ p) => {
        const chave = p.chave.slice(chaveDaProposta('').length);
        const tipo = Object.entries(DESTINOS).find(([, d]) => d.operacao === p.operacao)?.[0] ?? p.operacao;
        return { chave, registro_id: id, integracao_id: chave.split(':')[1], tipo, modo: 'proposta', estado: ESTADO[p.situacao] ?? 'proposto', pedido: p.corpo, criado_em: p.createdAt.toISOString() };
      })];
    },
    /** @param {{ chave: string, tipo: string, pedido: any, unidades: Record<string, string>, campos: string[], registro: any, modulo: { id: string, nome: string, documento: any }, hoje: string }} e */
    proporEfeito: async ({ chave, tipo, pedido, unidades, campos, registro, modulo, hoje }) => {
      const destino = destinoDe(tipo);
      const op = buscarExecutavel(destino.operacao);
      const titulo = `${modulo.nome} nº ${registro.numero}`;
      const corpo = await destino.corpo({ tx, clienteId: cliente_id, empresaId: registro.empresa_id, pedido, unidades, hoje, nota: titulo });
      const pronto = montarPedido(op, { corpo, empresaId: registro.empresa_id, origem: 'studio' });
      // Só quem vê os campos citados vê a proposta. Campo que ninguém leva para fora, e que todos veem, não esconde nada.
      const deFora = new Set(fonteDoModulo({ id: modulo.id, versao: 1, documento: modulo.documento }, null).campos.map((/** @type {any} */ c) => c.id));
      const citados = campos.filter((id) => deFora.has(id) || !podeVerCampo(campoDe(modulo.documento, id) ?? {}, {}));
      await tx.propostaAutomacao.createMany({
        skipDuplicates: true,
        data: [{
          cliente_id, empresa_id: registro.empresa_id, operacao: op.id, titulo: titulo.slice(0, 160), url: pronto.url, corpo: pronto.pedido, fonte: `studio.${modulo.id}`, campos: citados,
          chave: chaveDaProposta(chave), origem: registro.id, vence_em: new Date(Date.now() + DIAS * DIA_MS),
        }],
      });
    },
    /** Cancelou o registro: a proposta sai da lista; o que já foi lançado precisa ser desfeito no destino antes. @param {any} e */
    desfazerProposta: async (e) => {
      const { count } = await tx.propostaAutomacao.updateMany({ where: { cliente_id, chave: chaveDaProposta(e.chave), situacao: 'PENDENTE' }, data: { situacao: 'ENCERRADA' } });
      if (count) return { impede: null };
      const p = await tx.propostaAutomacao.findUnique({ where: { cliente_id_chave: { cliente_id, chave: chaveDaProposta(e.chave) } } });
      if (p?.situacao === 'CONFIRMANDO') return { impede: 'o lançamento deste registro está sendo gravado agora; espere um instante e tente de novo' };
      const id = p?.situacao === 'CONFIRMADA' ? p.resultado?.registro?.id : null;
      const impede = id ? await destinoDe(e.tipo).emVigor(tx, cliente_id, id) : null;
      // Já desfeito no destino: a proposta também se encerra, com o que foi lançado guardado nela.
      if (id && !impede) await tx.propostaAutomacao.update({ where: { cliente_id_id: { cliente_id, id: p.id } }, data: { situacao: 'ENCERRADA' } });
      return { impede };
    },
  };
};
