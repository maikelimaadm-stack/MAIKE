/**
 * Monta, numa pasta vazia, um sistema que não é o MAIKE: leva só o Studio (`compartilhado/` e `backend/src/plataforma/`, sem
 * a porta nem o catálogo do MAIKE) e os arquivos desta prova. O que o Studio importar de fora disso não existe lá, e a prova
 * cai na hora. O banco também é outro: as tabelas do sistema de mentira, e as do Studio pelas migrações de verdade.
 */
import { execFileSync, spawn } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const AQUI = 'backend/tests/studioSeparado';
/** O que é do MAIKE dentro das pastas do Studio: fica para trás de propósito. */
export const DO_MAIKE = Object.freeze(['backend/src/plataforma/porta', 'compartilhado/makStudio/hospedeiro/maike.js']);
/** Os únicos pacotes à mão: o servidor web. O cliente do banco é gerado lá dentro. */
const PACOTES = ['fastify'];
export const TABELAS_DO_STUDIO = Object.freeze([
  'Definicao', 'DefinicaoVersao', 'RegistroStudio', 'RegistroStudioIndice', 'RegistroStudioEfeito', 'RegistroStudioArquivo', 'RegistroStudioComentario', 'VisaoStudio',
  'Automacao', 'AutomacaoExecucao', 'PropostaAutomacao', 'AvisoInterno', 'AvisoDaPessoa', 'PreferenciaDeAviso', 'RelatorioSalvo', 'Importacao', 'ImportacaoLinha', 'ModeloDeImportacao',
]);

const ler = (/** @type {string} */ caminho) => readFileSync(join(RAIZ, caminho), 'utf8');
const prisma = (/** @type {string[]} */ args, /** @type {string} */ cwd) => execFileSync(process.execPath, [join(RAIZ, 'node_modules/prisma/build/index.js'), ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, PRISMA_HIDE_UPDATE_MESSAGE: '1', PRISMA_GENERATE_SKIP_AUTOINSTALL: 'true' } });

const CABECALHO = 'generator client {\n  provider = "prisma-client-js"\n  output   = "./cliente"\n}\n\ndatasource db {\n  provider = "postgresql"\n  url      = env("DATABASE_URL")\n}\n\n';
const MARCA = /^\s*\/\/ RELACOES_DO_STUDIO\n/gm;

/** O schema reduzido: o do sistema de mentira, com as tabelas do Studio copiadas do schema de verdade. */
export const schemaReduzido = () => {
  const real = ler('backend/prisma/schema.prisma');
  const bloco = (/** @type {string} */ nome) => {
    const m = new RegExp(`^model ${nome} \\{\\n[\\s\\S]*?^\\}\\n`, 'm').exec(real);
    if (!m) throw new Error(`a tabela ${nome} do Studio não está no schema`);
    return m[0];
  };
  const doStudio = TABELAS_DO_STUDIO.map(bloco);
  // Uma ligação do Studio com qualquer outra tabela do MAIKE deixa este schema inválido, e a prova diz qual foi.
  const ligacoes = (/** @type {string} */ nome) => bloco(nome).split('\n').filter((l) => TABELAS_DO_STUDIO.includes(/^\s+\w+\s+(\w+)(\[\]|\?)?(\s|$)/.exec(l)?.[1] ?? '')).map((l) => `${l}\n`).join('');
  let [cliente, empresa] = [ligacoes('Cliente'), ligacoes('Empresa')];
  const sistema = ler(`${AQUI}/sistema.prisma`).replace(MARCA, () => { const x = cliente; cliente = empresa; return x; });
  return `${CABECALHO}${sistema}\n${doStudio.join('\n')}`;
};

/** As migrações de verdade que criam ou mudam tabela do Studio, na ordem. Misturou com tabela de outro módulo, ela não roda aqui. */
export const migracoesDoStudio = () => {
  const pasta = 'backend/prisma/migrations';
  const cita = new RegExp(`["'](${TABELAS_DO_STUDIO.join('|')})["']`);
  return readdirSync(join(RAIZ, pasta), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort()
    .map((nome) => ({ nome, sql: ler(`${pasta}/${nome}/migration.sql`) })).filter((m) => cita.test(m.sql));
};

/** @param {{ url: string, mexer?: (pasta: string) => void }} o `url`: um banco vazio; `mexer`: para o teste estragar a cópia de propósito */
export const montarSistema = ({ url, mexer = () => undefined }) => {
  const pasta = mkdtempSync(join(tmpdir(), 'studio-separado-'));
  const fora = new Set(DO_MAIKE);
  for (const raiz of ['compartilhado', 'backend/src/plataforma', AQUI]) {
    cpSync(join(RAIZ, raiz), join(pasta, raiz), { recursive: true, filter: (de) => !fora.has(relative(RAIZ, de).split(sep).join('/')) });
  }
  writeFileSync(join(pasta, 'package.json'), '{ "private": true, "type": "module" }\n');
  mkdirSync(join(pasta, 'node_modules'));
  for (const p of PACOTES) symlinkSync(join(RAIZ, 'node_modules', p), join(pasta, 'node_modules', p), 'junction');
  const banco = join(pasta, 'banco');
  mkdirSync(banco);
  // O schema do sistema sozinho vira as tabelas dele; o completo, só o cliente do banco.
  writeFileSync(join(banco, 'sistema.prisma'), CABECALHO + ler(`${AQUI}/sistema.prisma`));
  writeFileSync(join(banco, 'schema.prisma'), schemaReduzido());
  const sql = [prisma(['migrate', 'diff', '--from-empty', '--to-schema-datamodel', 'sistema.prisma', '--script'], banco), ...migracoesDoStudio().map((m) => `-- ${m.nome}\n${m.sql}`)];
  writeFileSync(join(banco, 'tabelas.sql'), sql.map((s) => `BEGIN;\n${s}\nCOMMIT;\n`).join('\n'));
  prisma(['db', 'execute', '--url', url, '--file', 'tabelas.sql'], banco);
  // O gerador só acha o pacote dele por perto; gerado, o cliente já leva tudo o que usa, e o atalho sai.
  mkdirSync(join(banco, 'node_modules', '@prisma'), { recursive: true });
  symlinkSync(join(RAIZ, 'node_modules/@prisma/client'), join(banco, 'node_modules/@prisma/client'), 'junction');
  prisma(['generate', '--schema', 'schema.prisma'], banco);
  rmSync(join(banco, 'node_modules'), { recursive: true });
  mexer(pasta);
  return { pasta, desmontar: () => rmSync(pasta, { recursive: true, force: true }) };
};

/** Roda a história dentro da pasta, num processo que não herda nada do MAIKE. @param {string} pasta @param {string} url @returns {Promise<{ codigo: number|null, saida: string }>} */
export const rodarHistoria = (pasta, url) => new Promise((pronto, falha) => {
  const p = spawn(process.execPath, ['--test-reporter=spec', join(AQUI, 'historia.mjs')], { cwd: pasta, env: { PATH: process.env.PATH ?? '', DATABASE_URL: url } });
  let saida = '';
  for (const s of [p.stdout, p.stderr]) s.on('data', (d) => { saida += d; });
  p.on('error', falha);
  p.on('close', (codigo) => pronto({ codigo, saida }));
});
