/**
 * Comandos transacionais de movimentação de estoque (ESTAB-P0-01).
 *
 * D-PROD-161 (Estoque P0, motor físico único): a suplementação e a
 * transferência entre locais não têm mais FIFO próprio em Number. Elas só
 * validam a entrada e chamam o motor (`estoqueFisicoMotor.js`):
 *  - suplementação → `aplicarSaida` com `ORIGEM_SUPLEMENTACAO` (CAS no lote,
 *    decremento conferido do cache, `lotes_consumidos`);
 *  - transferência → `aplicarTransferenciaEstoque` (camadas de destino com o
 *    custo, a data e a procedência da origem; cache intocado).
 * Ordem de travas: recibo → local (FOR KEY SHARE) → produto → lotes (CAS) →
 * INSERTs → Produto ± → sequência NO FIM (`numerarMovimentos`) → AuditLog.
 *
 * Contrato externo preservado (§3.4 da SPEC P0): rotas, schemas, status
 * 201/200, chaves do corpo, `rateio[]` com números e o fingerprint de
 * idempotência (quantidade em Number, mesmas chaves e ordem) — um recibo antigo
 * continua dando replay. Todas as validações novas ficam DENTRO de `executar`.
 */
import { randomUUID } from 'node:crypto';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { AppError } from '../../shared/errors/AppError.js';
import { anotarFazendaConferida } from '../../shared/request/fazendaDaRequisicao.js';
import { executarComIdempotencia, fingerprintDePayload } from '../../shared/idempotency/operacaoIdempotenteService.js';
import { TRANSACAO_CURTA, emTransacao } from '../../shared/prisma/transacaoConcorrente.js';
import { buscarRegistro as buscarEmpresa } from '../empresas/empresaRepository.js';
import { buscarProduto } from '../produtos/produtoRepository.js';
import { registrarEvento } from '../auditoria/auditService.js';
import { comoPublico, ENTIDADE_SEQUENCIA } from './movimentacaoEstoqueService.js';
import { CASAS_CUSTO, CASAS_QUANTIDADE, dec, paraBanco } from '../financeiro/decimalFinanceiro.js';
import { comporObservacoes } from '../estoqueFisico/rateioObservacoes.js';
import {
  colunasDaUnidade,
  conferirQuantidadeDoCorpo,
  converterUnidadeDoLancamento,
  unidadeDoCorpo,
  unidadeInvalida,
  unidadeNoFingerprint,
} from '../produtos/unidadeLancamento.js';
import { unidadeEstoqueEfetiva } from '../produtos/produtoUnidadesConversao.js';
import { hojeOuReserva } from '../rebanhoLedger/rebanhoLedgerTempo.js';
import {
  ENTIDADE_MOVIMENTO,
  ORIGEM_SUPLEMENTACAO,
  aplicarSaida,
  aplicarTransferenciaEstoque,
  exigirLocaisEstoque,
  kgDeEntrada,
  normalizarLotesEscolhidos,
  numerarMovimentos,
  numeroMovimentoProvisorio,
  travarProdutosEstoque,
} from '../estoqueFisico/estoqueFisicoMotor.js';

const TIPO_SAIDA = 'saida_suplementacao';
const TIPO_TRANSFERENCIA = 'transferencia_locais';
/** D-PROD-421: a transferência de vários produtos (um recibo, uma transação). */
const TIPO_TRANSFERENCIA_VARIOS = 'transferencia_locais_varios';
/** D-PROD-421: no máximo tantos produtos numa transferência. */
export const MAXIMO_ITENS_TRANSFERENCIA = 50;

// Uma sequência ÚNICA de movimentos por tenant: o motor numera no fim com a
// mesma entidade que o CRUD de movimentos usa (fail-closed se divergirem).
if (ENTIDADE_SEQUENCIA !== ENTIDADE_MOVIMENTO) {
  throw new Error(`sequência de movimentos divergente: ${ENTIDADE_SEQUENCIA} × ${ENTIDADE_MOVIMENTO}`);
}

/**
 * Quantidade do corpo para o FINGERPRINT de idempotência (formato congelado:
 * Number, mesmas chaves e ordem). Nunca decide saldo nem custo: o kg do efeito
 * é `kgDeEntrada` (Decimal, HALF_UP(4) uma vez).
 * @param {unknown} valor
 */
const parseNumero = (valor) => {
  const n = Number(valor);
  return Number.isFinite(n) ? n : 0;
};

/**
 * D-PROD-310: a quantidade na unidade de ESTOQUE do comando. Sem unidade de conversão, a `quantidade` do corpo (como
 * sempre). Com ela, a conta do servidor pelo cadastro do produto (a `quantidade` do corpo, se vier, tem de bater).
 * Chamada com o produto JÁ travado e lido (o fator é o do cadastro sob a trava do produto).
 * @param {any} tx @param {string} cli @param {any} produto @param {Record<string, unknown>} entrada
 * @param {ReturnType<typeof unidadeDoCorpo>} unidade @param {'venda'|null} uso
 */
const quantidadeDoComando = async (tx, cli, produto, entrada, unidade, uso) => {
  const conversao = await converterUnidadeDoLancamento(tx, { clienteId: cli, produto, unidade, uso });
  if (!conversao) return { kg: kgDeEntrada(unidade ? unidade.quantidade_lancamento : entrada.quantidade), colunas: {} };
  conferirQuantidadeDoCorpo(entrada.quantidade, conversao);
  return { kg: conversao.quantidadeEstoque, colunas: colunasDaUnidade(conversao) };
};

/** @param {string} operationId */
const exigirOperationId = (operationId) => {
  const chave = typeof operationId === 'string' ? operationId.trim() : '';
  if (chave.length < 8 || chave.length > 128) {
    throw new AppError('REQUEST_VALIDATION_FAILED', 'operation_id inválido', {
      details: { field: 'operation_id', reason: 'format' },
    });
  }
  return chave;
};

/**
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {string} clienteId
 * @param {string} empresaId
 */
const exigirEmpresaDoTenant = async (tx, clienteId, empresaId) => {
  const empresa = await buscarEmpresa(clienteId, empresaId, tx);
  if (!empresa) {
    throw new AppError('EMPRESA_NOT_FOUND', 'Empresa não encontrada neste tenant');
  }
  anotarFazendaConferida(empresa.id);
  return empresa;
};

/**
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {string} clienteId
 * @param {string} produtoId
 * @param {string} empresaId
 */
const exigirProdutoDaEmpresa = async (tx, clienteId, produtoId, empresaId) => {
  const produto = await buscarProduto(clienteId, produtoId, tx);
  if (!produto || produto.empresa_id !== empresaId) {
    throw new AppError('PRODUTO_NOT_FOUND', 'Produto não encontrado nesta empresa');
  }
  return produto;
};

const DIA_ISO = /^\d{4}-\d{2}-\d{2}/;

/**
 * Instante do movimento: meio-dia UTC do dia `AAAA-MM-DD` informado; ausente →
 * agora (como antes). D-PROD-161: formato inválido ou dia inexistente → 400
 * (antes virava `Invalid Date` e 500 no INSERT).
 * @param {unknown} valor
 */
const dataMovimentacaoDeEntrada = (valor) => {
  if (!valor) return new Date();
  const texto = String(valor);
  const dia = texto.slice(0, 10);
  const instante = DIA_ISO.test(texto) ? new Date(`${dia}T12:00:00.000Z`) : null;
  if (!instante || Number.isNaN(instante.getTime()) || instante.toISOString().slice(0, 10) !== dia) {
    throw new AppError('REQUEST_VALIDATION_FAILED', 'data_movimentacao inválida (use AAAA-MM-DD)', {
      details: { field: 'data_movimentacao', reason: 'format' },
    });
  }
  return instante;
};

/**
 * O instante da transferência, que não passa de hoje na fazenda (a mesma recusa da entrada e da saída).
 * @param {any} tx @param {string} clienteId @param {string} empresaId @param {unknown} valor
 */
const instanteDaTransferencia = async (tx, clienteId, empresaId, valor) => {
  const instante = dataMovimentacaoDeEntrada(valor);
  if (!valor) return instante;
  const { hoje, fuso } = await hojeOuReserva(tx, clienteId, empresaId);
  if (String(valor).slice(0, 10) > hoje) {
    throw new AppError('REQUEST_VALIDATION_FAILED', `a data da transferência é posterior a hoje (${hoje}) na fazenda; nada foi gravado`, {
      details: { field: 'data_movimentacao', reason: 'data_futura', hoje, fuso },
    });
  }
  return instante;
};

/**
 * `rateio[]` da resposta no formato externo de antes da P0 (números JSON), com
 * os valores vindos do Decimal do motor; `lote_destino_id` só na transferência (aditivo).
 * @param {Array<{ lote_id: string, quantidade: any, custo_unitario: any, lote: any, lote_destino_id?: string }>} fatias
 */
const rateioLegado = (fatias) =>
  fatias.map((f) => ({
    lote_id: f.lote_id,
    numero_documento: f.lote.numero_documento || 'S/N',
    serie_documento: f.lote.serie_documento || '',
    data_documento: f.lote.data_documento ?? null,
    fornecedor_id: f.lote.fornecedor_id ?? null,
    fornecedor_nome: f.lote.fornecedor_nome ?? null,
    quantidade_consumida: Number(dec(f.quantidade).toFixed(CASAS_QUANTIDADE)),
    custo_unitario: Number(dec(f.custo_unitario).toFixed(CASAS_CUSTO)),
    valor_total: Number(dec(f.quantidade).times(dec(f.custo_unitario)).toString()),
    ...(f.lote_destino_id ? { lote_destino_id: f.lote_destino_id } : {}),
  }));

/** Movimento relido depois de `numerarMovimentos` (sem isso a resposta/recibo/auditoria sairiam com `p-…`). */
const relerMovimento = (tx, clienteId, id) =>
  tx.movimentacaoEstoque.findUnique({ where: { cliente_id_id: { cliente_id: clienteId, id } } });

/**
 * A baixa do cocho, conferida e pronta para rodar DENTRO de uma transação: a dela (`comandoSaidaSuplementacao`) ou a do
 * lançamento (`lancamento-com-lotes` com `saida`), em que a recusa do lançamento desfaz a baixa junto. O recibo é o
 * mesmo nos dois (`saida_suplementacao` + `operation_id`): quem já baixou no formato antigo não baixa de novo.
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {Record<string, unknown>} entrada
 * @returns {(tx: any) => Promise<{ replay: boolean, httpStatus: number, body: any }>}
 */
export const prepararSaidaSuplementacao = (contexto, entrada) => {
  const auth = exigirAuthContext(contexto?.auth);
  const cli = auth.clienteId;
  const operationKey = exigirOperationId(String(entrada.operation_id ?? ''));
  const empresaId = String(entrada.empresa_id || '').trim();
  const produtoId = String(entrada.produto_id || '').trim();
  const localOrigemId = String(entrada.local_origem_id || '').trim();
  const quantidade = parseNumero(entrada.quantidade);
  const lotesEscolhidos = normalizarLotesEscolhidos(entrada.lotes);
  // D-PROD-310: a quantidade numa unidade de conversão do produto (opcional; sem ela, como sempre).
  const unidade = unidadeDoCorpo(entrada);

  const payloadCanonico = {
    empresa_id: empresaId,
    produto_id: produtoId,
    local_origem_id: localOrigemId,
    quantidade,
    area_id: entrada.area_id ?? null,
    deposito_id: entrada.deposito_id ?? null,
    ponto_suplementacao_id: entrada.ponto_suplementacao_id ?? null,
    data_movimentacao: entrada.data_movimentacao ?? null,
    observacoes: entrada.observacoes ?? null,
    // D-PROD-282: a escolha de lotes só entra no fingerprint quando vem (o reenvio de antes continua casando).
    ...(lotesEscolhidos ? { lotes: lotesEscolhidos } : {}),
    // D-PROD-310: a unidade de conversão também só entra quando vem.
    ...unidadeNoFingerprint(unidade),
  };
  const fingerprint = fingerprintDePayload(payloadCanonico);

  // D-PROD-155 (§8.4): espera as travas que confirmar/cancelar seguram, mas só
  // até a resposta caber nos 20 s do navegador (TRANSACAO_CURTA): o formulário
  // antigo gera operation_id NOVO a cada envio, então um commit depois do aviso
  // de falha viraria segunda baixa no reenvio. Espera longa demais → 409
  // CONCURRENCY_CONFLICT definitivo (nada gravado, nem depois).
  return async (tx) => {
    const idem = await executarComIdempotencia(tx, {
      clienteId: cli,
      operationKey,
      tipoOperacao: TIPO_SAIDA,
      fingerprint,
      executar: async () => {
        await exigirEmpresaDoTenant(tx, cli, empresaId);
        const instante = dataMovimentacaoDeEntrada(entrada.data_movimentacao);
        if (!unidade) kgDeEntrada(entrada.quantidade); // sem conversão, o formato antes das travas, como sempre
        // D-PROD-161: local validado e travado ANTES do produto (a origem pode estar
        // inativa, para consumir o resto); o nome vem do banco, não do corpo.
        const locais = await exigirLocaisEstoque(tx, cli, [{ id: localOrigemId, field: 'local_origem_id', exigirAtivo: false }]);
        // D-PROD-155 (§3/§8.4): trava do produto (a MESMA chave do lançamento
        // financeiro) ANTES de ler produto e lotes.
        await travarProdutosEstoque(tx, cli, empresaId, [produtoId]);
        const produto = await exigirProdutoDaEmpresa(tx, cli, produtoId, empresaId);
        // D-PROD-371 (trava até a UE-3): o cocho conta em kg (g/cab/dia, %PV, capacidade e custo por kg). Produto com
        // estoque fora de KG (o SACO legado é KG; L segue como antes) não entra no cocho; nada foi gravado.
        const unidadeDoProduto = unidadeEstoqueEfetiva(produto);
        if (unidadeDoProduto !== 'KG' && unidadeDoProduto !== 'L') {
          throw unidadeInvalida('unidade_sem_peso', `o estoque deste produto está em ${unidadeDoProduto}, e o cocho ainda só conta produto com estoque em KG`, {
            field: 'produto_id', unidade_produto: unidadeDoProduto,
          });
        }
        // D-PROD-310: o cocho tira produto (uso "saída/venda" da conversão), como a saída manual.
        const { kg, colunas: colunasUnidade } = await quantidadeDoComando(tx, cli, produto, entrada, unidade, 'venda');
        const local = /** @type {{ id: string, nome: string }} */ (locais.get(localOrigemId));
        const saida = await aplicarSaida(tx, contexto, {
          empresaId,
          produto,
          local: { id: local.id, nome: local.nome },
          quantidadeKg: kg,
          instante,
          origem: { sistema: ORIGEM_SUPLEMENTACAO, operacaoId: null, tipoDetalhado: 'suplementacao', motivo: 'Baixa automática de suplementação' },
          numeroMovimento: numeroMovimentoProvisorio(),
          procedencia: true,
          contextoErro: { field: 'quantidade' },
          lotes: lotesEscolhidos,
          complemento: (plano) => ({
            area_vinculada_id: entrada.area_id ?? null,
            area_vinculada_nome: entrada.area_nome ?? null,
            tipo_vinculo: entrada.area_id ? 'area' : null,
            centro_custo_nome: entrada.area_nome ?? null,
            deposito_id: entrada.deposito_id ?? null,
            ponto_suplementacao_id: entrada.ponto_suplementacao_id ?? null,
            observacoes: comporObservacoes(entrada.observacoes, plano.fatias),
            custo_medio_antes: paraBanco(plano.custoMedioAntes, CASAS_CUSTO),
            custo_medio_depois: paraBanco(plano.custoMedioDepois, CASAS_CUSTO),
            ...colunasUnidade,
          }),
        });
        // Sequência de movimentos só no FIM (W24): não prende a numeração do tenant durante os efeitos.
        await numerarMovimentos(tx, cli, [saida.movimento.id]);
        const publico = comoPublico(await relerMovimento(tx, cli, saida.movimento.id));
        await registrarEvento(
          contexto,
          {
            acao: 'create',
            entidade: 'MovimentacaoEstoque',
            entidadeId: saida.movimento.id,
            dadosNovos: publico,
          },
          tx
        );

        const body = {
          committed: true,
          operation_id: operationKey,
          replay: false,
          movimentacao: publico,
          rateio: rateioLegado(/** @type {any[]} */ (saida.fatias)),
          // D-PROD-282 (revisão): lote vencido consumido pelo FEFO (ou escolhido) — aviso, nunca recusa.
          ...(saida.avisos?.length ? { avisos: saida.avisos } : {}),
        };
        return { httpStatus: 201, body };
      },
    });
    // D-PROD-268: o recibo da baixa continua `committed` depois do cancelamento do
    // lançamento do cocho (a reconciliação e o bloqueio da exclusão da compra o leem).
    // Reenviar a chave original dessa baixa não pode responder "baixada" com o retrato
    // antigo: se a saída foi estornada pelo cancelamento, recusa sem gravar nada.
    if (idem.replay) await recusarReplayDeSaidaEstornada(tx, cli, idem.body);
    return idem;
  };
};

/**
 * A baixa sozinha (o formato em dois pedidos: baixa e, depois, o lançamento). O app novo manda as duas juntas.
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {Record<string, unknown>} entrada
 */
export const comandoSaidaSuplementacao = async (contexto, entrada) => {
  const resultado = await emTransacao(TRANSACAO_CURTA, prepararSaidaSuplementacao(contexto, entrada));
  if (resultado.replay) {
    return { ...resultado.body, replay: true };
  }
  return resultado.body;
};

/**
 * D-PROD-268 — replay de uma saída de suplementação cujo lançamento de cocho foi
 * cancelado: 409 `SUPLEMENTACAO_REGISTRO_CANCELADO` (nada gravado).
 * @param {any} tx
 * @param {string} cli
 * @param {any} body  resposta guardada no recibo
 */
const recusarReplayDeSaidaEstornada = async (tx, cli, body) => {
  const id = body?.movimentacao?.id;
  if (typeof id !== 'string' || !id) return;
  const m = await tx.movimentacaoEstoque.findUnique({
    where: { cliente_id_id: { cliente_id: cli, id } },
    select: { id: true, status: true, movimento_filho_id: true },
  });
  if (!m || m.status !== 'Estornada' || !m.movimento_filho_id) return;
  const filho = await tx.movimentacaoEstoque.findUnique({
    where: { cliente_id_id: { cliente_id: cli, id: m.movimento_filho_id } },
    select: { tipo_detalhado: true },
  });
  if (filho?.tipo_detalhado !== 'estorno_suplementacao') return;
  throw new AppError(
    'SUPLEMENTACAO_REGISTRO_CANCELADO',
    'esta baixa foi estornada pelo cancelamento do lançamento do cocho; nada foi gravado agora',
    { details: { field: 'operation_id', reason: 'saida_estornada', movimentacao_id: m.id } }
  );
};

/**
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {Record<string, unknown>} entrada
 */
export const comandoTransferenciaEntreLocais = async (contexto, entrada) => {
  const auth = exigirAuthContext(contexto?.auth);
  const cli = auth.clienteId;
  const operationKey = exigirOperationId(String(entrada.operation_id ?? ''));
  const empresaId = String(entrada.empresa_id || '').trim();
  const produtoId = String(entrada.produto_id || '').trim();
  const localOrigemId = String(entrada.local_origem_id || '').trim();
  const localDestinoId = String(entrada.local_destino_id || '').trim();
  const quantidade = parseNumero(entrada.quantidade);
  const lotesEscolhidos = normalizarLotesEscolhidos(entrada.lotes);
  // D-PROD-310: a quantidade numa unidade de conversão do produto (opcional; sem ela, como sempre).
  const unidade = unidadeDoCorpo(entrada);

  if (localOrigemId === localDestinoId) {
    throw new AppError('REQUEST_VALIDATION_FAILED', 'Origem e destino devem ser distintos', {
      details: { field: 'local_destino_id', reason: 'invalid' },
    });
  }

  const payloadCanonico = {
    empresa_id: empresaId,
    produto_id: produtoId,
    local_origem_id: localOrigemId,
    local_destino_id: localDestinoId,
    quantidade,
    data_movimentacao: entrada.data_movimentacao ?? null,
    observacoes: entrada.observacoes ?? null,
    // D-PROD-282: a escolha de lotes só entra no fingerprint quando vem (o reenvio de antes continua casando).
    ...(lotesEscolhidos ? { lotes: lotesEscolhidos } : {}),
    // D-PROD-310: a unidade de conversão também só entra quando vem.
    ...unidadeNoFingerprint(unidade),
  };
  const fingerprint = fingerprintDePayload(payloadCanonico);

  // D-PROD-155 (§8.4): espera as travas que confirmar/cancelar seguram, mas só
  // até a resposta caber nos 20 s do navegador (TRANSACAO_CURTA): o formulário
  // antigo gera operation_id NOVO a cada envio, então um commit depois do aviso
  // de falha viraria segunda baixa no reenvio. Espera longa demais → 409
  // CONCURRENCY_CONFLICT definitivo (nada gravado, nem depois).
  const resultado = await emTransacao(TRANSACAO_CURTA, async (tx) => {
    const idem = await executarComIdempotencia(tx, {
      clienteId: cli,
      operationKey,
      tipoOperacao: TIPO_TRANSFERENCIA,
      fingerprint,
      executar: async () => {
        await exigirEmpresaDoTenant(tx, cli, empresaId);
        const instante = await instanteDaTransferencia(tx, cli, empresaId, entrada.data_movimentacao);
        if (!unidade) kgDeEntrada(entrada.quantidade); // sem conversão, o formato antes das travas, como sempre
        // D-PROD-161: origem e destino num único SELECT … FOR KEY SHARE em ordem
        // de id, antes do produto; destino tem de estar ativo.
        const locais = await exigirLocaisEstoque(tx, cli, [
          { id: localOrigemId, field: 'local_origem_id', exigirAtivo: false },
          { id: localDestinoId, field: 'local_destino_id', exigirAtivo: true },
        ]);
        // D-PROD-155 (§3/§8.4): mesma trava do produto antes de ler lotes.
        await travarProdutosEstoque(tx, cli, empresaId, [produtoId]);
        const produto = await exigirProdutoDaEmpresa(tx, cli, produtoId, empresaId);
        // D-PROD-310: a transferência não é compra nem venda: vale qualquer conversão ATIVA do produto.
        const { kg, colunas: colunasUnidade } = await quantidadeDoComando(tx, cli, produto, entrada, unidade, null);
        const origem = /** @type {{ id: string, nome: string }} */ (locais.get(localOrigemId));
        const destino = /** @type {{ id: string, nome: string }} */ (locais.get(localDestinoId));
        const t = await aplicarTransferenciaEstoque(tx, contexto, {
          empresaId,
          produto,
          origem: { id: origem.id, nome: origem.nome },
          destino: { id: destino.id, nome: destino.nome },
          quantidadeKg: kg,
          instante,
          numeros: { saida: numeroMovimentoProvisorio(), entrada: numeroMovimentoProvisorio() },
          contextoErro: { field: 'quantidade' },
          lotes: lotesEscolhidos,
          complemento: (plano) => ({
            observacoes: comporObservacoes(entrada.observacoes, plano.fatias),
            custo_medio_antes: paraBanco(plano.custoMedioAntes, CASAS_CUSTO),
            custo_medio_depois: paraBanco(plano.custoMedioDepois, CASAS_CUSTO),
            ...colunasUnidade, // D-PROD-310: nas duas pernas
          }),
        });
        // Saída = n, entrada = n + 1, reservados no FIM (W24).
        await numerarMovimentos(tx, cli, [t.saida.id, t.entrada.id]);
        const publicoSaida = comoPublico(await relerMovimento(tx, cli, t.saida.id));
        const publicoEntrada = comoPublico(await relerMovimento(tx, cli, t.entrada.id));
        await registrarEvento(
          contexto,
          {
            acao: 'create',
            entidade: 'MovimentacaoEstoque',
            entidadeId: t.saida.id,
            dadosNovos: publicoSaida,
          },
          tx
        );
        await registrarEvento(
          contexto,
          {
            acao: 'create',
            entidade: 'MovimentacaoEstoque',
            entidadeId: t.entrada.id,
            dadosNovos: publicoEntrada,
          },
          tx
        );

        const body = {
          committed: true,
          operation_id: operationKey,
          replay: false,
          movimentacao_saida: publicoSaida,
          movimentacao_entrada: publicoEntrada,
          rateio: rateioLegado(t.fatias),
        };
        return { httpStatus: 201, body };
      },
    });
    return idem;
  });

  if (resultado.replay) {
    return { ...resultado.body, replay: true };
  }
  return resultado.body;
};

/**
 * D-PROD-421 — TRANSFERÊNCIA DE VÁRIOS PRODUTOS entre os mesmos dois depósitos, numa transação só (tudo ou nada) e um
 * recibo idempotente. Cada produto vira o par de sempre (Saída `transferencia_enviada` + Entrada
 * `transferencia_recebida`, pelo motor); todas as pernas levam o id do grupo em `lancamento_origem_id`, que faz delas
 * um documento na lista de Movimentos. O mesmo produto pode vir em várias linhas (D-PROD-574): cada linha é aplicada em sequência.
 * @param {{requestId: string, auth: any}} contexto
 * @param {Record<string, any>} entrada { operation_id, empresa_id, local_origem_id, local_destino_id, data_movimentacao?,
 *   observacoes?, itens: [{ produto_id, quantidade? | unidade_lancamento + quantidade_lancamento, lotes? }] }
 */
export const comandoTransferenciaVarios = async (contexto, entrada) => {
  const auth = exigirAuthContext(contexto?.auth);
  const cli = auth.clienteId;
  const operationKey = exigirOperationId(String(entrada.operation_id ?? ''));
  const empresaId = String(entrada.empresa_id || '').trim();
  const localOrigemId = String(entrada.local_origem_id || '').trim();
  const localDestinoId = String(entrada.local_destino_id || '').trim();
  if (localOrigemId === localDestinoId) {
    throw new AppError('REQUEST_VALIDATION_FAILED', 'Origem e destino devem ser distintos', { details: { field: 'local_destino_id', reason: 'invalid' } });
  }
  const brutos = Array.isArray(entrada.itens) ? entrada.itens : [];
  if (!brutos.length || brutos.length > MAXIMO_ITENS_TRANSFERENCIA) {
    throw new AppError('REQUEST_VALIDATION_FAILED', `Informe de 1 a ${MAXIMO_ITENS_TRANSFERENCIA} produtos`, { details: { field: 'itens', reason: 'quantidade_de_itens' } });
  }
  const itens = brutos.map((i, linha) => ({
    linha,
    produtoId: String(i?.produto_id || '').trim(),
    corpo: i ?? {},
    quantidade: i?.quantidade === undefined || i?.quantidade === null ? null : parseNumero(i.quantidade),
    lotes: normalizarLotesEscolhidos(i?.lotes),
    unidade: unidadeDoCorpo(i ?? {}),
  }));
  for (const i of itens) {
    if (!i.produtoId) throw new AppError('REQUEST_VALIDATION_FAILED', 'Produto obrigatório', { details: { field: `itens[${i.linha}].produto_id`, reason: 'required', linha: i.linha } });
  }
  const fingerprint = fingerprintDePayload({
    empresa_id: empresaId, local_origem_id: localOrigemId, local_destino_id: localDestinoId,
    data_movimentacao: entrada.data_movimentacao ?? null, observacoes: entrada.observacoes ?? null,
    itens: itens.map((i) => ({ produto_id: i.produtoId, quantidade: i.quantidade, ...(i.lotes ? { lotes: i.lotes } : {}), ...unidadeNoFingerprint(i.unidade) })),
  });

  const resultado = await emTransacao(TRANSACAO_CURTA, async (tx) => executarComIdempotencia(tx, {
    clienteId: cli,
    operationKey,
    tipoOperacao: TIPO_TRANSFERENCIA_VARIOS,
    fingerprint,
    executar: async () => {
      await exigirEmpresaDoTenant(tx, cli, empresaId);
      const instante = await instanteDaTransferencia(tx, cli, empresaId, entrada.data_movimentacao);
      for (const i of itens) if (!i.unidade) kgDeEntrada(i.corpo.quantidade);
      const locais = await exigirLocaisEstoque(tx, cli, [
        { id: localOrigemId, field: 'local_origem_id', exigirAtivo: false },
        { id: localDestinoId, field: 'local_destino_id', exigirAtivo: true },
      ]);
      // Todos os produtos travados de uma vez (em ordem de id, pelo motor), antes de ler qualquer lote.
      await travarProdutosEstoque(tx, cli, empresaId, itens.map((i) => i.produtoId));
      const origem = /** @type {{ id: string, nome: string }} */ (locais.get(localOrigemId));
      const destino = /** @type {{ id: string, nome: string }} */ (locais.get(localDestinoId));
      const grupoId = `trg_${randomUUID()}`;
      const pares = [];
      for (const i of itens) {
        const produto = await exigirProdutoDaEmpresa(tx, cli, i.produtoId, empresaId);
        const { kg, colunas: colunasUnidade } = await quantidadeDoComando(tx, cli, produto, i.corpo, i.unidade, null);
        const t = await aplicarTransferenciaEstoque(tx, contexto, {
          empresaId,
          produto,
          origem: { id: origem.id, nome: origem.nome },
          destino: { id: destino.id, nome: destino.nome },
          quantidadeKg: kg,
          instante,
          grupoId,
          numeros: { saida: numeroMovimentoProvisorio(), entrada: numeroMovimentoProvisorio() },
          contextoErro: { field: `itens[${i.linha}].quantidade`, linha: i.linha },
          lotes: i.lotes,
          complemento: (plano) => ({
            observacoes: comporObservacoes(entrada.observacoes, plano.fatias),
            custo_medio_antes: paraBanco(plano.custoMedioAntes, CASAS_CUSTO),
            custo_medio_depois: paraBanco(plano.custoMedioDepois, CASAS_CUSTO),
            ...colunasUnidade,
          }),
        });
        pares.push(t);
      }
      // Numeração no FIM, na ordem das linhas (saída, entrada de cada produto).
      await numerarMovimentos(tx, cli, pares.flatMap((t) => [t.saida.id, t.entrada.id]));
      const publicos = [];
      for (const t of pares) {
        const s = comoPublico(await relerMovimento(tx, cli, t.saida.id));
        const e = comoPublico(await relerMovimento(tx, cli, t.entrada.id));
        await registrarEvento(contexto, { acao: 'create', entidade: 'MovimentacaoEstoque', entidadeId: t.saida.id, dadosNovos: s }, tx);
        await registrarEvento(contexto, { acao: 'create', entidade: 'MovimentacaoEstoque', entidadeId: t.entrada.id, dadosNovos: e }, tx);
        publicos.push({ movimentacao_saida: s, movimentacao_entrada: e, rateio: rateioLegado(t.fatias) });
      }
      return { httpStatus: 201, body: { committed: true, operation_id: operationKey, replay: false, grupo_id: grupoId, itens: publicos } };
    },
  }));
  return resultado.replay ? { ...resultado.body, replay: true } : resultado.body;
};
