/**
 * Descoberta do sistema (D-PROD-603) — coleta das fontes canônicas.
 *
 * Lê, num processo isolado e sem banco:
 *  - o REGISTRO DE ROTAS do app real (`construirApp` com `aoRegistrarRota`): método, url, schema, ganchos e o
 *    arquivo e a função que registraram a rota (pela pilha no momento do registro). O app nunca escuta porta,
 *    nenhum handler é chamado e nenhuma requisição é feita;
 *  - as guardas nomeadas (`GUARDAS`), pela identidade da função que a rota usa;
 *  - o catálogo do sistema, a central de eventos, as listas que o chat EXECUTA (consultas e lançamentos) e as
 *    entidades do Prisma (metadados gerados, sem conexão);
 *  - as telas de permissão (`TELAS`) e as páginas do escopo (`config/mapa-manejo-scope.json`).
 *
 * Isolamento (regra crítica): nada fora de `backend/src/descobertaSistema/` importa este diretório, e este
 * arquivo só LÊ as listas executáveis. O inventário diz que uma função existe; o direito de chamá-la continua
 * vindo só do catálogo (`assistenteLancamentos.js`, `assistenteCatalogo.js`).
 */

import { existsSync, readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';

/** Raiz do repositório: a pasta (a partir da atual, subindo) que tem `backend/src/app.js`. */
const acharRaiz = (inicio = process.cwd()) => {
  for (let d = resolve(inicio); ; d = dirname(d)) {
    if (existsSync(resolve(d, 'backend/src/app.js'))) return d;
    if (dirname(d) === d) throw new Error('descoberta do sistema: rode dentro do repositório');
  }
};
const RAIZ = acharRaiz();
const METODOS_IGNORADOS = new Set(['HEAD', 'OPTIONS']);

/** Segredo só deste processo, para o app montar (nunca vai para o inventário). */
const SEGREDO_DESCARTAVEL = 'descoberta-sistema-sem-sessao-real-0000000000000000';

/**
 * De onde a rota foi registrada: o primeiro quadro da pilha dentro do repositório que não é o app, a coleta ou
 * uma dependência. Sem quadro (rota de dependência): nulo, e o relatório diz que a origem não foi resolvida.
 * @param {string|undefined} pilha
 * @returns {{ arquivo: string, simbolo: string|null, linha: number|null } | null}
 */
export const origemDaPilha = (pilha) => {
  for (const linha of String(pilha ?? '').split('\n').slice(1)) {
    const m = /at (?:(.+?) \()?(?:file:\/\/)?(\/[^():]+):(\d+):\d+\)?\s*$/.exec(linha.trim());
    if (!m) continue;
    const arquivo = m[2];
    if (!arquivo.startsWith(`${RAIZ}/`) || arquivo.includes('/node_modules/')) continue;
    const rel = relative(RAIZ, arquivo);
    if (rel === 'backend/src/app.js' || rel.startsWith('backend/src/descobertaSistema/')) continue;
    const simbolo = m[1] && !m[1].startsWith('async ') ? m[1].replace(/^Object\./, '') : (m[1] ?? null);
    return { arquivo: rel, simbolo: simbolo ? simbolo.replace(/^async /, '') : null, linha: Number(m[3]) };
  }
  return null;
};

/** Pasta do módulo (`backend/src/modules/<pasta>/…`) ou nulo. */
export const pastaDoModulo = (arquivo) => /^backend\/src\/modules\/([^/]+)\//.exec(String(arquivo ?? ''))?.[1] ?? null;

/** Todas as guardas folha de `GUARDAS`, com TODOS os nomes de cada função (a mesma função pode ter dois). */
const nomesDasGuardas = (guardas) => {
  /** @type {Map<Function, string[]>} */
  const nomes = new Map();
  const visitar = (v, caminho) => {
    if (typeof v === 'function') nomes.set(v, [...(nomes.get(v) ?? []), caminho]);
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) visitar(x, caminho ? `${caminho}.${k}` : k);
  };
  visitar(guardas, '');
  return nomes;
};

/** Cópia só-dados de um schema JSON (sem funções; `examples` e `default` saem: nada de exemplo no inventário). */
const copiaDoSchema = (schema) => {
  if (schema == null) return null;
  return JSON.parse(JSON.stringify(schema, (k, v) => (k === 'examples' || k === 'default' || k === 'example' ? undefined : v)));
};

const gitHead = () => {
  try {
    const head = readFileSync(resolve(RAIZ, '.git/HEAD'), 'utf8').trim();
    if (!head.startsWith('ref: ')) return head;
    const ref = head.slice(5);
    try {
      return readFileSync(resolve(RAIZ, '.git', ref), 'utf8').trim();
    } catch {
      const empacotadas = readFileSync(resolve(RAIZ, '.git/packed-refs'), 'utf8');
      return empacotadas.split('\n').find((l) => l.endsWith(` ${ref}`))?.split(' ')[0] ?? null;
    }
  } catch {
    return null;
  }
};

/**
 * Coleta as fontes. `extras` (só para teste): plugins Fastify registrados DEPOIS das rotas reais, como um
 * módulo novo seria, e módulos de catálogo fictícios — nunca entram no catálogo real nem no chat.
 * @param {{ extras?: Array<(app: any) => Promise<void>|void>, revisao?: string|null }} [opcoes]
 */
export const coletarFontes = async (opcoes = {}) => {
  if (!process.env.AUTH_SECRET) process.env.AUTH_SECRET = SEGREDO_DESCARTAVEL;
  const [{ construirApp }, { GUARDAS }, catalogo, central, lanc, cons, prisma, autorizacao, automacoes] = await Promise.all([
    import('../app.js'),
    import('../shared/auth/guardasRotas.js'),
    import('../catalogoSistema/catalogoSistema.js'),
    import('../centralEventos/centralEventos.js'),
    import('../modules/assistente/assistenteLancamentos.js'),
    import('../modules/assistente/assistenteCatalogo.js'),
    import('@prisma/client'),
    import('../shared/auth/autorizacaoTela.js'),
    import('../modules/automacoes/automacaoService.js'),
  ]);

  const nomes = nomesDasGuardas(GUARDAS);
  const soAdministrador = GUARDAS.semTela;
  /** @type {any[]} */
  const brutas = [];

  // O Fastify avisa no console sobre tipos em união nos schemas; aqui o aviso só sujaria a saída.
  const avisar = console.warn;
  console.warn = () => {};
  let app;
  try {
    app = await construirApp({
      logger: false,
      limiteDeTaxa: false,
      aoRegistrarRota: (rota) => brutas.push({ rota, origem: origemDaPilha(new Error().stack) }),
    });
    for (const extra of opcoes.extras ?? []) await app.register(extra);
    await app.ready();
  } finally {
    console.warn = avisar;
  }

  const rotas = [];
  for (const { rota, origem } of brutas) {
    const metodos = (Array.isArray(rota.method) ? rota.method : [rota.method]).map((m) => String(m).toUpperCase()).filter((m) => !METODOS_IGNORADOS.has(m));
    if (!metodos.length || rota.url === '*') continue;
    const onRequest = [rota.onRequest ?? []].flat();
    const pre = [rota.preHandler ?? []].flat();
    const schema = /** @type {any} */ (rota.schema) ?? {};
    for (const metodo of metodos) {
      rotas.push({
        metodo,
        url: rota.url,
        autenticada: onRequest.includes(app.autenticar),
        ganchos_entrada: onRequest.map((f) => (f === app.autenticar ? 'autenticar' : f?.name || 'anonimo')),
        guardas: pre.map((f) => {
          // D-PROD-604: guarda fora de `GUARDAS`, mas feita por uma fábrica que se descreve, também é legível.
          const exigencia = autorizacao.descreverGuarda(f);
          return {
            nomes: [...(nomes.get(f) ?? [])].sort(),
            nomeada: nomes.has(f),
            exigencia: exigencia ? JSON.parse(JSON.stringify(exigencia)) : null,
            so_administrador: f === soAdministrador,
            funcao: nomes.has(f) || exigencia ? null : f?.name || null,
          };
        }),
        schema: {
          body: copiaDoSchema(schema.body),
          querystring: copiaDoSchema(schema.querystring),
          params: copiaDoSchema(schema.params),
          response: schema.response ? Object.keys(schema.response).sort() : null,
        },
        origem,
        pasta: pastaDoModulo(origem?.arquivo),
      });
    }
  }
  await app.close();

  const escopo = JSON.parse(readFileSync(resolve(RAIZ, 'config/mapa-manejo-scope.json'), 'utf8'));
  return {
    revisao: opcoes.revisao === undefined ? gitHead() : opcoes.revisao,
    rotas,
    catalogo: { modulos: JSON.parse(JSON.stringify(catalogo.CATALOGO.modulos)) },
    executavel: {
      lancaveis: [...lanc.OPERACOES_LANCAVEIS],
      consultaveis: [...cons.OPERACOES_CONSULTAVEIS],
      metodos_de_lancamento: [...lanc.METODOS_DE_LANCAMENTO],
    },
    eventos_central: central.FONTES.map((f) => f.tipo),
    // O que uma automação pode usar: leituras declaradas nas ações e eventos da central como gatilho.
    automacao: {
      leituras: Object.values(automacoes.ACOES).map((a) => /** @type {any} */ (a).leitura).filter(Boolean),
      gatilhos: [...automacoes.GATILHOS],
    },
    entidades: prisma.Prisma.dmmf.datamodel.models.map((m) => ({
      nome: m.name,
      tabela: m.dbName ?? m.name,
      tenant: m.fields.some((f) => f.name === 'cliente_id'),
      campos: m.fields.filter((f) => f.kind !== 'object').length,
      relacoes: m.fields.filter((f) => f.kind === 'object').map((f) => ({ campo: f.name, modelo: f.type })),
    })),
    telas: Object.entries(autorizacao.TELAS).map(([chave, t]) => ({ chave, modulo: t.modulo, tela: t.tela })),
    chaves_mapa: [...autorizacao.ACOES_GRAVADORAS_MAPA],
    paginas: [...(escopo.allowedPages ?? [])],
  };
};
