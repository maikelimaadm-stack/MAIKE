/**
 * Autorização por TELA/AÇÃO e por ação do MAPA GERAL — fonte única no servidor.
 *
 * Antes, a tela de Permissões gravava `Permissao` (módulos, telas × ações,
 * permissões do Mapa Geral), mas NENHUMA rota de negócio a consultava: o
 * bloqueio era só visual no navegador. Uma requisição direta fazia tudo.
 *
 * Regras (fail-closed):
 *  - administrador da fazenda (`Usuario.papel_tenant = 'administrador'`, ativo,
 *    relido do banco a cada chamada) → tudo;
 *  - conta inativa ou inexistente → nada;
 *  - linha `Permissao` do PRÓPRIO login no MESMO tenant (vínculo canônico
 *    `cliente_id + user_email = login`; nada vem do corpo) com `is_admin = true`
 *    → todas as telas e ações (concessão EXPLÍCITA "acesso total a módulos,
 *    telas, ações e menu mobile" feita pelo administrador; NÃO dá autoridade de
 *    administrador da fazenda — as telas só-admin seguem exigindo o papel);
 *  - senão: módulo concedido E linha da tela presente com `visualizar = true` E
 *    a ação = true. Sem linha, sem módulo, sem tela ou ação ausente → NEGADO;
 *  - ação do Mapa Geral: tela `pec-mapa-geral` visível E a chave do mapa:
 *      · ação GRAVADORA (`ACOES_GRAVADORAS_MAPA`): só `=== true` (R2 — ausente,
 *        objeto do mapa ausente ou valor não booleano → NEGADO; registro
 *        parcial legado não ganha ação por padrão);
 *      · visualização: ausente = ligada (só exibição; a tela já é explícita).
 *    Mesma regra no navegador (`src/lib/mapaGeralPermissions.js`).
 *
 * Negação: 403 `ACAO_NAO_PERMITIDA`, antes de qualquer escrita (preHandler).
 */

import { getPrismaClient } from '../../database/prismaClient.js';
import { AppError } from '../errors/AppError.js';
import { igualSemCaixa } from '../prisma/textoIgual.js';
import { exigirAuthContext } from './authContext.js';
import { atorDoTenant, ehAdminTenantAtivo, tenantAdminRequired } from './exigirAdminTenant.js';

/** Telas do `menuConfig` (ids estáveis, os mesmos gravados em `permissoes_telas`). */
export const TELAS = Object.freeze({
  MAPA_GERAL: Object.freeze({ modulo: 'mapa', tela: 'pec-mapa-geral' }),
  MAPA_CADASTRO: Object.freeze({ modulo: 'mapa', tela: 'pec-mapa-cadastro' }),
  LOTES: Object.freeze({ modulo: 'manejo', tela: 'pec-lotes' }),
  SETORES: Object.freeze({ modulo: 'manejo', tela: 'pec-setores' }),
  CATEGORIAS_MANEJO: Object.freeze({ modulo: 'manejo', tela: 'pec-categorias-manejo' }),
  BEBEDOUROS: Object.freeze({ modulo: 'manejo', tela: 'pec-bebedouros' }),
  // D-PROD-188 — mesmo id do item de menu `pec-estacoes`. Sem concessão
  // automática: tela nova não herda permissão de outra.
  ESTACOES: Object.freeze({ modulo: 'manejo', tela: 'pec-estacoes' }),
  // D-PROD-189 — mesmo id do item de menu `pec-curvas-ganho`. Sem concessão automática.
  CURVAS_GANHO: Object.freeze({ modulo: 'manejo', tela: 'pec-curvas-ganho' }),
  // D-PROD-203 — mesmo id do item de menu `pec-formulacoes`. Sem concessão automática.
  FORMULACOES: Object.freeze({ modulo: 'manejo', tela: 'pec-formulacoes' }),
  // D-PROD-215 — mesmo id do item de menu `pec-culturas`. Sem concessão automática.
  CULTURAS: Object.freeze({ modulo: 'manejo', tela: 'pec-culturas' }),
  PRODUTOS: Object.freeze({ modulo: 'suporte-mapa', tela: 'sup-produtos' }),
  CATEGORIAS: Object.freeze({ modulo: 'suporte-mapa', tela: 'sup-categorias' }),
  MARCAS: Object.freeze({ modulo: 'suporte-mapa', tela: 'sup-marcas' }),
  UNIDADES: Object.freeze({ modulo: 'suporte-mapa', tela: 'sup-unidades' }),
  LOCAIS: Object.freeze({ modulo: 'suporte-mapa', tela: 'sup-locais' }),
  TIPOS_TAREFA: Object.freeze({ modulo: 'suporte-mapa', tela: 'sup-tipos-tarefa' }),
  // ATIVIDADES-A — id NOVO de propósito (o antigo `sup-tipos-atividade` saiu na D-PROD-383 e as permissões
  // gravadas com ele continuam inertes). Sem concessão automática: tela nova não herda permissão de outra.
  TIPOS_ATIVIDADE: Object.freeze({ modulo: 'suporte-mapa', tela: 'sup-tipos-de-atividade' }),
  // ATIVIDADES-B — mesmo id do item de menu `sup-modelos-de-processo`. Sem concessão automática.
  MODELOS_PROCESSO: Object.freeze({ modulo: 'suporte-mapa', tela: 'sup-modelos-de-processo' }),
  // ATIVIDADES-C — mesmo id do item de menu `pec-processos` (Manejo). Sem concessão automática.
  PROCESSOS_AREA: Object.freeze({ modulo: 'manejo', tela: 'pec-processos' }),
  // ATIVIDADES-G1 — mesmo id do item de menu `pec-lancar-atividade` (Manejo): Lançar atividade (do planejamento e avulsa)
  // e o histórico de lançamentos. Sem concessão automática; o administrador da fazenda tem tudo (acessoTotal).
  LANCAR_ATIVIDADE: Object.freeze({ modulo: 'manejo', tela: 'pec-lancar-atividade' }),
  // D-PROD-383: os tipos de atividade, as atividades e os serviços saíram; o grupo ficou só para as tarefas.
  GRUPOS_ATIVIDADE: Object.freeze({ modulo: 'suporte-mapa', tela: 'sup-grupos-atividades' }),
  EMPRESA: Object.freeze({ modulo: 'administracao', tela: 'adm-empresa' }),
  // D-PROD-595 — chat do MAK IA: permissão sem tela no menu (módulo `mak-ia`, linha `mak-ia-chat` em
  // `permissoes_telas`, só `visualizar` = usar o chat). Sem concessão automática: só o administrador real e
  // `is_admin` usam até o administrador liberar o perfil. Mesmo id no navegador (`PERMISSAO_CHAT_MAK_IA`).
  MAK_IA_CHAT: Object.freeze({ modulo: 'mak-ia', tela: 'mak-ia-chat' }),
  // D-PROD-146 — Gestão Rural (cadastros; sem financeiro transacional). Nenhuma
  // concessão automática: sem linha de Permissão, só admin real e is_admin.
  PARCEIROS: Object.freeze({ modulo: 'gestao-rural', tela: 'ges-parceiros' }),
  CENTROS_CUSTO: Object.freeze({ modulo: 'gestao-rural', tela: 'ges-centros-custo' }),
  CENTROS_RESULTADO: Object.freeze({ modulo: 'gestao-rural', tela: 'ges-centros-resultado' }),
  // D-PROD-153 — Gestão P2.
  NATUREZAS_FINANCEIRAS: Object.freeze({ modulo: 'gestao-rural', tela: 'ges-naturezas-financeiras' }),
  // D-PROD-155 — Gestão P3-01: Central Única de Lançamentos (gerencial).
  LANCAMENTOS_FINANCEIROS: Object.freeze({ modulo: 'gestao-rural', tela: 'ges-lancamentos-financeiros' }),
  // D-PROD-157 — Patrimônio e Frota P1-01 (cadastros de inventário). Módulo
  // próprio de menu; sem concessão automática a perfis antigos. D-PROD-162:
  // famílias e tipos vivem DENTRO do cadastro de Bens; as telas
  // `pat-familias-patrimoniais`, `pat-tipos-patrimoniais`, `pat-perfis-medicao`
  // e `pat-combustiveis` saíram (linhas antigas em `permissoes_telas` ficam
  // inertes: nenhuma guarda as pede).
  PATRIMONIO_BENS: Object.freeze({ modulo: 'patrimonio', tela: 'pat-bens-patrimoniais' }),
  // D-PROD-159 — Patrimônio P1-02: abastecimentos e consumo (baixa física de estoque). Sem concessão automática.
  PATRIMONIO_ABASTECIMENTOS: Object.freeze({ modulo: 'patrimonio', tela: 'pat-abastecimentos' }),
  // D-PROD-255 — Estoque (Saldo e Movimentos, SOMENTE CONSULTA): mesmo id do item de menu `sup-estoque`,
  // no grupo `suporte-mapa`, logo abaixo de Locais de Estoque. `visualizar` abre a consulta. A permissão
  // FUTURA de entrada e de ajuste de inventário é separada: ação EXTRA desta mesma linha (`entrada`, `ajuste`),
  // ainda NÃO criada (nada a escrever hoje; ficaria um interruptor sem efeito na tela Permissões). Sem
  // concessão automática a perfis antigos.
  ESTOQUE: Object.freeze({ modulo: 'suporte-mapa', tela: 'sup-estoque' }),
  // D-PROD-392 — gestão de tarefas: a mesma tela que o Mapa Geral já usa para abrir o painel de tarefas
  // (`gestao-tarefas`/`gt-lancamentos`). "editar" = gerencia as tarefas; "novo" = cria; "excluir" = exclui de vez.
  // A regra de cada operação fica em lancamentosTarefa/tarefaPermissoes.js.
  GESTAO_TAREFAS: Object.freeze({ modulo: 'gestao-tarefas', tela: 'gt-lancamentos' }),
  // D-PROD-740 — quem monta módulos no MAK Studio: `visualizar`, `configurar` (rascunho) e `publicar`. Cada módulo criado
  // tem a própria linha, `studio:<id>`, no mesmo módulo de menu. Sem concessão automática.
  MAK_STUDIO: Object.freeze({ modulo: 'mak-studio', tela: 'mak-studio' }),
});

export const ACOES = Object.freeze(['visualizar', 'novo', 'salvar', 'editar', 'excluir', 'importar', 'exportar']);

/**
 * D-PROD-155 — ações EXTRAS da tela `ges-lancamentos-financeiros` (gravadas na
 * própria linha da tela em `permissoes_telas`; ausente/não booleano = negado).
 * Mesma lista no navegador (teste de paridade front↔back).
 */
export const ACOES_LANCAMENTOS_FINANCEIROS = Object.freeze(['confirmar', 'liquidar', 'estornar_liquidacao', 'cancelar']);

/**
 * D-PROD-157 / D-PROD-162 — ação EXTRA das duas telas do Patrimônio (Bens e
 * Abastecimentos): inativar ou reativar o registro (PATCH com `ativo`; em Bens
 * vale também para famílias e tipos). Gravada na própria linha da tela em
 * `permissoes_telas`; ausente/não booleano = negado. Mesma lista no navegador
 * (`EXTRA_ACTION_KEYS_BY_PAGE`, teste de paridade front↔back).
 */
export const ACOES_PATRIMONIO_EXTRAS = Object.freeze(['inativar']);

/**
 * D-PROD-159 / D-PROD-162 — ação EXTRA da tela `pat-abastecimentos`:
 * cancelar/estornar o abastecimento confirmado. Separada de
 * ACOES_PATRIMONIO_EXTRAS. O fator kg/L saiu (D-PROD-162): `configurar_conversao`
 * gravado numa linha antiga fica inerte. Ausente/não booleano = negado. Mesma
 * lista no navegador (teste de paridade).
 */
export const ACOES_ABASTECIMENTO_EXTRAS = Object.freeze(['cancelar']);

/**
 * D-PROD-257 — ação EXTRA da tela `sup-estoque` (Estoque → Entradas): `entrada` = criar entrada manual e
 * saldo de implantação, editar a observação e excluir a entrada (todo efeito de estoque passa pelo motor).
 * Gravada na própria linha da tela em `permissoes_telas`; ausente/não booleano = negado; nenhum perfil a
 * recebe por padrão; administrador real e `is_admin` têm tudo. `ajuste` (inventário) continua RESERVADA e
 * NÃO existe. `visualizar` só vê a lista e o detalhe. Mesma lista no navegador (`EXTRA_ACTION_KEYS_BY_PAGE`).
 * D-PROD-264 — `saida` = lançar saída manual (custo médio, pelo motor), editar a observação, excluir (estorno
 * só sem movimento depois) e manter os motivos de saída. Também nasce desligada.
 * D-PROD-272 — `ajuste` = ajuste de inventário (contagem: sobra a custo médio, falta), editar a observação e
 * excluir (só sem movimento depois). Também nasce desligada.
 */
export const ACOES_ESTOQUE_EXTRAS = Object.freeze(['entrada', 'saida', 'ajuste']);

/**
 * ATIVIDADES-F1 — ação EXTRA da tela `pec-processos` (Processos): `ver_custo` = ver os valores em R$ (custo do
 * processo, da etapa, do lançamento e de cada linha; o valor da saída do produto). Sem ela, a tela mostra as
 * quantidades e o servidor não manda nenhum valor. Nasce desligada; administrador real e `is_admin` têm tudo.
 * Mesma lista no navegador (`EXTRA_ACTION_KEYS_BY_PAGE`).
 */
export const ACOES_PROCESSOS_EXTRAS = Object.freeze(['ver_custo']);

/** D-PROD-740 — ações EXTRAS da tela `mak-studio`: mexer no rascunho e publicar. Nascem desligadas. */
export const ACOES_STUDIO_EXTRAS = Object.freeze(['configurar', 'publicar']);

/**
 * Ação do Mapa Geral exigida por um TIPO de movimentação/manejo. Tipo
 * desconhecido → null (o chamador decide; os guardas abaixo negam).
 * @param {unknown} tipo
 * @returns {string|null}
 */
export const chaveMapaDoTipo = (tipo) => {
  const t = String(tipo ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
  if (t === 'transferencia de area' || t === 'transferencia') return 'mover_lotes';
  if (t === 'morte') return 'registrar_morte';
  if (t === 'abate') return 'registrar_abate';
  if (t === 'nascimento') return 'registrar_nascimento';
  if (t === 'pesagem') return 'pesar_lotes';
  if (t === 'mudanca de categoria') return 'mudar_categoria_lotes';
  if (t === 'renomear lote' || t === 'renomeacao de lote' || t === 'alteracao de lote' || t === 'atribuicao de lote') return 'renomear_lotes';
  if (t === 'juncao de lotes' || t === 'juncao') return 'juntar_lotes';
  return null;
};

/**
 * Chaves do Mapa Geral que GRAVAM (manejo, suplementação, depósitos). Mesma
 * lista de `MAPA_GERAL_ACOES_GRAVADORAS` no navegador (teste de paridade).
 */
export const ACOES_GRAVADORAS_MAPA = Object.freeze([
  'mover_lotes', 'pesar_lotes', 'mudar_categoria_lotes', 'registrar_nascimento', 'registrar_morte',
  'registrar_abate', 'renomear_lotes', 'juntar_lotes', 'lancar_suplementacao', 'movimentar_depositos',
  // D-PROD-219 — Medição de Forragem do pasto.
  'medir_forragem',
  // D-PROD-266 — excluir (definitivo, D-PROD-110) movimentação do lote. Nasce desligada.
  'excluir_movimentacoes_lote',
  // D-PROD-268 — cancelar lançamento de cocho e transferência entre depósitos. Nasce desligada.
  'cancelar_lancamentos_estoque',
]);

/**
 * D-PROD-266 — chave do Mapa Geral que libera a exclusão definitiva de
 * movimentação do lote (`POST /movimentacoes-mapa/:id/exclusao` e o ensaio
 * `GET .../elegibilidade-exclusao`). Gravadora: operador só com `=== true`.
 */
export const CHAVE_EXCLUIR_MOVIMENTACOES_LOTE = 'excluir_movimentacoes_lote';

const semAcento = (v) => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();

/**
 * R2 — `POST /movimentacoes-mapa` genérico: allowlist tipada. Devolve a chave
 * do mapa exigida, ou `null` = "sem contrato" (só o administrador real).
 *  - registro informativo do Renomear Lote (tipo 'Entrada' ou 'Renomear Lote'
 *    + motivo 'Renomear Lote') → `renomear_lotes`;
 *  - tipo conhecido (por qualquer grafia normalizada) → a chave do tipo;
 *  - qualquer outro tipo/alias → null.
 * @param {Record<string, unknown>|undefined|null} corpo
 */
export const chaveMapaDoGenerico = (corpo) => {
  const tipo = semAcento(corpo?.tipo);
  const motivo = semAcento(corpo?.motivo);
  if (motivo === 'renomear lote' && (tipo === 'entrada' || tipo === 'renomear lote')) return 'renomear_lotes';
  if (motivo && motivo !== tipo) return null;
  return chaveMapaDoTipo(corpo?.tipo);
};

/** @param {Record<string, unknown>} details */
export const acaoNaoPermitida = (details) =>
  new AppError('ACAO_NAO_PERMITIDA', 'você não tem permissão para esta ação', { details });

const lista = (v) => (Array.isArray(v) ? v : []);

/**
 * Quem pede e o que tem, relido do banco (nunca do token, corpo ou navegador).
 * @param {{auth: import('./authContext.js').AuthContext}} contexto
 * @param {import('@prisma/client').Prisma.TransactionClient} [tx]
 * @returns {Promise<{ usuarioId?: string, ativo: boolean, adminReal: boolean, registro: any|null }>}
 */
export const carregarAutorizacao = async (contexto, tx) => {
  const auth = exigirAuthContext(contexto?.auth);
  const ator = await atorDoTenant(contexto, tx);
  if (!ator?.ativo) return { ativo: false, adminReal: false, registro: null };
  const usuarioId = auth.usuarioId;
  if (ehAdminTenantAtivo(ator)) return { usuarioId, ativo: true, adminReal: true, registro: null };
  const cliente = tx ?? getPrismaClient();
  const exata = await cliente.permissao.findUnique({
    where: { cliente_id_user_email: { cliente_id: auth.clienteId, user_email: auth.login } },
  });
  // D-PROD-567: linha antiga gravada com outra caixa ou espaços (antes da normalização na entrada) ainda vale.
  const registro =
    exata ??
    (await cliente.permissao.findFirst({
      where: { cliente_id: auth.clienteId, user_email: igualSemCaixa(String(auth.login ?? '').trim()) },
      orderBy: { id: 'asc' },
    }));
  return { usuarioId, ativo: true, adminReal: false, registro };
};

/** Avaliação pura (testável sem banco). */
export const telaPermite = (aut, { modulo, tela }, acao) => {
  if (!aut?.ativo) return false;
  if (aut.adminReal) return true;
  const r = aut.registro;
  if (!r) return false;
  if (r.is_admin === true) return true;
  if (!lista(r.modulos_permitidos).includes(modulo)) return false;
  const linha = lista(r.permissoes_telas).find((t) => t && t.tela_id === tela);
  if (!linha || linha.visualizar !== true) return false;
  return acao === 'visualizar' ? true : linha[acao] === true;
};

/** Ação do Mapa Geral (chave de `mapa_geral_permissoes`). */
export const mapaPermite = (aut, chave) => {
  if (!telaPermite(aut, TELAS.MAPA_GERAL, 'visualizar')) return false;
  if (aut.adminReal || aut.registro?.is_admin === true) return true;
  const mapa = aut.registro?.mapa_geral_permissoes;
  const valor = mapa && typeof mapa === 'object' && !Array.isArray(mapa) ? mapa[chave] : undefined;
  if (ACOES_GRAVADORAS_MAPA.includes(chave)) return valor === true;
  return valor !== false;
};

/**
 * D-PROD-266 — pode excluir movimentação do lote: administrador real, concessão
 * `is_admin` ou a chave do mapa `excluir_movimentacoes_lote` (com a tela do Mapa
 * Geral visível). Avaliação pura sobre `carregarAutorizacao`.
 */
export const podeExcluirMovimentacaoLote = (aut) => acessoTotal(aut) || mapaPermite(aut, CHAVE_EXCLUIR_MOVIMENTACOES_LOTE);

/**
 * D-PROD-266 — a mesma regra DENTRO da transação da exclusão (a revogação
 * concorrente vale): nega com 403 `ACAO_NAO_PERMITIDA`.
 * @param {{auth: import('./authContext.js').AuthContext}} contexto
 * @param {import('@prisma/client').Prisma.TransactionClient} [tx]
 */
export const exigirExclusaoMovimentacaoLote = async (contexto, tx) => {
  const aut = await carregarAutorizacao(contexto, tx);
  if (!podeExcluirMovimentacaoLote(aut)) {
    throw acaoNaoPermitida({ tela: TELAS.MAPA_GERAL.tela, mapa: CHAVE_EXCLUIR_MOVIMENTACOES_LOTE });
  }
  return aut;
};

/** D-PROD-268 — chave do mapa que libera cancelar lançamento de cocho e transferência de depósito. */
export const CHAVE_CANCELAR_LANCAMENTOS_ESTOQUE = 'cancelar_lancamentos_estoque';

/**
 * D-PROD-268 — pode cancelar lançamento de cocho / transferência entre depósitos:
 * administrador real, `is_admin` ou a chave `cancelar_lancamentos_estoque`.
 */
export const podeCancelarLancamentosEstoque = (aut) => acessoTotal(aut) || mapaPermite(aut, CHAVE_CANCELAR_LANCAMENTOS_ESTOQUE);

/**
 * D-PROD-268 — a mesma regra DENTRO da transação do cancelamento (revogação
 * concorrente vale): nega com 403 `ACAO_NAO_PERMITIDA`.
 * @param {{auth: import('./authContext.js').AuthContext}} contexto
 * @param {import('@prisma/client').Prisma.TransactionClient} [tx]
 */
export const exigirCancelamentoLancamentosEstoque = async (contexto, tx) => {
  const aut = await carregarAutorizacao(contexto, tx);
  if (!podeCancelarLancamentosEstoque(aut)) {
    throw acaoNaoPermitida({ tela: TELAS.MAPA_GERAL.tela, mapa: CHAVE_CANCELAR_LANCAMENTOS_ESTOQUE });
  }
  return aut;
};

/**
 * D-PROD-604 — guardas que se descrevem. Cada fábrica abaixo registra, ao lado da função que devolve, o que ela
 * exige (tela e ação, chave do mapa, administrador). Só descrição: quem decide continua sendo a função. A descoberta
 * do sistema e o conhecimento do produto leem daqui a permissão de rotas cuja guarda não está em `GUARDAS`.
 * WeakMap: nada é pendurado na função e a guarda some com ela.
 */
const DESCRICOES_DE_GUARDA = new WeakMap();
const alvoLegivel = (alvo) => (alvo && typeof alvo === 'object' && typeof alvo.tela === 'string' ? { modulo: alvo.modulo, tela: alvo.tela } : null);
const opcaoLegivel = (o) => {
  if (Array.isArray(o)) return alvoLegivel(o[0]) ? { tela: o[0].tela, acao: String(o[1]) } : { regra: 'propria' };
  if (o && o.de) return { ...opcaoLegivel(o.de), somente_campos: [...o.campos] };
  if (o && typeof o.mapa === 'string') return { mapa: o.mapa };
  return { regra: 'propria' };
};
/**
 * @template {Function} F
 * @param {F} guarda @param {Record<string, unknown>} descricao
 * @returns {F}
 */
const descrever = (guarda, descricao) => {
  DESCRICOES_DE_GUARDA.set(guarda, Object.freeze(descricao));
  return guarda;
};
/**
 * O que uma guarda exige, se ela foi feita por uma das fábricas deste arquivo; `null` para guarda própria.
 * @param {unknown} guarda
 * @returns {Readonly<Record<string, unknown>> | null}
 */
export const descreverGuarda = (guarda) => (typeof guarda === 'function' ? DESCRICOES_DE_GUARDA.get(guarda) ?? null : null);
/**
 * Dá nome legível a uma guarda própria (feita com `autorizar`). Só descrição, para o registro de rotas: não muda a
 * decisão. Use quando a regra não cabe nas fábricas (ex.: depende do corpo).
 * @template {Function} F
 * @param {F} guarda @param {string} regra @param {Array<{ tela?: string, acao?: string, mapa?: string, somente_campos?: string[], regra?: string }>} [alternativas]
 * @returns {F}
 */
export const nomearGuarda = (guarda, regra, alternativas = []) => descrever(guarda, { regra, alternativas: alternativas.map((a) => ({ ...a })) });

/** preHandler: só o administrador REAL da fazenda (papel relido do banco). */
export const apenasAdminTenant = () =>
  descrever(async (request) => {
    const aut = await carregarAutorizacao(request.contexto);
    if (!aut.adminReal) throw tenantAdminRequired();
  }, { regra: 'administrador_real' });

/**
 * @param {{auth: import('./authContext.js').AuthContext}} contexto
 * @param {{ modulo: string, tela: string }} alvo
 * @param {string} acao
 */
export const exigirTela = async (contexto, alvo, acao, tx) => {
  const aut = await carregarAutorizacao(contexto, tx);
  if (!telaPermite(aut, alvo, acao)) throw acaoNaoPermitida({ tela: alvo.tela, acao });
  return aut;
};

/** @param {{auth: import('./authContext.js').AuthContext}} contexto @param {string} chave */
export const exigirMapa = async (contexto, chave, tx) => {
  const aut = await carregarAutorizacao(contexto, tx);
  if (!mapaPermite(aut, chave)) throw acaoNaoPermitida({ tela: TELAS.MAPA_GERAL.tela, mapa: chave });
  return aut;
};

/**
 * preHandler Fastify: decide pela requisição (corpo já validado pelo schema).
 * `decidir(request, aut)` devolve `true` ou um objeto de detalhes da negação.
 * @param {(request: any, aut: Awaited<ReturnType<typeof carregarAutorizacao>>) => true | Record<string, unknown>} decidir
 */
export const autorizar = (decidir) => async (request) => {
  const aut = await carregarAutorizacao(request.contexto);
  const r = decidir(request, aut);
  if (r !== true) throw acaoNaoPermitida(r);
};

/** preHandler: exige a ação na tela. */
export const porTela = (alvo, acao) =>
  descrever(autorizar((_req, aut) => (telaPermite(aut, alvo, acao) ? true : { tela: alvo.tela, acao })), { regra: 'tela', alternativas: [opcaoLegivel([alvo, acao])] });

/**
 * preHandler "qualquer uma de": a ação passa se UMA das concessões valer — a
 * tela do cadastro ou a tela de onde a interface faz o cadastro rápido. Cada
 * item é `[alvo, acao]` (tela) ou `{ mapa: chave }` (ação do Mapa Geral).
 * @param {...any} opcoes  `[alvo, acao]`, `{ mapa }` ou `{ de, campos }`
 */
export const porQualquer = (...opcoes) =>
  descrever(autorizar((req, aut) =>
    acessoTotal(aut) || opcoes.some((o) => opcaoPermite(req, aut, o))
      ? true
      : { exige: opcoes.map(rotuloDaOpcao) }), { regra: 'qualquer', alternativas: opcoes.map(opcaoLegivel) });

/**
 * D-PROD-158 — preHandler "todas de": cada exigência é uma lista de
 * alternativas `[alvo, acao]` (basta UMA delas) e a ação só passa se TODAS as
 * exigências valerem. Ex.: retificar = (editar OU salvar) E confirmar; excluir
 * confirmado = cancelar E excluir. Administrador real e `is_admin` passam
 * (`telaPermite`/`acessoTotal`). Negação: 403 com `exige` (todas) e `faltam`.
 * @param {...Array<[{modulo: string, tela: string}, string]>} exigencias
 */
export const porTodas = (...exigencias) =>
  descrever(autorizar((_req, aut) => {
    if (acessoTotal(aut)) return true;
    const rotulo = (alternativas) => alternativas.map(([alvo, acao]) => `${alvo.tela}:${acao}`).join('|');
    const faltam = exigencias.filter((alternativas) => !alternativas.some(([alvo, acao]) => telaPermite(aut, alvo, acao)));
    return faltam.length ? { exige: exigencias.map(rotulo), faltam: faltam.map(rotulo) } : true;
  }), { regra: 'todas', exigencias: exigencias.map((alternativas) => alternativas.map(opcaoLegivel)) });

/**
 * Uma opção de `porQualquer`:
 *  - `[alvo, acao]` — tela/ação;  `{ mapa }` — ação do Mapa Geral;
 *  - `{ de: <opção>, campos: [...] }` — R3: a concessão só vale se o corpo
 *    tocar APENAS esses campos (fluxo de tela cruzada: renomear o depósito a
 *    partir de Locais, desvincular cochos ao excluir no Mapa Cadastro…).
 */
const opcaoPermite = (req, aut, o) => {
  if (Array.isArray(o)) return telaPermite(aut, o[0], o[1]);
  if (o && o.de) return somenteCampos(req?.body, o.campos) && opcaoPermite(req, aut, o.de);
  return mapaPermite(aut, o.mapa);
};
const rotuloDaOpcao = (o) =>
  Array.isArray(o) ? `${o[0].tela}:${o[1]}` : o?.de ? `${rotuloDaOpcao(o.de)}[${o.campos.join(',')}]` : `mapa:${o.mapa}`;

/** Administrador real ou a concessão `is_admin` da linha (todas as telas e ações). */
export const acessoTotal = (aut) => Boolean(aut?.adminReal || (aut?.ativo && aut.registro?.is_admin === true));

/**
 * O corpo é um objeto não vazio que só traz chaves desta lista.
 * @param {unknown} corpo @param {readonly string[]} campos
 */
export const somenteCampos = (corpo, campos) =>
  Boolean(corpo) && typeof corpo === 'object' && !Array.isArray(corpo) &&
  Object.keys(corpo).length > 0 && Object.keys(corpo).every((k) => campos.includes(k));

/**
 * D-PROD-155 (§8.6) — escrita do perfil financeiro da empresa: administrador
 * REAL da fazenda OU a concessão `Permissao.is_admin` (relidos do banco por
 * `carregarAutorizacao`). `apenasAdminTenant` recusaria quem só tem `is_admin`.
 */
export const adminOuIsAdmin = () =>
  descrever(autorizar((_req, aut) => (acessoTotal(aut) ? true : { exige: ['administrador_ou_is_admin'] })), { regra: 'acesso_total' });

/** preHandler: administrador real OU a concessão explícita `is_admin` da linha (todas as telas). */
export const porAcessoTotal = () =>
  descrever(autorizar((_req, aut) => (acessoTotal(aut) ? true : { exige: ['acesso_total'] })), { regra: 'acesso_total' });

/** preHandler: exige a chave do mapa (fixa ou derivada da requisição). */
export const porMapa = (chaveOuFn) =>
  descrever(autorizar((req, aut) => {
    const chave = typeof chaveOuFn === 'function' ? chaveOuFn(req) : chaveOuFn;
    return chave && mapaPermite(aut, chave) ? true : { tela: TELAS.MAPA_GERAL.tela, mapa: chave ?? null };
  }), typeof chaveOuFn === 'function' ? { regra: 'mapa_pelo_corpo' } : { regra: 'mapa', alternativas: [{ mapa: String(chaveOuFn) }] });
