/**
 * Máquinas do serviço — as máquinas que trabalham num serviço em andamento e a conclusão do serviço.
 *
 * SERVIÇO = a atividade em andamento num pasto, identificada pelo 1º lançamento dela (`servico_id` = id do
 * ApontamentoAtividade). A fazenda, o pasto e o tipo saem SEMPRE do serviço gravado (`carregarServico`); o pasto e o
 * tipo do corpo só conferem o que a tela mostrou (divergiu = 422 `servico_divergente`).
 *
 * - Entrar no serviço (POST): a mesma máquina entra uma vez só ATIVA no mesmo serviço. Se já está, a resposta é a linha
 *   que existe (200), sem mudar nada nela ("entra na que existe"); nova, 201. O índice único parcial do banco
 *   (cliente_id, servico_id, bem_id) WHERE ativo é a rede da corrida: o P2002 é relido e devolvido como a existente.
 * - Trocar implemento ou responsável, ou sair do serviço (PATCH). Sair grava `ativo = false` e `saiu_em`; a linha
 *   nunca é apagada. Para voltar, um POST novo (uma linha nova).
 * - Concluir o serviço: um por serviço. Na mesma transação, as máquinas ativas saem do serviço. Concluir de novo
 *   devolve a conclusão que existe (200), sem mudar nada. O descanso do pasto conta da data da conclusão.
 * - Travas: o lançamento do serviço (FOR UPDATE) → Empresa (FOR SHARE, em `hojeDaEmpresa`) → a linha da máquina. A
 *   mesma ordem do avulso (o próprio lançamento → Empresa), então entrar, trocar, sair e concluir no mesmo serviço são
 *   um de cada vez.
 * - Tenant e usuário sempre de `contexto.auth` (R11). Linha ou serviço de outro tenant = não encontrado (sem oráculo).
 */

import { Prisma } from '@prisma/client';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { AppError } from '../../shared/errors/AppError.js';
import { MENSAGEM_CONFLITO_SEM_CHAVE, TRANSACAO_CURTA, emTransacao } from '../../shared/prisma/transacaoConcorrente.js';
import { getPrismaClient } from '../../database/prismaClient.js';
import { registrarEvento } from '../auditoria/auditService.js';
import { exigirEmpresaDoTenant } from '../gestao/gestaoComum.js';
import { agoraDoServidor, hojeDaEmpresa } from '../rebanhoLedger/rebanhoLedgerTempo.js';
import { buscarNomeDoUsuario } from './processoAreaRepository.js';
import { terminarEtapaDoServico } from './apontamentoAtividadeService.js';
import { exigirMaquinasServicoNoBanco, maquinaServicoInvalido } from './maquinasServicoBanco.js';
import { capacidadeTanqueL, carregarServico, dataPura, servicoConcluidoEm, validarBem, validarOperador } from './servicoComum.js';

/** @typedef {import('../../shared/auth/authContext.js').AuthContext} AuthContext */
/** @typedef {{ requestId: string, auth: AuthContext }} Contexto */
/** @typedef {import('./servicoComum.js').Servico} Servico */

/** Os campos da máquina do serviço que a API devolve (com o nome do bem e o implemento). */
const SELECAO_MAQUINA = Object.freeze({
  id: true,
  empresa_id: true,
  servico_id: true,
  area_id: true,
  area_nome: true,
  tipo_atividade_id: true,
  tipo_atividade_nome: true,
  bem_id: true,
  implemento_bem_id: true,
  operador_id: true,
  operador_nome: true,
  ativo: true,
  saiu_em: true,
  createdAt: true,
  bem: { select: { nome: true, codigo_frota: true } },
  implemento: { select: { nome: true, capacidade: true, capacidade_unidade: true } },
});

const SELECAO_CONCLUIDO = Object.freeze({
  id: true,
  empresa_id: true,
  servico_id: true,
  area_id: true,
  area_nome: true,
  tipo_atividade_id: true,
  tipo_atividade_nome: true,
  data: true,
  por_id: true,
  por_nome: true,
  observacao: true,
  createdAt: true,
});

/** @param {Date|null|undefined} d */
const instante = (d) => (d ? d.toISOString() : null);

/** A máquina do serviço no formato da API. @param {Record<string, any>} m */
export const comoMaquinaServicoPublica = (m) => ({
  id: m.id,
  empresa_id: m.empresa_id,
  servico_id: m.servico_id,
  area_id: m.area_id ?? null,
  area_nome: m.area_nome ?? null,
  tipo_atividade_id: m.tipo_atividade_id,
  tipo_atividade_nome: m.tipo_atividade_nome,
  bem_id: m.bem_id,
  bem_nome: m.bem?.nome ?? null,
  bem_codigo_frota: m.bem?.codigo_frota ?? null,
  implemento_bem_id: m.implemento_bem_id ?? null,
  implemento_nome: m.implemento?.nome ?? null,
  capacidade_tanque_l: capacidadeTanqueL(m.implemento),
  operador_id: m.operador_id,
  operador_nome: m.operador_nome,
  ativo: m.ativo,
  saiu_em: instante(m.saiu_em),
  criado_em: instante(m.createdAt),
});

/** A conclusão do serviço no formato da API. @param {Record<string, any>} s */
export const comoServicoConcluidoPublico = (s) => ({
  id: s.id,
  empresa_id: s.empresa_id,
  servico_id: s.servico_id,
  area_id: s.area_id ?? null,
  area_nome: s.area_nome ?? null,
  tipo_atividade_id: s.tipo_atividade_id,
  tipo_atividade_nome: s.tipo_atividade_nome,
  data: dataPura(s.data),
  por_id: s.por_id,
  por_nome: s.por_nome,
  observacao: s.observacao ?? null,
  criado_em: instante(s.createdAt),
});

/** O P2002 de uma unique do banco (a corrida perdida). @param {unknown} erro */
const ehUnicaViolada = (erro) => erro instanceof Prisma.PrismaClientKnownRequestError && erro.code === 'P2002';

/**
 * Trava o lançamento do serviço (FOR UPDATE): entrar, trocar, sair e concluir no mesmo serviço são um de cada vez.
 * @param {any} tx @param {string} cli @param {string} servicoId
 */
const travarServico = async (tx, cli, servicoId) => {
  await tx.$queryRaw`SELECT id FROM "ApontamentoAtividade" WHERE cliente_id = ${cli} AND id = ${servicoId} FOR UPDATE`;
};

/**
 * O pasto e o tipo do corpo têm de ser os do serviço (o corpo só confere o que a tela mostrou; o gravado é o do
 * serviço). `area_id` nulo bate com o serviço "Sem áreas".
 * @param {Servico} servico @param {{ area_id?: string|null, tipo_atividade_id: string }} entrada
 */
const exigirMesmoServico = (servico, entrada) => {
  const area = entrada.area_id ?? null;
  if (area !== servico.area_id) {
    throw maquinaServicoInvalido('servico_divergente', 'o pasto informado não é o do serviço', { field: 'area_id' });
  }
  if (entrada.tipo_atividade_id !== servico.tipo_atividade_id) {
    throw maquinaServicoInvalido('servico_divergente', 'o tipo de atividade informado não é o do serviço', { field: 'tipo_atividade_id' });
  }
};

/** Serviço já concluído: nenhuma escrita nas máquinas. @param {any} tx @param {string} cli @param {string} servicoId */
const exigirServicoAberto = async (tx, cli, servicoId) => {
  const concluido = await servicoConcluidoEm(tx, cli, servicoId);
  if (concluido) {
    throw maquinaServicoInvalido('servico_concluido', 'o serviço já foi concluído', { field: 'servico_id', concluido_em: dataPura(concluido.data) });
  }
};

/** O nome de quem grava (o do cadastro do usuário autenticado). @param {any} tx @param {AuthContext} auth */
const nomeDoUsuario = async (tx, auth) => {
  const u = await buscarNomeDoUsuario(tx, auth.clienteId, auth.usuarioId);
  return String(u?.nome || u?.login || auth.login || auth.usuarioId).trim().slice(0, 255);
};

/** A máquina ATIVA no serviço, se há. @param {any} db @param {string} cli @param {string} servicoId @param {string} bemId */
const buscarAtiva = (db, cli, servicoId, bemId) =>
  db.maquinaServico.findFirst({ where: { cliente_id: cli, servico_id: servicoId, bem_id: bemId, ativo: true }, select: SELECAO_MAQUINA });

/** A máquina do serviço no retrato da auditoria. @param {Record<string, any>} m */
const retratoDaMaquina = (m) => ({
  servico_id: m.servico_id,
  bem_id: m.bem_id,
  implemento_bem_id: m.implemento_bem_id ?? null,
  operador_id: m.operador_id,
  ativo: m.ativo,
});

// ---------------------------------------------------------------------------
// Máquinas do serviço
// ---------------------------------------------------------------------------

/**
 * As máquinas do serviço na fazenda: por padrão só as ativas; `incluir_inativas` traz também as que saíram.
 * @param {Contexto} contexto
 * @param {{ empresa_id: string, servico_id?: string, incluir_inativas?: boolean }} filtros
 */
export const listarMaquinasServico = async (contexto, filtros) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();
  await exigirMaquinasServicoNoBanco(prisma);
  const empresaId = await exigirEmpresaDoTenant(prisma, auth.clienteId, filtros.empresa_id);
  /** @type {Record<string, any>} */
  const where = { cliente_id: auth.clienteId, empresa_id: empresaId };
  if (filtros.servico_id) where.servico_id = String(filtros.servico_id);
  if (filtros.incluir_inativas !== true) where.ativo = true;
  const linhas = await prisma.maquinaServico.findMany({ where, select: SELECAO_MAQUINA, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
  return linhas.map(comoMaquinaServicoPublica);
};

/**
 * A máquina entra no serviço. Já ativa nele: devolve a que existe (`criada: false`), sem mudar nada.
 * @param {Contexto} contexto
 * @param {{ servico_id: string, area_id?: string|null, tipo_atividade_id: string, bem_id: string, implemento_bem_id?: string|null, operador_id: string, operador_nome?: string }} entrada
 * @returns {Promise<{ criada: boolean, maquina: ReturnType<typeof comoMaquinaServicoPublica> }>}
 */
export const entrarNoServico = async (contexto, entrada) => {
  const auth = exigirAuthContext(contexto?.auth);
  const cli = auth.clienteId;
  const servicoId = String(entrada.servico_id);
  const bemId = String(entrada.bem_id);
  try {
    return await emTransacao(
      TRANSACAO_CURTA,
      async (tx) => {
        await exigirMaquinasServicoNoBanco(tx);
        await travarServico(tx, cli, servicoId);
        const servico = await carregarServico(tx, cli, servicoId);
        exigirMesmoServico(servico, entrada);
        await exigirServicoAberto(tx, cli, servico.id);
        const empresaId = servico.empresa_id;
        await validarBem(tx, cli, empresaId, bemId, 'maquina', 'bem_id');
        const implementoId = entrada.implemento_bem_id ? String(entrada.implemento_bem_id) : null;
        if (implementoId) await validarBem(tx, cli, empresaId, implementoId, 'implemento', 'implemento_bem_id');
        const operador = await validarOperador(tx, cli, empresaId, String(entrada.operador_id));

        const existente = await buscarAtiva(tx, cli, servico.id, bemId);
        if (existente) return { criada: false, maquina: comoMaquinaServicoPublica(existente) };

        const criada = await tx.maquinaServico.create({
          data: {
            cliente_id: cli,
            empresa_id: empresaId,
            servico_id: servico.id,
            area_id: servico.area_id,
            area_nome: servico.area_nome,
            tipo_atividade_id: servico.tipo_atividade_id,
            tipo_atividade_nome: servico.tipo_atividade_nome,
            bem_id: bemId,
            implemento_bem_id: implementoId,
            operador_id: operador.id,
            operador_nome: operador.nome,
            ativo: true,
            usuario_id: auth.usuarioId,
            usuario_nome: await nomeDoUsuario(tx, auth),
          },
          select: SELECAO_MAQUINA,
        });
        await registrarEvento(contexto, { acao: 'create', entidade: 'MaquinaServico', entidadeId: criada.id, dadosNovos: retratoDaMaquina(criada) }, tx);
        return { criada: true, maquina: comoMaquinaServicoPublica(criada) };
      },
      {},
      MENSAGEM_CONFLITO_SEM_CHAVE
    );
  } catch (erro) {
    // A corrida perdida no índice único parcial: a outra entrada já gravou; esta "entra na que existe".
    if (ehUnicaViolada(erro)) {
      const existente = await buscarAtiva(getPrismaClient(), cli, servicoId, bemId);
      if (existente) return { criada: false, maquina: comoMaquinaServicoPublica(existente) };
    }
    throw erro;
  }
};

/** A máquina do serviço não foi achada neste tenant (sem oráculo). */
const maquinaServicoNaoEncontrada = () =>
  new AppError('APONTAMENTO_ATIVIDADE_NOT_FOUND', 'a máquina do serviço não foi encontrada', { details: { field: 'id', reason: 'maquina_servico_inexistente' } });

/**
 * Trocar o implemento ou o responsável, ou tirar a máquina do serviço (`ativo: false`). A fazenda vem da linha.
 * @param {Contexto} contexto
 * @param {string} id
 * @param {{ implemento_bem_id?: string|null, operador_id?: string, operador_nome?: string, ativo?: boolean }} entrada
 */
export const alterarMaquinaServico = async (contexto, id, entrada) => {
  const auth = exigirAuthContext(contexto?.auth);
  const cli = auth.clienteId;
  return emTransacao(
    TRANSACAO_CURTA,
    async (tx) => {
      await exigirMaquinasServicoNoBanco(tx);
      const achada = await tx.maquinaServico.findFirst({ where: { cliente_id: cli, id }, select: { id: true, servico_id: true } });
      if (!achada) throw maquinaServicoNaoEncontrada();
      // A ordem das travas: o serviço, depois a linha (relida sob a trava).
      await travarServico(tx, cli, achada.servico_id);
      await tx.$queryRaw`SELECT id FROM "MaquinaServico" WHERE cliente_id = ${cli} AND id = ${achada.id} FOR UPDATE`;
      const antes = await tx.maquinaServico.findFirst({ where: { cliente_id: cli, id: achada.id }, select: SELECAO_MAQUINA });
      if (!antes) throw maquinaServicoNaoEncontrada();

      const trocaImplemento = entrada.implemento_bem_id !== undefined;
      const trocaOperador = entrada.operador_id !== undefined;
      const sai = entrada.ativo !== undefined;
      if (!trocaImplemento && !trocaOperador && !sai) {
        throw maquinaServicoInvalido('corpo_vazio', 'diga o que muda: o implemento, o responsável ou a saída do serviço', { field: 'corpo' });
      }
      if (entrada.ativo === true) {
        throw maquinaServicoInvalido('reativar_pelo_post', 'para a máquina voltar ao serviço, faça a entrada de novo', { field: 'ativo' });
      }
      await exigirServicoAberto(tx, cli, antes.servico_id);
      if (!antes.ativo) throw maquinaServicoInvalido('maquina_fora_do_servico', 'a máquina já saiu do serviço', { field: 'id' });

      /** @type {Record<string, any>} */
      const campos = {};
      if (trocaImplemento) {
        const implementoId = entrada.implemento_bem_id ? String(entrada.implemento_bem_id) : null;
        if (implementoId) await validarBem(tx, cli, antes.empresa_id, implementoId, 'implemento', 'implemento_bem_id');
        campos.implemento_bem_id = implementoId;
      }
      if (trocaOperador) {
        const operador = await validarOperador(tx, cli, antes.empresa_id, String(entrada.operador_id));
        campos.operador_id = operador.id;
        campos.operador_nome = operador.nome;
      }
      if (sai) {
        campos.ativo = false;
        campos.saiu_em = agoraDoServidor();
      }
      const depois = await tx.maquinaServico.update({ where: { cliente_id_id: { cliente_id: cli, id: antes.id } }, data: campos, select: SELECAO_MAQUINA });
      await registrarEvento(
        contexto,
        { acao: 'update', entidade: 'MaquinaServico', entidadeId: antes.id, dadosAnteriores: retratoDaMaquina(antes), dadosNovos: retratoDaMaquina(depois) },
        tx
      );
      return comoMaquinaServicoPublica(depois);
    },
    {},
    MENSAGEM_CONFLITO_SEM_CHAVE
  );
};

// ---------------------------------------------------------------------------
// Serviços concluídos
// ---------------------------------------------------------------------------

/**
 * As conclusões da fazenda, a mais recente primeiro; filtros opcionais por serviço e por pasto.
 * @param {Contexto} contexto
 * @param {{ empresa_id: string, servico_id?: string, area_id?: string }} filtros
 */
export const listarServicosConcluidos = async (contexto, filtros) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();
  await exigirMaquinasServicoNoBanco(prisma);
  const empresaId = await exigirEmpresaDoTenant(prisma, auth.clienteId, filtros.empresa_id);
  /** @type {Record<string, any>} */
  const where = { cliente_id: auth.clienteId, empresa_id: empresaId };
  if (filtros.servico_id) where.servico_id = String(filtros.servico_id);
  if (filtros.area_id) where.area_id = String(filtros.area_id);
  const linhas = await prisma.servicoConcluido.findMany({ where, select: SELECAO_CONCLUIDO, orderBy: [{ data: 'desc' }, { createdAt: 'desc' }] });
  return linhas.map(comoServicoConcluidoPublico);
};

/** @param {any} db @param {string} cli @param {string} servicoId */
const buscarConclusao = (db, cli, servicoId) => db.servicoConcluido.findFirst({ where: { cliente_id: cli, servico_id: servicoId }, select: SELECAO_CONCLUIDO });

/**
 * Concluir o serviço. Quem conclui é o usuário autenticado (R11): `por_id` do corpo, se vier, tem de ser ele. As
 * máquinas ativas saem do serviço na mesma transação, e a etapa do planejamento termina com ele. Já concluído: devolve a conclusão que existe (`criada: false`).
 * @param {Contexto} contexto
 * @param {{ servico_id: string, area_id?: string|null, tipo_atividade_id: string, data: string, por_id?: string, por_nome?: string, observacao?: string|null }} entrada
 * @returns {Promise<{ criada: boolean, conclusao: ReturnType<typeof comoServicoConcluidoPublico> & { maquinas_encerradas: number } }>}
 */
export const concluirServico = async (contexto, entrada) => {
  const auth = exigirAuthContext(contexto?.auth);
  const cli = auth.clienteId;
  const servicoId = String(entrada.servico_id);
  try {
    return await emTransacao(
      TRANSACAO_CURTA,
      async (tx) => {
        await exigirMaquinasServicoNoBanco(tx);
        // R11: o "por" gravado é sempre o usuário logado. O corpo pode repetir quem a tela mostrou; outro é recusado
        // (não grava em silêncio uma conclusão "por" outra pessoa).
        if (entrada.por_id !== undefined && entrada.por_id !== auth.usuarioId) {
          throw maquinaServicoInvalido('por_divergente', 'quem conclui é o usuário que está logado', { field: 'por_id' });
        }
        const terminarEtapa = await terminarEtapaDoServico(contexto, tx, servicoId);
        await travarServico(tx, cli, servicoId);
        const servico = await carregarServico(tx, cli, servicoId);
        exigirMesmoServico(servico, entrada);
        const existente = await buscarConclusao(tx, cli, servico.id);
        if (existente) return { criada: false, conclusao: { ...comoServicoConcluidoPublico(existente), maquinas_encerradas: 0 } };

        const data = entrada.data;
        const { hoje } = await hojeDaEmpresa(tx, cli, servico.empresa_id);
        if (data > hoje) throw maquinaServicoInvalido('data_futura', 'a data da conclusão não pode ser depois de hoje', { field: 'data', data, hoje });
        const inicio = dataPura(servico.data);
        if (inicio && data < inicio) {
          throw maquinaServicoInvalido('data_antes_servico', 'a data da conclusão não pode ser antes do início do serviço', { field: 'data', data, inicio });
        }

        const observacao = typeof entrada.observacao === 'string' && entrada.observacao.trim() ? entrada.observacao.trim().toUpperCase() : null;
        const criada = await tx.servicoConcluido.create({
          data: {
            cliente_id: cli,
            empresa_id: servico.empresa_id,
            servico_id: servico.id,
            area_id: servico.area_id,
            area_nome: servico.area_nome,
            tipo_atividade_id: servico.tipo_atividade_id,
            tipo_atividade_nome: servico.tipo_atividade_nome,
            data: new Date(`${data}T00:00:00.000Z`),
            por_id: auth.usuarioId,
            por_nome: await nomeDoUsuario(tx, auth),
            observacao,
          },
          select: SELECAO_CONCLUIDO,
        });
        const ativas = await tx.maquinaServico.findMany({ where: { cliente_id: cli, servico_id: servico.id, ativo: true }, select: { id: true }, orderBy: { id: 'asc' } });
        if (ativas.length) {
          await tx.maquinaServico.updateMany({
            where: { cliente_id: cli, id: { in: ativas.map((m) => m.id) }, ativo: true },
            data: { ativo: false, saiu_em: agoraDoServidor() },
          });
        }
        await registrarEvento(
          contexto,
          {
            acao: 'create',
            entidade: 'ServicoConcluido',
            entidadeId: criada.id,
            dadosNovos: { servico_id: servico.id, data, observacao, maquinas_encerradas: ativas.map((m) => m.id) },
          },
          tx
        );
        await terminarEtapa();
        return { criada: true, conclusao: { ...comoServicoConcluidoPublico(criada), maquinas_encerradas: ativas.length } };
      },
      {},
      MENSAGEM_CONFLITO_SEM_CHAVE
    );
  } catch (erro) {
    // A corrida perdida na unique (cliente_id, servico_id): a outra conclusão já gravou.
    if (ehUnicaViolada(erro)) {
      const existente = await buscarConclusao(getPrismaClient(), cli, servicoId);
      if (existente) return { criada: false, conclusao: { ...comoServicoConcluidoPublico(existente), maquinas_encerradas: 0 } };
    }
    throw erro;
  }
};
