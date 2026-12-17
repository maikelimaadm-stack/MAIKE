/**
 * Conhecimento do produto (D-PROD-604) — montagem. Pura e determinística.
 *
 * A partir do inventário revisado da descoberta (D-PROD-603), do catálogo do sistema, do menu e dos rótulos
 * traduzíveis, descreve o que o produto TEM, em entradas pequenas e versionadas:
 *  - `tela`: uma tela do menu (ou de permissão), com as operações que ela libera;
 *  - `modulo`: um módulo do catálogo, com seus dados e tipos de cadastro;
 *  - `operacao`: uma operação do catálogo, com rota, campos, prévia, recibo e fatos que emite;
 *  - `campo`: um campo das operações, com nome legível, tipos, valores aceitos e onde é usado;
 *  - `fluxo`: o caminho de uma gravação — achar os ids, prévia, gravar, fatos emitidos e automações que reagem;
 *  - `fluxo_negocio`: um serviço do campo de ponta a ponta (apartação, compra, conta a pagar…), com a ordem dos
 *    passos, os pré-requisitos (cada um com a origem no código) e os cuidados — revisado em `fluxosNegocio.js`.
 *
 * Cada entrada traz a ORIGEM (arquivo e símbolo) e uma VERSÃO (hash do próprio conteúdo): a resposta do chat cita
 * as duas. E traz a PERMISSÃO no formato do catálogo, para o filtro por direitos (`conhecimentoProduto.js`).
 *
 * Isolamento: recebe o inventário pronto e não importa a descoberta. Conhecer uma operação não dá direito de
 * chamá-la: o direito continua só nas listas do assistente e nas guardas das rotas.
 */

import { createHash } from 'node:crypto';

import { FLUXOS_NEGOCIO } from './fluxosNegocio.js';
import { IDIOMA_PADRAO, IDIOMAS } from './rotulos/index.js';

export const FORMATO = 1;

/** O que ainda não é fonte (honesto: o relatório mostra). */
export const FONTES_PENDENTES = Object.freeze([
  { fonte: 'manuais', motivo: 'ainda não há manual revisado no repositório para ler' },
  { fonte: 'testes', motivo: 'os testes ainda não são lidos como descrição de comportamento' },
]);

const TIPOS_QUE_GRAVAM = new Set(['confirmacao', 'edicao', 'exclusao', 'cancelamento']);

/** JSON com chaves ordenadas (a versão não pode depender da ordem de montagem). */
const canonico = (v) => {
  if (Array.isArray(v)) return `[${v.map(canonico).join(',')}]`;
  if (v && typeof v === 'object') {
    return `{${Object.keys(v)
      .filter((k) => v[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonico(v[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(v);
};
export const hashCurto = (v, n = 12) => createHash('sha256').update(canonico(v)).digest('hex').slice(0, n);

const versionar = (entrada) => ({ ...entrada, versao: hashCurto(entrada) });

/** "data_movimentacao" → "Data movimentacao" (rótulo derivado, marcado como tal). */
const derivarRotulo = (nome) => {
  const s = String(nome).replace(/_ids?$/, '').replace(/_/g, ' ').trim();
  return s ? s[0].toUpperCase() + s.slice(1) : String(nome);
};

const unicos = (xs) => [...new Set(xs.filter((x) => x !== undefined && x !== null && x !== ''))];
const ordenados = (xs) => unicos(xs).sort();

/** Rótulos em todos os idiomas: o que o idioma tiver; o resto fica para a volta ao padrão em tempo de execução. */
const emIdiomas = (montar) => {
  /** @type {Record<string, any>} */
  const r = {};
  for (const [idioma, dic] of Object.entries(IDIOMAS)) {
    const v = montar(dic, idioma === IDIOMA_PADRAO);
    if (v) r[idioma] = v;
  }
  return r;
};

/** Menu plano: id da tela → { titulo, grupo, secao, pagina }. */
const indexarMenu = (menu) => {
  /** @type {Map<string, {titulo: string, grupo: string, secao: string|null, pagina: string|null}>} */
  const m = new Map();
  for (const grupo of menu ?? []) {
    for (const item of grupo.submenu ?? []) {
      m.set(item.id, { titulo: item.title, grupo: grupo.title, secao: item.secao ?? null, pagina: item.url ?? null });
    }
  }
  return m;
};

/** Campos de uma operação do inventário (corpo e consulta), sem repetir nome. */
const camposDaOperacao = (opInv) => {
  const todos = [...(opInv?.entradas?.corpo?.campos ?? []), ...(opInv?.entradas?.consulta?.campos ?? [])];
  /** @type {Map<string, any>} */
  const porNome = new Map();
  for (const c of todos) if (!porNome.has(c.nome)) porNome.set(c.nome, c);
  return [...porNome.values()]
    .map((c) => ({ nome: c.nome, tipo: c.tipo, obrigatorio: Boolean(c.obrigatorio), ...(c.valores ? { valores: [...c.valores] } : {}) }))
    .sort((a, b) => a.nome.localeCompare(b.nome));
};

/**
 * @param {{
 *   catalogo: { modulos: any[], operacoes: any[], cadastros: any[] },
 *   inventario: { operacoes: any[], rotas: any[], eventos: any[], telas: any[] },
 *   menu: any[],
 *   telas: Record<string, { modulo: string, tela: string }>,
 *   fluxosNegocio?: ReadonlyArray<import('./fluxosNegocio.js').FluxoNegocio>,
 * }} fontes
 */
export const montarConhecimento = ({ catalogo, inventario, menu, telas, fluxosNegocio = FLUXOS_NEGOCIO }) => {
  const menuPorTela = indexarMenu(menu);
  const opsInv = new Map((inventario.operacoes ?? []).map((o) => [o.operacao, o]));
  const rotasInv = new Map((inventario.rotas ?? []).map((r) => [`${r.metodo} ${r.url}`, r]));
  const eventosInv = new Map((inventario.eventos ?? []).map((e) => [e.id.replace(/^evento:/, ''), e]));
  const modulos = [...catalogo.modulos].sort((a, b) => a.id.localeCompare(b.id));
  const eventosCat = new Map(modulos.flatMap((m) => (m.eventos ?? []).map((e) => [e.id, { ...e, modulo: m.id }])));
  const operacoes = [...catalogo.operacoes].sort((a, b) => a.id.localeCompare(b.id));
  const arquivoDoModulo = (id) => `backend/src/catalogoSistema/modulos/${id}.js`;
  const simboloDoModulo = (id) => `MODULO_${id.toUpperCase()}`;

  /** @type {any[]} */
  const entradas = [];

  // Telas: as do inventário (as que alguma rota exige), com o nome do menu.
  for (const t of [...(inventario.telas ?? [])].sort((a, b) => a.id.localeCompare(b.id))) {
    const alvo = telas[t.chave];
    if (!alvo) continue;
    const doMenu = menuPorTela.get(alvo.tela) ?? null;
    const libera = operacoes.filter((op) => (op.permissao?.exige ?? []).some(([k]) => k === t.chave)).map((op) => op.id);
    entradas.push(
      versionar({
        id: `tela:${alvo.tela}`,
        tipo: 'tela',
        chave: t.chave,
        grupo_permissao: alvo.modulo,
        pagina: doMenu?.pagina ?? null,
        no_menu: Boolean(doMenu),
        operacoes: libera,
        rotulos: emIdiomas((dic, padrao) => {
          const rotulo = (padrao ? doMenu?.titulo : null) ?? dic.telas_fora_do_menu?.[alvo.tela] ?? (padrao ? derivarRotulo(alvo.tela) : null);
          const sin = dic.telas?.[alvo.tela]?.sinonimos ?? [];
          if (!rotulo && !sin.length) return null;
          const onde = doMenu ? `no menu ${doMenu.grupo}${doMenu.secao ? `, seção ${doMenu.secao}` : ''}` : 'fora do menu';
          return {
            ...(rotulo ? { rotulo } : {}),
            sinonimos: [...sin],
            ...(padrao ? { descricao: `Tela ${rotulo} (${onde}). ${libera.length ? `Libera ${libera.length} operação(ões) do catálogo.` : 'Nenhuma operação do catálogo depende dela ainda.'}` } : {}),
          };
        }),
        origem: doMenu ? { arquivo: 'src/lib/menuConfig.js', simbolo: `DEFAULT_MENU.${alvo.tela}` } : { arquivo: 'backend/src/shared/auth/autorizacaoTela.js', simbolo: `TELAS.${t.chave}` },
        permissao: { exige: [[t.chave, 'visualizar']] },
      }),
    );
  }

  // Módulos do catálogo.
  for (const m of modulos) {
    entradas.push(
      versionar({
        id: `modulo:${m.id}`,
        tipo: 'modulo',
        dados: (m.dados ?? []).map((d) => ({ entidade: d.entidade, descricao: d.descricao })),
        cadastros: (m.cadastros ?? []).map((c) => ({ id: c.id, entidade: c.entidade, descricao: c.descricao })),
        operacoes: (m.operacoes ?? []).map((o) => o.id).sort(),
        rotulos: emIdiomas((dic, padrao) => ({
          ...(padrao ? { rotulo: m.nome, descricao: m.descricao } : {}),
          sinonimos: [...(dic.modulos?.[m.id]?.sinonimos ?? [])],
        })),
        origem: { arquivo: arquivoDoModulo(m.id), simbolo: simboloDoModulo(m.id) },
        permissao: { via_operacoes: (m.operacoes ?? []).map((o) => o.id).sort() },
      }),
    );
  }

  // Operações.
  /** @type {Map<string, {tipos: Set<string>, valores: Set<string>, usado_em: string[], obrigatorio_em: string[]}>} */
  const campos = new Map();
  for (const op of operacoes) {
    const inv = opsInv.get(op.id);
    const lista = camposDaOperacao(inv);
    for (const c of lista) {
      const atual = campos.get(c.nome) ?? { tipos: new Set(), valores: new Set(), usado_em: [], obrigatorio_em: [] };
      atual.tipos.add(c.tipo);
      for (const v of c.valores ?? []) atual.valores.add(v);
      atual.usado_em.push(op.id);
      if (c.obrigatorio) atual.obrigatorio_em.push(op.id);
      campos.set(c.nome, atual);
    }
    const rotaInv = rotasInv.get(`${op.rota.metodo} ${op.rota.url}`);
    entradas.push(
      versionar({
        id: `operacao:${op.id}`,
        tipo: 'operacao',
        modulo: op.modulo,
        tipo_operacao: op.tipo,
        grava: TIPOS_QUE_GRAVAM.has(op.tipo),
        rota: `${op.rota.metodo} ${op.rota.url}`,
        campos: lista,
        ...(op.previa ? { previa: op.previa } : {}),
        ...(op.recibo ? { recibo: true } : {}),
        emite: [...(op.emite ?? [])].sort(),
        alvos: (op.alvos ?? []).map((a) => ({ cadastro: a.cadastro, campo: a.campo })),
        rotulos: emIdiomas((dic, padrao) => ({
          ...(padrao ? { rotulo: op.descricao, descricao: op.descricao } : {}),
          sinonimos: [...(dic.modulos?.[op.modulo]?.sinonimos ?? [])],
        })),
        origem: { arquivo: arquivoDoModulo(op.modulo), simbolo: `${simboloDoModulo(op.modulo)}.operacoes.${op.id}` },
        ...(rotaInv?.origem ? { origem_rota: { arquivo: rotaInv.origem.arquivo, simbolo: rotaInv.origem.simbolo } } : {}),
        permissao: { exige: (op.permissao?.exige ?? []).map(([k, a]) => [k, a]) },
      }),
    );
  }

  // Campos.
  for (const nome of [...campos.keys()].sort()) {
    const c = /** @type {any} */ (campos.get(nome));
    const usado = ordenados(c.usado_em);
    entradas.push(
      versionar({
        id: `campo:${nome}`,
        tipo: 'campo',
        nome,
        tipos: ordenados([...c.tipos]),
        ...(c.valores.size ? { valores: ordenados([...c.valores]) } : {}),
        usado_em: usado,
        obrigatorio_em: ordenados(c.obrigatorio_em),
        rotulos: emIdiomas((dic, padrao) => {
          const r = dic.campos?.[nome];
          if (!r && !padrao) return null;
          return {
            rotulo: r?.rotulo ?? derivarRotulo(nome),
            rotulo_fonte: r?.rotulo ? 'revisado' : 'derivado',
            sinonimos: [...(r?.sinonimos ?? [])],
          };
        }),
        origem: IDIOMAS[IDIOMA_PADRAO].campos?.[nome]
          ? { arquivo: 'backend/src/conhecimentoProduto/rotulos/ptBR.js', simbolo: `PT_BR.campos.${nome}` }
          : { arquivo: 'backend/src/catalogoSistema/catalogoSistema.js', simbolo: 'CATALOGO.operacoes' },
        permissao: { via_operacoes: usado },
      }),
    );
  }

  // Fluxos: um por gravação.
  for (const op of operacoes.filter((o) => TIPOS_QUE_GRAVAM.has(o.tipo))) {
    const cadastrosAlvo = new Set((op.alvos ?? []).map((a) => a.cadastro));
    const leituras = operacoes.filter((o) => o.tipo === 'leitura' && o.modulo === op.modulo);
    // As listas do formulário (`.opcoes_`) quando o módulo tem; senão as leituras do mesmo tipo de cadastro.
    const opcoes = leituras.filter((o) => /\.opcoes_/.test(o.id));
    const achar = (opcoes.length ? opcoes : leituras.filter((o) => (o.alvos ?? []).some((a) => cadastrosAlvo.has(a.cadastro)))).map((o) => o.id);
    /** @type {any[]} */
    const passos = [];
    if (achar.length) passos.push({ passo: 'achar_ids', operacoes: achar });
    if (op.previa) passos.push({ passo: 'previa', operacoes: [op.previa] });
    passos.push({ passo: 'gravar', operacoes: [op.id], confirmacao_obrigatoria: true });
    const fatos = (op.emite ?? []).slice().sort().map((id) => ({
      id,
      descricao: eventosCat.get(id)?.descricao ?? null,
      na_central: Boolean(eventosInv.get(id)?.na_central),
    }));
    if (fatos.length) passos.push({ passo: 'fatos_emitidos', eventos: fatos });
    if (fatos.some((f) => f.na_central)) passos.push({ passo: 'automacoes_podem_reagir', eventos: fatos.filter((f) => f.na_central).map((f) => f.id) });
    entradas.push(
      versionar({
        id: `fluxo:${op.id}`,
        tipo: 'fluxo',
        modulo: op.modulo,
        passos,
        rotulos: emIdiomas((dic, padrao) => ({
          ...(padrao
            ? {
                rotulo: `Como: ${op.descricao}`,
                descricao: [
                  achar.length ? 'Primeiro acha os ids nas listas' : null,
                  op.previa ? 'mostra a prévia sem gravar' : null,
                  'grava só depois da confirmação da pessoa',
                  fatos.length ? `e registra ${fatos.map((f) => f.id).join(', ')}` : null,
                ]
                  .filter(Boolean)
                  .join(', ')
                  .concat('.'),
              }
            : {}),
          sinonimos: [...(dic.modulos?.[op.modulo]?.sinonimos ?? [])],
        })),
        origem: { arquivo: arquivoDoModulo(op.modulo), simbolo: `${simboloDoModulo(op.modulo)}.operacoes.${op.id}` },
        permissao: { exige: (op.permissao?.exige ?? []).map(([k, a]) => [k, a]) },
      }),
    );
  }

  // Fluxos de negócio: a ordem e os pré-requisitos de um serviço do campo, de ponta a ponta.
  const idsCatalogo = new Set(operacoes.map((o) => o.id));
  for (const f of fluxosNegocio) {
    const desconhecida = f.passos.find((p) => p.operacao && !idsCatalogo.has(p.operacao));
    if (desconhecida) throw new Error(`fluxo de negócio ${f.id}: operação fora do catálogo (${desconhecida.operacao})`);
    const usadas = ordenados(f.passos.map((p) => p.operacao));
    const idiomas = Object.keys(IDIOMAS).filter((idioma) => f.textos[idioma]);
    for (const idioma of idiomas) {
      const t = f.textos[idioma];
      if (t.passos.length !== f.passos.length || t.regras.length !== f.regras.length) {
        throw new Error(`fluxo de negócio ${f.id} (${idioma}): textos fora do número de passos ou regras`);
      }
    }
    entradas.push(
      versionar({
        id: `fluxo_negocio:${f.id}`,
        tipo: 'fluxo_negocio',
        modulo: f.modulo,
        passos: f.passos.map((p, i) => ({ ordem: i + 1, ...(p.operacao ? { operacao: p.operacao } : { ferramenta: p.ferramenta }) })),
        regras: f.regras.map((r) => ({ origem: { arquivo: r.arquivo, simbolo: r.simbolo } })),
        operacoes: usadas,
        // Rótulo, sinônimos e descrição seguem o formato das outras entradas; passos, regras e cuidados vão em `textos`.
        rotulos: Object.fromEntries(idiomas.map((i) => [i, { rotulo: f.textos[i].rotulo, sinonimos: [...f.textos[i].sinonimos], descricao: f.textos[i].descricao }])),
        textos: Object.fromEntries(
          idiomas.map((i) => {
            const t = f.textos[i];
            return [i, { gatilhos: [...t.gatilhos], passos: [...t.passos], regras: [...t.regras], cuidados: [...t.cuidados] }];
          }),
        ),
        origem: { arquivo: 'backend/src/conhecimentoProduto/fluxosNegocio.js', simbolo: `FLUXOS_NEGOCIO.${f.id}` },
        permissao: { via_operacoes: usadas },
      }),
    );
  }

  entradas.sort((a, b) => a.id.localeCompare(b.id));
  const totais = entradas.reduce((acc, e) => ({ ...acc, [e.tipo]: (acc[e.tipo] ?? 0) + 1 }), /** @type {Record<string, number>} */ ({}));
  return {
    formato: FORMATO,
    revisao: hashCurto(entradas.map((e) => [e.id, e.versao]), 16),
    idioma_padrao: IDIOMA_PADRAO,
    idiomas: Object.keys(IDIOMAS).sort(),
    fontes: {
      lidas: ['inventario da descoberta (D-PROD-603)', 'catalogo do sistema', 'menu', 'rotulos revisados', 'fluxos de negocio revisados'],
      pendentes: FONTES_PENDENTES.map((f) => ({ ...f })),
    },
    totais: { entradas: entradas.length, ...totais },
    entradas,
  };
};

/** Arquivo JS gerado (o servidor importa sem ler disco nem rodar a descoberta). */
export const renderizarModulo = (conhecimento) => {
  const { entradas, ...cabecalho } = conhecimento;
  return [
    '// GERADO por `npm run conhecimento:produto` (D-PROD-604). Não edite à mão: mude o catálogo, o menu ou os',
    '// rótulos e gere de novo. O gate da descoberta reprova se este arquivo não bater com o sistema.',
    `export const CONHECIMENTO_PRODUTO = Object.freeze({ ...${JSON.stringify(cabecalho)}, entradas: [`,
    // Uma entrada por linha: o diff de uma mudança mostra só a entrada que mudou.
    ...entradas.map((e) => `${JSON.stringify(e)},`),
    '] });',
    '',
  ].join('\n');
};
