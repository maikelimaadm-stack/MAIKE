/** O uso sem internet do MAK Studio pelo motor de sincronização REAL do MAIKE; servidor e banco são de teste. */
import { beforeEach, describe, expect, it } from 'vitest';
import {
  configurarMotorDeSincronizacao, definirSessaoDaFila, enviarOuGuardar, referenciaAoResultado, registrarTipoDeEnvio, registrosDoAparelhoDoTipo, resumoDaFila, sincronizar, tentarDeNovo,
} from '@/lib/offline/sincronizacao/motorDeSincronizacao';
import { criarFilaEmMemoria } from '@/lib/offline/sincronizacao/filaDeEnvio';
import { API_ERROR_CODES, ApiError } from '@/apis/_core/ApiError';
import { TIPO_DE_ENVIO, comOsDoAparelho, montarEnvio, tipoDeEnvioDoStudio } from '../../compartilhado/makStudio/index.js';
import { CATALOGO_DO_MAIKE } from '../../compartilhado/makStudio/hospedeiro/maike.js';
import { criarArmazemEmMemoria, criarServicoDeDefinicoes, criarServicoDeRegistros } from '../../compartilhado/makStudio/servico/index.js';
import { saidaDeMadeira } from '../apoio/definicoesDeTeste.js';

const FOTO = `/9j/${'A'.repeat(396)}`;
const pessoa = {
  clienteId: 'cli_1', usuario: { id: 'usr_1', rotulo: 'Ana' }, construtor: ['visualizar', 'configurar', 'publicar'], podeNaEmpresa: () => true,
  acoesDoModulo: () => ['visualizar', 'novo', 'editar', 'excluir', 'confirmar', 'cancelar', 'aprovar'], gruposDoModulo: () => null,
};
let rede; let perderResposta; let relogio; let fila; let defs; let regs; let armazem; let envios;

/** Abre o app: o motor começa do zero, com a MESMA fila guardada no aparelho. */
const abrirApp = () => {
  configurarMotorDeSincronizacao({ porta: fila, agora: () => relogio, online: () => rede, sorteio: () => 0 });
  definirSessaoDaFila({ cliente_id: 'cli_1', usuario_id: 'usr_1' });
  registrarTipoDeEnvio(tipoDeEnvioDoStudio({
    enviar: async (c) => {
      if (!rede) throw new ApiError(API_ERROR_CODES.PROVIDER_UNAVAILABLE, { operation: 't', resource: 'T' });
      envios += 1;
      const r = await regs.executar(pessoa, structuredClone(c)).catch((e) => { throw new ApiError(API_ERROR_CODES.INVALID_ARGUMENT, { operation: 't', resource: 'T', cause: { code: e.codigo } }); });
      if (perderResposta) { perderResposta = false; throw new ApiError(API_ERROR_CODES.PROVIDER_UNAVAILABLE, { operation: 't', resource: 'T' }); }
      return r;
    },
    versaoAtual: async (p) => (await regs.ler(pessoa, p)).registro.versao,
  }));
};
beforeEach(() => {
  rede = true; perderResposta = false; envios = 0; relogio = Date.parse('2026-12-22T12:00:00Z'); fila = criarFilaEmMemoria(); armazem = criarArmazemEmMemoria();
  let n = 0;
  const porta = { catalogo: CATALOGO_DO_MAIKE, agora: () => new Date(relogio).toISOString(), hoje: (_e, i) => i.slice(0, 10), novoId: () => `mod_${(n += 1)}`, transacao: armazem.transacao, lerCadastro: async () => null };
  defs = criarServicoDeDefinicoes(porta); regs = criarServicoDeRegistros(porta);
  abrirApp();
});
const baixar = async () => (await defs.disponiveis(pessoa, { empresa_id: 'e1', ambiente: 'teste' }))[0];
const fazer = async (modulo, acao, registro, valores, extra = {}) => {
  relogio += 1000;
  const pendentes = await registrosDoAparelhoDoTipo(TIPO_DE_ENVIO);
  return enviarOuGuardar(TIPO_DE_ENVIO, montarEnvio({ acao, modulo, empresa_id: 'e1', ambiente: 'teste', registro, valores, agora: new Date(relogio).toISOString(), aparelho: 'cel-1', usuario_id: 'usr_1', ...extra }, { pendentes, referenciar: referenciaAoResultado }), { empresaId: 'e1' });
};
const naTela = async (modulo) => {
  const doServidor = rede ? (await regs.listar(pessoa, { modulo_id: modulo.id, empresa_id: 'e1', ambiente: 'teste' })).registros : [];
  return comOsDoAparelho(modulo.documento, doServidor, await registrosDoAparelhoDoTipo(TIPO_DE_ENVIO), { hoje: '2026-12-22', usuario: pessoa.usuario, online: rede });
};
const noServidor = async (modulo) => (await regs.listar(pessoa, { modulo_id: modulo.id, empresa_id: 'e1', ambiente: 'teste' })).registros;
const publicar = async () => {
  const { definicao: d } = await defs.criar(pessoa, { documento: saidaDeMadeira() });
  return (await defs.publicar(pessoa, { id: d.id, versao: 1, para: 'teste' })).definicao;
};
const valores = { c_motorista: 'João', c_especie: 'o_teca', c_quantidade: '30.5', c_preco: '250.10', c_destino: 'Serraria', c_foto: [{ arquivo_id: 'f1', nome: 'carga.jpg', mime: 'image/jpeg', tamanho: 300 }] };
const arquivos = [{ arquivo_id: 'f1', mime: 'image/jpeg', conteudo: FOTO }];

describe('MAK Studio sem internet', () => {
  it('cria, altera e confirma sem sinal; fecha e abre o app; ao voltar sobe na ordem e sem repetir', async () => {
    await publicar();
    const m = await baixar();
    rede = false;
    expect((await fazer(m, 'criar', { id: 'r1' }, valores, { arquivos })).estado).toBe('aguardando');
    await fazer(m, 'alterar', { id: 'r1' }, { c_quantidade: '61.5' });
    await fazer(m, 'confirmar', { id: 'r1' });
    expect(await naTela(m)).toMatchObject([{ id: 'r1', numero: null, situacao: 'aguardando_aprovacao', _estado: 'local', valores: { c_total: '15381.15' } }]);

    abrirApp();
    expect(await naTela(m)).toHaveLength(1);
    rede = true;
    perderResposta = true;
    await sincronizar();
    relogio += 10 * 60 * 1000;
    await sincronizar();
    await sincronizar();
    expect(envios).toBe(4);
    const [r, ...outros] = await noServidor(m);
    expect(outros).toEqual([]);
    expect(r).toMatchObject({ id: 'r1', numero: 1, versao: 3, situacao: 'aguardando_aprovacao', valores: { c_quantidade: '61.5', c_total: '15381.15' } });
    expect(armazem.ver('cli_1').arquivos.f1).toMatchObject({ registro_id: 'r1', mime: 'image/jpeg' });
    expect(await naTela(m)).toHaveLength(1);
    expect((await resumoDaFila()).itens).toEqual([]);
  });
  it('a definição muda enquanto o celular está sem sinal: o registro entra e pede o que falta', async () => {
    let d = await publicar();
    const m = await baixar();
    rede = false;
    await fazer(m, 'criar', { id: 'r1' }, { ...valores, c_foto: undefined });
    d = (await defs.alterar(pessoa, { id: d.id, versao: d.versao, alteracoes: [{ op: 'adicionar_campo', campo: { id: 'c_nota', tipo: 'codigo', rotulo: 'Nota', obrigatorio: true } }, { op: 'remover_campo', campo: 'c_destino' }] })).definicao;
    await defs.publicar(pessoa, { id: d.id, versao: d.versao, para: 'teste' });
    rede = true;
    await sincronizar();
    const nova = await baixar();
    expect(nova.versao).toBe(2);
    expect(await naTela(nova)).toMatchObject([{ id: 'r1', revisar: ['c_nota'], _estado: 'necessita_revisao', versao_criacao: 1, valores: { c_destino: 'Serraria' } }]);
  });
  it('dois celulares no mesmo registro: o segundo vira conflito, nada se perde e a pessoa decide', async () => {
    await publicar();
    const m = await baixar();
    await fazer(m, 'criar', { id: 'r1' }, valores, { arquivos });
    const visto = (await noServidor(m))[0];
    rede = false;
    await fazer(m, 'alterar', visto, { c_destino: 'Porto' });
    rede = true;
    await regs.executar(pessoa, { operation_id: 'do-outro', acao: 'alterar', modulo_id: m.id, versao_definicao: 1, empresa_id: 'e1', ambiente: 'teste', registro_id: 'r1', versao_registro: 1, valores: { c_destino: 'Usina' } });
    await sincronizar();
    const [item] = (await resumoDaFila()).itens;
    expect(item).toMatchObject({ estado: 'atencao', ultimo_erro: { codigo: 'registro_desatualizado' } });
    expect((await noServidor(m))[0].valores.c_destino).toBe('Usina');
    expect(await tentarDeNovo(item.id)).toBe(true);
    await sincronizar();
    expect((await noServidor(m))[0]).toMatchObject({ versao: 3, valores: { c_destino: 'Porto' } });
  });
  it('foto que não chega inteira ou de outro tipo é recusada, sem registro pela metade', async () => {
    await publicar();
    const m = await baixar();
    await expect(fazer(m, 'criar', { id: 'r1' }, valores, { arquivos: [{ ...arquivos[0], conteudo: 'PHN2Zz48L3N2Zz4=' }] })).rejects.toMatchObject({ cause: { code: 'registro_invalido' } });
    await expect(fazer(m, 'criar', { id: 'r2' }, valores)).rejects.toMatchObject({ cause: { code: 'registro_invalido' } });
    expect(await noServidor(m)).toEqual([]);
  });
  it('módulo desativado enquanto estava sem sinal: fica no aparelho com o motivo', async () => {
    const d = await publicar();
    const m = await baixar();
    rede = false;
    await fazer(m, 'criar', { id: 'r1' }, valores, { arquivos });
    await defs.mudarSituacao(pessoa, { id: d.id, versao: d.versao, situacao: 'desativado' });
    rede = true;
    await sincronizar();
    expect((await resumoDaFila()).itens).toMatchObject([{ estado: 'atencao', ultimo_erro: { codigo: 'modulo_indisponivel' } }]);
  });
});
