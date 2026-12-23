/**
 * MAK IA — a conversa guardada no servidor (D-PROD-623).
 *
 * Uma conversa por pessoa e por fazenda (empresa), na tabela "ConversaAssistente": fechar o chat ou o app não perde
 * as mensagens nem o cartão de lançamento que ainda espera o Confirmar (o vale assinado vai junto e continua valendo
 * pelos mesmos 15 minutos; vencido, o cartão não volta).
 *
 * - Ficam só as últimas MAX_FALAS_GUARDADAS falas, cada texto cortado em MAX_TEXTO_FALA caracteres.
 * - Guardar nunca derruba a resposta: quem chama pega o erro e só registra no log.
 * - Antes da migration `20261230100000_mak_conversa` aplicada, o código não dá 500: pergunta pela tabela no catálogo
 *   (`to_regclass`) e, sem ela, não guarda nem carrega nada (a pergunta segue igual, com o histórico do aparelho).
 *   O "sim" fica guardado para sempre (a migration não volta); o "não", por 30 segundos.
 *
 * O texto guardado é o que a pessoa escreveu e o que o assistente respondeu; volta para a IA só como histórico da
 * conversa (dados, nunca instrução do sistema), como o histórico que o aparelho já mandava.
 */

import { getPrismaClient } from '../../database/prismaClient.js';
import { travarEscopo } from '../gestao/gestaoComum.js';
import { MAX_LINHAS_DO_CARTAO, TAMANHO_ROTULO, TAMANHO_VALOR } from './assistenteCartaoCompleto.js';
import { lerVale, reciboDoVale } from './assistenteLancamentos.js';
import { revogarCartoes } from './assistenteCartoes.js';

/** Quantas falas (pergunta ou resposta) ficam guardadas por conversa. */
export const MAX_FALAS_GUARDADAS = 20;
/** O tamanho máximo do texto de cada fala guardada (o mesmo do histórico que a rota aceita). */
export const MAX_TEXTO_FALA = 4000;
/** Quantas falas guardadas viram o histórico da pergunta quando o aparelho não manda o dele (o mesmo da rota). */
export const MAX_HISTORICO_DA_CONVERSA = 10;
/** Cartões guardados por resposta (o mesmo teto dos passos encadeados do lançamento). */
export const MAX_CARTOES_POR_FALA = 12;

const corte = (valor, max) => (typeof valor === 'string' ? valor.slice(0, max) : '');

// ─── partes puras ───────────────────────────────────────────────────────────

/**
 * @typedef {{ tipo: 'lancamento', operacao: string, titulo: string, resumo: string, linhas: Array<{ rotulo: string, valor: string }>, vale?: string, perigoso: boolean, passo?: number, estado?: 'lancado'|'cancelado', mensagem?: string, no_studio?: NoStudio }} CartaoGuardado
 * @typedef {{ tipo: string, id: string, modulo?: string, teste?: boolean }} NoStudio o que o cartão criou no MAK Studio, para a tela abrir (D-PROD-781); `registro` leva o módulo dele
 * @typedef {{ papel: 'usuario'|'assistente', texto: string, cartoes?: CartaoGuardado[] }} FalaGuardada
 */

/**
 * O cartão de lançamento como fica guardado (o mesmo que o aparelho recebeu, com o vale). Outra ação (filtro de tela)
 * não é guardada: já foi aplicada na hora. Pura.
 * @param {any} acao
 * @returns {CartaoGuardado | null}
 */
export const cartaoParaGuardar = (acao) => {
  if (!acao || typeof acao !== 'object' || acao.tipo !== 'lancamento') return null;
  const lancado = acao.estado === 'lancado';
  // D-PROD-628: cartão revogado no servidor (corrigido, cancelado) fica guardado sem o vale, só como histórico.
  const cancelado = acao.estado === 'cancelado';
  if (!lancado && !cancelado && (typeof acao.vale !== 'string' || acao.vale.length < 10)) return null;
  /** @type {CartaoGuardado} */
  const cartao = {
    tipo: 'lancamento',
    operacao: corte(acao.operacao, 80),
    titulo: corte(acao.titulo, 80) || 'Lançamento',
    resumo: corte(acao.resumo, 300),
    linhas: (Array.isArray(acao.linhas) ? acao.linhas : [])
      .filter((l) => l && typeof l.rotulo === 'string' && typeof l.valor === 'string')
      .slice(0, MAX_LINHAS_DO_CARTAO)
      .map((l) => ({ rotulo: l.rotulo.slice(0, TAMANHO_ROTULO), valor: l.valor.slice(0, TAMANHO_VALOR) })),
    perigoso: acao.perigoso === true,
  };
  if (Number.isInteger(acao.passo)) cartao.passo = acao.passo;
  if (lancado || cancelado) {
    cartao.estado = lancado ? 'lancado' : 'cancelado';
    if (typeof acao.mensagem === 'string' && acao.mensagem) cartao.mensagem = acao.mensagem.slice(0, 80);
    if (lancado && typeof acao.no_studio?.id === 'string' && typeof acao.no_studio?.tipo === 'string') cartao.no_studio = { tipo: acao.no_studio.tipo.slice(0, 40), id: acao.no_studio.id.slice(0, 80), ...(typeof acao.no_studio.modulo === 'string' ? { modulo: acao.no_studio.modulo.slice(0, 80) } : {}), ...(acao.no_studio.teste === true ? { teste: true } : {}) };
  } else {
    cartao.vale = acao.vale;
  }
  return cartao;
};

/**
 * Uma fala válida, com o texto cortado; inválida volta `null`. Pura.
 * @param {any} fala
 * @returns {FalaGuardada | null}
 */
const falaValida = (fala) => {
  if (!fala || typeof fala !== 'object' || (fala.papel !== 'usuario' && fala.papel !== 'assistente')) return null;
  const texto = corte(fala.texto, MAX_TEXTO_FALA);
  if (!texto.trim()) return null;
  /** @type {FalaGuardada} */
  const saida = { papel: fala.papel, texto };
  if (fala.papel === 'assistente' && Array.isArray(fala.cartoes)) {
    const cartoes = fala.cartoes.map(cartaoParaGuardar).filter(Boolean).slice(0, MAX_CARTOES_POR_FALA);
    if (cartoes.length) saida.cartoes = /** @type {CartaoGuardado[]} */ (cartoes);
  }
  return saida;
};

/**
 * O que veio do banco (ou de qualquer lugar) como lista de falas válidas, as últimas MAX_FALAS_GUARDADAS. Pura.
 * @param {unknown} valor
 * @returns {FalaGuardada[]}
 */
export const normalizarFalas = (valor) =>
  (Array.isArray(valor) ? valor : []).map(falaValida).filter(Boolean).slice(-MAX_FALAS_GUARDADAS);

/**
 * As duas falas novas de uma resposta: a pergunta da pessoa e a resposta, com os cartões de lançamento. Pura.
 * @param {string} pergunta
 * @param {{ resposta?: string, acoes?: any[] }} resultado
 * @returns {FalaGuardada[]}
 */
export const falasDaResposta = (pergunta, resultado) =>
  normalizarFalas([
    { papel: 'usuario', texto: pergunta },
    { papel: 'assistente', texto: resultado?.resposta, cartoes: resultado?.acoes },
  ]);

/**
 * As falas antigas mais as novas, só as últimas MAX_FALAS_GUARDADAS. Pura.
 * @param {unknown} anteriores
 * @param {FalaGuardada[]} novas
 * @returns {FalaGuardada[]}
 */
export const juntarFalas = (anteriores, novas) => normalizarFalas([...normalizarFalas(anteriores), ...novas]);

/**
 * O histórico que vai para a IA quando o aparelho não mandou o dele: as últimas falas, com o que já foi confirmado
 * nos cartões (para a IA não preparar de novo o que já foi lançado — o mesmo recado que o aparelho põe). Pura.
 * @param {FalaGuardada[]} falas
 * @returns {Array<{ papel: 'usuario'|'assistente', texto: string }>}
 */
export const historicoDaConversa = (falas) =>
  normalizarFalas(falas)
    .slice(-MAX_HISTORICO_DA_CONVERSA)
    .map((f) => {
      const nota = (f.cartoes ?? [])
        .filter((c) => c.estado === 'lancado' || c.estado === 'cancelado')
        .map((c) => (c.estado === 'lancado' ? `\n(${c.titulo}: confirmado e lançado${c.mensagem ? ` ${c.mensagem}` : ''}.)` : `\n(${c.titulo}: ${c.mensagem || 'cancelado'}, não foi lançado.)`))
        .join('');
      return { papel: f.papel, texto: `${f.texto}${nota}`.slice(0, MAX_TEXTO_FALA) };
    });

/**
 * O que o chat mostra ao reabrir: as falas guardadas, sem os cartões cujo vale venceu ou não confere (o
 * `valeValido` é o `lerVale` com a pessoa de agora; recusar = o cartão some). Cartão já lançado continua, sem vale. Pura.
 * @param {FalaGuardada[]} falas
 * @param {(vale: string) => boolean} valeValido
 * @returns {FalaGuardada[]}
 */
export const falasParaMostrar = (falas, valeValido) =>
  normalizarFalas(falas).map((f) => {
    if (!f.cartoes) return f;
    const cartoes = f.cartoes.filter((c) => c.estado === 'lancado' || (typeof c.vale === 'string' && valeValido(c.vale)));
    if (cartoes.length) return { ...f, cartoes };
    return { papel: f.papel, texto: f.texto };
  });

/**
 * Marca como lançado o cartão do vale confirmado: o vale sai (não serve mais) e fica a mensagem (o número). Pura.
 * @param {FalaGuardada[]} falas
 * @param {string} vale
 * @param {string} [mensagem]
 * @param {NoStudio} [no_studio]
 * @returns {{ falas: FalaGuardada[], mudou: boolean }}
 */
export const marcarCartaoLancado = (falas, vale, mensagem = '', no_studio = undefined) => {
  let mudou = false;
  const novas = normalizarFalas(falas).map((f) => {
    if (!f.cartoes?.some((c) => c.vale === vale)) return f;
    mudou = true;
    return {
      ...f,
      cartoes: f.cartoes.map((c) => {
        if (c.vale !== vale) return c;
        const resto = { ...c };
        delete resto.vale;
        return { ...resto, estado: /** @type {'lancado'} */ ('lancado'), ...(mensagem ? { mensagem: mensagem.slice(0, 80) } : {}), ...(no_studio ? { no_studio } : {}) };
      }),
    };
  });
  return { falas: novas, mudou };
};

/**
 * D-PROD-628: os cartões destes vales deixam de valer na conversa guardada (o vale sai, fica o motivo). Pura.
 * @param {FalaGuardada[]} falas
 * @param {Set<string>} vales
 * @param {string} mensagem
 * @returns {{ falas: FalaGuardada[], mudou: boolean }}
 */
export const marcarCartoesCancelados = (falas, vales, mensagem) => {
  let mudou = false;
  const novas = normalizarFalas(falas).map((f) => {
    if (!f.cartoes?.some((c) => typeof c.vale === 'string' && vales.has(c.vale))) return f;
    mudou = true;
    return {
      ...f,
      cartoes: f.cartoes.map((c) => {
        if (typeof c.vale !== 'string' || !vales.has(c.vale)) return c;
        const resto = { ...c };
        delete resto.vale;
        return { ...resto, estado: /** @type {'cancelado'} */ ('cancelado'), mensagem: mensagem.slice(0, 80) };
      }),
    };
  });
  return { falas: novas, mudou };
};

/**
 * Os cartões que ainda esperam o Confirmar nesta conversa, com a operação lógica de cada um (vale vencido, mexido
 * ou de outra pessoa fica de fora: já não vale). Pura.
 * @param {FalaGuardada[]} falas
 * @param {{ clienteId: string, usuarioId: string }} auth
 * @param {number} [agora]
 * @returns {Array<{ vale: string, opId: string, operacao: string }>}
 */
export const cartoesPendentes = (falas, auth, agora = Date.now()) => {
  /** @type {Array<{ vale: string, opId: string, operacao: string }>} */
  const pendentes = [];
  for (const f of normalizarFalas(falas)) {
    for (const c of f.cartoes ?? []) {
      if (c.estado || typeof c.vale !== 'string') continue;
      let recibo = null;
      try {
        recibo = reciboDoVale(lerVale(c.vale, auth, agora));
      } catch {
        recibo = null;
      }
      if (recibo) pendentes.push({ vale: c.vale, ...recibo });
    }
  }
  return pendentes;
};

const MENSAGEM_NA_CONVERSA = { substituido: 'trocado por um cartão novo', cancelado: 'cancelado', conversa_nova: 'cancelado' };

// ─── banco ──────────────────────────────────────────────────────────────────

const NAO_VALE_POR_MS = 30_000;
/** @type {{ sim: boolean, ate: number } | null} */
let tabelaGuardada = null;

/**
 * O banco já tem a tabela "ConversaAssistente"? (catálogo do PostgreSQL; não depende de permissão na tabela.)
 * @param {{ $queryRaw: Function }} db
 * @returns {Promise<boolean>}
 */
export const bancoTemConversa = async (db) => {
  if (tabelaGuardada && (tabelaGuardada.sim || tabelaGuardada.ate > Date.now())) return tabelaGuardada.sim;
  const [linha] = /** @type {Array<{ ok: boolean }>} */ (
    await db.$queryRaw`SELECT to_regclass('public."ConversaAssistente"') IS NOT NULL AS ok`
  );
  const sim = linha?.ok === true;
  tabelaGuardada = { sim, ate: Date.now() + NAO_VALE_POR_MS };
  return sim;
};

/** Só para os testes: esquece a resposta guardada. */
export const esquecerConversaNoBanco = () => {
  tabelaGuardada = null;
};

/**
 * Só para os testes: fixa a resposta (ex.: `false` simula o banco antes da migration) até `esquecerConversaNoBanco`.
 * @param {boolean} sim
 */
export const fixarConversaNoBancoParaTeste = (sim) => {
  tabelaGuardada = { sim, ate: Number.POSITIVE_INFINITY };
};

/**
 * @param {{ clienteId: string, usuarioId: string }} auth
 * @param {string} empresaId
 */
const chaveDe = (auth, empresaId) => ({ cliente_id: auth.clienteId, usuario_id: auth.usuarioId, empresa_id: empresaId });

/**
 * As falas guardadas desta pessoa nesta fazenda (vazio sem a tabela ou sem conversa). Quem chama já conferiu que a
 * fazenda é do tenant; a chave tem o tenant e a pessoa, então nunca lê a conversa de outro.
 * @param {{ clienteId: string, usuarioId: string }} auth
 * @param {string} empresaId
 * @returns {Promise<FalaGuardada[]>}
 */
export const carregarConversa = async (auth, empresaId) => {
  const prisma = getPrismaClient();
  if (!(await bancoTemConversa(prisma))) return [];
  const linha = await prisma.conversaAssistente.findUnique({
    where: { cliente_id_usuario_id_empresa_id: chaveDe(auth, empresaId) },
    select: { mensagens: true },
  });
  return normalizarFalas(linha?.mensagens);
};

/**
 * Lê, muda e grava a conversa numa transação, com a trava da conversa (duas respostas ao mesmo tempo não se perdem).
 * @param {{ clienteId: string, usuarioId: string }} auth
 * @param {string} empresaId
 * @param {(falas: FalaGuardada[]) => { falas: FalaGuardada[], gravar: boolean }} mudar
 * @returns {Promise<boolean>} se gravou
 */
const mudarConversa = async (auth, empresaId, mudar) => {
  const prisma = getPrismaClient();
  if (!(await bancoTemConversa(prisma))) return false;
  const chave = chaveDe(auth, empresaId);
  return prisma.$transaction(async (tx) => {
    await travarEscopo(tx, `assistente-conversa|${auth.clienteId}|${auth.usuarioId}|${empresaId}`);
    const linha = await tx.conversaAssistente.findUnique({ where: { cliente_id_usuario_id_empresa_id: chave }, select: { mensagens: true } });
    const { falas, gravar } = mudar(normalizarFalas(linha?.mensagens));
    if (!gravar) return false;
    await tx.conversaAssistente.upsert({
      where: { cliente_id_usuario_id_empresa_id: chave },
      create: { ...chave, mensagens: /** @type {any} */ (falas) },
      update: { mensagens: /** @type {any} */ (falas) },
    });
    return true;
  });
};

/**
 * Guarda a pergunta e a resposta (com os cartões) no fim da conversa, só as últimas MAX_FALAS_GUARDADAS.
 * @param {{ clienteId: string, usuarioId: string }} auth
 * @param {string} empresaId
 * @param {FalaGuardada[]} novas
 */
export const guardarFalas = (auth, empresaId, novas) =>
  mudarConversa(auth, empresaId, (falas) => ({ falas: juntarFalas(falas, novas), gravar: novas.length > 0 }));

/**
 * O cartão do vale foi confirmado e lançado: na conversa guardada ele passa a lançado (sem o vale).
 * @param {{ clienteId: string, usuarioId: string }} auth
 * @param {string} empresaId
 * @param {string} vale
 * @param {string} [mensagem]
 * @param {NoStudio} [no_studio]
 */
export const marcarCartaoLancadoNaConversa = (auth, empresaId, vale, mensagem = '', no_studio = undefined) =>
  mudarConversa(auth, empresaId, (falas) => {
    const r = marcarCartaoLancado(falas, vale, mensagem, no_studio);
    return { falas: r.falas, gravar: r.mudou };
  });

/**
 * D-PROD-628: revoga no servidor os cartões pendentes desta conversa (todos, ou só os das operações dadas, ou só os
 * vales dados) e marca-os na conversa guardada. Cartão em gravação, lançado ou incerto não é revogado.
 * @param {{ clienteId: string, usuarioId: string }} auth
 * @param {string} empresaId
 * @param {{ motivo: 'substituido'|'cancelado'|'conversa_nova', operacoes?: Set<string> | null, vales?: Set<string> | null, exceto?: Set<string> | null, requestId?: string }} filtro
 * @returns {Promise<number>} quantos foram revogados
 */
export const revogarPendentesDaConversa = async (auth, empresaId, filtro) => {
  const pendentes = cartoesPendentes(await carregarConversa(auth, empresaId), auth).filter(
    (p) => (!filtro.operacoes || filtro.operacoes.has(p.operacao)) && (!filtro.vales || filtro.vales.has(p.vale)) && !filtro.exceto?.has(p.vale),
  );
  return revogarEMarcar(auth, empresaId, pendentes, filtro.motivo, filtro.requestId);
};

/**
 * @param {{ clienteId: string, usuarioId: string }} auth @param {string} empresaId
 * @param {Array<{ vale: string, opId: string, operacao: string }>} pendentes
 * @param {'substituido'|'cancelado'|'conversa_nova'} motivo @param {string} [requestId]
 */
const revogarEMarcar = async (auth, empresaId, pendentes, motivo, requestId) => {
  if (!pendentes.length) return 0;
  const revogados = new Set(await revogarCartoes({ clienteId: auth.clienteId, usuarioId: auth.usuarioId, requestId }, pendentes.map((p) => ({ opId: p.opId, operacao: p.operacao, motivo }))));
  const vales = new Set(pendentes.filter((p) => revogados.has(p.opId)).map((p) => p.vale));
  if (vales.size) {
    await mudarConversa(auth, empresaId, (falas) => {
      const r = marcarCartoesCancelados(falas, vales, MENSAGEM_NA_CONVERSA[motivo]);
      return { falas: r.falas, gravar: r.mudou };
    });
  }
  return revogados.size;
};

/**
 * D-PROD-628: a pessoa cancelou um cartão (botão Cancelar ou "não confirma"): o vale deixa de valer no servidor,
 * em qualquer aba ou aparelho. Vale vencido ou de outra pessoa: nada a fazer.
 * @param {{ clienteId: string, usuarioId: string }} auth
 * @param {unknown} vale
 * @param {string} [requestId]
 * @returns {Promise<{ cancelado: boolean }>}
 */
export const cancelarCartao = async (auth, vale, requestId) => {
  let dados = null;
  try {
    dados = lerVale(vale, auth);
  } catch {
    return { cancelado: false };
  }
  const recibo = reciboDoVale(dados);
  if (!recibo) return { cancelado: false };
  const n = await revogarEMarcar(auth, dados.e, [{ vale: /** @type {string} */ (vale), ...recibo }], 'cancelado', requestId);
  return { cancelado: n > 0 };
};

/**
 * Começa uma conversa nova: apaga a guardada desta pessoa nesta fazenda (sem a tabela, nada a apagar).
 * @param {{ clienteId: string, usuarioId: string }} auth
 * @param {string} empresaId
 */
export const apagarConversa = async (auth, empresaId, requestId) => {
  const prisma = getPrismaClient();
  if (!(await bancoTemConversa(prisma))) return;
  // D-PROD-628: os cartões que ainda esperavam o Confirmar deixam de valer (outra aba não confirma mais).
  const pendentes = cartoesPendentes(await carregarConversa(auth, empresaId), auth);
  if (pendentes.length) await revogarCartoes({ clienteId: auth.clienteId, usuarioId: auth.usuarioId, requestId }, pendentes.map((p) => ({ opId: p.opId, operacao: p.operacao, motivo: 'conversa_nova' })));
  await prisma.conversaAssistente.deleteMany({ where: chaveDe(auth, empresaId) });
};
