/**
 * Serviço de Setor (P4.1, D-PROD-25).
 *
 * A primeira capacidade de domínio a sair da Base44. O que muda de verdade não
 * é onde a linha é gravada — é quem decide três coisas:
 *
 *   tenant   vem de `auth_context`, nunca do corpo. A entrada HTTP não tem
 *            `cliente_id` (o schema da rota o rejeita na porta) e este arquivo
 *            nunca o lê de outro lugar;
 *   número   vem de `EntidadeCodigoSequencia`, na MESMA transação da criação.
 *            O `MAX + 1` que o frontend calculava deixou de existir — dois
 *            navegadores criando setor ao mesmo tempo liam a mesma lista e
 *            pediam o mesmo `numero_setor`, e o vencedor era quem gravasse
 *            primeiro;
 *   escopo   `tenant`. Ver `escopoDaNumeracao` abaixo.
 *
 * ─── O que este serviço NÃO faz: normalizar texto de produto ────────────────
 *
 * Nome em maiúsculas, sigla em maiúsculas, decimal com vírgula — isso continua
 * em `src/services/setorService.js`, onde sempre esteve. É convenção de
 * apresentação do cadastro, não invariante de dados, e duplicá-la aqui criaria
 * duas versões da mesma regra que divergiriam na primeira vez que uma das duas
 * mudasse.
 *
 * O que o backend valida é o **contrato**: forma, tamanho, tipo permitido,
 * campo desconhecido. Isso vive no schema da rota, onde falha vira 400 antes de
 * qualquer regra rodar.
 */

import { criarComIdDoAparelho, foiExcluidoNoHistorico, idDoAparelhoDe } from '../../shared/idempotency/idDoAparelho.js';
import { getPrismaClient } from '../../database/prismaClient.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { exigirVersaoEsperada, separarVersaoEsperada, travarParaEditar } from '../../shared/sincronizacao/versaoDoRegistro.js';
import { registrarEvento } from '../auditoria/auditService.js';
import { reservarNumero, ESCOPO_TENANT } from '../sequencias/entidadeCodigoService.js';
import { AppError, setorNotFound } from '../../shared/errors/AppError.js';
import {
  listarSetores,
  listarSetoresPagina,
  contarSetores,
  buscarSetor,
  inserirSetor,
  atualizarSetorPorId,
} from './setorRepository.js';
import {
  decodificarCursor,
  montarEnvelopeKeyset,
  normalizarLimite,
} from '../../shared/pagination/keysetCursor.js';
import { propagarNomeDoSetor } from '../areas/areaPastagemRepository.js';
import { propagarSetorNome } from '../lancamentosTarefa/lancamentoTarefaRepository.js';
import { ORIGENS } from '../referencias/propagationRules.js';
import { OPCOES_TRANSACAO, propagarDependentes, registrarPropagacao } from '../referencias/syncEntityReferencesService.js';
import { extrasParaGravar } from '../../plataforma/porta/camposExtras.js';
import { exigirEmpresaDoCadastro } from '../gestao/gestaoComum.js';

/** Nome da sequência. Literal, para não depender de nome de model do Prisma. */
export const ENTIDADE_SEQUENCIA = 'Setor';

/**
 * Escopo da numeração de `numero_setor`.
 *
 * `tenant`, e não `empresa`, apesar de o setor pertencer a uma empresa.
 *
 * O contrato oferece os dois escopos e manda a **capacidade** escolher. Quando
 * isto foi escolhido, o servidor não tinha como provar que o `empresa_id`
 * recebido era deste tenant. Hoje tem (D-PROD-702: `exigirEmpresaDoTenant` na
 * criação e na edição), mas a numeração continua por tenant: os números já
 * dados são únicos nele e estreitar agora repetiria número entre fazendas.
 */
export const escopoDaNumeracao = () => ESCOPO_TENANT;

/** `''` e `'   '` viram `null`; o resto passa aparado. */
const textoOuNulo = (valor) => {
  if (typeof valor !== 'string') return valor === undefined ? undefined : null;
  const limpo = valor.trim();
  return limpo === '' ? null : limpo;
};

/**
 * `Decimal` do Prisma → `number` do JSON.
 *
 * Sem esta conversão, `area_total` sairia serializado como objeto interno da
 * biblioteca decimal (`{s, e, d}`) — tanto na resposta HTTP quanto no payload
 * de auditoria, que percorre objetos campo a campo.
 */
const comoNumero = (valor) => (valor === null || valor === undefined ? null : Number(valor));

/**
 * Registro do banco → objeto do contrato HTTP.
 *
 * `cliente_id` **não** sai daqui. Ele é contexto da sessão, não dado do
 * registro: quem chamou já sabe qual é o seu tenant, e devolvê-lo em cada item
 * só treinaria o frontend a lê-lo de uma resposta em vez da sessão — o começo
 * do caminho de volta para tenant vindo do payload.
 *
 * @param {Record<string, unknown>} registro
 */
export const comoSetorPublico = (registro) => ({
  id: registro.id,
  empresa_id: registro.empresa_id,
  numero_setor: registro.numero_setor,
  nome: registro.nome,
  sigla: registro.sigla ?? null,
  tipo: registro.tipo,
  responsavel: registro.responsavel ?? null,
  telefone: registro.telefone ?? null,
  endereco: registro.endereco ?? null,
  cidade: registro.cidade ?? null,
  estado: registro.estado ?? null,
  area_total: comoNumero(registro.area_total),
  capacidade_animais: registro.capacidade_animais ?? null,
  observacoes: registro.observacoes ?? null,
  ativo: registro.ativo,
  created_date: registro.createdAt instanceof Date ? registro.createdAt.toISOString() : registro.createdAt,
  updated_date: registro.updatedAt instanceof Date ? registro.updatedAt.toISOString() : registro.updatedAt,
});

/**
 * Campos de negócio aceitos numa escrita, com o tratamento de cada um.
 *
 * Mapa literal em vez de spread da entrada: o que não está aqui não é gravado,
 * mesmo que o schema da rota um dia deixe passar. `numero_setor`, `id` e
 * `cliente_id` não aparecem de propósito — os três são atribuídos pelo servidor.
 */
const CAMPOS_EDITAVEIS = Object.freeze({
  empresa_id: (v) => textoOuNulo(v),
  nome: (v) => textoOuNulo(v),
  sigla: (v) => textoOuNulo(v),
  tipo: (v) => textoOuNulo(v),
  responsavel: (v) => textoOuNulo(v),
  telefone: (v) => textoOuNulo(v),
  endereco: (v) => textoOuNulo(v),
  cidade: (v) => textoOuNulo(v),
  estado: (v) => textoOuNulo(v),
  observacoes: (v) => textoOuNulo(v),
  area_total: (v) => (v === null || v === undefined ? null : v),
  capacidade_animais: (v) => (v === null || v === undefined ? null : v),
  ativo: (v) => (v === undefined ? undefined : Boolean(v)),
});

/**
 * Extrai só os campos editáveis presentes na entrada.
 *
 * @param {Record<string, unknown>} entrada
 * @returns {Record<string, unknown>}
 */
const camposDe = (entrada) => {
  /** @type {Record<string, unknown>} */
  const saida = {};
  for (const [campo, tratar] of Object.entries(CAMPOS_EDITAVEIS)) {
    if (!Object.prototype.hasOwnProperty.call(entrada, campo)) continue;
    const valor = tratar(entrada[campo]);
    if (valor !== undefined) saida[campo] = valor;
  }
  return saida;
};

/**
 * Lista os setores do tenant autenticado.
 *
 * @param {{auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 */
export const listar = async (contexto) => {
  const auth = exigirAuthContext(contexto?.auth);
  const registros = await listarSetores(auth.clienteId);
  return registros.map(comoSetorPublico);
};

/**
 * Listagem paginada keyset — motor Base1 (D-PROD-55).
 * @param {{auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {Record<string, unknown>} query
 */
export const listarPagina = async (contexto, query = {}) => {
  const auth = exigirAuthContext(contexto?.auth);
  const limit = normalizarLimite(query.limit);
  const empresaId =
    typeof query.empresa_id === 'string' && query.empresa_id.trim()
      ? query.empresa_id.trim()
      : null;
  if (!empresaId) {
    throw new AppError('REQUEST_VALIDATION_FAILED', 'empresa_id é obrigatório');
  }
  const q = typeof query.q === 'string' ? query.q : null;
  let ativo = null;
  if (query.ativo === true || query.ativo === 'true' || query.ativo === '1') ativo = true;
  if (query.ativo === false || query.ativo === 'false' || query.ativo === '0') ativo = false;

  const cursorBruto = typeof query.cursor === 'string' ? query.cursor : null;
  const cursor = cursorBruto ? decodificarCursor(cursorBruto) : null;
  if (cursorBruto && !cursor) {
    throw new AppError('REQUEST_VALIDATION_FAILED', 'cursor inválido', { details: { field: 'cursor', reason: 'cursor_invalido' } });
  }

  const filtro = { empresaId, q, ativo, cursor, limit };
  const [registros, total] = await Promise.all([
    listarSetoresPagina(auth.clienteId, filtro),
    contarSetores(auth.clienteId, { empresaId, q, ativo }),
  ]);

  return montarEnvelopeKeyset({
    registros,
    limit,
    total,
    mapItem: comoSetorPublico,
  });
};

/**
 * Cria um setor.
 *
 * Tudo numa transação só: reserva do número, gravação e auditoria. Se a
 * auditoria falhar, a linha não fica — é o que o contrato quer dizer com
 * "falha crítica de auditoria é observável, nunca silenciosa". O inverso
 * — gravar e perder o rastro — seria um registro que ninguém sabe de onde veio.
 *
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {Record<string, unknown>} entrada
 */
/** @param {any} contexto @param {Record<string, unknown>} entrada @param {string|null} idDoAparelho */
const criarComId = async (contexto, entrada, idDoAparelho) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();

  const criado = await prisma.$transaction(async (tx) => {
    const campos = camposDe(entrada);
    const empresaId = await exigirEmpresaDoCadastro(tx, auth.clienteId, campos.empresa_id);
    const extras = await extrasParaGravar(tx, contexto, 'setor', entrada, { empresa_id: empresaId });
    const numero = await reservarNumero(tx, {
      clienteId: auth.clienteId,
      entidade: ENTIDADE_SEQUENCIA,
      escopoTipo: escopoDaNumeracao(),
    });

    const registro = await inserirSetor(tx, {
      ...(idDoAparelho ? { id: idDoAparelho } : {}),
      ...campos,
      ...extras.dados,
      cliente_id: auth.clienteId,
      numero_setor: String(numero),
    });

    const publico = comoSetorPublico(registro);

    await registrarEvento(
      contexto,
      {
        acao: 'create',
        entidade: 'Setor',
        entidadeId: registro.id,
        dadosNovos: { ...publico, ...extras.depois },
      },
      tx
    );

    return publico;
  });

  return criado;
};

/**
 * D-PROD-355 — cria com o id gerado no aparelho (como lote e cocho, D-PROD-308): repetir a MESMA criação (resposta
 * perdida com o sinal fraco, app fechado no meio) devolve o registro já criado em vez de gravar outro em dobro.
 * Sem id do aparelho, o servidor gera o id, como antes.
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {Record<string, unknown>} entrada
 */
export const criar = async (contexto, entrada) => {
  const auth = exigirAuthContext(contexto?.auth);
  const { registro } = await criarComIdDoAparelho({
    id: idDoAparelhoDe(entrada?.id),
    clienteId: auth.clienteId,
    entidade: 'Setor',
    buscar: async (id) => {
      const registro = await getPrismaClient().setor.findUnique({ where: { id } });
      if (registro) return { cliente_id: registro.cliente_id, registro: registro.cliente_id === auth.clienteId ? comoSetorPublico(registro) : null };
      return (await foiExcluidoNoHistorico(auth.clienteId, 'Setor', id)) ? { cliente_id: auth.clienteId, excluido: true, registro: null } : null;
    },
    criar: (id) => criarComId(contexto, entrada, id),
  });
  return registro;
};

/**
 * Atualiza um setor do tenant.
 *
 * A leitura anterior acontece **dentro** da transação e pelo unique composto
 * `[cliente_id, id]`: é ela que transforma "id de outro cliente" em "não
 * existe", e é dela que sai o `dados_anteriores` da auditoria.
 *
 * O código é `SETOR_NOT_FOUND`, não `TENANT_SCOPE_VIOLATION`. Os dois
 * descreveriam o caso do id alheio, mas o 403 **confirma** que o registro
 * existe em outro tenant — devolve informação sobre dado que o chamador não
 * pode ver. E `ATTACHMENT_OWNER_INVALID`, apesar de ser o 404 do contrato, fala
 * de anexo: usá-lo aqui só para evitar criar um código próprio tornaria o
 * vocabulário mentiroso.
 *
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {string} id
 * @param {Record<string, unknown>} entrada
 */
export const atualizar = async (contexto, id, entrada) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();

  return prisma.$transaction(async (tx) => {
    const { versaoEsperada, resto } = separarVersaoEsperada(entrada);
    await travarParaEditar(tx, 'Setor', auth.clienteId, id);
    const anterior = await buscarSetor(auth.clienteId, id, tx);
    if (!anterior) throw setorNotFound();

    const campos = camposDe(resto);
    await exigirVersaoEsperada(tx, { clienteId: auth.clienteId, entidade: 'Setor', registro: anterior, versaoEsperada, rotulo: 'o setor', pedido: campos });
    const extras = await extrasParaGravar(tx, contexto, 'setor', entrada, { id, empresa_id: anterior.empresa_id });
    const dados = { ...campos, ...extras.dados };
    const registro = Object.keys(dados).length
      ? await atualizarSetorPorId(tx, auth.clienteId, id, dados)
      : anterior;

    // Renomeação: propaga para o `setor_nome` das áreas, na MESMA transação
    // (P4.2, D-PROD-31). Enquanto `AreaPastagem` era da Base44, quem fazia isso
    // era `syncEntityReferences` — depois, fora de transação, e podendo falhar
    // em silêncio. Agora o nome antigo não sobrevive ao commit.
    //
    // A comparação é contra o valor anterior, não contra a presença do campo:
    // um PATCH que reenvia o mesmo nome não deve varrer as áreas à toa.
    if (registro.nome !== anterior.nome) {
      await propagarNomeDoSetor(tx, auth.clienteId, id, registro.nome);
      // Tarefas pela área deste setor, nunca só pelo nome (REF-03, D-PROD-137).
      await propagarSetorNome(tx, auth.clienteId, { setorId: id, nomeAntigo: anterior.nome, nomeNovo: registro.nome });
      // G4 — as demais cópias do nome (lote, cocho, bebedouro, movimentações do
      // mapa) também na MESMA transação, casadas por setor_id na empresa do
      // setor. Antes dependiam de o front chamar /referencias/sincronizar depois
      // do PATCH; se essa chamada falhasse, o nome antigo ficava.
      const resultado = await propagarDependentes(
        tx,
        { clienteId: auth.clienteId, empresaId: String(registro.empresa_id), id },
        ORIGENS.Setor.dependentes,
        registro
      );
      await registrarPropagacao(contexto, 'Setor', id, resultado, tx);
    }

    const publico = comoSetorPublico(registro);

    await registrarEvento(
      contexto,
      {
        acao: 'update',
        entidade: 'Setor',
        entidadeId: id,
        dadosAnteriores: { ...comoSetorPublico(anterior), ...extras.antes },
        dadosNovos: { ...publico, ...extras.depois },
      },
      tx
    );

    return publico;
  }, OPCOES_TRANSACAO);
};
