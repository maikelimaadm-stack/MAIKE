// Só no ramo avulso: abre, nas telas novas, o que foi feito pelas telas antigas no mesmo banco.
import fs from 'node:fs';
import path from 'node:path';
import { carregarChromium, criarEnsaio } from './e2e-patrimonio-comum.mjs';
const LARGURA = Number(process.env.E2E_LARGURA || 1366); const OUT = process.env.E2E_OUT;
const e2e = criarEnsaio({ nome: 'studio', out: OUT, apiPort: 3399, webPort: 5399, servidor: 'scripts/dev/servidor-com-ia-falsa.mjs',
  ambiente: { MAK_STUDIO_LIGADO_PARA: '*', MAK_STUDIO_EFEITOS_LIGADOS: 'estoque.saida,manutencao.tarefa', AUTOMACOES_SEGREDO: 'segredo-do-ensaio-do-studio-0123456789' }, ambienteDaTela: { VITE_ASSISTENTE_LIGADO: 'true' } });
let falhas = 0; const conferir = (ok, oque) => { console.log(`${ok ? 'ok   ' : 'FALHA'} ${oque}`); if (!ok) falhas += 1; };
const executar = async () => {
  const chromium = await carregarChromium(); await e2e.subirServicos();
  const { getPrismaClient } = await import('../../backend/src/database/prismaClient.js'); const prisma = getPrismaClient();
  const browser = await e2e.abrirNavegador(chromium);
  for (const arq of fs.readdirSync('/tmp/antigos').sort()) {
    const { cred, cliente_id, empresa } = JSON.parse(fs.readFileSync(`/tmp/antigos/${arq}`)); const nome = arq.replace('.json', '');
    console.log(`\n== ${nome} ${LARGURA}`);
    const token = await e2e.login(cred); const registro = { errosPagina: [], respostasApi: [], contador: { n: 0 } };
    const at = await e2e.abrirAtor(browser, { largura: LARGURA, rotulo: `antigos-${LARGURA}`, ator: nome, token, empresaId: empresa, clienteId: cliente_id, prefixo: 'studio' }, registro);
    const { page } = at; const ir = (c) => page.goto(`${e2e.WEB}${c}`);
    const onde = { where: { cliente_id }, orderBy: { id: 'asc' } };
    const foto = async () => JSON.stringify([await prisma.definicao.findMany(onde), await prisma.definicaoVersao.findMany(onde), await prisma.registroStudio.findMany(onde), await prisma.registroStudioIndice.findMany(onde), await prisma.registroStudioEfeito.findMany(onde), await prisma.automacao.findMany(onde), await prisma.relatorioSalvo.findMany(onde)], (_k, v) => (typeof v === 'bigint' ? String(v) : v));
    const tirar = (n) => page.screenshot({ path: path.join(OUT, `${nome}-${n}.png`) });
    const antes = await foto();
    const defs = await prisma.definicao.findMany(onde); const regs = await prisma.registroStudio.findMany(onde);
    const modulos = defs.filter((d) => d.tipo === 'modulo'); const autos = defs.filter((d) => d.tipo === 'automacao'); const rels = [...defs.filter((d) => d.tipo === 'relatorio').map((d) => d.nome), ...(await prisma.relatorioSalvo.findMany(onde)).map((r) => r.nome ?? r.documento?.nome)];
    console.log(JSON.stringify({ modulos: modulos.map((m) => [m.nome, m.situacao, m.versao_real]), registros: regs.map((r) => r.ambiente), autos: autos.map((a) => [a.nome, a.situacao]), rels }));
    conferir(modulos.length + autos.length + rels.length > 0, 'há o que conferir');
    for (const m of modulos) {
      await ir('/makstudio'); await page.getByTestId('studio-inicio').waitFor();
      const abrir = page.getByRole('button', { name: `Abrir: ${m.nome}` }); await abrir.waitFor({ timeout: 20000 }).catch(() => {});
      conferir(await abrir.count() === 1, `"${m.nome}" está em Seus módulos, com Abrir`); await page.getByTestId('studio-meus').scrollIntoViewIfNeeded(); await tirar('inicio');
      const reais = regs.filter((r) => r.definicao_id === m.id || r.modulo_id === m.id).filter((r) => r.ambiente === 'real');
      conferir((await page.getByTestId('studio-meus').innerText()).includes(`${reais.length} registro`), `diz ${reais.length} registros`);
      await abrir.click(); await page.waitForURL(/modulocriado/i); await page.waitForTimeout(3000); await tirar('registros');
      const linhas = await (LARGURA < 640 ? page.getByRole('option') : page.getByTestId('b1-row')).filter({ visible: true }).count(); conferir(linhas === reais.length, `a lista mostra ${linhas} de ${reais.length}`);
      await ir('/makstudio'); await page.getByRole('button', { name: `Mudar: ${m.nome}` }).click(); await page.getByTestId('studio-montar').waitFor(); await tirar('mudar');
      const vivos = m.rascunho.campos.filter((c) => !c.aposentado); const naTela = await page.locator('[data-testid="studio-montar"] [data-testid^="studio-campo-"]').count();
      conferir(naTela === vivos.length, `o formulário mostra ${naTela} de ${vivos.length} campos`);
      conferir((await page.getByTestId('studio-publicar').innerText()).includes('Abrir e lançar'), 'em uso e sem mudança: Abrir e lançar');
      for (const parte of ['previa', 'campos', 'lista', 'regras', 'aplicativo', 'versoes']) {
        await page.getByTestId(`studio-ajuste-${parte}`).click(); await page.waitForTimeout(500); if (['campos', 'versoes'].includes(parte)) await tirar(parte);
        conferir(await page.locator(`#studio-corpo[data-parte="${parte}"]`).count() === 1, `abre ${parte}`); await page.getByTestId('studio-voltar-ao-formulario').click(); await page.getByTestId('studio-montar').waitFor();
      }
      await ir('/makstudio?tabela=1'); await page.getByText(m.nome, { exact: true }).filter({ visible: true }).first().waitFor(); conferir(true, 'também na tabela');
    }
    await ir('/makstudio?parte=automacoes'); await page.getByTestId('studio-inicio').waitFor(); await page.waitForTimeout(2500); await tirar('automacoes');
    for (const x of autos) {
      const linha = await prisma.automacao.findFirst({ where: { cliente_id, definicao_id: x.id } });
      const chave = page.getByRole('switch', { name: `Ligada: ${x.nome}` }); conferir((await chave.getAttribute('aria-checked').catch(() => '?')) === String(Boolean(linha?.ativo)), `automação "${x.nome}": ligada=${linha?.ativo}`);
      await page.getByRole('button', { name: `Mudar: ${x.nome}` }).click(); await page.getByTestId('automacao-mudar').waitFor(); await tirar('automacao'); await page.getByTestId('automacao-mudar').click(); await page.getByTestId('automacao-quando').waitFor(); conferir(true, 'abre e mostra as etapas');
      await ir('/makstudio?parte=automacoes'); await page.waitForTimeout(1500);
    }
    await ir('/makstudio?parte=relatorios'); await page.getByTestId('studio-inicio').waitFor(); await page.waitForTimeout(2500); await tirar('relatorios');
    for (const n of rels) { await page.getByRole('button', { name: `Abrir: ${n}` }).click(); await page.getByTestId('relatorio-detalhe').waitFor(); await page.waitForTimeout(1500); await tirar('relatorio'); conferir(true, `relatório "${n}" abre`); await ir('/makstudio?parte=relatorios'); await page.waitForTimeout(1500); }
    conferir((await foto()) === antes, 'nada mudou no banco só por abrir');
    for (const m of modulos.slice(0, 1)) {
      const guardados = JSON.stringify((await prisma.registroStudio.findMany(onde)).map((r) => [r.id, r.valores ?? r.dados]));
      await ir('/makstudio'); await page.getByRole('button', { name: `Mudar: ${m.nome}` }).click(); await page.getByTestId('studio-montar').waitFor();
      await page.getByRole('button', { name: 'Novo campo' }).first().click(); const j = page.getByTestId('studio-janela-campo'); await j.getByTestId('studio-campo-nome').fill('Observação da conferência'); await j.getByRole('button', { name: 'Salvar' }).click(); await j.waitFor({ state: 'detached' });
      await page.getByTestId('studio-publicar').filter({ hasText: 'Atualizar' }).waitFor(); await page.waitForTimeout(800); await tirar('atualizar'); await page.getByTestId('studio-publicar').click(); await page.getByRole('alertdialog').getByRole('button', { name: 'Atualizar' }).click();
      const depois = await e2e.esperarBanco(async () => { const d = await prisma.definicao.findUnique({ where: { id: m.id } }); return d.versao_real > m.versao_real ? d : null; }, 'a versão nova em uso');
      conferir(depois.versao_real > m.versao_real, `Atualizar: versão ${m.versao_real} → ${depois.versao_real}`);
      conferir(JSON.stringify((await prisma.registroStudio.findMany(onde)).map((r) => [r.id, r.valores ?? r.dados])) === guardados, 'os registros de antes continuam iguais');
    }
    conferir(!registro.errosPagina.length, `sem erro na página ${JSON.stringify(registro.errosPagina).slice(0, 300)}`);
    const ruins = registro.respostasApi.filter((r) => r.status >= 400); conferir(!ruins.length, `sem recusa do servidor ${JSON.stringify(ruins).slice(0, 400)}`);
    await at.fechar();
  }
  await browser.close(); await prisma.$disconnect();
};
let codigo = 1; try { await executar(); codigo = falhas ? 1 : 0; console.log(`\nfalhas: ${falhas}`); } catch (e) { console.error(e); } finally { await e2e.encerrarProcessos(); } process.exit(codigo);
