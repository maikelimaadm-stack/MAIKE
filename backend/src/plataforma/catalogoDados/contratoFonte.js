/**
 * Catálogo de dados — o contrato de uma FONTE (o que relatório, indicador, automação, importação, Studio e IA podem ler).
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
 * De onde vem o valor de um campo (um só):
 *   caminho — coluna do modelo, ou de uma relação para UM registro (`bem.nome`); `senao` é a segunda opção, quando vazia;
 *   busca   — coluna de outro modelo, achada pelo id que outro campo da linha traz (quando o banco não tem a relação); o `senao`
 *             é a coluna da própria linha, quando não se acha nada;
 *   conta   — fórmula sobre os outros campos da linha.
 * Duas formas só existem no catálogo de UMA pessoa, montado a cada pedido (`porta/fontesDaPessoa.js`), nunca em código:
 *   ler     — junto do `caminho`: transforma o que veio da coluna (campo criado no MAK Studio, dentro de `extras`);
 *   liga    — campo de outra fonte, achado pelo id que `por` traz. Só o vê quem vê a outra fonte; só exporta quem a exporta.
 * Uma fonte CALCULADA não tem `modelo`: `ler` devolve as linhas prontas (ex.: o consumo entre dois tanques cheios); com
 * `por_registro`, também sabe devolver só os registros pedidos, cada um com o `_id`. Quando um registro rende várias linhas
 * (a morte que pegou dois grupos), o `_id` é da linha e `_registro` diz de qual registro ela é (D-PROD-808);
 * `chave` diz que campos juntos identificam uma linha (sem ela, a automação só usa a fonte agrupada).
 *
 * As dos módulos criados no MAK Studio não passam por aqui: nascem por pessoa, já sem o que ela não vê, e no lugar de `exige`
 * trazem `exportavel` (D-PROD-773) e `periodo_livre`: aceitam ficar sem período. Trazem
 * também o nome do `registro` e os `fatos` deles (D-PROD-798).
 *
 * `adiante`: a data costuma estar no futuro (vencimento, prazo), então "este mês" vale até o último dia dele.
 * `opcoes_da_pessoa`: as opções são o que a pessoa escreveu, e não código com nome para mostrar.
 *
 * `unidade_de`: o valor está na unidade que OUTRO campo da linha diz (a quantidade do movimento está em kg ou em L,
 * conforme o produto; o valor está na moeda do título). O motor recusa somar linhas de unidades diferentes.
 * `pesa`: o número é por unidade de OUTRO (o preço de cada quilo): a média dele leva em conta quantos foram, e pede a unidade desse
 * outro separada (D-PROD-855).
 * `zerados`: num retrato que só traz o que tem saldo, como achar o que acabou, para a automação que soma (D-PROD-856).
 * `cadastro`: o campo é o id de um item do catálogo do sistema (`produto`, `bem_patrimonial`): dá para recortar por ele.
 *
 * A validação é fail-closed, contra os metadados do banco: fonte com problema derruba o catálogo na subida.
 */
import { GRANDEZAS, TIPOS, UNIDADES, lerGrandeza, validarFormula } from '../../../../compartilhado/plataforma/index.js';

export const NATUREZAS = Object.freeze(['fato', 'retrato', 'cadastro']);
const ID_FONTE = /^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/;
const ID_CAMPO = /^[a-z][a-z0-9_]*$/;
/** Tipo do banco → tipos que o campo pode declarar. */
const TIPOS_DO_BANCO = Object.freeze({
  String: ['texto', 'opcao'], Int: ['inteiro'], Decimal: ['decimal'], Boolean: ['booleano'], DateTime: ['data', 'instante'],
});
/** Nada disto entra num catálogo que o usuário consulta, seja em que modelo for. */
const PROIBIDOS = /(^|_)(cpf|cnpj|rg|senha|token|telefone|email|endereco|data_nascimento|chassi|renavam|cliente_id|operation_id)($|_)/;

/**
 * @typedef {[string, string]} Exigencia  tela e ação
 * @typedef {{
 *   id: string, nome: string, tipo: string, casas?: number, grandeza?: any, unidade?: string, unidade_de?: string, opcoes?: readonly string[], cadastro?: string,
 *   caminho?: string, senao?: string, busca?: { modelo: string, por: string, caminho: string }, conta?: any,
 *   converte?: { valores: Record<string, string>, outros: string }, exige?: Exigencia[], descricao?: string, adiante?: boolean, opcoes_da_pessoa?: boolean, pesa?: string,
 *   ler?: (valor: any) => any, liga?: { por: string, fonte: any, campo: string }, interno?: boolean, alvo?: string, rotulo?: string, ligado?: boolean,
 * }} CampoDaFonte
 * @typedef {{ tx: any, clienteId: string, empresaId: string, periodo: (import('../../../../compartilhado/plataforma/periodos.js').Periodo & { campo?: string })|null, recorte: Record<string, string>, hoje: string, limite: number, registros?: string[]|null, condicao?: any, campos?: ReadonlySet<string> }} PedidoDeLeitura `condicao` e `campos`: para trazer menos, se a fonte souber; quem decide a condição é o motor
 * @typedef {{
 *   id: string, modulo: string, nome: string, descricao: string, versao: number, natureza: string, modelo?: string,
 *   limite?: number, ler?: (pedido: PedidoDeLeitura) => Promise<Array<Record<string, any>>>, chave?: string[],
 *   exige: Exigencia[], exportavel?: boolean, filtro_base?: Record<string, any>, zerados?: { filtro: Record<string, any>, campos: readonly string[], quais: (pedido: any) => Promise<string[]> }, data?: string, periodo_livre?: boolean, por_registro?: boolean, registro?: string, abre?: { tipo?: string, id?: string, numero?: string, titulo?: string, so_se?: readonly [string, any] }, fatos?: any[], campos: CampoDaFonte[],
 * }} Fonte
 * @typedef {Map<string, { fields: ReadonlyArray<any> }>} Modelos  metadados do banco, por nome do modelo
 * @typedef {{ telas: Record<string, any>, acoes: readonly string[], modelos: Modelos, cadastros: readonly string[] }} Referencias
 */

/** Segue `a.b.c` nos metadados: só relação para UM registro. @param {Modelos} modelos @param {string} modelo @param {string} caminho */
export const resolverCaminho = (modelos, modelo, caminho) => {
  const partes = caminho.split('.');
  let atual = modelos.get(modelo);
  for (let i = 0; i < partes.length; i += 1) {
    const f = atual?.fields.find((x) => x.name === partes[i]);
    if (!f) return { problema: `caminho inexistente ${modelo}.${caminho}` };
    if (i === partes.length - 1) return f.kind === 'scalar' && !f.isList ? { tipo: f.type } : { problema: `${modelo}.${caminho} não é um valor simples` };
    if (f.kind !== 'object' || f.isList) return { problema: `${modelo}.${caminho} passa por uma lista` };
    atual = modelos.get(f.type);
  }
  return { problema: 'caminho vazio' };
};

/**
 * Problemas de uma fonte (lista vazia = válida).
 * @param {any} f @param {Referencias} referencias
 */
export const problemasDaFonte = (f, { telas, acoes, modelos, cadastros }) => {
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
  const calculada = typeof f?.ler === 'function';
  if (calculada === Boolean(f?.modelo)) { erro('declare modelo OU ler'); return p; }
  if (!calculada) {
    const modelo = modelos.get(f.modelo);
    if (!modelo) { erro(`modelo inexistente ${f.modelo}`); return p; }
    const colunas = new Set(modelo.fields.map((x) => x.name));
    for (const c of ['id', 'cliente_id', 'empresa_id']) if (!colunas.has(c)) erro(`modelo ${f.modelo} sem ${c}`);
  }

  const campos = new Map();
  /** Confere uma coluna lida do banco. */
  const coluna = (c, o, modelo, caminho) => {
    if (PROIBIDOS.test(caminho.split('.').join('_'))) erro(`${o}: dado que não pode entrar no catálogo`);
    const r = resolverCaminho(modelos, modelo, caminho);
    if (r.problema) erro(`${o}: ${r.problema}`);
    else if (!TIPOS_DO_BANCO[/** @type {keyof typeof TIPOS_DO_BANCO} */ (r.tipo)]?.includes(c.tipo)) erro(`${o}: ${c.tipo} não corresponde a ${r.tipo}`);
  };
  for (const c of f?.campos ?? []) {
    const o = `campo ${c?.id}`;
    if (!ID_CAMPO.test(c?.id ?? '')) erro(`${o}: id inválido`);
    if (campos.has(c?.id)) erro(`${o}: repetido`);
    campos.set(c?.id, c);
    if (!c?.nome) erro(`${o}: sem nome`);
    if (PROIBIDOS.test(c?.id ?? '')) erro(`${o}: dado que não pode entrar no catálogo`);
    if (!TIPOS.includes(c?.tipo) || c.tipo === 'tabela') erro(`${o}: tipo inválido`);
    if (c?.tipo === 'decimal' && !Number.isInteger(c.casas)) erro(`${o}: decimal sem casas`);
    if (c?.adiante && c.tipo !== 'data') erro(`${o}: adiante só em data`);
    if (c?.exige) exigencia(c.exige, o);
    if (c?.cadastro && (c.tipo !== 'texto' || !cadastros.includes(c.cadastro) || c.conta || c.busca || String(c.caminho ?? '').includes('.'))) erro(`${o}: cadastro só em coluna de id, com código do catálogo do sistema`);
    if (c?.converte && (c.tipo !== 'opcao' || ![...Object.values(c.converte.valores ?? {}), c.converte.outros].every((v) => c.opcoes?.includes(v)))) erro(`${o}: conversão fora das opções`);
    if (c?.unidade && !(typeof c.grandeza === 'string' && (GRANDEZAS[/** @type {keyof typeof GRANDEZAS} */ (c.grandeza)] === c.unidade || Object.hasOwn(UNIDADES[c.grandeza] ?? {}, c.unidade)))) erro(`${o}: unidade ${c.unidade} não está na tabela do motor`);
    try { lerGrandeza(c?.grandeza, c?.unidade); } catch (e) { erro(`${o}: ${/** @type {Error} */ (e).message}`); }
    const origens = ['caminho', 'busca', 'conta'].filter((k) => c?.[k]);
    if (calculada) { if (origens.some((k) => k !== 'conta')) erro(`${o}: fonte calculada não cita coluna do banco`); continue; }
    if (origens.length !== 1) { erro(`${o}: declare caminho, busca OU conta`); continue; }
    if (c.caminho) coluna(c, o, f.modelo, c.caminho);
    if (c.senao) { if (c.conta || c.tipo !== 'texto') erro(`${o}: senao só em coluna de texto`); else coluna(c, o, f.modelo, c.senao); }
    if (c.busca) {
      const alvo = modelos.get(c.busca.modelo);
      if (c.busca.caminho.includes('.')) erro(`${o}: busca só em coluna direta`);
      else if (!alvo || !['id', 'cliente_id'].every((k) => alvo.fields.some((x) => x.name === k))) erro(`${o}: busca em modelo sem id e cliente_id`);
      else coluna(c, o, c.busca.modelo, c.busca.caminho);
    }
  }
  for (const [k, caminho] of Object.entries(f?.abre ?? {})) {
    if (calculada) erro('abre: só em fonte do banco');
    else if (k === 'tipo' ? !modelos.get(caminho) : k === 'so_se' ? Boolean(resolverCaminho(modelos, f.modelo, caminho[0]).problema) : !['id', 'numero', 'titulo'].includes(k) || resolverCaminho(modelos, f.modelo, caminho).tipo !== 'String') erro(`abre.${k}: ${caminho} não serve`);
  }
  if (!campos.size) erro('sem campos');
  if (f?.chave && (!calculada || !f.chave.length || f.chave.some((c) => !campos.has(c)))) erro('chave: só em fonte calculada, com campos dela');
  const semConta = Object.fromEntries([...campos].filter(([, c]) => !c.conta));
  for (const c of campos.values()) {
    if (c.unidade_de && !['texto', 'opcao'].includes(campos.get(c.unidade_de)?.tipo)) erro(`campo ${c.id}: unidade_de aponta para campo inexistente ou que não é texto`);
    if (c.pesa && ![c, campos.get(c.pesa)].every((x) => ['decimal', 'inteiro'].includes(x?.tipo))) erro(`campo ${c.id}: pesa aponta para campo que não é número`);
    if (c.busca && !campos.get(c.busca.por)?.caminho) erro(`campo ${c.id}: busca por campo que não é coluna da fonte`);
    if (c.conta) {
      const r = validarFormula(c.conta, { campos: semConta });
      if (!r.ok) erro(`campo ${c.id}: conta inválida (${r.erros[0]?.caminho} ${r.erros[0]?.mensagem})`);
    }
  }
  if (f?.natureza === 'fato' && campos.get(f.data)?.tipo !== 'data') erro('fato sem o campo de data do período');
  if (f?.natureza === 'fato' && !calculada && !campos.get(f.data)?.caminho) erro('o campo do período deve ser coluna do banco');
  if (f?.natureza !== 'fato' && f?.data) erro('só fato tem campo de período');

  return p;
};
