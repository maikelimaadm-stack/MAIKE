/**
 * Conta demo para os revisores das lojas — peças compartilhadas pelo seed e pela limpeza.
 *
 * Nada aqui toca banco ou rede: são constantes, funções puras e o cliente HTTP da API nativa.
 * Documentação: docs/conta-demo-revisor.md
 */

import { createHash, randomBytes, randomInt } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/** Identidade da organização demo (tenant). `codigo` é a chave de idempotência e a trava da limpeza. */
export const DEMO = Object.freeze({
  clienteCodigo: 'fazenda-demonstracao',
  clienteNome: 'Fazenda Demonstração',
  usuarioLogin: 'revisor.makgestao',
  usuarioNome: 'Revisor das Lojas',
  empresaApelido: 'DEMO',
  /** Prefixo das chaves de idempotência (operation_id e ids de aparelho). */
  prefixo: 'demo-revisor',
});

export const API_PADRAO = 'https://www.makgestao.com/api/native';

/** Âncora fixa das datas ("hoje" da demo): re-executar em outro dia não duplica nem conflita. */
export const ANCORA = '2026-12-10';

/** `YYYY-MM-DD` deslocado `dias` da âncora (negativo = passado). */
export const dia = (dias, ancora = ANCORA) => {
  const d = new Date(`${ancora}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
};

/** UUID v5-like determinístico (versão 5, variante RFC 4122) a partir de uma chave — id de aparelho idempotente. */
export const uuidDeterministico = (chave) => {
  const h = createHash('sha1').update(`${DEMO.prefixo}|${chave}`).digest();
  h[6] = (h[6] & 0x0f) | 0x50;
  h[8] = (h[8] & 0x3f) | 0x80;
  const x = h.subarray(0, 16).toString('hex');
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20, 32)}`;
};

/** `operation_id` estável (8–128 caracteres, `[A-Za-z0-9_.:-]`). */
export const operacao = (chave) => `${DEMO.prefixo}:${chave}`.replace(/[^A-Za-z0-9_.:-]/g, '-').slice(0, 120);

/** Id no estilo cuid (o `@default(cuid())` do Prisma é do cliente; no SQL avulso o script faz o equivalente). */
export const novoCuid = () => `c${Date.now().toString(36)}${randomBytes(9).toString('hex').slice(0, 16)}`.slice(0, 25);

const ALFABETO = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
/** Senha forte (24 símbolos de 57 ≈ 140 bits), em grupos de 4 separados por hífen. Nunca é impressa. */
export const gerarSenha = () =>
  Array.from({ length: 24 }, () => ALFABETO[randomInt(ALFABETO.length)])
    .join('')
    .match(/.{4}/g)
    .join('-');

/** Lê `login:` e `senha:` do arquivo de credenciais (chmod 600). */
export const lerCredenciais = (caminho) => {
  if (!existsSync(caminho)) return null;
  const linhas = readFileSync(caminho, 'utf8').split('\n');
  const pega = (k) => linhas.find((l) => l.toLowerCase().startsWith(`${k}:`))?.slice(k.length + 1).trim() || null;
  const login = pega('login');
  const senha = pega('senha');
  return login && senha ? { login, senha } : null;
};

/** Grava o arquivo de credenciais com permissão 600 (a senha só existe aqui). */
export const gravarCredenciais = (caminho, { login, senha }, urlSite = 'https://www.makgestao.com') => {
  mkdirSync(dirname(caminho), { recursive: true });
  writeFileSync(
    caminho,
    `# MAK Gestão — conta demo para os revisores das lojas (Apple / Google Play / Microsoft)\n` +
      `# Organização: ${DEMO.clienteNome} (codigo ${DEMO.clienteCodigo}). NÃO versionar. chmod 600.\n` +
      `site: ${urlSite}\nlogin: ${login}\nsenha: ${senha}\n`,
    { mode: 0o600 }
  );
  chmodSync(caminho, 0o600);
};

/** Escapa literal SQL (aspas simples dobradas). */
export const sqlLit = (v) => (v === null || v === undefined ? 'NULL' : `'${String(v).replace(/'/g, "''")}'`);

/**
 * Área aproximada (ha) de um polígono [[lat, lng], ...] — projeção equiretangular local,
 * boa o bastante para áreas de fazenda.
 */
export const hectaresDoPoligono = (coords) => {
  const lat0 = (coords.reduce((t, c) => t + c[0], 0) / coords.length) * (Math.PI / 180);
  const m = coords.map(([lat, lng]) => [lng * 111320 * Math.cos(lat0), lat * 110574]);
  let s = 0;
  for (let i = 0; i < m.length; i++) {
    const [x1, y1] = m[i];
    const [x2, y2] = m[(i + 1) % m.length];
    s += x1 * y2 - x2 * y1;
  }
  return Math.round((Math.abs(s) / 2 / 10000) * 10) / 10;
};

/**
 * Cliente HTTP da API nativa. Sem dependências; repete em 429/5xx com espera curta
 * e nunca registra corpo de login nem token.
 */
export const criarCliente = ({ base, esperaMs = 120 }) => {
  let token = null;
  const url = base.replace(/\/$/, '');
  const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
  const chamar = async (metodo, caminho, corpo, { semToken = false } = {}) => {
    for (let tentativa = 0; ; tentativa++) {
      const headers = { 'content-type': 'application/json' };
      if (token && !semToken) headers.authorization = `Bearer ${token}`;
      let r;
      try {
        r = await fetch(`${url}${caminho}`, { method: metodo, headers, body: corpo === undefined ? undefined : JSON.stringify(corpo) });
      } catch (e) {
        if (tentativa < 3) { await dormir(1000 * (tentativa + 1)); continue; }
        throw new Error(`rede: ${metodo} ${caminho}: ${e.message}`);
      }
      const texto = await r.text();
      let json = null;
      try { json = texto ? JSON.parse(texto) : null; } catch { json = { raw: texto.slice(0, 300) }; }
      if ((r.status === 429 || r.status >= 502) && tentativa < 4) { await dormir(1500 * (tentativa + 1)); continue; }
      await dormir(esperaMs);
      return { status: r.status, json };
    }
  };
  return {
    base: url,
    chamar,
    get: (c) => chamar('GET', c),
    post: (c, b) => chamar('POST', c, b),
    put: (c, b) => chamar('PUT', c, b),
    patch: (c, b) => chamar('PATCH', c, b),
    async login(login, senha) {
      const r = await chamar('POST', '/auth/login', { login, senha }, { semToken: true });
      if (r.status !== 200 || !r.json?.token) return { ok: false, status: r.status, codigo: r.json?.code ?? null };
      token = r.json.token;
      return { ok: true, clienteId: r.json.cliente_id };
    },
    temToken: () => token !== null,
  };
};

/** Minúsculas, sem acentos e sem espaços duplicados — comparação de nomes que o servidor passa para MAIÚSCULAS. */
export const normalizar = (s) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

/** Lê `--chave=valor` e `--flag` de argv. */
export const lerArgs = (argv) => {
  const out = {};
  for (const a of argv) {
    const m = /^--([a-z-]+)(?:=(.*))?$/.exec(a);
    if (m) out[m[1]] = m[2] === undefined ? true : m[2];
  }
  return out;
};

/**
 * SQL transacional (idempotente) que cria o Cliente demo e o administrador — só `INSERT ... WHERE NOT EXISTS`.
 * Aborta se o login já pertence a conta ATIVA de outro cliente (índice único global lower(login)).
 * Nunca altera usuário ou senha existentes.
 */
export const sqlConta = ({ clienteId, usuarioId, senhaHash }) => {
  const cod = sqlLit(DEMO.clienteCodigo);
  const log = sqlLit(DEMO.usuarioLogin);
  return [
    '-- Conta demo dos revisores (idempotente). Contém hash de senha: chmod 600, não versionar, apagar após o uso.',
    'BEGIN;',
    `DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM "Usuario" u JOIN "Cliente" c ON c.id = u.cliente_id
             WHERE u.ativo AND lower(u.login) = lower(${log}) AND c.codigo <> ${cod}) THEN
    RAISE EXCEPTION 'login demo já é usado por conta ativa de outro cliente';
  END IF;
END $$;`,
    `INSERT INTO "Cliente" (id, codigo, nome, ativo, "updatedAt")
SELECT ${sqlLit(clienteId)}, ${cod}, ${sqlLit(DEMO.clienteNome)}, true, now()
WHERE NOT EXISTS (SELECT 1 FROM "Cliente" WHERE codigo = ${cod});`,
    `INSERT INTO "Usuario" (id, cliente_id, nome, login, senha_hash, ativo, papel_tenant, troca_senha_pendente, "updatedAt")
SELECT ${sqlLit(usuarioId)}, c.id, ${sqlLit(DEMO.usuarioNome)}, ${log}, ${sqlLit(senhaHash)}, true, 'administrador', false, now()
FROM "Cliente" c
WHERE c.codigo = ${cod}
  AND NOT EXISTS (SELECT 1 FROM "Usuario" u WHERE u.cliente_id = c.id AND lower(u.login) = lower(${log}));`,
    'COMMIT;',
    '',
  ].join('\n');
};

/**
 * Ordena tabelas por dependência de FK: filhas antes das pais (ordem de DELETE).
 * `arestas` = [{ filha, pai }]. Auto-referência é ignorada; ciclos caem no fim (a limpeza usa passes repetidos).
 */
export const ordenarFilhasPrimeiro = (tabelas, arestas) => {
  const conj = new Set(tabelas);
  const filhasDe = new Map(tabelas.map((t) => [t, new Set()]));
  for (const { filha, pai } of arestas) {
    if (filha !== pai && conj.has(filha) && conj.has(pai)) filhasDe.get(pai).add(filha);
  }
  const pendentes = new Set(tabelas);
  const ordem = [];
  while (pendentes.size) {
    // pode apagar a tabela quando nenhuma filha pendente depende dela
    const prontas = [...pendentes].filter((t) => [...filhasDe.get(t)].every((f) => !pendentes.has(f))).sort();
    if (!prontas.length) { ordem.push(...[...pendentes].sort()); break; }
    for (const t of prontas) { ordem.push(t); pendentes.delete(t); }
  }
  return ordem;
};

const ident = (n) => `"${String(n).replace(/"/g, '""')}"`;

/**
 * SQL de limpeza (sem conexão): bloco DO que descobre as tabelas com `cliente_id` no catálogo e apaga,
 * em passes com savepoint (as que ainda têm filhas esperam o passe seguinte), só as linhas do cliente demo.
 */
export const sqlLimpeza = () => {
  const cod = sqlLit(DEMO.clienteCodigo);
  const nome = sqlLit(DEMO.clienteNome);
  return [
    '-- Limpeza da conta demo dos revisores: só linhas do cliente demo (cliente_id = id do cliente demo).',
    'BEGIN;',
    `DO $$
DECLARE
  v_id text; v_nome text; r record; v_n bigint; v_total bigint; v_passe int := 0; v_apagou boolean;
BEGIN
  SELECT id, nome INTO v_id, v_nome FROM "Cliente" WHERE codigo = ${cod};
  IF v_id IS NULL THEN RAISE NOTICE 'cliente demo não existe: nada a fazer'; RETURN; END IF;
  IF v_nome <> ${nome} THEN RAISE EXCEPTION 'nome do cliente não confere com a demo: abortado'; END IF;
  LOOP
    v_passe := v_passe + 1; v_apagou := false; v_total := 0;
    FOR r IN SELECT c.table_name FROM information_schema.columns c
             JOIN information_schema.tables t ON t.table_schema = c.table_schema AND t.table_name = c.table_name AND t.table_type = 'BASE TABLE'
             WHERE c.table_schema = 'public' AND c.column_name = 'cliente_id' ORDER BY c.table_name LOOP
      BEGIN
        EXECUTE format('DELETE FROM public.%I WHERE cliente_id = $1', r.table_name) USING v_id;
        GET DIAGNOSTICS v_n = ROW_COUNT;
        IF v_n > 0 THEN v_apagou := true; END IF;
      EXCEPTION WHEN foreign_key_violation THEN
        v_total := v_total + 1; -- ainda há filhas: tenta no próximo passe
      END;
    END LOOP;
    EXIT WHEN v_total = 0;
    IF NOT v_apagou OR v_passe > 60 THEN RAISE EXCEPTION 'não foi possível resolver as dependências de FK'; END IF;
  END LOOP;
  DELETE FROM "Cliente" WHERE id = v_id AND codigo = ${cod};
END $$;`,
    'COMMIT;',
    '',
  ].join('\n');
};

export { ident as identSql };
