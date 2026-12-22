/**
 * D-PROD-671 (Estoque × Financeiro, etapa 05; J21) — a `operation_id` do "Novo movimento" do Estoque guardada no
 * aparelho: o reenvio do MESMO conteúdo depois de recarregar a tela usa a mesma chave (o servidor devolve o replay);
 * conteúdo diferente, outra fazenda ou outro documento em edição = chave nova; o sucesso limpa a pendência.
 */
import { describe, expect, it } from 'vitest';
import { impressaoDoConteudo, limparOperacaoPersistente, operacaoPersistente } from '@/lib/operacaoPendenteEstoque';

/** Storage em memória (o mesmo "aparelho" entre duas montagens da tela). */
const memoria = () => {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), _m: m };
};
let n = 0;
const gerar = () => `ent-${(n += 1)}`;

describe('D-PROD-671 — operation_id persistida do Novo movimento do Estoque', () => {
  it('recarregar a tela e reenviar o mesmo conteúdo reaproveita a chave; conteúdo diferente gera outra', () => {
    const storage = memoria();
    const conteudo = JSON.stringify({ itens: [{ produto_id: 'p', quantidade: '10' }] });
    const a = operacaoPersistente({ tipo: 'ent', empresaId: 'e1', conteudo, gerar, storage });
    // "recarregou": só o storage sobrevive
    const b = operacaoPersistente({ tipo: 'ent', empresaId: 'e1', conteudo, gerar, storage });
    expect(b).toBe(a);
    const c = operacaoPersistente({ tipo: 'ent', empresaId: 'e1', conteudo: JSON.stringify({ itens: [{ produto_id: 'p', quantidade: '11' }] }), gerar, storage });
    expect(c).not.toBe(a);
  });

  it('outra fazenda, outro tipo ou outro documento em edição não se misturam', () => {
    const storage = memoria();
    const conteudo = '{"x":1}';
    const base = operacaoPersistente({ tipo: 'sai', empresaId: 'e1', conteudo, gerar, storage });
    expect(operacaoPersistente({ tipo: 'sai', empresaId: 'e2', conteudo, gerar, storage })).not.toBe(base);
    expect(operacaoPersistente({ tipo: 'ent', empresaId: 'e1', conteudo, gerar, storage })).not.toBe(base);
    expect(operacaoPersistente({ tipo: 'sai', empresaId: 'e1', alvo: 'doc-9', conteudo, gerar, storage })).not.toBe(base);
    expect(operacaoPersistente({ tipo: 'sai', empresaId: 'e1', conteudo, gerar, storage })).toBe(base);
  });

  it('o sucesso limpa: o próximo lançamento igual é um fato novo', () => {
    const storage = memoria();
    const conteudo = '{"y":2}';
    const a = operacaoPersistente({ tipo: 'aju', empresaId: 'e1', conteudo, gerar, storage });
    limparOperacaoPersistente({ tipo: 'aju', empresaId: 'e1', storage });
    expect(operacaoPersistente({ tipo: 'aju', empresaId: 'e1', conteudo, gerar, storage })).not.toBe(a);
  });

  it('guarda só a impressão (sem o corpo do lançamento) e sobrevive a storage ilegível ou ausente', () => {
    const storage = memoria();
    const conteudo = JSON.stringify({ documento: 'NF-1', observacao: 'segredo da nota' });
    operacaoPersistente({ tipo: 'ent', empresaId: 'e1', conteudo, gerar, storage });
    const guardado = [...storage._m.values()][0];
    expect(guardado).not.toContain('segredo');
    expect(JSON.parse(guardado).impressao).toBe(impressaoDoConteudo(conteudo));
    storage._m.set('maike_estoque_pendente:ent:e1:novo', '{quebrado');
    expect(typeof operacaoPersistente({ tipo: 'ent', empresaId: 'e1', conteudo, gerar, storage })).toBe('string');
    const x = operacaoPersistente({ tipo: 'ent', empresaId: 'e1', conteudo, gerar, storage: null });
    const y = operacaoPersistente({ tipo: 'ent', empresaId: 'e1', conteudo, gerar, storage: null });
    expect(x).not.toBe(y);
  });
});
