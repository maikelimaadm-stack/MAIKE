/**
 * D-PROD-429 — lotes sem internet, etapa 1: os manejos do rebanho guardados no aparelho e enviados depois pelo motor.
 *
 *  Efeito no aparelho (puro, `aplicarManejosNoAparelho`):
 *   RA1 transferência para um pasto com o mesmo grupo: a origem perde, o destino soma (peso ponderado, procedência)
 *   RA2 transferência para um pasto sem o grupo: nasce um grupo com id provisório (referência ao resultado)
 *   RA3 morte/abate: sai dos grupos da categoria em ordem de id, só dos marcados; grupo zerado some
 *   RA4 nascimento: bezerros no grupo do sexo; peso desconhecido deixa o peso desconhecido
 *   RA5 pesagem e mudança de categoria (mantém o identificador; categoria de manejo nova)
 *   RA6 identificador: as cabeças passam para o grupo com o identificador novo
 *   RA7 o manejo seguinte num grupo que só existe no aparelho aplica em cima dele
 *   RA8 a chave do grupo não tem ponto; a resposta do servidor vira chave → id
 *   RA9 sem manejo, a mesma lista
 *  Pelo motor (`registrarComandoDoRebanho`):
 *   MB1 sem internet: fica no aparelho (nada vai ao servidor), na ordem dos pastos, e o mapa já conta com ele
 *   MB2 a internet volta: sobe com o MESMO código, sem os campos da tela; o efeito sai da visão
 *   MB3 o manejo seguinte no grupo novo espera o anterior e sobe com o id real
 *   MB4 com internet e recusa do servidor: o erro volta para a tela e nada fica na fila
 *   MB5 recusado depois, ao subir: "precisa de atenção" com a explicação, e não conta no mapa
 *   MB6 D-PROD-440: comando antigo na fila com `fechamentos` (app de antes da fatia 4): sobe só a transferência; o ciclo
 *       do cocho NÃO é fechado pelo app (o servidor trata as passagens)
 *   MB7 D-PROD-440: a transferência vai sem `fechamentos`; ao subir, o mapa relê também o cocho (eventos e linhas)
 */
import 'fake-indexeddb/auto';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const servidor = vi.hoisted(() => ({
  registrarManejoRebanho: vi.fn(),
  registrarBaixaRebanho: vi.fn(),
  registrarTransferenciaLedger: vi.fn(),
  registrarIdentificadorRebanho: vi.fn(),
}));
const supl = vi.hoisted(() => ({ aplicarFechamentoSeAindaAberto: vi.fn() }));
vi.mock('@/services/loteManejoService', () => servidor);
vi.mock('@/services/suplementacaoService', () => supl);

import {
  aplicarManejosNoAparelho,
  chaveDoGrupo,
  gruposDaResposta,
  combinarPesos,
} from '@/domain/rebanho/manejosNoAparelho';

const ref = (op, caminho) => `@@resultado:${op}:${caminho}`;
const BOI = 'Boi 25 a 36 meses';
const VACA = 'Vaca + 36 meses';

/** Grupo do servidor (como `GET /rebanho/posicoes`). */
const G = (id, area, categoria, qtd, extra = {}) => ({
  id,
  posicao_id: id,
  modelo: 'pasto_categoria',
  __posicao: true,
  empresa_id: 'e1',
  area_atual_id: area,
  area_atual_nome: `Pasto ${area}`,
  categoria,
  sexo: categoria.startsWith('Vaca') || categoria.startsWith('Bezerra') ? 'Fêmea' : 'Macho',
  categoria_manejo_id: null,
  quantidade_cabecas: qtd,
  peso_medio_kg: 400,
  origens: [{ origem_id: `o-${id}`, cabecas: qtd, rotulo: `Entrada ${id}` }],
  projecao_peso: { disponivel: true, peso_kg: 410 },
  nome: `Pasto ${area} · ${categoria}`,
  ...extra,
});

const aplicar = (grupos, ...manejos) =>
  aplicarManejosNoAparelho(
    grupos,
    manejos.map((payload, i) => ({ operationId: `op${i + 1}`, payload })),
    { referencia: ref }
  );
const porId = (lista) => Object.fromEntries(lista.map((g) => [g.id, g]));

describe('D-PROD-429 — efeito no aparelho (puro)', () => {
  it('RA1 transferência para um pasto com o mesmo grupo', () => {
    const grupos = [G('a1', 'A', BOI, 30, { origens: [{ origem_id: 'x', cabecas: 20 }, { origem_id: 'y', cabecas: 10 }] }), G('b1', 'B', BOI, 10, { peso_medio_kg: 300 })];
    const r = porId(
      aplicar(grupos, { comando: 'transferencia', corpo: { empresa_id: 'e1', area_destino_id: 'B', data_movimentacao: '2026-12-03T12:00:00.000Z', itens: [{ posicao_id: 'a1', quantidade: 15 }] } })
    );
    expect(r.a1.quantidade_cabecas).toBe(15);
    expect(r.b1.quantidade_cabecas).toBe(25);
    expect(r.b1.peso_medio_kg).toBe(360); // (10·300 + 15·400) / 25
    expect(r.b1.projecao_peso).toBeNull();
    expect(r.a1.projecao_peso).toEqual({ disponivel: true, peso_kg: 410 }); // o peso por cabeça da origem não muda
    expect(r.a1.origens).toEqual([{ origem_id: 'x', cabecas: 10 }, { origem_id: 'y', cabecas: 5 }]);
    expect(r.b1.origens).toEqual([{ origem_id: 'o-b1', cabecas: 10, rotulo: 'Entrada b1' }, { origem_id: 'x', cabecas: 10 }, { origem_id: 'y', cabecas: 5 }]);
    expect(r.a1._aguardandoEnvio && r.b1._aguardandoEnvio).toBe(true);
    expect(grupos[0].quantidade_cabecas).toBe(30); // a cópia do servidor não muda
  });

  it('RA2 transferência para um pasto sem o grupo: grupo novo com id provisório', () => {
    const lista = aplicar([G('a1', 'A', BOI, 30, { identificador_sigla: 'L7' })], {
      comando: 'transferencia',
      corpo: { empresa_id: 'e1', area_destino_id: 'C', data_movimentacao: '2026-12-03T12:00:00.000Z', itens: [{ posicao_id: 'a1', quantidade: 30 }] },
      tela: { area_destino_nome: 'Pasto C' },
    });
    expect(lista).toHaveLength(1); // a origem zerou e saiu
    const novo = lista[0];
    expect(novo.id).toBe(ref('op1', `grupos.${chaveDoGrupo('C', { categoria: BOI, sexo: 'Macho', identificador_sigla: 'L7' })}`));
    expect(novo).toMatchObject({ area_atual_id: 'C', quantidade_cabecas: 30, peso_medio_kg: 400, nome: `Pasto C · ${BOI} · L7`, _grupoNovoNoAparelho: true, status: 'Ativo' });
  });

  it('RA3 morte e abate: grupos da categoria em ordem de id, só os marcados; grupo zerado some', () => {
    const grupos = [G('a2', 'A', BOI, 5), G('a1', 'A', BOI, 3), G('a3', 'A', BOI, 9), G('b1', 'B', BOI, 50)];
    const r = aplicar(grupos, {
      comando: 'baixa',
      corpo: { tipo: 'Morte', empresa_id: 'e1', area_id: 'A', lotes_selecionados: ['a1', 'a2'], linhas: [{ categoria: BOI, quantidade: 6, causa_morte: 'Raio' }] },
    });
    const m = porId(r);
    expect(m.a1).toBeUndefined(); // 3 saíram do a1 (o menor id)
    expect(m.a2.quantidade_cabecas).toBe(2);
    expect(m.a3.quantidade_cabecas).toBe(9); // não marcado
    expect(m.b1.quantidade_cabecas).toBe(50); // outro pasto
  });

  it('RA4 nascimento: bezerros no grupo do sexo; peso desconhecido deixa o peso desconhecido', () => {
    const grupos = [G('a1', 'A', VACA, 40), G('a9', 'A', 'Bezerro 0 a 12 meses', 4, { peso_medio_kg: 80 })];
    const r = aplicar(grupos, {
      comando: 'manejo',
      corpo: {
        tipo: 'Nascimento',
        empresa_id: 'e1',
        area_id: 'A',
        data_movimentacao: '2026-12-03T12:00:00.000Z',
        linhas: [
          { sexo: 'Macho', categoria_mae: VACA, quantidade: 2, peso_medio_kg: 30 },
          { sexo: 'Fêmea', categoria_mae: VACA, quantidade: 3, peso_medio_kg: null },
        ],
      },
      tela: { area_nome: 'Pasto A' },
    });
    const m = porId(r);
    expect(m.a9.quantidade_cabecas).toBe(6);
    expect(m.a9.peso_medio_kg).toBeCloseTo((4 * 80 + 2 * 30) / 6, 4);
    const femeas = r.find((g) => g.categoria === 'Bezerra 0 a 12 meses');
    expect(femeas).toMatchObject({ quantidade_cabecas: 3, peso_medio_kg: null, sexo: 'Fêmea', _grupoNovoNoAparelho: true });
    expect(m.a1.quantidade_cabecas).toBe(40); // a mãe não sai
    expect(combinarPesos([[4, 80], [0, null]])).toBe(80); // quem não tem cabeça não conta
  });

  it('RA5 pesagem e mudança de categoria', () => {
    const grupos = [G('a1', 'A', 'Garrote 13 a 24 meses', 10, { identificador_sigla: 'G1', peso_medio_kg: 300 }), G('a2', 'A', BOI, 5)];
    const r = aplicar(
      grupos,
      { comando: 'manejo', corpo: { tipo: 'Pesagem', empresa_id: 'e1', area_id: 'A', modo_pesagem: 'por_lote', linhas: [{ lote_id: 'a2', peso_medio_kg: 455 }] } },
      {
        comando: 'manejo',
        corpo: {
          tipo: 'Mudança de Categoria',
          empresa_id: 'e1',
          area_id: 'A',
          linhas: [{ categoria_atual: 'Garrote 13 a 24 meses', categoria_nova: BOI, quantidade: 4, categoria_manejo_id_novo: 'cm9', peso_medio_kg: null }],
        },
        tela: { categorias_manejo_nome: { cm9: 'Boi magro' } },
      }
    );
    const m = porId(r);
    expect(m.a2).toMatchObject({ peso_medio_kg: 455, projecao_peso: null });
    expect(m.a1.quantidade_cabecas).toBe(6);
    const novo = r.find((g) => g._grupoNovoNoAparelho);
    // Mantém o identificador (G1): não é o grupo a2 (sem identificador).
    expect(novo).toMatchObject({ categoria: BOI, identificador_sigla: 'G1', categoria_manejo_id: 'cm9', categoria_manejo_nome: 'Boi magro', quantidade_cabecas: 4, peso_medio_kg: 300 });
  });

  it('RA6 identificador: as cabeças passam para o grupo com o identificador novo', () => {
    const r = aplicar([G('a1', 'A', BOI, 12)], {
      comando: 'identificador',
      corpo: { empresa_id: 'e1', posicao_id: 'a1', quantidade: 5, data_movimentacao: '2026-12-03', identificador: { nome: 'LOTE AZUL', sigla: 'AZ', cor: '#00f' } },
    });
    const m = porId(r);
    expect(m.a1.quantidade_cabecas).toBe(7);
    const novo = r.find((g) => g._grupoNovoNoAparelho);
    expect(novo).toMatchObject({ quantidade_cabecas: 5, identificador_sigla: 'AZ', identificador_cor: '#00f', nome: `Pasto A · ${BOI} · AZ` });
  });

  it('RA7 o manejo seguinte num grupo que só existe no aparelho aplica em cima dele', () => {
    const grupos = [G('a1', 'A', BOI, 20)];
    const idNovo = ref('op1', `grupos.${chaveDoGrupo('B', { categoria: BOI, sexo: 'Macho' })}`);
    const r = aplicar(
      grupos,
      { comando: 'transferencia', corpo: { empresa_id: 'e1', area_destino_id: 'B', itens: [{ posicao_id: 'a1', quantidade: 20 }] } },
      { comando: 'manejo', corpo: { tipo: 'Pesagem', empresa_id: 'e1', area_id: 'B', linhas: [{ lote_id: idNovo, peso_medio_kg: 470 }] } },
      { comando: 'baixa', corpo: { tipo: 'Abate', empresa_id: 'e1', area_id: 'B', linhas: [{ categoria: BOI, quantidade: 8 }] } }
    );
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ id: idNovo, quantidade_cabecas: 12, peso_medio_kg: 470 });
  });

  it('RA8 a chave do grupo não tem ponto; a resposta do servidor vira chave → id', () => {
    const chave = chaveDoGrupo('A.1', { categoria: 'Boi 2.5 anos', sexo: 'Macho', identificador_nome: 'Lote.X' });
    expect(chave).not.toMatch(/\./);
    const grupos = gruposDaResposta({ posicoes: [G('p9', 'C', BOI, 30), G('p0', 'C', BOI, 0)] });
    expect(grupos[chaveDoGrupo('C', { categoria: BOI, sexo: 'Macho' })]).toBe('p9');
    // Acento e caixa não mudam a chave (o servidor compara normalizado).
    expect(chaveDoGrupo('C', { categoria: 'boi 25 A 36 meses', sexo: 'macho' })).toBe(chaveDoGrupo('C', { categoria: BOI, sexo: 'Macho' }));
    expect(chaveDoGrupo('C', { categoria: 'Bezerra', sexo: 'Femea' })).toBe(chaveDoGrupo('C', { categoria: 'Bezerra', sexo: 'Fêmea' }));
  });

  it('RA9 sem manejo, a mesma lista', () => {
    const grupos = [G('a1', 'A', BOI, 20)];
    expect(aplicarManejosNoAparelho(grupos, [], { referencia: ref })).toBe(grupos);
  });
});

// ── Pelo motor ──────────────────────────────────────────────────────────────

const online = (v) => Object.defineProperty(window.navigator, 'onLine', { value: v, configurable: true });
const recusa = (code) => Object.assign(new Error(code), { code: 'API_OPERATION_FAILED', cause: { code } });

let motor;
let fila;
let svc;
let visao;

beforeEach(async () => {
  vi.resetModules();
  Object.values(servidor).forEach((f) => f.mockReset());
  supl.aplicarFechamentoSeAindaAberto.mockReset();
  online(true);
  motor = await import('@/lib/offline/sincronizacao/motorDeSincronizacao');
  const { criarFilaEmMemoria } = await import('@/lib/offline/sincronizacao/filaDeEnvio');
  fila = criarFilaEmMemoria();
  motor.configurarMotorDeSincronizacao({ porta: fila, agora: () => Date.parse('2026-12-03T12:00:00Z'), online: () => navigator.onLine !== false });
  motor.definirSessaoDaFila({ cliente_id: 'cli_A', usuario_id: 'usr_1' });
  svc = await import('@/services/manejoRebanhoService');
  visao = await import('@/services/rebanhoAguardandoEnvioService');
});

afterEach(() => {
  motor.definirSessaoDaFila(null);
  online(true);
});

const TRANSFERENCIA = { empresa_id: 'e1', area_destino_id: 'B', data_movimentacao: '2026-12-03T12:00:00.000Z', itens: [{ posicao_id: 'a1', quantidade: 10 }] };
const TELA = { rotulo: 'Transferência · 10 cab · Pasto A → Pasto B', areas: ['A', 'B'], area_destino_nome: 'Pasto B' };

describe('D-PROD-429 — pelo motor de sincronização', () => {
  it('MB1 sem internet: fica no aparelho, na ordem dos pastos, e o mapa já conta com ele', async () => {
    online(false);
    const r = await svc.registrarComandoDoRebanho('transferencia', TRANSFERENCIA, { empresaId: 'e1', tela: TELA });
    expect(r.aguardandoEnvio).toBe(true);
    expect(servidor.registrarTransferenciaLedger).not.toHaveBeenCalled();
    const itens = await fila.listar();
    expect(itens).toHaveLength(1);
    expect(itens[0]).toMatchObject({ tipo: 'rebanho.comando', rotulo: TELA.rotulo, recursos: ['rebanho:area:A', 'rebanho:area:B'] });
    expect(itens[0].payload.corpo.operation_id).toBeUndefined();

    const lista = await visao.comManejosDoRebanhoAguardando([G('a1', 'A', BOI, 30), G('b1', 'B', BOI, 5)], 'e1');
    expect(porId(lista).a1.quantidade_cabecas).toBe(20);
    expect(porId(lista).b1.quantidade_cabecas).toBe(15);
    // Outra fazenda não vê.
    expect(porId(await visao.comManejosDoRebanhoAguardando([G('a1', 'A', BOI, 30)], 'e2')).a1.quantidade_cabecas).toBe(30);
    expect(await visao.manejosDoRebanhoAguardando('e1')).toBe(1);
  });

  it('MB2 a internet volta: sobe com o MESMO código e sem os campos da tela; o efeito sai da visão', async () => {
    online(false);
    const { operationId } = await svc.registrarComandoDoRebanho('transferencia', TRANSFERENCIA, { empresaId: 'e1', tela: TELA });
    online(true);
    servidor.registrarTransferenciaLedger.mockResolvedValue({ movimentacao: { id: 'm1' }, posicoes: [G('a1', 'A', BOI, 20), G('b1', 'B', BOI, 15)], replay: false });
    await motor.sincronizar();
    expect(servidor.registrarTransferenciaLedger).toHaveBeenCalledTimes(1);
    expect(servidor.registrarTransferenciaLedger.mock.calls[0][0]).toEqual({ ...TRANSFERENCIA, operation_id: operationId });
    const [item] = await fila.listar();
    expect(item.estado).toBe('enviado');
    expect(item.resultado.grupos[chaveDoGrupo('B', { categoria: BOI, sexo: 'Macho' })]).toBe('b1');
    // Confirmado: a lista nova do servidor manda (não soma de novo).
    expect(porId(await visao.comManejosDoRebanhoAguardando([G('a1', 'A', BOI, 20), G('b1', 'B', BOI, 15)], 'e1')).b1.quantidade_cabecas).toBe(15);
  });

  it('MB3 o manejo seguinte no grupo novo espera o anterior e sobe com o id real', async () => {
    online(false);
    const { operationId: op1 } = await svc.registrarComandoDoRebanho(
      'transferencia',
      { ...TRANSFERENCIA, area_destino_id: 'C' },
      { empresaId: 'e1', tela: { ...TELA, areas: ['A', 'C'], area_destino_nome: 'Pasto C' } }
    );
    // A tela mostra o grupo novo com o id provisório; a pesagem dele usa esse id.
    const lista = await visao.comManejosDoRebanhoAguardando([G('a1', 'A', BOI, 30)], 'e1');
    const novo = lista.find((g) => g._grupoNovoNoAparelho);
    expect(novo.id).toContain(op1);
    await svc.registrarComandoDoRebanho(
      'manejo',
      { tipo: 'Pesagem', empresa_id: 'e1', area_id: 'C', data_movimentacao: '2026-12-03T12:00:00.000Z', modo_pesagem: 'por_lote', linhas: [{ lote_id: novo.id, peso_medio_kg: 470 }] },
      { empresaId: 'e1', tela: { rotulo: 'Pesagem · Pasto C' } }
    );
    expect(porId(await visao.comManejosDoRebanhoAguardando([G('a1', 'A', BOI, 30)], 'e1'))[novo.id].peso_medio_kg).toBe(470);

    online(true);
    servidor.registrarTransferenciaLedger.mockResolvedValue({ posicoes: [G('a1', 'A', BOI, 20), G('cNOVO', 'C', BOI, 10)] });
    servidor.registrarManejoRebanho.mockResolvedValue({ posicoes: [G('cNOVO', 'C', BOI, 10, { peso_medio_kg: 470 })] });
    await motor.sincronizar();
    await motor.sincronizar();
    expect(servidor.registrarManejoRebanho).toHaveBeenCalledTimes(1);
    expect(servidor.registrarManejoRebanho.mock.calls[0][0].linhas[0].lote_id).toBe('cNOVO');
    expect(servidor.registrarTransferenciaLedger.mock.invocationCallOrder[0]).toBeLessThan(servidor.registrarManejoRebanho.mock.invocationCallOrder[0]);
  });

  it('MB4 com internet e recusa do servidor: o erro volta para a tela e nada fica na fila', async () => {
    servidor.registrarBaixaRebanho.mockRejectedValue(recusa('BAIXA_SALDO_INSUFICIENTE'));
    const corpo = { tipo: 'Morte', empresa_id: 'e1', area_id: 'A', data_movimentacao: '2026-12-03T12:00:00.000Z', linhas: [{ categoria: BOI, quantidade: 99, causa_morte: 'Raio' }] };
    const erro = await svc.registrarComandoDoRebanho('baixa', corpo, { empresaId: 'e1' }).catch((e) => e);
    expect(svc.mensagemDaTransferenciaLedger(erro)).toMatch(/Nada foi baixado/);
    expect(await fila.listar()).toHaveLength(0);
  });

  it('MB5 recusado depois, ao subir: "precisa de atenção" com a explicação, e não conta no mapa', async () => {
    online(false);
    const corpo = { tipo: 'Morte', empresa_id: 'e1', area_id: 'A', data_movimentacao: '2026-12-03T12:00:00.000Z', linhas: [{ categoria: BOI, quantidade: 3, causa_morte: 'Raio' }] };
    await svc.registrarComandoDoRebanho('baixa', corpo, { empresaId: 'e1', tela: { rotulo: 'Morte · 3 cab · Pasto A' } });
    expect(porId(await visao.comManejosDoRebanhoAguardando([G('a1', 'A', BOI, 30)], 'e1')).a1.quantidade_cabecas).toBe(27);
    online(true);
    servidor.registrarBaixaRebanho.mockRejectedValue(recusa('BAIXA_SALDO_INSUFICIENTE'));
    await motor.sincronizar();
    const [item] = await fila.listar();
    expect(item.estado).toBe('atencao');
    expect(item.ultimo_erro.mensagem).toMatch(/não tem cabeças suficientes/);
    expect(porId(await visao.comManejosDoRebanhoAguardando([G('a1', 'A', BOI, 30)], 'e1')).a1.quantidade_cabecas).toBe(30);
  });

  it('MB6 D-PROD-440: comando antigo na fila com `fechamentos` → sobe só a transferência; o ciclo do cocho não é fechado', async () => {
    online(false);
    // Guardado por um app de antes da fatia 4 (o payload ainda leva o fechamento calculado no aparelho).
    const fechamento = { eventoId: 'ev1', ponto_nome: 'Cocho 1', patchEvento: {}, patchesDeLote: [] };
    const { TIPO_COMANDO_REBANHO } = await import('@/lib/offline/sincronizacao/tiposDeEnvio');
    await motor.enviarOuGuardar(TIPO_COMANDO_REBANHO, { comando: 'transferencia', corpo: TRANSFERENCIA, tela: TELA, fechamentos: [fechamento] }, { empresaId: 'e1' });
    online(true);
    servidor.registrarTransferenciaLedger.mockResolvedValue({ movimentacao: { id: 'm1' }, posicoes: [G('a1', 'A', BOI, 20), G('b1', 'B', BOI, 15)] });
    await motor.sincronizar();
    expect(servidor.registrarTransferenciaLedger).toHaveBeenCalledTimes(1);
    expect(servidor.registrarTransferenciaLedger.mock.calls[0][0]).not.toHaveProperty('fechamentos');
    expect(supl.aplicarFechamentoSeAindaAberto).not.toHaveBeenCalled();
    const [item] = await fila.listar();
    expect(item.estado).toBe('enviado');
    expect(item.resultado).not.toHaveProperty('fechamento_consumo');
  });

  it('MB7 D-PROD-440: a transferência vai sem `fechamentos`; ao subir, o mapa relê também o cocho', async () => {
    online(false);
    // Mesmo que alguém ainda passe `fechamentos` (chamada antiga), não entra no que fica no aparelho.
    await svc.registrarComandoDoRebanho('transferencia', TRANSFERENCIA, { empresaId: 'e1', tela: TELA, fechamentos: [{ eventoId: 'ev1' }] });
    const [guardado] = await fila.listar();
    expect(guardado.payload).not.toHaveProperty('fechamentos');
    const relidos = [];
    const ouvir = (e) => relidos.push(...(e.detail?.atualizar ?? []));
    window.addEventListener(motor.EVENTO_FILA_DE_ENVIO, ouvir);
    try {
      online(true);
      servidor.registrarTransferenciaLedger.mockResolvedValue({ movimentacao: { id: 'm1' }, posicoes: [] });
      await motor.sincronizar();
    } finally {
      window.removeEventListener(motor.EVENTO_FILA_DE_ENVIO, ouvir);
    }
    expect(relidos).toEqual(expect.arrayContaining(['lotes', 'eventosSuplementacao', 'suplementacaoLote']));
    expect(supl.aplicarFechamentoSeAindaAberto).not.toHaveBeenCalled();
  });
});
