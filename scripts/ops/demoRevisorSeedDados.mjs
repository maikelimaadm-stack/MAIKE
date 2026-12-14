/**
 * Fase "dados" do seed da conta demo: tudo via API HTTP (o tenant vem do token do revisor).
 * Idempotente: cadastros por nome, áreas/entradas por id determinístico, comandos por operation_id.
 */

import {
  DEMO, dia, normalizar, operacao, uuidDeterministico,
} from './demoRevisorLib.mjs';
import {
  AREAS, CATEGORIAS_MANEJO, CURVAS, ENTRADAS, ESTACOES, FORNECEDORES_REBANHO, MANEJOS, SETORES,
} from './demoRevisorDados.mjs';
import { semearApoio } from './demoRevisorSeedApoio.mjs';

/** Falha dura: mensagem sem segredo, com método, caminho e o motivo devolvido pela API. */
const erroApi = (metodo, caminho, r) => {
  const j = r.json ?? {};
  const motivo = [j.code, j.message, j.field && `campo=${j.field}`, j.reason].filter(Boolean).join(' | ');
  return new Error(`${metodo} ${caminho} → HTTP ${r.status}${motivo ? ` (${motivo})` : ''}`);
};

const comoLista = (json) => (Array.isArray(json) ? json : json?.itens ?? json?.items ?? json?.dados ?? []);

export const semearDados = async ({ cliente, executar, logado }) => {
  const plano = new Map();
  const conta = (entidade, campo) => {
    const p = plano.get(entidade) ?? { criar: 0, existe: 0 };
    p[campo]++;
    plano.set(entidade, p);
  };
  let fic = 0;
  const idFicticio = (rotulo) => `ficticio-${rotulo}-${++fic}`;
  const ehFicticio = (id) => typeof id === 'string' && id.startsWith('ficticio-');

  const ler = async (caminho) => {
    if (!logado || caminho.includes('ficticio-')) return [];
    const r = await cliente.get(caminho);
    if (r.status !== 200) throw erroApi('GET', caminho, r);
    return comoLista(r.json);
  };
  const enviar = async (metodo, caminho, corpo, aceitos = [200, 201]) => {
    const r = await cliente.chamar(metodo, caminho, corpo);
    if (!aceitos.includes(r.status)) throw erroApi(metodo, caminho, r);
    return r.json;
  };

  /** Cadastro por nome: acha na lista (sem caixa/acentos) ou cria. Devolve o registro (id fictício no dry-run). */
  const garantir = async (entidade, existentes, nome, criarFn, campoNome = 'nome') => {
    const achou = existentes.find((x) => normalizar(x[campoNome]) === normalizar(nome));
    if (achou) { conta(entidade, 'existe'); return achou; }
    conta(entidade, 'criar');
    if (!executar) return { id: idFicticio(entidade), [campoNome]: nome };
    return criarFn();
  };

  /** Registro com id determinístico (POST repetido devolve o mesmo): existe se o id já está na lista. */
  const garantirPorId = async (entidade, existentes, id, rotulo, criarFn) => {
    const achou = existentes.find((x) => x.id === id);
    if (achou) { conta(entidade, 'existe'); return achou; }
    conta(entidade, 'criar');
    if (!executar) return { id: ehFicticio(id) ? id : id, rotulo };
    return criarFn();
  };

  // ───────── Empresa ─────────
  const empresas = await ler('/empresas');
  const empresa = await garantir('empresas', empresas, DEMO.empresaApelido, () =>
    enviar('POST', '/empresas', {
      apelido: DEMO.empresaApelido, nome: 'Fazenda Demonstração Ltda', tipo_pessoa: 'Jurídica',
      fuso_horario: 'America/Cuiaba', cidade: 'Poconé', estado: 'MT',
    }), 'apelido');
  const empresaId = empresa.id;
  const q = `empresa_id=${encodeURIComponent(empresaId)}`;
  const semEmpresa = ehFicticio(empresaId);

  // ───────── Setores e áreas ─────────
  const setoresExist = await ler('/setores');
  const setor = {};
  for (const s of SETORES) {
    setor[s.chave] = await garantir('setores', setoresExist.filter((x) => !x.empresa_id || x.empresa_id === empresaId), s.nome, () =>
      enviar('POST', '/setores', { empresa_id: empresaId, nome: s.nome, sigla: s.sigla, tipo: s.tipo }));
  }
  const areasExist = await ler('/areas-pastagem');
  const area = {};
  for (const a of AREAS) {
    const id = uuidDeterministico(`area:${a.chave}`);
    area[a.chave] = await garantirPorId('áreas de pastagem', areasExist, id, a.nome, () =>
      enviar('POST', '/areas-pastagem', {
        id, empresa_id: empresaId, setor_id: setor[a.setor].id, nome: a.nome, tamanho_hectares: a.ha,
        tipo_cultura: a.tipo_cultura || 'Pastagem', tipo_pastagem: a.tipo_pastagem,
        aproveitamento_classificacao: 'Média', cor: a.cor, coordenadas: { coords: a.coords, cor: a.cor }, ativo: true,
      }));
    area[a.chave].id = id;
  }

  // ───────── Estações, curvas, categorias de manejo ─────────
  const estExist = await ler(`/estacoes?${q}`);
  for (const e of ESTACOES) {
    await garantir('estações', estExist, e.nome, () =>
      enviar('POST', '/estacoes', { empresa_id: empresaId, nome: e.nome, tipo: e.tipo, data_inicio: e.data_inicio, data_fim: e.data_fim }));
  }
  const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const curvasExist = await ler(`/curvas-ganho?${q}`);
  const curva = {};
  for (const c of CURVAS) {
    curva[c.chave] = await garantir('curvas de ganho', curvasExist, c.nome, () =>
      enviar('POST', '/curvas-ganho', {
        empresa_id: empresaId, nome: c.nome, ...Object.fromEntries(MESES.map((m, i) => [`gmd_${m}`, c.gmd[i]])),
      }));
  }
  const catsExist = await ler(`/categorias-manejo?${q}`);
  const catManejo = {};
  for (const c of CATEGORIAS_MANEJO) {
    catManejo[c.chave] = await garantir('categorias de manejo', catsExist, c.nome, () =>
      enviar('POST', '/categorias-manejo', {
        empresa_id: empresaId, nome: c.nome, sexo: c.sexo, idade_minima_meses: c.faixa[0], idade_maxima_meses: c.faixa[1],
        curva_ganho_id: curva[c.curva].id, peso_objetivo_kg: c.objetivo,
      }));
    catManejo[c.chave].oficial = c.oficial;
  }

  // ───────── Entradas de animais (lotes) ─────────
  const lotesExist = await ler(`/lotes?${q}`);
  for (const e of ENTRADAS) {
    const id = uuidDeterministico(`entrada:${e.chave}`);
    const a = AREAS.find((x) => x.chave === e.area);
    const forn = e.forn ? FORNECEDORES_REBANHO[e.forn] : null;
    await garantirPorId('entradas de animais', lotesExist, id, e.chave, () =>
      enviar('POST', '/lotes', {
        id, empresa_id: empresaId, tipo: e.tipo, setor_id: setor[a.setor].id, area_destino_id: area[e.area].id,
        data_entrada: dia(e.d),
        ...(forn ? {
          fornecedor_nome: forn.nome, cidade_origem: forn.cidade, estado_origem: forn.estado,
          numero_gta: e.gta, nota_fiscal: e.nf, preco_forma: e.preco[0], preco_valor: e.preco[1],
        } : {}),
        identificador_nome: e.ident[0], identificador_sigla: e.ident[1], identificador_cor: e.ident[2],
        linhas: e.linhas.map((l) => {
          const c = CATEGORIAS_MANEJO.find((x) => x.chave === l.cat);
          return {
            categoria: c.oficial, sexo: c.sexo, categoria_manejo_id: catManejo[l.cat].id,
            categoria_manejo_nome: c.nome, cabecas: l.cab, peso_medio_kg: l.peso, raca: l.raca,
          };
        }),
      }));
  }

  // ───────── Manejos (ordem cronológica) ─────────
  const ctx = { cliente, executar, logado, empresaId, semEmpresa, q, setor, area, catManejo, plano, conta, ler, enviar, garantir, garantirPorId, ehFicticio, idFicticio };
  await semearManejos(ctx);
  await semearApoio(ctx);
  resumo(plano, executar);
  if (logado) await contagens(ctx);
};

const CAT = Object.fromEntries(CATEGORIAS_MANEJO.map((c) => [c.chave, c]));
const ENT = Object.fromEntries(ENTRADAS.map((e) => [e.chave, e]));

/**
 * Manejos em ordem cronológica. Idempotência: um manejo cujo `operation_id` já aparece no histórico
 * é pulado; os demais usam `operation_id` estável. As posições são relidas antes de cada manejo.
 */
const semearManejos = async (ctx) => {
  const { cliente, executar, logado, empresaId, area, catManejo, q, conta, enviar } = ctx;
  let feitos = new Set();
  if (logado && !ctx.semEmpresa) {
    let cursor = null;
    do {
      const r = await cliente.get(`/movimentacoes-mapa/historico?empresa_id=${encodeURIComponent(empresaId)}&limit=200${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
      if (r.status !== 200) throw erroApi('GET', '/movimentacoes-mapa/historico', r);
      for (const it of comoLista(r.json?.items ?? r.json?.itens)) {
        const op = it.efeito_servidor?.operation_id;
        if (op && !(it.cancelada || it.situacao === 'Cancelada')) feitos.add(op);
      }
      cursor = r.json?.has_more === false ? null : (r.json?.next_cursor ?? r.json?.proximo_cursor ?? null);
    } while (cursor);
  }
  ctx.feitos = feitos;
  const posicoes = async () => {
    if (!logado || ctx.semEmpresa) return [];
    const r = await cliente.get(`/rebanho/posicoes?${q}`);
    if (r.status !== 200) throw erroApi('GET', '/rebanho/posicoes', r);
    return comoLista(r.json?.itens ?? r.json);
  };
  /** Posição do grupo (área + categoria oficial + sigla do identificador). */
  const achar = (itens, areaChave, catOficial, sigla) => itens.find(
    (p) => p.area_atual_id === area[areaChave].id && p.categoria === catOficial && (sigla ? p.identificador_sigla === sigla : true) && p.quantidade_cabecas > 0,
  );

  for (const m of MANEJOS) {
    const rotulo = `manejo:${m.tipo}`;
    if (feitos.has(operacao(`manejo:${m.chave}`))) { conta(rotulo, 'existe'); continue; }
    conta(rotulo, 'criar');
    if (!executar) continue;
    const op = operacao(`manejo:${m.chave}`);
    const data = dia(m.d);
    const itens = await posicoes();
    const falta = (o) => new Error(`manejo ${m.chave}: posição não encontrada (${o})`);
    if (m.tipo === 'Pesagem') {
      const e = ENT[m.grupo];
      const p = achar(itens, m.area, CAT[e.linhas[0].cat].oficial, e.ident[1]);
      if (!p) throw falta(`${m.grupo} em ${m.area}`);
      await enviar('POST', '/movimentacoes-mapa/comandos/manejo-rebanho', {
        operation_id: op, tipo: 'Pesagem', empresa_id: empresaId, area_id: area[m.area].id, data_movimentacao: data,
        modo_pesagem: 'por_lote', linhas: [{ lote_id: p.id, quantidade: p.quantidade_cabecas, peso_medio_kg: m.peso }],
      }, [200, 201]);
    } else if (m.tipo === 'Transferência') {
      const e = ENT[m.grupo];
      const p = achar(itens, m.de, CAT[e.linhas[0].cat].oficial, e.ident[1]);
      if (!p) throw falta(`${m.grupo} em ${m.de}`);
      await enviar('POST', '/rebanho/comandos/transferencia', {
        operation_id: op, empresa_id: empresaId, area_destino_id: area[m.para].id, data_movimentacao: data,
        itens: [{ posicao_id: p.id, quantidade: m.cab }],
      });
    } else if (m.tipo === 'Nascimento') {
      await enviar('POST', '/movimentacoes-mapa/comandos/manejo-rebanho', {
        operation_id: op, tipo: 'Nascimento', empresa_id: empresaId, area_id: area[m.area].id, data_movimentacao: data,
        linhas: m.linhas.map(([sexo, quantidade, peso]) => ({ sexo, categoria_mae: 'Vaca + 36 meses', quantidade, peso_medio_kg: peso })),
      });
    } else if (m.tipo === 'Mudança de Categoria') {
      const e = ENT[m.grupo];
      await enviar('POST', '/movimentacoes-mapa/comandos/manejo-rebanho', {
        operation_id: op, tipo: 'Mudança de Categoria', empresa_id: empresaId, area_id: area[m.area].id, data_movimentacao: data,
        linhas: [{
          categoria_atual: CAT[m.de].oficial, categoria_nova: CAT[m.para].oficial, quantidade: m.cab,
          categoria_manejo_id_atual: catManejo[m.de].id, categoria_manejo_id_novo: catManejo[m.para].id, peso_medio_kg: m.peso,
        }],
      });
      void e;
    } else if (m.tipo === 'Morte' || m.tipo === 'Abate') {
      const linha = m.tipo === 'Morte'
        ? { categoria: m.cat, quantidade: m.cab, causa_morte: m.causa }
        : { categoria: m.cat, quantidade: m.cab, peso_vivo_total_kg: m.vivo, peso_carcaca_total_kg: m.carcaca, destino: m.destino, destino_nome: m.destino_nome };
      await enviar('POST', '/movimentacoes-mapa/comandos/baixa-rebanho', {
        operation_id: op, tipo: m.tipo, empresa_id: empresaId, area_id: area[m.area].id, data_movimentacao: data, linhas: [linha],
      });
    }
  }
};
/** Verificação do ledger do rebanho (falha dura se não estiver íntegro) e contagens finais (só GETs). */
const contagens = async (ctx) => {
  const { cliente, q, executar, semEmpresa } = ctx;
  if (semEmpresa) return;
  const ler = async (caminho) => {
    const r = await cliente.get(caminho);
    if (r.status !== 200) throw erroApi('GET', caminho, r);
    return r.json;
  };
  if (executar) {
    const v = await ler(`/rebanho/verificacao?${q}`);
    if (v?.integro !== true) throw new Error(`verificação do rebanho NÃO íntegra (divergentes=${v?.divergentes?.length ?? '?'}, negativos=${v?.negativos?.length ?? '?'})`);
    console.log('\n  verificação do rebanho: integro=true');
  }
  const n = (j) => (Array.isArray(j) ? j.length : j?.total ?? comoLista(j).length);
  const pos = await ler(`/rebanho/posicoes?${q}`);
  const posicoes = comoLista(pos?.itens ?? pos);
  const cabecas = posicoes.reduce((t, p) => t + Number(p.quantidade_cabecas ?? 0), 0);
  const hist = await ler(`/movimentacoes-mapa/historico?${q}&limit=1`);
  const itens = [
    ['empresas', n(await ler('/empresas'))],
    ['setores', n(await ler('/setores'))],
    ['áreas de pastagem', n(await ler('/areas-pastagem'))],
    ['categorias de manejo', n(await ler(`/categorias-manejo?${q}`))],
    ['entradas de animais (lotes)', n(await ler(`/lotes?${q}`))],
    ['posições do rebanho', posicoes.length],
    ['cabeças em posição', cabecas],
    ['movimentações (histórico)', hist?.total ?? n(hist)],
    ['produtos', n(await ler(`/produtos?${q}`))],
    ['operações financeiras', (await ler(`/operacoes-financeiras?${q}`))?.total ?? 0],
  ];
  console.log('\n  Contagens (GET):');
  for (const [k, v] of itens) console.log(`    ${k}: ${v}`);
};

const resumo = (plano, executar) => {
  console.log(`\n  ${executar ? 'Resultado' : 'Plano'} por entidade:`);
  for (const [k, v] of plano) console.log(`    ${k}: ${executar ? 'criou' : 'criaria'} ${v.criar} / já existem ${v.existe}`);
};
