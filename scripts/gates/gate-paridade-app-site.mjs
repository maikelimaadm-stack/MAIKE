#!/usr/bin/env node
/**
 * Gate: paridade app × site (R14, D-PROD-445).
 *
 * O proprietário: "o que for de configuração do APK tem que ser mesmo web […] regras para também desktop web".
 * Regra de negócio, tela, formulário, configuração e gesto valem igual no app (Android/iOS), no site no computador e
 * no site no celular. Perguntar "estou no app?" só é permitido nos arquivos de `config/paridade-app-site.json`, cada
 * um com o motivo do aparelho (armazenamento, botão voltar, atualização do app, sessão guardada, avisos do sistema,
 * o desenho do mapa nativo, o satélite guardado para usar sem internet).
 *
 * Falha quando:
 *  - um arquivo de `src/` fora da lista pergunta pela plataforma (R14-SO-NO-APP);
 *  - um arquivo da lista não existe mais ou deixou de perguntar (R14-LISTA-SOBRANDO): a lista é exata;
 *  - um item da lista vem sem motivo (R14-SEM-MOTIVO).
 *
 * Tamanho da tela (celular × tablet × computador) não é plataforma: vale igual no app e no site.
 */

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.env.PARIDADE_ROOT || process.cwd();
export const LISTA = 'config/paridade-app-site.json';

/** Formas de perguntar se a tela roda no app. */
export const PERGUNTAS_DE_PLATAFORMA = [
  /\bisNativePlatform\b/,
  /\bgetPlatform\s*\(/,
  /\bisAppNativo\s*\(/,
  /\behMapaGoogleNativo\s*\(/,
  /\bcamadaNativaDisponivel\s*\(/,
  /\bisPluginAvailable\s*\(/,
  // D-PROD-461: os atalhos dos controles do sistema no iPhone também são pergunta pela plataforma.
  /\behIos\s*\(/,
  /\behAppNativo\s*\(/,
  /\behAndroid\s*\(/,
];

/** @param {string} texto */
export const perguntaPelaPlataforma = (texto) =>
  texto.split('\n').some((linha) => {
    const t = linha.trimStart();
    if (t.startsWith('*') || t.startsWith('//') || t.startsWith('/*')) return false;
    return PERGUNTAS_DE_PLATAFORMA.some((re) => re.test(linha));
  });

/** @param {string} dir @param {string[]} [acc] */
function arquivos(dir, acc = []) {
  if (!existsSync(dir)) return acc;
  for (const nome of readdirSync(dir)) {
    const abs = join(dir, nome);
    if (statSync(abs).isDirectory()) arquivos(abs, acc);
    else if (/\.(c|m)?jsx?$|\.tsx?$/.test(nome)) acc.push(abs);
  }
  return acc;
}

/**
 * @param {string} root
 * @returns {{ codigo: string, msg: string }[]}
 */
export function scan(root = ROOT) {
  /** @type {{ codigo: string, msg: string }[]} */
  const falhas = [];
  const lista = JSON.parse(readFileSync(join(root, LISTA), 'utf8'));
  /** @type {Map<string, string>} */
  const permitidos = new Map();
  for (const item of lista.permitidos || []) {
    if (!item?.arquivo) continue;
    if (!String(item.motivo || '').trim()) falhas.push({ codigo: 'R14-SEM-MOTIVO', msg: `${item.arquivo}: diga o motivo do aparelho` });
    permitidos.set(item.arquivo, item.motivo);
  }
  const achados = new Set();
  for (const abs of arquivos(join(root, 'src'))) {
    const rel = relative(root, abs).split('\\').join('/');
    if (!perguntaPelaPlataforma(readFileSync(abs, 'utf8'))) continue;
    achados.add(rel);
    if (!permitidos.has(rel)) {
      falhas.push({
        codigo: 'R14-SO-NO-APP',
        msg: `${rel}: pergunta se roda no app. Regra, tela e gesto valem igual no app e no site; se for mesmo coisa do aparelho, ponha em ${LISTA} com o motivo (decisão própria)`,
      });
    }
  }
  for (const arquivo of permitidos.keys()) {
    if (!achados.has(arquivo)) falhas.push({ codigo: 'R14-LISTA-SOBRANDO', msg: `${arquivo}: não pergunta mais pela plataforma; tire da lista` });
  }
  return falhas;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const falhas = scan();
  if (falhas.length) {
    for (const f of falhas) console.error(`[${f.codigo}] ${f.msg}`);
    console.error(`gate:paridade-app-site falhou (${falhas.length}). Ver docs/engineering/DECISIONS.md (D-PROD-445).`);
    process.exit(1);
  }
  console.log('gate:paridade-app-site ok: só os arquivos da lista perguntam pela plataforma, cada um com o motivo do aparelho.');
}
