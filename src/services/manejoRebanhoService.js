/**
 * Envio dos comandos do rebanho (R2B-P1, D-PROD-101; sem internet, D-PROD-429).
 *
 * Os quatro comandos (transferência, baixa — morte e abate —, manejo — nascimento, pesagem e mudança de categoria — e
 * identificador) vão pelo MOTOR de sincronização, num tipo só (`rebanho.comando`, na ordem em que foram feitos):
 *  - com internet, direto ao servidor; recusa volta para a tela na hora, como sempre;
 *  - sem internet (ou se a rede cair no meio), o manejo fica guardado no aparelho com o MESMO código (`operation_id`)
 *    e sobe depois; o servidor nunca grava duas vezes (OperacaoIdempotente). Recusado depois (o saldo mudou por outro
 *    aparelho), fica em "precisa de atenção" na janela Sincronização, com o motivo.
 *
 * Enquanto espera, o mapa já mostra o efeito (`rebanhoAguardandoEnvioService`). Um grupo que só existe no aparelho
 * (nasceu de um manejo que ainda não subiu) tem um id provisório (referência ao resultado): o motor o troca pelo id
 * real quando o manejo anterior sobe, e o manejo seguinte espera por ele.
 *
 * O que só a tela usa (nomes dos pastos, rótulo, pastos tocados) vai em `tela` e não segue para o servidor (o schema
 * recusa campo desconhecido). O fechamento do consumo do cocho da origem (D-PROD-137) vai junto da transferência e só
 * roda depois de o servidor confirmá-la.
 */

import { registrarManejoRebanho, registrarBaixaRebanho, registrarTransferenciaLedger, registrarIdentificadorRebanho } from '@/services/loteManejoService';
import { enviarOuGuardar, registrarTipoDeEnvio } from '@/lib/offline/sincronizacao/motorDeSincronizacao';
import { TIPO_COMANDO_REBANHO } from '@/lib/offline/sincronizacao/tiposDeEnvio';
import { API_ERROR_CODES } from '@/apis/_core/ApiError';
import { gruposDaResposta } from '@/domain/rebanho/manejosNoAparelho';

export const CODIGO_OFFLINE = 'MANEJO_REBANHO_OFFLINE';
export const MENSAGENS_MANEJO_REBANHO = Object.freeze({
  // D-PROD-429: sem internet o manejo fica no aparelho; isto só aparece se o aparelho não conseguiu guardá-lo.
  [CODIGO_OFFLINE]: 'Sem conexão, e este aparelho não conseguiu guardar o manejo para enviar depois. Nada foi gravado.',
  MANEJO_SALDO_INSUFICIENTE: 'Saldo insuficiente na categoria. Nada foi gravado.',
  MANEJO_ESTADO_INVALIDO: 'Um lote não está mais como na tela (categoria, situação ou área mudaram). Recarregue o mapa. Nada foi gravado.',
  MANEJO_CATEGORIA_MAE_INVALIDA: 'Categoria da mãe inválida: é preciso lote ativo de FÊMEAS de categoria de matriz (Vaca ou Novilha) nesta área. Nada foi gravado.',
  MANEJO_CATEGORIA_INVALIDA: 'Categoria de manejo inválida para a categoria escolhida. Nada foi gravado.',
  MANEJO_CATEGORIA_AMBIGUA: 'Há mais de uma categoria de manejo para esta categoria. Escolha uma no cadastro. Nada foi gravado.',
  MANEJO_CATEGORIA_INCOMPATIVEL: 'A categoria nova não combina com o sexo do lote. Nada foi gravado.',
  MANEJO_DESTINO_AMBIGUO: 'Há mais de um lote de bezerros do mesmo sexo nesta área; não há junção automática. Ajuste os lotes antes. Nada foi gravado.',
  BAIXA_SALDO_INSUFICIENTE: 'A categoria não tem cabeças suficientes nos lotes ativos desta área. Recarregue o mapa. Nada foi baixado.',
  BAIXA_CLASSIFICACAO_DIVERGENTE: 'Há lote desta categoria com sexo incompatível. Corrija o cadastro do lote antes. Nada foi baixado.',
  BAIXA_DATA_RETROATIVA: 'Há registro posterior à data escolhida num dos lotes. Use uma data igual ou posterior. Nada foi baixado.',
  REBANHO_SALDO_HISTORICO_NEGATIVO: 'A transferência deixaria saldo negativo numa data. Nada foi gravado.',
  REBANHO_ANTES_DO_CORTE: 'A data é anterior ao início do controle por posições nesta fazenda. Nada foi gravado.',
  REBANHO_DESTINO_IGUAL_ORIGEM: 'A área de destino é a mesma da origem. Nada foi gravado.',
  REBANHO_AREA_INATIVA: 'A área de destino está inativa. Nada foi gravado.',
  REBANHO_LEDGER_INATIVO: 'O controle por posições não está ativo nesta fazenda. Recarregue o mapa. Nada foi gravado.',
  REBANHO_LEDGER_OPERACAO_NAO_MIGRADA: 'Esta operação ainda não foi migrada para o controle por posições. Nada foi gravado.',
  POSICAO_REBANHO_NOT_FOUND: 'Uma posição não está mais nesta área. Recarregue o mapa. Nada foi gravado.',
  LOTE_NOT_FOUND: 'Um lote não está mais ativo nesta área. Recarregue o mapa. Nada foi gravado.',
  AREA_NOT_FOUND: 'Área não encontrada nesta fazenda. Nada foi gravado.',
  REQUEST_VALIDATION_FAILED: 'Dados inválidos (quantidade, peso ou data). Nada foi gravado.',
  // Recusas de data/fuso do ledger que caíam em "Resultado desconhecido" (achado no teste do dono, UI-DETALHES-LOTE-V8).
  REBANHO_DATA_FUTURA: 'A data escolhida é depois de hoje. Só manejos que já aconteceram podem ser registrados: use a data de hoje ou uma anterior. Nada foi gravado.',
  EMPRESA_FUSO_NAO_CONFIGURADO: 'O fuso horário da fazenda não está configurado. O administrador precisa configurá-lo em Empresa → "Fuso horário da fazenda". Nada foi gravado.',
  IDEMPOTENCY_CONFLICT: 'Este envio já foi usado com outro conteúdo. Abra o formulário de novo. Nada foi gravado.',
  IDEMPOTENCY_IN_PROGRESS: 'O envio anterior ainda está sendo processado. Aguarde e tente de novo com o mesmo registro.',
  LOTE_CADASTRO_SOMENTE_ENTRADAS: 'O cadastro de lotes guarda só entradas: esta operação criaria um lote derivado. Nesta fazenda o controle por posições ainda não está ativo — peça ao administrador para ativá-lo. Nada foi gravado.',
  REBANHO_DEPENDENCIA_FATO_SEM_SALDO: 'Uma pesagem ou nascimento posterior ficaria sem cabeças (ou sem as matrizes) na data dele. Cancele-o antes. Nada foi gravado.',
  REBANHO_PESO_DEPENDENCIA_CAUSAL: 'Um registro posterior calculou o peso com o valor que este manejo mudaria. Cancele o posterior antes. Nada foi gravado.',
  REBANHO_LEDGER_SOMENTE_POR_COMANDO: 'Nesta fazenda o rebanho é controlado por posições: use o manejo do mapa. Nada foi gravado.',
  IDEMPOTENCY_EFEITO_DESFEITO: 'Este envio foi desfeito por um reset de dados de teste. Abra o formulário de novo. Nada foi gravado.',
  // Etapa 4: identificador do grupo (modelo pasto + categoria).
  REBANHO_IDENTIFICADOR_IGUAL: 'Estes animais já estão com este identificador. Nada foi gravado.',
  REBANHO_POSICAO_MIGRADA: 'Este grupo mudou desde que a tela abriu. O mapa foi recarregado: abra o grupo de novo. Nada foi gravado.',
  REBANHO_SALDO_ORIGEM_NEGATIVO: 'Não há animais suficientes neste grupo nessa data. Confira a quantidade e a data. Nada foi gravado.',
  REBANHO_IDENTIFICADOR_POR_COMANDO: 'Neste grupo o identificador muda pelo manejo "Identificador". Nada foi gravado.',
});

/** Código estável do servidor (preservado no `cause` do ApiError) ou local. */
export const codigoDoErro = (erro) =>
  (typeof erro?.cause?.code === 'string' && erro.cause.code) ||
  (typeof erro?.code === 'string' && erro.code.startsWith('MANEJO_REBANHO') ? erro.code : null) ||
  // D-PROD-429: o motor recusou guardar (sem internet e sem a fila do aparelho).
  (erro?.code === API_ERROR_CODES.PROVIDER_UNAVAILABLE && erro?.tipo === TIPO_COMANDO_REBANHO ? CODIGO_OFFLINE : null);

export const mensagemDoErro = (erro) => {
  const codigo = codigoDoErro(erro);
  if (codigo && MENSAGENS_MANEJO_REBANHO[codigo]) return MENSAGENS_MANEJO_REBANHO[codigo];
  return 'Resultado desconhecido (conexão ou servidor). Confira o histórico ou reenvie o MESMO registro: ele não será duplicado.';
};

/**
 * R2E-P1 (D-PROD-107): mensagem com o veredito do servidor (data, área,
 * disponível e pedido) quando a linha do tempo recusa a transferência.
 */
export const mensagemDaTransferenciaLedger = (erro) => {
  // O cliente nativo mescla os `details` do servidor em `erro.details` (nativeHttpClient.detalhesSeguros).
  const d = erro?.details ?? erro?.cause?.details ?? null;
  if (codigoDoErro(erro) === 'REBANHO_SALDO_HISTORICO_NEGATIVO' && d?.data) {
    const dia = String(d.data).split('-').reverse().join('/');
    const qtd = d.disponivel !== null && d.disponivel !== undefined ? ` Disponível na data: ${d.disponivel} cab; pedido: ${d.pedido} cab.` : ` Saldo resultante: ${d.saldo_resultante} cab.`;
    return `Saldo insuficiente em ${d.area_nome ?? 'uma área'} no dia ${dia}.${qtd} Nada foi gravado.`;
  }
  if (codigoDoErro(erro) === 'REBANHO_DEPENDENCIA_FATO_SEM_SALDO' && d?.data) {
    const dia = String(d.data).split('-').reverse().join('/');
    return d.tipo === 'NASCIMENTO'
      ? `O nascimento do dia ${dia} ficaria sem as matrizes registradas nele. Cancele-o antes. Nada foi gravado.`
      : `A pesagem do dia ${dia} ficaria numa posição sem cabeças. Cancele-a antes. Nada foi gravado.`;
  }
  if (codigoDoErro(erro) === 'REBANHO_PESO_DEPENDENCIA_CAUSAL' && d?.data) {
    const dia = String(d.data).split('-').reverse().join('/');
    return `O registro do dia ${dia} calculou o peso com o valor que este manejo mudaria. Cancele-o antes. Nada foi gravado.`;
  }
  return mensagemDoErro(erro);
};

/** O que cada comando chama no servidor (lido na hora do envio). */
const ENVIO_DO_COMANDO = Object.freeze({
  transferencia: (/** @type {any} */ c) => registrarTransferenciaLedger(c),
  baixa: (/** @type {any} */ c) => registrarBaixaRebanho(c),
  manejo: (/** @type {any} */ c) => registrarManejoRebanho(c),
  identificador: (/** @type {any} */ c) => registrarIdentificadorRebanho(c),
});

/**
 * D-PROD-137: fecha o consumo dos cochos da ORIGEM depois da transferência confirmada (só se o período continua
 * aberto). Qualquer falha (também de rede) vira aviso, e o item fica confirmado: a transferência já está gravada.
 * @param {unknown} fechamentos
 * @returns {Promise<{ naoFechados: string[], jaFechados: string[] }>}
 */
const fecharConsumoDaOrigem = async (fechamentos) => {
  const lista = Array.isArray(fechamentos) ? fechamentos : [];
  /** @type {string[]} */
  const naoFechados = [];
  /** @type {string[]} */
  const jaFechados = [];
  if (!lista.length) return { naoFechados, jaFechados };
  const { aplicarFechamentoSeAindaAberto } = await import('@/services/suplementacaoService');
  for (const fechamento of lista) {
    const cocho = fechamento?.ponto_nome || 'cocho';
    try {
      const r = await aplicarFechamentoSeAindaAberto(fechamento);
      if (r.motivo === 'ja_fechado') jaFechados.push(cocho);
      else if (!r.aplicado) naoFechados.push(`${cocho} (período não encontrado)`);
    } catch (erro) {
      // A transferência JÁ está gravada: o fechamento que falhou (também por rede) não faz o item voltar para a fila
      // — senão o mapa contaria a transferência duas vezes enquanto ele espera. O período continua aberto e o próximo
      // trato do cocho o fecha; com a tela aberta, a pessoa vê o aviso.
      const semRede = /** @type {any} */ (erro)?.code === API_ERROR_CODES.PROVIDER_UNAVAILABLE;
      naoFechados.push(`${cocho} (${semRede ? 'sem conexão' : /** @type {any} */ (erro)?.message || 'erro'})`);
    }
  }
  return { naoFechados, jaFechados };
};

/**
 * Envia um comando guardado (ou direto). O resultado leva `grupos` (chave do aparelho → id), para o manejo seguinte
 * que cita um grupo nascido deste.
 * @param {any} p payload `{ comando, corpo, tela?, fechamentos? }`
 * @param {{ operationId: string }} contexto
 */
export const executarComandoDoRebanho = async (p, { operationId }) => {
  const enviar = ENVIO_DO_COMANDO[/** @type {keyof typeof ENVIO_DO_COMANDO} */ (p?.comando)];
  if (!enviar) throw Object.assign(new Error('Este manejo do rebanho não é conhecido por esta versão do app.'), { code: 'REBANHO_COMANDO_DESCONHECIDO' });
  let resposta;
  try {
    resposta = /** @type {any} */ (await enviar({ ...p.corpo, operation_id: operationId }));
  } catch (erro) {
    // A explicação da tela vai junto para "precisa de atenção" (o código do servidor sozinho diria pouco).
    if (codigoDoErro(erro) && erro && typeof erro === 'object') {
      try {
        /** @type {any} */ (erro).mensagemDaFila = mensagemDaTransferenciaLedger(erro);
      } catch {
        // objeto travado: fica a mensagem do servidor
      }
    }
    throw erro;
  }
  const fechamento = p.comando === 'transferencia' ? await fecharConsumoDaOrigem(p.fechamentos) : { naoFechados: [], jaFechados: [] };
  return { ...(resposta ?? {}), grupos: gruposDaResposta(resposta), fechamento_consumo: fechamento };
};

/** Pastos que o comando toca: o que se faz num pasto sai na ordem. @param {any} p */
export const pastosDoComando = (p) => {
  const da = Array.isArray(p?.tela?.areas) ? p.tela.areas : [];
  const corpo = p?.corpo ?? {};
  return [...new Set([...da, corpo.area_id, corpo.area_destino_id].filter((a) => typeof a === 'string' && a))];
};

/** @param {any} p */
const rotuloDoComando = (p) => {
  if (typeof p?.tela?.rotulo === 'string' && p.tela.rotulo.trim()) return p.tela.rotulo.trim();
  const nomes = { transferencia: 'Transferência', baixa: p?.corpo?.tipo || 'Baixa', manejo: p?.corpo?.tipo || 'Manejo', identificador: 'Identificador' };
  return `${nomes[/** @type {keyof typeof nomes} */ (p?.comando)] ?? 'Manejo do rebanho'} · rebanho`;
};

/** Registra o tipo no motor. Roda ao carregar este arquivo; exportado para os testes (que zeram o motor). */
export const registrarEnvioDoRebanho = () =>
  registrarTipoDeEnvio({
    tipo: TIPO_COMANDO_REBANHO,
    versao: 1,
    offline: true,
    recursos: (p) => pastosDoComando(p).map((a) => `rebanho:area:${a}`),
    rotulo: rotuloDoComando,
    // O mapa relê o rebanho quando o manejo chega ao servidor (as mesmas chaves de `aposEscritaNoRebanho`).
    atualiza: ['lotes', 'areas', 'movimentacoes', 'movimentacoesHistorico', 'descansoPastos'],
    enviar: executarComandoDoRebanho,
  });

registrarEnvioDoRebanho();

/**
 * Registra um manejo do rebanho: com internet vai direto; sem internet, fica no aparelho e sobe depois.
 *
 * @param {'transferencia'|'baixa'|'manejo'|'identificador'} comando
 * @param {Record<string, any>} corpo o corpo do servidor, SEM `operation_id` (o motor dá o código)
 * @param {{ operationId?: string, empresaId?: string|null, tela?: Record<string, any>, fechamentos?: any[] }} [opcoes]
 *   `operationId`: o mesmo código num reenvio do mesmo diálogo (não duplica); `tela`: nomes, rótulo e pastos tocados
 * @returns {Promise<{ aguardandoEnvio: boolean, operationId: string, resposta: any }>}
 */
export const registrarComandoDoRebanho = async (comando, corpo, opcoes = {}) => {
  const { operation_id: _semCodigo, ...limpo } = /** @type {any} */ (corpo ?? {});
  const payload = {
    comando,
    corpo: limpo,
    tela: opcoes.tela ?? {},
    ...(Array.isArray(opcoes.fechamentos) && opcoes.fechamentos.length ? { fechamentos: opcoes.fechamentos } : {}),
  };
  const r = await enviarOuGuardar(TIPO_COMANDO_REBANHO, payload, {
    empresaId: opcoes.empresaId ?? limpo.empresa_id ?? null,
    ...(opcoes.operationId ? { operationId: opcoes.operationId } : {}),
    ...(typeof opcoes.tela?.rotulo === 'string' ? { rotulo: opcoes.tela.rotulo } : {}),
  });
  return r.estado === 'enviado'
    ? { aguardandoEnvio: false, operationId: r.operationId, resposta: r.resultado }
    : { aguardandoEnvio: true, operationId: r.operationId, resposta: null };
};

/** D-PROD-429: a mensagem da tela quando o manejo ficou guardado no aparelho. @param {string} rotulo */
export const mensagemDeGuardadoNoAparelho = (rotulo) =>
  `${rotulo}: sem internet, ficou guardado neste aparelho e sobe sozinho quando houver conexão. O mapa já mostra o resultado.`;
