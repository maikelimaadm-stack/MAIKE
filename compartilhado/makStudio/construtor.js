/**
 * MAK Studio — o que a conversa da IA precisa para montar um módulo ou um aplicativo.
 *
 * A conversa não conhece campo nem regra: só chama estas funções. Ela propõe alterações da lista fechada, mostra a
 * prévia, e quem guarda e publica é a pessoa, pela rota de sempre. Aqui nada grava.
 */

import { aplicativoVazio, FUNCIONAMENTOS } from './aplicativo.js';
import { CATALOGO_VAZIO } from './catalogo.js';
import { campoDe, camposVivos, etapasDe, moduloVazio, politicaOffline } from './definicao.js';
import { CICLO_DO_STUDIO } from './definicoes.js';
import { pedidosDeIntegracao, prepararRegistro, textoDoValor } from './registro.js';
import { campoAutomatico, catalogoDeTipos, ehDocumento, tipoDe, unidadeDoCampo } from './tipos.js';

/** @typedef {{ op: string, descricao: string, exemplo: Record<string, any> }} AlteracaoAceita */
/** @type {readonly AlteracaoAceita[]} */
const COMUNS = [
  { op: 'definir_dados', descricao: 'Muda nome, descrição, categoria ou ícone', exemplo: { dados: { nome: 'Saída de madeira', categoria: 'operacao' } } },
  { op: 'definir_offline', descricao: 'Diz o que se pode fazer sem internet', exemplo: { offline: { criar: true, editar: true, excluir: false } } },
];
/** @type {readonly AlteracaoAceita[]} */
const DO_MODULO = [
  { op: 'adicionar_campo', descricao: 'Cria um campo (sem id: ele nasce do rótulo), antes de outro ou no fim de uma seção do formulário', exemplo: { campo: { tipo: 'texto_curto', rotulo: 'Motorista', obrigatorio: true }, antes_de: null, secao: 's_carga' } },
  { op: 'alterar_campo', descricao: 'Muda propriedades de um campo; nulo tira a propriedade', exemplo: { campo: 'c_motorista', dados: { obrigatorio: false } } },
  { op: 'mover_campo', descricao: 'Muda a ordem ou a seção', exemplo: { campo: 'c_motorista', antes_de: 'c_data' } },
  { op: 'remover_campo', descricao: 'Tira o campo; se já foi publicado, ele é aposentado e o histórico fica', exemplo: { campo: 'c_motorista' } },
  { op: 'reativar_campo', descricao: 'Traz de volta um campo aposentado', exemplo: { campo: 'c_motorista' } },
  { op: 'substituir_campo', descricao: 'Troca por um campo de outro tipo sem estragar o que já foi gravado', exemplo: { campo: 'c_destino', por: { tipo: 'vinculo', alvo: 'parceiro' } } },
  { op: 'adicionar_opcao', descricao: 'Acrescenta uma opção a uma lista', exemplo: { campo: 'c_especie', opcao: { rotulo: 'Pinus' } } },
  { op: 'alterar_opcao', descricao: 'Muda uma opção; inativa em vez de apagar', exemplo: { campo: 'c_especie', opcao: 'o_pinus', dados: { inativa: true } } },
  { op: 'ordenar_opcoes', descricao: 'Muda a ordem das opções; vai a lista inteira, também as inativas', exemplo: { campo: 'c_especie', ordem: ['o_pinus', 'o_teca'] } },
  { op: 'adicionar_campo_do_item', descricao: 'Cria um campo dentro de uma lista de itens (tipo subtabela) que já existe', exemplo: { lista: 'c_itens', campo: { tipo: 'monetario', rotulo: 'Preço' }, antes_de: null } },
  { op: 'alterar_campo_do_item', descricao: 'Muda propriedades de um campo do item; nulo tira a propriedade', exemplo: { lista: 'c_itens', campo: 'c_preco', dados: { obrigatorio: true } } },
  { op: 'mover_campo_do_item', descricao: 'Muda a ordem dentro do item', exemplo: { lista: 'c_itens', campo: 'c_preco', antes_de: 'c_valor' } },
  { op: 'remover_campo_do_item', descricao: 'Tira o campo do item; se já foi publicado, ele é aposentado e o histórico fica', exemplo: { lista: 'c_itens', campo: 'c_preco' } },
  { op: 'reativar_campo_do_item', descricao: 'Traz de volta um campo aposentado do item', exemplo: { lista: 'c_itens', campo: 'c_preco' } },
  { op: 'adicionar_opcao_do_item', descricao: 'Acrescenta uma opção a uma lista de dentro do item', exemplo: { lista: 'c_itens', campo: 'c_unidade', opcao: { rotulo: 'Saca' } } },
  { op: 'alterar_opcao_do_item', descricao: 'Muda uma opção de dentro do item; inativa em vez de apagar', exemplo: { lista: 'c_itens', campo: 'c_unidade', opcao: 'o_saca', dados: { inativa: true } } },
  { op: 'ordenar_opcoes_do_item', descricao: 'Muda a ordem das opções de dentro do item; vai a lista inteira', exemplo: { lista: 'c_itens', campo: 'c_unidade', ordem: ['o_saca', 'o_kg'] } },
  { op: 'definir_titulo', descricao: 'Campos que dão nome ao registro', exemplo: { campos: ['c_numero', 'c_destino'] } },
  { op: 'definir_telas', descricao: 'Seções do formulário e colunas da lista', exemplo: { telas: { listagem: { colunas: [{ campo: 'c_data' }] } } } },
  { op: 'definir_fluxo', descricao: 'Liga a confirmação e a aprovação', exemplo: { fluxo: { confirmacao: true, aprovacao: { quando: { campo: 'c_total', op: 'maior', valor: '10000' } } } } },
  { op: 'definir_etapas', descricao: 'As etapas do processo: cada opção de um campo situacao é uma etapa, e o registro passa de uma para outra. Sem passagens, de qualquer uma para qualquer outra; em acao, quem passa: editar, confirmar ou aprovar. Nulo tira', exemplo: { etapas: { campo: 'c_etapa', inicial: 'o_pedido', fim: ['o_entregue'], passagens: [{ de: 'o_pedido', para: 'o_cortado' }, { de: 'o_cortado', para: 'o_entregue', acao: 'confirmar' }] } } },
  { op: 'definir_regra', descricao: 'Recusa ou avisa quando uma condição vale', exemplo: { item: { id: 'r_grande', quando: { campo: 'c_quantidade', op: 'maior', valor: '60' }, entao: 'avisar', mensagem: 'Carga acima de 60 m³' } } },
  { op: 'remover_regra', descricao: 'Tira uma regra', exemplo: { id: 'r_grande' } },
  { op: 'definir_integracao', descricao: 'Pede um efeito em outro módulo na confirmação (hoje simulado)', exemplo: { item: { id: 'i_receita', tipo: 'financeiro.receita', liga: { valor: { campo: 'c_total' }, data: { campo: 'c_data' } } } } },
  { op: 'remover_integracao', descricao: 'Tira uma integração', exemplo: { id: 'i_receita' } },
  { op: 'definir_grupo', descricao: 'Cria um grupo de acesso para esconder campos', exemplo: { item: { id: 'g_valores', nome: 'Valores' } } },
  { op: 'remover_grupo', descricao: 'Tira um grupo de acesso', exemplo: { id: 'g_valores' } },
];
/** @type {readonly AlteracaoAceita[]} */
const DO_APLICATIVO = [
  { op: 'definir_item', descricao: 'Põe um módulo ou uma tela do sistema no aplicativo', exemplo: { item: { id: 'a_saidas', modulo: 'codigo_do_modulo' } } },
  { op: 'remover_item', descricao: 'Tira um item', exemplo: { id: 'a_saidas' } },
  { op: 'ordenar_itens', descricao: 'Muda a ordem dos itens; mande todos', exemplo: { ordem: ['a_saidas', 'a_mapa'] } },
  { op: 'definir_acao_rapida', descricao: 'Atalho para lançar ou abrir', exemplo: { item: { id: 'q_nova', item: 'a_saidas', acao: 'novo' } } },
  { op: 'remover_acao_rapida', descricao: 'Tira um atalho', exemplo: { id: 'q_nova' } },
];

/** Valor fictício, plausível e sempre igual, para mostrar o módulo funcionando sem dado de ninguém. @param {Record<string, any>} c @param {string} hoje @returns {any} */
const exemploDoCampo = (c, hoje) => {
  const dez = (c.minimo === undefined || Number(c.minimo) <= 10) && (c.maximo === undefined || Number(c.maximo) >= 10);
  switch (tipoDe(c.tipo)?.base) {
    case 'texto': return c.tipo === 'email' ? 'exemplo@exemplo.com' : c.tipo === 'telefone' ? '65 99999-0000' : c.tipo === 'url' ? 'https://exemplo.com' : c.tipo === 'codigo' ? 'EX-001' : `${c.rotulo} (exemplo)`.slice(0, c.max_caracteres ?? 200);
    case 'texto_longo': return 'Texto de exemplo'.slice(0, c.max_caracteres ?? 200);
    case 'numero': return dez ? '10' : String(c.minimo !== undefined && Number(c.minimo) > 10 ? c.minimo : c.maximo);
    case 'data': return c.minimo ?? c.maximo ?? hoje;
    case 'hora': return '08:00';
    case 'data_hora': return `${hoje}T12:00:00.000Z`;
    case 'periodo': return { de: hoje, ate: hoje };
    case 'logico': return true;
    case 'opcao': return c.opcoes?.find((/** @type {any} */ o) => o.inativa !== true)?.id ?? null;
    case 'opcoes': return (c.opcoes ?? []).filter((/** @type {any} */ o) => o.inativa !== true).slice(0, 1).map((/** @type {any} */ o) => o.id);
    case 'vinculo': { const v = { id: 'exemplo', rotulo: `${c.rotulo} (exemplo)` }; return c.multiplo === true ? [v] : v; }
    case 'arquivos': return [{ arquivo_id: 'exemplo', ...(c.tipo === 'assinatura' ? { nome: 'assinatura.png', mime: 'image/png' } : ehDocumento(c) ? { nome: 'exemplo.pdf', mime: 'application/pdf' } : { nome: 'exemplo.jpg', mime: 'image/jpeg' }), tamanho: 1 }];
    case 'gps': return { lat: -15.6, lng: -56.1 };
    case 'linhas': return [{ linha_id: 'exemplo', valores: Object.fromEntries(c.campos.filter((/** @type {any} */ f) => !campoAutomatico(f) && f.aposentado !== true).map((/** @type {any} */ f) => [f.id, exemploDoCampo(f, hoje)])) }];
    default: return null;
  }
};
/** @param {any} def @param {string} hoje */
export const registroDeExemplo = (def, hoje) => Object.fromEntries(camposVivos(def).filter((c) => !campoAutomatico(c) && !c.copiado_de && c.somente_leitura !== true && c.id !== etapasDe(def)?.campo).map((c) => [c.id, exemploDoCampo(c, hoje)]));

const QUEM_PASSA = Object.freeze({ editar: 'quem altera', confirmar: 'quem confirma', aprovar: 'quem aprova' });
/** "Pedido (começa), Cortado, Entregue (encerra); passa de Pedido para Cortado", ou nada. @param {any} def @param {(condicao: any) => string} [quando] @returns {string|null} */
export const etapasEmPalavras = (def, quando = () => 'com condição') => {
  const e = etapasDe(def);
  if (!e) return null;
  const opcoes = campoDe(def, e.campo)?.opcoes ?? [];
  const nome = (/** @type {string} */ id) => opcoes.find((/** @type {any} */ o) => o.id === id)?.rotulo ?? id;
  const lista = opcoes.filter((/** @type {any} */ o) => o.inativa !== true).map((/** @type {any} */ o) => `${o.rotulo}${o.id === e.inicial ? ' (começa)' : e.fim.includes(o.id) ? ' (encerra)' : ''}`).join(', ');
  const passa = (e.passagens ?? []).map((p) => {
    const quem = p.grupo ? `grupo ${def.grupos_acesso?.find((/** @type {any} */ g) => g.id === p.grupo)?.nome ?? p.grupo}` : p.acao ? QUEM_PASSA[/** @type {keyof typeof QUEM_PASSA} */ (p.acao)] : '';
    const extra = [quem, p.quando === undefined ? '' : `só se ${quando(p.quando)}`].filter(Boolean).join(', ');
    return `de ${nome(p.de)} para ${nome(p.para)}${extra ? ` (${extra})` : ''}`;
  });
  return `${lista}; ${passa.length ? `passa ${passa.join('; ')}` : 'passa de qualquer uma para qualquer outra'}`;
};

/** @param {any} def @returns {Array<{ rotulo: string, valor: string }>} */
const resumirModulo = (def) => {
  const vivos = camposVivos(def);
  const nome = (/** @type {string} */ id) => vivos.find((c) => c.id === id)?.rotulo ?? id;
  const offline = /** @type {any} */ (politicaOffline(def));
  const etapas = etapasEmPalavras(def);
  return [
    { rotulo: 'Nome', valor: String(def.nome ?? '') },
    ...vivos.map((c) => ({ rotulo: c.rotulo, valor: [tipoDe(c.tipo)?.nome ?? c.tipo, unidadeDoCampo(c) && !['moeda'].includes(String(unidadeDoCampo(c))) ? unidadeDoCampo(c) : '', c.obrigatorio ? 'obrigatório' : '', c.visivel_se ? 'aparece por condição' : '', c.grupo_acesso ? 'acesso restrito' : ''].filter(Boolean).join(', ') })),
    ...(def.fluxo?.confirmacao ? [{ rotulo: 'Confirmação', valor: def.fluxo.aprovacao ? 'com aprovação' : 'sem aprovação' }] : []),
    ...(etapas ? [{ rotulo: 'Etapas', valor: etapas }] : []),
    ...(def.regras ?? []).map((/** @type {any} */ r) => ({ rotulo: r.entao === 'recusar' ? 'Recusa' : 'Avisa', valor: r.mensagem })),
    ...(def.integracoes ?? []).map((/** @type {any} */ x) => ({ rotulo: 'Efeito simulado', valor: x.tipo })),
    { rotulo: 'Sem internet', valor: ['criar', 'editar', 'excluir', 'confirmar'].filter((k) => offline[k]).join(', ') || 'só consulta' },
    ...(def.titulo?.length ? [{ rotulo: 'Título do registro', valor: def.titulo.map(nome).join(' · ') }] : []),
  ];
};

/** O que aconteceria com um registro de exemplo. Só leitura. @param {any} def @param {{ hoje: string, valores?: Record<string, any> }} o */
const simularModulo = (def, { hoje, valores }) => {
  const r = prepararRegistro(def, valores ?? registroDeExemplo(def, hoje), { hoje, agora: `${hoje}T12:00:00.000Z`, usuario: { id: 'exemplo', rotulo: 'Usuário (exemplo)' } });
  return [
    ...camposVivos(def).filter((c) => !r.ocultos.includes(c.id)).map((c) => ({ rotulo: c.rotulo, valor: textoDoValor(c, r.valores[c.id]) })).filter((l) => l.valor),
    ...r.erros.map((e) => ({ rotulo: 'Recusaria', valor: e.mensagem })), ...r.avisos.map((a) => ({ rotulo: 'Avisaria', valor: a.mensagem })),
    ...(r.pedeAprovacao ? [{ rotulo: 'Ao confirmar', valor: 'pediria aprovação' }] : []),
    ...(r.ok ? pedidosDeIntegracao(def, r.valores, { hoje }).map((/** @type {any} */ p) => ({ rotulo: 'Efeito simulado', valor: p.tipo })) : []),
  ];
};

/** O que esta pessoa pode usar na montagem. @param {{ catalogo?: import('./catalogo.js').CatalogoDoHospedeiro, modulos?: ReadonlyMap<string, { nome: string, publicado: boolean }>, podeAbrir?: (tela: string|null) => boolean }} [contexto] */
const vocabulario = ({ catalogo = CATALOGO_VAZIO, modulos = new Map(), podeAbrir = () => false } = {}) => ({
  tipos: catalogoDeTipos().filter((t) => t.estado === 'funcional' && !t.apelido).map(({ id, nome, familia }) => ({ id, nome, familia })),
  cadastros: [
    ...Object.entries(catalogo.alvos).filter(([, a]) => a.estado === 'funcional' && podeAbrir(a.tela)).map(([id, a]) => ({ id, nome: a.nome, dados: Object.keys(a.dados), listas: Object.keys(a.listas) })),
    ...[...modulos].filter(([, m]) => m.publicado).map(([id, m]) => ({ id: `modulo:${id}`, nome: m.nome, dados: [], listas: [] })),
  ],
  integracoes: Object.entries(catalogo.integracoes).map(([id, x]) => ({ id, nome: x.nome, modo: x.modo, parametros: x.parametros })),
  telas: Object.entries(catalogo.telas).filter(([, t]) => podeAbrir(t.tela)).map(([id, t]) => ({ id, nome: t.nome })),
});

const base = { aplicar: CICLO_DO_STUDIO.alterar, conferir: CICLO_DO_STUDIO.conferir, comparar: CICLO_DO_STUDIO.comparar, vocabulario };
export const CONSTRUTOR_DO_MODULO = Object.freeze({ tipo: 'modulo', nome: 'Módulo', alteracoes: Object.freeze([...COMUNS, ...DO_MODULO]), vazia: moduloVazio, resumir: resumirModulo, simular: simularModulo, ...base });
export const CONSTRUTOR_DO_APLICATIVO = Object.freeze({
  tipo: 'aplicativo', nome: 'Aplicativo', alteracoes: Object.freeze([...COMUNS, ...DO_APLICATIVO]), vazia: aplicativoVazio, ...base,
  /** @param {any} app */
  resumir: (app) => [
    { rotulo: 'Nome', valor: String(app.nome ?? '') }, ...(app.itens ?? []).map((/** @type {any} */ i) => ({ rotulo: i.modulo ? 'Módulo' : 'Tela', valor: i.rotulo ?? i.modulo ?? i.tela })),
    { rotulo: 'Funcionamento', valor: /** @type {any} */ (FUNCIONAMENTOS)[app.funcionamento] ?? '' }, { rotulo: 'Onde', valor: (app.plataformas ?? []).join(', ') },
  ],
  simular: () => [],
});
