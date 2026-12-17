/**
 * Descoberta do sistema (D-PROD-603) — comparação entre revisões e contratos publicados, PURA.
 *
 *  - `compararInventarios(antes, depois)`: o que entrou, saiu ou mudou (entradas, efeito, permissão, eventos,
 *    classe, variantes). Mudança SEMÂNTICA (permissão, efeito, obrigatório novo, tipo removido) pede revisão.
 *    A linha do arquivo de origem não conta: mover código não é mudança.
 *  - `contratosPublicados(inventario)`: a fonte única do que a IA já pode chamar — derivada do catálogo e do
 *    registro, nunca escrita à mão. A base em `config/descoberta-contratos-publicados.json` é gerada por
 *    `npm run descoberta:sistema -- --atualizar-base`.
 *  - `regressoes(base, atuais)`: o que QUEBRA um contrato publicado (bloqueia o gate). Acréscimos só aparecem
 *    no relatório; a lacuna histórica nunca reprova.
 */

const ordenar = (lista, chave = (x) => x) => [...lista].sort((a, b) => (chave(a) < chave(b) ? -1 : chave(a) > chave(b) ? 1 : 0));
const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** Obrigatórios de uma entrada (corpo em união: os obrigatórios de todas as formas). */
const obrigatoriosDe = (entradas) => {
  if (!entradas) return [];
  const doCorpo = (corpo) => (corpo?.formas ? corpo.formas.flatMap((f) => doCorpo(f)) : (corpo?.campos ?? []).filter((c) => c.obrigatorio).map((c) => `corpo.${c.nome}`));
  const daConsulta = (entradas.consulta?.campos ?? []).filter((c) => c.obrigatorio).map((c) => `consulta.${c.nome}`);
  return ordenar([...new Set([...(entradas.caminho ?? []).map((p) => `caminho.${p}`), ...doCorpo(entradas.corpo), ...daConsulta])]);
};

const camposComparaveis = (rota) => ({
  classe: rota.classe,
  efeito: rota.efeito,
  permissao: rota.permissao,
  eventos: rota.eventos,
  operacoes: rota.operacoes,
  obrigatorios: obrigatoriosDe(rota.entradas),
  entradas: rota.entradas,
  tipos: rota.variantes.map((v) => v.id),
});

/** Campos cuja mudança é semântica (pede revisão). */
const SEMANTICOS = new Set(['classe', 'efeito', 'permissao', 'eventos', 'operacoes', 'obrigatorios', 'tipos']);

/**
 * @param {any} antes @param {any} depois
 */
export const compararInventarios = (antes, depois) => {
  const a = new Map(antes.rotas.map((r) => [r.id, r]));
  const d = new Map(depois.rotas.map((r) => [r.id, r]));
  const adicionadas = ordenar([...d.keys()].filter((k) => !a.has(k)));
  const removidas = ordenar([...a.keys()].filter((k) => !d.has(k)));
  const alteradas = [];
  for (const id of ordenar([...d.keys()].filter((k) => a.has(k)))) {
    const ca = camposComparaveis(a.get(id));
    const cd = camposComparaveis(d.get(id));
    const campos = Object.keys(cd).filter((k) => !igual(ca[k], cd[k]));
    if (!campos.length) continue;
    const detalhes = {};
    if (campos.includes('obrigatorios')) {
      detalhes.obrigatorios_novos = cd.obrigatorios.filter((x) => !ca.obrigatorios.includes(x));
      detalhes.obrigatorios_retirados = ca.obrigatorios.filter((x) => !cd.obrigatorios.includes(x));
    }
    if (campos.includes('tipos')) {
      detalhes.tipos_novos = cd.tipos.filter((x) => !ca.tipos.includes(x));
      detalhes.tipos_retirados = ca.tipos.filter((x) => !cd.tipos.includes(x));
    }
    if (campos.includes('permissao')) detalhes.permissao = { antes: ca.permissao, depois: cd.permissao };
    if (campos.includes('efeito')) detalhes.efeito = { antes: ca.efeito, depois: cd.efeito };
    alteradas.push({ id, campos, semantica: campos.some((c) => SEMANTICOS.has(c)), detalhes });
  }
  return {
    de: antes.revisao ?? null,
    para: depois.revisao ?? null,
    adicionadas,
    removidas,
    alteradas,
    pede_revisao: removidas.length > 0 || alteradas.some((x) => x.semantica),
  };
};

/** Tipos que a rota aceita de fato: variantes cujos valores estão na lista fechada do corpo. */
const tiposAceitos = (rota) => {
  if (!rota) return [];
  const campos = rota.entradas?.corpo?.campos ?? [];
  const aceita = (disc) =>
    Object.entries(disc ?? {}).every(([c, v]) => {
      const valores = campos.find((x) => x.nome === c)?.valores;
      return !valores || valores.includes(v);
    });
  return rota.variantes.filter((v) => aceita(v.discriminador)).map((v) => v.id.split('#')[1]);
};

/**
 * Contratos publicados: uma linha por operação do catálogo, com o que a IA depende para chamá-la.
 * @param {any} inventario
 */
export const contratosPublicados = (inventario) => {
  const rotas = new Map(inventario.rotas.map((r) => [`${r.metodo} ${r.url}`, r]));
  const contratos = {};
  for (const op of inventario.operacoes) {
    const rota = rotas.get(op.rota);
    contratos[op.operacao] = {
      rota: op.rota,
      registrada: Boolean(rota),
      tipo: op.tipo_catalogo,
      guarda: op.permissao.guarda,
      exige: op.permissao.exige,
      discriminador: op.discriminador,
      obrigatorios: obrigatoriosDe(rota?.entradas),
      eventos: op.eventos,
      tipos_aceitos: tiposAceitos(rota),
    };
  }
  return { formato: 1, contratos: Object.fromEntries(ordenar(Object.keys(contratos)).map((k) => [k, contratos[k]])) };
};

/**
 * Regressões de contratos publicados: base (`config/…`) × contratos da revisão atual.
 * @param {any} base @param {any} atuais
 * @returns {{ regressoes: Array<{ operacao: string, motivo: string }>, novas: string[] }}
 */
export const regressoes = (base, atuais) => {
  const lista = [];
  const b = base?.contratos ?? {};
  const a = atuais?.contratos ?? {};
  for (const [id, cb] of Object.entries(b)) {
    const ca = a[id];
    if (!ca) {
      lista.push({ operacao: id, motivo: 'operação publicada foi removida do catálogo' });
      continue;
    }
    if (ca.rota !== cb.rota) lista.push({ operacao: id, motivo: `rota mudou: ${cb.rota} → ${ca.rota}` });
    if (ca.tipo !== cb.tipo) lista.push({ operacao: id, motivo: `tipo mudou: ${cb.tipo} → ${ca.tipo}` });
    if (!igual(ca.guarda, cb.guarda) || !igual(ca.exige, cb.exige)) lista.push({ operacao: id, motivo: 'permissão mudou' });
    if (!igual(ca.discriminador, cb.discriminador)) lista.push({ operacao: id, motivo: 'tipo fixado no corpo mudou' });
    const novos = ca.obrigatorios.filter((x) => !cb.obrigatorios.includes(x));
    if (novos.length) lista.push({ operacao: id, motivo: `parâmetro obrigatório novo: ${novos.join(', ')}` });
    const semEvento = cb.eventos.filter((x) => !ca.eventos.includes(x));
    if (semEvento.length) lista.push({ operacao: id, motivo: `deixou de emitir: ${semEvento.join(', ')}` });
    const semTipo = cb.tipos_aceitos.filter((x) => !ca.tipos_aceitos.includes(x));
    if (semTipo.length) lista.push({ operacao: id, motivo: `a rota deixou de aceitar: ${semTipo.join(', ')}` });
    if (cb.registrada && !ca.registrada) lista.push({ operacao: id, motivo: 'a rota do contrato saiu do registro' });
  }
  return { regressoes: ordenar(lista, (r) => `${r.operacao} ${r.motivo}`), novas: ordenar(Object.keys(a).filter((k) => !b[k])) };
};
