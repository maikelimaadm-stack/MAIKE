import { describe, expect, it } from 'vitest';
import { O_QUE_SEPARA } from '@/domain/makRelatorios/palavras';
import { LADOS } from '../../backend/src/modules/assistente/construtor/ladosContrarios.js';

describe('a tela e a conversa separam as mesmas listas (D-PROD-837)', () => {
  it('a pagar e a receber, entrada e saída: o mesmo campo nas duas', () => {
    expect(Object.fromEntries(Object.entries(LADOS).map(([fonte, { campo }]) => [fonte, campo]))).toEqual({ ...O_QUE_SEPARA });
  });
});
