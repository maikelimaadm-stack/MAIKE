/** O que pertence a uma fazenda: recusa a exclusão dela (EMP-01) e alimenta a janela Vínculos (D-PROD-770). */

import { Prisma } from '@prisma/client';

/**
 * D-PROD-137 (EMP-01) — models que pertencem a uma empresa: todo model do
 * schema com `cliente_id` E `empresa_id` escalares, derivado de `Prisma.dmmf`
 * (model novo entra sozinho; a lista do frontend era da era Base44 e faltava
 * metade). Só uns poucos têm FK para Empresa; os demais guardam `empresa_id`
 * solto e ficariam ÓRFÃOS — fora de toda tela, sem como reatribuir.
 * `RebanhoLedgerAtivacao` fica de fora: a empresa nasce ativada e a ativação
 * vazia sai junto (PR174-R5). `AuditLog` também (D-PROD-703): a trilha não é dado
 * da empresa, e a própria criação dela já deixa uma linha; a exclusão a mantém. A lixeira (D-PROD-730) também: o que já
 * foi excluído não prende a fazenda. A visão guardada do Studio (D-PROD-817) também: é um jeito de ver, às vezes de uma pessoa só,
 * e sai junto com ela (CASCADE).
 */
const FORA_DOS_VINCULOS = Object.freeze(['Empresa', 'RebanhoLedgerAtivacao', 'AuditLog', 'ItemLixeira', 'VisaoStudio']);
const MODELOS_DA_EMPRESA = Object.freeze(
  Prisma.dmmf.datamodel.models
    .filter((m) => !FORA_DOS_VINCULOS.includes(m.name))
    .filter((m) => ['cliente_id', 'empresa_id'].every((c) => m.fields.some((f) => f.name === c && f.kind === 'scalar')))
    .map((m) => m.name)
    .sort()
);

/** @param {string} modelo */
const delegadoDe = (modelo) => modelo.charAt(0).toLowerCase() + modelo.slice(1);

/** Tabela de cada model (o `@@map`, quando houver). */
const TABELA_DO_MODELO = Object.freeze(
  Object.fromEntries(Prisma.dmmf.datamodel.models.map((m) => [m.name, m.dbName ?? m.name]))
);

/**
 * D-PROD-190 (lição do hotfix #259) — o código pode subir antes da migration de
 * um model novo (ex.: `ApontamentoAtividade`), e a lista acima o inclui sozinha:
 * contar numa tabela que ainda não existe daria 500 (e, dentro da transação,
 * 25P02 no resto). A consulta ao catálogo (`to_regclass`) NUNCA falha; tabela
 * ausente = nenhum dependente nela (e nenhuma FK para barrar a exclusão).
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @returns {Promise<string[]>}
 */
const modelosDaEmpresaComTabela = async (tx) => {
  const tabelas = MODELOS_DA_EMPRESA.map((m) => TABELA_DO_MODELO[m]);
  const linhas = /** @type {Array<{nome: string}>} */ (
    await tx.$queryRaw`SELECT t.nome FROM unnest(${tabelas}::text[]) AS t(nome) WHERE to_regclass(format('public.%I', t.nome)) IS NOT NULL`
  );
  const existentes = new Set(linhas.map((l) => l.nome));
  return MODELOS_DA_EMPRESA.filter((m) => existentes.has(TABELA_DO_MODELO[m]));
};

/**
 * Contagem dos dependentes da empresa, por model (só os que têm registro).
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {string} clienteId @param {string} empresaId
 */
export const vinculosDaEmpresa = async (tx, clienteId, empresaId) => {
  const vinculos = [];
  for (const entidade of await modelosDaEmpresaComTabela(tx)) {
    const total = await /** @type {any} */ (tx)[delegadoDe(entidade)].count({ where: { cliente_id: clienteId, empresa_id: empresaId } });
    if (total > 0) vinculos.push({ entidade, total });
  }
  return vinculos;
};
