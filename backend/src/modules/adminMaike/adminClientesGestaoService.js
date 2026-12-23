/**
 * Gestão de clientes pelo MAIKE Admin (MAIKE-SAAS-ADMIN-S03) — ESCRITAS.
 *
 * Só é chamada por rotas `/admin-maike/*` atrás de `exigirSessaoAdmin()`
 * (proprietário, MFA verificado, Origin permitida e CSRF da sessão). O ator
 * vem SEMPRE da sessão (`contexto.admin`), nunca do corpo.
 *
 * Regras:
 *  - criar cliente = `Cliente` + primeiro `Usuario` com `papel_tenant =
 *    'administrador'` numa única transação. Se o login ou o código colidirem
 *    (inclusive em corrida, pelo unique do banco), NADA fica gravado;
 *  - a senha inicial é gerada aqui (CSPRNG), devolvida UMA vez na resposta do
 *    POST e guardada só como hash (bcrypt de `authService`). Nunca vai para
 *    auditoria, log, GET ou URL. Não existe troca obrigatória no primeiro
 *    login: quem recebe a senha deve trocá-la pela tela de usuário;
 *  - não cria `Permissao` nem `Empresa`: a autoridade do administrador é o
 *    `papel_tenant`, e a empresa é criada depois pelo fluxo normal da fazenda;
 *  - suspender = `Cliente.ativo = false`. O login recusa cliente inativo e a
 *    guarda `autenticar` relê `cliente.ativo` a cada requisição, então tokens
 *    já emitidos ficam bloqueados. Desde o S04-P1 a suspensão também
 *    incrementa `Cliente.sessao_epoca` no MESMO UPDATE condicional: todo token
 *    emitido antes nunca mais vale, nem depois de reativar (novo login
 *    obrigatório). Reativar não mexe na época. Nada é apagado;
 *  - toda escrita registra `EventoSegurancaAdminMaike` (ator = proprietário,
 *    request id, alvo, antes/depois) na MESMA transação. Editar, suspender e
 *    reativar aparecem também na `AuditLog` do cliente, como evento de sistema
 *    sem identificar o proprietário (`adminTrilhaDoCliente.js`, D-PROD-703).
 */

import { createHash, randomInt } from 'node:crypto';

import { getPrismaClient } from '../../database/prismaClient.js';
import { adminError } from '../../shared/errors/AppError.js';
import { igualSemCaixa } from '../../shared/prisma/textoIgual.js';
import { alvoDaUnique } from '../../shared/prisma/transacaoConcorrente.js';
import { gerarSenhaHash } from '../auth/authService.js';
import { PAPEL_ADMIN_TENANT } from '../../shared/auth/exigirAdminTenant.js';
import { registrarEventoSeguranca } from './adminService.js';
import { registrarNaTrilhaDoCliente } from './adminTrilhaDoCliente.js';
import { epocaDe, revogarSessoesCliente } from '../../shared/auth/sessaoEpoca.js';

/** 3–64 caracteres, minúsculas/dígitos/hífen, sem hífen nas pontas. */
export const PADRAO_CODIGO = '^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$';
/** Login do primeiro administrador: 3–120, sem espaço. */
export const PADRAO_LOGIN = '^[a-z0-9._@-]{3,120}$';
export const JUSTIFICATIVA_MIN = 10;

// Sem 0/O, 1/l/I: a senha é lida e digitada por uma pessoa.
const ALFABETO = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';

/** 16 símbolos de 57 (~93 bits), em grupos de 4: `Ab3d-Ef4g-Hj5k-Mn6p`. */
export const gerarSenhaTemporaria = () => {
  const s = Array.from({ length: 16 }, () => ALFABETO[randomInt(ALFABETO.length)]).join('');
  return s.match(/.{4}/g).join('-');
};

const iso = (d) => (d instanceof Date ? d.toISOString() : null);
const comoCliente = (c) => ({ id: c.id, codigo: c.codigo, nome: c.nome, ativo: c.ativo, excluido_em: iso(c.excluido_em), criado_em: iso(c.createdAt), atualizado_em: iso(c.updatedAt) });
const SELECT_CLIENTE = { id: true, codigo: true, nome: true, ativo: true, excluido_em: true, createdAt: true, updatedAt: true };

/**
 * Revisão da ficha (S03-R2): o estado que o NAVEGADOR leu, não o que a
 * requisição acabou de ler. Vai no cabeçalho `ETag` do `GET /clientes/:id` e
 * volta, obrigatório, em `If-Match` no `PATCH` e no `POST …/situacao`.
 *
 * Formato: `"r1-<sha256 base64url>"` de `[id, atualizado_em, ativo, codigo,
 * nome]` (projeção pública, a mesma que o GET mostra). Não carrega tenant nem
 * ator: só compara estado; o banco continua decidindo pelo CAS do UPDATE.
 */
export const PADRAO_REVISAO = /^"r1-[A-Za-z0-9_-]{43}"$/;
export const revisaoCliente = (c) =>
  `"r1-${createHash('sha256').update(JSON.stringify([c.id, c.atualizado_em, c.ativo, c.codigo, c.nome])).digest('base64url')}"`;

const clienteNaoEncontrado = () => adminError('ADMIN_ENTRADA_INVALIDA', 'cliente não encontrado');
const codigoDuplicado = () => adminError('ADMIN_CLIENTE_CODIGO_DUPLICADO', 'já existe um cliente com este código');
const loginDuplicado = () => adminError('ADMIN_LOGIN_DUPLICADO', 'este login já é usado por outra conta ativa');
export const revisaoRequerida = () =>
  adminError('ADMIN_REVISAO_REQUERIDA', 'envie em If-Match a revisão (ETag) da ficha lida antes de alterar o cliente');
/** Ficha do navegador desatualizada: alguém gravou depois que ela foi lida. */
const conferirRevisao = (atual, revisao) => {
  if (revisao !== revisaoCliente(comoCliente(atual))) throw edicaoConcorrente();
};
const edicaoConcorrente = () => adminError('ADMIN_CLIENTE_EDICAO_CONCORRENTE', 'o cliente foi alterado em outra sessão; recarregue e revise antes de salvar');

/** Normaliza e valida (o schema da rota já recusou tipos e campos extras). */
const texto = (v) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : '');
const codigoDe = (v) => {
  const c = typeof v === 'string' ? v.trim().toLowerCase() : '';
  if (!new RegExp(PADRAO_CODIGO).test(c)) {
    throw adminError('ADMIN_ENTRADA_INVALIDA', 'código: 3 a 64 caracteres, letras minúsculas, números e hífen (sem hífen no começo ou no fim)');
  }
  return c;
};
const nomeDe = (v, campo) => {
  const n = texto(v);
  if (n.length < 2) throw adminError('ADMIN_ENTRADA_INVALIDA', `${campo}: informe pelo menos 2 caracteres`);
  return n.slice(0, 255);
};
const loginDe = (v) => {
  const l = typeof v === 'string' ? v.trim().toLowerCase() : '';
  if (!new RegExp(PADRAO_LOGIN).test(l)) {
    throw adminError('ADMIN_ENTRADA_INVALIDA', 'login: 3 a 120 caracteres, sem espaços (letras, números, ponto, hífen, sublinhado ou @)');
  }
  return l;
};

/**
 * Unique do banco: `Cliente.codigo` ou o índice parcial global de login ativo.
 *
 * D-PROD-253: em produção o runtime não é dono das tabelas e elas têm RLS; o
 * P2002 chega sem alvo, e o código duplicado em corrida virava "login já
 * usado". Sem o alvo, o model que falhou (`meta.modelName`, que o Prisma 6.19
 * ainda entrega) diz a unique: nestas escritas o `Cliente` só tem a do código
 * e o `Usuario` só as de login. Outro model segue o caminho genérico (409
 * `CONCURRENCY_CONFLICT`), nunca "login" por palpite. Com o alvo, nada muda.
 */
export const traduzirUnique = (erro) => {
  // P2034: conflito de escrita/deadlock apontado pelo banco = corrida perdida.
  if (erro?.code === 'P2034') return edicaoConcorrente();
  if (erro?.code !== 'P2002') return erro;
  const alvo = alvoDaUnique(erro);
  if (alvo !== null) return /codigo/.test(JSON.stringify(alvo)) ? codigoDuplicado() : loginDuplicado();
  if (erro.meta?.modelName === 'Cliente') return codigoDuplicado();
  if (erro.meta?.modelName === 'Usuario') return loginDuplicado();
  return erro;
};

/** Login ativo em QUALQUER cliente (ativo ou suspenso), sem diferenciar maiúsculas. */
const loginEmUso = (db, login) =>
  db.usuario.findFirst({ where: { ativo: true, login: igualSemCaixa(login) }, select: { id: true } });

/**
 * `POST /admin-maike/clientes`.
 *
 * @param {{ nome: string, codigo: string, administrador: { nome: string, login: string } }} entrada
 * @param {{ admin: { id: string }, ip?: string, requestId: string }} ctx
 */
export const criarCliente = async (entrada, ctx) => {
  const nome = nomeDe(entrada.nome, 'nome do cliente');
  const codigo = codigoDe(entrada.codigo);
  const adminNome = nomeDe(entrada.administrador?.nome, 'nome do administrador');
  const login = loginDe(entrada.administrador?.login);
  const db = getPrismaClient();

  // Mensagens específicas no caminho comum; o unique do banco decide a corrida.
  if (await db.cliente.findUnique({ where: { codigo }, select: { id: true } })) throw codigoDuplicado();
  if (await loginEmUso(db, login)) throw loginDuplicado();

  const senha = gerarSenhaTemporaria();
  const senhaHash = await gerarSenhaHash(senha);
  try {
    const { cliente, usuario } = await db.$transaction(async (tx) => {
      const cliente = await tx.cliente.create({ data: { nome, codigo }, select: SELECT_CLIENTE });
      const usuario = await tx.usuario.create({
        // S04-P2: a senha é temporária; o primeiro acesso exige trocá-la.
        data: { cliente_id: cliente.id, nome: adminNome, login, senha_hash: senhaHash, ativo: true, papel_tenant: PAPEL_ADMIN_TENANT, troca_senha_pendente: true },
        select: { id: true, nome: true, login: true },
      });
      // O primeiro administrador criado é o dono da organização (MAIKE-DONO-ORGANIZACAO).
      await tx.cliente.update({ where: { id: cliente.id }, data: { dono_usuario_id: usuario.id }, select: { id: true } });
      await registrarEventoSeguranca(
        {
          adminId: ctx.admin.id,
          acao: 'cliente_criar',
          sucesso: true,
          ip: ctx.ip,
          requestId: ctx.requestId,
          dados: { cliente_id: cliente.id, depois: { nome, codigo }, administrador: { id: usuario.id, login } },
        },
        tx
      );
      return { cliente, usuario };
    });
    return { cliente: comoCliente(cliente), administrador: usuario, senha_temporaria: senha };
  } catch (erro) {
    throw traduzirUnique(erro);
  }
};

/**
 * `PATCH /admin-maike/clientes/:id` — só `nome` e `codigo`.
 *
 * @param {string} id
 * @param {{ nome?: string, codigo?: string }} entrada
 * @param {{ admin: { id: string }, ip?: string, requestId: string, revisao: string }} ctx  `revisao` = If-Match já validado na rota
 */
export const editarCliente = async (id, entrada, ctx) => {
  const dados = {};
  if (entrada.nome !== undefined) dados.nome = nomeDe(entrada.nome, 'nome do cliente');
  if (entrada.codigo !== undefined) dados.codigo = codigoDe(entrada.codigo);
  const db = getPrismaClient();
  try {
    const cliente = await db.$transaction(async (tx) => {
      const atual = await tx.cliente.findUnique({ where: { id }, select: SELECT_CLIENTE });
      if (!atual) throw clienteNaoEncontrado();
      conferirRevisao(atual, ctx.revisao);
      if (dados.codigo && dados.codigo !== atual.codigo && (await tx.cliente.findUnique({ where: { codigo: dados.codigo }, select: { id: true } }))) {
        throw codigoDuplicado();
      }
      // CAS no próprio UPDATE: só grava se a linha ainda é exatamente a que foi
      // lida (nome, código e `updatedAt`). Em READ COMMITTED o Postgres espera o
      // lock da linha e reavalia o WHERE na versão nova, então quem perde a
      // corrida recebe count 0 e nada grava nem audita. O `antes` registrado é,
      // portanto, o estado imediatamente anterior a ESTA escrita.
      const r = await tx.cliente.updateMany({ where: { id, nome: atual.nome, codigo: atual.codigo, updatedAt: atual.updatedAt }, data: dados });
      if (r.count !== 1) throw edicaoConcorrente();
      const novo = await tx.cliente.findUnique({ where: { id }, select: SELECT_CLIENTE });
      await registrarEventoSeguranca(
        {
          adminId: ctx.admin.id,
          acao: 'cliente_editar',
          sucesso: true,
          ip: ctx.ip,
          requestId: ctx.requestId,
          dados: { cliente_id: id, antes: { nome: atual.nome, codigo: atual.codigo }, depois: { nome: novo.nome, codigo: novo.codigo } },
        },
        tx
      );
      if (novo.nome !== atual.nome || novo.codigo !== atual.codigo) {
        await registrarNaTrilhaDoCliente(tx, ctx, id, {
          acao: 'cliente_editar', entidade: 'Cliente', entidadeId: id,
          antes: { nome: atual.nome, codigo: atual.codigo }, depois: { nome: novo.nome, codigo: novo.codigo },
        });
      }
      return novo;
    });
    return { cliente: comoCliente(cliente) };
  } catch (erro) {
    throw traduzirUnique(erro);
  }
};

/**
 * `POST /admin-maike/clientes/:id/situacao` — suspender (`ativo: false`) ou
 * reativar (`ativo: true`), sempre com justificativa.
 *
 * @param {string} id
 * @param {{ ativo: boolean, justificativa: string }} entrada
 * @param {{ admin: { id: string }, ip?: string, requestId: string, revisao: string }} ctx  `revisao` = If-Match já validado na rota
 */
export const alterarSituacaoCliente = async (id, entrada, ctx) => {
  const justificativa = texto(entrada.justificativa);
  if (justificativa.length < JUSTIFICATIVA_MIN) {
    throw adminError('ADMIN_ENTRADA_INVALIDA', `justificativa: pelo menos ${JUSTIFICATIVA_MIN} caracteres`);
  }
  const ativo = entrada.ativo === true;
  const db = getPrismaClient();
  const cliente = await db.$transaction(async (tx) => {
    const atual = await tx.cliente.findUnique({ where: { id }, select: { ...SELECT_CLIENTE, sessao_epoca: true } });
    if (!atual) throw clienteNaoEncontrado();
    conferirRevisao(atual, ctx.revisao);
    // D-PROD-512: organização excluída pelo administrador da fazenda não volta (nem é "suspensa" de novo).
    if (atual.excluido_em) {
      throw adminError('ADMIN_CLIENTE_EXCLUIDO', 'esta organização foi excluída pelo dono da organização e não pode ser reativada pelo MAIKE Admin');
    }
    // Mesma situação pedida = nada a fazer (inclui a corrida já decidida por outra sessão).
    if (atual.ativo === ativo) throw adminError('ADMIN_ENTRADA_INVALIDA', ativo ? 'o cliente já está ativo' : 'o cliente já está suspenso');
    // Condicional: duas suspensões simultâneas não registram dois eventos.
    const r = await tx.cliente.updateMany({
      where: { id, ativo: atual.ativo, nome: atual.nome, codigo: atual.codigo, updatedAt: atual.updatedAt },
      data: { ativo },
    });
    if (r.count !== 1) throw edicaoConcorrente();
    // S04-P1: suspender avança a época das sessões da fazenda na MESMA
    // transação (linha já travada pelo UPDATE acima); corrida perdida,
    // conflito ou rollback da auditoria desfazem tudo junto. Reativar preserva
    // a época: os tokens de antes continuam mortos.
    const epocaAntes = epocaDe(atual.sessao_epoca);
    const epocaDepois = ativo ? epocaAntes : await revogarSessoesCliente(tx, id);
    await registrarEventoSeguranca(
      {
        adminId: ctx.admin.id,
        acao: ativo ? 'cliente_reativar' : 'cliente_suspender',
        sucesso: true,
        ip: ctx.ip,
        requestId: ctx.requestId,
        dados: {
          cliente_id: id,
          antes: { ativo: atual.ativo, sessao_epoca: epocaAntes },
          depois: { ativo, sessao_epoca: epocaDepois },
          justificativa: justificativa.slice(0, 500),
        },
      },
      tx
    );
    await registrarNaTrilhaDoCliente(tx, ctx, id, {
      acao: ativo ? 'cliente_reativar' : 'cliente_suspender', entidade: 'Cliente', entidadeId: id,
      antes: { ativo: atual.ativo }, depois: { ativo, ...(ativo ? {} : { sessoes_revogadas: true }) },
    });
    return tx.cliente.findUnique({ where: { id }, select: SELECT_CLIENTE });
  });
  return { cliente: comoCliente(cliente) };
};
