/**
 * Montagem da aplicação Fastify.
 *
 * Separado de `server.js` de propósito: o teste monta o app e injeta
 * requisições sem abrir porta, e o servidor só acrescenta o `listen`.
 *
 * O decorator `autenticar` é o único ponto onde um token vira `auth_context`.
 * Ele lê o payload verificado do JWT e constrói o contexto; não olha body,
 * query, params, header de tenant nem cookie. Essa é a materialização da regra
 * `tenancy.tenantSource = "auth_context"`.
 */

import Fastify from 'fastify';
import fastifyJwt from '@fastify/jwt';
import fastifyCors from '@fastify/cors';

import { env } from './config/env.js';
import { opcoesDeCors } from './shared/http/corsPolicy.js';
import { errorHandler } from './shared/errors/errorHandler.js';
import { registrarRequestContext } from './shared/request/requestContext.js';
import { construirAuthContext, lerEpocasDaSessao } from './shared/auth/authContext.js';
import { filtroEpoca } from './shared/auth/sessaoEpoca.js';
import { filtroSemTrocaPendente } from './shared/auth/trocaSenhaInicial.js';
import { getPrismaClient } from './database/prismaClient.js';
import { AppError, tenantContextRequired } from './shared/errors/AppError.js';
import { registrarHealthRoutes } from './modules/health/healthRoutes.js';
import { registrarAuthRoutes } from './modules/auth/authRoutes.js';
import { registrarSetorRoutes } from './modules/setores/setorRoutes.js';
import { registrarAreaPastagemRoutes } from './modules/areas/areaPastagemRoutes.js';
import { registrarAreaImportacaoRoutes } from './modules/areas/areaImportacaoRoutes.js';
import { registrarMapGeographyRoutes } from './modules/mapGeography/mapGeographyRoutes.js';
import { registrarUsuarioRoutes } from './modules/usuarios/usuarioRoutes.js';
import { registrarContaRoutes } from './modules/conta/contaRoutes.js';
import { registrarMarcaRoutes } from './modules/marcas/marcaRoutes.js';
import { registrarUnidadeMedidaRoutes } from './modules/unidadesMedida/unidadeMedidaRoutes.js';
import { registrarGrupoAtividadeRoutes } from './modules/gruposAtividade/grupoAtividadeRoutes.js';
import { registrarTipoTarefaRoutes } from './modules/tiposTarefa/tipoTarefaRoutes.js';
import { registrarTipoAtividadeRoutes } from './modules/tiposAtividade/tipoAtividadeRoutes.js';
import { registrarModeloProcessoRoutes } from './modules/modelosProcesso/modeloProcessoRoutes.js';
import { registrarProcessoAreaRoutes } from './modules/processosArea/processoAreaRoutes.js';
import { registrarEstacaoRoutes } from './modules/estacoes/estacaoRoutes.js';
import { registrarCurvaGanhoRoutes } from './modules/curvasGanho/curvaGanhoRoutes.js';
import { registrarFormulacaoRoutes } from './modules/formulacoes/formulacaoRoutes.js';
import { registrarCulturaRoutes } from './modules/culturas/culturaRoutes.js';
import { registrarLeituraCochoRoutes } from './modules/leiturasCocho/leituraCochoRoutes.js';
import { registrarMedicaoForragemRoutes } from './modules/medicoesForragem/medicaoForragemRoutes.js';
import { validadoresSobDemanda } from './shared/http/validadoresSobDemanda.js';
import { registrarAssistenteRoutes } from './modules/assistente/assistenteRoutes.js';
import { registrarEnsaioDeLancamento } from './modules/assistente/assistenteEnsaio.js';
import { registrarEtiquetaRoutes } from './modules/etiquetas/etiquetaRoutes.js';
import { registrarAutomacaoRoutes } from './modules/automacoes/automacaoRoutes.js';
import { registrarCanalRoutes } from './modules/canais/canalRoutes.js';
import { registrarLixeiraRoutes } from './modules/lixeira/lixeiraRoutes.js';
import { registrarVinculosRoutes } from './modules/vinculos/vinculosRoutes.js';
import { registrarConhecimentoRoutes } from './modules/conhecimento/conhecimentoRoutes.js';
import { registrarLoteRoutes } from './modules/lotes/loteRoutes.js';
import { registrarCategoriaRoutes } from './modules/categorias/categoriaRoutes.js';
import { registrarLocalEstoqueRoutes } from './modules/locaisEstoque/localEstoqueRoutes.js';
import { registrarProdutoRoutes } from './modules/produtos/produtoRoutes.js';
import { registrarLancamentoTarefaRoutes } from './modules/lancamentosTarefa/lancamentoTarefaRoutes.js';
import { registrarEmpresaRoutes } from './modules/empresas/empresaRoutes.js';
import { registrarPermissaoRoutes } from './modules/permissoes/permissaoRoutes.js';
import { registrarFornecedorRoutes } from './modules/fornecedores/fornecedorRoutes.js';
import { registrarParceiroRoutes } from './modules/gestao/parceiroRoutes.js';
import { registrarCentroRoutes } from './modules/gestao/centroRoutes.js';
import { registrarNaturezaFinanceiraRoutes } from './modules/gestao/naturezaFinanceiraRoutes.js';
import { registrarOperacaoFinanceiraRoutes } from './modules/financeiro/operacaoFinanceiraRoutes.js';
import { registrarPatrimonioCatalogoRoutes } from './modules/patrimonio/patrimonioCatalogoRoutes.js';
import { registrarBemPatrimonialRoutes } from './modules/patrimonio/bemPatrimonialRoutes.js';
import { registrarAbastecimentoRoutes } from './modules/patrimonio/abastecimentoRoutes.js';
import { registrarManutencaoRoutes } from './modules/manutencao/manutencaoRoutes.js';
import { registrarCategoriaManejoRoutes } from './modules/categoriasManejo/categoriaManejoRoutes.js';
import { registrarBebedouroRoutes } from './modules/bebedouros/bebedouroRoutes.js';
import { registrarPontoSuplementacaoRoutes } from './modules/pontosSuplementacao/pontoSuplementacaoRoutes.js';
import { registrarEstoqueLoteNotaRoutes } from './modules/estoqueLotesNota/estoqueLoteNotaRoutes.js';
import { registrarMovimentacaoEstoqueRoutes } from './modules/movimentacoesEstoque/movimentacaoEstoqueRoutes.js';
import { registrarDiagnosticoIntegridadeRoutes } from './modules/diagnosticoIntegridade/diagnosticoIntegridadeRoutes.js';
import { registrarPlataformaRoutes } from './plataforma/porta/index.js';
import { registrarStudioRoutes } from './plataforma/porta/studio.js';
import { registrarEstoqueFisicoRoutes } from './modules/estoqueFisico/estoqueFisicoRoutes.js';
import { registrarEstoqueConsultaRoutes } from './modules/estoqueConsulta/estoqueConsultaRoutes.js';
import { registrarEstoqueRecalculoRoutes } from './modules/estoqueRecalculo/estoqueRecalculoRoutes.js';
import { registrarEntradaEstoqueRoutes } from './modules/estoqueEntradas/entradaEstoqueRoutes.js';
import { registrarSaidaEstoqueRoutes } from './modules/estoqueSaidas/saidaEstoqueRoutes.js';
import { registrarAjusteEstoqueRoutes } from './modules/estoqueAjustes/ajusteEstoqueRoutes.js';
import { registrarMovimentacaoMapaRoutes } from './modules/movimentacoesMapa/movimentacaoMapaRoutes.js';
import { registrarRebanhoLedgerRoutes } from './modules/rebanhoLedger/rebanhoLedgerRoutes.js';
import { registrarMovimentacaoPecuariaRoutes } from './modules/movimentacoesPecuaria/movimentacaoPecuariaRoutes.js';
import { registrarSuplementacaoEventoRoutes } from './modules/suplementacaoEventos/suplementacaoEventoRoutes.js';
import { registrarSuplementacaoLoteRoutes } from './modules/suplementacaoLotes/suplementacaoLoteRoutes.js';
import { registrarAplicacaoMedicamentoRoutes } from './modules/aplicacoesMedicamento/aplicacaoMedicamentoRoutes.js';
import { registrarEventoSanitarioRoutes } from './modules/eventosSanitarios/eventoSanitarioRoutes.js';
import { registrarManejoTecnicoRebanhoRoutes } from './modules/manejosTecnicoRebanho/manejoTecnicoRebanhoRoutes.js';
import { registrarBebedouroHistoricoRoutes } from './modules/bebedourosHistorico/bebedouroHistoricoRoutes.js';
import { registrarBebedouroSanidadeRoutes } from './modules/bebedourosSanidade/bebedouroSanidadeRoutes.js';
import { registrarBebedouroAlertaRoutes } from './modules/bebedourosAlertas/bebedouroAlertaRoutes.js';
import { registrarRegistroAnexoRoutes } from './modules/registrosAnexo/registroAnexoRoutes.js';
import { registrarIdGlobalRoutes } from './modules/idGlobal/idGlobalRoutes.js';
import { registrarLinhaDoTempoRoutes } from './modules/auditoria/linhaDoTempoRoutes.js';
import { registrarArquivoUploadRoutes } from './modules/arquivos/arquivoUploadRoutes.js';
import { registrarReferenciasRoutes } from './modules/referencias/referenciasRoutes.js';
import { registrarCatalogoGlobalRoutes } from './modules/catalogoGlobal/catalogoGlobalRoutes.js';
import { registrarErroDoAppRoutes } from './modules/errosDoApp/erroDoAppRoutes.js';
import { registrarAdminMaikeRoutes } from './modules/adminMaike/adminRoutes.js';
import { registrarBloqueioDeRobos, registrarCabecalhosDeSeguranca, registrarLimiteDeTaxa } from './shared/http/segurancaHttp.js';
import { reescreverUrlApiNativa } from '../../config/nativeApiPath.js';

const CAMINHOS_CENSURADOS = [
  'req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]',
  'req.body.senha', 'req.body.nova_senha', 'req.body.senha_atual', 'req.body.password', 'req.body.token',
];
const comRedacao = (logger) =>
  logger === true ? { redact: { paths: CAMINHOS_CENSURADOS, censor: '[oculto]' } } : logger;

/**
 * `aoRegistrarRota` (D-PROD-603): só a descoberta do sistema usa, em processo isolado, para LER o registro de rotas
 * (método, url, schema, ganchos). Não muda nenhuma rota; sem a opção, nada é instalado.
 *
 * `validadoresNaPartida`: compila todos os schemas em `app.ready()`; só o teste que confere os schemas usa.
 *
 * @param {{logger?: boolean|object, limiteDeTaxa?: boolean, limiteDeTaxaGlobal?: number, aoRegistrarRota?: (rota: any) => void, validadoresNaPartida?: boolean}} [opcoes]
 * @returns {Promise<import('fastify').FastifyInstance>}
 */
export const construirApp = async (opcoes = {}) => {
  const app = Fastify({
    // Nada de segredo em log: Authorization, cookies e senha saem censurados
    // mesmo que alguém passe a registrar headers/corpo no futuro.
    logger: comRedacao(opcoes.logger ?? (env.nodeEnv !== 'test')),
    // O `x-request-id` da requisição já é normalizado pelo requestContext; o
    // id interno do Fastify não é usado como correlation id de auditoria.
    disableRequestLogging: env.nodeEnv === 'test',
    // Limite de corpo explícito (1 MiB, o padrão do Fastify); rotas que precisam
    // de mais (upload, importação de áreas, ícones, tarefas) declaram `bodyLimit`.
    bodyLimit: 1024 * 1024,
    // Atrás da Vercel o IP do cliente vem em `x-forwarded-for` (a Vercel o
    // sobrescreve); sem isso o limite de taxa veria só o IP do proxy.
    trustProxy: true,
    // R4: strip de `/api/native` antes do lookup de rota (onRequest é tarde demais).
    rewriteUrl: (req) => reescreverUrlApiNativa(req.url),
    // Cada validador é montado no primeiro uso da rota: a partida fria não espera por todos.
    schemaController: validadoresSobDemanda({ naPartida: opcoes.validadoresNaPartida === true }),
    ajv: {
      customOptions: {
        // O padrão do Fastify é `removeAdditional: true`: com
        // `additionalProperties: false`, o AJV **apaga** o campo desconhecido e
        // deixa a requisição passar. Numa superfície de tenancy isso é a pior
        // combinação possível — um `cliente_id` enviado no corpo sumiria em
        // silêncio, e ninguém saberia que alguém tentou.
        //
        // Com `removeAdditional: false`, campo fora do schema vira 400. O
        // cliente descobre que está errado em vez de achar que funcionou.
        removeAdditional: false,
      },
    },
  });

  app.setErrorHandler(errorHandler);

  if (typeof opcoes.aoRegistrarRota === 'function') {
    const observar = opcoes.aoRegistrarRota;
    app.addHook('onRoute', (rota) => { observar(rota); });
  }

  // Segurança HTTP (antes de CORS e de qualquer rota): cabeçalhos, bloqueio de
  // robôs de IA/scrapers por User-Agent e limite de taxa. Ver `segurancaHttp.js`.
  registrarCabecalhosDeSeguranca(app);
  registrarBloqueioDeRobos(app);
  await registrarLimiteDeTaxa(app, {
    ativo: opcoes.limiteDeTaxa ?? env.nodeEnv !== 'test',
    maxGlobal: opcoes.limiteDeTaxaGlobal,
  });

  // CORS antes de qualquer rota: o preflight precisa ser respondido mesmo em
  // caminho que exige autenticação — `OPTIONS` não carrega `Authorization`, e
  // um preflight barrado pelo `onRequest` faria toda chamada autenticada de
  // outra origin falhar como "erro de rede", sem nenhuma pista do motivo.
  //
  // A allowlist vem de `FRONTEND_ORIGINS`. Vazia = nenhuma origin de navegador
  // autorizada, nunca "todas". Ver `shared/http/corsPolicy.js`.
  await app.register(fastifyCors, opcoesDeCors(env.frontendOrigins));

  if (!env.authSecret) {
    throw new Error('AUTH_SECRET ausente: o backend não emite sessão sem segredo configurado.');
  }

  await app.register(fastifyJwt, { secret: env.authSecret });

  registrarRequestContext(app);

  /**
   * PR145-R4: o tenant vem SÓ do auth_context. Vários services fazem
   * `update({ ...entrada })`; um `cliente_id` no corpo moveria o registro para
   * outro tenant. Barreira única, antes de qualquer rota: corpo com
   * `cliente_id` (no topo ou em item de lista) é recusado com 400
   * REQUEST_VALIDATION_FAILED — o mesmo contrato das rotas com schema fechado.
   *
   * D-PROD-137: também a RELAÇÃO `cliente` (todo model tenant-scoped a tem).
   * `{ cliente: { connect | update } }` era escrita aninhada do Prisma: movia o
   * registro de tenant, desativava a fazenda ou promovia contas. A allowlist de
   * colunas (shared/prisma/colunasGravaveis.js) cobre as demais relações nos
   * services; esta barreira é a defesa em profundidade para a do tenant.
   */
  app.addHook('preValidation', async (request) => {
    const corpo = request.body;
    const itens = Array.isArray(corpo) ? corpo : [corpo];
    for (const item of itens) {
      if (!item || typeof item !== 'object') continue;
      for (const chave of ['cliente_id', 'cliente']) {
        if (Object.prototype.hasOwnProperty.call(item, chave)) {
          throw new AppError('REQUEST_VALIDATION_FAILED', `${chave} não é aceito no corpo; o tenant vem da sessão`, {
            details: { field: chave },
          });
        }
      }
    }
  });

  /**
   * Verifica o token e instala o `auth_context`.
   * Falha vira `TENANT_CONTEXT_REQUIRED` — 401 do contrato.
   *
   * A assinatura não basta (PR145-G4): a conta é relida no banco a cada
   * requisição — existe, está ativa, é do mesmo cliente do token e esse
   * cliente está ativo. Conta ou cliente apagado/desativado perde o acesso na
   * hora, não quando o JWT expira. Uma única consulta (filtro relacional).
   *
   * S04-P1: a mesma consulta exige que as épocas de sessão do token sejam as
   * atuais do cliente e da conta. Suspender, desativar, trocar senha ou papel
   * incrementa a época no banco, e o token anterior nunca mais é aceito, nem
   * depois de reativar. Token sem época (emitido antes do S04-P1) = 401.
   *
   * S04-P2: token com `escopo` (a sessão restrita da troca obrigatória de
   * senha) nunca vale aqui — e nem chega, porque é assinado com outra chave.
   * Conta com a troca ainda pendente também é recusada (NULL = concluída).
   */
  app.decorate('autenticar', async (request) => {
    try {
      await request.jwtVerify();
    } catch (erro) {
      throw tenantContextRequired('sessão ausente ou inválida', { cause: erro });
    }
    if (/** @type {any} */ (request.user)?.escopo !== undefined) {
      throw tenantContextRequired('sessão ausente ou inválida');
    }
    const auth = construirAuthContext(request.user);
    const epocas = lerEpocasDaSessao(/** @type {any} */ (request.user));
    const conta = await getPrismaClient().usuario.findFirst({
      where: {
        id: auth.usuarioId,
        cliente_id: auth.clienteId,
        ativo: true,
        AND: [filtroEpoca(epocas.usuario), filtroSemTrocaPendente()],
        cliente: { ativo: true, ...filtroEpoca(epocas.cliente) },
      },
      select: { id: true },
    });
    if (!conta) throw tenantContextRequired('sessão ausente ou inválida');
    request.contexto.auth = auth;
  });

  // D-PROD-596: o formato de cada rota e o ensaio (sem gravar) do lançamento pelo chat. Antes das rotas.
  registrarEnsaioDeLancamento(app);

  await app.register(registrarHealthRoutes);
  await app.register(registrarAuthRoutes);
  await app.register(registrarSetorRoutes);
  await app.register(registrarAreaPastagemRoutes);
  await app.register(registrarAreaImportacaoRoutes);
  await app.register(registrarMapGeographyRoutes);
  await app.register(registrarUsuarioRoutes);
  await app.register(registrarContaRoutes);
  await app.register(registrarMarcaRoutes);
  await app.register(registrarUnidadeMedidaRoutes);
  await app.register(registrarGrupoAtividadeRoutes);
  await app.register(registrarTipoTarefaRoutes);
  await app.register(registrarTipoAtividadeRoutes);
  await app.register(registrarModeloProcessoRoutes);
  // ATIVIDADES-C — Processo na área (o modelo aplicado no pasto).
  await app.register(registrarProcessoAreaRoutes);
  // D-PROD-188 — Estações da fazenda (tabela CADESTACOES).
  await app.register(registrarEstacaoRoutes);
  // D-PROD-189 — Curvas de Ganho de Peso da fazenda (tabela CADCURVAGANHO).
  await app.register(registrarCurvaGanhoRoutes);
  // D-PROD-203 — Formulações de suplemento da fazenda (tabelas CADFORMULACAO, CADFORMULACAOINGREDIENTE e CADFORMULACAOREGRA).
  await app.register(registrarFormulacaoRoutes);
  // D-PROD-215 — Cadastro de Culturas da fazenda (tabela CADCULTURAS).
  await app.register(registrarCulturaRoutes);
  // D-PROD-205 — Leitura de cocho (escore, estrutura e a sobra; tabela LEITURACOCHO). Não movimenta estoque.
  await app.register(registrarLeituraCochoRoutes);
  // D-PROD-219 — Medição de Forragem do pasto (régua, no olho e amostra de MS; tabela MEDICAOFORRAGEM).
  await app.register(registrarMedicaoForragemRoutes);
  // D-PROD-230 — Assistente só de leitura (perguntas sobre os dados da fazenda; não grava nada).
  await app.register(registrarAssistenteRoutes);
  await app.register(registrarCanalRoutes); // D-PROD-756: o MAK IA pelo WhatsApp; desligado sem MAK_IA_WHATSAPP_MODO
  await app.register(registrarEtiquetaRoutes); // D-PROD-590: o que uma etiqueta QR/NFC abre
  await app.register(registrarLixeiraRoutes); // D-PROD-730: lixeira de 30 dias
  await app.register(registrarVinculosRoutes); // D-PROD-770: o que prende um registro
  await app.register(registrarAutomacaoRoutes); // D-PROD-591: automações e avisos internos do MAK IA
  await app.register(registrarConhecimentoRoutes); // D-PROD-592: base de conhecimento e anotações do MAK IA
  await app.register(registrarLoteRoutes);
  await app.register(registrarCategoriaRoutes);
  await app.register(registrarLocalEstoqueRoutes);
  await app.register(registrarProdutoRoutes);
  await app.register(registrarLancamentoTarefaRoutes);
  await app.register(registrarEmpresaRoutes);
  await app.register(registrarPermissaoRoutes);
  await app.register(registrarFornecedorRoutes);
  // D-PROD-146 — Gestão P1 (cadastros; sem financeiro transacional).
  await app.register(registrarParceiroRoutes);
  await app.register(registrarCentroRoutes);
  await app.register(registrarNaturezaFinanceiraRoutes);
  // D-PROD-155 — Gestão P3-01: Central Única de Lançamentos (gerencial).
  await app.register(registrarOperacaoFinanceiraRoutes);
  // D-PROD-157 / D-PROD-162 — Patrimônio e Frota: famílias e tipos (do tenant,
  // mantidos no cadastro de Bens) e bens da empresa com tanques e os Produtos
  // aceitos por tanque (sem estoque/financeiro; a depreciação é só prévia
  // simulada). O vínculo combustível × produto e o fator kg/L saíram (D-PROD-162).
  await app.register(registrarPatrimonioCatalogoRoutes);
  await app.register(registrarBemPatrimonialRoutes);
  // D-PROD-159 / D-PROD-162 — abastecimentos: baixa EXATA da quantidade digitada,
  // na unidade de estoque do Produto (L ou KG), pelo motor de estoque.
  await app.register(registrarAbastecimentoRoutes);
  // D-PROD-644 — manutenção do bem e plano de preventiva.
  await app.register(registrarManutencaoRoutes);
  await app.register(registrarCategoriaManejoRoutes);
  await app.register(registrarBebedouroRoutes);
  await app.register(registrarPontoSuplementacaoRoutes);
  await app.register(registrarEstoqueLoteNotaRoutes);
  await app.register(registrarMovimentacaoEstoqueRoutes);
  await app.register(registrarEstoqueFisicoRoutes); // D-PROD-161: reconciliação somente leitura
  await app.register(registrarDiagnosticoIntegridadeRoutes); // D-PROD-702: integridade dos dados, somente leitura
  await app.register(registrarPlataformaRoutes); // D-PROD-734: fontes de dados e indicadores, somente leitura
  await app.register(registrarStudioRoutes); // D-PROD-740: definições do MAK Studio; desligado sem MAK_STUDIO_LIGADO_PARA
  await app.register(registrarEstoqueConsultaRoutes); // D-PROD-255: saldo e movimentos (kardex), somente leitura
  await app.register(registrarEstoqueRecalculoRoutes); // D-PROD-273 (fatia 3): prévia da exclusão com recálculo, somente leitura
  await app.register(registrarEntradaEstoqueRoutes); // D-PROD-257: entradas manuais documentadas e saldo de implantação
  await app.register(registrarSaidaEstoqueRoutes); // D-PROD-264: saída manual documentada (custo médio)
  await app.register(registrarAjusteEstoqueRoutes); // D-PROD-272: ajuste de inventário (contagem)
  await app.register(registrarMovimentacaoMapaRoutes);
  await app.register(registrarRebanhoLedgerRoutes);
  await app.register(registrarMovimentacaoPecuariaRoutes);
  await app.register(registrarSuplementacaoEventoRoutes);
  await app.register(registrarSuplementacaoLoteRoutes);
  await app.register(registrarAplicacaoMedicamentoRoutes);
  await app.register(registrarEventoSanitarioRoutes);
  await app.register(registrarManejoTecnicoRebanhoRoutes);
  await app.register(registrarBebedouroHistoricoRoutes);
  await app.register(registrarBebedouroSanidadeRoutes);
  await app.register(registrarBebedouroAlertaRoutes);
  await app.register(registrarRegistroAnexoRoutes);
  await app.register(registrarIdGlobalRoutes); // MAIKE-ID-GLOBAL: leitura do número de cada lançamento
  await app.register(registrarLinhaDoTempoRoutes); // D-PROD-703: o que aconteceu com um registro, somente leitura
  await app.register(registrarArquivoUploadRoutes);
  await app.register(registrarReferenciasRoutes);
  await app.register(registrarCatalogoGlobalRoutes);
  await app.register(registrarErroDoAppRoutes); // D-PROD-690: erro de tela no registro do servidor, sem banco
  await app.register(registrarAdminMaikeRoutes);

  return app;
};
