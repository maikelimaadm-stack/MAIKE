/** Quem é a pessoa para o MAK Studio, e se o banco já tem as tabelas dele. */
import { ACOES_DO_CONSTRUTOR, ACOES_DO_MODULO } from '../../../../compartilhado/makStudio/index.js';
import { TELAS } from '../../shared/auth/autorizacaoTela.js';
import { CADASTROS } from './leituraCadastros.js';

/** O módulo criado fica na mesma licença da tela do construtor, numa linha própria. @param {string} id */
const alvoDoModulo = (id) => ({ modulo: TELAS.MAK_STUDIO.modulo, tela: `studio:${id}` });

/** O que a pessoa pode num cadastro do sistema; `salvar`, a permissão antiga, vale por criar e editar, como nas rotas. @param {import('./acesso.js').AcessoDaPorta} a @param {string} alvo */
const acoesDoCadastro = (a, alvo) => {
  if (!Object.hasOwn(CADASTROS, alvo)) return [];
  const tem = a.acoesDe(TELAS[/** @type {keyof typeof TELAS} */ (CADASTROS[alvo].tela)], ['visualizar', 'novo', 'editar', 'salvar']);
  return ['visualizar', 'novo', 'editar'].filter((x) => tem.includes(x) || (x !== 'visualizar' && tem.includes('salvar')));
};

/** @param {import('./acesso.js').AcessoDaPorta} a @returns {import('../../../../compartilhado/makStudio/servico/porta.js').Acesso} */
export const acessoDoStudio = (a) => ({
  clienteId: a.clienteId, usuario: a.usuario, podeNaEmpresa: a.podeNaEmpresa, hoje: a.hoje, fuso: a.fuso,
  construtor: a.acoesDe(TELAS.MAK_STUDIO, ACOES_DO_CONSTRUTOR),
  acoesDoModulo: (id) => a.acoesDe(alvoDoModulo(id), ACOES_DO_MODULO),
  acoesDoCadastro: (alvo) => acoesDoCadastro(a, alvo),
  fazendaPadrao: () => a.empresas[0]?.id ?? '',
  gruposDoModulo: (id) => a.gruposDe(alvoDoModulo(id)),
});

/** As tabelas dos comentários e das visões (D-PROD-817) chegaram depois: cada uma se pergunta à parte, e a falta dela não derruba o resto. */
const tem = { RegistroStudioComentario: false, VisaoStudio: false };
/** @param {any} tx @param {keyof typeof tem} tabela */
export const temTabela = async (tx, tabela) => {
  if (!tem[tabela]) tem[tabela] = (await tx.$queryRaw`SELECT to_regclass(format('public.%I', ${tabela}::text)) IS NOT NULL AS ok`)[0]?.ok === true;
  return tem[tabela];
};
/** As tabelas já existem? O "sim" vale para sempre; o "não" é perguntado de novo. */
let temTudo = false;
/** @param {any} tx */
export const temTabelasDoStudio = async (tx) => {
  if (!temTudo) temTudo = (await tx.$queryRaw`SELECT to_regclass('public."DefinicaoVersao"') IS NOT NULL AND to_regclass('public."RegistroStudioArquivo"') IS NOT NULL AS ok`)[0]?.ok === true;
  return temTudo;
};
