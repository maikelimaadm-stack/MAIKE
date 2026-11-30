#!/usr/bin/env node
/**
 * Gate: sem referências externas (R13, D-PROD-393).
 *
 * O proprietário: "não deixei nome nenhum de outro aplicativo, coloque isso na regra, sem referências externas".
 * Nenhum arquivo do repositório (código, testes, scripts, documentos) cita o nome de outro aplicativo, sistema ou
 * empresa de software usado como referência de produto. Quando for preciso falar de uma referência, escreve-se
 * "app de referência" ou "outro app de pecuária", sem nome e sem endereço.
 *
 * Fica de fora da regra o que não é produto concorrente: fontes técnicas e científicas (ex.: a pesquisa pública
 * de pastagens) e as ferramentas que o MAIKE usa por dentro (mapa, banco, hospedagem, bibliotecas).
 *
 * A lista de nomes proibidos fica guardada só como sha256, para o próprio gate não carregar os nomes. Cada nome é
 * comparado depois de normalizado: minúsculas, sem acento, só letras e números, palavras juntas ("Nome Composto" vira
 * "nomecomposto"). A varredura confere cada palavra, cada pedaço de palavra em camelCase e cada par de palavras
 * vizinhas juntas, então "Nome", "NOME", "nome.com.br", "comoNome" e "Nome Composto" são achados.
 *
 * Para incluir um nome novo: `printf %s nomenormalizado | sha256sum` e a linha em NOMES_PROIBIDOS_SHA256 (o tamanho
 * do nome entra sozinho). O nome nunca é escrito aqui nem na saída: o achado aparece como `arquivo:linha`.
 *
 * Varre os arquivos versionados e os novos ainda não ignorados (a mesma lista do gate:no-secrets).
 *
 * Código: R13-REFERENCIA-EXTERNA
 */

import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { extname, join } from 'node:path';
import { listScannableFiles } from './gate-no-hardcoded-secrets.mjs';

const ROOT = process.env.SEM_REFERENCIAS_ROOT || process.cwd();

export const NOMES_PROIBIDOS_SHA256 = Object.freeze([
  '0df1547c33b6edbcfd6dfaceaaf0b927c1f95b10c06d612b760fc44c1267b13b',
  '28155f611408e420ca9e58a102988b1e32d8835b9f15f14c16ead7a1f7075b2a',
  '4a1de35f410fa68e75a211ef110b35204c38bdff13d15f762e1c82b684b12a6a',
  '14efe5f2a979bdcfea089a0d32a19e6cabca0f2d8c71012bd600709277115685',
  '2ff18e87a8363835102436d9b6ac66af442dca2fa11a77e55ce5c70a66edd032',
  'e1735f05e5e803e02ad635a72a8ecae1a26f70228dee1e42ae5bb42a772fc6ae',
  'db02adc27ffdea34637f6ef770a6a3fe34f092cf2d3f4fb51f621a2e591d703a',
  '7644005c3980237072d2b842199b450b8a0d3de9cf379681854ecccacec9b222',
  'b3edd87b3810aede7428dbfe040b1bb4fdd73998a1d781eb2630df7d6a66bf57',
  '8a238b1fe1e1384e3d8c1d740b8e293fbefd0f9acc6c29b83debc26c98e46db4',
  'a1e7134d6908ad86fda794fa77737afec9390c845ab7f24a65f55587e5e76e2b',
  '5ce1a5b0f3276daef792463c96c85be517f6000908f6253c0d7ce0fcd2281492',
  '6bee1ebf313d22f8fb6fa3723e15735cf41118b1011272a254f4dae54dc2c63d',
  'bdf368f72badf1557020abd24c29f8e1024c860ef1d86dce15cc7433db87c042',
  '389042dcea6d0ebe9584db72631757a1fb6b47c2958d05f367ec07c1242f8f55',
]);

/** Tamanhos dos nomes (normalizados) — só palavras desses tamanhos são conferidas. */
export const TAMANHOS_DOS_NOMES = Object.freeze([5, 6, 7, 8, 9, 10, 12]);

const BINARIOS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.avif', '.ico', '.bmp', '.tiff', '.pdf', '.zip', '.gz', '.tgz', '.bz2',
  '.7z', '.rar', '.jar', '.apk', '.aab', '.keystore', '.jks', '.woff', '.woff2', '.ttf', '.otf', '.eot', '.mp3', '.mp4',
  '.mov', '.avi', '.webm', '.wav', '.node', '.wasm', '.so', '.dylib', '.dll', '.exe', '.bin',
]);
const IGNORADOS = ['node_modules/', 'dist/', 'dist-ssr/', 'coverage/'];
const ARQUIVOS_IGNORADOS = new Set(['package-lock.json']);

const memo = new Map();
const sha256 = (texto) => {
  let h = memo.get(texto);
  if (h === undefined) {
    h = createHash('sha256').update(texto).digest('hex');
    memo.set(texto, h);
  }
  return h;
};

/** Minúsculas, sem acento. */
const normalizar = (texto) => texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Pedaços de uma palavra em camelCase ("comoNomeX" → ["como", "Nome", "X"]). */
const pedacosCamel = (palavra) => palavra.split(/(?<=[a-z0-9])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])/);

/**
 * Candidatos de uma linha: cada palavra, cada pedaço de camelCase e cada par vizinho (palavras e pedaços) juntos.
 * Devolve só os candidatos com o tamanho de algum nome.
 */
export const candidatosDaLinha = (linha, tamanhos = TAMANHOS_DOS_NOMES) => {
  const permitidos = new Set(tamanhos);
  const palavras = linha.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const unidades = [];
  const candidatos = new Set();
  for (const palavra of palavras) {
    const pedacos = pedacosCamel(palavra).map(normalizar);
    candidatos.add(normalizar(palavra));
    for (let i = 0; i + 1 < pedacos.length; i += 1) candidatos.add(pedacos[i] + pedacos[i + 1]);
    pedacos.forEach((p) => candidatos.add(p));
    unidades.push(...pedacos);
  }
  for (let i = 0; i + 1 < unidades.length; i += 1) candidatos.add(unidades[i] + unidades[i + 1]);
  return [...candidatos].filter((c) => permitidos.has(c.length));
};

/** A linha cita algum nome proibido? */
export const linhaTemNome = (linha, hashes = NOMES_PROIBIDOS_SHA256, tamanhos = TAMANHOS_DOS_NOMES) => {
  const proibidos = hashes instanceof Set ? hashes : new Set(hashes);
  return candidatosDaLinha(linha, tamanhos).some((c) => proibidos.has(sha256(c)));
};

const ignorado = (rel) =>
  IGNORADOS.some((p) => rel.startsWith(p) || rel.includes(`/${p}`)) ||
  ARQUIVOS_IGNORADOS.has(rel.split('/').pop()) ||
  BINARIOS.has(extname(rel).toLowerCase());

/** Varre o repositório e devolve os achados como { file, line }. */
export const scan = (root = ROOT, hashes = NOMES_PROIBIDOS_SHA256, tamanhos = TAMANHOS_DOS_NOMES) => {
  const proibidos = new Set(hashes);
  const achados = [];
  // O caminho do arquivo também conta (um arquivo com o nome no nome).
  for (const rel of listScannableFiles(root)) {
    if (ignorado(rel)) continue;
    if (linhaTemNome(rel, proibidos, tamanhos)) achados.push({ file: rel, line: 0 });
    let buffer;
    try {
      buffer = readFileSync(join(root, rel));
    } catch {
      continue;
    }
    if (buffer.subarray(0, 8000).includes(0)) continue;
    buffer
      .toString('utf8')
      .split('\n')
      .forEach((linha, i) => {
        if (linhaTemNome(linha, proibidos, tamanhos)) achados.push({ file: rel, line: i + 1 });
      });
  }
  return achados;
};

const executadoDireto = process.argv[1] && process.argv[1].endsWith('gate-sem-referencias-externas.mjs');
if (executadoDireto) {
  let achados;
  try {
    achados = scan();
  } catch (error) {
    console.error(`gate:sem-referencias-externas — FALHOU\n\n  - [R13-REFERENCIA-EXTERNA] não foi possível listar os arquivos: ${error.message}`);
    process.exit(1);
  }
  if (achados.length) {
    console.error('gate:sem-referencias-externas — FALHOU\n');
    console.error('  Nome de outro aplicativo ou empresa de software (R13). Troque por "app de referência", sem nome nem endereço:\n');
    achados.forEach((a) => console.error(`  - [R13-REFERENCIA-EXTERNA] ${a.file}${a.line ? `:${a.line}` : ' (no nome do arquivo)'}`));
    process.exit(1);
  }
  console.log('gate:sem-referencias-externas — PASSOU (nenhum nome de outro aplicativo)');
}
