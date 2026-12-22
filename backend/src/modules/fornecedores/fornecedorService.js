/**
 * Serviço de Fornecedor (P5.4).
 */
import { getPrismaClient } from '../../database/prismaClient.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { AppError } from '../../shared/errors/AppError.js';
import { registrarEvento } from '../auditoria/auditService.js';
import { exigirSomenteColunasGravaveis } from '../../shared/prisma/colunasGravaveis.js';
import { exigirVersaoEsperada, separarVersaoEsperada } from '../../shared/sincronizacao/versaoDoRegistro.js';
import { carregarAutorizacao, acessoTotal } from '../../shared/auth/autorizacaoTela.js';
import { reservarNumero, ESCOPO_TENANT } from '../sequencias/entidadeCodigoService.js';
import {
  listarRegistros,
  buscarRegistro,
  inserirRegistro,
  atualizarRegistroPorId,
  excluirRegistroPorId,
} from './fornecedorRepository.js';
import {
  CAMPOS_FUNCIONARIO, aplicarPapelFuncionario, comoAuditoriaFornecedor, camposAlterados, custo4, dadosFuncionarioDoCorpo, exigirDocumentosDoLegado,
  mascararCpf,
} from './fornecedorDominio.js';
import { exigirEmpresaDoTenant } from '../gestao/gestaoComum.js';
import { guardarNaLixeira } from '../lixeira/lixeiraGuardar.js';
import { vinculosQuePrendem } from '../vinculos/vinculosRegra.js';

export { mascararCpf };

export const ENTIDADE_SEQUENCIA = 'Fornecedor';

const erroNaoEncontrado = () => new AppError('FORNECEDOR_NOT_FOUND', 'Fornecedor não encontrado');

/**
 * D-PROD-208 — os dados do papel funcionário no CRUD legado: tira os quatro
 * campos do que veio, normaliza-os pela MESMA regra das Parceiros (tipo na
 * lista, cargo em maiúsculas, custos texto decimal ≥ 0) e aplica a regra do
 * papel sobre os `tipos` finais (sem o papel → 422; tirar o papel limpa).
 * @param {Record<string, unknown>} dados  colunas gravaveis do corpo (mutado: os 4 campos saem)
 * @param {unknown} tiposFinais
 * @param {Record<string, any>|null} [antes]
 */
const dadosFuncionarioDoLegado = (dados, tiposFinais, antes = null) => {
  /** @type {Record<string, unknown>} */
  const recebidos = {};
  for (const campo of CAMPOS_FUNCIONARIO) {
    if (campo in dados) {
      recebidos[campo] = dados[campo];
      delete dados[campo];
    }
  }
  return aplicarPapelFuncionario(dadosFuncionarioDoCorpo(recebidos), tiposFinais, antes);
};

/** @param {Record<string, unknown>} registro */
export const comoPublico = (registro) => {
  // eslint-disable-next-line no-unused-vars -- tenant não exposto na API pública
  const { createdAt, updatedAt, cliente_id, ...resto } = registro;
  return {
    ...resto,
    // D-PROD-208: custos do funcionário como texto com 4 casas (o Decimal do banco não sai cru).
    ...('funcionario_custo_hora' in resto ? { funcionario_custo_hora: custo4(resto.funcionario_custo_hora) } : {}),
    ...('funcionario_custo_diaria' in resto ? { funcionario_custo_diaria: custo4(resto.funcionario_custo_diaria) } : {}),
    created_date: createdAt instanceof Date ? createdAt.toISOString() : createdAt,
    updated_date: updatedAt instanceof Date ? updatedAt.toISOString() : updatedAt,
  };
};

/**
 * D-PROD-137 (GET-04) — o que o seletor de fornecedor do Cadastro de Lotes usa
 * (FormularioLote: nome, busca por nome/cpf/cnpj/cidade/estado, cidade/estado de
 * origem, `empresa_id` para o filtro da empresa). ALLOWLIST: RG, nascimento,
 * IE, responsável, telefone, e-mail, endereço, CEP, IBGE e observações ficam de
 * fora — nenhuma tela de quem só cadastra lote os mostra.
 */
const CAMPOS_SELETOR = Object.freeze([
  'id', 'empresa_id', 'numero_cadastro', 'tipo_pessoa', 'nome', 'razao_social', 'cnpj', 'cidade', 'estado', 'tipos', 'ativo',
]);


/** @param {Record<string, unknown>} registro */
export const comoItemDoSeletor = (registro) => {
  /** @type {Record<string, unknown>} */
  const saida = {};
  for (const campo of CAMPOS_SELETOR) saida[campo] = registro[campo] ?? null;
  saida.cpf = mascararCpf(registro.cpf);
  const { createdAt, updatedAt } = registro;
  saida.created_date = createdAt instanceof Date ? createdAt.toISOString() : createdAt;
  saida.updated_date = updatedAt instanceof Date ? updatedAt.toISOString() : updatedAt;
  return saida;
};

/**
 * A rota já exige o Cadastro de Lotes (ou acesso total). Registro completo só
 * com acesso total (administrador real ou `is_admin`); a tela de Lotes recebe a
 * projeção do seletor.
 * @param {{auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 */
export const listar = async (contexto, filtros = {}) => {
  const auth = exigirAuthContext(contexto?.auth);
  const [registros, aut] = await Promise.all([listarRegistros(auth.clienteId, filtros), carregarAutorizacao(contexto)]);
  return registros.map(acessoTotal(aut) ? comoPublico : comoItemDoSeletor);
};

/** @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto */
export const criar = async (contexto, entrada) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();
  const criado = await prisma.$transaction(async (tx) => {
    /** @type {Record<string, unknown>} */
    const dados = { ...exigirSomenteColunasGravaveis('Fornecedor', entrada), cliente_id: auth.clienteId };
    // B2/R2: empresa real DESTE tenant, obrigatória (falha fechada: 400 sem, 404 fora).
    Object.assign(dados, dadosFuncionarioDoLegado(dados, dados.tipos ?? []));
    dados.empresa_id = await exigirEmpresaDoTenant(tx, auth.clienteId, dados.empresa_id);
    await exigirDocumentosDoLegado(tx, auth.clienteId, /** @type {string} */ (dados.empresa_id), dados);
    if (!dados.numero_cadastro) {
      dados.numero_cadastro = String(
        await reservarNumero(tx, {
          clienteId: auth.clienteId,
          entidade: ENTIDADE_SEQUENCIA,
          escopoTipo: ESCOPO_TENANT,
        })
      );
    }
    const registro = await inserirRegistro(tx, dados);
    await registrarEvento(
      contexto,
      { acao: 'create', entidade: 'Fornecedor', entidadeId: registro.id, dadosNovos: { ...comoAuditoriaFornecedor(registro), via: 'fornecedores' } },
      tx
    );
    return registro;
  });
  return comoPublico(criado);
};

export const atualizar = async (contexto, id, entrada) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();
  const atualizado = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Fornecedor" WHERE cliente_id = ${auth.clienteId} AND id = ${id} FOR UPDATE`;
    const existente = await buscarRegistro(auth.clienteId, id, tx);
    if (!existente) throw erroNaoEncontrado();
    // `versao_esperada` (o `updated_date` que a pessoa viu; a linha já está travada): outra edição depois dela → 409
    // `REGISTRO_VERSAO_CONFLITO`, nada gravado. Sem ela, grava como antes. Nunca é coluna.
    const { versaoEsperada, resto } = separarVersaoEsperada(entrada);
    const dados = exigirSomenteColunasGravaveis('Fornecedor', resto);
    await exigirVersaoEsperada(tx, { clienteId: auth.clienteId, entidade: 'Fornecedor', registro: existente, versaoEsperada, rotulo: 'o fornecedor', pedido: dados });
    // B2/R2: identidade e empresa são imutáveis aqui. O mesmo valor atual é
    // aceito como no-op (compatibilidade); mover o fornecedor de empresa ou
    // trocar número/id nunca (deixaria Lote/nota/movimentação apontando para
    // um fornecedor de outra empresa).
    const imutavel = (field) => new AppError('REQUEST_VALIDATION_FAILED', `${field} não pode ser alterado`, { details: { field, reason: 'imutavel' } });
    if (resto && typeof resto === 'object' && 'id' in resto && resto.id !== id) throw imutavel('id');
    if ('empresa_id' in dados) {
      if (dados.empresa_id !== existente.empresa_id) throw imutavel('empresa_id');
      delete dados.empresa_id;
    }
    if ('numero_cadastro' in dados) {
      if (dados.numero_cadastro !== existente.numero_cadastro) throw imutavel('numero_cadastro');
      delete dados.numero_cadastro;
    }
    Object.assign(dados, dadosFuncionarioDoLegado(dados, 'tipos' in dados ? dados.tipos : existente.tipos, existente));
    await exigirDocumentosDoLegado(tx, auth.clienteId, String(existente.empresa_id), dados, existente);
    const registro = await atualizarRegistroPorId(tx, auth.clienteId, id, dados);
    await registrarEvento(
      contexto,
      {
        acao: 'update',
        entidade: 'Fornecedor',
        entidadeId: id,
        dadosAnteriores: comoAuditoriaFornecedor(existente),
        dadosNovos: { ...comoAuditoriaFornecedor(registro), via: 'fornecedores', campos_alterados: camposAlterados(existente, registro) },
      },
      tx
    );
    return registro;
  });
  return comoPublico(atualizado);
};

export const excluir = async (contexto, id) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();
  await prisma.$transaction(async (tx) => {
    // Trava o parceiro ANTES das contagens (o mesmo padrão de `atualizar` e da
    // exclusão da empresa): quem está gravando um bem, lote ou lançamento com
    // ele segura a linha (FOR KEY SHARE/FK) e esta exclusão espera o commit;
    // as contagens seguintes já o veem e o 409 sai no lugar do 403 da FK.
    await tx.$queryRaw`SELECT id FROM "Fornecedor" WHERE cliente_id = ${auth.clienteId} AND id = ${id} FOR UPDATE`;
    const existente = await buscarRegistro(auth.clienteId, id, tx);
    if (!existente) throw erroNaoEncontrado();
    // D-PROD-146 (R1): parceiro com histórico não some (o nome tem de continuar
    // resolvendo em Lote, nota e movimentação); a tela Parceiros inativa.
    // D-PROD-155 (§8.5): lançamento financeiro (rascunho inclusive, que não gera
    // movimento) e títulos também seguram o parceiro — sem isto, a FK RESTRICT
    // devolvia o enganoso 403 TENANT_SCOPE_VIOLATION.
    // D-PROD-157: bem patrimonial que o tem como proprietário OU fornecedor
    // também o segura (mesma FK RESTRICT; mesmo 409, nunca 403).
    // ATIVIDADES-E2: a mão de obra de um apontamento de processo também segura o parceiro (a linha nunca é apagada).
    const [lotes, notas, movimentacoes, operacoesFinanceiras, titulos, bens, processos] = await Promise.all([
      tx.entradaAnimais.count({ where: { cliente_id: auth.clienteId, fornecedor_id: id } }),
      tx.estoqueLoteNota.count({ where: { cliente_id: auth.clienteId, fornecedor_id: id } }),
      tx.movimentacaoEstoque.count({ where: { cliente_id: auth.clienteId, fornecedor_id: id } }),
      tx.operacaoFinanceira.count({ where: { cliente_id: auth.clienteId, parceiro_id: id } }),
      tx.tituloFinanceiro.count({ where: { cliente_id: auth.clienteId, parceiro_id: id } }),
      tx.bemPatrimonial.count({ where: { cliente_id: auth.clienteId, OR: [{ proprietario_parceiro_id: id }, { fornecedor_parceiro_id: id }] } }),
      tx.apontamentoAtividadeMaoObra.count({ where: { cliente_id: auth.clienteId, parceiro_id: id } }),
    ]);
    // D-PROD-770: a regra única decide (cobre também operador de máquina, oficina e despesa); as contagens acima são do contrato.
    if ((await vinculosQuePrendem(tx, auth.clienteId, 'Fornecedor', existente)).length) {
      throw new AppError('PARCEIRO_EM_USO', 'fornecedor com histórico não pode ser excluído; inative-o na tela Parceiros', {
        details: { lotes, notas, movimentacoes, operacoes_financeiras: operacoesFinanceiras, titulos, bens, processos },
      });
    }
    await guardarNaLixeira(contexto, tx, { entidade: 'Fornecedor', id });
    await excluirRegistroPorId(tx, auth.clienteId, id);
    await registrarEvento(
      contexto,
      { acao: 'delete', entidade: 'Fornecedor', entidadeId: id, dadosAnteriores: { ...comoAuditoriaFornecedor(existente), via: 'fornecedores' } },
      tx
    );
  });
};
