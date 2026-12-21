/** Motor mínimo SÓ para os testes do núcleo do MAK Studio: prova a porta, não substitui o motor da plataforma. */
import { arredondar, comparar, deUnidades, paraUnidades } from '../../src/lib/dinheiroDecimal.js';

const citados = (n) => (n?.campo ? [n.campo] : (n?.args ?? []).flatMap(citados));
const conferir = (ops) => (n, { campos }) => {
  const dependencias = [...new Set(citados(n))];
  const erros = dependencias.filter((d) => !campos[d]).map((d) => ({ codigo: 'campo_desconhecido', mensagem: `a conta cita um campo que não existe: ${d}`, caminho: '' }));
  if (!n || !ops.includes(n.op)) erros.push({ codigo: 'arvore_invalida', mensagem: 'regra inválida', caminho: '' });
  return { ok: !erros.length, dependencias, erros };
};
const valorDe = (n, v) => {
  if (n.campo) return v[n.campo] ?? null;
  if ('valor' in n) return n.valor;
  const [a, b] = n.args.map((x) => valorDe(x, v));
  if (a === null || b === null) throw new Error('VALOR_AUSENTE');
  if (n.op === 'multiplicar') return deUnidades(paraUnidades(a, 8) * paraUnidades(b, 8), 16);
  if (n.op === 'somar') return deUnidades(paraUnidades(a, 8) + paraUnidades(b, 8), 8);
  throw new Error('CONTA_INVALIDA');
};
const igual = (a, b) => (a?.id ?? a) === b;
export const motorDeTeste = {
  validarFormula: conferir(['multiplicar', 'somar']),
  validarCondicao: conferir(['igual', 'diferente', 'maior']),
  avaliarFormula: (n, v) => { try { return { ok: true, valor: arredondar(valorDe(n, v), 8), motivo: null }; } catch (e) { return { ok: false, valor: null, motivo: e.message }; } },
  avaliarCondicao: (n, v) => {
    const [a, b] = n.args.map((x) => valorDe(x, v));
    if (n.op === 'igual') return igual(a, b);
    if (n.op === 'diferente') return !igual(a, b);
    return a !== null && b !== null && comparar(a, b) > 0;
  },
};
