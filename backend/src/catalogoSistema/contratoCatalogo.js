/**
 * Catálogo do sistema (etapa 1 do MAK IA) — o contrato de uma declaração de módulo.
 *
 * Cada módulo declara, num só lugar e em código revisado (nada vem do banco, do corpo ou de um editor):
 *  - `dados`: as entidades que ele guarda;
 *  - `operacoes`: o que se pode fazer, com a rota real, a guarda real (`GUARDAS.<recurso>.<acao>`), a regra
 *    de permissão em forma pura (`exige`: basta UMA das alternativas tela × ação), a prévia que vem antes,
 *    o recibo (`operation_id` + `tipo_operacao` da `OperacaoIdempotente`) e as ações de auditoria;
 *  - `cadastros`: os tipos de cadastro do módulo, cada um com um código FIXO (`local_estoque`, `bem_patrimonial`…),
 *    e, nas operações, os `alvos`: em que campo a operação recebe o id de um item daquele cadastro. É o que permite,
 *    depois, uma etiqueta (QR ou NFC) guardar só "tipo + id" e o app abrir as operações daquele ponto;
 *  - `eventos`: os fatos que as operações produzem. Nesta etapa eles só são DECLARADOS; quem vai publicá-los é a
 *    central de eventos (etapa 3). Nada aqui grava, publica ou chama serviço.
 *
 * D-PROD-597: uma alternativa de `exige` também pode ser `['MAPA', chave]` — a chave do Mapa Geral que a rota pede
 * (`pesar_lotes`, `mover_lotes`…; ver `ACOES_GRAVADORAS_MAPA`). E uma operação que grava pode fixar campos do corpo
 * (`corpo_fixo`, só texto): é assim que uma rota que recebe vários `tipo` vira operações separadas no catálogo
 * (pesagem, nascimento… na mesma rota de manejo), cada uma com a sua chave de permissão.
 *
 * D-PROD-752: `permissao.guarda: null` só vale para leitura cuja rota não tem guarda (aberta a quem entra na conta). O
 * catálogo continua pedindo a tela em `exige`: fica mais fechado que a rota, nunca mais aberto.
 *
 * A validação é fail-closed: uma declaração com problema reprova inteira (o catálogo não sobe com ela).
 */

/** Tipos de operação. `leitura` e `previa` não gravam; os outros gravam e exigem recibo e auditoria. */
export const TIPOS_OPERACAO = Object.freeze(['leitura', 'previa', 'confirmacao', 'edicao', 'exclusao', 'cancelamento']);
export const TIPOS_QUE_GRAVAM = Object.freeze(['confirmacao', 'edicao', 'exclusao', 'cancelamento']);
export const METODOS = Object.freeze(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']);
/** Alternativa de `exige` que cita uma chave do Mapa Geral (D-PROD-597), no lugar de uma tela. */
export const TELA_MAPA = 'MAPA';
/**
 * D-PROD-599: alternativa de `exige` que pede o ADMINISTRADOR do tenant (a guarda `apenasAdminTenant`). Só vale
 * `['ADMIN', 'tenant']`: é para regra que fala pela empresa toda (as automações), não um atalho de permissão.
 */
export const TELA_ADMIN = 'ADMIN';
export const ACAO_ADMIN = 'tenant';
/** Campo do corpo que carrega o recibo (mesmo nome em todas as rotas que gravam). */
export const CAMPO_RECIBO = 'operation_id';
/**
 * D-PROD-600: os CADASTROS não usam `operation_id`; a criação deles é idempotente pelo id gerado no aparelho
 * (D-PROD-308, `id` UUID no corpo: repetir a mesma criação devolve o registro já criado). Uma confirmação por POST
 * numa rota sem `:id` pode declarar o recibo com `campo: 'id'`; o `tipo_operacao` então é a entidade criada.
 */
export const CAMPO_ID_DO_APARELHO = 'id';
/** Os campos que podem carregar o recibo. */
export const CAMPOS_RECIBO = Object.freeze([CAMPO_RECIBO, CAMPO_ID_DO_APARELHO]);
/**
 * D-PROD-600 — cadastro que vale para o tenant inteiro (depósito, categoria de produto): a rota não recebe empresa
 * (o esquema a recusa). A operação declara `escopo: 'tenant'` e o chat não põe a empresa no corpo. Só em criação por
 * POST com o recibo pelo id do aparelho.
 */
export const ESCOPO_TENANT = 'tenant';

/** Declara uma consulta por GET. @param {string} id @param {string} descricao @param {string} url @param {PermissaoDeclarada} permissao @param {{ alvos?: AlvoDeclarado[] }} [extra] @returns {OperacaoDeclarada} */
export const leitura = (id, descricao, url, permissao, extra = {}) => ({ id, tipo: 'leitura', descricao, rota: { metodo: 'GET', url }, permissao, ...extra });

const ID = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)*$/;
/** Código de tipo de cadastro: fixo para sempre (vai gravado em etiquetas), sem ponto. */
export const PADRAO_CADASTRO = /^[a-z][a-z0-9_]*$/;
/** Campo que recebe o id do item: `campo` (consulta ou corpo) ou `lista[].campo` (dentro dos itens do corpo). */
export const PADRAO_CAMPO_ALVO = /^([a-z][a-z0-9_]*\[\]\.)?[a-z][a-z0-9_]*$/;
const texto = (v) => typeof v === 'string' && v.trim().length > 0;
const lista = (v) => (Array.isArray(v) ? v : []);

/**
 * @typedef {{ entidade: string, descricao: string }} DadoDeclarado
 * @typedef {{ guarda: [string, string] | null, exige: Array<[string, string]> }} PermissaoDeclarada
 * @typedef {{ tipo_operacao: string, campo: string }} ReciboDeclarado
 * @typedef {{
 *   id: string, tipo: string, descricao: string,
 *   rota: { metodo: string, url: string },
 *   permissao: PermissaoDeclarada,
 *   previa?: string | null,
 *   recibo?: ReciboDeclarado | null,
 *   auditoria?: string[],
 *   emite?: string[],
 *   alvos?: AlvoDeclarado[],
 *   corpo_fixo?: Record<string, string>,
 *   escopo?: 'tenant',
 * }} OperacaoDeclarada
 * @typedef {{ cadastro: string, campo: string }} AlvoDeclarado
 * @typedef {{ campo: string, modelo: string, nome: string, por_empresa: boolean, codigos?: string[], outros_nomes?: string[], ativo?: string, tambem?: string[], unidades?: boolean }} LeitorDeclarado D-PROD-753: como achar o nome de um item: o campo do corpo que leva o id, o modelo do banco e a coluna do nome. D-PROD-757, para achar pelo papel: as colunas de código impresso (CNPJ, código de barras), outros nomes, a coluna que diz se está ativo, outros campos que apontam o mesmo cadastro, e se o item tem unidades próprias
 * @typedef {{ id: string, entidade: string, descricao: string, leitor?: LeitorDeclarado }} CadastroDeclarado
 * @typedef {{ id: string, descricao: string, entidade: string, origem: string, onde?: { campo: string, valor: string, sem?: string }, tambem?: string[], registro?: { entidade: string, em: string }, exige?: Array<[string, string]> }} EventoDeclarado
 *   D-PROD-808: `onde` = só o registro com esse tipo (`sem`: e sem esta marca em `dados`); `tambem` = outras operações que às vezes criam o mesmo registro; `registro` = o fato é sobre outro registro, que a auditoria da operação cita em `em`
 *   D-PROD-842: `exige` = quem vê o fato, quando não é quem lê o módulo onde ele se lança (a entrada de animais é um cadastro, e quem a vê é quem vê o rebanho)
 * @typedef {{
 *   id: string, nome: string, versao: number, descricao: string,
 *   dados: DadoDeclarado[], cadastros?: CadastroDeclarado[], operacoes: OperacaoDeclarada[], eventos: EventoDeclarado[],
 *   conversa?: any, // D-PROD-753: ver `compartilhado/interacoes/capacidades.js` (sem ela, o que grava fica fora da conversa)
 * }} ModuloDeclarado
 */

const listaDeNomes = (/** @type {any} */ v) => v === undefined || (Array.isArray(v) && v.every((x) => PADRAO_CADASTRO.test(x)));
/** @param {any} l */
const leitorValido = (l) => typeof l?.campo === 'string' && /^[a-z][a-z0-9_]*_id$/.test(l.campo) && typeof l.modelo === 'string' && /^[a-z][A-Za-z]*$/.test(l.modelo) && PADRAO_CADASTRO.test(l.nome ?? '') && typeof l.por_empresa === 'boolean'
  && [l.codigos, l.outros_nomes, l.tambem].every(listaDeNomes) && (l.ativo === undefined || PADRAO_CADASTRO.test(l.ativo)) && (l.unidades === undefined || l.unidades === true);

/**
 * Problemas de uma declaração (lista vazia = válida).
 * @param {any} modulo
 * @param {{ guardas: Record<string, any>, telas: Record<string, {modulo: string, tela: string}>, acoes: readonly string[], mapa?: readonly string[] }} referencias
 * @returns {string[]}
 */
export const problemasDoModulo = (modulo, { guardas, telas, acoes, mapa = [] }) => {
  const p = [];
  const nome = texto(modulo?.id) ? modulo.id : '(sem id)';
  const erro = (m) => p.push(`${nome}: ${m}`);

  if (!texto(modulo?.id) || !ID.test(modulo.id) || modulo.id.includes('.')) erro('id do módulo inválido (minúsculas, sem ponto)');
  if (!texto(modulo?.nome)) erro('sem nome');
  if (!texto(modulo?.descricao)) erro('sem descrição');
  if (!Number.isInteger(modulo?.versao) || modulo.versao < 1) erro('versão deve ser inteiro >= 1');

  const dados = lista(modulo?.dados);
  if (!dados.length) erro('nenhum dado declarado');
  for (const d of dados) if (!texto(d?.entidade) || !texto(d?.descricao)) erro('dado sem entidade ou descrição');
  const entidades = new Set(dados.map((d) => d?.entidade));

  const cadastrosVistos = new Set();
  for (const c of lista(modulo?.cadastros)) {
    if (!texto(c?.id) || !PADRAO_CADASTRO.test(c.id)) erro(`cadastro com código inválido: ${c?.id}`);
    else if (cadastrosVistos.has(c.id)) erro(`cadastro repetido: ${c.id}`);
    cadastrosVistos.add(c?.id);
    if (!entidades.has(c?.entidade)) erro(`cadastro ${c?.id} cita entidade não declarada: ${c?.entidade}`);
    if (!texto(c?.descricao)) erro(`cadastro ${c?.id} sem descrição`);
    if (c?.leitor !== undefined && !leitorValido(c.leitor)) erro(`cadastro ${c?.id} com leitor inválido`);
  }

  for (const c of lista(modulo?.conversa?.procuras)) {
    if (!PADRAO_CADASTRO.test(c?.id ?? '') || cadastrosVistos.has(c.id) || !entidades.has(c?.entidade) || !leitorValido(c?.leitor)) erro(`procura inválida ou repetida: ${c?.id}`);
    cadastrosVistos.add(c?.id);
  }

  const operacoes = lista(modulo?.operacoes);
  if (!operacoes.length) erro('nenhuma operação declarada');
  const porId = new Map();
  for (const op of operacoes) {
    if (!texto(op?.id) || !ID.test(op.id) || !op.id.startsWith(`${modulo?.id}.`)) erro(`operação com id inválido: ${op?.id} (deve começar por "${modulo?.id}.")`);
    else if (porId.has(op.id)) erro(`operação repetida: ${op.id}`);
    porId.set(op?.id, op);
  }
  const eventos = lista(modulo?.eventos);
  const eventosPorId = new Map();
  for (const ev of eventos) {
    if (!texto(ev?.id) || !ID.test(ev.id) || !ev.id.startsWith(`${modulo?.id}.`)) erro(`evento com id inválido: ${ev?.id}`);
    else if (eventosPorId.has(ev.id)) erro(`evento repetido: ${ev.id}`);
    eventosPorId.set(ev?.id, ev);
    if (!texto(ev?.descricao)) erro(`evento ${ev?.id} sem descrição`);
    if (!entidades.has(ev?.entidade)) erro(`evento ${ev?.id} cita entidade não declarada: ${ev?.entidade}`);
    if (ev?.onde !== undefined && !(texto(ev.onde?.campo) && texto(ev.onde?.valor))) erro(`evento ${ev?.id}: onde precisa de campo e valor`);
    if (ev?.registro !== undefined && !(entidades.has(ev.registro?.entidade) && texto(ev.registro?.em))) erro(`evento ${ev?.id}: registro precisa de entidade declarada e do campo da auditoria`);
    for (const id of lista(ev?.tambem)) if (!ev.registro || !lista(porId.get(id)?.emite).includes(ev.id)) erro(`evento ${ev?.id}: também nasce de ${id}, que não o emite, ou falta dizer o registro`);
    for (const [tela, acao] of lista(ev?.exige)) if (!telas?.[tela] || !acoes.includes(acao)) erro(`evento ${ev?.id}: permissão desconhecida ${tela}/${acao}`);
    const origem = porId.get(ev?.origem);
    if (!origem) erro(`evento ${ev?.id} sem operação de origem declarada`);
    else if (!lista(origem.emite).includes(ev.id)) erro(`evento ${ev.id}: a operação ${ev.origem} não o emite`);
  }

  for (const op of operacoes) {
    const o = op?.id ?? '(sem id)';
    if (!TIPOS_OPERACAO.includes(op?.tipo)) erro(`${o}: tipo inválido ${op?.tipo}`);
    if (!texto(op?.descricao)) erro(`${o}: sem descrição`);
    if (!METODOS.includes(op?.rota?.metodo) || !texto(op?.rota?.url) || !op.rota.url.startsWith('/')) erro(`${o}: rota inválida`);

    // Permissão: a guarda real tem de existir, e a regra pura tem de citar só telas e ações conhecidas.
    const [recurso, acao] = lista(op?.permissao?.guarda);
    const semGuarda = op?.permissao?.guarda === null && op?.tipo === 'leitura';
    if (!semGuarda && typeof guardas?.[recurso]?.[acao] !== 'function') erro(`${o}: guarda inexistente GUARDAS.${recurso}.${acao}`);
    const exige = lista(op?.permissao?.exige);
    if (!exige.length) erro(`${o}: permissão sem exigência`);
    for (const alt of exige) {
      const [tela, a] = lista(alt);
      if (tela === TELA_MAPA) {
        if (!mapa.includes(a)) erro(`${o}: chave do Mapa Geral desconhecida ${a}`);
        continue;
      }
      if (tela === TELA_ADMIN) {
        if (a !== ACAO_ADMIN) erro(`${o}: a exigência de administrador é ['${TELA_ADMIN}', '${ACAO_ADMIN}']`);
        continue;
      }
      if (!telas?.[tela]) erro(`${o}: tela desconhecida ${tela}`);
      if (!acoes.includes(a)) erro(`${o}: ação desconhecida ${a}`);
    }

    const grava = TIPOS_QUE_GRAVAM.includes(op?.tipo);
    if (grava) {
      if (op?.rota?.metodo === 'GET') erro(`${o}: operação que grava não pode ser GET`);
      if (!texto(op?.recibo?.tipo_operacao) || !CAMPOS_RECIBO.includes(op?.recibo?.campo)) erro(`${o}: operação que grava exige recibo (${CAMPO_RECIBO} + tipo_operacao)`);
      if (op?.recibo?.campo === CAMPO_ID_DO_APARELHO && (op?.tipo !== 'confirmacao' || op?.rota?.metodo !== 'POST' || String(op?.rota?.url ?? '').includes(':'))) {
        erro(`${o}: recibo pelo id do aparelho só em confirmação por POST que cria (rota sem :id)`);
      }
      if (!lista(op?.auditoria).length || !lista(op?.auditoria).every(texto)) erro(`${o}: operação que grava exige ação de auditoria`);
    } else {
      if (op?.recibo) erro(`${o}: ${op?.tipo} não grava e não tem recibo`);
      if (lista(op?.auditoria).length) erro(`${o}: ${op?.tipo} não grava e não audita`);
      if (lista(op?.emite).length) erro(`${o}: ${op?.tipo} não grava e não emite evento`);
    }
    if (op?.escopo != null && (op.escopo !== ESCOPO_TENANT || op?.recibo?.campo !== CAMPO_ID_DO_APARELHO)) {
      erro(`${o}: escopo '${ESCOPO_TENANT}' só em criação com recibo pelo id do aparelho`);
    }
    if (op?.corpo_fixo != null) {
      const fixo = op.corpo_fixo;
      const chaves = fixo && typeof fixo === 'object' && !Array.isArray(fixo) ? Object.keys(fixo) : [];
      if (!grava || op?.rota?.metodo !== 'POST') erro(`${o}: corpo_fixo só em operação que grava por POST`);
      if (!chaves.length || !chaves.every((k) => PADRAO_CADASTRO.test(k) && texto(fixo[k]))) erro(`${o}: corpo_fixo inválido (campos com texto)`);
      if (chaves.some((k) => CAMPOS_RECIBO.includes(k)) || chaves.includes('empresa_id')) erro(`${o}: corpo_fixo não pode fixar ${CAMPO_RECIBO} nem empresa_id`);
    }
    if (op?.previa != null) {
      const pr = porId.get(op.previa);
      if (!pr || pr.tipo !== 'previa') erro(`${o}: prévia ${op.previa} não declarada como prévia`);
      if (op?.tipo !== 'confirmacao') erro(`${o}: só confirmação tem prévia`);
    }
    for (const ev of lista(op?.emite)) if (!eventosPorId.has(ev)) erro(`${o}: emite evento não declarado ${ev}`);
    const alvos = new Set();
    for (const alvo of lista(op?.alvos)) {
      // Se o cadastro é deste ou de outro módulo, quem confere é `montarCatalogo` (visão do catálogo inteiro).
      if (!texto(alvo?.cadastro) || !PADRAO_CADASTRO.test(alvo.cadastro)) erro(`${o}: alvo com cadastro inválido ${alvo?.cadastro}`);
      if (!texto(alvo?.campo) || !PADRAO_CAMPO_ALVO.test(alvo.campo)) erro(`${o}: alvo com campo inválido ${alvo?.campo}`);
      if (alvos.has(alvo?.cadastro)) erro(`${o}: alvo repetido ${alvo?.cadastro}`);
      alvos.add(alvo?.cadastro);
    }
  }
  return p;
};
