/**
 * Serviço de CategoriaManejo (P5.4).
 *
 * D-PROD-195 — toda categoria tem uma Curva de Ganho (CADCURVAGANHO)
 * OBRIGATÓRIA e da MESMA fazenda (FK composta cliente_id + empresa_id +
 * curva_ganho_id, Restrict). A curva é lida `FOR SHARE` na transação da
 * escrita, o que serializa com a exclusão e a inativação da curva.
 */
import { getPrismaClient } from '../../database/prismaClient.js';
import { criarComIdDoAparelho, foiExcluidoNoHistorico, idDoAparelhoDe } from '../../shared/idempotency/idDoAparelho.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { AppError, categoriaDeleteBlocked } from '../../shared/errors/AppError.js';
import { registrarEvento } from '../auditoria/auditService.js';
import { exigirEmpresaDoTenant } from '../gestao/gestaoComum.js';
import { lerCurvaParaUso, listarOpcoesCurvas } from '../curvasGanho/curvaGanhoRepository.js';
import { exigirSomenteColunasGravaveis } from '../../shared/prisma/colunasGravaveis.js';
import {
  FAIXAS_IDADE_CATEGORIA_MANEJO,
  categoriaOficialDaCategoriaManejo,
  derivaCategoriaOficial,
  faixaIdadeDaLista,
  sexoOficial,
} from '../movimentacoesMapa/categoriaOficialDerivada.js';
import {
  listarRegistros,
  buscarRegistro,
  inserirRegistro,
  atualizarRegistroPorId,
  excluirRegistroPorId,
  levarNomeAosAnimais,
  animaisPorCategoriaOficial,
} from './categoriaManejoRepository.js';
import { guardarNaLixeira } from '../lixeira/lixeiraGuardar.js';
import { vinculosQuePrendem } from '../vinculos/vinculosRegra.js';



const erroNaoEncontrado = () => new AppError('CATEGORIA_MANEJO_NOT_FOUND', 'CategoriaManejo não encontrado');

const ENTIDADE = 'CategoriaManejo';

/**
 * D-PROD-186 (MAIKE-CATEGORIA-MANEJO-ENXUGAR, Fatia C) e D-PROD-187
 * (MAIKE-CATEGORIA-MANEJO-CADCATEGORIA, Fatia D) — chaves que SAÍRAM do
 * contrato de CategoriaManejo. As 15 da Fatia C e, na Fatia D, o vínculo com o
 * ícone oficial (`catalogo_categoria_visual_id`, emenda do proprietário) já não
 * existem no banco (migration CONTRACT `20261113500000_categoria_manejo_cadcategoria`)
 * nem no Prisma Client, então o allowlist de `exigirSomenteColunasGravaveis` as
 * recusaria com 400. Mesmo padrão da D-PROD-181: para não quebrar cliente
 * antigo (aba aberta, fila offline), elas são retiradas do corpo AQUI, antes do
 * allowlist — 201/200, e nada delas é gravado nem devolvido. Lista fechada;
 * qualquer outra chave desconhecida continua 400.
 */
export const CHAVES_LEGADAS_IGNORADAS = Object.freeze([
  'raca',
  'categoria_oficial',
  'ganho_peso_anual_kg',
  'gmd_janeiro',
  'gmd_fevereiro',
  'gmd_marco',
  'gmd_abril',
  'gmd_maio',
  'gmd_junho',
  'gmd_julho',
  'gmd_agosto',
  'gmd_setembro',
  'gmd_outubro',
  'gmd_novembro',
  'gmd_dezembro',
  'catalogo_categoria_visual_id',
]);

const LEGADAS = new Set(CHAVES_LEGADAS_IGNORADAS);

/**
 * D-PROD-465 — colunas que ficaram no banco SEM USO: a API não grava nem devolve. A UA é só 1 UA = 450 kg de peso
 * vivo; a "UA por cabeça" saiu da tela. O cliente antigo que ainda a envia não leva 400: a chave é descartada.
 */
export const COLUNAS_SEM_USO = Object.freeze(['ua_cabeca']);
const SEM_USO = new Set(COLUNAS_SEM_USO);

/**
 * D-PROD-195 — eco do servidor: `curva_ganho_nome` vem da relação com a curva
 * e nunca é gravado; o cliente que reenvia o registro lido não leva 400.
 */
const ECOS_DERIVADOS = new Set(['curva_ganho_nome']);

/**
 * Tira as chaves legadas, as colunas sem uso (D-PROD-465) e os ecos derivados, e só então aplica o allowlist de colunas.
 * @param {unknown} entrada
 * @returns {Record<string, unknown>}
 */
const colunasDoCorpo = (entrada) => {
  const corpo =
    entrada && typeof entrada === 'object' && !Array.isArray(entrada)
      ? Object.fromEntries(Object.entries(entrada).filter(([chave]) => !LEGADAS.has(chave) && !SEM_USO.has(chave) && !ECOS_DERIVADOS.has(chave)))
      : entrada;
  return exigirSomenteColunasGravaveis(ENTIDADE, corpo);
};

const CAMPOS_IDADE = /** @type {const} */ (['idade_minima_meses', 'idade_maxima_meses']);
/** Teto do INT4 do Postgres: acima disso o Prisma estouraria (500). */
const IDADE_MAXIMA_ACEITA = 2_147_483_647;

/** Rótulos das cinco faixas aceitas, para a mensagem de erro. */
const FAIXAS_ACEITAS = FAIXAS_IDADE_CATEGORIA_MANEJO.map((f) => f.rotulo).join(', ');

/**
 * @param {string} campo
 * @param {string} reason
 * @param {string} mensagem
 */
const campoInvalido = (campo, reason, mensagem) =>
  new AppError('REQUEST_VALIDATION_FAILED', mensagem, { details: { entidade: ENTIDADE, field: campo, reason } });

/**
 * Normaliza uma idade em meses: `null`/'' → null; inteiro ≥ 0 (número ou
 * texto só com dígitos) → número; o resto → 400.
 * @param {string} campo
 * @param {unknown} valor
 * @returns {number | null}
 */
const normalizarIdade = (campo, valor) => {
  if (valor === null) return null;
  if (typeof valor === 'string') {
    const limpo = valor.trim();
    if (limpo === '') return null;
    if (!/^\d+$/.test(limpo)) {
      throw campoInvalido(campo, 'inteiro_nao_negativo', `${campo} deve ser um número inteiro de meses, maior ou igual a zero`);
    }
    valor = Number(limpo);
  }
  if (typeof valor !== 'number' || !Number.isInteger(valor) || valor < 0 || valor > IDADE_MAXIMA_ACEITA) {
    throw campoInvalido(campo, 'inteiro_nao_negativo', `${campo} deve ser um número inteiro de meses, maior ou igual a zero`);
  }
  return valor;
};

/** @param {Record<string, unknown>} obj @param {string} campo */
const tem = (obj, campo) => Object.prototype.hasOwnProperty.call(obj, campo);

/**
 * Faixa de idade (decisão do proprietário, 2026-11-13): o par
 * (`idade_minima_meses`, `idade_maxima_meses`) é EXATAMENTE uma das cinco
 * faixas fixas de `FAIXAS_IDADE_CATEGORIA_MANEJO`.
 *  - POST: obrigatória (`faixa_obrigatoria` sem nenhuma das duas; senão
 *    `faixa_fora_da_lista`).
 *  - PATCH: só quando o corpo traz alguma das duas chaves; o lado não enviado
 *    é o valor já gravado. Corpo sem chave de idade NUNCA é recusado por causa
 *    do par legado gravado (mesmo invertido ou fora da lista).
 * @param {Record<string, unknown>} dados
 * @param {Record<string, unknown> | null} existente `null` no POST
 * @returns {Record<string, unknown>}
 */
const validarFaixaIdade = (dados, existente) => {
  const enviou = CAMPOS_IDADE.some((campo) => tem(dados, campo));
  if (existente && !enviou) return dados;
  const saida = { ...dados };
  for (const campo of CAMPOS_IDADE) {
    if (tem(saida, campo)) saida[campo] = normalizarIdade(campo, saida[campo]);
  }
  /** @param {string} campo */
  const efetivo = (campo) => (tem(saida, campo) ? saida[campo] : (existente?.[campo] ?? null));
  const minima = efetivo('idade_minima_meses');
  const maxima = efetivo('idade_maxima_meses');
  if (!existente && minima === null && maxima === null) {
    throw campoInvalido('idade_minima_meses', 'faixa_obrigatoria', `a faixa de idade é obrigatória: ${FAIXAS_ACEITAS}`);
  }
  if (!faixaIdadeDaLista(minima, maxima)) {
    throw campoInvalido('idade_minima_meses', 'faixa_fora_da_lista', `a faixa de idade deve ser uma destas: ${FAIXAS_ACEITAS}`);
  }
  return saida;
};

/** Grafia gravada de cada sexo aceito. */
const SEXO_GRAVADO = Object.freeze({ MACHO: 'Macho', FEMEA: 'Fêmea' });

/**
 * Sexo (decisão do proprietário, 2026-11-13): Macho ou Fêmea, gravado nessa
 * grafia ('MACHO', 'femea' etc. são aceitos e normalizados).
 *  - POST: obrigatório.
 *  - PATCH: só quando o corpo traz `sexo`; aí não pode ser vazio nem outro valor.
 * @param {Record<string, unknown>} dados
 * @param {boolean} criando
 * @returns {Record<string, unknown>}
 */
const validarSexo = (dados, criando) => {
  if (!criando && !tem(dados, 'sexo')) return dados;
  const valor = dados.sexo;
  if (valor === undefined || valor === null || (typeof valor === 'string' && valor.trim() === '')) {
    throw campoInvalido('sexo', 'sexo_obrigatorio', 'o sexo é obrigatório: Macho ou Fêmea');
  }
  const sexo = typeof valor === 'string' ? sexoOficial(valor) : null;
  if (!sexo) throw campoInvalido('sexo', 'sexo_invalido', 'o sexo deve ser Macho ou Fêmea');
  return { ...dados, sexo: SEXO_GRAVADO[sexo] };
};

/**
 * D-PROD-198: peso objetivo (kg por cabeça), opcional. Vazio/null limpa; número
 * finito > 0 e até 3.000 kg (o mesmo teto por cabeça do manejo), 2 casas.
 */
const PESO_OBJETIVO_MAXIMO_KG = 3000;
/**
 * Número digitado em pt-BR: "1.200" e "1.200,5" são milhar (não 1,2);
 * "450,5" e "450.5" são decimais. NaN quando não é número.
 * @param {string} texto
 */
const numeroPtBr = (texto) => {
  const t = texto.trim();
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(t)) return Number(t.replace(/\./g, '').replace(',', '.'));
  if (!/^\d+([.,]\d+)?$/.test(t)) return NaN;
  return Number(t.replace(',', '.'));
};

const validarPesoObjetivo = (dados) => {
  if (!tem(dados, 'peso_objetivo_kg')) return dados;
  const bruto = dados.peso_objetivo_kg;
  if (bruto === null || bruto === undefined || (typeof bruto === 'string' && bruto.trim() === '')) return { ...dados, peso_objetivo_kg: null };
  const n = typeof bruto === 'number' ? bruto : typeof bruto === 'string' ? numeroPtBr(bruto) : NaN;
  if (!Number.isFinite(n) || n <= 0 || n > PESO_OBJETIVO_MAXIMO_KG) {
    throw campoInvalido('peso_objetivo_kg', 'peso_objetivo_invalido', `o peso objetivo deve ser maior que 0 e até ${PESO_OBJETIVO_MAXIMO_KG} kg`);
  }
  return { ...dados, peso_objetivo_kg: Math.round(n * 100) / 100 };
};

const CAMPO_CURVA = 'curva_ganho_id';
/** D-PROD-195 — FK composta da categoria para a curva (mesma fazenda). */
const FK_DA_CURVA = 'CADCATEGORIA_cliente_id_empresa_id_curva_ganho_id_fkey';

const curvaObrigatoria = () => campoInvalido(CAMPO_CURVA, 'curva_obrigatoria', 'a curva de ganho é obrigatória');
const curvaInexistente = () => campoInvalido(CAMPO_CURVA, 'curva_inexistente', 'a curva de ganho não existe nesta fazenda');

/**
 * Id da curva vindo do corpo: `null`/'' → `curva_obrigatoria`; não texto →
 * `curva_inexistente` (nenhuma curva tem esse id).
 * @param {unknown} valor
 * @returns {string}
 */
const idDaCurva = (valor) => {
  if (valor === null || valor === undefined) throw curvaObrigatoria();
  if (typeof valor !== 'string') throw curvaInexistente();
  const limpo = valor.trim();
  if (limpo === '') throw curvaObrigatoria();
  return limpo;
};

/**
 * Curva de ganho (D-PROD-195), sempre na transação da escrita:
 *  - POST: obrigatória (`curva_obrigatoria`);
 *  - PATCH: conferida quando o corpo traz `curva_ganho_id` (null/'' →
 *    `curva_obrigatoria`) OU troca `empresa_id` (a curva gravada precisa ser
 *    da fazenda nova);
 *  - a curva precisa existir no tenant E na fazenda efetiva: outra fazenda,
 *    outro tenant ou inexistente → `curva_inexistente`, sem oráculo;
 *  - inativa → `curva_inativa` só quando a curva é informada/trocada; manter a
 *    curva gravada (mesmo id, mesma fazenda) que depois foi inativada é permitido.
 * A leitura `FOR SHARE` segura a curva até o commit (exclusão espera).
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {string} clienteId
 * @param {Record<string, unknown>} dados
 * @param {Record<string, any> | null} existente `null` no POST
 * @returns {Promise<Record<string, unknown>>}
 */
const validarCurva = async (tx, clienteId, dados, existente) => {
  const enviou = tem(dados, CAMPO_CURVA);
  if (!existente && !enviou) throw curvaObrigatoria();
  const mudaEmpresa = Boolean(existente) && tem(dados, 'empresa_id') && dados.empresa_id !== existente?.empresa_id;
  if (existente && !enviou && !mudaEmpresa) return dados;
  const saida = { ...dados };
  if (enviou) saida[CAMPO_CURVA] = idDaCurva(dados[CAMPO_CURVA]);
  const curvaId = /** @type {string} */ (enviou ? saida[CAMPO_CURVA] : existente?.curva_ganho_id);
  const empresaId = tem(saida, 'empresa_id') ? saida.empresa_id : existente?.empresa_id;
  if (typeof empresaId !== 'string' || empresaId.trim() === '') {
    throw campoInvalido('empresa_id', 'empresa_obrigatoria', 'empresa_id é obrigatório');
  }
  const curva = await lerCurvaParaUso(tx, clienteId, empresaId, curvaId);
  if (!curva) throw curvaInexistente();
  const mantem = Boolean(existente) && curvaId === existente?.curva_ganho_id && empresaId === existente?.empresa_id;
  if (!curva.ativo && !mantem) {
    throw campoInvalido(CAMPO_CURVA, 'curva_inativa', 'a curva de ganho está inativa: escolha uma curva ativa');
  }
  return saida;
};

/**
 * Rede de segurança da escrita: a FK da curva recusou (P2003) → o mesmo 400
 * `curva_inexistente` da validação, nunca o 403 genérico do P2003.
 * @template T
 * @param {() => Promise<T>} executar
 * @returns {Promise<T>}
 */
const comFkDaCurvaEstavel = async (executar) => {
  try {
    return await executar();
  } catch (erro) {
    const e = /** @type {any} */ (erro);
    const texto = `${String(e?.meta?.constraint ?? '')} ${String(e?.meta?.field_name ?? '')} ${String(e?.message ?? '')}`;
    if (e?.code === 'P2003' && texto.includes(FK_DA_CURVA)) throw curvaInexistente();
    throw erro;
  }
};

/**
 * Saída pública (resposta e auditoria) com lista EXPLÍCITA de campos
 * (D-PROD-186/D-PROD-187): o tenant não sai, e nenhum campo fora do contrato
 * sai, mesmo que alguém passe aqui uma linha lida sem a seleção do repositório.
 * @param {Record<string, unknown>} registro
 */
export const comoPublico = (registro) => ({
  id: registro.id,
  empresa_id: registro.empresa_id,
  nome: registro.nome,
  sigla: registro.sigla ?? null,
  especie: registro.especie ?? null,
  sexo: registro.sexo ?? null,
  idade_minima_meses: registro.idade_minima_meses ?? null,
  idade_maxima_meses: registro.idade_maxima_meses ?? null,
  // D-PROD-195: a curva de ganho e o nome dela (da relação; null se a linha veio sem ela).
  curva_ganho_id: registro.curva_ganho_id ?? null,
  curva_ganho_nome: /** @type {{ nome?: string } | null | undefined} */ (registro.curvaGanho)?.nome ?? null,
  // D-PROD-198: peso objetivo (kg/cabeça), opcional.
  peso_objetivo_kg: registro.peso_objetivo_kg === null || registro.peso_objetivo_kg === undefined ? null : Number(registro.peso_objetivo_kg),
  ativo: registro.ativo,
  created_date: registro.createdAt instanceof Date ? registro.createdAt.toISOString() : registro.createdAt,
  updated_date: registro.updatedAt instanceof Date ? registro.updatedAt.toISOString() : registro.updatedAt,
});

/** @param {{ grupos: number, entradas: number, formulacoes: number }} usos */
const mensagemDaCategoriaEmUso = ({ grupos, entradas, formulacoes }) => {
  const onde = [
    grupos + entradas > 0 ? 'animais lançados com ela' : null,
    formulacoes > 0 ? 'formulação que a usa' : null,
  ].filter(Boolean).join(' e ');
  return `não é possível excluir a categoria de manejo: há ${onde}; inative-a`;
};

/** @param {{auth: import('../../shared/auth/authContext.js').AuthContext}} contexto */
export const listar = async (contexto, filtros = {}) => {
  const auth = exigirAuthContext(contexto?.auth);
  const registros = await listarRegistros(auth.clienteId, filtros);
  return registros.map(comoPublico);
};

/** @param {any} contexto @param {any} entrada @param {string|null} idDoAparelho */
const criarComId = async (contexto, entrada, idDoAparelho) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();
  const criado = await comFkDaCurvaEstavel(() => prisma.$transaction(async (tx) => {
    /** @type {Record<string, unknown>} */
    const dados = {
      ...(await validarCurva(tx, auth.clienteId, validarPesoObjetivo(validarFaixaIdade(validarSexo(colunasDoCorpo(entrada), true), null)), null)),
      ...(idDoAparelho ? { id: idDoAparelho } : {}),
      cliente_id: auth.clienteId,
    };

    const registro = await inserirRegistro(tx, dados);
    await registrarEvento(
      contexto,
      { acao: 'create', entidade: 'CategoriaManejo', entidadeId: registro.id, dadosNovos: comoPublico(registro) },
      tx
    );
    return registro;
  }));
  return comoPublico(criado);
};

/**
 * Cria com o id gerado no aparelho, como os outros cadastros (D-PROD-308): repetir a MESMA criação (a resposta se perdeu
 * com o sinal fraco) devolve a categoria já criada em vez de gravar outra. Sem id do aparelho, o servidor gera o id.
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {any} entrada
 */
export const criar = async (contexto, entrada) => {
  const auth = exigirAuthContext(contexto?.auth);
  const { registro } = await criarComIdDoAparelho({
    id: idDoAparelhoDe(entrada?.id),
    clienteId: auth.clienteId,
    entidade: ENTIDADE,
    buscar: async (id) => {
      const existente = await getPrismaClient().categoriaManejo.findUnique({ where: { id }, select: { cliente_id: true } });
      if (existente) return { cliente_id: existente.cliente_id, registro: existente.cliente_id === auth.clienteId ? comoPublico(/** @type {any} */ (await buscarRegistro(auth.clienteId, id))) : null };
      return (await foiExcluidoNoHistorico(auth.clienteId, ENTIDADE, id)) ? { cliente_id: auth.clienteId, excluido: true, registro: null } : null;
    },
    criar: (id) => criarComId(contexto, entrada, id),
  });
  return registro;
};

/**
 * O gado no pasto guarda a categoria oficial (sexo + faixa: "Boi 25 a 36 meses"). Trocar o sexo ou a faixa por outra que não
 * é a desses animais é recusado: o grupo ficaria "Boi, Macho" ligado a uma categoria "Fêmea". Passa a troca que não muda a
 * oficial (0 a 8 → 9 a 12) e a que conserta o cadastro para a oficial que os animais já têm.
 * @param {any} tx @param {string} clienteId @param {Record<string, any>} antes @param {Record<string, any>} depois
 */
const exigirCategoriaDosAnimais = async (tx, clienteId, antes, depois) => {
  if (categoriaOficialDaCategoriaManejo(antes) === categoriaOficialDaCategoriaManejo(depois)) return;
  const fora = (await animaisPorCategoriaOficial(tx, clienteId, antes.id)).filter((/** @type {any} */ g) => !derivaCategoriaOficial(depois, g.categoria));
  if (!fora.length) return;
  const cabecas = fora.reduce((/** @type {number} */ t, /** @type {any} */ g) => t + Number(g._sum.quantidade_cabecas ?? 0), 0);
  throw new AppError('CATEGORIA_MANEJO_COM_ANIMAIS', `o sexo e a faixa de idade não mudam com ${cabecas} ${cabecas === 1 ? 'animal' : 'animais'} no pasto nesta categoria; crie outra categoria e use Mudança de categoria; nada foi gravado`, {
    details: { id: antes.id, cabecas },
  });
};

export const atualizar = async (contexto, id, entrada) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();
  const atualizado = await comFkDaCurvaEstavel(() => prisma.$transaction(async (tx) => {
    const existente = await buscarRegistro(auth.clienteId, id, tx);
    if (!existente) throw erroNaoEncontrado();
    const dados = await validarCurva(tx, auth.clienteId, validarPesoObjetivo(validarFaixaIdade(validarSexo(colunasDoCorpo(entrada), false), existente)), existente);
    // Corpo só com chaves legadas (ou só ecos do servidor): nada a gravar.
    // Mesmo desenho da D-PROD-181 — não toca a linha (nem `updatedAt`) e a
    // auditoria registra a edição com antes = depois.
    const registro = Object.keys(dados).length
      ? await atualizarRegistroPorId(tx, auth.clienteId, id, dados)
      : existente;
    await exigirCategoriaDosAnimais(tx, auth.clienteId, existente, registro);
    if (tem(dados, 'nome')) await levarNomeAosAnimais(tx, auth.clienteId, registro);
    await registrarEvento(
      contexto,
      {
        acao: 'update',
        entidade: 'CategoriaManejo',
        entidadeId: id,
        dadosAnteriores: comoPublico(existente),
        dadosNovos: comoPublico(registro),
      },
      tx
    );
    return registro;
  }));
  return comoPublico(atualizado);
};

/**
 * D-PROD-702: categoria em uso (animais, entradas de animais ou formulação) → 409 `CATEGORIA_DELETE_BLOCKED` com as
 * contagens; nada é apagado e a saída é inativar.
 */
export const excluir = async (contexto, id) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();
  await prisma.$transaction(async (tx) => {
    const existente = await buscarRegistro(auth.clienteId, id, tx);
    if (!existente) throw erroNaoEncontrado();
    const presos = await vinculosQuePrendem(tx, auth.clienteId, 'CategoriaManejo', existente); // D-PROD-770
    const quantos = (/** @type {string} */ chave) => presos.find((p) => p.chave === chave)?.quantidade ?? 0;
    const usos = { grupos: quantos('animais_no_pasto'), entradas: quantos('entradas_animais'), formulacoes: quantos('formulacoes') };
    if (presos.length) throw categoriaDeleteBlocked(mensagemDaCategoriaEmUso(usos), { details: usos });
    await guardarNaLixeira(contexto, tx, { entidade: 'CategoriaManejo', id });
    await excluirRegistroPorId(tx, auth.clienteId, id);
    await registrarEvento(
      contexto,
      { acao: 'delete', entidade: 'CategoriaManejo', entidadeId: id, dadosAnteriores: comoPublico(existente) },
      tx
    );
  });
};

/**
 * D-PROD-195 — opções do seletor de curva da Categoria de Manejo: as curvas da
 * fazenda (`exigirEmpresaDoTenant`: outra ou inexistente → 404), só
 * `{ id, nome, ativo }`, em ordem de nome. Quem cria ou edita categoria (o
 * cadastro rápido do lote incluído) lê sem precisar da tela de curvas.
 * @param {{auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {{ empresa_id?: unknown }} consulta
 */
export const opcoesCurvasGanho = async (contexto, consulta) => {
  const auth = exigirAuthContext(contexto?.auth);
  const empresaId = await exigirEmpresaDoTenant(getPrismaClient(), auth.clienteId, consulta?.empresa_id);
  return listarOpcoesCurvas(auth.clienteId, empresaId);
};
