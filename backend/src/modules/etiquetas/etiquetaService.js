/**
 * D-PROD-590 — Etiquetas QR e NFC: o que uma etiqueta abre.
 *
 * A etiqueta guarda só "tipo de cadastro + id do item" (nada secreto). Quem a lê precisa estar logado:
 * o servidor confere o tenant (R11), a empresa, se o item existe e o que a pessoa pode fazer nele, pelo
 * catálogo do sistema (D-PROD-586). Sem nenhuma operação permitida, a resposta é a mesma de item que não
 * existe (404), para a etiqueta não revelar o que há na conta.
 *
 * Dois formatos, os dois aceitos na leitura:
 *  - curto (QR pequeno, NFC de texto):  `MAK1:<cadastro>:<id>`
 *  - endereço (a câmera do celular abre): `<origem>/e/<cadastro>/<id>` — do endereço só o caminho conta.
 *
 * Fail-closed: todo cadastro do catálogo precisa estar no mapa abaixo (o teste confere), e o campo de nome
 * e a empresa do mapa precisam existir no modelo do Prisma; senão o módulo não carrega.
 */

import { Prisma } from '@prisma/client';

import { getPrismaClient } from '../../database/prismaClient.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { carregarAutorizacao } from '../../shared/auth/autorizacaoTela.js';
import { AppError } from '../../shared/errors/AppError.js';
import { exigirEmpresaDoTenant } from '../gestao/gestaoComum.js';
import { CATALOGO, buscarCadastro, operacoesDoCadastroPermitidas } from '../../catalogoSistema/catalogoSistema.js';

export const VERSAO_CODIGO = 'MAK1';
export const TAMANHO_MAXIMO_CODIGO = 512;

const PADRAO_CADASTRO = /^[a-z][a-z0-9_]{1,39}$/;
const PADRAO_ID = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * Como mostrar o item de cada cadastro: o campo do nome, um campo de apoio (opcional) e se o item é de uma
 * empresa (`empresa_id`) ou da conta toda (o depósito é da conta: serve a todas as empresas).
 */
export const LEITURA_DOS_CADASTROS = Object.freeze({
  local_estoque: { nome: 'nome', apoio: 'numero_local', por_empresa: false },
  produto: { nome: 'nome_produto', apoio: null, por_empresa: true },
  bem_patrimonial: { nome: 'nome', apoio: 'placa', por_empresa: true },
});

const MODELOS = new Map(Prisma.dmmf.datamodel.models.map((m) => [m.name, m]));
const delegadoDe = (entidade) => entidade.charAt(0).toLowerCase() + entidade.slice(1);

/** Confere o mapa contra o catálogo e o Prisma. Lança se faltar algo. */
export const montarLeituras = (catalogo = CATALOGO, leituras = LEITURA_DOS_CADASTROS) => {
  const problemas = [];
  const mapa = new Map();
  for (const c of catalogo.cadastros) {
    const l = leituras[c.id];
    if (!l) { problemas.push(`${c.id}: sem leitura de etiqueta`); continue; }
    const modelo = MODELOS.get(c.entidade);
    const campos = new Set((modelo?.fields ?? []).map((f) => f.name));
    const exigidos = ['id', 'cliente_id', 'ativo', l.nome, ...(l.apoio ? [l.apoio] : []), ...(l.por_empresa ? ['empresa_id'] : [])];
    const faltam = exigidos.filter((campo) => !campos.has(campo));
    if (!modelo || faltam.length) problemas.push(`${c.id}: o modelo ${c.entidade} não tem ${faltam.join(', ') || 'definição'}`);
    mapa.set(c.id, { ...l, entidade: c.entidade, descricao: c.descricao });
  }
  for (const id of Object.keys(leituras)) if (!catalogo.cadastros.some((c) => c.id === id)) problemas.push(`${id}: leitura sem cadastro no catálogo`);
  if (problemas.length) throw new Error(`Etiquetas inválidas: ${problemas.join('; ')}`);
  return mapa;
};

const LEITURAS = montarLeituras();

/** O texto curto da etiqueta. Não confere se o item existe. */
export const codigoDaEtiqueta = (cadastro, id) => `${VERSAO_CODIGO}:${cadastro}:${id}`;

/** O endereço da etiqueta, a partir da origem pública do app (sem barra no fim). */
export const enderecoDaEtiqueta = (origem, cadastro, id) => `${origem}/e/${encodeURIComponent(cadastro)}/${encodeURIComponent(id)}`;

/** A origem pública do app: `ETIQUETA_ORIGEM`, senão a primeira de `FRONTEND_ORIGINS`. Nula se nenhuma for https/http válida. */
export const origemPublica = (env = process.env) => {
  const candidata = (env.ETIQUETA_ORIGEM || String(env.FRONTEND_ORIGINS ?? '').split(',')[0] || '').trim();
  try {
    const url = new URL(candidata);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return null;
    return url.origin;
  } catch {
    return null;
  }
};

const invalido = (motivo) => new AppError('REQUEST_VALIDATION_FAILED', `Código de etiqueta inválido: ${motivo}.`, { details: { field: 'codigo' } });
const naoEncontrada = () => new AppError('ETIQUETA_NAO_ENCONTRADA', 'Esta etiqueta não abre nada para você nesta empresa.');

/**
 * Lê o código (curto ou endereço) e devolve `{ cadastro, id }`. Pura; não confere existência.
 * @param {unknown} codigo
 */
export const lerCodigo = (codigo) => {
  const bruto = typeof codigo === 'string' ? codigo.trim() : '';
  if (!bruto) throw invalido('vazio');
  if (bruto.length > TAMANHO_MAXIMO_CODIGO) throw invalido('longo demais');
  let partes;
  if (bruto.startsWith(`${VERSAO_CODIGO}:`)) {
    partes = bruto.slice(VERSAO_CODIGO.length + 1).split(':');
  } else {
    let url;
    try { url = new URL(bruto); } catch { throw invalido('formato desconhecido'); }
    if (!['https:', 'http:'].includes(url.protocol)) throw invalido('formato desconhecido');
    const caminho = url.pathname.split('/').filter(Boolean);
    if (caminho.length !== 3 || caminho[0] !== 'e') throw invalido('formato desconhecido');
    try { partes = [decodeURIComponent(caminho[1]), decodeURIComponent(caminho[2])]; } catch { throw invalido('formato desconhecido'); }
  }
  if (partes.length !== 2) throw invalido('formato desconhecido');
  const [cadastro, id] = partes;
  if (!PADRAO_CADASTRO.test(cadastro)) throw invalido('tipo de cadastro');
  if (!PADRAO_ID.test(id)) throw invalido('id do item');
  return { cadastro, id };
};

/**
 * O que a etiqueta abre para a pessoa da sessão, nesta empresa.
 * @param {{ auth: any }} contexto
 * @param {{ codigo: string, empresa_id: string }} filtro
 */
export const resolverEtiqueta = async (contexto, filtro) => {
  const auth = exigirAuthContext(contexto?.auth);
  const { cadastro, id } = lerCodigo(filtro?.codigo);
  const prisma = getPrismaClient();
  const empresaId = await exigirEmpresaDoTenant(prisma, auth.clienteId, filtro?.empresa_id);

  const leitura = LEITURAS.get(cadastro);
  const definicao = buscarCadastro(cadastro);
  if (!leitura || !definicao) throw naoEncontrada();

  const autorizacao = await carregarAutorizacao(contexto);
  const operacoes = operacoesDoCadastroPermitidas(autorizacao, cadastro);
  if (!operacoes.length) throw naoEncontrada();

  const onde = { cliente_id: auth.clienteId, id, ...(leitura.por_empresa ? { empresa_id: empresaId } : {}) };
  const select = { id: true, ativo: true, [leitura.nome]: true, ...(leitura.apoio ? { [leitura.apoio]: true } : {}) };
  const item = await /** @type {any} */ (prisma)[delegadoDe(leitura.entidade)].findFirst({ where: onde, select });
  if (!item) throw naoEncontrada();

  const modulo = CATALOGO.modulos.find((m) => (m.cadastros ?? []).some((c) => c.id === cadastro));
  const origem = origemPublica();
  return {
    cadastro: { id: cadastro, descricao: definicao.descricao, modulo: modulo?.id ?? null },
    item: { id: item.id, nome: item[leitura.nome], apoio: leitura.apoio ? (item[leitura.apoio] ?? null) : null, ativo: item.ativo },
    etiqueta: { codigo: codigoDaEtiqueta(cadastro, item.id), endereco: origem ? enderecoDaEtiqueta(origem, cadastro, item.id) : null },
    operacoes: operacoes.map((op) => ({ id: op.id, tipo: op.tipo, descricao: op.descricao, rota: op.rota, campo_do_item: op.campo_do_item })),
  };
};
