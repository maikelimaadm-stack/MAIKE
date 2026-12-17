/**
 * Descoberta do sistema (D-PROD-603) — resumo legível do inventário, PURO. Artefato derivado: nunca editar à mão.
 */

const pct = (n, d) => (d ? `${Math.round((n / d) * 100)}%` : '—');

/**
 * @param {any} inv inventário
 * @param {{ comparacao?: any, regressoes?: any }} [extras]
 */
export const renderizarResumo = (inv, extras = {}) => {
  const t = inv.totais;
  const l = [];
  l.push('# Descoberta do sistema — resumo');
  l.push('');
  l.push('> Gerado por `npm run descoberta:sistema`. Não editar: o JSON ao lado é a fonte, este texto é derivado.');
  l.push('');
  l.push(`Revisão: \`${inv.revisao ?? 'desconhecida'}\` · formato ${inv.formato}`);
  l.push('');
  l.push('## Totais');
  l.push('');
  l.push(`- Rotas no registro: **${t.rotas}** (${Object.entries(t.rotas_por_classe).map(([k, v]) => `${k} ${v}`).join(', ')})`);
  l.push(`- Operações de rota (tipos de comando contados um a um): **${t.operacoes_de_rota}**; rotas com mais de um tipo: ${t.rotas_com_tipos}`);
  l.push(`- Operações no catálogo: **${t.operacoes_catalogo}**; executáveis pelo chat hoje: ${t.operacoes_executaveis}`);
  l.push(`- Eventos declarados: ${t.eventos} · entidades: ${t.entidades} · telas de permissão: ${t.telas} · páginas: ${t.paginas}`);
  l.push(`- Divergências catálogo × registro: **${t.divergencias}** · lacunas (negócio sem contrato): **${t.lacunas}**`);
  l.push('');
  l.push('## Cobertura por domínio');
  l.push('');
  l.push(inv.cobertura.regra + '.');
  l.push('');
  l.push('| Domínio | Documentadas / total | Executáveis | Consultas doc./total | Escritas doc./total | Gatilhos | Excluídas | Só admin | Incertas |');
  l.push('|---|---|---|---|---|---|---|---|---|');
  for (const [dom, c] of Object.entries(inv.cobertura.por_dominio)) {
    const excl = Object.entries(c.excluidas).map(([k, v]) => `${k} ${v}`).join(', ') || '0';
    l.push(`| ${dom} | ${c.documentadas}/${c.denominador} (${pct(c.documentadas, c.denominador)}) | ${c.executaveis} | ${c.consultas.documentadas}/${c.consultas.total} | ${c.escritas.documentadas}/${c.escritas.total} | ${c.gatilhos} | ${excl} | ${c.so_administrador} | ${c.incertas} |`);
  }
  l.push('');
  l.push(`Perguntas sobre o sistema que o catálogo já responde: ${inv.cobertura.perguntas_sobre_o_sistema.respondiveis}. POP: ${inv.cobertura.pop}.`);
  l.push('');
  l.push('## Divergências');
  l.push('');
  if (!inv.divergencias.length) l.push('Nenhuma.');
  for (const d of inv.divergencias) l.push(`- \`${d.tipo}\` em \`${d.alvo}\`: ${d.detalhe}`);
  l.push('');
  l.push('## Operações publicadas com lacuna');
  l.push('');
  const comLacuna = inv.operacoes.filter((o) => o.lacunas.length);
  if (!comLacuna.length) l.push('Nenhuma.');
  for (const o of comLacuna) l.push(`- \`${o.operacao}\`: ${o.lacunas.map((x) => x.replace('_', ' ')).join(', ')}`);
  l.push('');
  l.push('Prévia só se aplica a confirmação; evento e recibo só a quem grava.');
  l.push('');
  l.push('## Rotas de tipo de comando');
  l.push('');
  for (const r of inv.rotas.filter((x) => x.variantes.length)) {
    l.push(`- \`${r.metodo} ${r.url}\`: ${r.variantes.map((v) => `${Object.values(v.discriminador).join('/')} → ${v.operacoes.join(', ') || 'sem contrato'}`).join('; ')}`);
  }
  l.push('');
  l.push('## Lacunas por domínio (negócio sem contrato)');
  l.push('');
  const porDominio = {};
  for (const x of inv.lacunas) (porDominio[x.dominio] ??= []).push(x);
  for (const [dom, itens] of Object.entries(porDominio).sort()) {
    const consultas = itens.filter((x) => x.efeito === 'leitura').length;
    l.push(`- **${dom}**: ${itens.length} (${consultas} consultas, ${itens.length - consultas} escritas)`);
  }
  l.push('');
  l.push('A lista completa está no JSON (`lacunas`). Só engenharia vê esta lista; nada dela chega ao chat.');
  l.push('');
  l.push('## Incertezas');
  l.push('');
  const inc = {};
  for (const r of inv.rotas) for (const i of r.incertezas) inc[i] = (inc[i] ?? 0) + 1;
  if (!Object.keys(inc).length) l.push('Nenhuma.');
  for (const [k, v] of Object.entries(inc).sort()) l.push(`- ${k}: ${v}`);
  if (extras.comparacao) {
    const c = extras.comparacao;
    l.push('');
    l.push('## Comparação com a revisão anterior');
    l.push('');
    l.push(`De \`${c.de ?? '?'}\` para \`${c.para ?? '?'}\`: ${c.adicionadas.length} rotas novas, ${c.removidas.length} removidas, ${c.alteradas.length} alteradas${c.pede_revisao ? ' — **pede revisão**' : ''}.`);
    for (const x of c.removidas) l.push(`- removida: \`${x}\``);
    for (const x of c.alteradas.filter((y) => y.semantica)) l.push(`- mudou (${x.campos.join(', ')}): \`${x.id}\``);
  }
  if (extras.regressoes) {
    l.push('');
    l.push('## Contratos publicados');
    l.push('');
    const r = extras.regressoes;
    l.push(r.regressoes.length ? `**${r.regressoes.length} regressões:**` : 'Nenhuma regressão.');
    for (const x of r.regressoes) l.push(`- \`${x.operacao}\`: ${x.motivo}`);
    if (r.novas.length) l.push(`Novas operações publicadas desde a base: ${r.novas.map((x) => `\`${x}\``).join(', ')}.`);
  }
  l.push('');
  return l.join('\n');
};
