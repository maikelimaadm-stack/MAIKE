/**
 * Catálogo de dados — o contrato de uma FONTE (o que relatório, indicador, automação e importação podem ler).
 *
 * Uma fonte é uma lista de registros de um assunto ("Movimentos do estoque", "Contas a pagar e a receber"), declarada em
 * código revisado: nada vem do banco, do corpo da requisição ou de um editor. Cada campo tem um id ESTÁVEL (é o que fica
 * gravado nos modelos e nas regras), o tipo, a grandeza e o caminho no modelo. O que não está declarado aqui não existe
 * para o usuário: documento pessoal, telefone, e-mail e observação livre ficam de fora de propósito.
 *
 * `natureza` diz como ler o número:
 *   fato     — aconteceu num dia (`data` é o campo do período); o passado não muda sozinho;
 *   retrato  — é a situação de AGORA; período não se aplica e o resultado de ontem não pode ser refeito;
 *   cadastro — lista de itens cadastrados.
 *
 * `unidade_de`: o valor está na unidade que OUTRO campo da linha diz (a quantidade do movimento está em kg ou em L,
 * conforme o produto; o valor está na moeda do título). Somar linhas de unidades diferentes é recusado por quem agrega.
 *
 * A validação é fail-closed, contra os metadados do banco: fonte com problema derruba o catálogo na subida.
 */
import { Prisma } from '@prisma/client';

import { TIPOS, lerGrandeza, validarFormula } from '../../../../compartilhado/plataforma/index.js';

export const NATUREZAS = Object.freeze(['fato', 'retrato', 'cadastro']);
const ID_FONTE = /^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/;
const ID_CAMPO = /^[a-z][a-z0-9_]*$/;
const MODELOS = new Map(Prisma.dmmf.datamodel.models.map((m) => [m.name, m]));
/** Tipo do banco → tipos que o campo pode declarar. */
const TIPOS_DO_BANCO = Object.freeze({
  String: ['texto', 'opcao'], Int: ['inteiro'], Decimal: ['decimal'], Boolean: ['booleano'], DateTime: ['data', 'instante'],
});
/** Nada disto entra num catálogo que o usuário consulta, seja em que modelo for. */
const PROIBIDOS = /(^|_)(cpf|cnpj|rg|senha|token|telefone|email|endereco|data_nascimento|chassi|renavam|cliente_id|operation_id)($|_)/;

/**
 * @typedef {{
 *   id: string, nome: string, tipo: string, casas?: number, grandeza?: any, unidade_de?: string, opcoes?: readonly string[],
 *   caminho?: string, conta?: any, exige?: Array<[string, string]>, descricao?: string,
 * }} CampoDaFonte
 * @typedef {{
 *   id: string, modulo: string, nome: string, descricao: string, versao: number, natureza: string, modelo: string,
 *   exige: Array<[string, string]>, escopo?: 'empresa'|'tenant', filtro_base?: Record<string, any>, data?: string, campos: CampoDaFonte[],
 * }} Fonte
 */

/** Segue `a.b.c` nos metadados: só relação para UM registro. @param {string} modelo @param {string} caminho */
export const resolverCaminho = (modelo, caminho) => {
  const partes = caminho.split('.');
  let atual = MODELOS.get(modelo);
  let opcional = false;
  for (let i = 0; i < partes.length; i += 1) {
    const f = atual?.fields.find((x) => x.name === partes[i]);
    if (!f) return { problema: `caminho inexistente ${modelo}.${caminho}` };
    const ultimo = i === partes.length - 1;
    if (!f.isRequired) opcional = true;
    if (ultimo) return f.kind === 'scalar' && !f.isList ? { tipo: f.type, opcional } : { problema: `${modelo}.${caminho} não é um valor simples` };
    if (f.kind !== 'object' || f.isList) return { problema: `${modelo}.${caminho} passa por uma lista` };
    atual = MODELOS.get(f.type);
  }
  return { problema: 'caminho vazio' };
};

/**
 * Problemas de uma fonte (lista vazia = válida).
 * @param {any} f @param {{ telas: Record<string, any>, acoes: readonly string[], modulos?: readonly string[] }} referencias
 */
export const problemasDaFonte = (f, { telas, acoes }) => {
  const p = [];
  const nome = f?.id ?? '(sem id)';
  const erro = (m) => p.push(`${nome}: ${m}`);
  const exigencia = (lista, onde) => {
    if (!Array.isArray(lista) || !lista.length) { erro(`${onde} sem permissão declarada`); return; }
    for (const [tela, acao] of lista) if (!telas[tela] || !acoes.includes(acao)) erro(`${onde}: permissão desconhecida ${tela}/${acao}`);
  };
  if (!ID_FONTE.test(f?.id ?? '')) erro('id deve ser "modulo.fonte"');
  else if (!f.id.startsWith(`${f.modulo}.`)) erro('id não começa pelo módulo');
  if (!f?.nome || !f?.descricao) erro('sem nome ou descrição');
  if (!Number.isInteger(f?.versao) || f.versao < 1) erro('versão inválida');
  if (!NATUREZAS.includes(f?.natureza)) erro(`natureza inválida ${f?.natureza}`);
  exigencia(f?.exige, 'fonte');
  const modelo = MODELOS.get(f?.modelo);
  if (!modelo) { erro(`modelo inexistente ${f?.modelo}`); return p; }
  const colunas = new Set(modelo.fields.map((x) => x.name));
  for (const c of ['id', 'cliente_id', ...(f.escopo === 'tenant' ? [] : ['empresa_id'])]) if (!colunas.has(c)) erro(`modelo ${f.modelo} sem ${c}`);

  const campos = new Map();
  for (const c of f?.campos ?? []) {
    const o = `campo ${c?.id}`;
    if (!ID_CAMPO.test(c?.id ?? '')) erro(`${o}: id inválido`);
    if (campos.has(c?.id)) erro(`${o}: repetido`);
    campos.set(c?.id, c);
    if (!c?.nome) erro(`${o}: sem nome`);
    if (!TIPOS.includes(c?.tipo) || c.tipo === 'tabela') erro(`${o}: tipo inválido`);
    if (c?.tipo === 'decimal' && !Number.isInteger(c.casas)) erro(`${o}: decimal sem casas`);
    if (c?.exige) exigencia(c.exige, o);
    try { lerGrandeza(c?.grandeza); } catch (e) { erro(`${o}: ${/** @type {Error} */ (e).message}`); }
    if (Boolean(c?.caminho) === Boolean(c?.conta)) { erro(`${o}: declare caminho OU conta`); continue; }
    if (c.caminho) {
      if (PROIBIDOS.test(c.caminho.split('.').join('_')) || PROIBIDOS.test(c.id)) erro(`${o}: dado que não pode entrar no catálogo`);
      const r = resolverCaminho(f.modelo, c.caminho);
      if (r.problema) erro(`${o}: ${r.problema}`);
      else if (!TIPOS_DO_BANCO[/** @type {keyof typeof TIPOS_DO_BANCO} */ (r.tipo)]?.includes(c.tipo)) erro(`${o}: ${c.tipo} não corresponde a ${r.tipo}`);
    }
  }
  if (!campos.size) erro('sem campos');
  const mapa = Object.fromEntries([...campos].filter(([, c]) => c.caminho));
  for (const c of campos.values()) {
    if (c.unidade_de && !['texto', 'opcao'].includes(campos.get(c.unidade_de)?.tipo)) erro(`campo ${c.id}: unidade_de aponta para campo inexistente ou que não é texto`);
    if (c.conta) {
      const r = validarFormula(c.conta, { campos: mapa });
      if (!r.ok) erro(`campo ${c.id}: conta inválida (${r.erros[0]?.caminho} ${r.erros[0]?.mensagem})`);
    }
  }
  if (f?.natureza === 'fato' && campos.get(f.data)?.tipo !== 'data') erro('fato sem o campo de data do período');
  if (f?.natureza !== 'fato' && f?.data) erro('só fato tem campo de período');
  return p;
};
