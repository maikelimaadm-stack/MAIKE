/**
 * Service de Parceiros (D-PROD-146). O servidor é a fronteira: valida documento,
 * duplicata, empresa e permissão. Aqui só: empresa obrigatória, corpo mínimo.
 * Sem exclusão física: "Excluir" na tela = inativar.
 */

import { listParceirosPage, createParceiro, updateParceiro } from '@/apis/parceiros';
import { camposAlterados, exigirEmpresa, paginaVazia } from './gestaoCadastroComum.js';
import { comparar, ehCanonico } from '@/lib/dinheiroDecimal';
import { t } from '@/lib/i18n';

const RESOURCE = 'Parceiro';

export const PAPEIS_PARCEIRO = Object.freeze([
  Object.freeze({ id: 'fornecedor', get label() { return t("finance.fornecedor", "Fornecedor"); } }),
  Object.freeze({ id: 'cliente', get label() { return t("finance.cliente", "Cliente"); } }),
  Object.freeze({ id: 'prestador_servico', get label() { return t("finance.prestadorDeServico", "Prestador de serviço"); } }),
  Object.freeze({ id: 'transportador', get label() { return t("finance.transportador", "Transportador"); } }),
  // D-PROD-208: o funcionário da fazenda é um PAPEL do parceiro (a mão de obra do Lançamento de Atividades).
  Object.freeze({ id: 'funcionario', get label() { return t("finance.funcionario", "Funcionário"); } }),
  Object.freeze({ id: 'outros', get label() { return t("common.outros", "Outros"); } }),
]);

/** O papel que mostra (e envia) os dados do funcionário. */
export const PAPEL_FUNCIONARIO = 'funcionario';

/**
 * Tipos do funcionário (CHECK do servidor), com o rótulo exibido; o tipo sugere a medida da mão de obra. D-PROD-209: a
 * escolha é Mensalista, Diarista ou Terceirizado (TERCEIRIZADO no lugar de TAREFEIRO).
 */
export const TIPOS_FUNCIONARIO = Object.freeze([
  Object.freeze({ value: 'MENSALISTA', get label() { return t("finance.mensalista", "Mensalista"); } }),
  Object.freeze({ value: 'DIARISTA', get label() { return t("finance.diarista", "Diarista"); } }),
  Object.freeze({ value: 'TERCEIRIZADO', get label() { return t("finance.terceirizado", "Terceirizado"); } }),
]);

/** @param {unknown} tipo @returns {string} */
export const rotuloTipoFuncionario = (tipo) => TIPOS_FUNCIONARIO.find((t) => t.value === tipo)?.label ?? '';

/**
 * Dados do papel `funcionario` (D-PROD-208): só vão com o papel marcado; ao desmarcá-lo eles não são enviados e o
 * servidor os limpa. Os custos são decimais em TEXTO (`"20.5"`), nunca número.
 */
export const CAMPOS_FUNCIONARIO_PARCEIRO = Object.freeze(['funcionario_tipo', 'funcionario_cargo', 'funcionario_custo_hora', 'funcionario_custo_diaria']);
const CAMPOS_DECIMAIS = Object.freeze(['funcionario_custo_hora', 'funcionario_custo_diaria']);

export const rotuloPapel = (id) => PAPEIS_PARCEIRO.find((p) => p.id === id)?.label ?? id;

export const CAMPOS_PARCEIRO = Object.freeze([
  'tipo_pessoa', 'nome', 'razao_social', 'cpf', 'cnpj', 'rg', 'data_nascimento', 'inscricao_estadual',
  'nome_responsavel', 'telefone', 'email', 'endereco', 'cidade', 'estado', 'cep', 'observacoes', 'papeis', 'ativo',
  ...CAMPOS_FUNCIONARIO_PARCEIRO,
]);

/**
 * PATCH mínimo com os custos comparados pelo VALOR (`"20"` = `"20.0000"` do servidor não é alteração).
 * @param {Record<string, any>|null|undefined} original @param {Record<string, any>} dados
 */
const alteracoesDoParceiro = (original, dados) => {
  const corpo = camposAlterados(original, dados, CAMPOS_PARCEIRO);
  for (const campo of CAMPOS_DECIMAIS) {
    if (!Object.prototype.hasOwnProperty.call(corpo, campo)) continue;
    const antes = original?.[campo];
    if (ehCanonico(corpo[campo]) && ehCanonico(antes) && comparar(corpo[campo], antes) === 0) delete corpo[campo];
  }
  return corpo;
};

/**
 * @param {string|null} empresaId
 * @param {{ limit?: number, cursor?: string|null, q?: string, ativo?: boolean, papel?: string }} [opts]
 */
export const listarParceirosPagina = async (empresaId, opts = {}) => {
  if (!empresaId) return paginaVazia(opts.limit);
  return listParceirosPage({
    empresa_id: empresaId,
    limit: opts.limit,
    cursor: opts.cursor ?? undefined,
    q: opts.q,
    ativo: opts.ativo,
    papel: opts.papel,
  });
};

/** Os campos criados no MAK Studio (D-PROD-774): só vão quando a tela diz que algo mudou, com a versão em que foram preenchidos. @param {any} dados */
const extrasDoCorpo = (dados) => (dados?.extras ? { extras: dados.extras, extras_versao: dados.extras_versao } : {});

/**
 * Corpo de criação: só campos preenchidos (o servidor completa o resto).
 * @param {string|null} empresaId @param {any} dados
 * @param {string} [id] o id do aparelho, o mesmo em toda tentativa do formulário (repetir não cria outro)
 */
export const criarParceiro = async (empresaId, dados, id) => {
  const empresa = exigirEmpresa(empresaId, 'criarParceiro', RESOURCE);
  const corpo = camposAlterados({}, dados, CAMPOS_PARCEIRO.filter((c) => c !== 'ativo'));
  if (!Array.isArray(corpo.papeis)) corpo.papeis = Array.isArray(dados?.papeis) ? dados.papeis : [];
  return createParceiro({ ...(id ? { id } : {}), ...corpo, ...extrasDoCorpo(dados), empresa_id: empresa });
};

/**
 * PATCH só com os campos alterados. Nada alterado → nenhuma chamada.
 * @returns {Promise<{ alterado: boolean, registro: object }>}
 */
export const atualizarParceiro = async (empresaId, original, dados) => {
  const empresa = exigirEmpresa(empresaId, 'atualizarParceiro', RESOURCE);
  const corpo = { ...alteracoesDoParceiro(original, dados), ...extrasDoCorpo(dados) };
  if (!Object.keys(corpo).length) return { alterado: false, registro: original };
  const registro = await updateParceiro(original.id, { empresa_id: empresa, ...corpo });
  return { alterado: true, registro };
};

/** Inativar (ou reativar) um parceiro. */
export const alterarSituacaoParceiro = async (empresaId, id, ativo) => {
  const empresa = exigirEmpresa(empresaId, 'alterarSituacaoParceiro', RESOURCE);
  return updateParceiro(id, { empresa_id: empresa, ativo: ativo === true });
};

/**
 * Inativação em lote (best-effort); cada falha guarda o erro para a mensagem.
 * @returns {Promise<{ ok: string[], falhas: Array<{ id: string, erro: unknown }> }>}
 */
export const inativarParceiros = async (empresaId, ids) => {
  const ok = [];
  const falhas = [];
  for (const id of ids) {
    try {
      await alterarSituacaoParceiro(empresaId, id, false);
      ok.push(id);
    } catch (erro) {
      falhas.push({ id, erro });
    }
  }
  return { ok, falhas };
};
