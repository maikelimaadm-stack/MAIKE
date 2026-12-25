/** Só para fotos, nunca na main: o modelo de desconto de funcionários com lançamentos inventados, em servidor, banco e tela de verdade. */
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { carregarChromium, criarEnsaio } from './e2e-patrimonio-comum.mjs';
import { semearStudioE2E } from './e2e-studio-seed.mjs';
import { guardarPecas, pecasDoModelo } from '../../compartilhado/makStudio/modelos.js';
import { DESCONTO_DE_FUNCIONARIOS } from '../../compartilhado/makStudio/hospedeiro/modelos/descontoDeFuncionarios.js';

const e2e = criarEnsaio({ nome: 'fotos', out: process.env.E2E_OUT, apiPort: 3399, webPort: 5399, servidor: 'scripts/dev/servidor-com-ia-falsa.mjs', ambiente: { MAK_STUDIO_LIGADO_PARA: '*' }, ambienteDaTela: { VITE_ASSISTENTE_LIGADO: 'true' }, contexto: { deviceScaleFactor: 2 } });
const op = () => `op-${randomUUID()}`;
let codigo = 1;
try {
  const chromium = await carregarChromium();
  await e2e.subirServicos();
  const s = await semearStudioE2E({ rotulo: 'fotos', api: e2e.api, login: e2e.login });
  const api = e2e.apiDo(s.token);
  const certo = (r, q) => { if (r.status >= 300) throw new Error(`${q}: ${r.status} ${JSON.stringify(r.corpo).slice(0, 400)}`); return r.corpo; };
  const pessoa = (n, nome) => s.prisma.fornecedor.create({ data: { cliente_id: s.cliente_id, empresa_id: s.empresa.id, numero_cadastro: String(n), tipo_pessoa: 'Física', nome, tipos: ['funcionario'] } });
  const [ana, beto, carla] = [await pessoa(201, 'Ana Lima'), await pessoa(202, 'Beto Souza'), await pessoa(203, 'Carla Dias')];
  const servico = { criar: async (p) => ({ definicao: certo(await api('POST', '/studio/definicoes', p), 'criar').definicao, problemas: [] }), alterar: async () => { throw new Error('x'); } };
  const feitas = await guardarPecas(servico, { operation_id: op(), empresa_id: s.empresa.id, pecas: pecasDoModelo(DESCONTO_DE_FUNCIONARIOS) });
  for (const f of feitas) {
    const t = certo(await api('POST', `/studio/definicoes/${f.definicao.id}/publicar`, { operation_id: op(), versao: f.definicao.versao, para: 'teste' }), 'teste').definicao;
    certo(await api('POST', `/studio/definicoes/${f.definicao.id}/publicar`, { operation_id: op(), versao: t.versao, para: 'todos' }), 'todos');
  }
  const m = feitas[0].definicao.id;
  const mes = s.hoje.slice(0, 7);
  const [a, b] = mes.split('-').map(Number);
  const outro = (n) => new Date(Date.UTC(a, b - 1 + n, 1)).toISOString().slice(0, 10);
  const lancar = async (p, tipo, data, total, mais = {}) => certo(await api('POST', '/studio/registros', { operation_id: op(), modulo_id: m, versao_definicao: 1, empresa_id: s.empresa.id, ambiente: 'real', registro_id: randomUUID(), acao: 'criar', valores: { c_pessoa: { id: p.id }, c_tipo: tipo, c_data: data, c_total: total, c_autorizado: tipo !== 'o_falta', ...mais } }), 'lançar').registro;
  const compra = (p, motivo, total, n) => Promise.all(Array.from({ length: n }, (_, i) => i)).then(async (l) => { for (const i of l) await lancar(p, 'o_compra', i ? outro(i) : `${mes}-10`, total, { c_motivo: motivo, c_parcelado: true, c_parcela: String(i + 1), c_parcelas: String(n) }); });
  await compra(ana, 'Farmácia', '300', 3);
  await compra(beto, 'Botina e chapéu', '250', 2);
  await lancar(ana, 'o_vale', `${mes}-05`, '200', { c_motivo: 'Vale do dia 5' });
  await lancar(carla, 'o_vale', `${mes}-05`, '350', { c_motivo: 'Vale do dia 5' });
  await lancar(beto, 'o_falta', `${mes}-12`, '92.5', { c_dia: `${mes}-11`, c_dias: '1', c_motivo: 'Faltou sem avisar' });
  await lancar(carla, 'o_dano', `${mes}-15`, '120', { c_motivo: 'Vidro da caminhonete' });
  const browser = await e2e.abrirNavegador(chromium);
  const reg = { errosPagina: [], respostasApi: [], contador: { n: 0 } };
  for (const largura of [1366, 390]) {
    const movel = largura < 640;
    const t = await e2e.abrirAtor(browser, { largura, rotulo: movel ? 'celular' : 'computador', ator: 'dono', token: s.token, empresaId: s.empresa.id, clienteId: s.cliente_id, prefixo: 'foto' }, reg);
    const { page, visivel } = t;
    const diz = async (n) => fs.writeFileSync(`${e2e.OUT}/${movel ? 'celular' : 'computador'}-${n}.txt`, await page.locator('body').ariaSnapshot().catch(String));
    const tentar = async (nome, fn) => { try { await fn(); } catch (e) { console.error(`${largura} ${nome}: ${String(e).slice(0, 300)}`); } await page.waitForTimeout(900); await diz(nome); await t.shot(nome); };
    await tentar('inicio', async () => { await page.goto(`${e2e.WEB}/makstudio`); await page.getByTestId('studio-inicio').waitFor(); });
    await tentar('lista', async () => { await page.goto(`${e2e.WEB}/modulocriado?m=${m}`); await visivel(page.getByText('Farmácia')).waitFor(); });
    await tentar('de-uma-pessoa', async () => {
      await page.goto(`${e2e.WEB}/modulocriado?m=${m}`); await visivel(page.getByText('Farmácia')).waitFor();
      if (movel) { await visivel(page.getByRole('button', { name: /Pesquisar|Buscar/ })).click().catch(() => {}); }
      await visivel(page.getByPlaceholder(/^Buscar/)).fill('Ana'); await page.keyboard.press('Enter'); await page.waitForTimeout(1500);
    });
    await tentar('filtro-do-mes', async () => { await visivel(page.getByRole('button', { name: /^Descontar em/ })).click(); });
    await tentar('este-mes', async () => { await visivel(page.getByRole('button', { name: 'Este mês' })).click(); await page.waitForTimeout(600); await visivel(page.getByRole('button', { name: 'Aplicar' })).click(); });
    await tentar('registro', async () => { await page.goto(`${e2e.WEB}/modulocriado?m=${m}`); await visivel(page.getByText('Farmácia')).waitFor(); if (movel) await visivel(page.getByRole('option').filter({ hasText: 'Ana Lima' }).filter({ hasText: '10/12' }).getByRole('button', { name: /^Abrir/ })).click(); else await visivel(page.getByTestId('b1-row').filter({ hasText: 'Ana Lima' }).filter({ hasText: '10/12' })).dblclick(); await page.getByTestId('uso-registro').waitFor(); });
    await tentar('volta', async () => { await page.goto(`${e2e.WEB}/modulocriado?m=${m}`); await visivel(page.getByText('Farmácia')).waitFor(); });
    await tentar('painel', async () => { await visivel(page.getByRole('button', { name: 'Painel' }).or(page.getByRole('tab', { name: 'Painel' }))).click(); await visivel(page.getByTestId('painel-numeros')).waitFor(); await page.waitForTimeout(2500); });
    await tentar('painel-embaixo', async () => { await visivel(page.getByRole('region', { name: /por funcionário/ })).scrollIntoViewIfNeeded(); });
    await tentar('novo', async () => {
      await page.goto(`${e2e.WEB}/modulocriado?m=${m}&lancar=1`); await page.getByTestId('uso-formulario').waitFor();
      const f = page.getByTestId('uso-formulario');
      const escolher = async (c, nome) => { await visivel(c).click(); await visivel(page.getByRole('option', { name: nome }).or(page.getByRole('menuitemradio', { name: nome }))).click(); await page.waitForTimeout(400); };
      await diz('novo-vazio'); await t.shot('novo-vazio');
      await escolher(page.getByTestId('uso-c_pessoa'), 'Ana Lima');
      await escolher(page.getByRole('combobox', { name: 'O que é' }), /^Compra/);
      const escrever = async (n, v) => { const el = visivel(f.getByRole('textbox', { name: n })); await el.fill(v); await el.blur(); };
      await escrever('Do que se trata', 'Farmácia'); await escrever(/^Valor total/, '300');
      await visivel(f.getByRole('switch', { name: 'Em parcelas' })).click(); await escrever(/^De quantas/, '3'); await visivel(f.getByRole('switch', { name: 'Autorizou por escrito' })).click();
      await page.evaluate(() => { document.activeElement?.blur?.(); });
    });
    await tentar('novo-embaixo', async () => { await visivel(page.getByText('Valor do desconto')).scrollIntoViewIfNeeded(); });
    await t.fechar();
  }
  await browser.close(); await s.prisma.$disconnect(); codigo = 0;
} catch (e) { console.error(String(e?.stack ?? e).slice(0, 1500)); }
process.exitCode = codigo;
await e2e.encerrarProcessos?.();
process.exit(codigo);
