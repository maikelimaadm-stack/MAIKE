/**
 * O projetor de peso com dias guardados e busca binária responde IGUAL à versão que varria tudo, em históricos sorteados.
 *
 * `referencia` é a implementação anterior, copiada letra por letra (só para comparar): mudou a conta de propósito, muda
 * aqui também. O sorteio tem semente fixa: uma falha se repete com a mesma semente, que aparece na mensagem.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { criarProjetor, diaQueAtinge, diasEntre, ganhoNoPeriodo, somarDias } from '../src/modules/rebanhoLedger/pesoProjetado.js';

const referencia = (() => {
  const MESES_CURVA = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const KG_POR_ARROBA = 30;
  const HORIZONTE_OBJETIVO_DIAS = 1095;
  const DIA_MS = 86_400_000;
  const msDoDia = (dia) => Date.UTC(Number(dia.slice(0, 4)), Number(dia.slice(5, 7)) - 1, Number(dia.slice(8, 10)));
  const diaDeMs = (ms) => new Date(ms).toISOString().slice(0, 10);
  const somarDias = (dia, n) => diaDeMs(msDoDia(dia) + n * DIA_MS);
  const diasEntre = (de, ate) => Math.round((msDoDia(ate) - msDoDia(de)) / DIA_MS);
  const ultimoDiaDoMes = (ano, mes0) => diaDeMs(Date.UTC(ano, mes0 + 1, 0));
  const r2 = (v) => (v === null || v === undefined || !Number.isFinite(v) ? null : Math.round(v * 100) / 100);

  const gmdDoMes = (curva, mes0) => (curva ? Number(curva[`gmd_${MESES_CURVA[mes0]}`] ?? 0) || 0 : 0);

  const gmdDoDia = (curva, dia) => gmdDoMes(curva, Number(dia.slice(5, 7)) - 1);

  const ganhoNoPeriodo = (curva, de, ate) => {
    if (!curva || !de || !ate || ate <= de) return 0;
    let ganho = 0;
    let cursor = somarDias(de, 1);
    while (cursor <= ate) {
      const ano = Number(cursor.slice(0, 4));
      const mes0 = Number(cursor.slice(5, 7)) - 1;
      const fimMes = ultimoDiaDoMes(ano, mes0);
      const fim = fimMes < ate ? fimMes : ate;
      ganho += gmdDoMes(curva, mes0) * (diasEntre(cursor, fim) + 1);
      cursor = somarDias(fim, 1);
    }
    return ganho;
  };

  const diaQueAtinge = (curva, de, peso, objetivo, horizonte = HORIZONTE_OBJETIVO_DIAS) => {
    if (objetivo === null || objetivo === undefined || peso === null || peso === undefined) return null;
    if (peso >= objetivo) return de;
    let acumulado = peso;
    let dia = de;
    for (let i = 0; i < horizonte; i += 1) {
      dia = somarDias(dia, 1);
      acumulado += gmdDoDia(curva, dia);
      // Tolerância: somar 0,7 várias vezes não dá exatamente o objetivo (ponto flutuante).
      if (acumulado >= objetivo - 1e-9) return dia;
    }
    return null;
  };

  const combinar = (pares) => {
    const validos = pares.filter(([q]) => q > 0);
    if (!validos.length) return null;
    if (validos.some(([, w]) => w === null || w === undefined || !Number.isFinite(w))) return null;
    const total = validos.reduce((t, [q]) => t + q, 0);
    return validos.reduce((t, [q, w]) => t + q * w, 0) / total;
  };

  const ordemDoEvento = (ev) => `${ev.dia}|${ev.registrado_em}|${ev.id}`;

  const criarProjetor = ({ posicoes, categorias, eventos, pesos, partidas }) => {
    // Ordem total: a do fato (dia, registrado_em, id) e, dentro do mesmo fato, a
    // do núcleo (`createdAt`, `id` da observação) — a última gravada vale.
    const chaveDoPeso = (w) => `${w.ordem}|${w.criado_em ?? ''}|${w.id ?? ''}`;
    const todos = [];
      const pesosPorPosicao = new Map();
    for (const w of pesos) {
      const ev = eventos.get(w.evento_id);
      if (!ev) continue;
      const ordem = ordemDoEvento(ev);
      const item = { ...w, ordem, ev, valor: undefined, chave: chaveDoPeso({ ...w, ordem }) };
      todos.push(item);
      const lista = pesosPorPosicao.get(w.posicao_id) ?? [];
      lista.push(item);
      pesosPorPosicao.set(w.posicao_id, lista);
    }
    const porChave = (a, b) => (a.chave < b.chave ? -1 : a.chave > b.chave ? 1 : 0);
    todos.sort(porChave);
    for (const lista of pesosPorPosicao.values()) lista.sort(porChave);
      const partidasPorPosicao = new Map();
    for (const x of partidas) {
      const ev = eventos.get(x.evento_id);
      if (!ev) continue;
      const lista = partidasPorPosicao.get(x.posicao_id) ?? [];
      lista.push({ ...x, ordem: ordemDoEvento(ev) });
      partidasPorPosicao.set(x.posicao_id, lista);
    }

    const categoriaDe = (posicaoId) => {
      const p = posicoes.get(posicaoId);
      return p?.categoria_manejo_id ? categorias.get(p.categoria_manejo_id) ?? null : null;
    };
    const curvaDe = (posicaoId) => categoriaDe(posicaoId)?.curva ?? null;

      const ultimoPeso = (posicaoId, momento) => {
      const lista = pesosPorPosicao.get(posicaoId) ?? [];
      for (let i = lista.length - 1; i >= 0; i -= 1) {
        const w = lista[i];
        if (momento.antesDe ? w.ordem < momento.antesDe && w.evento_id !== momento.eventoId : w.dia <= momento.dia) return w;
      }
      return null;
    };

    const saldoAntes = (posicaoId, ev) => {
      const ordem = ordemDoEvento(ev);
      let s = 0;
      for (const x of partidasPorPosicao.get(posicaoId) ?? []) if (x.evento_id !== ev.id && x.ordem < ordem) s += x.delta;
      return s;
    };

    const gravadoDe = (w) => (w.peso === null || w.peso === undefined ? null : Number(w.peso));

      const projetarNoMomento = (posicaoId, momento) => {
      const w = ultimoPeso(posicaoId, momento);
      if (!w) return null;
      const base = w.valor === undefined ? gravadoDe(w) : w.valor;
      return { peso: base === null ? null : base + ganhoNoPeriodo(curvaDe(posicaoId), w.dia, momento.dia), base: { ...w, valor: base } };
    };

    // DP: o valor de cada base, na ordem dos fatos. Há descritor para o destino →
    // recalcula SEMPRE (inclusive com `medido`: o núcleo marca medido olhando só as
    // entradas, mas o gravado mistura o saldo anterior com o peso REGISTRADO dele).
    for (const w of todos) {
      const gravado = gravadoDe(w);
      const desc = (Array.isArray(w.ev?.dados?.pesos_derivados) ? w.ev.dados.pesos_derivados : []).find((d) => d?.destino_posicao_id === w.posicao_id);
      if (!desc) { w.valor = gravado; continue; }
      const antes = { antesDe: w.ordem, eventoId: w.ev.id, dia: w.dia };
      const pares = [];
      const s = saldoAntes(w.posicao_id, w.ev);
      if (s > 0) pares.push([s, projetarNoMomento(w.posicao_id, antes)?.peso ?? null]);
      for (const e of Array.isArray(desc.entradas) ? desc.entradas : []) {
        const q = Number(e?.q) || 0;
        const peso = e?.posicao_id ? projetarNoMomento(e.posicao_id, antes)?.peso ?? null : e?.peso_informado ?? null;
        pares.push([q, peso === null ? null : Number(peso)]);
      }
      const v = combinar(pares);
      w.valor = v === null ? gravado : v;
    }

      const resumo = (posicaoId, hoje) => {
      const categoria = categoriaDe(posicaoId);
      // Sem fuso configurado não há "hoje" da fazenda: a lista segue, sem projeção (D-PROD-122: leitura não exige fuso).
      if (!hoje) return { disponivel: false, motivo: 'sem_fuso', sem_curva: !categoria?.curva, peso_objetivo_kg: categoria?.peso_objetivo_kg ?? null };
      const curva = categoria?.curva ?? null;
      const objetivo = categoria?.peso_objetivo_kg ?? null;
      const p = projetarNoMomento(posicaoId, { dia: hoje });
      if (!p || p.peso === null) {
        return { disponivel: false, motivo: p ? 'peso_desconhecido' : 'sem_peso', sem_curva: !curva, peso_objetivo_kg: objetivo };
      }
      const base = p.base;
      const dataAtinge = objetivo === null ? null : diaQueAtinge(curva, hoje, p.peso, objetivo);
      // Pesado × previsto: a última PESAGEM comparada com o projetado logo antes dela.
      const lista = pesosPorPosicao.get(posicaoId) ?? [];
      const pesagem = [...lista].reverse().find((w) => w.ev?.tipo === 'PESAGEM' && w.dia <= hoje && w.peso !== null);
      let ultimaPesagem = null;
      if (pesagem) {
        const previsto = projetarNoMomento(posicaoId, { antesDe: pesagem.ordem, eventoId: pesagem.ev.id, dia: pesagem.dia })?.peso ?? null;
        const pesado = Number(pesagem.peso);
        ultimaPesagem = {
          dia: pesagem.dia,
          peso_kg: r2(pesado),
          previsto_kg: r2(previsto),
          percentual_do_previsto: previsto ? r2((pesado / previsto) * 100) : null,
        };
      }
      const meses = [];
      let ano = Number(hoje.slice(0, 4));
      let mes0 = Number(hoje.slice(5, 7)) - 1;
      for (let i = 0; i < 12; i += 1) {
        const fim = ultimoDiaDoMes(ano, mes0);
        const peso = p.peso + ganhoNoPeriodo(curva, hoje, fim);
        meses.push({ mes: fim.slice(0, 7), dia: fim, peso_kg: r2(peso), arroba: r2(peso / KG_POR_ARROBA) });
        mes0 += 1;
        if (mes0 > 11) { mes0 = 0; ano += 1; }
      }
      return {
        disponivel: true,
        dia: hoje,
        peso_kg: r2(p.peso),
        arroba: r2(p.peso / KG_POR_ARROBA),
        sem_curva: !curva,
        gmd_hoje_kg: r2(gmdDoDia(curva, hoje)),
        base: {
          dia: base.dia,
          tipo: base.ev?.tipo ?? null,
          peso_gravado_kg: r2(base.peso === null ? null : Number(base.peso)),
          peso_kg: r2(base.valor),
          derivado: base.valor !== null && base.peso !== null && Math.abs(base.valor - Number(base.peso)) > 1e-9,
          dias: diasEntre(base.dia, hoje),
        },
        peso_objetivo_kg: objetivo,
        falta_kg: objetivo === null ? null : r2(Math.max(0, objetivo - p.peso)),
        atingiu_objetivo: objetivo === null ? null : p.peso >= objetivo,
        data_prevista_objetivo: dataAtinge,
        dias_para_objetivo: dataAtinge === null ? null : diasEntre(hoje, dataAtinge),
        ultima_pesagem: ultimaPesagem,
        projecao_mensal: meses,
      };
    };

    return { projetarNoMomento, resumo };
  };
  return { criarProjetor, ganhoNoPeriodo, diaQueAtinge, somarDias, diasEntre };
})();

/** Gerador com semente (mulberry32). */
const sorteador = (semente) => {
  let a = semente >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

/** Uma fazenda inventada: grupos, curvas (ou nenhuma), fatos fora de ordem, no mesmo dia e no mesmo instante. */
const historico = (semente, { diaDoPesoSolto = false } = {}) => {
  const r = sorteador(semente);
  const n = (max) => Math.floor(r() * max);
  const um = (lista) => lista[n(lista.length)];
  const ids = Array.from({ length: 2 + n(6) }, (_, i) => `P${i}`);
  const categorias = new Map(['c1', 'c2', 'c3'].map((id, i) => [id, {
    curva: i === 2 ? null : Object.fromEntries(MESES.map((m) => [`gmd_${m}`, r() < 0.1 ? null : Number((r() * 1.6 - 0.1).toFixed(3))])),
    peso_objetivo_kg: r() < 0.3 ? null : 300 + n(300),
  }]));
  const posicoes = new Map(ids.map((id) => [id, { categoria_manejo_id: r() < 0.1 ? null : um(['c1', 'c2', 'c3']) }]));
  const eventos = new Map();
  const pesos = [];
  const partidas = [];
  const total = 5 + n(60);
  for (let i = 0; i < total; i += 1) {
    // Ids de tamanhos diferentes, um prefixo do outro: o empate no instante é decidido pelo id.
    const id = `e${'x'.repeat(n(4))}${i % 7}${r() < 0.5 ? i : ''}`;
    if (eventos.has(id)) continue;
    const dia = somarDias('2026-01-01', n(420));
    const tipo = um(['ENTRADA', 'PESAGEM', 'TRANSFERENCIA', 'MUDANCA_CATEGORIA', 'MORTE', 'JUNCAO']);
    const destino = um(ids);
    const derivado = r() < 0.5;
    const entradas = Array.from({ length: 1 + n(3) }, () => (r() < 0.8 ? { q: n(40), posicao_id: um(ids), peso_informado: null } : { q: n(40), posicao_id: null, peso_informado: r() < 0.2 ? null : 200 + n(200) }));
    eventos.set(id, { id, tipo, dia, registrado_em: `2027-01-01T00:00:0${n(4)}.000Z`, dados: { pesos_derivados: derivado ? [{ destino_posicao_id: destino, entradas }] : [] } });
    for (let k = 0; k < 1 + n(2); k += 1) {
      pesos.push({
        id: `w${i}-${k}`, posicao_id: k ? um(ids) : destino, evento_id: r() < 0.02 ? 'sumiu' : id,
        dia: diaDoPesoSolto && r() < 0.3 ? somarDias(dia, n(20) - 10) : dia,
        peso: r() < 0.08 ? null : Number((150 + r() * 400).toFixed(2)), medido: r() < 0.5, criado_em: r() < 0.1 ? undefined : `2027-01-01T00:00:0${n(3)}.000Z`,
      });
    }
    for (let k = 0; k < 1 + n(3); k += 1) partidas.push({ posicao_id: um(ids), evento_id: id, dia, delta: n(60) - 20 });
  }
  return { ids, dados: { posicoes, categorias, eventos, pesos, partidas } };
};

const comparar = (semente, opcoes) => {
  const a = historico(semente, opcoes);
  const b = historico(semente, opcoes);
  const novo = criarProjetor(a.dados);
  const antigo = referencia.criarProjetor(b.dados);
  for (const id of [...a.ids, 'nao-existe']) {
    for (const hoje of ['2026-01-01', '2026-06-15', '2027-03-01', null]) {
      assert.deepEqual(novo.resumo(id, hoje), antigo.resumo(id, hoje), `semente ${semente}, posição ${id}, dia ${hoje}`);
    }
    for (const ev of a.dados.eventos.values()) {
      const momento = { antesDe: `${ev.dia}|${ev.registrado_em}|${ev.id}`, eventoId: ev.id, dia: ev.dia };
      assert.equal(novo.projetarNoMomento(id, momento)?.peso, antigo.projetarNoMomento(id, momento)?.peso, `semente ${semente}, antes de ${ev.id}`);
    }
  }
};

describe('peso projetado — igual à versão de antes', () => {
  test('300 históricos sorteados: resumo em 4 datas e o peso antes de cada fato', () => {
    for (let semente = 1; semente <= 300; semente += 1) comparar(semente);
  });

  test('peso com dia diferente do fato (não há hoje; o banco não proíbe): a lista fora de ordem usa a varredura', () => {
    for (let semente = 1; semente <= 100; semente += 1) comparar(semente, { diaDoPesoSolto: true });
  });

  test('datas: as mesmas contas depois de encher a memória dos dias', () => {
    const r = sorteador(9);
    for (let i = 0; i < 25_000; i += 1) somarDias('1970-01-01', i);
    for (let i = 0; i < 2_000; i += 1) {
      const de = referencia.somarDias('2020-01-01', Math.floor(r() * 4000));
      const k = Math.floor(r() * 900) - 100;
      assert.equal(somarDias(de, k), referencia.somarDias(de, k));
      assert.equal(diasEntre(de, somarDias(de, k)), k);
      const curva = Object.fromEntries(MESES.map((m) => [`gmd_${m}`, r()]));
      assert.equal(ganhoNoPeriodo(curva, de, somarDias(de, k)), referencia.ganhoNoPeriodo(curva, de, referencia.somarDias(de, k)));
      assert.equal(diaQueAtinge(curva, de, 400, 400 + k), referencia.diaQueAtinge(curva, de, 400, 400 + k));
    }
  });
});
