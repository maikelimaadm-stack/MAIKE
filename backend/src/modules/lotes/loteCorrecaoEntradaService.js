/**
 * R1 — Correção atômica da ENTRADA ORIGINAL do Cadastro de Lotes.
 *
 * O Cadastro de Lotes é a entrada no rebanho. Corrigir quantidade, peso de
 * entrada, data, categoria, categoria de manejo, sexo, setor ou área de entrada
 * só é permitido enquanto NADA dependente existe depois da entrada. A correção
 * não é uma nova entrada nem uma movimentação: reescreve, numa transação, o
 * mesmo fato (Lote + EventoRebanho ENTRADA + PartidaRebanho + PesoRebanho +
 * PosicaoRebanho), preservando ids, com auditoria antes/depois e motivo.
 *
 * Elegibilidade, decidida no BANCO com o lote travado (nunca pelo navegador):
 *  - lote não excluído, origem de ENTRADA (não gerado por manejo);
 *  - nenhum registro de outro módulo (suplementação, sanidade, medicamento,
 *    manejo técnico, movimentação pecuária, tarefa), nem legado por nome;
 *  - nenhuma movimentação do mapa que o cite — ATIVA ou CANCELADA (a cancelada
 *    carrega a referência e o histórico; corrigir por baixo dela mudaria o que
 *    ela documenta);
 *  - toda auditoria explicada (ida e volta de saldo de um retrato antigo não
 *    passa: "saldo igual ao da entrada" não prova ausência de manejo);
 *  - no ledger (modelo pasto × categoria, o único desde a etapa 3B-1,
 *    D-PROD-410): todas as partidas da origem (`origem_id` = este lote, ativas
 *    OU inativas) são do evento ENTRADA próprio e nada depois toca o grupo
 *    (`avaliarCorrecaoEntradaPastoCategoria`).
 *
 * Fail-closed explícito (recusa com motivo, sem suporte parcial): entrada que
 * veio da ATIVAÇÃO agregada (SALDO_ABERTURA) ou da migração da etapa 3A.
 */

import { getPrismaClient } from '../../database/prismaClient.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { AppError, loteNotFound, setorNotFound, areaNotFound } from '../../shared/errors/AppError.js';
import { extrasParaGravar } from '../../plataforma/porta/camposExtras.js';
import { registrarEvento } from '../auditoria/auditService.js';
import { executarComIdempotencia, fingerprintDePayload } from '../../shared/idempotency/operacaoIdempotenteService.js';
import { buscarLote, atualizarLotePorId } from './loteRepository.js';
import { exigirFornecedorAssociavel } from '../fornecedores/fornecedorDominio.js';
import { casasDaMoedaDaEmpresa } from './contaAPagarDaEntrada.js';
import { ALVO_DOS_EXTRAS, camposDe, conferirCompra, exigirSemContaAPagarAtiva, linhasDaEntrada } from './loteService.js';
import { origemDerivadaDeManejo } from './loteOrigem.js';
import { comChavesAntigas, comNomesNovos, NOMES_ANTIGOS_DA_ENTRADA } from './nomesDaEntrada.js';
import { movimentosQueCitam, temLegadoPorNome, outraFonteVinculada, auditoriaExplicada } from './loteExclusaoService.js';
import { ativacaoTravadaDaEmpresa, travarAreas, dataOperacionalValida, comoData, diaDoBanco, peso4, pesoNum, ponto } from '../rebanhoLedger/rebanhoLedgerNucleo.js';
import { corrigirEntradaNoLedger } from '../rebanhoLedger/rebanhoLedgerCorrecaoEntrada.js';
import { posicoesDaOrigem } from '../rebanhoLedger/rebanhoLedgerOrigem.js';
import { avaliarCorrecaoEntradaPastoCategoria } from '../rebanhoLedger/rebanhoLedgerPastoCategoria.js';

export const TIPO_OPERACAO_CORRECAO_ENTRADA = 'correcao_entrada_lote';
/** Campos da ENTRADA que mexem no ledger (fato, partida, peso, posição). */
export const CAMPOS_OPERACIONAIS_DA_ENTRADA = Object.freeze([
  'quantidade', 'peso_entrada_kg', 'data_entrada', 'categoria', 'categoria_manejo_id', 'sexo', 'setor_id', 'area_destino_id',
]);
/**
 * R1-R2: campos ADMINISTRATIVOS do lançamento da entrada, já existentes no
 * modelo e no formulário — gravados no MESMO comando e na MESMA transação.
 * Nunca: saldo/posição calculados, status, área atual, tenant, usuário, número.
 * Etapa 3C: sem `nome` (o rótulo é calculado); se vier (app antigo), é ignorado.
 */
export const CAMPOS_ADMINISTRATIVOS_DA_ENTRADA = Object.freeze([
  'identificador_nome', 'identificador_sigla', 'identificador_cor', 'sistema_produtivo',
  'observacoes', 'tipo', 'motivo_ajuste', 'motivo_outros', 'origem', 'fornecedor_id',
  'fornecedor_nome', 'nota_fiscal', 'chave_nfe', 'numero_gta', 'cidade_origem', 'estado_origem', 'valor_total_compra',
  'valor_por_cabeca', 'valor_frete', 'campos_personalizados',
  // Etapa 2: a compra (forma do preço, pesos, despesas, divisor) vai no mesmo comando — senão se perderia.
  'preco_forma', 'preco_valor', 'peso_origem_total_kg', 'peso_chegada_total_kg', 'valor_comissao', 'valor_outras_despesas',
  'divisor_arroba',
]);
export const CAMPOS_CORRIGIVEIS = Object.freeze([...CAMPOS_OPERACIONAIS_DA_ENTRADA, ...CAMPOS_ADMINISTRATIVOS_DA_ENTRADA]);
const SEXOS = ['Macho', 'Fêmea', 'Misto'];

const bloqueio = (motivo, detalhes = {}) => ({ elegivel: false, motivo, detalhes });

const invalido = (mensagem, details = {}) => new AppError('REQUEST_VALIDATION_FAILED', mensagem, { details });

/**
 * Elegibilidade da correção da entrada. Chamar dentro da transação, com o lote
 * relido (a correção chama com o lote travado; a consulta só lê).
 * @returns {Promise<{elegivel: boolean, motivo: string|null, detalhes: Record<string, unknown>, ledger?: boolean, ativacao?: any, fato?: any}>}
 */
export const avaliarCorrecaoEntrada = async (tx, clienteId, lote) => {
  if (lote.excluido_em) return bloqueio('lote_excluido');
  if (origemDerivadaDeManejo(lote.origem)) return bloqueio('lote_gerado_por_manejo');
  // Rebanho por pasto × categoria, etapa 2: a entrada com várias categorias ainda não passa pela correção (uma
  // posição por categoria); cancele e lance de novo.
  if (Array.isArray(lote.linhas) && lote.linhas.length > 1) return bloqueio('entrada_varias_categorias', { categorias: lote.linhas.length });
  const outra = await outraFonteVinculada(tx, clienteId, lote.id);
  if (outra) return bloqueio(outra);
  const legado = await temLegadoPorNome(tx, clienteId, lote);
  if (legado) return bloqueio('vinculo_legado_por_nome', { fonte: legado });
  const movimentos = await movimentosQueCitam(tx, clienteId, lote.id);
  if (movimentos.length) {
    const ativo = movimentos.find((m) => m.situacao !== 'cancelado');
    return ativo ? bloqueio('movimentacao_ativa', { movimentacao_id: ativo.id }) : bloqueio('movimentacao_cancelada', { movimentacao_id: movimentos[0].id });
  }
  const auditoria = await auditoriaExplicada(tx, clienteId, lote.id, new Set());
  if (!auditoria.ok) return bloqueio('alteracao_sem_comprovacao', { auditoria_id: auditoria.auditoria_id });
  const ativacao = await ativacaoTravadaDaEmpresa(tx, clienteId, lote.empresa_id);
  // Etapa 3C: toda fazenda está no ledger; sem a ativação, nada é corrigido.
  if (!ativacao) return bloqueio('fazenda_sem_ledger');
  // Modelo pasto × categoria (o único desde a etapa 3B-1): as partidas da origem.
  const r = await avaliarCorrecaoEntradaPastoCategoria(tx, clienteId, lote, ativacao);
  if (r.bloqueio) return r.bloqueio;
  return { elegivel: true, motivo: null, detalhes: { modo_ativacao: ativacao.modo }, ledger: true, ativacao, fato: r.fato };
};

/** Consulta de elegibilidade (só leitura; nunca autoriza sozinha). */
export const elegibilidadeCorrecaoEntrada = async (contexto, id) => {
  const auth = exigirAuthContext(contexto?.auth);
  return getPrismaClient().$transaction(async (tx) => {
    const lote = await buscarLote(auth.clienteId, id, tx);
    if (!lote) throw loteNotFound();
    const r = await avaliarCorrecaoEntrada(tx, auth.clienteId, lote);
    return {
      lote_id: id,
      elegivel: r.elegivel,
      motivo: r.motivo,
      detalhes: r.detalhes,
      // Etapa 3D: os nomes antigos também (janela de compatibilidade do app; o corpo os aceita).
      campos: r.elegivel ? [...CAMPOS_CORRIGIVEIS, ...Object.entries(NOMES_ANTIGOS_DA_ENTRADA).filter(([, novo]) => CAMPOS_CORRIGIVEIS.includes(novo)).map(([antigo]) => antigo)] : [],
      updated_date: lote.updatedAt instanceof Date ? lote.updatedAt.toISOString() : lote.updatedAt,
    };
  });
};

const textoOuNulo = (v) => (typeof v === 'string' ? v.trim() || null : v === null ? null : undefined);

/** Valida e normaliza o corpo. Nunca aceita tenant, usuário ou saldo calculado. */
export const lerCorrecaoEntrada = (corpo) => {
  const operationKey = typeof corpo?.operation_id === 'string' ? corpo.operation_id.trim() : '';
  if (!operationKey) throw invalido('operation_id é obrigatório', { field: 'operation_id' });
  const motivo = typeof corpo?.motivo === 'string' ? corpo.motivo.trim() : '';
  if (!motivo) throw invalido('motivo da correção é obrigatório', { field: 'motivo' });
  const esperado = corpo?.estado_esperado?.updated_date;
  if (typeof esperado !== 'string' || !esperado) throw invalido('estado_esperado.updated_date é obrigatório', { field: 'estado_esperado.updated_date' });
  // Etapa 3D: `motivo_entrada` e `area_entrada_id` (nomes antigos) viram `tipo` e `area_destino_id`.
  const bruto = comNomesNovos(corpo?.campos, 'campos.');
  if (!bruto || typeof bruto !== 'object' || Array.isArray(bruto)) throw invalido('campos é obrigatório', { field: 'campos' });
  // Etapa 3C: o nome saiu da entrada (rótulo calculado) — o do app antigo é ignorado, não recusado.
  /** @type {Record<string, any>} */
  const c = { ...bruto };
  delete c.nome;
  /** @type {Record<string, any>} */
  const campos = {};
  if ('quantidade' in c) {
    if (!Number.isInteger(c.quantidade) || c.quantidade <= 0) throw invalido('quantidade deve ser inteiro positivo', { field: 'campos.quantidade' });
    campos.quantidade = c.quantidade;
  }
  if ('peso_entrada_kg' in c) {
    if (c.peso_entrada_kg !== null && !(typeof c.peso_entrada_kg === 'number' && Number.isFinite(c.peso_entrada_kg) && c.peso_entrada_kg > 0)) {
      throw invalido('peso_entrada_kg deve ser número positivo ou null', { field: 'campos.peso_entrada_kg' });
    }
    campos.peso_entrada_kg = c.peso_entrada_kg === null ? null : peso4(c.peso_entrada_kg);
  }
  if ('data_entrada' in c) {
    if (typeof c.data_entrada !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(c.data_entrada) || !dataOperacionalValida(c.data_entrada)) {
      throw invalido('data_entrada deve ser AAAA-MM-DD de calendário real', { field: 'campos.data_entrada' });
    }
    campos.data_entrada = c.data_entrada;
  }
  for (const k of ['categoria', 'categoria_manejo_id', 'setor_id', 'area_destino_id']) {
    if (k in c) {
      const v = textoOuNulo(c[k]);
      if (v === undefined) throw invalido(`${k} deve ser texto ou null`, { field: `campos.${k}` });
      campos[k] = v;
    }
  }
  if ('sexo' in c) {
    if (c.sexo !== null && !SEXOS.includes(c.sexo)) throw invalido('sexo inválido', { field: 'campos.sexo' });
    campos.sexo = c.sexo;
  }
  const desconhecidos = Object.keys(c).filter((k) => !CAMPOS_CORRIGIVEIS.includes(k));
  if (desconhecidos.length) throw invalido('campo não corrigível por este comando', { campos: desconhecidos });
  // Administrativos: mesma normalização do cadastro (texto aparado, número, inteiro).
  const brutosAdm = Object.fromEntries(Object.entries(c).filter(([k]) => CAMPOS_ADMINISTRATIVOS_DA_ENTRADA.includes(k)));
  const administrativos = camposDe(brutosAdm);
  if ('tipo' in brutosAdm && !administrativos.tipo) throw invalido('tipo não pode ficar vazio', { field: 'campos.tipo' });
  if ('origem' in administrativos && origemDerivadaDeManejo(administrativos.origem)) {
    throw invalido('a origem da entrada não pode virar origem de manejo', { field: 'campos.origem', reason: 'classe_de_origem_imutavel' });
  }
  if (!Object.keys(campos).length && !Object.keys(administrativos).length) throw invalido('nenhum campo para corrigir', { field: 'campos' });
  // D-PROD-878: os campos criados no MAK Studio, na mesma correção; quem os confere é a definição deles.
  const extras = corpo.extras === undefined ? {} : { extras: corpo.extras, ...(corpo.extras_versao === undefined ? {} : { extras_versao: corpo.extras_versao }) };
  return { operationKey, motivo, esperado, campos, administrativos, extras };
};

const isoDe = (d) => (d instanceof Date ? d.toISOString() : String(d));

/**
 * Corrige a entrada original. Uma transação: trava (área → lote → posição),
 * relê, compare-and-swap, reavalia a elegibilidade e reescreve o MESMO fato.
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {string} id
 * @param {(lote: any) => any} comoLotePublico
 */
export const corrigirEntradaLote = async (contexto, id, corpo, comoLotePublico) => {
  const auth = exigirAuthContext(contexto?.auth);
  const e = lerCorrecaoEntrada(corpo);
  // Etapa 3D: a impressão digital usa as chaves com os nomes antigos (mesma ordem): a correção gravada antes dos
  // renomes e repetida depois (resposta perdida, fila do aparelho) continua sendo a MESMA operação.
  const fingerprint = fingerprintDePayload({ id, campos: comChavesAntigas(e.campos), administrativos: comChavesAntigas(e.administrativos), motivo: e.motivo, esperado: e.esperado, ...e.extras });
  const r = await getPrismaClient().$transaction(async (tx) =>
    executarComIdempotencia(tx, {
      clienteId: auth.clienteId,
      operationKey: e.operationKey,
      tipoOperacao: TIPO_OPERACAO_CORRECAO_ENTRADA,
      fingerprint,
      executar: () => executarCorrecao(tx, contexto, id, e, comoLotePublico),
    })
  );
  return { status: r.httpStatus, body: { ...r.body, replay: r.replay === true } };
};

const executarCorrecao = async (tx, contexto, id, e, comoLotePublico) => {
  const auth = exigirAuthContext(contexto?.auth);
  const clienteId = auth.clienteId;
  // Leitura sem trava só para saber empresa e áreas; trava na ordem Empresa (com a ativação) → área → lote → posição.
  const previa = await buscarLote(clienteId, id, tx);
  if (!previa) throw loteNotFound();
  const ativacaoPrevia = await ativacaoTravadaDaEmpresa(tx, clienteId, previa.empresa_id);
  if (ativacaoPrevia) {
    // Os grupos com partidas desta origem.
    const posicoesPrevias = await posicoesDaOrigem(tx, clienteId, id);
    await travarAreas(tx, clienteId, previa.empresa_id, [previa.area_destino_id, e.campos.area_destino_id, ...posicoesPrevias.map((p) => p.area_id)]);
  }
  await tx.$queryRaw`SELECT id FROM "CADANIMAIS" WHERE cliente_id = ${clienteId} AND id = ${id} FOR NO KEY UPDATE`;
  const lote = await buscarLote(clienteId, id, tx);
  if (!lote || lote.excluido_em) throw loteNotFound();
  if (isoDe(lote.updatedAt) !== e.esperado) {
    throw new AppError('LOTE_ESTADO_CONFLITO', 'o lote mudou desde a leitura; recarregue e refaça', {
      details: { campos: ['updated_date'], atual: { updated_date: isoDe(lote.updatedAt) } },
    });
  }
  const avaliacao = await avaliarCorrecaoEntrada(tx, clienteId, lote);
  if (!avaliacao.elegivel) {
    throw new AppError('LOTE_CORRECAO_ENTRADA_BLOQUEADA', 'a entrada não pode ser corrigida: existe registro dependente', {
      details: { id, motivo: avaliacao.motivo, ...avaliacao.detalhes },
    });
  }

  // Valores finais (o que não veio fica como está).
  const c = e.campos;
  const novo = {
    quantidade: c.quantidade ?? lote.quantidade_entrada,
    peso: 'peso_entrada_kg' in c ? c.peso_entrada_kg : pesoNum(lote.peso_entrada_kg),
    dia: c.data_entrada ?? (lote.data_entrada ? diaDoBanco(lote.data_entrada) : null),
    categoria: 'categoria' in c ? c.categoria : lote.categoria_entrada ?? null,
    categoriaManejoId: 'categoria_manejo_id' in c ? c.categoria_manejo_id : lote.categoria_manejo_entrada_id ?? null,
    // Etapa 3C: o sexo da entrada é o da linha (o cabeçalho não guarda sexo).
    sexo: 'sexo' in c ? c.sexo : (Array.isArray(lote.linhas) && lote.linhas[0]?.sexo) || null,
    setorId: 'setor_id' in c ? c.setor_id : lote.setor_id ?? null,
    areaId: 'area_destino_id' in c ? c.area_destino_id : lote.area_destino_id ?? null,
  };

  // Referências: mesmo tenant e mesma empresa do lote.
  let categoriaManejoNome = null;
  if (novo.categoriaManejoId) {
    const cm = await tx.categoriaManejo.findFirst({ where: { cliente_id: clienteId, id: novo.categoriaManejoId, empresa_id: lote.empresa_id }, select: { nome: true } });
    if (!cm) throw invalido('categoria de manejo não encontrada nesta empresa', { field: 'campos.categoria_manejo_id' });
    categoriaManejoNome = cm.nome;
  }
  let setor = null;
  if (novo.setorId) {
    setor = await tx.setor.findFirst({ where: { cliente_id: clienteId, id: novo.setorId, empresa_id: lote.empresa_id }, select: { id: true, nome: true } });
    if (!setor) throw setorNotFound();
  }
  let area = null;
  if (novo.areaId) {
    area = await tx.areaPastagem.findFirst({ where: { cliente_id: clienteId, id: novo.areaId, empresa_id: lote.empresa_id }, select: { id: true, nome: true, setor_id: true, ativo: true } });
    if (!area) throw areaNotFound();
    // Compatibilidade setor × área só quando um dos dois está sendo corrigido (não reprova cadastro antigo por outro campo).
    if (setor && area.setor_id !== setor.id && ('setor_id' in c || 'area_destino_id' in c)) throw invalido('a área de entrada não pertence ao setor informado', { field: 'campos.area_destino_id', reason: 'area_fora_do_setor' });
  }

  const extras = await extrasParaGravar(tx, contexto, ALVO_DOS_EXTRAS, e.extras, { id, empresa_id: lote.empresa_id });
  const anteriorPublico = comoLotePublico(lote);
  /** @type {Record<string, unknown>} */
  const resposta = { lote_id: id };

  const mexeNoLedger = CAMPOS_OPERACIONAIS_DA_ENTRADA.some((k) => k in c);
  if (mexeNoLedger) {
    if (!novo.areaId) throw invalido('no ledger a entrada precisa de área', { field: 'campos.area_destino_id' });
    if (!novo.dia) throw invalido('no ledger a entrada precisa de data', { field: 'campos.data_entrada' });
    if (area && area.ativo === false && novo.areaId !== lote.area_destino_id) throw new AppError('REBANHO_AREA_INATIVA', 'área de entrada inativa');
    // A reescrita do fato (posição, partida, peso, evento, projeção) é do MOTOR do ledger.
    const r = await corrigirEntradaNoLedger(tx, contexto, {
      clienteId, empresaId: lote.empresa_id, loteId: id, ativacao: avaliacao.ativacao, fato: avaliacao.fato,
      novo, categoriaManejoNome, operationKey: e.operationKey, motivo: e.motivo,
    });
    resposta.evento_id = r.evento_id;
    resposta.posicao_id = r.posicao_id;
  }

  // B4/R2 (D-PROD-146): trocar o fornecedor pela correção segue a mesma regra do
  // PATCH — só um vínculo NOVO é validado; o atual e a remoção seguem aceitos.
  const fornecedorNovo = e.administrativos.fornecedor_id;
  if (fornecedorNovo && fornecedorNovo !== lote.fornecedor_id) {
    await exigirFornecedorAssociavel(tx, clienteId, String(lote.empresa_id), String(fornecedorNovo));
  }

  // Etapa 2: com conta a pagar ativa, fornecedor, data, cabeças e valores não mudam (cancele a conta na Central antes).
  // A linha guardada (entrada da etapa 2, uma categoria só — com várias a correção é bloqueada) recebe os mesmos
  // valores corrigidos e mantém o que a correção não toca (peso na origem, raça, idade): a compra recalcula com ela.
  const linhaGuardada = Array.isArray(lote.linhas) && lote.linhas.length === 1 ? lote.linhas[0] : null;
  const sistemaCorrigido = 'sistema_produtivo' in e.administrativos ? e.administrativos.sistema_produtivo : linhaGuardada?.sistema_produtivo ?? null;
  const linhaCorrigida = linhaGuardada
    ? {
      ...linhaGuardada,
      categoria: novo.categoria, sexo: novo.sexo ?? null, categoria_manejo_id: novo.categoriaManejoId ?? null,
      categoria_manejo_nome: categoriaManejoNome, cabecas: novo.quantidade, peso_medio_kg: novo.peso ?? null,
      sistema_produtivo: sistemaCorrigido,
    }
    : null;
  const loteCorrigido = {
    ...lote, linhas: linhaCorrigida ? [linhaCorrigida] : [],
    quantidade_entrada: novo.quantidade, peso_entrada_kg: novo.peso, data_entrada: novo.dia ? comoData(novo.dia) : null,
  };
  await exigirSemContaAPagarAtiva(tx, clienteId, lote, { ...e.administrativos, quantidade_entrada: novo.quantidade, peso_entrada_kg: novo.peso, data_entrada: loteCorrigido.data_entrada });
  // A compra é recalculada com as cabeças e o peso corrigidos (preço por cabeça/@/kg muda o total).
  const compra = conferirCompra({ ...comoLotePublico(lote), ...e.administrativos }, linhasDaEntrada(loteCorrigido), await casasDaMoedaDaEmpresa(tx, clienteId, lote.empresa_id));

  if (!linhaGuardada) {
    // Etapa 3B-2: entrada sem linha (sem cabeças) ganha a linha corrigida.
    await tx.entradaAnimaisLinha.create({
      data: {
        cliente_id: clienteId, empresa_id: lote.empresa_id, entrada_id: id, ordem: 0, categoria: novo.categoria ?? '', sexo: novo.sexo ?? null,
        categoria_manejo_id: novo.categoriaManejoId ?? null, categoria_manejo_nome: categoriaManejoNome, cabecas: novo.quantidade,
        peso_medio_kg: novo.peso ?? null, sistema_produtivo: sistemaCorrigido,
      },
    });
  } else if (linhaCorrigida) {
    await tx.entradaAnimaisLinha.update({
      where: { cliente_id_id: { cliente_id: clienteId, id: linhaGuardada.id } },
      data: {
        categoria: linhaCorrigida.categoria ?? '', sexo: linhaCorrigida.sexo, categoria_manejo_id: linhaCorrigida.categoria_manejo_id,
        categoria_manejo_nome: linhaCorrigida.categoria_manejo_nome, cabecas: linhaCorrigida.cabecas,
        peso_medio_kg: linhaCorrigida.peso_medio_kg, sistema_produtivo: linhaCorrigida.sistema_produtivo,
      },
    });
  }

  ponto('correcao_entrada:antes_do_lote');
  // A linha (acima) guarda o que entrou; o cabeçalho, a data, o setor e a área da entrada, mais os administrativos —
  // um único UPDATE da entrada. Etapa 3B-2: as colunas da entrada no cabeçalho saíram (a resposta as calcula da
  // linha); etapa 3C: o saldo do cabeçalho também (o saldo é dos grupos).
  const atualizado = await atualizarLotePorId(tx, clienteId, id, {
    ...e.administrativos,
    ...compra,
    data_entrada: novo.dia ? comoData(novo.dia) : null,
    setor_id: setor?.id ?? null,
    setor_nome: setor?.nome ?? null,
    area_destino_id: area?.id ?? null,
    area_destino_nome: area?.nome ?? null,
    ...extras.dados,
  });
  // Etapa 3B-1 (D-PROD-410): no modelo pasto × categoria o nome do grupo é calculado e o identificador muda só pelo
  // comando do identificador; o cadastro da entrada não reescreve posição.
  ponto('correcao_entrada:apos_lote');
  const publico = comoLotePublico(atualizado);
  await registrarEvento(contexto, {
    acao: 'correcao_entrada',
    entidade: 'Lote',
    entidadeId: id,
    dadosAnteriores: { ...anteriorPublico, ...extras.antes },
    dadosNovos: { ...publico, ...extras.depois, motivo_correcao: e.motivo, operation_id: e.operationKey, ...(resposta.evento_id ? { evento_id: resposta.evento_id } : {}) },
  }, tx);
  ponto('correcao_entrada:apos_auditoria');
  return { httpStatus: 200, body: { ...resposta, lote: publico } };
};

