/**
 * D-PROD-493 — o build do iPhone começa sozinho quando a parte nativa do app muda na main.
 *
 *  BA-01. O pedido sai no push da main e à mão; nunca numa PR (o segredo não fica ao alcance de código não revisado).
 *  BA-02. Os caminhos que pedem build são os que só chegam ao aparelho com build novo, e contêm tudo o que a PR
 *         confere no `app-ios-compila`.
 *  BA-03. O pedido: workflow `ios-testflight`, branch `main`, token só do segredo, sem escolher máquina.
 *  BA-04. Sem o segredo só avisa; o token nunca vai para o log; o job não tem permissão no repositório.
 *  BA-05. Recusa é erro visível: tempo grátis acabou (sem cobrança) e token recusado.
 *  BA-06. `codemagic.yaml` continua sem gatilho próprio e só com a máquina do tempo grátis.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const ler = (caminho) => readFileSync(caminho, "utf8");
/** O arquivo sem as linhas de comentário (o que vale para quem executa). */
const semComentarios = (texto) =>
  texto
    .split("\n")
    .filter((linha) => !/^\s*#/.test(linha))
    .join("\n");

/** Os itens da lista YAML que vem logo depois de `chave:` dentro do bloco `bloco:`. */
function listaDe(texto, bloco, chave) {
  const linhas = semComentarios(texto).split("\n");
  const inicio = linhas.findIndex((l) => new RegExp(`^\\s*${bloco}:\\s*$`).test(l));
  if (inicio < 0) return null;
  const recuo = linhas[inicio].match(/^\s*/)[0].length;
  const itens = [];
  let dentro = false;
  for (const linha of linhas.slice(inicio + 1)) {
    if (linha.trim() === "") continue;
    if (linha.match(/^\s*/)[0].length <= recuo) break;
    if (new RegExp(`^\\s*${chave}:\\s*$`).test(linha)) {
      dentro = true;
      continue;
    }
    const item = linha.match(/^\s*-\s+(.+?)\s*$/);
    if (dentro && item) itens.push(item[1]);
    else if (dentro) break;
  }
  return itens;
}

const pedido = ler(".github/workflows/app-ios-testflight.yml");
const pedidoVale = semComentarios(pedido);
const compila = ler(".github/workflows/app-ios-compila.yml");
const receita = ler("codemagic.yaml");
const receitaVale = semComentarios(receita);

const CAMINHOS = [
  "ios/**",
  "capacitor.config.json",
  "package.json",
  "package-lock.json",
  "app-version.json",
  "codemagic.yaml",
  "scripts/app/**",
];

describe("D-PROD-493 — build do iPhone automático", () => {
  it("BA-01 — começa no push da main e à mão, nunca numa PR", () => {
    expect(pedidoVale).toMatch(/^on:\s*$/m);
    expect(pedidoVale).toMatch(/^ {2}workflow_dispatch:\s*$/m);
    expect(pedidoVale).toMatch(/^ {2}push:\s*\n {4}branches: \[main\]\s*$/m);
    expect(pedidoVale).not.toMatch(/pull_request/);
    expect(pedidoVale).not.toMatch(/schedule:/);
    // À mão, só vale a partir da main.
    expect(pedidoVale).toMatch(/if: github\.ref == 'refs\/heads\/main'/);
  });

  it("BA-02 — pede build só pelo que não chega pela atualização automática", () => {
    expect(listaDe(pedido, "push", "paths")).toEqual(CAMINHOS);
    // Tela e estilo não pedem build: chegam pela atualização automática.
    for (const fora of ["src/**", "public/**", "tests/**", "**"]) expect(CAMINHOS).not.toContain(fora);
    // O que a PR confere no `app-ios-compila` é o que pede build depois do merge.
    const conferidos = listaDe(compila, "pull_request", "paths").filter((c) => !c.startsWith(".github/workflows/"));
    expect(conferidos.length).toBeGreaterThan(0);
    for (const caminho of conferidos) expect(CAMINHOS).toContain(caminho);
  });

  it("BA-03 — pede o workflow ios-testflight na main, com o token do segredo e sem escolher máquina", () => {
    expect(pedidoVale).toContain('"https://codemagic.io/api/v3/apps/${CODEMAGIC_APP_ID}/builds"');
    expect(pedidoVale).toContain(`--data '{"workflow_id":"ios-testflight","branch":"main"}'`);
    expect(pedidoVale).toContain('--header "x-auth-token: ${CODEMAGIC_API_TOKEN}"');
    expect(pedidoVale).toMatch(/CODEMAGIC_API_TOKEN: \$\{\{ secrets\.CODEMAGIC_API_TOKEN \}\}/);
    // A máquina é a de codemagic.yaml: o pedido não escolhe outra.
    expect(pedidoVale).not.toMatch(/instance_type|mac_mini|mac_studio|mac_pro/);
    // O workflow pedido existe na receita.
    expect(receitaVale).toMatch(/^ {2}ios-testflight:\s*$/m);
  });

  it("BA-04 — sem o segredo só avisa; o token não vai para o log; sem permissão no repositório", () => {
    expect(pedidoVale).toMatch(
      /if \[ -z "\$\{CODEMAGIC_API_TOKEN:-\}" \]; then\s*\n\s*echo "::warning [^\n]*CODEMAGIC_API_TOKEN[^\n]*"\s*\n\s*exit 0/,
    );
    expect(pedidoVale).toMatch(/^permissions: \{\}\s*$/m);
    // O token só aparece no `env`, no teste de vazio e no cabeçalho do pedido.
    const usos = pedidoVale.split("\n").filter((l) => /\$\{?CODEMAGIC_API_TOKEN/.test(l));
    expect(usos).toHaveLength(2);
    expect(usos.every((l) => /-z "\$\{CODEMAGIC_API_TOKEN:-\}"|x-auth-token: \$\{CODEMAGIC_API_TOKEN\}/.test(l))).toBe(true);
    expect(pedidoVale).not.toMatch(/set -[a-z]*x/);
    expect(pedidoVale).not.toMatch(/--verbose|--trace|-v /);
    // Nenhum token escrito no arquivo: o cabeçalho só leva a variável.
    expect(pedido).not.toMatch(/x-auth-token: [A-Za-z0-9_-]{16,}/);
  });

  it("BA-05 — recusa é erro visível: tempo grátis acabou (sem cobrança) e token recusado", () => {
    expect(pedidoVale).toMatch(/402\)\s*\n\s*echo "::error [^\n]*tempo grátis[^\n]*Nada foi cobrado[^\n]*"\s*\n\s*exit 1/);
    expect(pedidoVale).toMatch(/401\|403\)\s*\n\s*echo "::error [^\n]*CODEMAGIC_API_TOKEN[^\n]*"\s*\n\s*exit 1/);
    expect(pedidoVale).toMatch(/\*\)\s*\n[^\n]*\n\s*echo "::error [^\n]*"\s*\n\s*exit 1/);
    expect(pedidoVale).toMatch(/202\)/);
  });

  it("BA-06 — codemagic.yaml sem gatilho próprio e só com a máquina do tempo grátis", () => {
    // Um gatilho de push ali ligaria um Mac a cada push na main só para olhar os arquivos alterados.
    expect(receitaVale).not.toMatch(/^\s*triggering:/m);
    expect(receitaVale).not.toMatch(/^\s*when:/m);
    const maquinas = [...receitaVale.matchAll(/^\s*instance_type:\s*(\S+)\s*$/gm)].map((m) => m[1]);
    expect(maquinas.length).toBeGreaterThan(0);
    expect(new Set(maquinas)).toEqual(new Set(["mac_mini_m2"]));
    const limites = [...receitaVale.matchAll(/^\s*max_build_duration:\s*(\d+)\s*$/gm)].map((m) => Number(m[1]));
    expect(limites.length).toBe(maquinas.length);
    for (const minutos of limites) expect(minutos).toBeLessThanOrEqual(60);
  });
});
