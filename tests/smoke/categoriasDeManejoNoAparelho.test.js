/**
 * Duas categorias de manejo da mesma faixa oficial ("Bezerro 0 a 8" e "Bezerro 9 a 12") sem internet: no servidor são
 * dois grupos; o aparelho não pode juntá-las nem esconder a mudança de uma para a outra. As filas guardadas pelo app
 * de antes (chave sem a categoria de manejo) continuam subindo.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const servidor = vi.hoisted(() => ({
  registrarManejoRebanho: vi.fn(),
  registrarBaixaRebanho: vi.fn(),
  registrarTransferenciaLedger: vi.fn(),
  registrarIdentificadorRebanho: vi.fn(),
}));
vi.mock('@/services/loteManejoService', () => servidor);

import { aplicarManejosNoAparelho, chaveDoGrupo, gruposDaResposta } from '@/domain/rebanho/manejosNoAparelho';

const BEZ = 'Bezerro 0 a 12 meses';
const ref = (op, caminho) => `@@resultado:${op}:${caminho}`;
const G = (id, area, cm, cab, extra = {}) => ({
  id, posicao_id: id, modelo: 'pasto_categoria', __posicao: true, empresa_id: 'e1', area_atual_id: area, area_atual_nome: area,
  categoria: BEZ, sexo: 'Macho', categoria_manejo_id: cm, categoria_manejo_nome: cm, quantidade_cabecas: cab, peso_medio_kg: 100,
  status: 'Ativo', origens: [{ origem_id: `o-${id}`, cabecas: cab }], ...extra,
});
const aplicar = (grupos, ...payloads) =>
  aplicarManejosNoAparelho(grupos, payloads.map((payload, i) => ({ operationId: `op${i + 1}`, payload })), { referencia: ref });
const resumo = (l) => l.map((g) => [g.area_atual_id, g.categoria_manejo_id, g.quantidade_cabecas]).sort();
const mover = (destino, itens) => ({ comando: 'transferencia', corpo: { empresa_id: 'e1', area_destino_id: destino, itens }, tela: { areas: ['A', destino], area_destino_nome: destino } });
const mudar = (linha) => ({ comando: 'manejo', corpo: { tipo: 'Mudança de Categoria', empresa_id: 'e1', area_id: 'A', linhas: [{ categoria_atual: BEZ, categoria_nova: BEZ, ...linha }] } });
/** A chave que o app de antes gravava (sem a categoria de manejo). */
const chaveDeAntes = (area) => chaveDoGrupo(area, { categoria: BEZ, sexo: 'Macho' });

const DUAS = [G('g1', 'A', 'MAMANDO', 10), G('g2', 'A', 'DESMAMA', 5)];
const MOVE_AS_DUAS = mover('B', [{ posicao_id: 'g1', quantidade: 10 }, { posicao_id: 'g2', quantidade: 5 }]);
const RESPOSTA = { posicoes: [G('g1', 'A', 'MAMANDO', 0), G('g2', 'A', 'DESMAMA', 0), G('real1', 'B', 'MAMANDO', 10), G('real2', 'B', 'DESMAMA', 5)] };
const caminhoDe = (id) => id.split(':').slice(2).join(':').replace('grupos.', '');

describe('categorias de manejo da mesma faixa no aparelho', () => {
  it('mudar de uma categoria para a outra aparece na lista', () => {
    const r = aplicar([DUAS[0]], mudar({ categoria_manejo_id_atual: 'MAMANDO', categoria_manejo_id_novo: 'DESMAMA', quantidade: 4 }));
    expect(resumo(r)).toEqual([['A', 'DESMAMA', 4], ['A', 'MAMANDO', 6]]);
  });

  it('a mudança tira só da categoria do cadastro escolhida, como o servidor', () => {
    const r = aplicar([DUAS[0], DUAS[1], G('g3', 'A', 'APARTADO', 1)], mudar({ categoria_manejo_id_atual: 'DESMAMA', categoria_manejo_id_novo: 'APARTADO', quantidade: 5 }));
    expect(resumo(r)).toEqual([['A', 'APARTADO', 6], ['A', 'MAMANDO', 10]]);
  });

  it('mover as duas para um pasto vazio mantém dois grupos, e cada um recebe o id do grupo certo do servidor', () => {
    const r = aplicar(DUAS, MOVE_AS_DUAS);
    expect(resumo(r)).toEqual([['B', 'DESMAMA', 5], ['B', 'MAMANDO', 10]]);
    const ids = gruposDaResposta(RESPOSTA);
    const doServidor = Object.fromEntries(r.map((g) => [g.categoria_manejo_id, ids[caminhoDe(g.id)]]));
    expect(doServidor).toEqual({ MAMANDO: 'real1', DESMAMA: 'real2' });
  });

  it('mover para um pasto que já tem a outra categoria não junta as duas; a mesma categoria continua juntando', () => {
    const r = aplicar([DUAS[0], G('b1', 'B', 'DESMAMA', 7), G('c1', 'C', 'MAMANDO', 3)], mover('B', [{ posicao_id: 'g1', quantidade: 4 }]), mover('C', [{ posicao_id: 'g1', quantidade: 6 }]));
    expect(resumo(r)).toEqual([['B', 'DESMAMA', 7], ['B', 'MAMANDO', 4], ['C', 'MAMANDO', 9]]);
    expect(r.find((g) => g.area_atual_id === 'C').id).toBe('c1');
  });

  it('grupo sem categoria de manejo não entra no grupo que tem uma (no servidor são dois)', () => {
    const r = aplicar([G('g0', 'A', null, 8), G('b1', 'B', 'DESMAMA', 7)], mover('B', [{ posicao_id: 'g0', quantidade: 8 }]));
    expect(resumo(r)).toEqual([['B', 'DESMAMA', 7], ['B', null, 8]].sort());
    const ids = gruposDaResposta({ posicoes: [G('b1', 'B', 'DESMAMA', 7), G('nova', 'B', null, 8)] });
    expect(ids[caminhoDe(r.find((g) => g.categoria_manejo_id === null).id)]).toBe('nova');
  });

  it('nascimento (a categoria é o servidor que escolhe): entra no grupo que há e, sem grupo, o manejo seguinte acha o id', () => {
    const nascer = { comando: 'manejo', corpo: { tipo: 'Nascimento', empresa_id: 'e1', area_id: 'A', linhas: [{ sexo: 'Macho', categoria_mae: 'Vaca + 36 meses', quantidade: 2, peso_medio_kg: 30 }] } };
    expect(resumo(aplicar([DUAS[0]], nascer))).toEqual([['A', 'MAMANDO', 12]]);
    const [novo] = aplicar([], nascer);
    expect(gruposDaResposta({ posicoes: [G('n1', 'A', 'MAMANDO', 2)] })[caminhoDe(novo.id)]).toBe('n1');
    // E movido antes de subir: a categoria segue sem se saber, e o id do pasto novo também é achado.
    const [movido] = aplicar([], nascer, mover('B', [{ posicao_id: novo.id, quantidade: 2 }]));
    expect(movido).toMatchObject({ area_atual_id: 'B', quantidade_cabecas: 2 });
    expect(gruposDaResposta({ posicoes: [G('n1', 'A', 'MAMANDO', 0), G('n2', 'B', 'MAMANDO', 2)] })[caminhoDe(movido.id)]).toBe('n2');
  });
});

describe('fila guardada pelo app de antes (chave sem a categoria)', () => {
  it('o manejo seguinte que cita o grupo pela chave antiga continua aparecendo no mapa', () => {
    const antigo = ref('op1', `grupos.${chaveDeAntes('B')}`);
    const r = aplicar([DUAS[0]], mover('B', [{ posicao_id: 'g1', quantidade: 10 }]), mover('C', [{ posicao_id: antigo, quantidade: 4 }]));
    expect(resumo(r)).toEqual([['B', 'MAMANDO', 6], ['C', 'MAMANDO', 4]]);
  });

  it('a resposta do servidor também responde pela chave antiga; com duas categorias com cabeças ela não escolhe uma', () => {
    expect(gruposDaResposta({ posicoes: [G('x0', 'B', 'DESMAMA', 0), G('x1', 'B', 'MAMANDO', 10)] })[chaveDeAntes('B')]).toBe('x1');
    expect(gruposDaResposta(RESPOSTA)[chaveDeAntes('B')]).toBeUndefined();
  });
});

describe('pelo motor de sincronização', () => {
  let motor;
  let fila;
  let svc;
  let visao;
  const online = (v) => Object.defineProperty(window.navigator, 'onLine', { value: v, configurable: true });

  beforeEach(async () => {
    vi.resetModules();
    Object.values(servidor).forEach((f) => f.mockReset());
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

  it('mover as duas e mover de novo sem internet: o segundo manejo sobe com o grupo de cada categoria', async () => {
    online(false);
    const primeiro = mover('B', MOVE_AS_DUAS.corpo.itens);
    await svc.registrarComandoDoRebanho('transferencia', primeiro.corpo, { empresaId: 'e1', tela: primeiro.tela });
    const noB = await visao.comManejosDoRebanhoAguardando(DUAS, 'e1');
    const segundo = mover('C', noB.map((g) => ({ posicao_id: g.id, quantidade: g.quantidade_cabecas })));
    await svc.registrarComandoDoRebanho('transferencia', segundo.corpo, { empresaId: 'e1', tela: { areas: ['B', 'C'], area_destino_nome: 'C' } });
    online(true);
    servidor.registrarTransferenciaLedger.mockResolvedValueOnce(RESPOSTA).mockResolvedValue({ posicoes: [] });
    await motor.sincronizar();
    expect(servidor.registrarTransferenciaLedger.mock.calls[1][0].itens).toEqual(
      expect.arrayContaining([{ posicao_id: 'real1', quantidade: 10 }, { posicao_id: 'real2', quantidade: 5 }])
    );
    expect((await fila.listar()).every((i) => i.estado === 'enviado')).toBe(true);
  });

  it('fila antiga que juntou as duas categorias: o segundo manejo pede atenção em vez de tirar da categoria errada', async () => {
    online(false);
    const primeiro = mover('B', MOVE_AS_DUAS.corpo.itens);
    const { operationId } = await svc.registrarComandoDoRebanho('transferencia', primeiro.corpo, { empresaId: 'e1', tela: primeiro.tela });
    const antigo = ref(operationId, `grupos.${chaveDeAntes('B')}`);
    await svc.registrarComandoDoRebanho('transferencia', mover('C', [{ posicao_id: antigo, quantidade: 4 }]).corpo, { empresaId: 'e1', tela: { areas: ['B', 'C'] } });
    online(true);
    servidor.registrarTransferenciaLedger.mockResolvedValue(RESPOSTA);
    await motor.sincronizar();
    expect(servidor.registrarTransferenciaLedger).toHaveBeenCalledTimes(1);
    expect((await fila.listar()).map((i) => i.estado).sort()).toEqual(['atencao', 'enviado']);
  });
});
