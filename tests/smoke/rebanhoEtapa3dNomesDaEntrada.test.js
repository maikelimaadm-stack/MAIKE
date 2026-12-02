/**
 * D-PROD-415 — rebanho, etapa 3D: o app usa os nomes novos da entrada de animais (`numero_entrada`, `tipo`,
 * `area_destino_*`); as pontes do aparelho leem o que foi guardado antes desta versão (cópia da lista, item na fila
 * sem internet, configuração de tela).
 */
import { describe, it, expect } from 'vitest';
import { comNomesNovosDaEntrada, configuracaoDeTelaComNomesNovos, idDoCampoNovo } from '@/domain/rebanho/nomesDaEntrada';
import { corpoDeEnvio } from '@/apis/lotes/loteNativePort';
import { rotuloDaEntrada } from '@/domain/rebanho/compraDaEntrada';

describe('etapa 3D — nomes da entrada no app', () => {
  it('registro guardado antes (só nomes antigos) ganha os nomes novos; o registro novo fica o mesmo objeto', () => {
    const antigo = { id: '1', numero_lote: '7', motivo_entrada: 'Compra', area_entrada_id: 'a', area_entrada_nome: 'PASTO 4' };
    expect(comNomesNovosDaEntrada(antigo)).toEqual({ ...antigo, numero_entrada: '7', tipo: 'Compra', area_destino_id: 'a', area_destino_nome: 'PASTO 4' });
    const novo = { id: '2', numero_entrada: '8', tipo: 'Ajuste', numero_lote: '8', motivo_entrada: 'Ajuste' };
    expect(comNomesNovosDaEntrada(novo)).toBe(novo);
    expect(comNomesNovosDaEntrada(null)).toBe(null);
  });

  it('item que já estava na fila sem internet (nomes antigos) sai com os nomes novos no corpo', () => {
    const daFila = { empresa_id: 'e', motivo_entrada: 'Compra', area_entrada_id: 'a', data_entrada: '2026-10-10' };
    const corpo = corpoDeEnvio(comNomesNovosDaEntrada(daFila), ['empresa_id', 'tipo', 'area_destino_id', 'data_entrada']);
    expect(corpo).toEqual({ empresa_id: 'e', tipo: 'Compra', area_destino_id: 'a', data_entrada: '2026-10-10' });
  });

  it('configuração de tela salva antes cita os ids antigos: vira os novos; texto inválido → null', () => {
    const salvo = JSON.stringify({
      layout: { principal: ['rotulo', 'numero_lote', 'data_entrada'], geral: ['setor_id', 'area_entrada_id'], compra: ['motivo_entrada'] },
      hiddenFieldIds: ['area_entrada_nome'],
      visibilityRules: { chave_nfe: { sourceFieldId: 'motivo_entrada' } },
    });
    expect(configuracaoDeTelaComNomesNovos(salvo)).toEqual({
      layout: { principal: ['rotulo', 'numero_entrada', 'data_entrada'], geral: ['setor_id', 'area_destino_id'], compra: ['tipo'] },
      hiddenFieldIds: ['area_destino_nome'],
      visibilityRules: { chave_nfe: { sourceFieldId: 'tipo' } },
    });
    expect(configuracaoDeTelaComNomesNovos(null)).toBe(null);
    expect(configuracaoDeTelaComNomesNovos('{x')).toBe(null);
    expect(idDoCampoNovo('motivo_entrada')).toBe('tipo');
    expect(idDoCampoNovo('setor_id')).toBe('setor_id');
  });

  it('o rótulo da entrada lê os nomes novos', () => {
    expect(rotuloDaEntrada({ tipo: 'Saldo inicial', numero_entrada: '12', data_entrada: '2026-08-10' })).toBe('Saldo inicial · Nº 12 · 10/08/2026');
  });
});
