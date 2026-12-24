/**
 * Utilidades dos testes de backend.
 *
 * Os testes rodam contra um PostgreSQL **real**. Não há mock de Prisma: o que
 * precisa ser provado aqui — isolamento entre tenants, atomicidade da sequência
 * sob concorrência, violação de unique virando código estável — só existe de
 * verdade no banco. Um mock provaria que o mock funciona.
 */

import { randomUUID } from 'node:crypto';

import { construirApp } from '../src/app.js';
import { getPrismaClient, closePrismaClient } from '../src/database/prismaClient.js';
import { gerarSenhaHash } from '../src/modules/auth/authService.js';
import { criarProprietarioInicial } from '../src/modules/adminMaike/adminService.js';
import { zerarLimitadorAdmin } from '../src/modules/adminMaike/adminSessao.js';
import { codigoTotp, passoTotpAtual } from '../src/modules/adminMaike/adminCrypto.js';

/** Ordem de limpeza respeita as foreign keys (tudo é Restrict). */
const ORDEM_DE_LIMPEZA = [
  'itemLixeira', // D-PROD-730 (aponta só para o Cliente)
  'auditoriaCatalogoGlobal',
  // D-PROD-70 — identidade do produto (sem tenant).
  'eventoSegurancaAdminMaike',
  'codigoRecuperacaoAdminMaike',
  'sessaoAdminMaike',
  'adminPrincipalMaike',
  'catalogoRegraMistoCategoria',
  'catalogoRegraMisto',
  'catalogoIcone',
  'catalogoAsset',
  'catalogoCategoriaVisual',
  'catalogoTipoEntidade',
  'operadorProdutoMaike',
  'catalogoMeta',
  // R2E-P1 (D-PROD-107) — ledger do rebanho: partidas → eventos → posições → ativação, antes de Lote/Área/Empresa.
  // Tarefa cita posição do ledger (R2E-R1): sai antes das posições.
  'historicoLancamentoTarefa',
  'lancamentoTarefa',
  'pesoRebanho',
  'partidaRebanho',
  'eventoRebanho',
  'posicaoRebanho',
  'loteOperacional',
  'rebanhoLedgerAtivacao',
  // MAIKE-ID-GLOBAL — o número de cada lançamento (Restrict → Cliente e Usuario).
  'registroGlobal',
  // D-PROD-591: o aviso aponta para a automação (RESTRICT); os dois apontam para o Cliente.
  // D-PROD-731: o que cada pessoa fez com o aviso, as preferências, as rodadas e as propostas.
  'avisoDaPessoa',
  'preferenciaDeAviso',
  'automacaoExecucao',
  'propostaAutomacao',
  'avisoInterno',
  'automacao',
  // D-PROD-733: as linhas apontam para a importação (RESTRICT); os três apontam para o Cliente.
  'importacaoLinha',
  'importacao',
  'modeloDeImportacao',
  'relatorioSalvo',
  // D-PROD-592: base de conhecimento e anotações do MAK IA (apontam só para o Cliente).
  'documentoConhecimento',
  'memoriaAssistente',
  // D-PROD-623: a conversa do MAK IA guardada no servidor (aponta só para o Cliente).
  'conversaAssistente',
  'propostaCanal', 'envioCanal', 'mensagemCanal', 'codigoCanal', 'vinculoCanal',
  'documentoAssistente',
  'tarefaAssistente',
  // D-PROD-741: o registro do módulo criado leva junto índice, efeitos e fotos (CASCADE) e aponta para a definição (RESTRICT).
  // D-PROD-817: os comentários saem com o registro (CASCADE); a visão guardada aponta para a definição (RESTRICT).
  'registroStudio',
  'visaoStudio',
  // D-PROD-740: a versão publicada aponta para a definição (RESTRICT); as duas apontam para o Cliente.
  'definicaoVersao',
  'definicao',
  'auditLog',
  'registroAnexo',
  // P5.5 — documentos JSON tenant-scoped (Restrict → Cliente).
  'bebedouroAlerta',
  'bebedouroSanidade',
  'bebedouroHistorico',
  'aplicacaoMedicamento',
  'eventoSanitario',
  'manejoTecnicoRebanho',
  'suplementacaoLote',
  'suplementacaoEvento',
  'movimentacaoPecuaria',
  'movimentacaoMapa',
  // P4.3 — geografia referencia Cliente com Restrict; limpar antes da raiz.
  'pontoReferencia',
  'linhaGeografica',
  'configuracaoIcone',
  // `areaPastagem` antes de `setor`: a FK composta é Restrict, e apagar setor
  // com área ainda pendurada falha — que é exatamente o que ela existe para
  // fazer (P4.2).
  // ATIVIDADES-E1: a linha de produto do apontamento aponta para o movimento de saída e o de estorno (RESTRICT).
  'apontamentoAtividadeProduto',
  'movimentacaoEstoque',
  'estoqueLoteNota',
  // D-PROD-205 — LEITURACOCHO referencia PontoSuplementacao (CASCADE) e Empresa (Restrict): antes dos dois.
  'leituraCocho',
  // D-PROD-219 — MEDICAOFORRAGEM referencia AreaPastagem, CADCULTURAS e Empresa (FKs compostas, Restrict).
  'medicaoForragem',
  'pontoSuplementacao',
  'bebedouro',
  'fornecedor',
  // D-PROD-203 — as regras e os ingredientes das Formulações referenciam CADCATEGORIA e Produto (Restrict); a
  // formulação referencia Produto e Empresa. Filhas antes da mãe, todas antes da categoria, do produto e da empresa.
  'formulacaoRegraCategoria',
  'formulacaoIngrediente',
  'formulacao',
  'categoriaManejo',
  'permissao',
  // D-PROD-188 — CADESTACOES referencia Empresa (FK composta, Restrict).
  'cadEstacao',
  // D-PROD-189 — CADCURVAGANHO referencia Empresa (FK composta, Restrict).
  'cadCurvaGanho',
  // D-PROD-215 — CADCULTURAS referencia Empresa (FK composta, Restrict).
  'cultura',
  // ATIVIDADES-C: o processo na área aponta para a empresa, a área e o modelo de processo, e as etapas dele para o tipo
  // de atividade (RESTRICT); as etapas saem com o processo (CASCADE), mas saem antes por clareza. Antes de todos eles.
  // ATIVIDADES-D: o apontamento do dia aponta para a etapa e para a empresa (RESTRICT): sai antes das etapas.
  // ATIVIDADES-E1: o produto previsto (do processo e do modelo) aponta para o produto (RESTRICT): sai antes dele.
  'processoAreaEtapaProduto',
  'modeloProcessoEtapaProduto',
  'apontamentoAtividade',
  'processoAreaEtapa',
  'processoArea',
  'empresa',
  // D-PROD-288: as unidades de conversão do produto saem antes dele (FK composta, Restrict).
  'produtoUnidadeConversao',
  // D-PROD-578: o ponto de reposição por depósito aponta para o produto e o local (RESTRICT): sai antes deles.
  'produtoReposicaoLocal',
  'produto',
  'localEstoque',
  'categoria',
  'entradaAnimais',
  'areaPastagem',
  'marca',
  'unidadeMedida',
  // P5.0 — TipoTarefa referencia GrupoAtividade (FK composta, Restrict).
  'tipoTarefa',
  // ATIVIDADES-B: as etapas apontam para o tipo de atividade (RESTRICT); saem antes do modelo e do tipo.
  'modeloProcessoEtapa',
  'modeloProcesso',
  // ATIVIDADES-A: o tipo de tarefa aponta para o tipo de atividade (RESTRICT); os dois moram no grupo.
  'tipoAtividade',
  'grupoAtividade',
  'setor',
  'operacaoIdempotente',
  'entidadeCodigoSequencia',
  'usuario',
  'cliente',
];

export const limparBanco = async () => {
  const prisma = getPrismaClient();
  // etapa 2 (pasto × categoria): as linhas da entrada de animais citam a entrada e a empresa — saem primeiro.
  await prisma.entradaAnimaisLinha.deleteMany({});
  zerarLimitadorAdmin();
  for (let pass = 0; pass < 8; pass += 1) {
    const removidas = await prisma.categoria.deleteMany({
      where: { categoria_pai_id: { not: null } },
    });
    if (removidas.count === 0) break;
  }
  // D-PROD-155: lançamentos financeiros (filhas antes das mães; sem
  // autorreferência). Saem ANTES do bloco de Gestão porque o rateio referencia
  // naturezas e centros, e antes do laço porque referenciam Fornecedor,
  // Produto, LocalEstoque, lote, movimento, Empresa e Usuario (tudo RESTRICT).
  // D-PROD-158: o evento de retificação/exclusão referencia o documento (e o
  // documento novo) e o usuário (RESTRICT): sai antes deles.
  // D-PROD-257: a entrada de estoque referencia produto, local, camada e movimento (RESTRICT): sai antes deles.
  await prisma.entradaEstoqueDespesa.deleteMany({}); // D-PROD-576
  await prisma.entradaEstoqueEvento.deleteMany({});
  await prisma.entradaEstoqueItem.deleteMany({});
  await prisma.entradaEstoque.deleteMany({});
  await prisma.motivoEntradaEstoque.deleteMany({}); // D-PROD-259
  // D-PROD-264: a saída manual referencia motivo, centros, produto, local e movimentos (RESTRICT).
  await prisma.saidaEstoqueEvento.deleteMany({});
  await prisma.saidaEstoqueItem.deleteMany({});
  await prisma.saidaEstoque.deleteMany({});
  await prisma.motivoSaidaEstoque.deleteMany({});
  // D-PROD-272: o ajuste referencia centros, produto, local, camada e movimentos (RESTRICT).
  await prisma.ajusteEstoqueEvento.deleteMany({});
  await prisma.ajusteEstoqueItem.deleteMany({});
  await prisma.ajusteEstoque.deleteMany({});
  await prisma.operacaoFinanceiraEvento.deleteMany({});
  await prisma.liquidacaoFinanceiraEstorno.deleteMany({});
  await prisma.liquidacaoFinanceira.deleteMany({});
  await prisma.tituloFinanceiro.deleteMany({});
  await prisma.operacaoFinanceiraConsumoLote.deleteMany({});
  // D-PROD-156: as linhas do rateio por item referenciam o item, o documento,
  // naturezas e centros (RESTRICT): saem antes dos itens.
  await prisma.operacaoFinanceiraItemRateio.deleteMany({});
  await prisma.operacaoFinanceiraDespesa.deleteMany({}); // D-PROD-672
  await prisma.operacaoFinanceiraItem.deleteMany({});
  await prisma.operacaoFinanceiraRateio.deleteMany({});
  await prisma.operacaoFinanceira.deleteMany({});
  await prisma.perfilFinanceiroEmpresa.deleteMany({});
  // D-PROD-211: o abastecimento e as fatias saem antes de bem, tanque, produto e centro de custo.
  // D-PROD-383: as tabelas de atividades, tipos, serviços e reforma saíram.
  // ATIVIDADES-E2: as máquinas e a mão de obra do apontamento apontam para o bem e o parceiro (RESTRICT): antes deles.
  // Máquinas do serviço: o diário aponta para a máquina do serviço, o movimento, o bem e o parceiro; a máquina do serviço
  // e a conclusão apontam para o apontamento (RESTRICT): filhas antes das mães, todas antes do apontamento.
  // D-PROD-644: a manutenção do bem (itens → manutenção → plano) cita bem, parceiro, máquina do serviço e movimentos.
  // D-PROD-760: o abastecimento cita a máquina do serviço e a atividade: sai antes delas.
  await prisma.abastecimentoBemConsumoLote.deleteMany({});
  await prisma.abastecimentoBem.deleteMany({});
  await prisma.manutencaoBemItem.deleteMany({});
  await prisma.manutencaoBem.deleteMany({});
  await prisma.planoManutencaoBem.deleteMany({});
  await prisma.diarioMaquinaProduto.deleteMany({});
  await prisma.diarioMaquina.deleteMany({});
  await prisma.maquinaServico.deleteMany({});
  await prisma.servicoConcluido.deleteMany({});
  await prisma.apontamentoAtividadeMaquina.deleteMany({});
  await prisma.apontamentoAtividadeMaoObra.deleteMany({});
  // D-PROD-560: o avulso "Sem áreas" aponta para o centro de custo (RESTRICT): o apontamento (e a linha de produto,
  // que aponta para ele) sai antes do bloco de Gestão.
  await prisma.apontamentoAtividadeProduto.deleteMany({});
  await prisma.apontamentoAtividade.deleteMany({});
  // D-PROD-157/161: Patrimônio e Frota simplificado (filhas antes das mães; sem
  // autorreferência). Antes do bloco de Gestão porque o bem referencia o centro
  // de custo, e antes do laço porque referencia Empresa, Fornecedor, Usuario e
  // AreaPastagem (RESTRICT).
  // D-PROD-159/161: fatias → abastecimento (referenciam lote, movimento, bem,
  // tanque, Produto aceito, local e usuário — RESTRICT) → Produto aceito pelo
  // tanque (referencia tanque e Produto) → tanque → bem → tipo → família.
  // (o abastecimento e as fatias já saíram acima — D-PROD-211)
  await prisma.tanqueBemProduto.deleteMany({});
  await prisma.tanqueBem.deleteMany({});
  await prisma.bemPatrimonial.deleteMany({});
  await prisma.tipoPatrimonial.deleteMany({});
  await prisma.familiaPatrimonial.deleteMany({});
  // D-PROD-146: vínculo e árvores dos centros (RESTRICT em tudo): o vínculo sai
  // primeiro e o pai é solto antes de apagar, porque a FK do pai é da mesma tabela.
  await prisma.centroCustoResultado.deleteMany({});
  await prisma.centroCusto.updateMany({ where: { pai_id: { not: null } }, data: { pai_id: null } });
  await prisma.centroResultado.updateMany({ where: { pai_id: { not: null } }, data: { pai_id: null } });
  await prisma.centroCusto.deleteMany({});
  await prisma.centroResultado.deleteMany({});
  await prisma.naturezaFinanceira.updateMany({ where: { pai_id: { not: null } }, data: { pai_id: null } });
  await prisma.naturezaFinanceira.deleteMany({});
  // D-PROD-216 — AreaPastagem aponta para CADCULTURAS (FK composta, Restrict) e a
  // cultura sai antes da área na ordem abaixo: o vínculo é desfeito primeiro.
  await prisma.areaPastagem.updateMany({ where: { cultura_id: { not: null } }, data: { cultura_id: null } });
  // MAIKE-REBANHO-LOTES-01 — EntradaAnimais referencia LoteOperacional (FK composta, Restrict) e sai depois de Empresa.
  await prisma.entradaAnimais.updateMany({ where: { lote_operacional_id: { not: null } }, data: { lote_operacional_id: null } });
  for (const model of ORDEM_DE_LIMPEZA) {
    await prisma[model].deleteMany({});
  }
};

export const encerrar = async () => {
  await closePrismaClient();
};

/**
 * Cria um tenant com um usuário, prontos para autenticar.
 *
 * `papelTenant: 'administrador'` é a fixture DE BANCO do administrador da
 * fazenda (PR145-R4) — o mesmo efeito do script operacional; nenhuma rota HTTP
 * concede esse papel. Padrão: usuário comum.
 * @param {{codigo?: string, login?: string, senha?: string, papelTenant?: 'usuario'|'administrador'}} [opcoes]
 */
export const criarTenant = async (opcoes = {}) => {
  const prisma = getPrismaClient();
  const codigo = opcoes.codigo || `t-${randomUUID().slice(0, 8)}`;
  // Login único global entre ativos (D-PROD-35): default por tenant evita colisão
  // acidental quando o teste não passa `login` explícito.
  const login = opcoes.login ?? `operador-${codigo}`;
  const senha = opcoes.senha || 'senha-de-teste-1';

  const cliente = await prisma.cliente.create({
    data: { codigo, nome: `Tenant ${codigo}` },
  });

  const usuario = await prisma.usuario.create({
    data: {
      cliente_id: cliente.id,
      nome: 'Operador de Teste',
      login,
      senha_hash: await gerarSenhaHash(senha),
      papel_tenant: opcoes.papelTenant ?? 'usuario',
    },
  });

  // Permissões no servidor: a conta padrão dos testes recebe acesso total às
  // TELAS (concessão explícita `is_admin` da linha de Permissão — não é o papel
  // de administrador da fazenda). `semPermissao: true` cria a conta sem linha.
  if (!opcoes.semPermissao) {
    await prisma.permissao.create({ data: { cliente_id: cliente.id, user_email: login, user_nome: 'Operador de Teste', is_admin: true } });
  }

  return { cliente, usuario, credenciais: { login, senha } };
};

/**
 * Cria a Empresa `empresaId` no tenant quando ela ainda não existe (testes antigos usam ids falsos como 'emp-1').
 * D-PROD-195 (a curva de ganho) e D-PROD-411 (a linha da entrada de animais, com FK composta para a Empresa) exigem a
 * fazenda de verdade.
 * @param {any} prisma
 * @param {string} clienteId
 * @param {string} empresaId
 */
export const garantirEmpresaDeTeste = async (prisma, clienteId, empresaId) => {
  const empresa = await prisma.empresa.findUnique({ where: { cliente_id_id: { cliente_id: clienteId, id: empresaId } }, select: { id: true } });
  if (empresa) return;
  const { _max } = await prisma.empresa.aggregate({ where: { cliente_id: clienteId }, _max: { numero_empresa: true } });
  await prisma.empresa.create({
    // Etapa 3C (D-PROD-413): a entrada de animais entra no ledger, que exige o fuso da fazenda.
    data: { id: empresaId, cliente_id: clienteId, numero_empresa: (_max.numero_empresa ?? 0) + 1, apelido: `E-${empresaId}`.slice(0, 40), nome: `Fazenda ${empresaId} ${clienteId}`, fuso_horario: 'America/Sao_Paulo' },
  });
  // Etapa 3C (D-PROD-413): toda fazenda nasce no ledger.
  await ativarEmpresaDeTeste(clienteId, empresaId, { prisma });
};

/**
 * D-PROD-702 (INT-04): o `empresa_id` do corpo tem de ser uma fazenda do cliente. Cria a fazenda do teste e devolve o
 * id: o pedido, ou um só deste cliente quando outro cliente do mesmo teste já ficou com ele (o id é único no banco).
 * @param {any} prisma @param {string} clienteId @param {string} idPreferido @returns {Promise<string>}
 */
export const criarFazendaDeTeste = async (prisma, clienteId, idPreferido) => {
  const dona = await prisma.empresa.findUnique({ where: { id: idPreferido }, select: { cliente_id: true } });
  const id = dona && dona.cliente_id !== clienteId ? `${idPreferido}-${clienteId}` : idPreferido;
  await garantirEmpresaDeTeste(prisma, clienteId, id);
  return id;
};

/**
 * Etapa 3C (D-PROD-413): toda entrada de animais entra no ledger, que exige o pasto (área de entrada) e a data. Cria
 * (uma vez por fazenda) um setor e um pasto de teste (e o fuso, se faltar) e devolve os campos que o corpo da entrada leva.
 * @param {any} prisma @param {string} clienteId @param {string} empresaId @param {{ data?: string }} [opcoes]
 * @returns {Promise<{ setor_id: string, area_destino_id: string, data_entrada: string }>}
 */
export const pastoDeTeste = async (prisma, clienteId, empresaId, { data = '2026-10-01' } = {}) => {
  // A entrada no ledger exige o fuso da fazenda (D-PROD-122): a fazenda de teste sem fuso ganha o de São Paulo.
  await prisma.empresa.updateMany({ where: { cliente_id: clienteId, id: empresaId, fuso_horario: null }, data: { fuso_horario: 'America/Sao_Paulo' } });
  let area = await prisma.areaPastagem.findFirst({ where: { cliente_id: clienteId, empresa_id: empresaId, numero_area: 'PT-1' }, select: { id: true, setor_id: true } });
  if (!area) {
    const setor = await prisma.setor.create({ data: { cliente_id: clienteId, empresa_id: empresaId, numero_setor: 'ST-1', nome: 'SETOR DE TESTE' } });
    area = await prisma.areaPastagem.create({
      data: { cliente_id: clienteId, empresa_id: empresaId, setor_id: setor.id, setor_nome: setor.nome, numero_area: 'PT-1', nome: 'PASTO DE TESTE', tamanho_hectares: 10 },
      select: { id: true, setor_id: true },
    });
  }
  return { setor_id: area.setor_id, area_destino_id: area.id, data_entrada: data };
};

/**
 * Etapa 3C (D-PROD-413): a rota `POST /rebanho/ativacao` saiu — toda fazenda nasce no ledger (a do teste, pela
 * `criarEmpresaNoLedger` ou pela API). No lugar da chamada antiga, garante a ativação (idempotente) e devolve a mesma
 * forma de resposta 201 que os testes liam.
 * @param {{ empresa_id: string }} corpo o corpo que ia para a rota (só a empresa importa)
 */
export const ativacaoJaFeita = async (corpo) => {
  const prisma = getPrismaClient();
  const empresa = await prisma.empresa.findFirst({ where: { id: corpo.empresa_id }, select: { id: true, cliente_id: true } });
  const ativacao = empresa ? await ativarEmpresaDeTeste(empresa.cliente_id, empresa.id) : null;
  const body = { empresa_id: corpo.empresa_id, modo: 'entradas', modelo: 'pasto_categoria', data_corte: ativacao ? ativacao.data_corte.toISOString().slice(0, 10) : null, posicoes: 0, total_cabecas: 0, eventos: [] };
  return { statusCode: empresa ? 201 : 404, body: JSON.stringify(body), json: () => body };
};

/**
 * Etapa 3C (D-PROD-413): cria a Empresa DIRETO no banco e grava a ativação do ledger junto — como a criação pela API
 * (`POST /empresas`, `ativarEmpresaNova`). Mesmo argumento do `prisma.empresa.create`; devolve o mesmo registro.
 * @param {any} prisma cliente Prisma (ou a transação) @param {any} args
 */
export const criarEmpresaNoLedger = async (prisma, args) => {
  const select = args?.select;
  const empresa = await prisma.empresa.create(select ? { ...args, select: { ...select, id: true, cliente_id: true } } : args);
  await ativarEmpresaDeTeste(empresa.cliente_id ?? args?.data?.cliente_id, empresa.id, { prisma });
  if (select) {
    const saida = { ...empresa };
    if (!select.id) delete saida.id;
    if (!select.cliente_id) delete saida.cliente_id;
    return saida;
  }
  return empresa;
};

/**
 * Etapa 3C (D-PROD-413): toda fazenda nasce no ledger — a criação pela API (`POST /empresas`) já grava a ativação
 * (`ativarEmpresaNova`). A fazenda criada DIRETO no banco pelo teste ganha a mesma ativação aqui (modelo pasto ×
 * categoria, modo `entradas`), idempotente. `dataCorte` = o início informativo (padrão 2026-01-01, antes das fixtures).
 * @param {string} clienteId @param {string} empresaId @param {{ dataCorte?: string, prisma?: any }} [opcoes]
 */
export const ativarEmpresaDeTeste = async (clienteId, empresaId, { dataCorte = '2026-01-01', prisma = getPrismaClient() } = {}) => {
  const existente = await prisma.rebanhoLedgerAtivacao.findFirst({ where: { cliente_id: clienteId, empresa_id: empresaId } });
  if (existente) return existente;
  return prisma.rebanhoLedgerAtivacao.create({
    data: { cliente_id: clienteId, empresa_id: empresaId, data_corte: new Date(`${dataCorte}T00:00:00.000Z`), modo: 'entradas', modelo: 'pasto_categoria', modelo_ativado_em: new Date() },
  });
};

/**
 * D-PROD-195 — toda Categoria de Manejo exige uma Curva de Ganho da MESMA
 * fazenda (FK composta para CADCURVAGANHO, que por sua vez exige a Empresa).
 * Cria a Empresa quando `empresaId` ainda não existe no tenant (testes antigos
 * usam ids falsos como 'emp-1') e a curva, com os 12 GMD.
 * @param {import('@prisma/client').PrismaClient | import('@prisma/client').Prisma.TransactionClient} prisma
 * @param {{ clienteId: string, empresaId: string, nome?: string, ativo?: boolean, gmd?: string }} opcoes
 * @returns {Promise<{ id: string, empresa_id: string, nome: string, ativo: boolean }>}
 */
export const criarCurvaGanhoDeTeste = async (prisma, { clienteId, empresaId, nome, ativo = true, gmd = '0.500' }) => {
  await garantirEmpresaDeTeste(prisma, clienteId, empresaId);
  const meses = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  return prisma.cadCurvaGanho.create({
    data: {
      cliente_id: clienteId,
      empresa_id: empresaId,
      nome: nome ?? `CURVA ${randomUUID().slice(0, 8).toUpperCase()}`,
      ativo,
      ...Object.fromEntries(meses.map((m) => [`gmd_${m}`, gmd])),
    },
    select: { id: true, empresa_id: true, nome: true, ativo: true },
  });
};

/** Monta o app sem abrir porta. */
export const criarApp = async () => construirApp({ logger: false });

/**
 * Autentica e devolve o token.
 * @param {import('fastify').FastifyInstance} app
 * @param {{login: string, senha: string}} credenciais
 */
export const autenticarNoApp = async (app, credenciais) => {
  const resposta = await app.inject({
    method: 'POST',
    url: '/auth/login',
    payload: credenciais,
  });
  return { resposta, corpo: resposta.json() };
};

// ─── MAIKE Admin (D-PROD-70) ───────────────────────────────────────────────

/** Origin do app admin aceita fora de produção (ver `originsAdminPermitidas`). */
export const ORIGEM_ADMIN = 'http://localhost:5174';

/** @param {import('light-my-request').Response} resposta @returns {string|null} `nome=valor` do cookie admin */
export const cookieAdminDe = (resposta) => {
  const bruto = resposta.headers['set-cookie'];
  const lista = Array.isArray(bruto) ? bruto : bruto ? [String(bruto)] : [];
  const c = lista.find((x) => x.startsWith('maike_admin='));
  return c ? c.split(';')[0] : null;
};

/**
 * Cria o proprietário, faz login, inscreve o TOTP e devolve uma sessão
 * VERIFICADA pronta para as rotas admin. `proximoCodigo()` gera um TOTP ainda
 * não usado (passo seguinte), para reautenticações.
 *
 * @param {import('fastify').FastifyInstance} app
 * @param {{ login?: string, senha?: string }} [opcoes]
 */
export const criarAdminComSessao = async (app, opcoes = {}) => {
  const login = opcoes.login ?? 'dono.maike';
  const senha = opcoes.senha ?? 'senha-forte-do-dono-1';
  const admin = await criarProprietarioInicial({ login, senha });
  const base = { origin: ORIGEM_ADMIN };
  const r1 = await app.inject({ method: 'POST', url: '/admin-maike/auth/login', headers: base, payload: { login, senha } });
  if (r1.statusCode !== 200) throw new Error(`login admin falhou: ${r1.statusCode} ${r1.body}`);
  const pre = { ...base, cookie: cookieAdminDe(r1), 'x-maike-admin-csrf': r1.json().csrf_token };
  const insc = await app.inject({ method: 'POST', url: '/admin-maike/mfa/inscricao', headers: pre, payload: {} });
  const segredo = insc.json().segredo;
  let passo = passoTotpAtual();
  const r2 = await app.inject({
    method: 'POST',
    url: '/admin-maike/mfa/confirmar',
    headers: pre,
    payload: { codigo: codigoTotp(segredo, passo) },
  });
  if (r2.statusCode !== 200) throw new Error(`MFA admin falhou: ${r2.statusCode} ${r2.body}`);
  const headers = { ...base, cookie: cookieAdminDe(r2), 'x-maike-admin-csrf': r2.json().csrf_token };
  // Simula "próxima janela de 30 s": libera o passo atual e devolve o código dele.
  const proximoCodigo = async () => {
    passo = passoTotpAtual();
    await getPrismaClient().adminPrincipalMaike.update({
      where: { id: admin.id },
      data: { mfa_ultimo_passo: passo - 2 },
    });
    return codigoTotp(segredo, passo);
  };
  return { admin, login, senha, segredo, headers, codigosRecuperacao: r2.json().codigos_recuperacao, proximoCodigo };
};

// Etapa 3C (D-PROD-413): as fixtures do DADO LEGADO anterior ao ledger (transferência com derivado, movimento legado
// certificado, baixa legada) saíram — escreviam o saldo no cabeçalho da entrada, que não existe mais.

/**
 * Etapa 3B-1 (D-PROD-410): o rebanho é só o modelo pasto × categoria — a posição é o GRUPO e a entrada vive em cada
 * partida (`origem_id`). O grupo que recebeu cabeças da entrada `loteId` (a primeira partida dela; opcionalmente numa
 * área), no lugar da antiga busca por `PosicaoRebanho.lote_entrada_id`.
 * @param {string} clienteId @param {string} loteId @param {string|null} [areaId]
 */
export const posicaoDaEntrada = async (clienteId, loteId, areaId = null) => {
  const [partida] = await getPrismaClient().partidaRebanho.findMany({
    where: { cliente_id: clienteId, origem_id: loteId, delta: { gt: 0 }, ...(areaId ? { posicao: { area_id: areaId } } : {}) },
    include: { posicao: true },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    take: 1,
  });
  return partida?.posicao ?? null;
};

/** Item de `GET /rebanho/posicoes` (grupo) com cabeças da entrada `loteId` (`origens[]`). */
export const temOrigem = (item, loteId) => (Array.isArray(item?.origens) ? item.origens : []).some((o) => o.origem_id === loteId);
