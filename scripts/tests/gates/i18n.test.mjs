// D-PROD-710 — gate:i18n e gate:formatos-regionais.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, makeTempDir, runGate, writeFile } from './helpers.mjs';
import { chamadasDoArquivo, conferirIdioma } from '../../i18n/lib.mjs';
import { contar } from '../../gates/gate-formatos-regionais.mjs';

const IMPORTA = 'import { t } from "@/lib/i18n";\n';
const PASTA = 'src/lib/i18n/catalogos';

/** @param {string} tela @param {Record<string, any>} [catalogos] */
const rodar = (tela, catalogos = {}) => {
  const dir = makeTempDir();
  try {
    writeFile(dir, 'src/Tela.jsx', IMPORTA + tela);
    for (const [idioma, dados] of Object.entries(catalogos)) writeFile(dir, `${PASTA}/${idioma}/common.json`, dados);
    return runGate('gate-i18n.mjs', { cwd: dir, env: { I18N_ROOT: dir } });
  } finally {
    cleanup(dir);
  }
};
const TELA = 'export const A = () => <b>{t("common.salvar", "Salvar")}</b>;\n';

describe('gate:i18n (D-PROD-710)', () => {
  test('catálogos completos passam', () => {
    const r = rodar(TELA, { 'pt-BR': { salvar: 'Salvar' }, 'en-US': { salvar: 'Save' }, 'es-419': { salvar: 'Guardar' } });
    assert.equal(r.status, 0, r.output);
  });

  test('tradução ausente, sobrando e pt-BR desatualizado reprovam', () => {
    const r = rodar(TELA, { 'pt-BR': { salvar: 'Gravar' }, 'en-US': {}, 'es-419': { salvar: 'Guardar', velho: 'x' } });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /pt-BR: o catálogo não bate/);
    assert.match(r.stderr, /en-US: falta "common\.salvar"/);
    assert.match(r.stderr, /es-419: "common\.velho" não é usada/);
  });

  test('t() no topo do arquivo, chave montada e domínio desconhecido reprovam; getter e função passam', () => {
    const motivos = (codigo) => chamadasDoArquivo(IMPORTA + codigo, 'x.jsx').falhas.map((f) => f.motivo).join('|');
    assert.match(motivos('const X = { a: t("common.a", "A") };'), /topo do arquivo/);
    assert.match(motivos('const f = (k) => t(`common.${k}`, "A");'), /texto fixo/);
    assert.match(motivos('const f = () => t("inventado.a", "A");'), /domínio desconhecido/);
    assert.match(motivos('const f = () => t("common.a");'), /falta o texto em português/);
    assert.match(motivos('const f = () => t("common.a", { one: "1", other: "n" });'), /plural pede/);
    assert.equal(motivos('const X = { get a() { return t("common.a", "A"); }, b: () => t("common.b", "B") };'), '');
  });

  test('variáveis e plural conferidos entre idiomas', () => {
    const base = { common: { a: 'Oi {{nome}}', n_one: '{{count}} item', n_other: '{{count}} itens' } };
    assert.deepEqual(conferirIdioma(base, { common: { a: 'Hi {{nome}}', n_one: 'one item', n_other: '{{count}} items', n_many: '{{count}} de items' } }, 'x'), []);
    assert.equal(conferirIdioma(base, { common: { a: 'Hi {{name}}', n_one: '{{count}} item', n_other: 'items' } }, 'x').length, 2);
  });
});

describe('gate:formatos-regionais (D-PROD-710)', () => {
  const config = (limite) => ({ camadas: ['src/lib/regional/'], limites: { 'locale-fixo': limite, 'moeda-fixa': 0, 'fuso-fixo': 0, 'formato-solto': limite } });

  test('conta só o código, fora das camadas; comentário não conta', () => {
    const dir = makeTempDir();
    try {
      writeFile(dir, 'src/lib/regional/a.js', 'export const a = (n) => n.toLocaleString("pt-BR");\n');
      writeFile(dir, 'src/b.js', '// "pt-BR" e R$\n/* America/Cuiaba "BRL" */\nexport const b = (n) => n.toLocaleString("pt-BR");\n');
      assert.deepEqual(contar(dir, ['src/lib/regional/']).total, { 'locale-fixo': 1, 'moeda-fixa': 0, 'fuso-fixo': 0, 'formato-solto': 1 });
      writeFile(dir, 'config/formatos-regionais.json', config(1));
      assert.equal(runGate('gate-formatos-regionais.mjs', { cwd: dir, env: { FORMATOS_ROOT: dir } }).status, 0);
      writeFile(dir, 'config/formatos-regionais.json', config(0));
      const r = runGate('gate-formatos-regionais.mjs', { cwd: dir, env: { FORMATOS_ROOT: dir } });
      assert.equal(r.status, 1);
      assert.match(r.stderr, /FORMATO-LOCALE-FIXO/);
    } finally {
      cleanup(dir);
    }
  });
});
