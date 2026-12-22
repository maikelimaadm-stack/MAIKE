/**
 * D-PROD-700 — as CÓPIAS do nome e do login da pessoa guardadas fora da linha de `Usuario`.
 *
 * Vários registros guardam o nome de quem fez, como estava no dia (máquina do serviço, diário, medição, movimento do
 * estoque…), e a auditoria e os recibos das operações guardam o retrato desses registros em JSON. Excluir a conta troca
 * só o texto por "Usuário removido": a linha, o ator, a ação, a data, as quantidades e os valores ficam como estão.
 *
 * Como a cópia é reconhecida, nesta ordem:
 *  1. pelo ID de quem fez (a coluna do autor, ou quem criou o registro segundo a auditoria);
 *  2. sem id, pelo TEXTO IGUAL ao nome ou ao login da pessoa (os de hoje e os antigos, lidos da auditoria do próprio
 *     cadastro), só nas colunas e chaves que guardam quem fez (lista FECHADA) e só quando nenhuma outra conta ativa da
 *     organização usa o mesmo texto: o nome do xará não é tocado.
 *
 * O operador (`operador_nome`, `operador.nome`) é o parceiro do cadastro de funcionários, não a conta: fica.
 */

import { esquecerPessoaNosCanais } from '../canais/esquecerPessoa.js';
import { Prisma } from '@prisma/client';

import { bancoTemMaquinasServico } from '../processosArea/maquinasServicoBanco.js';
import { bancoTemManutencao } from '../manutencao/manutencaoBanco.js';

export const NOME_ANONIMO = 'Usuário removido';

/** Chaves de texto que guardam QUEM FEZ, com a chave do id que anda ao lado delas (quando há). */
const CHAVES_DE_QUEM_FEZ = Object.freeze({
  usuario_nome: 'usuario_id',
  autor_nome: 'autor_id',
  por_nome: 'por_id',
  excluido_por_nome: 'excluido_por_id',
  responsavel: 'responsavel_id',
  registrado_por_nome: null,
  responsavel_geral: null,
  solicitante: null,
  usuario_responsavel: null,
  usuario_login: null,
  por_login: null,
  user_email: null,
  user_nome: null,
});

/**
 * Chaves cujo valor descreve uma CONTA: `{ id, nome }`, `{ id, login }` ou, em `responsaveis`, `{ usuario_id, nome }`.
 * Fora delas, `nome` é o nome do próprio registro (o plano de manutenção também tem `usuario_id` ao lado) e não é tocado.
 */
const OBJETOS_DE_CONTA = Object.freeze(['criado_por', 'confirmado_por', 'cancelado_por', 'registrado_por', 'excluido_por', 'por', 'responsaveis']);

/** Eventos do histórico da tarefa cuja descrição É o nome do responsável. */
const EVENTOS_COM_NOME = Object.freeze(['Responsável incluído', 'Responsável removido']);

const LOTE = 500;

/**
 * @typedef {{ id: string, textos: string[] }} Pessoa
 * @typedef {{ ids: Set<string>, textos: Set<string> }} Procurados
 */

/**
 * Os nomes e logins que a conta já teve. Chamar ANTES de anonimizar (depois, o cadastro já não os tem).
 * @param {import('@prisma/client').Prisma.TransactionClient} tx @param {string} clienteId @param {string} usuarioId
 * @returns {Promise<Pessoa>}
 */
export const lerNomesDaPessoa = async (tx, clienteId, usuarioId) => {
  const [usuario, eventos] = await Promise.all([
    tx.usuario.findUnique({ where: { cliente_id_id: { cliente_id: clienteId, id: usuarioId } }, select: { nome: true, login: true } }),
    tx.auditLog.findMany({
      where: { cliente_id: clienteId, entidade: 'Usuario', entidade_id: usuarioId },
      select: { dados_anteriores: true, dados_novos: true },
    }),
  ]);
  const textos = new Set();
  const juntar = (/** @type {any} */ o) => {
    for (const v of [o?.nome, o?.login]) if (typeof v === 'string' && v.trim() && v !== NOME_ANONIMO) textos.add(v).add(v.trim());
  };
  juntar(usuario);
  for (const e of eventos) {
    juntar(e.dados_anteriores);
    juntar(e.dados_novos);
  }
  return { id: usuarioId, textos: [...textos] };
};

/**
 * Os caminhos do JSON que guardam o nome ou o login de quem está sendo removido. Só lê.
 * @param {unknown} json @param {Procurados} procurados
 * @returns {string[][]}
 */
export const caminhosComNome = (json, { ids, textos }) => {
  /** @type {string[][]} */
  const achados = [];
  const ehTexto = (/** @type {unknown} */ v) => typeof v === 'string' && textos.has(v);
  const ehId = (/** @type {unknown} */ v) => typeof v === 'string' && ids.has(v);
  /** @param {any} no @param {string[]} caminho @param {boolean} conta o nó descreve uma conta */
  const andar = (no, caminho, conta) => {
    if (Array.isArray(no)) {
      no.forEach((item, i) => andar(item, [...caminho, String(i)], conta));
      return;
    }
    if (!no || typeof no !== 'object') return;
    const idDaConta = no.usuario_id ?? no.id;
    for (const [chave, valor] of Object.entries(no)) {
      const aqui = [...caminho, chave];
      if (typeof valor !== 'string') {
        andar(valor, aqui, OBJETOS_DE_CONTA.includes(chave));
        continue;
      }
      if (valor === NOME_ANONIMO) continue;
      const deQuemFez = Object.hasOwn(CHAVES_DE_QUEM_FEZ, chave);
      const idAoLado = deQuemFez ? no[CHAVES_DE_QUEM_FEZ[/** @type {keyof typeof CHAVES_DE_QUEM_FEZ} */ (chave)] ?? ''] : undefined;
      const sai =
        // Com o id ao lado, o id decide (o nome igual de outra conta fica); sem ele, o texto.
        (deQuemFez && (typeof idAoLado === 'string' ? ehId(idAoLado) : ehTexto(valor))) ||
        (conta && (chave === 'nome' || chave === 'login') && (typeof idDaConta === 'string' ? ehId(idDaConta) : ehTexto(valor))) ||
        (chave === 'descricao' && EVENTOS_COM_NOME.includes(no.evento) && ehTexto(valor));
      if (sai) achados.push(aqui);
    }
  };
  andar(json, [], false);
  return achados;
};

/**
 * Troca o nome nos JSON de uma tabela, em lotes. A troca é feita pelo banco, caminho a caminho (`jsonb_set`): o resto do
 * documento não passa pelo JavaScript, então nenhum número perde casas.
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {string} clienteId
 * @param {{ tabela: string, colunas: string[] }} alvo nomes fixos deste arquivo (nunca da requisição)
 * @param {Procurados} procurados
 */
const trocarNosJsons = async (tx, clienteId, { tabela, colunas }, procurados) => {
  const agulhas = [...procurados.ids, ...procurados.textos].map((t) => JSON.stringify(t));
  if (agulhas.length === 0) return;
  const t = Prisma.raw(`"${tabela}"`);
  const cols = colunas.map((c) => Prisma.raw(`"${c}"`));
  // Filtro grosso no banco (o texto entre aspas aparece em algum lugar do documento); quem decide é `caminhosComNome`.
  const aparece = Prisma.join(cols.map((c) => Prisma.sql`EXISTS (SELECT 1 FROM unnest(${agulhas}::text[]) a(v) WHERE strpos(${c}::text, a.v) > 0)`), ' OR ');
  let cursor = '';
  for (;;) {
    const linhas = /** @type {Array<Record<string, any>>} */ (
      await tx.$queryRaw`SELECT "id", ${Prisma.join(cols)} FROM ${t} WHERE "cliente_id" = ${clienteId} AND "id" > ${cursor} AND (${aparece}) ORDER BY "id" LIMIT ${LOTE}::int`
    );
    for (const [i, coluna] of colunas.entries()) {
      const porLinha = linhas.map((l) => ({ id: String(l.id), caminhos: caminhosComNome(l[coluna], procurados) })).filter((l) => l.caminhos.length > 0);
      const rodadas = Math.max(0, ...porLinha.map((l) => l.caminhos.length));
      // Uma linha por rodada (o UPDATE … FROM só aplica uma troca por linha): a rodada k troca o k-ésimo caminho de cada uma.
      for (let k = 0; k < rodadas; k += 1) {
        const destaRodada = porLinha.filter((l) => l.caminhos.length > k);
        await tx.$executeRaw`UPDATE ${t} r SET ${cols[i]} = jsonb_set(r.${cols[i]}, ARRAY(SELECT jsonb_array_elements_text(v.caminho::jsonb)), to_jsonb(${NOME_ANONIMO}::text), false)
          FROM unnest(${destaRodada.map((l) => l.id)}::text[], ${destaRodada.map((l) => JSON.stringify(l.caminhos[k]))}::text[]) v(id, caminho)
          WHERE r."cliente_id" = ${clienteId} AND r."id" = v.id`;
      }
    }
    if (linhas.length < LOTE) return;
    cursor = String(linhas[linhas.length - 1].id);
  }
};

/**
 * Troca as cópias do nome das contas que ACABARAM de ser anonimizadas. Dentro da transação de quem chama.
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {string} clienteId
 * @param {Pessoa[]} pessoas de `lerNomesDaPessoa`, lidas antes de anonimizar
 */
export const removerCopiasDoNome = async (tx, clienteId, pessoas) => {
  if (pessoas.length === 0) return;
  const ids = pessoas.map((p) => p.id);
  await esquecerPessoaNosCanais(tx, clienteId, ids);
  const candidatos = [...new Set(pessoas.flatMap((p) => p.textos))];
  // O xará: o texto que outra conta ainda usa não identifica quem saiu.
  const emUso = await tx.usuario.findMany({
    where: { cliente_id: clienteId, excluido_em: null, id: { notIn: ids }, OR: [{ nome: { in: candidatos } }, { login: { in: candidatos } }] },
    select: { nome: true, login: true },
  });
  const usados = new Set(emUso.flatMap((u) => [u.nome, u.login]));
  const textos = candidatos.filter((t) => !usados.has(t));
  const daConta = { cliente_id: clienteId };

  // 1. Colunas com o id de quem fez.
  if (await bancoTemMaquinasServico(tx)) {
    await tx.maquinaServico.updateMany({ where: { ...daConta, usuario_id: { in: ids } }, data: { usuario_nome: NOME_ANONIMO } });
    await tx.servicoConcluido.updateMany({ where: { ...daConta, por_id: { in: ids } }, data: { por_nome: NOME_ANONIMO } });
    await tx.diarioMaquina.updateMany({ where: { ...daConta, usuario_id: { in: ids } }, data: { usuario_nome: NOME_ANONIMO } });
  }
  if (await bancoTemManutencao(tx)) {
    await tx.diarioMaquina.updateMany({ where: { ...daConta, excluido_por_id: { in: ids } }, data: { excluido_por_nome: NOME_ANONIMO } });
    await tx.manutencaoBem.updateMany({ where: { ...daConta, usuario_id: { in: ids } }, data: { usuario_nome: NOME_ANONIMO } });
    await tx.manutencaoBem.updateMany({ where: { ...daConta, excluido_por_id: { in: ids } }, data: { excluido_por_nome: NOME_ANONIMO } });
    await tx.planoManutencaoBem.updateMany({ where: { ...daConta, usuario_id: { in: ids } }, data: { usuario_nome: NOME_ANONIMO } });
  }

  // 2. Colunas sem id: quem criou o registro, pela auditoria (vale mesmo com o nome trocado depois), ou o texto igual.
  const criadosPor = async (/** @type {string} */ entidade) => {
    const linhas = await tx.auditLog.findMany({
      where: { ...daConta, entidade, acao: 'create', usuario_id: { in: ids }, entidade_id: { not: null } },
      select: { entidade_id: true },
    });
    return linhas.map((l) => String(l.entidade_id));
  };
  /** @param {(ids: string[]) => Promise<unknown>} trocar @param {string[]} lista */
  const emLotes = async (trocar, lista) => {
    for (let i = 0; i < lista.length; i += LOTE) await trocar(lista.slice(i, i + LOTE));
  };
  await emLotes(
    (lote) => tx.leituraCocho.updateMany({ where: { ...daConta, id: { in: lote }, registrado_por_nome: { not: null } }, data: { registrado_por_nome: NOME_ANONIMO } }),
    await criadosPor('LeituraCocho')
  );
  await emLotes(
    (lote) => tx.medicaoForragem.updateMany({ where: { ...daConta, id: { in: lote }, registrado_por_nome: { not: null } }, data: { registrado_por_nome: NOME_ANONIMO } }),
    await criadosPor('MedicaoForragem')
  );
  if (textos.length > 0) {
    const igual = { in: textos };
    await tx.leituraCocho.updateMany({ where: { ...daConta, registrado_por_nome: igual }, data: { registrado_por_nome: NOME_ANONIMO } });
    await tx.medicaoForragem.updateMany({ where: { ...daConta, registrado_por_nome: igual }, data: { registrado_por_nome: NOME_ANONIMO } });
    await tx.movimentacaoEstoque.updateMany({ where: { ...daConta, usuario_responsavel: igual }, data: { usuario_responsavel: NOME_ANONIMO } });
    await tx.movimentacaoEstoque.updateMany({ where: { ...daConta, responsavel: igual }, data: { responsavel: NOME_ANONIMO } });
    await tx.lancamentoTarefa.updateMany({ where: { ...daConta, solicitante: igual }, data: { solicitante: NOME_ANONIMO } });
    await tx.lancamentoTarefa.updateMany({ where: { ...daConta, responsavel_geral: igual }, data: { responsavel_geral: NOME_ANONIMO } });
    await tx.lancamentoTarefa.updateMany({ where: { ...daConta, responsavel: igual, responsavel_id: null }, data: { responsavel: NOME_ANONIMO } });
    await tx.historicoLancamentoTarefa.updateMany({ where: { ...daConta, responsavel: igual }, data: { responsavel: NOME_ANONIMO } });
    await tx.historicoLancamentoTarefa.updateMany({ where: { ...daConta, evento: { in: [...EVENTOS_COM_NOME] }, descricao: igual }, data: { descricao: NOME_ANONIMO } });
  }

  // 3. Retratos em JSON: a auditoria, os recibos das operações, o cancelamento do movimento do mapa e a lixeira.
  const procurados = { ids: new Set(ids), textos: new Set(textos) };
  await trocarNosJsons(tx, clienteId, { tabela: 'AuditLog', colunas: ['dados_anteriores', 'dados_novos'] }, procurados);
  await trocarNosJsons(tx, clienteId, { tabela: 'OperacaoIdempotente', colunas: ['response_json'] }, procurados);
  await trocarNosJsons(tx, clienteId, { tabela: 'MovimentacaoMapa', colunas: ['dados'] }, procurados);
  // D-PROD-730: a cópia do que está na lixeira volta sem o nome de quem saiu.
  await trocarNosJsons(tx, clienteId, { tabela: 'ItemLixeira', colunas: ['dados'] }, procurados);
  // Registro da tarefa sem título: o nome do item é a descrição, que nesses eventos é a pessoa.
  if (textos.length > 0) await tx.itemLixeira.updateMany({ where: { cliente_id: clienteId, entidade: 'HistoricoLancamentoTarefa', nome: { in: textos } }, data: { nome: NOME_ANONIMO } });
};
