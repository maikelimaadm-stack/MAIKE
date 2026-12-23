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
 * recusa campo desconhecido).
 *
 * D-PROD-440 (fatia 4): a transferência NÃO leva mais o fechamento do consumo do cocho da origem. O servidor fecha a
 * passagem de quem saiu (estimada) e abre a de quem entrou na mesma transação; o ciclo do cocho continua aberto. Um
 * comando antigo ainda na fila com `fechamentos` (de antes desta versão) sobe só com a movimentação: os `fechamentos`
 * são ignorados e o ciclo NÃO é fechado.
 */

import { registrarManejoRebanho, registrarBaixaRebanho, registrarTransferenciaLedger, registrarIdentificadorRebanho } from '@/services/loteManejoService';
import { enviarOuGuardar, motivoDaEspera, registrarTipoDeEnvio } from '@/lib/offline/sincronizacao/motorDeSincronizacao';
import { TIPO_COMANDO_REBANHO } from '@/lib/offline/sincronizacao/tiposDeEnvio';
import { API_ERROR_CODES } from '@/apis/_core/ApiError';
import { gruposDaResposta } from '@/domain/rebanho/manejosNoAparelho';
import { t } from '@/lib/i18n';

export const CODIGO_OFFLINE = 'MANEJO_REBANHO_OFFLINE';
export const MENSAGENS_MANEJO_REBANHO = Object.freeze({
  // D-PROD-429: sem internet o manejo fica no aparelho; isto só aparece se o aparelho não conseguiu guardá-lo.
  get [CODIGO_OFFLINE]() { return t("livestock.semConexaoEEsteAparelhoNaoConseguiu", "Sem conexão, e este aparelho não conseguiu guardar o manejo para enviar depois. Nada foi gravado."); },
  get MANEJO_SALDO_INSUFICIENTE() { return t("livestock.saldoInsuficienteNaCategoriaNadaFoiGravado", "Saldo insuficiente na categoria. Nada foi gravado."); },
  get MANEJO_ESTADO_INVALIDO() { return t("livestock.umLoteNaoEstaMaisComoNa", "Um lote não está mais como na tela (categoria, situação ou área mudaram). Recarregue o mapa. Nada foi gravado."); },
  get MANEJO_CATEGORIA_MAE_INVALIDA() { return t("livestock.categoriaDaMaeInvalidaEPrecisoLote", "Categoria da mãe inválida: é preciso lote ativo de FÊMEAS de categoria de matriz (Vaca ou Novilha) nesta área. Nada foi gravado."); },
  get MANEJO_CATEGORIA_INVALIDA() { return t("livestock.categoriaDeManejoInvalidaParaACategoria", "Categoria de manejo inválida para a categoria escolhida. Nada foi gravado."); },
  get MANEJO_CATEGORIA_AMBIGUA() { return t("livestock.haMaisDeUmaCategoriaDeManejoAtiva", "Há mais de uma categoria de manejo ativa para o mesmo sexo e a mesma faixa de idade. Inative uma delas em Categorias de Manejo. Nada foi gravado."); },
  get MANEJO_CATEGORIA_INCOMPATIVEL() { return t("livestock.aCategoriaNovaNaoCombinaComO", "A categoria nova não combina com o sexo do lote. Nada foi gravado."); },
  get MANEJO_DESTINO_AMBIGUO() { return t("livestock.haMaisDeUmLoteDeBezerros", "Há mais de um lote de bezerros do mesmo sexo nesta área; não há junção automática. Ajuste os lotes antes. Nada foi gravado."); },
  get BAIXA_SALDO_INSUFICIENTE() { return t("livestock.aCategoriaNaoTemCabecasSuficientesNos", "A categoria não tem cabeças suficientes nos lotes ativos desta área. Recarregue o mapa. Nada foi baixado."); },
  get BAIXA_CLASSIFICACAO_DIVERGENTE() { return t("livestock.haLoteDestaCategoriaComSexoIncompativel", "Há lote desta categoria com sexo incompatível. Corrija o cadastro do lote antes. Nada foi baixado."); },
  get BAIXA_DATA_RETROATIVA() { return t("livestock.haRegistroPosteriorADataEscolhidaNum", "Há registro posterior à data escolhida num dos lotes. Use uma data igual ou posterior. Nada foi baixado."); },
  get REBANHO_SALDO_HISTORICO_NEGATIVO() { return t("livestock.aTransferenciaDeixariaSaldoNegativoNumaData", "A transferência deixaria saldo negativo numa data. Nada foi gravado."); },
  get REBANHO_ANTES_DO_CORTE() { return t("livestock.aDataEAnteriorAoInicioDo", "A data é anterior ao início do controle por posições nesta fazenda. Nada foi gravado."); },
  get REBANHO_DESTINO_IGUAL_ORIGEM() { return t("livestock.aAreaDeDestinoEAMesma", "A área de destino é a mesma da origem. Nada foi gravado."); },
  get REBANHO_AREA_INATIVA() { return t("livestock.aAreaDeDestinoEstaInativaNada", "A área de destino está inativa. Nada foi gravado."); },
  get REBANHO_LEDGER_INATIVO() { return t("livestock.oControlePorPosicoesNaoEstaAtivo", "O controle por posições não está ativo nesta fazenda. Recarregue o mapa. Nada foi gravado."); },
  get REBANHO_LEDGER_OPERACAO_NAO_MIGRADA() { return t("livestock.estaOperacaoAindaNaoFoiMigradaPara", "Esta operação ainda não foi migrada para o controle por posições. Nada foi gravado."); },
  get POSICAO_REBANHO_NOT_FOUND() { return t("livestock.umaPosicaoNaoEstaMaisNestaArea", "Uma posição não está mais nesta área. Recarregue o mapa. Nada foi gravado."); },
  get LOTE_NOT_FOUND() { return t("livestock.umLoteNaoEstaMaisAtivoNesta", "Um lote não está mais ativo nesta área. Recarregue o mapa. Nada foi gravado."); },
  get AREA_NOT_FOUND() { return t("livestock.areaNaoEncontradaNestaFazendaNadaFoi", "Área não encontrada nesta fazenda. Nada foi gravado."); },
  get REQUEST_VALIDATION_FAILED() { return t("livestock.dadosInvalidosQuantidadePesoOuDataNada", "Dados inválidos (quantidade, peso ou data). Nada foi gravado."); },
  // Recusas de data/fuso do ledger que caíam em "Resultado desconhecido" (achado no teste do dono, UI-DETALHES-LOTE-V8).
  get REBANHO_DATA_FUTURA() { return t("livestock.aDataEscolhidaEDepoisDeHoje", "A data escolhida é depois de hoje. Só manejos que já aconteceram podem ser registrados: use a data de hoje ou uma anterior. Nada foi gravado."); },
  get EMPRESA_FUSO_NAO_CONFIGURADO() { return t("livestock.oFusoHorarioDaFazendaNaoEsta", "O fuso horário da fazenda não está configurado. O administrador precisa configurá-lo em Empresa → \"Fuso horário da fazenda\". Nada foi gravado."); },
  get IDEMPOTENCY_CONFLICT() { return t("livestock.esteEnvioJaFoiUsadoComOutro", "Este envio já foi usado com outro conteúdo. Abra o formulário de novo. Nada foi gravado."); },
  get IDEMPOTENCY_IN_PROGRESS() { return t("livestock.oEnvioAnteriorAindaEstaSendoProcessado", "O envio anterior ainda está sendo processado. Aguarde e tente de novo com o mesmo registro."); },
  get LOTE_CADASTRO_SOMENTE_ENTRADAS() { return t("livestock.oCadastroDeLotesGuardaSoEntradas", "O cadastro de lotes guarda só entradas: esta operação criaria um lote derivado. Nesta fazenda o controle por posições ainda não está ativo — peça ao administrador para ativá-lo. Nada foi gravado."); },
  get REBANHO_DEPENDENCIA_FATO_SEM_SALDO() { return t("livestock.umaPesagemOuNascimentoPosteriorFicariaSem", "Uma pesagem ou nascimento posterior ficaria sem cabeças (ou sem as matrizes) na data dele. Cancele-o antes. Nada foi gravado."); },
  get REBANHO_PESO_DEPENDENCIA_CAUSAL() { return t("livestock.umRegistroPosteriorCalculouOPesoCom", "Um registro posterior calculou o peso com o valor que este manejo mudaria. Cancele o posterior antes. Nada foi gravado."); },
  get REBANHO_LEDGER_SOMENTE_POR_COMANDO() { return t("livestock.nestaFazendaORebanhoEControladoPor", "Nesta fazenda o rebanho é controlado por posições: use o manejo do mapa. Nada foi gravado."); },
  get IDEMPOTENCY_EFEITO_DESFEITO() { return t("livestock.esteEnvioFoiDesfeitoPorUmReset", "Este envio foi desfeito por um reset de dados de teste. Abra o formulário de novo. Nada foi gravado."); },
  // Etapa 4: identificador do grupo (modelo pasto + categoria).
  get REBANHO_IDENTIFICADOR_IGUAL() { return t("livestock.estesAnimaisJaEstaoComEsteIdentificador", "Estes animais já estão com este identificador. Nada foi gravado."); },
  get REBANHO_POSICAO_MIGRADA() { return t("livestock.esteGrupoMudouDesdeQueATela", "Este grupo mudou desde que a tela abriu. O mapa foi recarregado: abra o grupo de novo. Nada foi gravado."); },
  get REBANHO_SALDO_ORIGEM_NEGATIVO() { return t("livestock.naoHaAnimaisSuficientesNesteGrupoNessa", "Não há animais suficientes neste grupo nessa data. Confira a quantidade e a data. Nada foi gravado."); },
  get REBANHO_IDENTIFICADOR_POR_COMANDO() { return t("common.nesteGrupoOIdentificadorMudaPeloManejo", "Neste grupo o identificador muda pelo manejo \"Identificador\". Nada foi gravado."); },
  // MAIKE-REBANHO-LOTES-01: lote operacional independente da categoria e do identificador.
  get REBANHO_LOTE_NAO_ENCONTRADO() { return t("livestock.loteOperacionalNaoEncontradoNestaFazendaRecarregue", "Lote operacional não encontrado nesta fazenda. Recarregue o mapa. Nada foi gravado."); },
  get REBANHO_LOTE_NOME_EM_USO() { return t("livestock.jaExisteOutroLoteComEsteNome", "Já existe outro lote com este nome nesta fazenda. Confirme se deseja atribuir os animais ao lote existente ou escolha outro nome."); },
  get REBANHO_LOTE_NOME_IGUAL() { return t("livestock.oLoteJaPossuiEsteNomeNada", "O lote já possui este nome. Nada foi gravado."); },
  get REBANHO_SELECAO_DESATUALIZADA() { return t("livestock.osAnimaisOuOSaldoMudaramDesde", "Os animais ou o saldo mudaram desde a leitura. Recarregue a tela e tente novamente. Nada foi gravado."); },
  get REBANHO_LOTE_ESCOPO_GLOBAL_NAO_CONFIRMADO() { return t("livestock.aAlteracaoAbrangeTodaAFazendaE", "A alteração abrange toda a fazenda e exige confirmação explícita. Nada foi gravado."); },
  get ACAO_NAO_PERMITIDA() { return t("livestock.voceNaoTemPermissaoParaRealizarEsta", "Você não tem permissão para realizar esta ação. Nada foi gravado."); },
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
  return t("livestock.resultadoDesconhecidoConexaoOuServidorConfiraO", "Resultado desconhecido (conexão ou servidor). Confira o histórico ou reenvie o MESMO registro: ele não será duplicado.");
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
    const qtd = d.disponivel !== null && d.disponivel !== undefined ? t("livestock.disponivelNaDataCabPedidoCab", " Disponível na data: {{disponivel}} cab; pedido: {{pedido}} cab.", { disponivel: d.disponivel, pedido: d.pedido }) : t("livestock.saldoResultanteCab", " Saldo resultante: {{saldo}} cab.", { saldo: d.saldo_resultante });
    return t("livestock.saldoInsuficienteEmNoDiaNadaFoi", "Saldo insuficiente em {{area_nome}} no dia {{dia}}.{{qtd}} Nada foi gravado.", { area_nome: d.area_nome ?? t("livestock.umaArea", "uma área"), dia, qtd });
  }
  if (codigoDoErro(erro) === 'REBANHO_DEPENDENCIA_FATO_SEM_SALDO' && d?.data) {
    const dia = String(d.data).split('-').reverse().join('/');
    return d.tipo === 'NASCIMENTO'
      ? t("livestock.oNascimentoDoDiaFicariaSemAs2", "O nascimento do dia {{dia}} ficaria sem as matrizes registradas nele. Cancele-o antes. Nada foi gravado.", { dia })
      : t("livestock.aPesagemDoDiaFicariaNumaPosicao2", "A pesagem do dia {{dia}} ficaria numa posição sem cabeças. Cancele-a antes. Nada foi gravado.", { dia });
  }
  if (codigoDoErro(erro) === 'REBANHO_PESO_DEPENDENCIA_CAUSAL' && d?.data) {
    const dia = String(d.data).split('-').reverse().join('/');
    return t("livestock.oRegistroDoDiaCalculouOPeso2", "O registro do dia {{dia}} calculou o peso com o valor que este manejo mudaria. Cancele-o antes. Nada foi gravado.", { dia });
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
 * Envia um comando guardado (ou direto). O resultado leva `grupos` (chave do aparelho → id), para o manejo seguinte
 * que cita um grupo nascido deste.
 * @param {any} p payload `{ comando, corpo, tela? }` (um `fechamentos` de app antigo é ignorado — D-PROD-440)
 * @param {{ operationId: string }} contexto
 */
export const executarComandoDoRebanho = async (p, { operationId }) => {
  const enviar = ENVIO_DO_COMANDO[/** @type {keyof typeof ENVIO_DO_COMANDO} */ (p?.comando)];
  if (!enviar) throw Object.assign(new Error(t("livestock.esteManejoDoRebanhoNaoEConhecido", "Este manejo do rebanho não é conhecido por esta versão do app.")), { code: 'REBANHO_COMANDO_DESCONHECIDO' });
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
  return { ...(resposta ?? {}), grupos: gruposDaResposta(resposta) };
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
  const nomes = { transferencia: t("inventory.transferencia", "Transferência"), baixa: p?.corpo?.tipo || t("livestock.baixa", "Baixa"), manejo: p?.corpo?.tipo || t("navigation.manejo", "Manejo"), identificador: t("livestock.identificador", "Identificador") };
  return t("livestock.rebanho", "{{nomes}} · rebanho", { nomes: nomes[/** @type {keyof typeof nomes} */ (p?.comando)] ?? t("livestock.manejoDoRebanho", "Manejo do rebanho") });
};

/** Registra o tipo no motor. Roda ao carregar este arquivo; exportado para os testes (que zeram o motor). */
export const registrarEnvioDoRebanho = () =>
  registrarTipoDeEnvio({
    tipo: TIPO_COMANDO_REBANHO,
    versao: 1,
    offline: true,
    recursos: (p) => pastosDoComando(p).map((a) => `rebanho:area:${a}`),
    rotulo: rotuloDoComando,
    // O mapa relê o rebanho quando o manejo chega ao servidor (as mesmas chaves de `aposEscritaNoRebanho`) e o cocho:
    // D-PROD-440, o servidor grava as passagens do cocho na mesma transação do manejo.
    atualiza: ['lotes', 'areas', 'movimentacoes', 'movimentacoesHistorico', 'descansoPastos', 'ocupacaoPastos', 'eventosSuplementacao', 'suplementacaoLote'],
    enviar: executarComandoDoRebanho,
  });

registrarEnvioDoRebanho();

/**
 * Registra um manejo do rebanho: com internet vai direto; sem internet, fica no aparelho e sobe depois.
 *
 * @param {'transferencia'|'baixa'|'manejo'|'identificador'} comando
 * @param {Record<string, any>} corpo o corpo do servidor, SEM `operation_id` (o motor dá o código)
 * @param {{ operationId?: string, empresaId?: string|null, tela?: Record<string, any> }} [opcoes]
 *   `operationId`: o mesmo código num reenvio do mesmo diálogo (não duplica); `tela`: nomes, rótulo e pastos tocados
 * @returns {Promise<{ aguardandoEnvio: boolean, operationId: string, resposta: any, motivoDaEspera?: 'atencao'|'sem_internet'|'na_vez'|null }>}
 */
export const registrarComandoDoRebanho = async (comando, corpo, opcoes = {}) => {
  const { operation_id: _semCodigo, ...limpo } = /** @type {any} */ (corpo ?? {});
  const payload = {
    comando,
    corpo: limpo,
    tela: opcoes.tela ?? {},
  };
  const r = await enviarOuGuardar(TIPO_COMANDO_REBANHO, payload, {
    empresaId: opcoes.empresaId ?? limpo.empresa_id ?? null,
    ...(opcoes.operationId ? { operationId: opcoes.operationId } : {}),
    ...(typeof opcoes.tela?.rotulo === 'string' ? { rotulo: opcoes.tela.rotulo } : {}),
  });
  return r.estado === 'enviado'
    ? { aguardandoEnvio: false, operationId: r.operationId, resposta: r.resultado }
    : { aguardandoEnvio: true, operationId: r.operationId, resposta: null, motivoDaEspera: await motivoDaEspera(r.operationId).catch(() => null) };
};

/**
 * D-PROD-429: a mensagem da tela quando o manejo ficou guardado no aparelho. Atrás de um manejo recusado ele não sobe
 * sozinho, nem com internet: a mensagem diz o que resolver.
 * @param {string} rotulo @param {string|null} [motivo] o `motivoDaEspera` do envio
 */
export const mensagemDeGuardadoNoAparelho = (rotulo, motivo = null) => {
  if (motivo === 'atencao') return t("livestock.guardadoAtrasDeUmManejoQuePrecisa", "{{rotulo}}: guardado neste aparelho, mas ainda não vai subir. Há um manejo anterior deste pasto que precisa de atenção: resolva em Sincronização.", { rotulo });
  if (motivo === 'na_vez') return t("livestock.guardadoNesteAparelhoESobeSozinhoEm", "{{rotulo}}: guardado neste aparelho e sobe sozinho assim que o servidor responder. O mapa já mostra o resultado.", { rotulo });
  return t("livestock.semInternetFicouGuardadoNesteAparelhoE", "{{rotulo}}: sem internet, ficou guardado neste aparelho e sobe sozinho quando houver conexão. O mapa já mostra o resultado.", { rotulo });
};

/** O aviso da tela para o manejo guardado: comum, ou de atenção quando depende da pessoa. @param {string|null|undefined} motivo @returns {'info'|'warning'} */
export const tomDoGuardadoNoAparelho = (motivo) => (motivo === 'atencao' ? 'warning' : 'info');
