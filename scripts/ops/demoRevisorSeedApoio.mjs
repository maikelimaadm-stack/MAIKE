/**
 * Fase "apoio" do seed da conta demo: estoque (cadastros, entradas e saídas) e financeiro
 * (perfil, naturezas, centros, parceiros, operações, liquidações). Tudo via API HTTP, idempotente:
 * cadastros por nome, documentos por `operation_id` estável. Falha dura (sem esconder) em qualquer recusa.
 */

import { dia, normalizar, operacao } from './demoRevisorLib.mjs';

const lista = (j) => (Array.isArray(j) ? j : j?.items ?? j?.itens ?? j?.dados ?? []);

/** Cadastros de estoque. */
export const UNIDADES = [
  { sigla: 'KG', descricao: 'Quilograma' }, { sigla: 'L', descricao: 'Litro' },
  { sigla: 'UN', descricao: 'Unidade' }, { sigla: 'SC', descricao: 'Saco' },
];
export const MARCAS = ['Nutrição Campo Forte', 'Vet Pantanal'];
export const CATEGORIAS_PRODUTO = ['Sal mineral e proteinado', 'Sanidade', 'Combustíveis'];
export const LOCAIS = ['Almoxarifado da Sede', 'Depósito do Retiro'];
export const PRODUTOS = [
  { chave: 'sal', nome: 'Sal mineral 25 kg (saco)', categoria: 'Sal mineral e proteinado', marca: 'Nutrição Campo Forte', un: 'KG', uso: 'Suplemento', custo: 3.2 },
  { chave: 'proteinado', nome: 'Proteinado seca 0,1%', categoria: 'Sal mineral e proteinado', marca: 'Nutrição Campo Forte', un: 'KG', uso: 'Suplemento', custo: 2.85 },
  { chave: 'aftosa', nome: 'Vacina aftosa (frasco 50 doses)', categoria: 'Sanidade', marca: 'Vet Pantanal', un: 'UN', uso: 'Medicamento', custo: 68 },
  { chave: 'vermifugo', nome: 'Vermífugo pour-on 1 L', categoria: 'Sanidade', marca: 'Vet Pantanal', un: 'L', uso: 'Medicamento', custo: 112 },
  { chave: 'ivermectina', nome: 'Ivermectina 1% injetável 500 mL', categoria: 'Sanidade', marca: 'Vet Pantanal', un: 'UN', uso: 'Medicamento', custo: 94 },
  { chave: 'diesel', nome: 'Diesel S10', categoria: 'Combustíveis', marca: null, un: 'L', uso: 'Combustível', custo: 6.15 },
];

/** Entradas de estoque: motivo por nome, local e itens [produto, quantidade, custo unitário] (decimais viram texto). */
export const ENTRADAS_ESTOQUE = [
  { chave: 'saldo-sede', d: -200, motivo: 'Saldo de implantação', local: LOCAIS[0], itens: [['sal', '1800', '3.2000'], ['proteinado', '1200', '2.8500'], ['aftosa', '10', '68.0000'], ['ivermectina', '12', '94.0000']] },
  { chave: 'saldo-retiro', d: -200, motivo: 'Saldo de implantação', local: LOCAIS[1], itens: [['diesel', '1500', '6.1500'], ['vermifugo', '15', '110.0000']] },
  { chave: 'compra-vet', d: -60, motivo: 'Compra', local: LOCAIS[0], itens: [['vermifugo', '20', '112.0000']] },
];
/** Saídas de estoque (motivo "Consumo interno"). */
export const SAIDAS_ESTOQUE = [
  { chave: 'consumo-sal', d: -30, local: LOCAIS[0], itens: [['sal', '600'], ['aftosa', '4']] },
  { chave: 'consumo-diesel', d: -15, local: LOCAIS[1], itens: [['diesel', '350']] },
];

/** Financeiro: naturezas (tipo, nome, pai) e centros. */
export const NATUREZAS = [
  { tipo: 'RECEITA', nome: 'Venda de gado' },
  { tipo: 'DESPESA', nome: 'Alimentação do rebanho' },
  { tipo: 'DESPESA', nome: 'Sanidade' },
  { tipo: 'DESPESA', nome: 'Combustíveis' },
];
export const CENTROS_CUSTO = ['Cria', 'Recria e engorda'];
export const CENTROS_RESULTADO = ['Pecuária de corte'];
export const PARCEIROS = [
  { chave: 'frigorifico', nome: 'Frigorífico Pantanal Carnes', tipo_pessoa: 'Jurídica', papeis: ['cliente'], cidade: 'Cáceres', estado: 'MT' },
  { chave: 'nutricao', nome: 'Nutrição Campo Forte Ltda', tipo_pessoa: 'Jurídica', papeis: ['fornecedor'], cidade: 'Cuiabá', estado: 'MT' },
  { chave: 'vet', nome: 'Clínica Veterinária Vet Pantanal', tipo_pessoa: 'Jurídica', papeis: ['fornecedor', 'prestador_servico'], cidade: 'Poconé', estado: 'MT' },
  { chave: 'posto', nome: 'Posto Rota do Pantanal', tipo_pessoa: 'Jurídica', papeis: ['fornecedor'], cidade: 'Poconé', estado: 'MT' },
];
/**
 * Operações financeiras. `pago` = valor liquidado (null = em aberto; vencimento no passado = vencida).
 * A compra de sal (COM_PRODUTOS, mercadoria recebida) gera a própria entrada de estoque: não há entrada avulsa de sal na mesma data.
 */
export const OPERACOES = [
  { chave: 'venda-abate', direcao: 'RECEBER', conteudo: 'SEM_PRODUTOS', parceiro: 'frigorifico', d: -7, desc: 'Venda de 30 bois gordos (abate)', natureza: 'Venda de gado', centro: 'Recria e engorda', valor: '98500.00', venc: [[-2, '98500.00']], pago: ['98500.00', -2, 'TRANSFERENCIA'] },
  { chave: 'sal-compra', direcao: 'PAGAR', conteudo: 'COM_PRODUTOS', parceiro: 'nutricao', d: -60, desc: 'Compra de sal mineral', natureza: 'Alimentação do rebanho', centro: 'Cria', produto: ['sal', 'KG', '2500', '3.4500'], venc: [[-30, '8625.00']], pago: ['8625.00', -30, 'PIX'] },
  { chave: 'vet-honorarios', direcao: 'PAGAR', conteudo: 'SEM_PRODUTOS', parceiro: 'vet', d: -40, desc: 'Honorários veterinários — campanha de vacinação', natureza: 'Sanidade', centro: 'Cria', valor: '4200.00', venc: [[-25, '2100.00'], [-5, '2100.00']], pago: ['2100.00', -25, 'PIX'] },
  { chave: 'diesel-posto', direcao: 'PAGAR', conteudo: 'SEM_PRODUTOS', parceiro: 'posto', d: -20, desc: 'Diesel S10 — abastecimento da sede', natureza: 'Combustíveis', centro: 'Recria e engorda', valor: '3075.00', venc: [[-10, '3075.00']], pago: ['3075.00', -10, 'DINHEIRO'] },
  { chave: 'proteinado-prazo', direcao: 'PAGAR', conteudo: 'SEM_PRODUTOS', parceiro: 'nutricao', d: -12, desc: 'Proteinado da seca — pedido a prazo', natureza: 'Alimentação do rebanho', centro: 'Cria', valor: '11400.00', venc: [[-1, '5700.00'], [18, '5700.00']], pago: null },
  { chave: 'vermifugo-aberto', direcao: 'PAGAR', conteudo: 'SEM_PRODUTOS', parceiro: 'vet', d: -5, desc: 'Vermífugo e ivermectina — a vencer', natureza: 'Sanidade', centro: 'Cria', valor: '3320.00', venc: [[25, '3320.00']], pago: null },
  { chave: 'venda-descarte', direcao: 'RECEBER', conteudo: 'SEM_PRODUTOS', parceiro: 'frigorifico', d: -3, desc: 'Venda de vacas de descarte', natureza: 'Venda de gado', centro: 'Cria', valor: '27800.00', venc: [[20, '27800.00']], pago: null },
  { chave: 'diesel-rascunho', direcao: 'PAGAR', conteudo: 'SEM_PRODUTOS', parceiro: 'posto', d: 0, desc: 'Diesel S10 — pedido em rascunho', natureza: 'Combustíveis', centro: 'Recria e engorda', valor: '1845.00', venc: [[30, '1845.00']], pago: null, rascunho: true },
];

const OBS_ENTRADA = 'Lançamento da conta demonstração';
const OBS_SAIDA = 'Consumo da conta demonstração';

/** Falha dura sem segredo: método, caminho e motivo da API. */
const erro = (metodo, caminho, r) => {
  const j = r.json ?? {};
  const det = j.details ? JSON.stringify(j.details).slice(0, 200) : '';
  return new Error(`${metodo} ${caminho} → HTTP ${r.status} (${[j.code, j.message, det].filter(Boolean).join(' | ')})`);
};

export const semearApoio = async (ctx) => {
  const { cliente, executar, logado, empresaId, semEmpresa, conta, ehFicticio, idFicticio } = ctx;
  const q = `empresa_id=${encodeURIComponent(empresaId)}`;
  const ler = async (caminho) => {
    if (!logado || semEmpresa || caminho.includes('ficticio-')) return [];
    const r = await cliente.get(caminho);
    if (r.status !== 200) throw erro('GET', caminho, r);
    return r.json;
  };
  const enviar = async (metodo, caminho, corpo, aceitos = [200, 201]) => {
    const r = await cliente.chamar(metodo, caminho, corpo);
    if (!aceitos.includes(r.status)) throw erro(metodo, caminho, r);
    return r.json;
  };
  /** Lê todas as páginas (cursor) de uma lista. */
  const lerTudo = async (caminho) => {
    const out = [];
    let cursor = null;
    for (let i = 0; i < 50; i++) {
      // sem `limit`: nem toda lista o aceita; as paginadas devolvem `has_more` + `next_cursor` e seguimos o cursor
      const j = await ler(`${caminho}${cursor ? `${caminho.includes('?') ? '&' : '?'}cursor=${encodeURIComponent(cursor)}` : ''}`);
      out.push(...lista(j));
      cursor = j?.has_more ? (j?.next_cursor ?? null) : null;
      if (!cursor) break;
    }
    return out;
  };
  const achar = (itens, nome, campo = 'nome') => itens.find((x) => normalizar(x[campo]) === normalizar(nome));
  /** Cadastro por nome: existe ou cria (id fictício em dry-run). */
  const garantir = async (entidade, itens, nome, criar, campo = 'nome') => {
    const a = achar(itens, nome, campo);
    if (a) { conta(entidade, 'existe'); return a; }
    conta(entidade, 'criar');
    if (!executar) return { id: idFicticio(entidade), [campo]: nome };
    return criar();
  };

  // ───────── Estoque: cadastros ─────────
  const un = {};
  const unExist = await lerTudo('/unidades-medida');
  for (const u of UNIDADES) un[u.sigla] = await garantir('unidades de medida', unExist, u.sigla, () => enviar('POST', '/unidades-medida', u), 'sigla');
  const marcasExist = await lerTudo(`/marcas?${q}`);
  for (const m of MARCAS) await garantir('marcas', marcasExist, m, () => enviar('POST', '/marcas', { empresa_id: empresaId, nome: m }));
  const catsExist = await lerTudo('/categorias');
  for (const c of CATEGORIAS_PRODUTO) await garantir('categorias de produto', catsExist, c, () => enviar('POST', '/categorias', { nome: c }));
  const locExist = await lerTudo('/locais-estoque');
  const local = {};
  for (const l of LOCAIS) local[l] = await garantir('locais de estoque', locExist, l, () => enviar('POST', '/locais-estoque', { nome: l }));
  const prodExist = await lerTudo(`/produtos?${q}`);
  const prod = {};
  for (const p of PRODUTOS) {
    prod[p.chave] = await garantir('produtos', prodExist, p.nome, () => enviar('POST', '/produtos', {
      empresa_id: empresaId, nome_produto: p.nome, categoria: p.categoria, ...(p.marca ? { marca: p.marca } : {}),
      unidade_medida: p.un, unidade_principal_estoque: p.un, tipo_uso: p.uso, preco_custo: p.custo, ativo: true,
    }), 'nome_produto');
  }

  // ───────── Estoque: entradas e saídas (operation_id estável; reenvio devolve o mesmo documento) ─────────
  const motivosEnt = lista(await ler('/estoque/motivos-entrada'));
  const motivosSai = lista(await ler('/estoque/motivos-saida'));
  // A lista não expõe o `operation_id`: a existência vem da chave natural (data + motivo + nº de itens + observação da demo).
  // Mesmo que a chave falhe, o reenvio com o mesmo `operation_id` devolve o documento original (HTTP 200), sem duplicar.
  const chaveEnt = (e) => `${e.data_entrada}|${normalizar(e.motivo_nome)}|${(e.itens ?? []).length}|${e.observacao}`;
  const chaveSai = (e) => `${e.data_saida}|${(e.itens ?? []).length}|${e.observacao}`;
  const entExist = new Set((await lerTudo(`/estoque/entradas?${q}`)).filter((e) => e.status === 'CONFIRMADA').map(chaveEnt));
  const saiExist = new Set((await lerTudo(`/estoque/saidas?${q}`)).filter((e) => e.status === 'CONFIRMADA').map(chaveSai));
  const motivo = (itens, nome) => {
    const m = achar(itens, nome);
    if (!m && logado && !semEmpresa) throw new Error(`motivo de estoque '${nome}' não encontrado`);
    return m?.id ?? idFicticio('motivo');
  };
  for (const e of ENTRADAS_ESTOQUE) {
    const op = operacao(`estoque-entrada:${e.chave}`);
    if (entExist.has(chaveEnt({ data_entrada: dia(e.d), motivo_nome: e.motivo, itens: e.itens, observacao: OBS_ENTRADA }))) { conta('entradas de estoque', 'existe'); continue; }
    conta('entradas de estoque', 'criar');
    if (!executar) continue;
    await enviar('POST', '/estoque/entradas', {
      empresa_id: empresaId, operation_id: op, motivo_id: motivo(motivosEnt, e.motivo), data_entrada: dia(e.d),
      observacao: OBS_ENTRADA,
      itens: e.itens.map(([p, qtd, custo]) => ({
        produto_id: prod[p].id, local_estoque_id: local[e.local].id, unidade: PRODUTOS.find((x) => x.chave === p).un, quantidade: qtd, custo_unitario: custo,
      })),
    });
  }
  for (const s of SAIDAS_ESTOQUE) {
    const op = operacao(`estoque-saida:${s.chave}`);
    if (saiExist.has(chaveSai({ data_saida: dia(s.d), itens: s.itens, observacao: OBS_SAIDA }))) { conta('saídas de estoque', 'existe'); continue; }
    conta('saídas de estoque', 'criar');
    if (!executar) continue;
    await enviar('POST', '/estoque/saidas', {
      empresa_id: empresaId, operation_id: op, motivo_id: motivo(motivosSai, 'Consumo interno'), data_saida: dia(s.d),
      observacao: OBS_SAIDA,
      itens: s.itens.map(([p, qtd]) => ({
        produto_id: prod[p].id, local_estoque_id: local[s.local].id, unidade: PRODUTOS.find((x) => x.chave === p).un, quantidade: qtd,
      })),
    });
  }

  // ───────── Financeiro ─────────
  const perfil = (await ler(`/perfis-financeiros-empresa?${q}`))?.perfil;
  if (perfil?.pais === 'BR' && perfil?.moeda === 'BRL' && perfil?.locale === 'pt-BR') conta('perfil financeiro', 'existe');
  else {
    conta('perfil financeiro', 'criar');
    if (executar) await enviar('PUT', '/perfis-financeiros-empresa', { empresa_id: empresaId, pais: 'BR', moeda: 'BRL', locale: 'pt-BR' });
  }
  const natExist = await lerTudo(`/naturezas-financeiras?${q}`);
  const nat = {};
  for (const n of NATUREZAS) nat[n.nome] = await garantir('naturezas financeiras', natExist, n.nome, () => enviar('POST', '/naturezas-financeiras', { empresa_id: empresaId, tipo: n.tipo, nome: n.nome }));
  const ccExist = await lerTudo(`/centros-custo?${q}`);
  const cc = {};
  for (const n of CENTROS_CUSTO) cc[n] = await garantir('centros de custo', ccExist, n, () => enviar('POST', '/centros-custo', { empresa_id: empresaId, nome: n }));
  const crExist = await lerTudo(`/centros-resultado?${q}`);
  const cr = {};
  for (const n of CENTROS_RESULTADO) cr[n] = await garantir('centros de resultado', crExist, n, () => enviar('POST', '/centros-resultado', { empresa_id: empresaId, nome: n }));
  const parcExist = await lerTudo(`/parceiros?${q}`);
  const parc = {};
  for (const p of PARCEIROS) {
    parc[p.chave] = await garantir('parceiros', parcExist, p.nome, () => enviar('POST', '/parceiros', {
      empresa_id: empresaId, tipo_pessoa: p.tipo_pessoa, nome: p.nome, papeis: p.papeis, cidade: p.cidade, estado: p.estado, ativo: true,
    }));
  }

  // Operações: a lista não expõe `operation_id` nem descrição; a existência vem de emissão + direção + parceiro + valor
  // (o reenvio com o mesmo `operation_id` é seguro de qualquer forma).
  const opsExist = (await lerTudo(`/operacoes-financeiras?${q}`)).filter((o) => o.status !== 'CANCELADO' && !o.excluido_em);
  const totalDe = (o) => (o.valor ?? o.venc.reduce((t, [, v]) => t + Number(v), 0).toFixed(2));
  for (const o of OPERACOES) {
    const nomeParceiro = PARCEIROS.find((x) => x.chave === o.parceiro).nome;
    const itemLista = opsExist.find((x) => x.data_emissao === dia(o.d) && x.direcao === o.direcao
      && normalizar(x.parceiro_nome) === normalizar(nomeParceiro) && Number(x.valor_total) === Number(totalDe(o)));
    const opCriar = operacao(`fin:${o.chave}`);
    const querConfirmar = !o.rascunho;
    let doc = itemLista ?? null;
    if (!doc) {
      conta('operações financeiras', 'criar');
      if (!executar) continue;
      const itens = o.produto
        ? [{ tipo_item: 'MERCADORIA', produto_id: prod[o.produto[0]].id, local_estoque_id: local[LOCAIS[0]].id, unidade: o.produto[1], quantidade: o.produto[2], valor_unitario: o.produto[3] }]
        : [];
      const valor = totalDe(o);
      doc = await enviar('POST', '/operacoes-financeiras', {
        empresa_id: empresaId, operation_id: opCriar, direcao: o.direcao, conteudo: o.conteudo,
        condicao: o.venc.length > 1 ? 'PARCELADO' : 'PRAZO', parceiro_id: parc[o.parceiro].id,
        data_emissao: dia(o.d), descricao: o.desc, ...(o.produto ? { data_operacional: dia(o.d), efeito_fisico_confirmado: true, itens } : { valor_bruto: valor }),
        rateio_modo: 'PERCENTUAL',
        rateios: [{ natureza_id: nat[o.natureza].id, centro_custo_id: cc[o.centro].id, centro_resultado_id: cr[CENTROS_RESULTADO[0]].id, percentual: '100' }],
        parcelas: o.venc.map(([dv, v]) => ({ vencimento: dia(dv), valor: v })),
      });
    } else conta('operações financeiras', 'existe');
    if (!executar || !doc) continue;
    // Confirmação e liquidação (as duas idempotentes por operation_id; só roda o que falta).
    let det = await enviar('GET', `/operacoes-financeiras/${doc.id}?${q}`);
    if (querConfirmar && det.status === 'RASCUNHO') {
      await enviar('POST', `/operacoes-financeiras/${doc.id}/confirmar`, { empresa_id: empresaId, operation_id: operacao(`fin-conf:${o.chave}`), versao: det.versao ?? doc.versao ?? 1 });
      det = await enviar('GET', `/operacoes-financeiras/${doc.id}?${q}`);
    }
    if (o.pago && det.status === 'CONFIRMADO') {
      const titulo = (det.titulos ?? [])[0];
      if (!titulo) throw new Error(`operação ${o.chave}: sem título após a confirmação`);
      await enviar('POST', `/titulos-financeiros/${titulo.id}/liquidacoes`, {
        empresa_id: empresaId, operation_id: operacao(`fin-liq:${o.chave}`), valor: o.pago[0], data: dia(o.pago[1]), metodo: o.pago[2],
        observacao: 'Liquidação da conta demonstração',
      });
    }
  }
  void ehFicticio;
};
