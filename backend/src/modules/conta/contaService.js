/**
 * Exclusão de conta e de organização dentro do app (D-PROD-512).
 *
 * Exigência das lojas de aplicativos: quem cria conta no app pode excluí-la no
 * app. Aqui NADA é apagado fisicamente — a conta é ANONIMIZADA, porque os
 * lançamentos da organização (movimentações, pesagens, nascimentos, mortes,
 * compras e vendas, rebanho, estoque, manejos, financeiro…) apontam para o
 * `Usuario` por FK composta `(cliente_id, id)` como autor e têm de continuar
 * funcionando. O autor passa a aparecer como "Usuário removido".
 *
 * Regras:
 *  - o ator e o tenant vêm SEMPRE do `auth_context`; nunca do corpo;
 *  - autoexclusão: qualquer conta autenticada, SEM consultar `Permissao`/menu;
 *  - o DONO da organização (`Cliente.dono_usuario_id`, ou o primeiro administrador ativo enquanto nulo) não exclui a
 *    própria conta (409 `CONTA_DONO_NAO_EXCLUI`), e a organização só é excluída por ele (403 `CONTA_APENAS_DONO` para
 *    outro administrador); ele transfere a propriedade (`POST /conta/organizacao/transferir-propriedade`);
 *  - o ÚNICO administrador ativo da organização não exclui a própria conta
 *    (409 `CONTA_ULTIMO_ADMINISTRADOR`): o dono transfere a propriedade a outro
 *    usuário (que vira administrador) ou exclui a organização (não há rota de papel, D-PROD-71);
 *  - excluir a organização: só `papel_tenant = 'administrador'` (relido do banco
 *    na transação) e com o NOME da organização digitado (espaços normalizados,
 *    caixa ignorada, acentos conferem);
 *  - idempotente: repetir devolve sucesso sem efeito (pela API a segunda
 *    chamada já nem autentica — o token morreu na primeira);
 *  - tudo numa transação, com a auditoria (só ids, ação e data, sem dado pessoal).
 */

import { getPrismaClient } from '../../database/prismaClient.js';
import { AppError, usuarioNotFound } from '../../shared/errors/AppError.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { revogarSessoesCliente } from '../../shared/auth/sessaoEpoca.js';
import { PAPEL_ADMIN_TENANT, exigirAdminTenant } from '../../shared/auth/exigirAdminTenant.js';
import { registrarEvento, registrarEventoDeSistema, registrarEventosEmLote } from '../auditoria/auditService.js';
import {
  anonimizarUsuario,
  buscarUsuarioDaConta,
  gravarNovoDono,
  listarCandidatosAoDono,
  listarUsuariosNaoExcluidos,
  marcarClienteExcluido,
  obterDonoEfetivo,
  reabrirCliente,
  travarAdministradoresAtivos,
  travarCliente,
} from './contaRepository.js';
import { lerNomesDaPessoa, removerCopiasDoNome } from './copiasDoNome.js';
import { DIA_MS, DIAS_NA_LIXEIRA } from '../lixeira/lixeiraTipos.js';
import { TRANSACAO_LONGA } from '../../shared/prisma/transacaoConcorrente.js';

/** Palavra que a pessoa digita para confirmar a exclusão da PRÓPRIA conta. */
export const PALAVRA_DE_CONFIRMACAO = 'EXCLUIR';

export const MENSAGEM_ULTIMO_ADMINISTRADOR =
  'Você é o único administrador desta organização. Antes de excluir a sua conta, peça ao dono da organização para transferir a propriedade a outro usuário (que passa a ser administrador) ou para excluir a organização.';

export const MENSAGEM_SO_DONO_EXCLUI = 'Só o dono da organização pode excluí-la.';
export const MENSAGEM_SO_DONO_TRANSFERE = 'Só o dono da organização pode transferir a propriedade.';
export const MENSAGEM_DONO_NAO_EXCLUI_CONTA =
  'Você é o dono da organização. Transfira a propriedade para outro usuário ou exclua a organização antes de excluir sua conta.';
const MENSAGEM_DESTINO_INVALIDO = 'Escolha outro usuário ativo da organização para receber a propriedade.';

const confirmacaoInvalida = () =>
  new AppError('CONTA_CONFIRMACAO_INVALIDA', `confirmação inválida: digite ${PALAVRA_DE_CONFIRMACAO} para excluir a conta`);
const nomeInvalido = () =>
  new AppError('CONTA_ORGANIZACAO_NOME_INVALIDO', 'o nome digitado não confere com o nome da organização');
const donoNaoExcluiConta = () => new AppError('CONTA_DONO_NAO_EXCLUI', MENSAGEM_DONO_NAO_EXCLUI_CONTA);
const apenasDono = (mensagem) => new AppError('CONTA_APENAS_DONO', mensagem);
const destinoInvalido = () => new AppError('CONTA_DESTINO_INVALIDO', MENSAGEM_DESTINO_INVALIDO);
const ultimoAdministrador = () => new AppError('CONTA_ULTIMO_ADMINISTRADOR', MENSAGEM_ULTIMO_ADMINISTRADOR);

/** Até quando a organização excluída pode voltar. @param {Date} excluidaEm */
const prazoDaVolta = (excluidaEm) => new Date(excluidaEm.getTime() + DIAS_NA_LIXEIRA * DIA_MS);

/** Espaços aparados e repetidos viram um; caixa ignorada (pt-BR). Acento confere. */
export const normalizarNome = (valor) =>
  typeof valor === 'string' ? valor.trim().replace(/\s+/g, ' ').toLocaleLowerCase('pt-BR') : '';

const palavraConfere = (valor) => typeof valor === 'string' && valor.trim().toLocaleUpperCase('pt-BR') === PALAVRA_DE_CONFIRMACAO;

/**
 * `GET /conta/exclusao` — o que a tela precisa saber ANTES de pedir a exclusão.
 * Só informa; quem decide é o servidor, de novo, em cada POST.
 * @param {{auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 */
export const situacaoDaExclusao = async (contexto) => {
  const auth = exigirAuthContext(contexto?.auth);
  // Transação por causa da auto-cura do dono (grava o dono efetivo quando o gravado está nulo ou inativo).
  return getPrismaClient().$transaction(async (tx) => {
    const [usuario, cliente, dono] = await Promise.all([
      tx.usuario.findUnique({
        where: { cliente_id_id: { cliente_id: auth.clienteId, id: auth.usuarioId } },
        select: { papel_tenant: true },
      }),
      tx.cliente.findUnique({ where: { id: auth.clienteId }, select: { nome: true } }),
      obterDonoEfetivo(tx, auth.clienteId),
    ]);
    const administrador = usuario?.papel_tenant === PAPEL_ADMIN_TENANT;
    const ehDono = dono?.id === auth.usuarioId;
    let ultimoAdmin = false;
    if (administrador) {
      const outros = await tx.usuario.count({
        where: { cliente_id: auth.clienteId, papel_tenant: PAPEL_ADMIN_TENANT, ativo: true, excluido_em: null, id: { not: auth.usuarioId } },
      });
      ultimoAdmin = outros === 0;
    }
    return {
      administrador_fazenda: administrador,
      ultimo_administrador: ultimoAdmin,
      // O nome só vai para quem pode excluir a organização (o dono): a tela mostra o que deve ser digitado.
      organizacao_nome: ehDono ? (cliente?.nome ?? null) : null,
      dono: dono ? { id: dono.id, nome: dono.nome } : null,
      eh_dono: ehDono,
      // Candidatos à transferência: só o dono vê a lista.
      usuarios_candidatos: ehDono ? await listarCandidatosAoDono(tx, auth.clienteId, auth.usuarioId) : [],
    };
  });
};

/**
 * `POST /conta/excluir` — o usuário exclui a própria conta.
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {{ confirmar?: unknown }} entrada
 */
export const excluirPropriaConta = async (contexto, entrada) => {
  const auth = exigirAuthContext(contexto?.auth);
  if (!palavraConfere(entrada?.confirmar)) throw confirmacaoInvalida();

  return getPrismaClient().$transaction(async (tx) => {
    // Cliente travado primeiro (mesma ordem da exclusão da organização e da transferência): o dono não muda no meio.
    await travarCliente(tx, auth.clienteId);
    const usuario = await buscarUsuarioDaConta(tx, auth.clienteId, auth.usuarioId);
    if (!usuario) throw new AppError('TENANT_CONTEXT_REQUIRED', 'sessão ausente ou inválida');
    if (usuario.excluido_em) return { excluida: true, ja_excluida: true };

    const dono = await obterDonoEfetivo(tx, auth.clienteId);
    if (dono?.id === usuario.id) throw donoNaoExcluiConta();

    if (usuario.papel_tenant === PAPEL_ADMIN_TENANT && usuario.ativo) {
      const admins = await travarAdministradoresAtivos(tx, auth.clienteId);
      if (!admins.some((id) => id !== usuario.id)) throw ultimoAdministrador();
    }

    const agora = new Date();
    const pessoa = await lerNomesDaPessoa(tx, auth.clienteId, usuario.id);
    const feito = await anonimizarUsuario(tx, usuario, agora);
    if (!feito) return { excluida: true, ja_excluida: true };
    await removerCopiasDoNome(tx, auth.clienteId, [pessoa]);
    await registrarEvento(
      contexto,
      { acao: 'excluir_conta', entidade: 'Usuario', entidadeId: usuario.id, dadosNovos: { excluido_em: agora.toISOString(), origem: 'proprio_usuario' } },
      tx
    );
    return { excluida: true, ja_excluida: false };
  }, TRANSACAO_LONGA);
};

/**
 * `POST /conta/organizacao/excluir` — o administrador da organização exclui a organização inteira.
 * Nenhum dado da organização é apagado: a organização fica inativa e marcada, e todas as contas são anonimizadas.
 *
 * D-PROD-730 — com `guardar_30_dias`, o dono pode voltar atrás em 30 dias (`restaurarOrganizacao`): só a conta DELE fica
 * guardada, bloqueada, para provar quem é; as outras saem na hora, como sempre. No fim do prazo a dele também sai
 * (`concluirOrganizacoesVencidas`). Sem o campo (app antigo, que promete a saída imediata), nada muda.
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {{ nome_organizacao?: unknown, guardar_30_dias?: unknown }} entrada
 */
export const excluirOrganizacao = async (contexto, entrada) => {
  const auth = exigirAuthContext(contexto?.auth);

  return getPrismaClient().$transaction(async (tx) => {
    const cliente = await travarCliente(tx, auth.clienteId);
    if (!cliente) throw new AppError('TENANT_CONTEXT_REQUIRED', 'sessão ausente ou inválida');
    if (cliente.excluido_em) return { organizacao_excluida: true, ja_excluida: true, usuarios_anonimizados: 0 };

    // 403 antes de qualquer conferência de nome: não revela nada a quem não é administrador.
    await exigirAdminTenant(contexto, tx);
    // Só o DONO exclui a organização; outro administrador recebe 403 antes da conferência do nome.
    const dono = await obterDonoEfetivo(tx, auth.clienteId);
    if (dono?.id !== auth.usuarioId) throw apenasDono(MENSAGEM_SO_DONO_EXCLUI);
    if (!normalizarNome(entrada?.nome_organizacao) || normalizarNome(entrada.nome_organizacao) !== normalizarNome(cliente.nome)) {
      throw nomeInvalido();
    }

    const agora = new Date();
    await marcarClienteExcluido(tx, auth.clienteId, agora);
    await revogarSessoesCliente(tx, auth.clienteId);

    const guardar = entrada?.guardar_30_dias === true;
    const contas = (await listarUsuariosNaoExcluidos(tx, auth.clienteId)).filter((c) => !(guardar && c.id === dono.id));
    const anonimizados = [];
    const pessoas = [];
    for (const conta of contas) {
      const pessoa = await lerNomesDaPessoa(tx, auth.clienteId, conta.id);
      if (!(await anonimizarUsuario(tx, conta, agora))) continue;
      anonimizados.push(conta.id);
      pessoas.push(pessoa);
    }
    await removerCopiasDoNome(tx, auth.clienteId, pessoas);

    await registrarEventosEmLote(
      contexto,
      [
        ...anonimizados.map((id) => ({
          acao: 'excluir_conta',
          entidade: 'Usuario',
          entidadeId: id,
          dadosNovos: { excluido_em: agora.toISOString(), origem: 'exclusao_da_organizacao' },
        })),
        {
          acao: 'excluir_organizacao',
          entidade: 'Cliente',
          entidadeId: auth.clienteId,
          dadosNovos: { excluido_em: agora.toISOString(), usuarios_anonimizados: anonimizados.length, ...(guardar ? { pode_voltar_ate: prazoDaVolta(agora).toISOString() } : {}) },
        },
      ],
      tx
    );
    return { organizacao_excluida: true, ja_excluida: false, usuarios_anonimizados: anonimizados.length, ...(guardar ? { pode_voltar_ate: prazoDaVolta(agora).toISOString() } : {}) };
  }, TRANSACAO_LONGA);
};

/**
 * D-PROD-730 — `POST /conta/organizacao/restaurar`: o dono volta atrás dentro dos 30 dias. Sem sessão (a organização está
 * fechada): `dono` vem de `autenticarDonoNaLixeira`, que conferiu login e senha. Volta com todos os dados e com a conta do
 * dono; os outros usuários são cadastrados de novo.
 * @param {any} contexto @param {{ clienteId: string, usuarioId: string }} dono
 */
export const restaurarOrganizacao = async (contexto, dono) =>
  getPrismaClient().$transaction(async (tx) => {
    const cliente = await travarCliente(tx, dono.clienteId);
    const usuario = await buscarUsuarioDaConta(tx, dono.clienteId, dono.usuarioId);
    // De novo, com a linha travada: o prazo pode ter acabado ou a conta do dono ter saído nesse meio-tempo.
    if (!cliente?.excluido_em || prazoDaVolta(cliente.excluido_em) <= new Date() || !usuario?.ativo || usuario.excluido_em) {
      throw new AppError('ORGANIZACAO_SEM_VOLTA', 'esta organização não pode mais ser restaurada');
    }
    await reabrirCliente(tx, dono.clienteId);
    await registrarEvento(
      { ...contexto, auth: { clienteId: dono.clienteId, usuarioId: dono.usuarioId } },
      { acao: 'restaurar_organizacao', entidade: 'Cliente', entidadeId: dono.clienteId, dadosAnteriores: { excluido_em: cliente.excluido_em.toISOString() }, dadosNovos: { excluido_em: null } },
      tx
    );
    return { organizacao_restaurada: true, organizacao_nome: cliente.nome };
  }, TRANSACAO_LONGA);

/**
 * D-PROD-730 — acabou o prazo: a conta do dono, a única que tinha ficado, sai como as outras. Roda sempre (não depende da
 * chave da remoção definitiva da lixeira): é o dado pessoal que a Privacidade promete tirar.
 * @param {any} contexto @param {{ agora?: Date, limite?: number }} [p]
 */
export const concluirOrganizacoesVencidas = async (contexto, { agora = new Date(), limite = 50 } = {}) => {
  const prisma = getPrismaClient();
  const vencidas = await prisma.usuario.findMany({
    where: { excluido_em: null, cliente: { excluido_em: { lte: new Date(agora.getTime() - DIAS_NA_LIXEIRA * DIA_MS) } } },
    select: { id: true, cliente_id: true }, orderBy: [{ cliente: { excluido_em: 'asc' } }, { id: 'asc' }], take: limite,
  });
  let concluidas = 0;
  const falhas = /** @type {Array<{ cliente_id: string, erro: unknown }>} */ ([]);
  for (const { id, cliente_id: clienteId } of vencidas) {
    // Cada organização na sua vez: a que falhar fica para a próxima rodada e não segura as outras.
    concluidas += await prisma.$transaction(async (tx) => {
      const cliente = await travarCliente(tx, clienteId);
      const conta = await buscarUsuarioDaConta(tx, clienteId, id);
      if (!cliente?.excluido_em || prazoDaVolta(cliente.excluido_em) > agora || !conta) return 0;
      const pessoa = await lerNomesDaPessoa(tx, clienteId, id);
      if (!(await anonimizarUsuario(tx, conta, agora))) return 0;
      await removerCopiasDoNome(tx, clienteId, [pessoa]);
      await registrarEventoDeSistema(contexto, clienteId, { acao: 'excluir_conta', entidade: 'Usuario', entidadeId: id, dadosNovos: { excluido_em: agora.toISOString(), origem: 'fim_do_prazo_da_organizacao' } }, tx);
      return 1;
    }, TRANSACAO_LONGA).catch((erro) => {
      falhas.push({ cliente_id: clienteId, erro });
      return 0;
    });
  }
  return { concluidas, falhas };
};

/**
 * `POST /conta/organizacao/transferir-propriedade` — o dono passa a propriedade a outro usuário da organização.
 *
 * Só o dono (relido do banco na transação, 403 `CONTA_APENAS_DONO`); confirmação forte: o NOME da organização digitado
 * (422). O destino é buscado pelo tenant do `auth_context`: id de outra organização e id inexistente dão o mesmo 404
 * (nada revela outro tenant); destino inativo, excluído ou o próprio dono dão 400 `CONTA_DESTINO_INVALIDO`. Destino que
 * não é administrador vira administrador; o antigo dono continua administrador. Tudo numa transação, com auditoria.
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {{ usuario_destino_id?: unknown, nome_organizacao?: unknown }} entrada
 */
export const transferirPropriedade = async (contexto, entrada) => {
  const auth = exigirAuthContext(contexto?.auth);

  return getPrismaClient().$transaction(async (tx) => {
    const cliente = await travarCliente(tx, auth.clienteId);
    if (!cliente || cliente.excluido_em) throw new AppError('TENANT_CONTEXT_REQUIRED', 'sessão ausente ou inválida');

    const dono = await obterDonoEfetivo(tx, auth.clienteId);
    if (dono?.id !== auth.usuarioId) throw apenasDono(MENSAGEM_SO_DONO_TRANSFERE);
    if (!normalizarNome(entrada?.nome_organizacao) || normalizarNome(entrada.nome_organizacao) !== normalizarNome(cliente.nome)) {
      throw nomeInvalido();
    }

    const destino = await buscarUsuarioDaConta(tx, auth.clienteId, String(entrada?.usuario_destino_id ?? ''));
    if (!destino || destino.excluido_em) throw usuarioNotFound('usuário de destino não encontrado');
    if (!destino.ativo || destino.id === dono.id) throw destinoInvalido();

    const gravado = await gravarNovoDono(tx, auth.clienteId, destino);
    if (!gravado) throw destinoInvalido();

    const nomeDestino = (
      await tx.usuario.findUnique({ where: { cliente_id_id: { cliente_id: auth.clienteId, id: destino.id } }, select: { nome: true } })
    )?.nome;
    await registrarEvento(
      contexto,
      {
        acao: 'transferir_propriedade',
        entidade: 'Cliente',
        entidadeId: auth.clienteId,
        dadosAnteriores: { dono_usuario_id: dono.id },
        dadosNovos: { dono_usuario_id: destino.id, destino_promovido_a_administrador: gravado.promovido },
      },
      tx
    );
    return { transferida: true, dono: { id: destino.id, nome: nomeDestino ?? '' }, destino_promovido_a_administrador: gravado.promovido };
  });
};
