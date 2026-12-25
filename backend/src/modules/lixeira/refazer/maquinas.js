/**
 * D-PROD-730 — a volta dos lançamentos de atividades e máquinas: ApontamentoAtividade, DiarioMaquina, ManutencaoBem,
 * PlanoManutencaoBem. Contrato em `../lixeiraRefazer.js`; o que foi guardado, em `processosArea/dadosParaLixeira.js`.
 *
 * O comando do módulo lança de novo com todas as conferências dele e, na MESMA transação (`aoGravar`), o lançamento novo
 * recebe o que o corpo não leva (quem lançou, quando, o custo do dia de máquina e de mão de obra), as ligações do serviço
 * passam para ele e o item sai da lixeira: ou volta o conjunto inteiro, ou nada.
 */

import { getPrismaClient } from '../../../database/prismaClient.js';
import { exigirAuthContext } from '../../../shared/auth/authContext.js';
import { porExtrasCrus } from '../../../plataforma/porta/camposExtras.js';
import { TELAS, acaoNaoPermitida, carregarAutorizacao, telaPermite } from '../../../shared/auth/autorizacaoTela.js';
import { AppError } from '../../../shared/errors/AppError.js';
import { TRANSACAO_CURTA, emTransacao } from '../../../shared/prisma/transacaoConcorrente.js';
import { registrarEvento } from '../../auditoria/auditService.js';
import { NOME_ANONIMO } from '../../conta/copiasDoNome.js';
import { dec } from '../../financeiro/decimalFinanceiro.js';
import { criarManutencao } from '../../manutencao/manutencaoBemService.js';
import { confirmar } from '../../patrimonio/abastecimentoService.js';
import { lancar } from '../../processosArea/apontamentoAtividadeService.js';
import { lancarAvulso } from '../../processosArea/apontamentoAvulsoService.js';
import { lancarDiario } from '../../processosArea/diarioMaquinaService.js';
import { bancoTemManutencao } from '../../manutencao/manutencaoBanco.js';
import { bancoTemMaquinasServico } from '../../processosArea/maquinasServicoBanco.js';
import { comLotesDeHoje } from './loteDeHoje.js';

/** @typedef {import('../lixeiraRefazer.js').Ajuda} Ajuda */
/** @typedef {import('../../processosArea/dadosParaLixeira.js').Restauracao} Restauracao */

const semVolta = (/** @type {string} */ mensagem) => new AppError('LIXEIRA_SEM_VOLTA', `Não dá para restaurar: ${mensagem}`);
const naoEncontrado = () => new AppError('LIXEIRA_ITEM_NOT_FOUND', 'este item não está mais na lixeira');

/**
 * Lança de novo pelo comando do módulo. `conservar` completa o registro novo na transação do comando e devolve os avisos.
 * @param {any} contexto @param {any} item @param {Ajuda} ajuda
 * @param {{ lancar: (dados: any, restauracao: Restauracao) => Promise<unknown>, conservar: (tx: any, id: string, dados: any) => Promise<string[]> }} p
 * @returns {Promise<{ id: string|null, avisos: string[] }>}
 */
const lancarDeNovo = async (contexto, item, ajuda, p) => {
  const cli = exigirAuthContext(contexto?.auth).clienteId;
  const guardado = await getPrismaClient().itemLixeira.findUnique({ where: { cliente_id_id: { cliente_id: cli, id: item.id } }, select: { situacao: true, dados: true } });
  if (guardado?.situacao === 'RESTAURADO') return { id: null, avisos: [] }; // outro pedido igual chegou antes
  const dados = /** @type {any} */ (guardado?.dados);
  if (!dados) throw naoEncontrado();
  /** @type {{ id: string|null, avisos: string[] }} */
  let feito = { id: null, avisos: [] };
  await p.lancar(dados, {
    aoGravar: async (tx, id) => {
      const atual = await ajuda.travar(tx, cli, item.id);
      if (!atual) throw naoEncontrado();
      feito = { id, avisos: await p.conservar(tx, id, dados) };
      await ajuda.concluir(contexto, tx, atual, id);
    },
  });
  return feito;
};

/** Se o registro que este usa também está na lixeira, ele volta antes. @param {string} cli @param {string[]} entidades @param {string|null|undefined} id @param {string} rotulo */
const exigirForaDaLixeira = async (cli, entidades, id, rotulo) => {
  if (!id) return;
  const outro = await getPrismaClient().itemLixeira.findFirst({
    where: { cliente_id: cli, entidade: { in: entidades }, registro_id: id, situacao: 'NA_LIXEIRA', expira_em: { gt: new Date() } },
    select: { id: true, nome: true, entidade: true },
  });
  if (outro) throw new AppError('LIXEIRA_RESTAURE_ANTES', `Restaure antes: ${rotulo} "${outro.nome}".`, { details: { item_id: outro.id, entidade: outro.entidade } });
};

/**
 * Quem lançou e quando: os do original, com o nome como está hoje no registro excluído (quem saiu da organização já
 * aparece ali como removido). Quem restaurou fica na auditoria.
 * @param {any} tx @param {string} cli @param {{ usuario_id: string, createdAt: string }} original @param {{ usuario_nome: string }|null} excluido
 */
const autoria = async (tx, cli, original, excluido) => {
  const usuario = excluido ? null : await tx.usuario.findFirst({ where: { cliente_id: cli, id: original.usuario_id }, select: { nome: true } });
  return { usuario_id: original.usuario_id, usuario_nome: excluido?.usuario_nome ?? usuario?.nome ?? NOME_ANONIMO, createdAt: new Date(original.createdAt) };
};

/**
 * O valor da saída é refeito pelo motor com o estoque de hoje: diz quando mudou (sem o valor, que nem todos podem ver).
 * @param {Array<{ produto_nome: string|null, valor: string|null }>} antes @param {Array<{ movimento: { valor_total: any } }>} agora
 */
const avisosDeCusto = (antes, agora) =>
  antes
    .filter((s, i) => s.valor !== null && dec(s.valor).minus(dec(agora[i].movimento.valor_total ?? 0)).abs().gte('0.01'))
    .map((s) => `O custo de "${s.produto_nome}" foi calculado de novo com o estoque de hoje.`);

/** As linhas gravadas de um registro, na ordem do corpo, com o valor de cada saída. */
const LINHAS_COM_VALOR = Object.freeze({ orderBy: { ordem: /** @type {const} */ ('asc') }, select: { movimento: { select: { valor_total: true } } } });

/**
 * As ligações do serviço (a atividade identificada pelo lançamento) passam do excluído para o que voltou: as máquinas, o
 * diário, as manutenções e a conclusão. As máquinas que a exclusão tirou do serviço voltam a ele.
 * @param {any} contexto @param {any} tx @param {string} cli @param {{ de: string, para: string, encerradas: string[] }} p
 */
const religarServico = async (contexto, tx, cli, { de, para, encerradas }) => {
  if (!(await bancoTemMaquinasServico(tx))) return [];
  const doServico = { where: { cliente_id: cli, servico_id: de }, data: { servico_id: para } };
  await tx.maquinaServico.updateMany(doServico);
  await tx.servicoConcluido.updateMany(doServico);
  await tx.diarioMaquina.updateMany(doServico);
  await tx.diarioMaquinaProduto.updateMany(doServico);
  await tx.abastecimentoBem.updateMany(doServico); // D-PROD-760
  await tx.diarioMaquina.updateMany({ where: { cliente_id: cli, origem_servico_id: de }, data: { origem_servico_id: para } });
  if (await bancoTemManutencao(tx)) await tx.manutencaoBem.updateMany(doServico);

  const avisos = [];
  const maquinas = encerradas.length
    ? await tx.maquinaServico.findMany({
        where: { cliente_id: cli, id: { in: encerradas } },
        select: { id: true, bem: { select: { nome: true, ativo: true } }, operador: { select: { ativo: true } } },
        orderBy: { id: 'asc' },
      })
    : [];
  for (const m of maquinas) {
    if (!m.bem.ativo || !m.operador.ativo) {
      avisos.push(`A máquina "${m.bem.nome}" não voltou para o serviço: ${m.bem.ativo ? 'o operador está inativo' : 'ela está inativa'} no cadastro.`);
      continue;
    }
    await tx.maquinaServico.update({ where: { cliente_id_id: { cliente_id: cli, id: m.id } }, data: { ativo: true, saiu_em: null }, select: { id: true } });
    await registrarEvento(contexto, { acao: 'update', entidade: 'MaquinaServico', entidadeId: m.id, dadosAnteriores: { servico_id: de, ativo: false }, dadosNovos: { servico_id: para, ativo: true } }, tx);
  }
  return avisos;
};

/** O que a atividade restaurada conserva do original. @param {any} contexto @param {string} cli @param {string} excluidoId */
const conservarAtividade = (contexto, cli, excluidoId) => async (/** @type {any} */ tx, /** @type {string} */ id, /** @type {any} */ { corpo, original, extras }) => {
  if (extras) await porExtrasCrus(tx, 'atividade', { clienteId: cli, id }, JSON.stringify(extras)); // D-PROD-875
  const doNovo = { cliente_id: cli, apontamento_atividade_id: id };
  const novo = await tx.apontamentoAtividade.findFirst({
    where: { cliente_id: cli, id },
    select: { medido_em: true, produtos: LINHAS_COM_VALOR, maquinas: { select: { ordem: true, medidor_tipo: true } } },
  });
  if (corpo.quantidade !== null && novo.medido_em !== original.medido_em) throw semVolta('este tipo de atividade agora é medido em outra unidade. Lance de novo.');
  for (const m of novo.maquinas) {
    const antes = original.maquinas[m.ordem - 1];
    if (corpo.maquinas[m.ordem - 1].leitura_final !== null && m.medidor_tipo !== antes.medidor_tipo) throw semVolta(`o medidor da máquina "${antes.nome}" mudou no cadastro. Lance de novo.`);
    const { medidor_tipo, medidor_unidade, custo_unitario } = antes;
    await tx.apontamentoAtividadeMaquina.updateMany({ where: { ...doNovo, ordem: m.ordem }, data: { medidor_tipo, medidor_unidade, custo_unitario } });
  }
  for (const [i, p] of original.mao_de_obra.entries()) {
    await tx.apontamentoAtividadeMaoObra.updateMany({ where: { ...doNovo, ordem: i + 1 }, data: { custo_unitario: p.custo_unitario } });
  }
  const excluido = await tx.apontamentoAtividade.findFirst({ where: { cliente_id: cli, id: excluidoId }, select: { usuario_nome: true } });
  await tx.apontamentoAtividade.update({
    where: { cliente_id_id: { cliente_id: cli, id } },
    data: { medido_em: original.medido_em, ...(await autoria(tx, cli, original, excluido)) },
    select: { id: true },
  });
  const avisos = await religarServico(contexto, tx, cli, { de: excluidoId, para: id, encerradas: original.maquinas_encerradas });
  return [...avisosDeCusto(original.saidas, novo.produtos), ...avisos];
};

/** O avulso e a etapa do planejamento: `etapa_id` decide. @type {import('../lixeiraRefazer.js').Refazer} */
const refazerAtividade = (contexto, item, chave, ajuda) => {
  const cli = exigirAuthContext(contexto?.auth).clienteId;
  return lancarDeNovo(contexto, item, ajuda, {
    lancar: async ({ corpo, processo_id, etapa_id }, restauracao) => {
      const aut = await carregarAutorizacao(contexto);
      const tela = etapa_id ? TELAS.PROCESSOS_AREA : TELAS.LANCAR_ATIVIDADE;
      const podeLancar = telaPermite(aut, tela, 'novo') || (Boolean(etapa_id) && telaPermite(aut, tela, 'salvar'));
      if (!telaPermite(aut, tela, 'excluir') || !podeLancar) throw acaoNaoPermitida({ tela: tela.tela, acao: 'restaurar', tipo: item.entidade });
      const entrada = { ...corpo, produtos: await comLotesDeHoje(getPrismaClient(), cli, corpo.produtos), operation_id: chave };
      if (!etapa_id) return lancarAvulso(contexto, entrada, restauracao);
      await exigirForaDaLixeira(cli, ['ProcessoArea'], processo_id, 'o planejamento');
      return lancar(contexto, processo_id, etapa_id, entrada, restauracao);
    },
    conservar: conservarAtividade(contexto, cli, item.registro_id),
  });
};

/** Quem abasteceu e quando, os do original, e os campos criados no MAK Studio (D-PROD-875). @param {any} tx @param {string} cli @param {string} id @param {any} original @param {any} [extras] */
const conservarAbastecimento = async (tx, cli, id, original, extras) => {
  if (extras) await porExtrasCrus(tx, 'abastecimento', { clienteId: cli, id }, JSON.stringify(extras));
  const novo = await tx.abastecimentoBem.update({
    where: { cliente_id_id: { cliente_id: cli, id } },
    data: { criado_por_usuario_id: original.usuario_id, createdAt: new Date(original.createdAt) },
    select: { movimentacao: { select: { valor_total: true } } },
  });
  return avisosDeCusto(original.saidas, [{ movimento: novo.movimentacao }]);
};

/** @type {Record<string, import('../lixeiraRefazer.js').Refazer>} */
export const REFAZER_MAQUINAS = {
  ApontamentoAtividade: refazerAtividade,
  ApontamentoEtapa: refazerAtividade,

  DiarioMaquina: (contexto, item, chave, ajuda) => {
    const cli = exigirAuthContext(contexto?.auth).clienteId;
    return lancarDeNovo(contexto, item, ajuda, {
      lancar: async ({ corpo, linhas }, restauracao) => {
        // Os serviços são lidos do registro excluído: se a atividade saiu e voltou, a ligação dele já passou para a nova.
        const d = await getPrismaClient().diarioMaquina.findFirst({ where: { cliente_id: cli, id: item.registro_id }, select: { servico_id: true, origem_servico_id: true } });
        if (!d) throw naoEncontrado();
        await exigirForaDaLixeira(cli, ['ApontamentoAtividade', 'ApontamentoEtapa'], d.servico_id, 'a atividade');
        await exigirForaDaLixeira(cli, ['ApontamentoAtividade', 'ApontamentoEtapa'], d.origem_servico_id, 'a atividade');
        return lancarDiario(contexto, { ...corpo, origem_servico_id: d.origem_servico_id, confirmar_salto: true, operation_id: chave }, { ...restauracao, linhas: await comLotesDeHoje(getPrismaClient(), cli, linhas) });
      },
      conservar: async (tx, id, { corpo, original }) => {
        // D-PROD-760: o abastecimento antigo do diário volta já como o registro único.
        if (corpo.tipo === 'abastecimento') return conservarAbastecimento(tx, cli, id, original);
        const excluido = await tx.diarioMaquina.findFirst({ where: { cliente_id: cli, id: item.registro_id }, select: { usuario_nome: true } });
        const novo = await tx.diarioMaquina.update({
          where: { cliente_id_id: { cliente_id: cli, id } },
          data: await autoria(tx, cli, original, excluido),
          select: { produtos: LINHAS_COM_VALOR },
        });
        return avisosDeCusto(original.saidas, novo.produtos);
      },
    });
  },

  // D-PROD-760: o abastecimento excluído no diário volta como um abastecimento novo, na mesma atividade.
  AbastecimentoBem: (contexto, item, chave, ajuda) => {
    const cli = exigirAuthContext(contexto?.auth).clienteId;
    return lancarDeNovo(contexto, item, ajuda, {
      lancar: async ({ corpo }, restauracao) => {
        const a = await getPrismaClient().abastecimentoBem.findFirst({ where: { cliente_id: cli, id: item.registro_id }, select: { servico_id: true } });
        if (!a) throw naoEncontrado();
        await exigirForaDaLixeira(cli, ['ApontamentoAtividade', 'ApontamentoEtapa'], a.servico_id, 'a atividade');
        const [{ lotes }] = corpo.lotes ? await comLotesDeHoje(getPrismaClient(), cli, [{ produto_id: corpo.produto_id, local_estoque_id: corpo.local_estoque_id, quantidade: corpo.quantidade, lotes: corpo.lotes }]) : [{ lotes: undefined }];
        const confirmado = { sem_leitura: corpo.medidor_leitura === null, confirmar_salto: true, confirmar_repetido: true };
        return confirmar(contexto, { ...corpo, ...(lotes ? { lotes } : {}), ...confirmado, operation_id: chave }, restauracao);
      },
      conservar: (tx, id, { original, extras }) => conservarAbastecimento(tx, cli, id, original, extras),
    });
  },

  ManutencaoBem: (contexto, item, chave, ajuda) => {
    const cli = exigirAuthContext(contexto?.auth).clienteId;
    return lancarDeNovo(contexto, item, ajuda, {
      lancar: async ({ corpo }, restauracao) => {
        await exigirForaDaLixeira(cli, ['PlanoManutencaoBem'], corpo.plano_id, 'o plano de manutenção');
        return criarManutencao(contexto, { ...corpo, itens: await comLotesDeHoje(getPrismaClient(), cli, corpo.itens), operation_id: chave }, restauracao);
      },
      conservar: async (tx, id, { corpo, original }) => {
        const excluido = await tx.manutencaoBem.findFirst({ where: { cliente_id: cli, id: item.registro_id }, select: { usuario_nome: true } });
        const novo = await tx.manutencaoBem.update({
          where: { cliente_id_id: { cliente_id: cli, id } },
          data: { medidor_unidade: original.medidor_unidade, ...(await autoria(tx, cli, original, excluido)) },
          select: { medidor_tipo: true, bem: { select: { nome: true } }, itens: LINHAS_COM_VALOR },
        });
        if (corpo.leitura !== null && novo.medidor_tipo !== original.medidor_tipo) throw semVolta(`o medidor da máquina "${novo.bem.nome}" mudou no cadastro. Lance de novo.`);
        return avisosDeCusto(original.saidas, novo.itens);
      },
    });
  },

  // Excluir só desliga o plano: a volta liga o mesmo, com a programação como está.
  PlanoManutencaoBem: async (contexto, item, _chave, ajuda) => {
    const cli = exigirAuthContext(contexto?.auth).clienteId;
    await emTransacao(TRANSACAO_CURTA, async (tx) => {
      await tx.$queryRaw`SELECT id FROM "PlanoManutencaoBem" WHERE cliente_id = ${cli} AND id = ${item.registro_id} FOR UPDATE`;
      const atual = await ajuda.travar(tx, cli, item.id);
      if (!atual) return;
      const { count } = await tx.planoManutencaoBem.updateMany({ where: { cliente_id: cli, id: item.registro_id }, data: { ativo: true } });
      if (count !== 1) throw semVolta('o plano não existe mais.');
      await ajuda.concluir(contexto, tx, atual, null);
    });
    return { id: null };
  },
};
