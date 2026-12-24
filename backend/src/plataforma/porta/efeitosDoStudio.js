/**
 * O que um registro do MAK Studio faz noutro módulo (D-PROD-775): ao ser confirmado, ele deixa um LANÇAMENTO PRONTO, igual ao
 * que as automações deixam. Nada é gravado no destino daqui: quem grava é a rota real, com a sessão de quem confirmar.
 * Um destino só entra em `DESTINOS` com o tradutor dele, e só vale com a chave `MAK_STUDIO_EFEITOS_LIGADOS`.
 */
import { unidadeEscrita } from '../../../../compartilhado/plataforma/index.js';
import { casasDaMoedaDaEmpresa } from '../../shared/casasDaMoeda.js';
import { MOTIVOS_SAIDA_PADRAO, garantirMotivosSaidaPadrao } from '../../modules/estoqueSaidas/motivoSaidaEstoqueService.js';
import { CASAS_QUANTIDADE, arredondar } from '../../modules/financeiro/decimalFinanceiro.js';
import { SELECT_CONVERSOES, unidadeEstoqueEfetiva } from '../../modules/produtos/produtoUnidadesConversao.js';
import { chaveDaProposta, operacaoDoDestino, seguraPorDesligado, tipoDaProposta } from './destinosDoStudio.js';
import { buscarExecutavel, montarPedido } from './executorDeOperacoes.js';
import { portaMaike } from './portaMaike.js';
import { efeitoLigado } from './studioLigado.js';

/** O registro já aconteceu: a pessoa tem tempo para confirmar, e a proposta não fica para sempre. */
const DIAS = 90;
const DIA_MS = 86_400_000;
/** O banco não guarda o ano 10000. */
const ULTIMO_DIA = Date.parse('9999-12-31T00:00:00.000Z');
/** Depois disto a confirmação ficou pela metade, e a lista de lançamentos prontos a oferece de novo. */
const PRESA_MS = 2 * 60_000;
const recusa = (/** @type {string} */ motivo, /** @type {string} */ mensagem) => portaMaike.recusa(motivo, mensagem, null, { especie: 'conflito' });
/** O número como o destino o guarda; o que some no arredondamento não vira lançamento de nada. @param {any} valor @param {number} casas @param {string} motivo @param {string} mensagem */
const numeroNoDestino = (valor, casas, motivo, mensagem) => {
  const n = arredondar(valor, casas);
  if (!n.gt(0)) throw recusa(motivo, mensagem);
  return n.toFixed();
};

const semAcento = (/** @type {any} */ v) => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toUpperCase();
/** Como se escreve por extenso → a sigla do Estoque. O resto sai do cadastro de Unidades do cliente. */
const SIGLAS = Object.freeze(/** @type {Record<string, string>} */ ({ QUILO: 'KG', QUILOS: 'KG', QUILOGRAMA: 'KG', TONELADA: 'T', TONELADAS: 'T', LITRO: 'L', LITROS: 'L', UNIDADE: 'UN', UNIDADES: 'UN' }));
/**
 * A unidade como o produto a conhece: a sigla escrita, a do nome dela no cadastro, ou "m³" e "m3", que são a mesma. Se o produto não
 * aceita nenhuma, vai a que está escrita, e a rota do Estoque diz que ele não a tem.
 * @param {string} escrita @param {any} produto @param {Array<{ sigla: string, descricao: string }>} cadastro
 */
const unidadeNoProduto = (escrita, produto, cadastro) => {
  const nome = semAcento(escrita);
  const aceitas = new Set([unidadeEstoqueEfetiva(produto), ...produto.unidadesConversao.map((/** @type {any} */ c) => c.sigla)]);
  const possiveis = [escrita.trim().toUpperCase(), unidadeEscrita(escrita.trim()).toUpperCase(), nome.replace('²', '2').replace('³', '3'), SIGLAS[nome], ...cadastro.filter((u) => semAcento(u.descricao) === nome).map((u) => u.sigla.trim().toUpperCase())].filter(Boolean);
  return possiveis.find((u) => aceitas.has(u)) ?? possiveis[0];
};

/** O registro que vale hoje no destino, seguindo as voltas da lixeira (o que é restaurado volta com outro código) e o que `proximo` disser. */
const seguir = async (/** @type {any} */ tx, /** @type {string} */ clienteId, /** @type {string} */ id, /** @type {string[]} */ entidades, /** @type {(id: string) => Promise<any>} */ ler, /** @type {(r: any) => boolean} */ vale, /** @type {(id: string) => Promise<string|null>} */ proximo = async () => null) => {
  let r = await ler(id);
  for (let atual = id, voltas = 0; !(r && vale(r)) && voltas < 50; voltas += 1) {
    const item = await tx.itemLixeira.findFirst({ where: { cliente_id: clienteId, entidade: { in: entidades }, registro_id: atual, restaurado_como_id: { not: null } }, select: { restaurado_como_id: true }, orderBy: { excluido_em: 'desc' } });
    const outro = item?.restaurado_como_id ?? await proximo(atual);
    if (!outro || outro === atual) return null;
    atual = outro;
    r = await ler(atual);
  }
  return r && vale(r) ? r : null;
};
const noDestino = (/** @type {{ id: string, numero?: any }} */ r) => ({ id: r.id, numero: r.numero === undefined || r.numero === null ? null : String(r.numero) });

/** @typedef {{ tx: any, clienteId: string, empresaId: string, pedido: any, unidades: Record<string, string>, hoje: string, nota: string }} ParaTraduzir */
/** @typedef {{ frase: string, id: string, numero: string|null, rascunho?: boolean }} NoDestino o que vale lá, em palavras, com o código e o número de agora; `rascunho`: ainda falta alguém confirmar lá também */

/** @param {'RECEBER'|'PAGAR'} direcao */
const noFinanceiro = (direcao) => ({
  /** Nasce como rascunho: sem título, sem baixa e sem mexer em nada que já existe. Quem o confirma é o Financeiro. @param {ParaTraduzir} p */
  corpo: async ({ tx, clienteId, empresaId, pedido, nota }) => {
    const valor = numeroNoDestino(pedido.valor, await casasDaMoedaDaEmpresa(tx, clienteId, empresaId), 'efeito_sem_valor', 'o valor deste registro é menor que um centavo');
    const vencimento = pedido.vencimento ?? pedido.data;
    if (vencimento < pedido.data) throw recusa('efeito_vencimento', 'o vencimento vem antes da data do lançamento; corrija o registro');
    const descricao = String(pedido.descricao ?? '').trim();
    return {
      direcao, conteudo: 'SEM_PRODUTOS', condicao: vencimento === pedido.data ? 'AVISTA' : 'PRAZO', parceiro_id: pedido.parceiro.id, data_emissao: pedido.data,
      descricao: [...(descricao ? `${[...descricao].slice(0, 380).join('')} (${nota})` : nota)].slice(0, 500).join(''), valor_bruto: valor, rateio_modo: 'PERCENTUAL',
      rateios: [{ natureza_id: pedido.natureza.id, ...(pedido.centro_custo ? { centro_custo_id: pedido.centro_custo.id } : {}), ...(pedido.centro_resultado ? { centro_resultado_id: pedido.centro_resultado.id } : {}), percentual: '100' }],
      parcelas: [{ vencimento, valor }],
    };
  },
  /** @param {any} tx @param {string} clienteId @param {string} id @returns {Promise<NoDestino|null>} */
  emVigor: async (tx, clienteId, id) => {
    const op = await seguir(
      tx, clienteId, id, ['OperacaoFinanceira', 'OperacaoFinanceiraRascunho'],
      (qual) => tx.operacaoFinanceira.findUnique({ where: { cliente_id_id: { cliente_id: clienteId, id: qual } }, select: { id: true, numero: true, status: true, excluido_em: true } }),
      (r) => !r.excluido_em && ['RASCUNHO', 'CONFIRMADO'].includes(r.status),
      // Retificado no Financeiro: quem vale é o documento novo.
      async (qual) => (await tx.operacaoFinanceiraEvento.findFirst({ where: { cliente_id: clienteId, operacao_id: qual, operacao_nova_id: { not: null } }, select: { operacao_nova_id: true }, orderBy: { createdAt: 'desc' } }))?.operacao_nova_id ?? null,
    );
    if (!op) return null;
    const rascunho = op.status === 'RASCUNHO';
    return { ...noDestino(op), rascunho, frase: `a ${direcao === 'RECEBER' ? 'receita' : 'despesa'} ${op.numero} deste registro já está no Financeiro${rascunho ? ', como rascunho; descarte o rascunho' : '; exclua ou cancele o lançamento'} lá e depois cancele aqui` };
  },
});

const DESTINOS = Object.freeze({
  'financeiro.receita': noFinanceiro('RECEBER'),
  'financeiro.despesa': noFinanceiro('PAGAR'),
  'manutencao.tarefa': {
    /** Uma manutenção aberta da máquina. O responsável vai na coluna quando é usuário ativo da conta; escrito, ou de quem já saiu, vai na observação. @param {ParaTraduzir} p */
    corpo: async ({ tx, clienteId, pedido, hoje, nota }) => {
      const descricao = String(pedido.descricao).trim();
      if ([...descricao].length > 2000) throw recusa('efeito_texto_longo', 'o que fazer na manutenção passa de 2.000 letras; resuma e tente de novo');
      const { responsavel: quem } = pedido;
      const usuario = quem?.id ? await tx.usuario.findFirst({ where: { cliente_id: clienteId, id: String(quem.id), ativo: true }, select: { id: true } }) : null;
      const nome = usuario ? '' : String(quem?.rotulo ?? quem ?? '').trim();
      return {
        bem_id: pedido.maquina.id, tipo: pedido.tipo === 'Preventiva' ? 'PREVENTIVA' : 'CORRETIVA', descricao, data: pedido.data ?? hoje,
        ...(usuario ? { responsavel_usuario_id: usuario.id } : {}),
        // A observação tem até 2.000 letras: um nome comprido não derruba o lançamento.
        observacao: [nome ? `Responsável: ${[...nome].slice(0, 200).join('')}` : '', nota].filter(Boolean).join(' · '),
      };
    },
    /** @param {any} tx @param {string} clienteId @param {string} id @returns {Promise<NoDestino|null>} */
    emVigor: async (tx, clienteId, id) => {
      const m = await seguir(
        tx, clienteId, id, ['ManutencaoBem'],
        (qual) => tx.manutencaoBem.findUnique({ where: { cliente_id_id: { cliente_id: clienteId, id: qual } }, select: { id: true, excluido_em: true, data: true, bem: { select: { nome: true } } } }), (r) => !r.excluido_em,
      );
      return m ? { ...noDestino(m), frase: `a manutenção de ${m.bem.nome} em ${m.data.toISOString().slice(0, 10).split('-').reverse().join('/')}, deste registro, já está lançada; exclua a manutenção lá e depois cancele aqui` } : null;
    },
  },
  'estoque.saida': {
    /** Um registro, uma saída: com lista de itens, cada item é uma linha dela, e a rota grava todas ou nenhuma. @param {ParaTraduzir} p */
    corpo: async ({ tx, clienteId, empresaId, pedido, unidades, hoje, nota }) => {
      const { itens, ...cabecalho } = pedido;
      const linhas = (itens ?? [{}]).map((/** @type {any} */ i) => ({ ...cabecalho, ...i }));
      const onde = (/** @type {number} */ i) => (itens ? ` no item ${i + 1}` : '');
      const produtos = new Map((await tx.produto.findMany({ where: { cliente_id: clienteId, empresa_id: empresaId, id: { in: linhas.map((/** @type {any} */ l) => l.produto.id) } }, select: { id: true, unidade_principal_estoque: true, unidadesConversao: SELECT_CONVERSOES } })).map((/** @type {any} */ p) => [p.id, p]));
      await garantirMotivosSaidaPadrao(tx, clienteId);
      const motivos = await tx.motivoSaidaEstoque.findMany({ where: { cliente_id: clienteId, ativo: true }, select: { id: true, nome: true }, orderBy: [{ chave: 'asc' }, { id: 'asc' }] });
      const pedida = String(pedido.motivo ?? '').trim() || MOTIVOS_SAIDA_PADRAO[1];
      const motivo = motivos.find((/** @type {any} */ m) => m.nome.toLowerCase() === pedida.toLowerCase());
      if (!motivo) throw recusa('efeito_sem_motivo', `o Estoque não tem o motivo de saída "${pedida}" ativo; crie esse motivo no Estoque ou escolha outro no módulo`);
      const cadastro = await tx.unidadeMedida.findMany({ where: { cliente_id: clienteId, ativo: true }, select: { sigla: true, descricao: true } });
      return {
        motivo_id: motivo.id, data_saida: pedido.data ?? hoje, observacao: nota,
        itens: linhas.map((/** @type {any} */ l, /** @type {number} */ i) => {
          const produto = produtos.get(l.produto.id);
          if (!produto) throw recusa('efeito_sem_produto', `o produto deste registro${onde(i)} não existe nesta fazenda`);
          const escrita = unidades.quantidade ?? (String(l.unidade ?? '').trim() || null);
          const unidade = escrita ? unidadeNoProduto(escrita, produto, cadastro) : unidadeEstoqueEfetiva(produto);
          if ([...unidade].length > 8) throw recusa('efeito_sem_unidade', `o Estoque não tem a unidade "${escrita}"${onde(i)}; use a sigla dela, como está no cadastro de Unidades`);
          return { produto_id: l.produto.id, local_estoque_id: l.deposito.id, unidade, quantidade: numeroNoDestino(l.quantidade, CASAS_QUANTIDADE, 'efeito_sem_quantidade', `a quantidade${onde(i)} é menor do que o Estoque consegue guardar`) };
        }),
      };
    },
    /** @param {any} tx @param {string} clienteId @param {string} id @returns {Promise<NoDestino|null>} */
    emVigor: async (tx, clienteId, id) => {
      const s = await seguir(tx, clienteId, id, ['SaidaEstoque'], (qual) => tx.saidaEstoque.findUnique({ where: { cliente_id_id: { cliente_id: clienteId, id: qual } }, select: { id: true, numero: true, status: true } }), (r) => r.status === 'CONFIRMADA');
      return s ? { ...noDestino(s), frase: `a saída ${s.numero} deste registro já está no Estoque; exclua a saída lá e depois cancele aqui` } : null;
    },
  },
});
const destinoDe = (/** @type {string} */ tipo) => /** @type {Record<string, any>} */ (DESTINOS)[tipo] ?? null;
/** Ligado de verdade: há tradutor para o destino, e a chave o cita. @param {string} tipo */
export const efeitoDeVerdade = (tipo) => Boolean(destinoDe(tipo)) && efeitoLigado(tipo);

const ESTADO = Object.freeze(/** @type {Record<string, string>} */ ({ PENDENTE: 'proposto', CONFIRMANDO: 'proposto', CONFIRMADA: 'lancado', RECUSADA: 'recusado', VENCIDA: 'vencido', ENCERRADA: 'desfeito' }));

/**
 * O pedaço do armazém que cuida dos efeitos de verdade, na transação do registro. @param {{ tx: any, acesso: { clienteId: string } }} g @param {any} armazem
 */
export const efeitosNoMaike = ({ tx, acesso }, armazem) => {
  const cliente_id = acesso.clienteId;
  /**
   * O lançamento marcado, com a situação de agora: quem o exclui, retifica ou restaura faz isso no destino, e a marca acompanha aqui.
   * O código guardado leva direto a ele. @param {any} x
   */
  const conferirNoDestino = async ({ destino, ...x }) => {
    const la = await destinoDe(x.tipo)?.emVigor(tx, cliente_id, destino.id) ?? null;
    const agora = { estado: la ? 'feito' : 'desfeito', destino_id: la?.id ?? destino.id, destino_numero: la ? la.numero : destino.numero };
    if (agora.estado !== x.estado || agora.destino_id !== destino.id || agora.destino_numero !== destino.numero) await tx.registroStudioEfeito.updateMany({ where: { cliente_id, chave: x.chave, modo: 'real' }, data: agora });
    return { ...x, modo: 'proposta', estado: la ? 'lancado' : 'desfeito', ...(la?.rascunho ? { rascunho: true } : {}), destino: { id: agora.destino_id, numero: agora.destino_numero } };
  };
  return {
    /**
     * O simulado e o que já entrou no destino moram na tabela do Studio; o que ainda espera, ou entrou antes de ela guardar isso
     * (D-PROD-869), é a proposta. Para fora, o que é de verdade continua dizendo `proposta`: é o que o aplicativo já instalado lê.
     * @param {string} id
     */
    efeitosDoRegistro: async (id) => {
      const guardados = await armazem.efeitosDoRegistro(id);
      const [simulados, reais] = [true, false].map((s) => guardados.filter((/** @type {any} */ x) => (x.modo === 'simulado') === s));
      const propostas = await tx.propostaAutomacao.findMany({ where: { cliente_id, origem: id, automacao_id: null, chave: { startsWith: chaveDaProposta(`${id}:`) } }, orderBy: [{ createdAt: 'asc' }, { chave: 'asc' }] });
      const marcados = new Set(reais.map((/** @type {any} */ x) => x.chave));
      return [...simulados, ...await Promise.all(reais.map(conferirNoDestino)), ...await Promise.all(propostas.filter((/** @type {any} */ p) => !marcados.has(p.chave.slice(chaveDaProposta('').length))).map(async (/** @type {any} */ p) => {
        const chave = p.chave.slice(chaveDaProposta('').length);
        const tipo = tipoDaProposta(p);
        // Já lançado, quem diz se ainda vale é o destino: pode ter sido excluído lá, ou voltado da lixeira. Só se lê de um registro por vez.
        const lancado = ['CONFIRMADA', 'ENCERRADA'].includes(p.situacao) ? p.resultado?.registro?.id : null;
        const la = lancado ? await destinoDe(tipo)?.emVigor(tx, cliente_id, lancado) : null;
        const parada = p.situacao === 'PENDENTE' && (seguraPorDesligado(p) ? 'desligado' : p.vence_em <= new Date() ? 'vencido' : null);
        const estado = lancado ? (la ? 'lancado' : 'desfeito') : parada || (ESTADO[p.situacao] ?? 'proposto');
        return { chave, registro_id: id, integracao_id: chave.split(':')[1], tipo, modo: 'proposta', estado, ...(la?.rascunho ? { rascunho: true } : {}), pedido: p.corpo, criado_em: p.createdAt.toISOString() };
      }))];
    },
    /** @param {{ chave: string, tipo: string, pedido: any, unidades: Record<string, string>, campos: string[], registro: any, modulo: { id: string, nome: string, documento: any }, hoje: string }} e */
    proporEfeito: async ({ chave, tipo, pedido, unidades, campos, registro, modulo, hoje }) => {
      const destino = destinoDe(tipo);
      const op = buscarExecutavel(operacaoDoDestino(tipo));
      const titulo = `${modulo.nome} nº ${registro.numero}`;
      const corpo = await destino.corpo({ tx, clienteId: cliente_id, empresaId: registro.empresa_id, pedido, unidades, hoje, nota: titulo });
      const pronto = montarPedido(op, { corpo, empresaId: registro.empresa_id, origem: 'studio' });
      // Marcado para mais tarde, o prazo conta do dia dele: antes, o destino nem aceitaria.
      const partida = Math.max(Date.now(), Date.parse(pedido.data ?? hoje) || 0);
      await tx.propostaAutomacao.createMany({
        skipDuplicates: true,
        data: [{
          cliente_id, empresa_id: registro.empresa_id, operacao: op.id, titulo: titulo.slice(0, 160), url: pronto.url, corpo: pronto.pedido, fonte: `studio.${modulo.id}`, campos, // só quem vê todos estes campos vê a proposta
          chave: chaveDaProposta(chave), origem: registro.id, vence_em: new Date(Math.min(partida + DIAS * DIA_MS, ULTIMO_DIA)),
        }],
      });
    },
    /** Cancelou o registro: a proposta sai da lista; o que já foi lançado precisa ser desfeito no destino antes. @param {any} e */
    desfazerProposta: async (e) => {
      const { count } = await tx.propostaAutomacao.updateMany({ where: { cliente_id, chave: chaveDaProposta(e.chave), situacao: 'PENDENTE' }, data: { situacao: 'ENCERRADA' } });
      if (count) return { impede: null };
      const p = await tx.propostaAutomacao.findUnique({ where: { cliente_id_chave: { cliente_id, chave: chaveDaProposta(e.chave) } } });
      const real = await tx.registroStudioEfeito.findUnique({ where: { cliente_id_chave: { cliente_id, chave: e.chave } }, select: { destino_id: true } });
      if (p?.situacao === 'CONFIRMANDO' && !real?.destino_id) {
        const presa = p.decidida_em && p.decidida_em.getTime() < Date.now() - PRESA_MS;
        return { impede: presa ? 'a confirmação do lançamento deste registro ficou pela metade; abra os lançamentos prontos e confirme de novo (não grava duas vezes)' : 'o lançamento deste registro está sendo gravado agora; espere um instante e tente de novo' };
      }
      const id = real?.destino_id ?? (p?.situacao === 'CONFIRMADA' ? p.resultado?.registro?.id : null);
      const impede = id ? (await destinoDe(e.tipo)?.emVigor(tx, cliente_id, id))?.frase ?? null : null;
      // Já desfeito no destino: a proposta também se encerra, com o que foi lançado guardado nela.
      if (id && !impede && p) await tx.propostaAutomacao.update({ where: { cliente_id_id: { cliente_id, id: p.id } }, data: { situacao: 'ENCERRADA' } });
      return { impede };
    },
  };
};
