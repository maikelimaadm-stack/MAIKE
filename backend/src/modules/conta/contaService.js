/**
 * Exclusão de conta e de organização dentro do app (D-PROD-510).
 *
 * Exigência das lojas de aplicativos: quem cria conta no app pode excluí-la no
 * app. Aqui NADA é apagado fisicamente — a conta é ANONIMIZADA, porque os
 * lançamentos da fazenda (movimentações, pesagens, nascimentos, mortes,
 * compras e vendas, rebanho, estoque, manejos, financeiro…) apontam para o
 * `Usuario` por FK composta `(cliente_id, id)` como autor e têm de continuar
 * funcionando. O autor passa a aparecer como "Usuário removido".
 *
 * Regras:
 *  - o ator e o tenant vêm SEMPRE do `auth_context`; nunca do corpo;
 *  - autoexclusão: qualquer conta autenticada, SEM consultar `Permissao`/menu;
 *  - o ÚNICO administrador ativo da organização não exclui a própria conta
 *    (409 `CONTA_ULTIMO_ADMINISTRADOR`): transfere a administração (suporte —
 *    não há rota de papel, D-PROD-71) ou exclui a organização;
 *  - excluir a organização: só `papel_tenant = 'administrador'` (relido do banco
 *    na transação) e com o NOME da organização digitado (espaços normalizados,
 *    caixa ignorada, acentos conferem);
 *  - idempotente: repetir devolve sucesso sem efeito (pela API a segunda
 *    chamada já nem autentica — o token morreu na primeira);
 *  - tudo numa transação, com a auditoria (só ids, ação e data, sem dado pessoal).
 */

import { getPrismaClient } from '../../database/prismaClient.js';
import { AppError } from '../../shared/errors/AppError.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { revogarSessoesCliente } from '../../shared/auth/sessaoEpoca.js';
import { PAPEL_ADMIN_TENANT, exigirAdminTenant } from '../../shared/auth/exigirAdminTenant.js';
import { registrarEvento, registrarEventosEmLote } from '../auditoria/auditService.js';
import {
  anonimizarUsuario,
  buscarUsuarioDaConta,
  listarUsuariosNaoExcluidos,
  marcarClienteExcluido,
  travarAdministradoresAtivos,
  travarCliente,
} from './contaRepository.js';

/** Palavra que a pessoa digita para confirmar a exclusão da PRÓPRIA conta. */
export const PALAVRA_DE_CONFIRMACAO = 'EXCLUIR';

export const MENSAGEM_ULTIMO_ADMINISTRADOR =
  'Você é o único administrador desta organização. Antes de excluir a sua conta, transfira a administração para outro usuário (peça ao suporte) ou exclua a organização inteira.';

const confirmacaoInvalida = () =>
  new AppError('CONTA_CONFIRMACAO_INVALIDA', `confirmação inválida: digite ${PALAVRA_DE_CONFIRMACAO} para excluir a conta`);
const nomeInvalido = () =>
  new AppError('CONTA_ORGANIZACAO_NOME_INVALIDO', 'o nome digitado não confere com o nome da organização');
const ultimoAdministrador = () => new AppError('CONTA_ULTIMO_ADMINISTRADOR', MENSAGEM_ULTIMO_ADMINISTRADOR);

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
  const db = getPrismaClient();
  const [usuario, cliente] = await Promise.all([
    db.usuario.findUnique({
      where: { cliente_id_id: { cliente_id: auth.clienteId, id: auth.usuarioId } },
      select: { papel_tenant: true },
    }),
    db.cliente.findUnique({ where: { id: auth.clienteId }, select: { nome: true } }),
  ]);
  const administrador = usuario?.papel_tenant === PAPEL_ADMIN_TENANT;
  let ultimoAdmin = false;
  if (administrador) {
    const outros = await db.usuario.count({
      where: { cliente_id: auth.clienteId, papel_tenant: PAPEL_ADMIN_TENANT, ativo: true, excluido_em: null, id: { not: auth.usuarioId } },
    });
    ultimoAdmin = outros === 0;
  }
  return {
    administrador_fazenda: administrador,
    ultimo_administrador: ultimoAdmin,
    // O nome só vai para quem pode excluir a organização (a tela mostra o que deve ser digitado).
    organizacao_nome: administrador ? (cliente?.nome ?? null) : null,
  };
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
    const usuario = await buscarUsuarioDaConta(tx, auth.clienteId, auth.usuarioId);
    if (!usuario) throw new AppError('TENANT_CONTEXT_REQUIRED', 'sessão ausente ou inválida');
    if (usuario.excluido_em) return { excluida: true, ja_excluida: true };

    if (usuario.papel_tenant === PAPEL_ADMIN_TENANT && usuario.ativo) {
      const admins = await travarAdministradoresAtivos(tx, auth.clienteId);
      if (!admins.some((id) => id !== usuario.id)) throw ultimoAdministrador();
    }

    const agora = new Date();
    const feito = await anonimizarUsuario(tx, usuario, agora);
    if (!feito) return { excluida: true, ja_excluida: true };
    await registrarEvento(
      contexto,
      { acao: 'excluir_conta', entidade: 'Usuario', entidadeId: usuario.id, dadosNovos: { excluido_em: agora.toISOString(), origem: 'proprio_usuario' } },
      tx
    );
    return { excluida: true, ja_excluida: false };
  });
};

/**
 * `POST /conta/organizacao/excluir` — o administrador da fazenda exclui a organização inteira.
 * Nenhum dado da fazenda é apagado: a organização fica inativa e marcada, e todas as contas são anonimizadas.
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {{ nome_organizacao?: unknown }} entrada
 */
export const excluirOrganizacao = async (contexto, entrada) => {
  const auth = exigirAuthContext(contexto?.auth);

  return getPrismaClient().$transaction(async (tx) => {
    const cliente = await travarCliente(tx, auth.clienteId);
    if (!cliente) throw new AppError('TENANT_CONTEXT_REQUIRED', 'sessão ausente ou inválida');
    if (cliente.excluido_em) return { organizacao_excluida: true, ja_excluida: true, usuarios_anonimizados: 0 };

    // 403 antes de qualquer conferência de nome: não revela nada a quem não é administrador.
    await exigirAdminTenant(contexto, tx);
    if (!normalizarNome(entrada?.nome_organizacao) || normalizarNome(entrada.nome_organizacao) !== normalizarNome(cliente.nome)) {
      throw nomeInvalido();
    }

    const agora = new Date();
    await marcarClienteExcluido(tx, auth.clienteId, agora);
    await revogarSessoesCliente(tx, auth.clienteId);

    const contas = await listarUsuariosNaoExcluidos(tx, auth.clienteId);
    const anonimizados = [];
    for (const conta of contas) {
      if (await anonimizarUsuario(tx, conta, agora)) anonimizados.push(conta.id);
    }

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
          dadosNovos: { excluido_em: agora.toISOString(), usuarios_anonimizados: anonimizados.length },
        },
      ],
      tx
    );
    return { organizacao_excluida: true, ja_excluida: false, usuarios_anonimizados: anonimizados.length };
  });
};
