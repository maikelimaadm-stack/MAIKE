/**
 * Descoberta do sistema (D-PROD-603) — o inventário, PURO.
 *
 * Recebe as fontes coletadas (`coletaFontes.js`, ou fontes fictícias nos testes) e devolve um inventário
 * determinístico: mesma entrada, mesmo JSON, em qualquer ordem de registro. Não importa nada do app.
 *
 * Unidade de conta: a OPERAÇÃO, não a rota. Uma rota de comando que aceita vários tipos (`tipo` com lista
 * fechada num caminho `/comandos/`, ou valores fixados pelo catálogo em `corpo_fixo`) vira uma variante por
 * tipo; a contagem de cobertura usa as variantes.
 *
 * Alcance: o inventário só RELATA o que o chat já pode fazer, lendo as listas executáveis do catálogo. Nada
 * aqui concede direito; um item descoberto fica `executavel: false` até ser publicado no catálogo.
 */

import { classificarRota, dominioDaPasta, efeitoDaForma, efeitoDoTipoCatalogo } from './classificacao.js';

export const FORMATO = 1;

export const ESTADOS_DE_ALCANCE = Object.freeze([
  'visivel_engenharia',
  'documentado',
  'consultavel',
  'preparavel_com_confirmacao',
  'automacao',
  'indisponivel',
]);

const ordenar = (lista, chave = (x) => x) => [...lista].sort((a, b) => (chave(a) < chave(b) ? -1 : chave(a) > chave(b) ? 1 : 0));
const unicos = (lista) => ordenar([...new Set(lista)]);

/** Resumo de um tipo JSON. */
const tipoDe = (s) => {
  if (!s || typeof s !== 'object') return 'desconhecido';
  if (Array.isArray(s.type)) return s.type.join('|');
  if (s.type) return s.type;
  if (s.oneOf || s.anyOf) return 'uniao';
  return 'livre';
};

/**
 * Campos de um schema de objeto: nome, tipo, obrigatório e a lista fechada de valores, quando houver.
 * Corpo em união (oneOf/anyOf) guarda cada forma. Sem schema: nulo (o relatório diz "não declarado").
 * @param {any} schema
 */
export const resumirSchema = (schema) => {
  if (!schema || typeof schema !== 'object') return null;
  const formas = schema.oneOf ?? schema.anyOf;
  // D-PROD-604: `anyOf` só de `required` sobre as propriedades do próprio objeto não é outra forma de corpo: são
  // grupos de campos alternativos (ex.: quantidade OU unidade + quantidade_lancamento). Vira `alternativas`.
  const soObrigatorios = Array.isArray(formas) && schema.properties && formas.every((f) => f && typeof f === 'object'
    && Object.keys(f).every((k) => k === 'required') && Array.isArray(f.required) && f.required.every((c) => Object.hasOwn(schema.properties, c)));
  if (Array.isArray(formas) && !soObrigatorios) return { formas: formas.map((f) => resumirSchema(f)) };
  const obrigatorios = new Set(Array.isArray(schema.required) ? schema.required : []);
  const campos = ordenar(
    Object.entries(schema.properties ?? {}).map(([nome, s]) => {
      const campo = { nome, tipo: tipoDe(s), obrigatorio: obrigatorios.has(nome) };
      if (Array.isArray(/** @type {any} */ (s)?.enum)) campo.valores = [.../** @type {any} */ (s).enum].map(String);
      return campo;
    }),
    (c) => c.nome,
  );
  return soObrigatorios ? { campos, alternativas: formas.map((f) => [...f.required].sort()) } : { campos };
};

/** Parâmetros de caminho (`:id`). */
const paramsDaUrl = (url) => [...String(url).matchAll(/:([A-Za-z0-9_]+)/g)].map((m) => m[1]);

/** Operações do catálogo achatadas, com o módulo e a versão. */
const operacoesDoCatalogo = (catalogo) =>
  (catalogo?.modulos ?? []).flatMap((m) => (m.operacoes ?? []).map((op) => ({ ...op, modulo: m.id, versao: m.versao ?? null })));

/** Variantes de uma rota de comando: chaves fixadas pelo catálogo + `tipo` em lista fechada num `/comandos/`. */
const discriminadores = (rota, opsDaRota) => {
  const campos = rota.entradas?.corpo?.campos ?? [];
  const chaves = new Set(opsDaRota.flatMap((op) => Object.keys(op.corpo_fixo ?? {})));
  if (/\/comandos\//.test(rota.url) && campos.some((c) => c.nome === 'tipo' && c.valores)) chaves.add('tipo');
  return ordenar([...chaves]);
};

const chaveRota = (metodo, url) => `${metodo} ${url}`;

/**
 * Monta o inventário.
 * @param {any} fontes
 */
export const montarInventario = (fontes) => {
  const ops = operacoesDoCatalogo(fontes.catalogo);
  const lancaveis = new Set(fontes.executavel?.lancaveis ?? []);
  const consultaveis = new Set(fontes.executavel?.consultaveis ?? []);
  const leiturasDeAutomacao = new Set(fontes.automacao?.leituras ?? []);
  const eventosCentral = new Set(fontes.eventos_central ?? []);
  const eventosDeclarados = (fontes.catalogo?.modulos ?? []).flatMap((m) => (m.eventos ?? []).map((e) => ({ ...e, modulo: m.id, versao: m.versao ?? null })));

  /** @type {Map<string, any[]>} */
  const opsPorRota = new Map();
  for (const op of ops) {
    const k = chaveRota(op.rota?.metodo, op.rota?.url);
    opsPorRota.set(k, [...(opsPorRota.get(k) ?? []), op]);
  }

  const divergencias = [];
  const lacunas = [];
  const rotas = [];
  const vistas = new Set();

  for (const bruta of ordenar(fontes.rotas ?? [], (r) => chaveRota(r.metodo, r.url))) {
    const k = chaveRota(bruta.metodo, bruta.url);
    if (vistas.has(k)) {
      divergencias.push({ tipo: 'rota_duplicada', alvo: `rota:${k}`, detalhe: 'a mesma rota foi registrada duas vezes' });
      continue;
    }
    vistas.add(k);
    const { classe, motivo, incerta } = classificarRota(bruta);
    const { dominio, anotado } = dominioDaPasta(bruta.pasta);
    const opsDaRota = ordenar(opsPorRota.get(k) ?? [], (o) => o.id);
    const forma = efeitoDaForma(bruta.metodo, bruta.url);
    const efeito = opsDaRota.length ? efeitoDoTipoCatalogo(opsDaRota[0].tipo) : forma.efeito;
    const guardas = bruta.guardas ?? [];
    const nomesGuarda = unicos(guardas.flatMap((g) => g.nomes ?? []));
    const soAdministrador = guardas.some((g) => g.so_administrador);
    const guardaPropria = guardas.some((g) => !g.nomeada && !g.exigencia);
    const exigencias = guardas.filter((g) => !g.nomeada && g.exigencia).map((g) => g.exigencia);
    const entradas = {
      caminho: paramsDaUrl(bruta.url),
      corpo: resumirSchema(bruta.schema?.body),
      consulta: resumirSchema(bruta.schema?.querystring),
    };
    const rota = {
      id: `rota:${k}`,
      tipo: 'rota',
      metodo: bruta.metodo,
      url: bruta.url,
      dominio,
      origem: bruta.origem ? { arquivo: bruta.origem.arquivo, simbolo: bruta.origem.simbolo, linha: bruta.origem.linha } : null,
      versao: opsDaRota[0]?.versao ?? null,
      classe,
      escopo: classe === 'publica' ? 'publico' : classe === 'administrativa' ? 'produto' : 'empresa',
      entradas,
      saidas: bruta.schema?.response ?? null,
      efeito,
      permissao: { sessao: Boolean(bruta.autenticada), guardas: nomesGuarda, guarda_propria: guardaPropria, ...(exigencias.length ? { exigencias } : {}), so_administrador: soAdministrador },
      eventos: unicos(opsDaRota.flatMap((o) => o.emite ?? [])),
      operacoes: opsDaRota.map((o) => o.id),
      variantes: [],
      incertezas: [],
    };
    if (incerta) rota.incertezas.push('classe sem regra (rota sem sessão)');
    if (!anotado) rota.incertezas.push(bruta.origem ? `domínio não anotado (pasta ${bruta.pasta ?? 'fora de módulos'})` : 'origem não resolvida');
    if (forma.inferido && !opsDaRota.length) rota.incertezas.push('prévia inferida pelo caminho');
    if (guardaPropria) rota.incertezas.push('guarda própria sem nome (permissão não legível pelo registro)');
    if (rota.entradas.corpo?.formas && !discriminadores(rota, opsDaRota).length) rota.incertezas.push(`corpo com ${rota.entradas.corpo.formas.length} formas sem discriminador`);
    if (classe === 'negocio' && bruta.metodo !== 'GET' && !bruta.schema?.body && !paramsDaUrl(bruta.url).length) rota.incertezas.push('escrita sem schema de entrada');

    // Variantes por discriminador.
    const chaves = discriminadores(rota, opsDaRota);
    if (chaves.length) {
      const campos = rota.entradas.corpo?.campos ?? [];
      const valoresDe = (chave) => campos.find((c) => c.nome === chave)?.valores ?? null;
      const combinacoes = new Map();
      for (const op of opsDaRota) {
        const disc = Object.fromEntries(chaves.filter((c) => op.corpo_fixo?.[c] !== undefined).map((c) => [c, String(op.corpo_fixo[c])]));
        const id = chaves.map((c) => `${c}=${disc[c] ?? '*'}`).join('&');
        combinacoes.set(id, { discriminador: disc, operacoes: [...(combinacoes.get(id)?.operacoes ?? []), op.id] });
        for (const [c, v] of Object.entries(disc)) {
          const aceitos = valoresDe(c);
          if (aceitos && !aceitos.includes(v)) divergencias.push({ tipo: 'discriminador_desconhecido', alvo: `op:${op.id}`, detalhe: `${c}=${v} não está entre os valores aceitos pela rota` });
        }
      }
      if (chaves.length === 1) {
        for (const v of valoresDe(chaves[0]) ?? []) {
          const id = `${chaves[0]}=${v}`;
          if (!combinacoes.has(id)) combinacoes.set(id, { discriminador: { [chaves[0]]: v }, operacoes: [] });
        }
      }
      rota.variantes = ordenar([...combinacoes.entries()], ([id]) => id).map(([id, v]) => ({ id: `${rota.id}#${id}`, discriminador: v.discriminador, operacoes: ordenar(v.operacoes) }));
    }
    const semDiscriminador = opsDaRota.length > 1 && rota.variantes.some((v) => v.operacoes.length > 1);
    if (opsDaRota.length > 1 && (!chaves.length || semDiscriminador))
      divergencias.push({ tipo: 'operacoes_sem_discriminador', alvo: rota.id, detalhe: `${opsDaRota.length} operações do catálogo na mesma rota sem tipo que as separe` });

    // Catálogo × registro.
    for (const op of opsDaRota) {
      const tipoGrava = op.tipo !== 'leitura' && op.tipo !== 'previa';
      if (op.tipo === 'leitura' && bruta.metodo !== 'GET')
        divergencias.push({ tipo: 'escrita_registrada_como_leitura', alvo: `op:${op.id}`, detalhe: `o catálogo diz leitura, a rota é ${bruta.metodo}` });
      if (tipoGrava && bruta.metodo === 'GET')
        divergencias.push({ tipo: 'leitura_registrada_como_escrita', alvo: `op:${op.id}`, detalhe: `o catálogo diz ${op.tipo}, a rota é GET` });
      const guardaCat = Array.isArray(op.permissao?.guarda) ? op.permissao.guarda.join('.') : null;
      if (guardaCat && !nomesGuarda.includes(guardaCat))
        divergencias.push({ tipo: 'permissao_divergente', alvo: `op:${op.id}`, detalhe: `o catálogo declara ${guardaCat}; a rota usa ${nomesGuarda.join(', ') || (guardaPropria ? 'guarda própria' : 'nenhuma guarda')}` });
    }

    // Alcance de cada operação (variante ou a rota inteira).
    const unidades = rota.variantes.length ? rota.variantes : [{ id: rota.id, discriminador: null, operacoes: rota.operacoes }];
    rota.variantes = rota.variantes.map((v) => ({ ...v, alcance: alcance(v.operacoes) }));
    rota.alcance = alcance(rota.operacoes);
    rota.revisao = revisao(rota, classe, motivo);
    for (const u of unidades) {
      if (classe === 'negocio' && !u.operacoes.length && !soAdministrador)
        lacunas.push({ tipo: 'nao_documentada', alvo: u.id, dominio, efeito, discriminador: u.discriminador });
    }
    rotas.push(rota);
  }

  function alcance(idsOps) {
    const estados = ['visivel_engenharia'];
    if (idsOps.length) estados.push('documentado');
    if (idsOps.some((id) => consultaveis.has(id))) estados.push('consultavel');
    if (idsOps.some((id) => lancaveis.has(id))) estados.push('preparavel_com_confirmacao');
    const emiteGatilho = idsOps.some((id) => (ops.find((o) => o.id === id)?.emite ?? []).some((e) => eventosCentral.has(e)));
    if (idsOps.some((id) => leiturasDeAutomacao.has(id)) || emiteGatilho) estados.push('automacao');
    const executavel = estados.includes('consultavel') || estados.includes('preparavel_com_confirmacao');
    if (!executavel) estados.push('indisponivel');
    return { estados, executavel };
  }

  function revisao(rota, classe, motivo) {
    if (classe !== 'negocio') return { estado: 'excluido', justificativa: `${classe}: ${motivo}` };
    if (divergencias.some((d) => d.alvo === rota.id || rota.operacoes.some((o) => d.alvo === `op:${o}`)))
      return { estado: 'divergente', justificativa: 'catálogo e registro discordam; ver divergências' };
    if (rota.operacoes.length) return { estado: 'publicado', justificativa: 'operação declarada no catálogo' };
    if (rota.permissao.so_administrador) return { estado: 'excluido', justificativa: 'só administrador: nunca promovida automaticamente' };
    return { estado: 'descoberto', justificativa: 'existe no sistema, sem contrato no catálogo; publicar exige revisão' };
  }

  // Operações do catálogo cuja rota não existe no registro.
  for (const op of ops) {
    const k = chaveRota(op.rota?.metodo, op.rota?.url);
    if (!vistas.has(k)) divergencias.push({ tipo: 'rota_ausente', alvo: `op:${op.id}`, detalhe: `o catálogo aponta ${k}, que não está registrada` });
  }

  const operacoes = ordenar(ops, (o) => o.id).map((op) => {
    const r = rotas.find((x) => x.metodo === op.rota?.metodo && x.url === op.rota?.url);
    const variante = r?.variantes.find((v) => v.operacoes.includes(op.id));
    const lacunasOp = [];
    const grava = op.tipo !== 'leitura' && op.tipo !== 'previa';
    if (grava && !(op.emite ?? []).length) lacunasOp.push('sem_evento');
    if (op.tipo === 'confirmacao' && !op.previa) lacunasOp.push('sem_previa');
    if (grava && !op.recibo) lacunasOp.push('sem_recibo');
    return {
      id: `op:${op.id}`,
      tipo: 'operacao',
      operacao: op.id,
      dominio: op.modulo,
      origem: { arquivo: 'backend/src/catalogoSistema/catalogoSistema.js', simbolo: `MODULOS_DECLARADOS.${op.modulo}`, linha: null },
      versao: op.versao,
      tipo_catalogo: op.tipo,
      efeito: efeitoDoTipoCatalogo(op.tipo),
      escopo: op.escopo ?? 'empresa',
      rota: `${op.rota?.metodo} ${op.rota?.url}`,
      discriminador: op.corpo_fixo ?? null,
      variante: variante?.id ?? null,
      entradas: r?.entradas ?? null,
      saidas: op.recibo ? { recibo: op.recibo.campo ?? null } : null,
      permissao: { guarda: op.permissao?.guarda ?? null, exige: op.permissao?.exige ?? [] },
      eventos: ordenar(op.emite ?? []),
      previa: op.previa ?? null,
      alcance: alcance([op.id]),
      revisao: { estado: r ? 'publicado' : 'divergente', justificativa: r ? 'declarada no catálogo e presente no registro' : 'rota do catálogo ausente no registro' },
      lacunas: lacunasOp,
    };
  });

  const eventos = ordenar(eventosDeclarados, (e) => e.id).map((e) => ({
    id: `evento:${e.id}`,
    tipo: 'evento',
    dominio: e.modulo,
    versao: e.versao,
    entidade: e.entidade ?? null,
    origem_operacao: e.origem ?? null,
    na_central: eventosCentral.has(e.id),
  }));
  for (const e of eventos) if (!e.na_central) divergencias.push({ tipo: 'evento_fora_da_central', alvo: e.id, detalhe: 'declarado no catálogo e ausente na central de eventos' });

  const entidades = ordenar(fontes.entidades ?? [], (e) => e.nome).map((e) => ({
    id: `entidade:${e.nome}`,
    tipo: 'entidade',
    tabela: e.tabela,
    escopo: e.tenant ? 'empresa' : 'produto',
    campos: e.campos,
    relacoes: ordenar((e.relacoes ?? []).map((r) => `${r.campo}→${r.modelo}`)),
    no_catalogo: (fontes.catalogo?.modulos ?? []).some((m) => [...(m.dados ?? []), ...(m.cadastros ?? [])].some((d) => d.entidade === e.nome)),
  }));

  const telas = ordenar(fontes.telas ?? [], (t) => t.chave).map((t) => ({ id: `tela:${t.modulo}/${t.tela}`, tipo: 'tela', chave: t.chave, modulo: t.modulo }));
  const paginas = unicos(fontes.paginas ?? []).map((p) => ({ id: `pagina:${p}`, tipo: 'pagina' }));

  const inventario = {
    formato: FORMATO,
    revisao: fontes.revisao ?? null,
    rotas,
    operacoes,
    eventos,
    entidades,
    telas,
    paginas,
    divergencias: ordenar(divergencias, (d) => `${d.tipo} ${d.alvo} ${d.detalhe}`),
    lacunas: ordenar(lacunas, (l) => l.alvo),
  };
  inventario.cobertura = calcularCobertura(inventario);
  inventario.totais = totais(inventario);
  return inventario;
};

/** Cobertura por domínio, contando operações (variantes) das rotas de negócio. */
export const calcularCobertura = (inv) => {
  const dominios = {};
  const novo = () => ({
    denominador: 0,
    documentadas: 0,
    executaveis: 0,
    consultas: { total: 0, documentadas: 0, consultaveis: 0 },
    escritas: { total: 0, documentadas: 0, preparaveis: 0 },
    gatilhos: 0,
    excluidas: {},
    incertas: 0,
    so_administrador: 0,
  });
  for (const r of inv.rotas) {
    const d = (dominios[r.dominio] ??= novo());
    if (r.classe !== 'negocio') {
      d.excluidas[r.classe] = (d.excluidas[r.classe] ?? 0) + 1;
      continue;
    }
    if (r.permissao.so_administrador && !r.operacoes.length) {
      d.so_administrador += 1;
      continue;
    }
    if (r.incertezas.length) d.incertas += 1;
    const unidades = r.variantes.length ? r.variantes : [{ operacoes: r.operacoes, alcance: r.alcance }];
    for (const u of unidades) {
      d.denominador += 1;
      const doc = u.operacoes.length > 0;
      if (doc) d.documentadas += 1;
      if (u.alcance.executavel) d.executaveis += 1;
      if (u.alcance.estados.includes('automacao')) d.gatilhos += 1;
      const grupo = r.efeito === 'leitura' ? d.consultas : d.escritas;
      grupo.total += 1;
      if (doc) grupo.documentadas += 1;
      if (r.efeito === 'leitura' && u.alcance.estados.includes('consultavel')) d.consultas.consultaveis += 1;
      if (r.efeito !== 'leitura' && u.alcance.estados.includes('preparavel_com_confirmacao')) d.escritas.preparaveis += 1;
    }
  }
  const ordenado = Object.fromEntries(ordenar(Object.keys(dominios)).map((k) => [k, dominios[k]]));
  return {
    regra: 'numerador = operações documentadas no catálogo; denominador = operações das rotas de negócio (variantes por tipo contam uma a uma); excluídas = rotas técnicas, internas, públicas e administrativas, e rotas só de administrador sem contrato; incertas = rotas com dúvida anotada',
    perguntas_sobre_o_sistema: { respondiveis: inv.operacoes.length + inv.eventos.length, fonte: 'catálogo (operações e eventos descritos)' },
    pop: 'não verificável no código: o POP mora no conhecimento da empresa (dados), não no registro',
    por_dominio: ordenado,
  };
};

const totais = (inv) => {
  const porClasse = {};
  for (const r of inv.rotas) porClasse[r.classe] = (porClasse[r.classe] ?? 0) + 1;
  const variantes = inv.rotas.reduce((n, r) => n + r.variantes.length, 0);
  const comVariantes = inv.rotas.filter((r) => r.variantes.length).length;
  return {
    rotas: inv.rotas.length,
    rotas_por_classe: Object.fromEntries(ordenar(Object.keys(porClasse)).map((k) => [k, porClasse[k]])),
    operacoes_de_rota: inv.rotas.length - comVariantes + variantes,
    rotas_com_tipos: comVariantes,
    operacoes_catalogo: inv.operacoes.length,
    operacoes_executaveis: inv.operacoes.filter((o) => o.alcance.executavel).length,
    eventos: inv.eventos.length,
    entidades: inv.entidades.length,
    telas: inv.telas.length,
    paginas: inv.paginas.length,
    divergencias: inv.divergencias.length,
    lacunas: inv.lacunas.length,
  };
};

/**
 * O que um perfil pode ver da descoberta: só operações PUBLICADAS que o perfil já tem (o recorte do catálogo
 * pelas permissões dele). Nunca lista descobertos, lacunas, rotas de administrador ou de agendador — quem não
 * tem acesso não recebe a lista global.
 * @param {any} inventario @param {Iterable<string>} idsPermitidos ids do catálogo já filtrados pelas permissões
 */
export const recortePorDireitos = (inventario, idsPermitidos) => {
  const permitidos = new Set(idsPermitidos);
  return inventario.operacoes
    .filter((o) => permitidos.has(o.operacao) && o.revisao.estado === 'publicado')
    .map((o) => ({ operacao: o.operacao, efeito: o.efeito, eventos: o.eventos }));
};
