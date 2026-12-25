/**
 * Porta nativa do Processo na área (ATIVIDADES-C — um Modelo de processo aplicado num pasto, com a data de início).
 *
 * Só com internet: sem `createOfflineEntityAdapter` e sem fila. A fazenda (`empresa_id`) vai na query da leitura;
 * nas escritas o servidor tira a fazenda da área, nunca do corpo.
 */

import { copiaDoAparelho, nativeRequest } from '../_core/nativeHttpClient.js';
import { registrarLeiturasOffline } from '@/lib/offline/leiturasOffline';
import { registrarListaEmPaginas } from '@/lib/offline/listaEmPaginas';
import { renovarCopiaPorTras } from '@/lib/offline/renovarCopia';
import { API_ERROR_CODES } from '../_core/ApiError.js';
import { registrarTipoDeEnvio } from '@/lib/offline/sincronizacao/motorDeSincronizacao';
import { gravarOuGuardar } from '@/lib/offline/sincronizacao/registrosDoAparelho';
import { TIPO_ATIVIDADE } from '@/lib/offline/sincronizacao/tiposDeEnvio';
import { digitadoComVirgula } from '@/lib/regional/formato';

const RESOURCE = 'ProcessoArea';
const CAMINHO = '/processos-area';

const ctx = (operation) => ({ operation, resource: RESOURCE });

/** @param {string} id */
const doId = (id) => `${CAMINHO}/${encodeURIComponent(id)}`;

/** @param {unknown} valor */
const textoOuNulo = (valor) => {
  if (typeof valor !== 'string') return null;
  const limpo = valor.trim();
  return limpo ? limpo : null;
};

/** "2,5" ou 2.5 → "2.5" (o servidor aceita só texto decimal com ponto, até 4 casas). @param {unknown} valor */
const decimalDeEnvio = (valor) => {
  const texto = digitadoComVirgula(String(valor ?? '').trim());
  return texto.includes(',') ? texto.replace(/\./g, '').replace(',', '.') : texto;
};

/** @param {unknown} valor */
const numeroOuUndefined = (valor) => {
  if (valor === null || valor === undefined || valor === '') return undefined;
  const n = Number(valor);
  return Number.isFinite(n) ? n : undefined;
};

/**
 * Os produtos previstos de uma etapa do planejamento: produto, dose/ha em TEXTO decimal com ponto (o servidor recusa
 * número) e a unidade da dose. Linha sem produto não vai.
 * @param {unknown} linhas
 */
export const produtosPrevistosDeEnvio = (linhas) =>
  (Array.isArray(linhas) ? linhas : [])
    .filter((l) => l?.produto_id)
    .map((l) => ({
      produto_id: String(l.produto_id),
      dose_por_ha: decimalDeEnvio(l.dose_por_ha),
      // A unidade da dose (a de estoque ou uma conversão do produto), quando a tela mandou.
      ...(typeof l.unidade === 'string' && l.unidade.trim() ? { unidade: l.unidade.trim().toUpperCase() } : {}),
    }));

/**
 * Corpo do POST: só o que o servidor aceita (`additionalProperties: false`). A área trabalhada só vai com UMA área.
 * `produtos`: os produtos previstos digitados no planejamento, cada um com a ordem da etapa no modelo (`etapa`); valem
 * para todas as áreas escolhidas. Nada de produto vem do modelo.
 * @param {Record<string, any>} dados
 */
export const corpoDeCriacao = (dados) => {
  const areaIds = Array.isArray(dados?.area_ids) ? dados.area_ids.map(String) : [];
  /** @type {Record<string, unknown>} */
  const corpo = {
    modelo_processo_id: dados?.modelo_processo_id ?? null,
    area_ids: areaIds,
    data_inicio: dados?.data_inicio ?? null,
  };
  const areaTrabalhada = numeroOuUndefined(dados?.area_trabalhada_ha);
  if (areaIds.length === 1 && areaTrabalhada !== undefined) corpo.area_trabalhada_ha = areaTrabalhada;
  const observacao = textoOuNulo(dados?.observacao);
  if (observacao) corpo.observacao = observacao;
  const produtos = (Array.isArray(dados?.produtos) ? dados.produtos : [])
    .filter((l) => l?.produto_id && Number.isInteger(Number(l?.etapa)) && Number(l.etapa) >= 1)
    .map((l) => ({ etapa: Number(l.etapa), ...produtosPrevistosDeEnvio([l])[0] }));
  if (produtos.length) corpo.produtos = produtos;
  return corpo;
};

/**
 * Corpo do PATCH: só a data de início, a área trabalhada e a observação (o resto do processo não muda).
 * @param {Record<string, any>} dados
 */
export const corpoDeEdicao = (dados) => {
  /** @type {Record<string, unknown>} */
  const corpo = {};
  if (typeof dados?.data_inicio === 'string' && dados.data_inicio) corpo.data_inicio = dados.data_inicio;
  const areaTrabalhada = numeroOuUndefined(dados?.area_trabalhada_ha);
  if (areaTrabalhada !== undefined) corpo.area_trabalhada_ha = areaTrabalhada;
  if (Object.prototype.hasOwnProperty.call(dados ?? {}, 'observacao')) corpo.observacao = textoOuNulo(dados.observacao);
  return corpo;
};

/** @param {string} id @param {string} etapaId */
const daEtapa = (id, etapaId) => `${doId(id)}/etapas/${encodeURIComponent(etapaId)}`;
/** @param {string} id @param {string} apontamentoId */
const doApontamento = (id, apontamentoId) => `${doId(id)}/apontamentos/${encodeURIComponent(apontamentoId)}`;

/**
 * ATIVIDADES-D — corpo do POST do lançamento (o apontamento do dia de uma etapa). O app nunca manda a situação da
 * etapa: o servidor a calcula pelos lançamentos e pelo "Terminou a etapa?".
 * @param {Record<string, any>} dados
 */
export const corpoDoApontamento = (dados) => {
  /** @type {Record<string, unknown>} */
  const corpo = {
    data: typeof dados?.data === 'string' ? dados.data : null,
    // D-PROD-531: a área é opcional; vazia vai `null` (não informada).
    quantidade: numeroOuUndefined(dados?.quantidade) ?? null,
    concluiu_etapa: dados?.concluiu_etapa === true,
    observacao: textoOuNulo(dados?.observacao),
  };
  // D-PROD-614: o operador responsável (só funcionário da fazenda; vazio não vai).
  if (temTexto(dados?.operador_id)) corpo.operador_id = String(dados.operador_id);
  if (temTexto(dados?.operador_nome)) corpo.operador_nome = String(dados.operador_nome).trim();
  const produtos = produtosDeEnvio(dados?.produtos);
  if (produtos.length) corpo.produtos = produtos;
  // ATIVIDADES-E2: máquinas (só a leitura final; a inicial só sem leitura anterior) e mão de obra.
  const maquinas = maquinasDeEnvio(dados?.maquinas);
  if (maquinas.length) corpo.maquinas = maquinas;
  const maoDeObra = maoDeObraDeEnvio(dados?.mao_de_obra);
  if (maoDeObra.length) corpo.mao_de_obra = maoDeObra;
  if (produtos.length || maquinas.length || maoDeObra.length || temTexto(dados?.operation_id)) corpo.operation_id = dados?.operation_id ?? null;
  return { ...corpo, ...extrasDeEnvio(dados) };
};

/** D-PROD-877: os campos criados no MAK Studio, como a tela os montou; quem confere o conteúdo é o servidor. @param {Record<string, any>} dados @returns {Record<string, unknown>} */
const extrasDeEnvio = (dados) => (dados?.extras ? { extras: dados.extras, extras_versao: dados.extras_versao } : {});

/** Tem texto (não nulo e não vazio)? @param {unknown} valor */
const temTexto = (valor) => valor !== null && valor !== undefined && String(valor).trim() !== '';

/**
 * D-PROD-614 (máquinas do serviço): o que cada máquina fez — operador, serviço e área feita. Só vai o que veio
 * preenchido; a área feita vai em TEXTO decimal com ponto (o servidor recusa vírgula).
 * @param {Record<string, any>} l
 */
export const particularDaMaquinaDeEnvio = (l) => {
  /** @type {Record<string, unknown>} */
  const extra = {};
  if (temTexto(l?.operador_id)) extra.operador_id = String(l.operador_id);
  if (temTexto(l?.operador_nome)) extra.operador_nome = String(l.operador_nome).trim();
  if (temTexto(l?.servico_tipo_id)) extra.servico_tipo_id = String(l.servico_tipo_id);
  if (temTexto(l?.servico_nome)) extra.servico_nome = String(l.servico_nome).trim();
  if (temTexto(l?.area_feita)) extra.area_feita = decimalDeEnvio(l.area_feita);
  return extra;
};

/**
 * ATIVIDADES-E2 — as máquinas: bem, implemento (opcional), leitura final em TEXTO decimal e, quando o bem não tem
 * leitura até a data, a inicial. `confirmar_salto` só quando a pessoa confirmou o salto grande. Linha sem bem não vai.
 *
 * D-PROD-561: a hora é opcional. Sem a final, a linha vai só com a máquina (e o implemento): nem final, nem inicial.
 * @param {unknown} linhas
 */
export const maquinasDeEnvio = (linhas) =>
  (Array.isArray(linhas) ? linhas : [])
    .filter((l) => l?.bem_id)
    .map((l) => {
      /** @type {Record<string, unknown>} */
      const linha = { bem_id: String(l.bem_id), ...particularDaMaquinaDeEnvio(l) };
      if (!temTexto(l.leitura_final)) {
        if (l.implemento_bem_id) linha.implemento_bem_id = String(l.implemento_bem_id);
        return linha;
      }
      linha.leitura_final = decimalDeEnvio(l.leitura_final);
      if (l.implemento_bem_id) linha.implemento_bem_id = String(l.implemento_bem_id);
      if (l.leitura_inicial !== null && l.leitura_inicial !== undefined && String(l.leitura_inicial).trim() !== "") {
        linha.leitura_inicial = decimalDeEnvio(l.leitura_inicial);
      }
      if (l.confirmar_salto === true) linha.confirmar_salto = true;
      return linha;
    });

/**
 * ATIVIDADES-E2 — a mão de obra: pessoa, HORA ou DIARIA e a quantidade em TEXTO decimal. Linha sem pessoa não vai.
 * @param {unknown} linhas
 */
export const maoDeObraDeEnvio = (linhas) =>
  (Array.isArray(linhas) ? linhas : [])
    .filter((l) => l?.parceiro_id)
    .map((l) => ({
      parceiro_id: String(l.parceiro_id),
      unidade: String(l.unidade ?? "").trim().toUpperCase() === "DIARIA" ? "DIARIA" : "HORA",
      quantidade: decimalDeEnvio(l.quantidade),
    }));

/**
 * ATIVIDADES-E1 — as linhas de produto gasto (cada uma é uma saída do estoque): produto, depósito, unidade e a
 * quantidade em TEXTO decimal com ponto (o servidor recusa número). Linha sem produto não vai.
 *
 * D-PROD-531: a linha com `unidade_lancamento` (o id ou a sigla de uma conversão do produto) vai no formato dos outros
 * lançamentos (D-PROD-310): `unidade_lancamento` + `quantidade_lancamento` e, se a tela mostrou a conta, `quantidade`
 * na unidade de estoque (`quantidade_estoque`), que o servidor confere. Sem ela, vai como sempre.
 *
 * D-PROD-531 (escolher lote): `lotes` só quando a linha traz a escolha manual (lista não vazia); sem ela, nada vai e o
 * servidor tira pelo vencimento (FEFO). Ver `lotesDeEnvio`.
 * @param {unknown} linhas
 */
export const produtosDeEnvio = (linhas) =>
  (Array.isArray(linhas) ? linhas : [])
    .filter((l) => l?.produto_id)
    .map((l) => {
      const lotes = lotesDeEnvio(l.lotes);
      const base = { produto_id: String(l.produto_id), local_estoque_id: String(l.local_estoque_id ?? ''), ...(lotes ? { lotes } : {}) };
      const unidadeLancamento = typeof l.unidade_lancamento === 'string' ? l.unidade_lancamento.trim() : '';
      if (unidadeLancamento) {
        const conta = l.quantidade_estoque === undefined || l.quantidade_estoque === null || l.quantidade_estoque === '' ? {} : { quantidade: decimalDeEnvio(l.quantidade_estoque) };
        return { ...base, unidade_lancamento: unidadeLancamento, quantidade_lancamento: decimalDeEnvio(l.quantidade_lancamento ?? l.quantidade), ...conta };
      }
      return { ...base, unidade: String(l.unidade ?? '').trim().toUpperCase(), quantidade: decimalDeEnvio(l.quantidade) };
    });

/**
 * D-PROD-531 — os lotes escolhidos de uma linha de produto, no formato das outras saídas do estoque (D-PROD-282):
 * `[{ estoque_lote_nota_id, quantidade }]`, a quantidade em TEXTO decimal com ponto, na unidade de ESTOQUE. Aceita o id
 * do lote em `estoque_lote_nota_id`, `lote_id` ou `id`. Lotes zerados ou sem id saem; sem nenhum, `null` (FEFO).
 * @param {unknown} lista
 * @returns {Array<{estoque_lote_nota_id: string, quantidade: string}>|null}
 */
export const lotesDeEnvio = (lista) => {
  if (!Array.isArray(lista)) return null;
  const lotes = lista
    .map((x) => ({ estoque_lote_nota_id: String(x?.estoque_lote_nota_id ?? x?.lote_id ?? x?.id ?? ''), quantidade: decimalDeEnvio(x?.quantidade) }))
    .filter((x) => x.estoque_lote_nota_id && x.quantidade && Number(x.quantidade) > 0);
  return lotes.length ? lotes : null;
};

/**
 * ATIVIDADES-D — corpo do PATCH do lançamento: só os campos que vieram (data, quantidade, terminou e observação).
 * D-PROD-531: a área é opcional; `quantidade` presente e vazia vai `null` (apaga a área gravada).
 * @param {Record<string, any>} dados
 */
export const corpoDaEdicaoDoApontamento = (dados) => {
  const tem = (/** @type {string} */ campo) => Object.prototype.hasOwnProperty.call(dados ?? {}, campo);
  /** @type {Record<string, unknown>} */
  const corpo = {};
  if (typeof dados?.data === 'string' && dados.data) corpo.data = dados.data;
  if (tem('quantidade')) corpo.quantidade = numeroOuUndefined(dados.quantidade) ?? null;
  if (tem('concluiu_etapa')) corpo.concluiu_etapa = dados.concluiu_etapa === true;
  if (tem('observacao')) corpo.observacao = textoOuNulo(dados.observacao);
  // D-PROD-614: o operador muda só quando vem (`null` tira o gravado).
  if (temTexto(dados?.operador_id)) corpo.operador_id = String(dados.operador_id);
  else if (dados?.operador_id === null) corpo.operador_id = null;
  if (temTexto(dados?.operador_nome)) corpo.operador_nome = String(dados.operador_nome).trim();
  // ATIVIDADES-E1: com `produtos`, a lista inteira é trocada (estorno das linhas e saídas novas).
  if (tem('produtos')) corpo.produtos = produtosDeEnvio(dados.produtos);
  // ATIVIDADES-E2: com `maquinas` ou `mao_de_obra`, a lista inteira é trocada (as antigas ficam marcadas como excluídas).
  if (tem('maquinas')) corpo.maquinas = maquinasDeEnvio(dados.maquinas);
  if (tem('mao_de_obra')) corpo.mao_de_obra = maoDeObraDeEnvio(dados.mao_de_obra);
  if (tem('produtos') || tem('maquinas') || tem('mao_de_obra')) corpo.operation_id = dados?.operation_id ?? null;
  return { ...corpo, ...extrasDeEnvio(dados) };
};

/**
 * ATIVIDADES-G1 — o corpo do lançamento AVULSO: o do lançamento do planejamento, sem `concluiu_etapa` (o avulso não
 * tem etapa) e com a fazenda, o pasto e o tipo.
 *
 * D-PROD-561: onde foi feita é o pasto (`area_id`) OU o centro de custo (`centro_custo_id`), exatamente um. Com o
 * centro de custo o pasto não vai.
 * @param {Record<string, any>} dados
 */
export const corpoDoAvulso = (dados) => {
  const { concluiu_etapa: _ignorado, ...resto } = corpoDoApontamento(dados);
  const onde = temTexto(dados?.centro_custo_id) ? { centro_custo_id: String(dados.centro_custo_id) } : { area_id: String(dados?.area_id ?? '') };
  return {
    empresa_id: String(dados?.empresa_id ?? ''),
    ...onde,
    tipo_atividade_id: String(dados?.tipo_atividade_id ?? ''),
    ...resto,
  };
};

/**
 * D-PROD-561 — o corpo do lançamento sem planejamento em VÁRIOS pastos (`POST /processos-area/avulsos/lote`): os
 * pastos (2 a 20), o tipo, a data, a quantidade TOTAL (opcional), a observação e os itens com a quantidade total de
 * cada um. Os produtos vão sem `lotes` (com vários pastos o lote é sempre o automático). O `operation_id` vai sempre.
 * @param {Record<string, any>} dados
 */
export const corpoDoAvulsoLote = (dados) => {
  const { concluiu_etapa: _ignorado, operation_id: _op, ...resto } = corpoDoApontamento({
    ...dados,
    produtos: (Array.isArray(dados?.produtos) ? dados.produtos : []).map((/** @type {any} */ l) => ({ ...l, lotes: null })),
  });
  const areaIds = [...new Set((Array.isArray(dados?.area_ids) ? dados.area_ids : []).map(String).filter(Boolean))];
  return {
    empresa_id: String(dados?.empresa_id ?? ''),
    area_ids: areaIds,
    tipo_atividade_id: String(dados?.tipo_atividade_id ?? ''),
    ...resto,
    operation_id: dados?.operation_id ?? null,
  };
};

/** @param {Record<string, any>} dados */
export const corpoDaEdicaoDoAvulso = (dados) => {
  const { concluiu_etapa: _ignorado, ...resto } = corpoDaEdicaoDoApontamento(dados);
  return resto;
};

// ── D-PROD-691: lançar atividade com e sem internet, pelo motor de sincronização. ──

/** O POST de cada forma de lançar. @param {any} p @param {string} operationId */
const enviarAtividade = (p, operationId) => {
  const body = { ...p.corpo, operation_id: operationId };
  if (p.forma === 'planejada') {
    return nativeRequest(`${daEtapa(p.processo_id, p.etapa_id)}/apontamentos`, { method: 'POST', body, autenticado: true }, ctx('lancarApontamentoProcessoArea'));
  }
  if (p.forma === 'lote') return nativeRequest(`${CAMINHO}/avulsos/lote`, { method: 'POST', body, autenticado: true }, ctx('lancarAvulsoLoteAtividade'));
  return nativeRequest(`${CAMINHO}/avulsos`, { method: 'POST', body, autenticado: true }, ctx('lancarAvulsoAtividade'));
};

/**
 * `independente`: uma atividade recusada (sem saldo, por exemplo) não segura as outras. Elas já saem na ordem em que
 * foram feitas. Exportado para os testes, que zeram o motor.
 */
export const registrarEnvioDaAtividade = () =>
  registrarTipoDeEnvio({
    tipo: TIPO_ATIVIDADE,
    versao: 1,
    offline: true,
    independente: true,
    rotulo: (p) => [p?.tela?.tipo_nome || 'Atividade', p?.tela?.onde_nome, String(p?.corpo?.data ?? '').split('-').reverse().join('/')].filter(Boolean).join(' · '),
    consultas: ['lancar-atividade'],
    // O que saiu do depósito: o mapa e o Estoque releem o saldo quando o registro sobe.
    atualiza: ['movimentacaoEstoque', 'estoqueLotes'],
    enviar: (p, { operationId }) => enviarAtividade(p, operationId),
  });
registrarEnvioDaAtividade();

/**
 * `dados.tela` (os nomes que a lista mostra enquanto espera envio) fica só no aparelho.
 * @param {Record<string, any>} alvo @param {Record<string, unknown>} corpo @param {Record<string, any>} dados
 */
const gravarAtividade = (alvo, corpo, dados) =>
  gravarOuGuardar(TIPO_ATIVIDADE, { ...alvo, corpo, ...(dados?.tela ? { tela: dados.tela } : {}) }, { empresaId: dados?.empresa_id ?? dados?.tela?.empresa_id ?? null, operationId: dados?.operation_id });

// O que a tela Atividades lê ao abrir e ao lançar.
registrarLeiturasOffline([
  `${CAMINHO}?empresa_id={empresa}`,
  `${CAMINHO}/avulsos?empresa_id={empresa}`,
  `${CAMINHO}/opcoes/produtos?empresa_id={empresa}&limit=100`,
  `${CAMINHO}/opcoes/locais?limit=100`,
  ...['maquinas', 'implementos', 'funcionarios', 'centros-custo'].map((lista) => `${CAMINHO}/opcoes/${lista}?empresa_id={empresa}&limit=100`),
]);

/** @param {string} empresaId */
const daFazenda = (empresaId) => `${CAMINHO}?${new URLSearchParams({ empresa_id: String(empresaId) }).toString()}`;

/** @param {Record<string, unknown>} filtros vazio não vai */
const caminhoDaPagina = (filtros) => {
  const busca = new URLSearchParams();
  for (const [chave, valor] of Object.entries(filtros)) if (temTexto(valor)) busca.set(chave, String(valor));
  return `${CAMINHO}/pagina?${busca.toString()}`;
};

// D-PROD-874: quem precisa de todos (mapa, Atividades, pasto, custo por pasto) recebe a lista inteira, montada das
// páginas e guardada no aparelho no mesmo caminho de sempre.
const LINHAS_POR_PAGINA_DA_LISTA_INTEIRA = 500;
registrarListaEmPaginas(/^\/processos-area\?empresa_id=[^&]+$/, {
  pagina: (caminho, cursor) =>
    caminhoDaPagina({ empresa_id: new URLSearchParams(caminho.split('?')[1]).get('empresa_id'), ordem: 'lista', limit: LINHAS_POR_PAGINA_DA_LISTA_INTEIRA, cursor }),
});

/** Com a lista inteira no aparelho, a tela não espera a rede mais do que as outras leituras (D-PROD-294). */
const ESPERA_COM_COPIA_MS = 6000;
const semInternetAgora = () => typeof navigator !== 'undefined' && navigator.onLine === false;

/**
 * D-PROD-874 — uma página dos planejamentos da fazenda, com os filtros, a busca e a ordem feitos no servidor para o
 * conjunto inteiro. Sem internet (ou sem resposta a tempo), a mesma página sai da lista que está no aparelho. Servidor
 * ainda sem a rota: a lista inteira, como antes. Quem corta a página da lista (`daLista`) vem da tela, que já o tem
 * carregado: assim ele fica fora do que se baixa ao abrir o app.
 * @param {{ empresaId: string, daLista: typeof import('@/domain/atividades/paginaDaCopiaDeProcessos').paginaDaCopiaDeProcessos } & import('@/domain/atividades/paginaDaCopiaDeProcessos').PedidoDePagina} pedido
 */
const paginar = async ({ empresaId, daLista, ...pedido }) => {
  const contexto = ctx('listPaginaProcessosArea');
  const daCopia = async () => {
    const copia = await copiaDoAparelho(daFazenda(empresaId));
    return Array.isArray(copia) ? daLista(copia, pedido) : null;
  };
  if (semInternetAgora()) {
    const pagina = await daCopia();
    if (pagina) return pagina;
  }
  const daRede = nativeRequest(caminhoDaPagina({ empresa_id: empresaId, ...pedido }), { autenticado: true, semCopia: true }, contexto);
  /** @type {ReturnType<typeof setTimeout>|undefined} */
  let relogio;
  const demorou = new Promise((resolve) => {
    relogio = setTimeout(() => resolve(null), ESPERA_COM_COPIA_MS);
  });
  try {
    const resposta = /** @type {any} */ (await Promise.race([daRede, demorou.then(daCopia).then((pagina) => pagina ?? daRede)]));
    if (!Array.isArray(resposta?.items)) throw new Error('planejamentos: página fora do contrato');
    if (!pedido.cursor) renovarCopia(empresaId);
    return resposta;
  } catch (erro) {
    const codigo = /** @type {any} */ (erro)?.code;
    if (codigo === API_ERROR_CODES.PROVIDER_UNAVAILABLE) {
      const pagina = await daCopia();
      if (pagina) return pagina;
      throw erro;
    }
    // O servidor de antes, sem a rota: a lista inteira. A recusa de verdade (sem acesso, sessão) se repete nela.
    const todos = await nativeRequest(daFazenda(empresaId), { autenticado: true }, contexto);
    return daLista(/** @type {any[]} */ (todos), pedido);
  } finally {
    clearTimeout(relogio);
    daRede.catch(() => undefined);
  }
};

/** A lista inteira do aparelho, que serve sem internet, é renovada por trás. @param {string} empresaId @param {{ gravou?: boolean }} [opcoes] */
const renovarCopia = (empresaId, opcoes) => {
  const caminho = daFazenda(empresaId);
  renovarCopiaPorTras(caminho, () => nativeRequest(caminho, { autenticado: true }, ctx('renovarCopiaProcessosArea')), opcoes);
};

export const processoAreaPort = Object.freeze({
  /** @param {string} empresaId */
  list: (empresaId) => nativeRequest(daFazenda(empresaId), { autenticado: true }, ctx('listProcessosArea')),

  paginar,
  renovarCopia,

  /** @param {Record<string, any>} dados */
  create: (dados) =>
    nativeRequest(CAMINHO, { method: 'POST', body: corpoDeCriacao(dados), autenticado: true }, ctx('createProcessosArea')),

  /** @param {string} id @param {Record<string, any>} dados */
  update: (id, dados) =>
    nativeRequest(doId(id), { method: 'PATCH', body: corpoDeEdicao(dados), autenticado: true }, ctx('updateProcessoArea')),

  /** @param {string} id @param {string} motivo */
  cancelar: (id, motivo) =>
    nativeRequest(
      `${doId(id)}/cancelar`,
      { method: 'POST', body: { motivo: textoOuNulo(motivo) }, autenticado: true },
      ctx('cancelarProcessoArea')
    ),

  /** @param {string} id */
  delete: (id) => nativeRequest(doId(id), { method: 'DELETE', autenticado: true }, ctx('deleteProcessoArea')),

  // ── ATIVIDADES-D: lançar a etapa. Toda escrita devolve o processo inteiro, atualizado (o mesmo item da lista). ──

  /** @param {string} id @param {string} etapaId @param {Record<string, any>} dados */
  lancarApontamento: (id, etapaId, dados) => gravarAtividade({ forma: 'planejada', processo_id: id, etapa_id: etapaId }, corpoDoApontamento(dados), dados),

  /** @param {string} id @param {string} apontamentoId @param {Record<string, any>} dados */
  editarApontamento: (id, apontamentoId, dados) =>
    nativeRequest(
      doApontamento(id, apontamentoId),
      { method: 'PATCH', body: corpoDaEdicaoDoApontamento(dados), autenticado: true },
      ctx('editarApontamentoProcessoArea')
    ),

  /** @param {string} id @param {string} apontamentoId */
  excluirApontamento: (id, apontamentoId) =>
    nativeRequest(
      doApontamento(id, apontamentoId),
      { method: 'DELETE', autenticado: true },
      ctx('excluirApontamentoProcessoArea')
    ),

  // ── ATIVIDADES-E1: as opções do formulário (produtos ativos da fazenda; depósitos ativos). ──

  /** @param {string} empresaId @param {string|null} [cursor] */
  opcoesProdutos: (empresaId, cursor = null) =>
    nativeRequest(
      `${CAMINHO}/opcoes/produtos?${new URLSearchParams({ empresa_id: String(empresaId), limit: '100', ...(cursor ? { cursor: String(cursor) } : {}) }).toString()}`,
      { autenticado: true },
      ctx('opcoesProdutosProcessoArea')
    ),

  /** @param {string|null} [cursor] */
  opcoesLocais: (cursor = null) => nativeRequest(`${CAMINHO}/opcoes/locais?${new URLSearchParams({ limit: '100', ...(cursor ? { cursor: String(cursor) } : {}) }).toString()}`, { autenticado: true }, ctx('opcoesLocaisProcessoArea')),

  // ── ATIVIDADES-E2: máquinas, implementos e funcionários da fazenda; a leitura inicial da máquina na data. ──

  /** @param {'maquinas'|'implementos'|'funcionarios'|'centros-custo'} lista @param {string} empresaId @param {string|null} [cursor] */
  opcoesRecursos: (lista, empresaId, cursor = null) =>
    nativeRequest(
      `${CAMINHO}/opcoes/${lista}?${new URLSearchParams({ empresa_id: String(empresaId), limit: '100', ...(cursor ? { cursor: String(cursor) } : {}) }).toString()}`,
      { autenticado: true },
      ctx('opcoesRecursosProcessoArea')
    ),

  /** @param {string} bemId @param {string} data @param {string|null} [apontamentoId] */
  leituraDaMaquina: (bemId, data, apontamentoId = null) =>
    nativeRequest(
      `${CAMINHO}/opcoes/maquinas/${encodeURIComponent(bemId)}/leitura?${new URLSearchParams({ data: String(data), ...(apontamentoId ? { apontamento_id: String(apontamentoId) } : {}) }).toString()}`,
      { autenticado: true },
      ctx('leituraMaquinaProcessoArea')
    ),

  /** @param {string} id @param {string} etapaId @param {string} motivo */
  pularEtapa: (id, etapaId, motivo) =>
    nativeRequest(
      `${daEtapa(id, etapaId)}/pular`,
      { method: 'POST', body: { motivo: textoOuNulo(motivo) }, autenticado: true },
      ctx('pularEtapaProcessoArea')
    ),

  /** @param {string} id @param {string} etapaId */
  desfazerPulo: (id, etapaId) =>
    nativeRequest(
      `${daEtapa(id, etapaId)}/desfazer-pulo`,
      { method: 'POST', body: {}, autenticado: true },
      ctx('desfazerPuloEtapaProcessoArea')
    ),

  /**
   * Troca a lista inteira de produtos previstos da etapa do planejamento (incluir, trocar a dose, tirar).
   * @param {string} id @param {string} etapaId @param {unknown} produtos
   */
  trocarProdutosPrevistos: (id, etapaId, produtos) =>
    nativeRequest(
      `${daEtapa(id, etapaId)}/produtos`,
      { method: 'PUT', body: { produtos: produtosPrevistosDeEnvio(produtos) }, autenticado: true },
      ctx('trocarProdutosPrevistosProcessoArea')
    ),

  /** @param {string} id @param {string} etapaId */
  reabrirEtapa: (id, etapaId) =>
    nativeRequest(
      `${daEtapa(id, etapaId)}/reabrir`,
      { method: 'POST', body: {}, autenticado: true },
      ctx('reabrirEtapaProcessoArea')
    ),

  // ATIVIDADES-G1 — lançamento avulso (pasto + tipo, sem planejamento). Depende da migration 20261219100000_atividades_avulsa (D-PROD-531).
  /**
   * D-PROD-561: `onde` (opcional) filtra `com_areas` ou `sem_areas`.
   * @param {{empresaId: string, area_id?: string, tipo_atividade_id?: string, de?: string, ate?: string, bem_id?: string, parceiro_id?: string, onde?: 'com_areas'|'sem_areas'}} filtros
   */
  listAvulsos: (filtros) => {
    const onde = filtros?.onde === 'com_areas' || filtros?.onde === 'sem_areas' ? filtros.onde : undefined;
    const parametros = Object.entries({ empresa_id: filtros?.empresaId, area_id: filtros?.area_id, tipo_atividade_id: filtros?.tipo_atividade_id, de: filtros?.de, ate: filtros?.ate, bem_id: filtros?.bem_id, parceiro_id: filtros?.parceiro_id, onde })
      .filter(([, v]) => v !== undefined && v !== null && v !== '')
      .map(([k, v]) => [k, String(v)]);
    return nativeRequest(
      `/processos-area/avulsos?${new URLSearchParams(parametros).toString()}`,
      { autenticado: true },
      ctx('listAvulsosAtividade')
    );
  },

  /** @param {Record<string, any>} dados */
  lancarAvulso: (dados) => gravarAtividade({ forma: 'avulsa' }, corpoDoAvulso(dados), dados),

  /** D-PROD-561: o mesmo lançamento em vários pastos (2 a 20); devolve `{ apontamentos }`. @param {Record<string, any>} dados */
  lancarAvulsoLote: (dados) => gravarAtividade({ forma: 'lote' }, corpoDoAvulsoLote(dados), dados),

  /** @param {string} id @param {Record<string, any>} dados */
  editarAvulso: (id, dados) =>
    nativeRequest(`/processos-area/avulsos/${encodeURIComponent(id)}`, { method: 'PATCH', body: corpoDaEdicaoDoAvulso(dados), autenticado: true }, ctx('editarAvulsoAtividade')),

  /** @param {string} id */
  excluirAvulso: (id) =>
    nativeRequest(`/processos-area/avulsos/${encodeURIComponent(id)}`, { method: 'DELETE', autenticado: true }, ctx('excluirAvulsoAtividade')),
});
