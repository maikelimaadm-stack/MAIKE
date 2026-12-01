/**
 * Simulação do modelo novo do rebanho (pasto × categoria) para a tela do administrador (D-PROD-404).
 *
 * A simulação roda no servidor a mesma rotina da ativação e desfaz tudo no fim: nada fica gravado.
 * Aqui só se pede e se arruma o relatório para a tela (nomes dos pastos, totais do último dia, por origem).
 */

import { ativarModeloNovoRebanhoServidor, simularModeloNovoRebanhoServidor, situacaoModeloNovoRebanhoServidor } from '@/apis/lotes';

export const simularModeloNovo = (empresaId) => simularModeloNovoRebanhoServidor(empresaId);
export const situacaoDoModeloNovo = (empresaId) => situacaoModeloNovoRebanhoServidor(empresaId);

const novoOperationId = () =>
  `ativacao-modelo-novo-${typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`}`;

/**
 * D-PROD-406: ativa o modelo novo na fazenda com a assinatura da simulação que o administrador conferiu.
 * O servidor refaz a conta e só grava se a assinatura for a mesma e não houver nenhuma diferença.
 */
export const ativarModeloNovo = (empresaId, assinatura) =>
  ativarModeloNovoRebanhoServidor({ operation_id: novoOperationId(), empresa_id: empresaId, assinatura_simulacao: assinatura });

const MENSAGENS_ATIVACAO = Object.freeze({
  REBANHO_MODELO_NOVO_SIMULACAO_DESATUALIZADA: 'O rebanho mudou depois da simulação. Simule de novo e confira antes de ativar. Nada foi gravado.',
  REBANHO_MIGRACAO_DIVERGENTE: 'A conferência achou diferença entre o modelo antigo e o novo. Nada foi gravado.',
  REBANHO_MODELO_NOVO_DESLIGADO: 'A ativação está desligada no servidor. Nada foi gravado.',
  REBANHO_MODELO_NOVO_JA_ATIVO: 'Esta fazenda já está no modelo novo. Nada foi gravado.',
});

/** Mensagem da recusa da ativação, pelo código do servidor (preservado no `cause`). */
export const mensagemDaAtivacao = (erro) => {
  const codigo = (typeof erro?.cause?.code === 'string' && erro.cause.code) || (typeof erro?.code === 'string' ? erro.code : '');
  return MENSAGENS_ATIVACAO[codigo] ?? 'Não foi possível confirmar a ativação (conexão ou servidor). Abra esta tela de novo para ver se a fazenda já está no modelo novo antes de tentar outra vez.';
};

/** Textos para o administrador, por tipo de aviso ou diferença do relatório. */
const TEXTOS = Object.freeze({
  MIGRACAO_ORIGEM_POSTERIOR: 'Cabeças que saíram antes de a entrada delas ser lançada',
  MIGRACAO_ENTRADA_SEM_FONTE: 'Entrada sem origem conhecida',
  MIGRACAO_PAREAMENTO_CANCELADO: 'Movimento cancelado sem par',
  MIGRACAO_MARCADOR_RECALCULADO: 'Origem antiga recalculada',
  MIGRACAO_ORIGEM_NEGATIVA: 'Origem ficaria negativa',
  MIGRACAO_ORDEM_DO_DIA: 'Saída maior que o saldo do dia',
  MIGRACAO_SEM_ORIGEM: 'Cabeças sem origem',
  MIGRACAO_ORIGEM_DESCONHECIDA: 'Origem desconhecida',
  MIGRACAO_ORIGEM_SEM_CADASTRO: 'Origem sem cadastro de entrada',
  MIGRACAO_PAREAMENTO: 'Movimento sem par',
  MIGRACAO_PARTIDA_SEM_EVENTO: 'Lançamento sem evento',
  MIGRACAO_PARTIDA_SEM_PARTE: 'Lançamento sem divisão por origem',
  MIGRACAO_GRUPO_EXISTENTE_COM_DADOS: 'Grupo já existente com dados',
});

export const textoDoTipo = (tipo) => TEXTOS[tipo] ?? String(tipo ?? 'Outro');

/** Conta por tipo, do maior para o menor. */
const contarPorTipo = (lista) => {
  const m = new Map();
  for (const item of lista ?? []) m.set(item?.tipo, (m.get(item?.tipo) ?? 0) + 1);
  return [...m.entries()].map(([tipo, quantidade]) => ({ tipo, texto: textoDoTipo(tipo), quantidade })).sort((a, b) => b.quantidade - a.quantidade);
};

const maiuscula = (t) => (t ? t.charAt(0).toUpperCase() + t.slice(1) : '');

/**
 * Nome da chave de categoria dos totais do servidor (`categoria|sexo|categoria_manejo_id`, em minúsculas):
 * a categoria de manejo quando há, senão a categoria e o sexo.
 */
export const nomeDaCategoria = (chave, nomesManejo = new Map()) => {
  const [categoria = '', sexo = '', manejoId = ''] = String(chave ?? '').split('|');
  if (manejoId && nomesManejo.has(manejoId)) return nomesManejo.get(manejoId);
  const base = [maiuscula(categoria), sexo ? `(${sexo})` : ''].filter(Boolean).join(' ');
  return base || 'Sem categoria';
};

/** Linhas `{nome, antes, depois}` de dois mapas `chave → cabeças`, com o nome dado por `nomeDe`. */
const linhasComparadas = (antes = {}, depois = {}, nomeDe = (k) => k) => {
  const chaves = new Set([...Object.keys(antes ?? {}), ...Object.keys(depois ?? {})]);
  return [...chaves]
    .map((k) => ({ chave: k, nome: nomeDe(k), antes: Number(antes?.[k] ?? 0), depois: Number(depois?.[k] ?? 0) }))
    .filter((l) => l.antes !== 0 || l.depois !== 0)
    .sort((a, b) => String(a.nome).localeCompare(String(b.nome), 'pt-BR', { numeric: true }));
};

/**
 * Arruma o relatório da simulação para a tela: totais do último dia (antes e depois), por pasto (com o nome),
 * por categoria, por origem, e avisos/diferenças contados por tipo.
 * @param {any} sim resposta de `POST /rebanho/modelo-novo/simulacao`
 * @param {Array<{id: string, nome?: string}>} areas pastos da fazenda
 * @param {Array<{id: string, nome?: string}>} categoriasManejo categorias de manejo (para o nome)
 */
export const resumirSimulacao = (sim, areas = [], categoriasManejo = []) => {
  const nomes = new Map((areas ?? []).map((a) => [a.id, a.nome ?? a.id]));
  const nomesManejo = new Map((categoriasManejo ?? []).map((c) => [c.id, c.nome ?? c.id]));
  const antes = sim?.totais?.antes ?? [];
  const depois = sim?.totais?.depois ?? [];
  const ultimoAntes = antes[antes.length - 1] ?? null;
  const ultimoDepois = depois[depois.length - 1] ?? null;
  const porOrigem = (sim?.por_origem ?? []).map((o) => ({
    origem_id: o.origem_id,
    nome: o.nascimento ? 'Nascimentos' : [o.numero, o.rotulo].filter(Boolean).join(' · ') || 'Sem nome',
    cabecas: Number(o.cabecas ?? 0),
  }));
  return {
    podeAtivar: !!sim?.pode_ativar,
    assinatura: sim?.assinatura ?? '',
    dia: ultimoDepois?.dia ?? ultimoAntes?.dia ?? null,
    diasConferidos: Number(sim?.resumo?.dias ?? antes.length),
    totalAntes: Number(ultimoAntes?.empresa ?? 0),
    totalDepois: Number(ultimoDepois?.empresa ?? 0),
    porPasto: linhasComparadas(ultimoAntes?.por_area, ultimoDepois?.por_area, (id) => nomes.get(id) ?? 'Pasto sem nome'),
    porCategoria: linhasComparadas(ultimoAntes?.por_categoria, ultimoDepois?.por_categoria, (c) => nomeDaCategoria(c, nomesManejo)),
    porOrigem,
    totalPorOrigem: porOrigem.reduce((t, o) => t + o.cabecas, 0),
    grupos: Number(sim?.resumo?.grupos ?? 0),
    diferencas: contarPorTipo(sim?.diferencas),
    totalDiferencas: Number(sim?.resumo?.diferencas ?? (sim?.diferencas ?? []).length),
    avisos: contarPorTipo(sim?.avisos),
    totalAvisos: (sim?.avisos ?? []).length,
  };
};
