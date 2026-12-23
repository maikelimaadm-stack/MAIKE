/**
 * Porta nativa das MÁQUINAS DO SERVIÇO (o serviço em andamento num pasto): as máquinas colocadas no serviço, o diário
 * de cada uma (dia, deslocamento, troca de implemento, insumos, abastecimento, manutenção) e a conclusão do serviço.
 *
 * - GET   /processos-area/maquinas-servico?empresa_id=…      as máquinas no serviço
 * - POST  /processos-area/maquinas-servico                   colocar a máquina no serviço
 * - PATCH /processos-area/maquinas-servico/:id               trocar implemento/operador, ou tirar (`ativo: false`)
 * - GET   /processos-area/diario-maquina?empresa_id=…        o diário das máquinas
 * - POST  /processos-area/diario-maquina                     um registro do diário (idempotente por `operation_id`)
 * - PATCH /processos-area/diario-maquina/:id                 fechar o deslocamento aberto (`hora_fim`)
 * - PATCH /processos-area/diario-maquina/:id/corrigir        corrigir o próprio registro, sem estorno visível (D-PROD-644)
 * - DELETE /processos-area/diario-maquina/:id                excluir o registro (exclusão lógica, D-PROD-644)
 * - GET   /processos-area/servicos-concluidos?empresa_id=…   os serviços concluídos
 * - POST  /processos-area/servicos-concluidos                concluir o serviço
 *
 * Só com internet: sem fila. A fazenda vai na query das leituras; nas escritas o servidor tira a fazenda da máquina
 * do serviço (ou do serviço), nunca do corpo. Os corpos levam só o que o servidor aceita (`additionalProperties:
 * false`) e os decimais vão como TEXTO com ponto ("2.5"): número do JSON é recusado.
 */

import { motivoDeEnvio, tipoDeEnvio } from '@/domain/atividades/tipoDoRegistroDaMaquina';
import { nativeRequest } from '../_core/nativeHttpClient.js';
import { registrarLeiturasOffline } from '@/lib/offline/leiturasOffline';
import { registrarTipoDeEnvio } from '@/lib/offline/sincronizacao/motorDeSincronizacao';
import { gravarOuGuardar } from '@/lib/offline/sincronizacao/registrosDoAparelho';
import { TIPO_DIARIO_MAQUINA } from '@/lib/offline/sincronizacao/tiposDeEnvio';
import { digitadoComVirgula } from '@/lib/regional/formato';

const RESOURCE = 'MaquinaDoServico';
const MAQUINAS = '/processos-area/maquinas-servico';
const DIARIO = '/processos-area/diario-maquina';
const CONCLUIDOS = '/processos-area/servicos-concluidos';

/** @param {string} operation */
const ctx = (operation) => ({ operation, resource: RESOURCE });

/** A leitura da fazenda: `?empresa_id=…`. @param {string} caminho @param {unknown} empresaId */
const daFazenda = (caminho, empresaId) => `${caminho}?${new URLSearchParams({ empresa_id: String(empresaId) })}`;

/**
 * "2,5" ou 2.5 → "2.5" (texto decimal com ponto, como o servidor aceita). Vazio → `null`.
 * @param {unknown} valor @returns {string|null}
 */
export const decimalDeEnvio = (valor) => {
  const texto = digitadoComVirgula(String(valor ?? '').trim());
  if (!texto) return null;
  return texto.includes(',') ? texto.replace(/\./g, '').replace(',', '.') : texto;
};

/** Texto em MAIÚSCULAS, sem espaço nas pontas; vazio (ou não texto) → `null`. @param {unknown} valor @returns {string|null} */
export const textoDeEnvio = (valor) => (typeof valor === 'string' && valor.trim() ? valor.trim().toUpperCase() : null);

/** Id em texto, ou `null` sem id. @param {unknown} valor @returns {string|null} */
const idOuNulo = (valor) => (valor === null || valor === undefined || valor === '' ? null : String(valor));

/** Os campos dos registros de insumos, abastecimento e manutenção (vão só quando preenchidos). */
export const CAMPOS_DOS_INSUMOS = Object.freeze([
  'volume_l',
  'litros',
  'destino_implemento_id',
  'motivo',
  'origem_servico_id',
  'produto_id',
  'local_estoque_id',
  'leitura',
  'tipo_manutencao',
  'descricao',
  'horas_parada',
  'custo',
]);

/** Dos campos acima, os decimais (texto com ponto). */
const DECIMAIS_DOS_INSUMOS = new Set(['volume_l', 'litros', 'leitura', 'horas_parada', 'custo']);

/**
 * Os campos de insumos, abastecimento e manutenção que vieram preenchidos: decimais com ponto, motivo e descrição em
 * maiúsculas, o resto em texto. `produtos` (a receita da calda ou a carga) vai só com produto e quantidade.
 * @param {Record<string, any>} dados @returns {Record<string, any>}
 */
export const camposDosInsumos = (dados) => {
  /** @type {Record<string, any>} */
  const corpo = {};
  for (const campo of CAMPOS_DOS_INSUMOS) {
    const valor = dados?.[campo];
    if (valor === undefined || valor === null || valor === '') continue;
    if (DECIMAIS_DOS_INSUMOS.has(campo)) corpo[campo] = decimalDeEnvio(valor);
    else if (campo === 'motivo' || campo === 'descricao') corpo[campo] = textoDeEnvio(valor);
    else corpo[campo] = String(valor);
  }
  if (Array.isArray(dados?.produtos)) {
    corpo.produtos = dados.produtos
      .filter((/** @type {any} */ p) => p?.produto_id && decimalDeEnvio(p.quantidade))
      .map((/** @type {any} */ p) => ({ produto_id: String(p.produto_id), quantidade: decimalDeEnvio(p.quantidade), unidade: String(p.unidade || '') }));
  }
  return corpo;
};

/** O motivo do descarte vai com a marca (o servidor não distingue descarte de perda). @param {string} subtipo @param {Record<string, any>} corpo */
const comMotivoDoSubtipo = (subtipo, corpo) => (corpo.motivo ? { ...corpo, motivo: motivoDeEnvio(subtipo, corpo.motivo) } : corpo);

/**
 * Corpo do POST da máquina no serviço. O pasto é nulo no serviço "Sem áreas".
 * @param {Record<string, any>} dados
 */
export const corpoDaMaquina = (dados) => ({
  servico_id: String(dados?.servico_id ?? ''),
  area_id: idOuNulo(dados?.area_id),
  tipo_atividade_id: String(dados?.tipo_atividade_id ?? ''),
  bem_id: String(dados?.bem_id ?? ''),
  implemento_bem_id: idOuNulo(dados?.implemento_bem_id),
  operador_id: String(dados?.operador_id ?? ''),
  operador_nome: textoDeEnvio(dados?.operador_nome),
});

/**
 * Corpo do POST do diário: o dia (padrão), o deslocamento, a troca de implemento e os registros de insumos,
 * abastecimento e manutenção. `operation_id` torna o envio idempotente (quem chama gera um por gravação).
 * @param {Record<string, any>} dados
 */
export const corpoDoDiario = (dados) => ({
  maquina_servico_id: String(dados?.maquina_servico_id ?? ''),
  // A calda, a carga, a sobra, o uso, a passagem, o descarte e a perda gravam no tipo `insumos` do servidor.
  tipo: tipoDeEnvio(dados?.tipo),
  hora_inicio: dados?.hora_inicio || null,
  hora_fim: dados?.hora_fim || null,
  data: String(dados?.data ?? ''),
  operador_id: String(dados?.operador_id ?? ''),
  operador_nome: textoDeEnvio(dados?.operador_nome),
  implemento_bem_id: idOuNulo(dados?.implemento_bem_id),
  motivo_troca_implemento: textoDeEnvio(dados?.motivo_troca_implemento),
  horimetro_inicial: decimalDeEnvio(dados?.horimetro_inicial),
  horimetro_final: decimalDeEnvio(dados?.horimetro_final),
  horas_deslocamento: decimalDeEnvio(dados?.horas_deslocamento),
  area_feita: decimalDeEnvio(dados?.area_feita),
  parou: dados?.parou === true,
  motivo_parada: dados?.parou === true ? textoDeEnvio(dados?.motivo_parada) : null,
  observacao: textoDeEnvio(dados?.observacao),
  ...comMotivoDoSubtipo(String(dados?.tipo || ''), camposDosInsumos(dados)),
  // D-PROD-643: a pessoa confirmou a leitura acima do salto máximo do medidor.
  ...(dados?.confirmar_salto === true ? { confirmar_salto: true } : {}),
  operation_id: dados?.operation_id,
});

/** `por_id` da conclusão: o id do usuário logado, sem o prefixo "usuario:" da tela; vazio não vai (o servidor usa a sessão). */
const porDeEnvio = (/** @type {unknown} */ v) => {
  const texto = String(v ?? '').replace(/^usuario:/, '');
  return texto ? { por_id: texto } : {};
};

/**
 * Corpo do POST da conclusão do serviço.
 * @param {Record<string, any>} dados
 */
export const corpoDaConclusao = (dados) => ({
  servico_id: String(dados?.servico_id ?? ''),
  area_id: idOuNulo(dados?.area_id),
  tipo_atividade_id: String(dados?.tipo_atividade_id ?? ''),
  data: String(dados?.data ?? ''),
  // A tela mostra a pessoa da sessão como "usuario:<id>"; o servidor quer o id do usuário (ou nada: ele usa a sessão).
  ...porDeEnvio(dados?.por_id),
  por_nome: textoDeEnvio(dados?.por_nome),
  observacao: textoDeEnvio(dados?.observacao),
});

/** Um `operation_id` novo para o diário (aceito pelo servidor: letras, números, `_.:-`, de 8 a 128). */
export const novoOperationIdDoDiario = () => `diario-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

/** @param {unknown} empresaId */
export const listarMaquinasDoServico = (empresaId) =>
  // D-PROD-643: as que saíram do serviço vêm junto (`ativo: false`): o histórico e a área feita delas não somem.
  nativeRequest(`${daFazenda(MAQUINAS, empresaId)}&incluir_inativas=true`, { autenticado: true }, ctx('listarMaquinasDoServico'));

/** @param {Record<string, any>} dados */
export const escalarMaquina = (dados) => nativeRequest(MAQUINAS, { method: 'POST', autenticado: true, body: corpoDaMaquina(dados) }, ctx('escalarMaquina'));

/**
 * Troca o implemento ou o operador, ou tira a máquina do serviço (`{ ativo: false }`).
 * @param {string} id @param {Record<string, any>} dados
 */
export const editarMaquinaDoServico = (id, dados) =>
  nativeRequest(`${MAQUINAS}/${encodeURIComponent(id)}`, { method: 'PATCH', autenticado: true, body: dados }, ctx('editarMaquinaDoServico'));

/** @param {unknown} empresaId */
export const listarDiarioDasMaquinas = (empresaId) => nativeRequest(daFazenda(DIARIO, empresaId), { autenticado: true }, ctx('listarDiarioDasMaquinas'));

/** D-PROD-691 — o registro do diário pelo motor. Exportado para os testes, que zeram o motor. */
export const registrarEnvioDoDiario = () =>
  registrarTipoDeEnvio({
    tipo: TIPO_DIARIO_MAQUINA,
    versao: 1,
    offline: true,
    independente: true,
    rotulo: (p) => ['Diário da máquina', p?.tela?.bem_nome, String(p?.corpo?.data ?? '').split('-').reverse().join('/')].filter(Boolean).join(' · '),
    consultas: ['lancar-atividade'],
    // O que saiu do depósito: o mapa e o Estoque releem o saldo quando o registro sobe.
    atualiza: ['movimentacaoEstoque', 'estoqueLotes'],
    enviar: async (p, { operationId }) => {
      const registro = await nativeRequest(DIARIO, { method: 'POST', autenticado: true, body: { ...p.corpo, operation_id: operationId } }, ctx('lancarDiaDaMaquina'));
      // A troca de implemento vale também na máquina do serviço. Se cair entre as duas, o reenvio repete sem duplicar.
      if (p.corpo?.tipo === 'troca_implemento') await editarMaquinaDoServico(p.corpo.maquina_servico_id, { implemento_bem_id: p.corpo.implemento_bem_id || null });
      return registro;
    },
  });
registrarEnvioDoDiario();

/** `dados.tela` (a fazenda e o nome da máquina) fica só no aparelho. @param {Record<string, any>} dados */
export const lancarDiaDaMaquina = (dados) =>
  gravarOuGuardar(TIPO_DIARIO_MAQUINA, { corpo: corpoDoDiario(dados), ...(dados?.tela ? { tela: dados.tela } : {}) }, { empresaId: dados?.tela?.empresa_id ?? null, operationId: dados?.operation_id });

// O que a tela das máquinas do serviço lê ao abrir.
registrarLeiturasOffline([`${MAQUINAS}?empresa_id={empresa}&incluir_inativas=true`, `${DIARIO}?empresa_id={empresa}`, `${CONCLUIDOS}?empresa_id={empresa}`]);

/**
 * Fecha o deslocamento aberto. D-PROD-643: com a hora de chegada e/ou a leitura do medidor na chegada (a máquina com
 * medidor no cadastro fecha pela leitura).
 * @param {string} id @param {{ horaFim?: string|null, leituraFim?: unknown, confirmarSalto?: boolean }} chegada
 */
export const fecharDeslocamento = (id, chegada) => {
  const leitura = decimalDeEnvio(chegada?.leituraFim);
  /** @type {Record<string, unknown>} */
  const body = {};
  if (chegada?.horaFim) body.hora_fim = String(chegada.horaFim);
  if (leitura !== null) body.horimetro_final = leitura;
  if (chegada?.confirmarSalto) body.confirmar_salto = true;
  return nativeRequest(`${DIARIO}/${encodeURIComponent(id)}`, { method: 'PATCH', autenticado: true, body }, ctx('fecharDeslocamento'));
};

/**
 * D-PROD-643 — o histórico da máquina (bem): os serviços em que entrou e saiu, o diário, os lançamentos, os
 * abastecimentos e o resumo (uso na unidade do medidor do cadastro, combustível, manutenção e custo por unidade).
 * @param {string} bemId @param {unknown} empresaId @param {{ de?: string, ate?: string }} [periodo]
 */
export const historicoDaMaquina = (bemId, empresaId, periodo = {}) => {
  const q = new URLSearchParams({ empresa_id: String(empresaId) });
  if (periodo.de) q.set('de', periodo.de);
  if (periodo.ate) q.set('ate', periodo.ate);
  return nativeRequest(`/processos-area/maquinas/${encodeURIComponent(bemId)}/historico?${q}`, { autenticado: true }, ctx('historicoDaMaquina'));
};

/**
 * D-PROD-644 — corrige o PRÓPRIO registro do diário (sem estorno visível). Vão só os campos que mudaram, no formato do
 * lançamento (decimais com ponto, textos em maiúsculas); o tipo e a máquina do serviço não mudam. `operation_id` vai
 * sempre (o servidor o exige quando a correção mexe no estoque).
 * @param {string} id @param {Record<string, any>} campos @param {{ operationId: string, confirmarSalto?: boolean }} opcoes
 */
export const corrigirRegistroDoDiario = (id, campos, opcoes) =>
  nativeRequest(
    `${DIARIO}/${encodeURIComponent(id)}/corrigir`,
    { method: 'PATCH', autenticado: true, body: { ...campos, operation_id: opcoes.operationId, ...(opcoes.confirmarSalto ? { confirmar_salto: true } : {}) } },
    ctx('corrigirRegistroDoDiario'),
  );

/** D-PROD-644 — exclui o registro do diário (lógica: o que saiu do estoque volta por dentro). @param {string} id */
export const excluirRegistroDoDiario = (id) =>
  nativeRequest(`${DIARIO}/${encodeURIComponent(id)}`, { method: 'DELETE', autenticado: true }, ctx('excluirRegistroDoDiario'));

/** @param {unknown} empresaId */
export const listarServicosConcluidos = (empresaId) => nativeRequest(daFazenda(CONCLUIDOS, empresaId), { autenticado: true }, ctx('listarServicosConcluidos'));

/** @param {Record<string, any>} dados */
export const concluirServico = (dados) => nativeRequest(CONCLUIDOS, { method: 'POST', autenticado: true, body: corpoDaConclusao(dados) }, ctx('concluirServico'));

export const maquinasServicoPort = Object.freeze({
  listarMaquinasDoServico,
  escalarMaquina,
  editarMaquinaDoServico,
  listarDiarioDasMaquinas,
  lancarDiaDaMaquina,
  fecharDeslocamento,
  corrigirRegistroDoDiario,
  excluirRegistroDoDiario,
  listarServicosConcluidos,
  concluirServico,
});
