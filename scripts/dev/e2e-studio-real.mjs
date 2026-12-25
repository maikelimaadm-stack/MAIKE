#!/usr/bin/env node
/**
 * Prova final do MAK Studio: servidor, banco e tela de verdade, dados inventados e IA falsa. Cada roteiro começa numa conta nova.
 *
 *   E2E_ATO=madeira|checklist|pragas|desconto|automacoes  E2E_LARGURA=1366|390  node scripts/dev/e2e-studio-real.mjs
 *
 * madeira, checklist, pragas e desconto: criar, experimentar, usar, lançar, usar sem internet e enviar quando ela volta, relatório, indicador e
 * a pessoa com permissão de só ver. automacoes: diesel abaixo do limite, revisão a cada 250 horas e preço 15% maior, montadas na
 * tela, sem aviso antes e com aviso depois do que acontece na fazenda. SÓ roda contra PostgreSQL local.
 */
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

import { carregarChromium, criarEnsaio, RAIZ } from './e2e-patrimonio-comum.mjs';
import { comprarPelaP3 } from './e2e-abastecimentos-seed.mjs';
import { semearStudioE2E } from './e2e-studio-seed.mjs';

const ATO = process.env.E2E_ATO || 'madeira';
const LARGURA = Number(process.env.E2E_LARGURA || 1366);
const SEGREDO = 'segredo-do-ensaio-do-studio-0123456789';
const rotulo = `${ATO}-${LARGURA < 640 ? 'celular' : 'computador'}`;

const e2e = criarEnsaio({
  nome: 'studio', out: process.env.E2E_OUT || path.join(RAIZ, 'e2e-studio', rotulo), apiPort: 3399, webPort: 5399,
  servidor: 'scripts/dev/servidor-com-ia-falsa.mjs',
  ambiente: { MAK_STUDIO_LIGADO_PARA: '*', MAK_STUDIO_EFEITOS_LIGADOS: 'estoque.saida,manutencao.tarefa', AUTOMACOES_SEGREDO: SEGREDO },
  ambienteDaTela: { VITE_ASSISTENTE_LIGADO: 'true' }, contexto: { permissions: ['geolocation'], geolocation: { latitude: -15.6, longitude: -56.1, accuracy: 6 } },
});
const op = () => `op-${randomUUID()}`;
/** Uma foto pequena de verdade, para o campo de foto. */
const FOTO = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAFklEQVR42mNkYPhfz4AHMOGTHD4KABQ6Ag8DnjZBAAAAAElFTkSuQmCC', 'base64');

/** O que muda de um módulo para o outro; o caminho é o mesmo. */
const MODULOS = {
  madeira: {
    campoNovo: 'Nota do comprador', confirma: true, modelo: 'Saída de madeira', novo: 'Nova saída', efeito: 'Receita no Financeiro', lista: 'Saídas de madeira',
    preencher: async (a, s, { destino = 'Serraria Central', quantidade = '42,5', preco = '100' } = {}) => {
      await a.lista('Espécie', /eucalipto/i);
      await a.numero(/^Quantidade/, quantidade);
      await a.texto('Destino', destino);
      await a.secao(/Transporte/);
      await a.cadastro('c_motorista', s.motorista.nome);
      await a.cadastro('c_veiculo', /Caminhão CM-01/i);
      await a.secao(/Valores/);
      await a.numero(/^Valor por m³/, preco);
      await a.secao(/Foto e posição/);
      await a.foto('c_foto');
      await a.tocar(a.page.getByTestId('uso-c_posicao'));
      await a.visivel(a.page.getByTestId('uso-c_posicao').filter({ hasText: /Marcada/ })).waitFor();
    },
    marca: 'Serraria Central', outraMarca: { destino: 'Cerâmica Sem Sinal' }, buscaOutra: 'Cerâmica Sem Sinal', grande: { destino: 'Porto Grande', quantidade: '50', preco: '300' },
  },
  checklist: {
    modelo: 'Checklist de máquinas', novo: 'Novo checklist', pronto: 'Tarefa de manutenção', lista: 'Checklists de máquinas',
    campoNovo: 'Turno', confirma: true,
    preencher: async (a, _s, { obs = 'Antes do plantio' } = {}) => {
      await a.cadastro('c_maquina', /Trator TP-02/i);
      await a.numero(/^Horímetro/, '1010');
      await a.secao(/Verificações/);
      const respostas = a.page.getByRole('combobox', { name: /^Está certo/ });
      const quantas = await respostas.count();
      for (let i = 0; i < quantas; i += 1) await a.escolherEm(respostas.nth(i), i === 2 ? 'Não' : 'Sim');
      await a.texto('Qual o problema', 'Tanque na reserva');
      await a.texto('O que precisa de manutenção', 'Abastecer antes de sair');
      await a.secao(/Fotos/);
      await a.texto('Observações', obs);
    },
    marca: 'Trator TP-02', outraMarca: { obs: 'Feito sem sinal' }, buscaOutra: 'Trator TP-02',
  },
  pragas: {
    pedido: 'Me crie um controle de lançamento de controle de pragas no meu mapa', campoNovo: 'Clima', modelo: 'Controle de pragas', novo: /^Nov[ao] /, lista: 'Controle de pragas',
    preencher: async (a, s, { quantidade = '2,5' } = {}) => {
      await a.cadastro('c_area_ou_pasto', s.pasto.nome);
      await a.lista('Praga', /cigarrinha/i);
      await a.numero(/^Quantidade/, quantidade);
      await a.foto('c_fotos');
    },
    marca: 'Pasto da Sede', outraMarca: { quantidade: '7' }, buscaOutra: /^7(,0+)?( L)?$/,
  },
  desconto: {
    modelo: 'Desconto de funcionário', novo: 'Novo desconto', lista: 'Descontos de funcionários', campoNovo: 'Turno',
    preencher: async (a, s, { motivo = 'Farmácia', total = '300' } = {}) => {
      await a.cadastro('c_pessoa', s.motorista.nome);
      await a.lista('O que é', /Compra no nome/);
      await a.texto('Do que se trata', motivo);
      await a.numero(/^Valor total/, total);
      const interruptor = (nome) => a.page.getByTestId('uso-formulario').getByRole('switch', { name: nome });
      await a.tocar(interruptor('Em parcelas'));
      await a.numero(/^De quantas/, '3');
      await a.tocar(interruptor('Autorizou por escrito'));
    },
    marca: 'Farmácia', outraMarca: { motivo: 'Mercado' }, buscaOutra: 'Mercado', escondido: /300,00|100,00/,
  },
};

/** As ações da pessoa, iguais no computador e no celular. */
const comAcoes = (ator) => {
  const { page, visivel, movel } = ator;
  const tocar = async (loc) => { const el = visivel(loc); await el.scrollIntoViewIfNeeded().catch(() => {}); await el.click(); };
  const escolherEm = async (combo, nome) => {
    await tocar(combo);
    await visivel(page.getByRole('option', { name: nome }).or(page.getByRole('menuitemradio', { name: nome }))).click();
  };
  const campoDe = (nome) => page.getByTestId('uso-formulario').getByRole('textbox', { name: nome });
  const escrever = async (nome, valor) => { const el = visivel(campoDe(nome)); await el.scrollIntoViewIfNeeded().catch(() => {}); await el.fill(valor); await el.blur(); };
  return {
    ...ator,
    tocar,
    escolherEm,
    texto: escrever,
    numero: escrever,
    lista: (rotuloDoCampo, opcao) => escolherEm(page.getByRole('combobox', { name: rotuloDoCampo }), opcao),
    secao: async (nome) => { const guia = page.getByRole('tab', { name: nome }); if (await guia.filter({ visible: true }).count()) await tocar(guia); },
    cadastro: async (id, nome) => {
      await tocar(page.getByTestId(`uso-${id}`));
      const opcao = page.getByRole('option', { name: nome }).or(page.getByRole('menuitemradio', { name: nome }));
      await visivel(opcao).click();
    },
    novo: async (nome) => {
      if (movel) await tocar(page.locator('.mk-dial__fab'));
      if (movel) await page.waitForTimeout(400); // o leque abre, ou o formulário já veio
      if (!movel || !(await page.getByTestId('uso-formulario').count())) await tocar(page.getByRole('button', { name: nome }));
      await page.getByTestId('uso-formulario').waitFor();
    },
    foto: async (id) => {
      await page.getByTestId(`uso-${id}-arquivo`).setInputFiles({ name: 'foto.png', mimeType: 'image/png', buffer: FOTO });
      await page.getByTestId(`uso-${id}`).getByRole('button', { name: /^Ver a foto 1/ }).waitFor();
    },
    /** O "+" do computador, ou o do celular e a opção que ele abre. */
    mais: async (nome) => {
      if (!movel) { await tocar(page.getByRole('button', { name: nome })); return; }
      await tocar(page.locator('.mk-dial__fab'));
      await tocar(page.locator('.mk-dial').getByRole('button', { name: nome }));
    },
    /** Abre a linha da lista. */
    abrirLinha: async (texto) => {
      if (movel) await tocar(page.getByRole('option').filter({ hasText: texto }).getByRole('button', { name: /^Abrir/ }));
      else await visivel(page.getByTestId('b1-row').filter({ hasText: texto })).dblclick();
    },
    /** Confirmar, Aprovar: na faixa do computador, ou nas ações do celular. */
    acao: async (id, nome) => {
      if (!movel) { await tocar(page.getByTestId(`uso-${id}`)); return; }
      const direto = page.getByRole('button', { name: nome, exact: true });
      if (!(await direto.filter({ visible: true }).count())) await tocar(page.getByRole('button', { name: 'Ações', exact: true }));
      await tocar(direto.or(page.getByRole('menuitem', { name: nome, exact: true })));
    },
    salvar: () => tocar(page.getByRole('button', { name: /^Salvar/ })),
    /** O que a tela diz, para ler depois. */
    dizer: async (nome) => fs.writeFileSync(path.join(e2e.OUT, `${nome}.txt`), await page.locator('body').ariaSnapshot().catch((e) => String(e))),
  };
};

const executar = async () => {
  const chromium = await carregarChromium();
  if (!chromium) throw new Error('Chromium do Playwright não encontrado');
  await e2e.subirServicos();
  const s = await semearStudioE2E({ rotulo: ATO, api: e2e.api, login: e2e.login });
  const daApi = e2e.apiDo(s.token);
  const certo = (r, oque) => { e2e.exigir(r.status < 300, `${oque}: HTTP ${r.status} ${JSON.stringify(r.corpo).slice(0, 300)}`); return r.corpo; };
  const browser = await e2e.abrirNavegador(chromium);
  const registro = { errosPagina: [], respostasApi: [], contador: { n: 0 } };
  const abrir = async (ator, token) => comAcoes(await e2e.abrirAtor(browser, { largura: LARGURA, rotulo, ator, token, empresaId: s.empresa.id, clienteId: s.cliente_id, prefixo: 'studio' }, registro));
  const a = await abrir('dono', s.token);
  const { page, tocar, visivel, movel } = a;
  const ir = (caminho) => page.goto(`${e2e.WEB}${caminho}`);
  const atores = [a];
  let passos = 0;
  const passo = (nome, fn) => e2e.passo(rotulo, nome, async () => {
    try { await fn(); } finally { passos += 1; for (const at of atores) if (at.aberto()) await at.dizer(`tela-${String(passos).padStart(2, '0')}-${at.ator}`); }
  }, atores);
  const noDialogo = (nome) => tocar(page.getByRole('alertdialog').getByRole('button', { name: nome }));
  const registros = (modulo, ambiente = 'real') => daApi('GET', `/studio/registros?modulo_id=${modulo}&empresa_id=${s.empresa.id}&ambiente=${ambiente}`).then((r) => certo(r, 'registros').registros ?? []);
  /** O agendador de verdade, com a hora de todas adiantada para agora. */
  const passada = async () => {
    await s.prisma.automacao.updateMany({ where: { cliente_id: s.cliente_id }, data: { proxima_em: new Date(0) } });
    const r = await fetch(`${e2e.API}/automacoes/rodar`, { method: 'POST', headers: { Authorization: `Bearer ${SEGREDO}` } });
    const corpo = await r.json();
    e2e.exigir(r.status === 200 && !corpo.regras?.erros, `a passada das automações: ${r.status} ${JSON.stringify(corpo)}`);
    return { avisos: corpo.regras?.avisos ?? 0 };
  };

  const modulo = async (m) => {
    let id = '';
    await passo('criar', async () => {
      await ir('/makstudio');
      if (m.pedido) {
        await tocar(page.getByTestId('assistente-botao'));
        const campo = visivel(page.getByTestId('assistente-campo'));
        await campo.fill(m.pedido);
        await campo.press('Enter');
        await visivel(page.getByRole('button', { name: 'Confirmar' })).waitFor();
        await a.shot('pedido');
        await tocar(page.getByRole('button', { name: 'Confirmar' }));
        await e2e.esperarBanco(() => s.prisma.definicao.findFirst({ where: { cliente_id: s.cliente_id, tipo: 'modulo' } }), 'o rascunho do módulo');
        const d = await s.prisma.definicao.findFirst({ where: { cliente_id: s.cliente_id, tipo: 'modulo' } });
        await a.dizer('conversa');
        await ir(`/makstudio?definicao=${d.id}`);
      } else {
        await page.getByTestId('studio-inicio').waitFor();
        await a.shot('inicio');
        await tocar(page.getByRole('button', { name: /^Ver os \d+ prontos$/ }));
        await tocar(page.getByTestId('studio-janela-modelos').getByRole('button', { name: m.modelo }));
      }
      await page.getByTestId('studio-montar').waitFor();
      await a.shot('montar');
    });

    await passo('montar: um campo novo', async () => {
      await tocar(page.getByRole('button', { name: 'Novo campo' }));
      const janela = page.getByTestId('studio-janela-campo');
      await visivel(janela.getByTestId('studio-campo-nome')).fill(m.campoNovo);
      // O nome "Turno" já sugere uma lista de opções.
      const opcoes = janela.getByRole('textbox', { name: /^Opções/ });
      if (await opcoes.count()) await visivel(opcoes).fill('Manhã\nTarde');
      await a.shot('campo-novo');
      await tocar(janela.getByRole('button', { name: 'Salvar' }));
      // O que se monta fica guardado sozinho.
      const feito = await e2e.esperarBanco(async () => (await s.prisma.definicao.findMany({ where: { cliente_id: s.cliente_id, tipo: 'modulo' } })).find((d) => JSON.stringify(d.rascunho).includes(m.campoNovo)), 'o campo novo guardado');
      id = feito.id;
      await visivel(page.getByRole('button', { name: `Mudar ${m.campoNovo}` })).waitFor();
      await a.shot('campos');
    });

    await passo('experimentar: lançar sem valer', async () => {
      await tocar(page.getByTestId('studio-testar'));
      await page.getByTestId('uso-formulario').waitFor();
      await m.preencher(a, s);
      await a.shot('teste-preenchido');
      await a.salvar();
      await e2e.esperarBanco(async () => (await registros(id, 'teste')).length === 1, 'o lançamento de teste');
      await a.shot('teste-salvo');
    });

    await passo('usar agora', async () => {
      await ir(`/makstudio?definicao=${id}`);
      await tocar(page.getByTestId('studio-publicar'));
      if (m.efeito) {
        // O que ainda não está ligado no MAIKE: a tela pergunta, desliga e põe o resto em uso.
        await visivel(page.getByRole('alertdialog').filter({ hasText: m.efeito })).waitFor();
        await a.shot('usar-sem-o-desligado');
        await noDialogo('Usar assim');
      }
      await page.getByTestId('uso-formulario').waitFor();
      e2e.exigir(!page.url().includes('teste=1'), 'usar agora abre o lançamento de verdade');
      await a.shot('em-uso');
    });

    await passo('lançar de verdade', async () => {
      await m.preencher(a, s);
      await a.shot('lancamento');
      await a.salvar();
      const [r] = await e2e.esperarBanco(async () => { const l = await registros(id); return l.length === 1 ? l : null; }, 'o lançamento de verdade');
      e2e.igual(r.situacao, 'aberto', 'a situação do lançamento');
      await a.shot('lancado');
    });

    await passo('confirmar', async () => {
      await ir(`/modulocriado?m=${id}`);
      await visivel(page.getByText(m.marca)).waitFor();
      await a.shot('lista');
      await a.abrirLinha(m.marca);
      await page.getByTestId('uso-registro').waitFor();
      await a.shot('registro');
      if (!m.confirma) return;
      await a.acao('confirmar', 'Confirmar');
      await e2e.esperarBanco(async () => (await registros(id)).every((r) => r.situacao === 'confirmado'), 'o registro confirmado');
      await a.shot('confirmado');
    });

    if (m.pronto) {
      await passo('o que ficou pronto em outro módulo: nada muda até alguém confirmar', async () => {
        const manutencoes = () => s.prisma.manutencaoBem.findMany({ where: { cliente_id: s.cliente_id, excluido_em: null } });
        await visivel(page.getByTestId('uso-efeito').filter({ hasText: `${m.pronto}: pronta` })).waitFor();
        await a.shot('pronta');
        e2e.igual((await manutencoes()).length, 0, 'manutenções antes de alguém confirmar');
        await tocar(page.getByTestId('uso-conferir-efeito'));
        await page.getByTestId('automacao-proposta').waitFor();
        await a.shot('conferir');
        await tocar(page.getByRole('button', { name: 'Confirmar e lançar' }));
        const [feita] = await e2e.esperarBanco(async () => { const l = await manutencoes(); return l.length === 1 ? l : null; }, 'a manutenção');
        e2e.igual([feita.bem_id, feita.tipo, feita.descricao, feita.situacao].join('|'), [s.trator.id, 'CORRETIVA', 'Abastecer antes de sair', 'ABERTA'].join('|'), 'a manutenção que nasceu');
        await visivel(page.getByTestId('uso-efeito').filter({ hasText: `${m.pronto}: lançada` })).waitFor();
        await a.shot('lancada');
      });
    }

    if (m.grande) {
      await passo('acima de R$ 10.000: espera a aprovação, e aprovar confirma', async () => {
        await ir(`/modulocriado?m=${id}`);
        await visivel(page.getByText(m.marca)).waitFor();
        await a.novo(m.novo);
        await m.preencher(a, s, m.grande);
        await a.salvar();
        await visivel(page.getByText(m.grande.destino)).waitFor();
        await a.abrirLinha(m.grande.destino);
        await page.getByTestId('uso-registro').waitFor();
        await a.acao('confirmar', 'Confirmar');
        await e2e.esperarBanco(async () => (await registros(id)).some((r) => r.situacao === 'aguardando_aprovacao'), 'o registro esperando a aprovação');
        await a.shot('espera-aprovacao');
        await a.acao('aprovar', 'Aprovar');
        await e2e.esperarBanco(async () => (await registros(id)).every((r) => r.situacao === 'confirmado'), 'o registro aprovado');
        await a.shot('aprovado');
      });
    }

    await passo('sem internet: lançar, reabrir e enviar uma vez só', async () => {
      await ir(`/modulocriado?m=${id}`);
      await visivel(page.getByText(m.marca)).waitFor();
      const antes = (await registros(id)).length;
      await page.waitForTimeout(3000); // o aparelho guarda o módulo e os cadastros em segundo plano
      await a.ctx.setOffline(true);
      await a.novo(m.novo);
      await m.preencher(a, s, m.outraMarca);
      await a.salvar();
      await visivel(page.getByTestId('uso-sem-internet').filter({ hasText: /guardad/ })).waitFor();
      await a.shot('sem-internet');
      e2e.igual((await registros(id)).length, antes, 'registros no servidor enquanto não há internet');
      await a.ctx.setOffline(false);
      await e2e.esperarBanco(async () => (await registros(id)).length === antes + 1, 'o que foi lançado sem internet', 60000);
      await page.reload();
      await visivel(page.getByText(m.marca)).waitFor();
      await page.waitForTimeout(4000);
      e2e.igual((await registros(id)).length, antes + 1, 'registros depois de reabrir');
      await a.shot('enviado');
    });

    await passo('painel do módulo', async () => {
      await tocar(page.getByRole('button', { name: 'Painel' }).or(page.getByRole('tab', { name: 'Painel' })));
      await visivel(page.getByTestId('painel-numeros')).waitFor();
      await a.shot('painel');
    });

    await passo('relatório e indicador', async () => {
      await ir('/makstudio?parte=relatorios');
      await tocar(page.getByRole('button', { name: 'Criar do zero' }));
      await page.getByTestId('relatorio-detalhe').waitFor();
      await a.dizer('relatorio-em-branco');
      await a.escolherEm(page.getByRole('combobox', { name: 'Olhar' }), m.lista);
      await visivel(page.getByTestId('relatorio-nome')).fill(`Meu relatório de ${ATO}`);
      await visivel(page.getByTestId('relatorio-previa')).waitFor();
      await tocar(page.getByRole('switch', { name: 'Usar como indicador' }));
      await a.shot('relatorio-montado');
      await tocar(page.getByTestId('relatorio-guardar'));
      await e2e.esperarBanco(async () => certo(await daApi('GET', `/plataforma/indicadores?empresa_id=${s.empresa.id}`), 'indicadores').indicadores.some((i) => i.proprio), 'o indicador do relatório');
      await a.shot('relatorio');
      await ir('/makstudio?parte=relatorios&ver=indicadores');
      await visivel(page.getByText(`Meu relatório de ${ATO}`)).waitFor();
      await a.shot('indicador');
    });

    await passo('quem só vê', async () => {
      const vis = s.usuarios.vis;
      const { id: permissaoId } = await s.prisma.permissao.findFirst({ where: { cliente_id: s.cliente_id, user_email: vis.credenciais.login } });
      certo(await daApi('PATCH', `/permissoes/${permissaoId}`, { modulos_permitidos: ['mak-studio'], permissoes_telas: [{ modulo_id: 'mak-studio', tela_id: `studio:${id}`, visualizar: true }] }), 'a permissão');
      const v = await abrir('vis', await e2e.login(vis.credenciais));
      atores.push(v);
      await v.page.goto(`${e2e.WEB}/modulocriado?m=${id}`);
      await v.visivel(v.page.getByText(m.marca)).waitFor();
      await v.shot('lista');
      if (m.escondido) e2e.igual(await v.page.getByText(m.escondido).count(), 0, 'valores na lista de quem não pode ver valores');
      e2e.igual(await v.page.getByRole('button', { name: m.novo }).filter({ visible: true }).count(), 0, 'botão de lançar para quem só vê');
      await v.abrirLinha(m.marca);
      await v.page.getByTestId('uso-registro').waitFor();
      await v.shot('registro');
      if (m.escondido) e2e.igual(await v.page.getByText(m.escondido).count(), 0, 'valores no registro de quem não pode ver valores');
      e2e.igual(await v.page.getByRole('button', { name: 'Editar', exact: true }).filter({ visible: true }).count(), 0, 'botão de editar para quem só vê');
      const token = await e2e.login(vis.credenciais);
      const r = await e2e.apiDo(token)('POST', '/studio/registros', { operation_id: op(), acao: 'criar', modulo_id: id, versao_definicao: 1, empresa_id: s.empresa.id, ambiente: 'real', registro_id: randomUUID(), valores: {} });
      e2e.igual(r.status, 403, 'o servidor recusa o lançamento de quem só vê');
      const studio = await e2e.apiDo(token)('GET', '/studio/definicoes');
      e2e.igual(studio.status, 403, 'quem só vê o módulo não abre o MAK Studio');
    });
  };

  const automacoes = async () => {
    const lista = (nome) => page.getByRole('combobox', { name: nome });
    const escreverNo = async (loc, valor) => { const el = visivel(loc); await el.scrollIntoViewIfNeeded().catch(() => {}); await el.fill(valor); await el.blur(); };
    /** Mais uma condição: o campo, a comparação e o valor. */
    const condicao = async (campo, comparacao, valor) => {
      await tocar(page.getByTestId('automacao-condicao-mais').or(page.getByTestId('relatorio-condicao-mais')));
      const lugar = movel ? page.getByRole('dialog', { name: 'Condição' }) : page.getByTestId('automacao-condicao').or(page.getByTestId('relatorio-condicao')).last();
      await a.escolherEm(lugar.getByRole('combobox', { name: 'Campo' }), campo);
      // "é" já vem escolhido.
      if (comparacao !== 'é') await a.escolherEm(lugar.getByRole('combobox', { name: 'Comparação' }), comparacao);
      const doValor = lugar.getByRole('combobox', { name: 'Valor' });
      if (await doValor.count()) await a.escolherEm(doValor, valor); else await escreverNo(lugar.getByRole('textbox', { name: /^Valor/ }), valor);
      if (movel) await tocar(lugar.getByRole('button', { name: 'Pronto' }));
    };
    const comecar = async (nome) => {
      await ir('/makstudio?parte=automacoes');
      await tocar(page.getByRole('button', { name: 'Criar do zero' }));
      await page.getByTestId('automacao-detalhe').waitFor();
      await escreverNo(page.getByTestId('automacao-nome'), nome);
    };
    const publicarELigar = async (nome) => {
      await a.dizer(`montada-${nome}`);
      await a.shot(nome);
      await tocar(page.getByTestId('automacao-simular'));
      await visivel(page.getByTestId('automacao-simulacao')).waitFor();
      await a.shot(`${nome}-simulada`);
      await tocar(page.getByTestId('automacao-publicar'));
      await page.locator('[data-testid="automacao-ligar"][aria-checked="true"]').waitFor();
      await a.shot(`${nome}-ligada`);
    };
    let feitas = 0;
    /** Um exemplo que não sai não esconde os outros. */
    const exemplo = async (nome, fn) => { try { await passo(nome, fn); feitas += 1; } catch (e) { console.error(String(e?.message ?? e).slice(0, 300)); } };

    await exemplo('diesel abaixo de 200 litros', async () => {
      await comecar('Diesel abaixo de 200 litros');
      await a.escolherEm(lista('Olhar'), 'Saldo do estoque por lote');
      await tocar(page.getByRole('switch', { name: 'Juntar e somar' }));
      // O aviso fala do saldo, e não de quantos lotes há.
      await a.escolherEm(lista('Conta').first(), 'Tirar esta conta');
      await a.dizer('juntar');
      await condicao('Produto', 'é', 'DIESEL S10');
      await condicao(/Saldo/, 'menor que', '200');
      await publicarELigar('diesel');
    });
    await exemplo('revisão a cada 250 horas', async () => {
      await comecar('Revisão a cada 250 horas');
      await a.escolherEm(lista('Olhar'), 'Manutenções preventivas programadas');
      await condicao('Situação', 'é', /Vencid/i);
      await publicarELigar('revisao');
    });
    await exemplo('preço 15% maior', async () => {
      await ir('/makstudio?parte=relatorios&ver=indicadores');
      await a.mais(/^Novo$/);
      await page.getByTestId('relatorio-detalhe').waitFor();
      await a.escolherEm(lista('Olhar'), 'Movimentos do estoque');
      await escreverNo(page.getByTestId('relatorio-nome'), 'Preço do diesel');
      await a.dizer('preco-1');
      await condicao('Entrada ou saída', 'é', 'Entrada');
      await condicao('Produto', 'é', 'DIESEL S10');
      if (movel) await a.escolherEm(lista(/^Uma linha para cada/), 'Unidade');
      else { await tocar(page.getByTestId('relatorio-mais-grupo')); await visivel(page.getByRole('menuitem', { name: 'Unidade' }).or(page.getByRole('menuitemradio', { name: 'Unidade' }))).click(); }
      await a.dizer('preco-2');
      await tocar(page.getByTestId('relatorio-mais-coluna'));
      await a.dizer('preco-3');
      await visivel(page.getByRole('menuitem', { name: /Conta própria/ }).or(page.getByRole('menuitemradio', { name: /Conta própria/ }))).click();
      const janela = page.getByTestId('relatorio-janela-conta');
      await a.escolherEm(janela.getByRole('combobox', { name: 'Pegar' }), /^Valor/);
      await a.escolherEm(janela.getByRole('combobox', { name: 'Conta' }), /[Dd]ividi/);
      await a.escolherEm(janela.getByRole('combobox', { name: 'Com' }), /^Quantidade/);
      await escreverNo(janela.getByRole('textbox', { name: /^Título/ }), 'Preço por litro');
      await a.shot('preco-conta');
      await tocar(page.getByTestId('relatorio-conta-pronta'));
      await a.escolherEm(lista('O total de'), 'Preço por litro');
      await a.shot('preco-indicador');
      await tocar(page.getByTestId('relatorio-publicar'));
      await tocar(page.getByTestId('relatorio-confirmar-publicar'));
      await e2e.esperarBanco(async () => certo(await daApi('GET', `/plataforma/indicadores?empresa_id=${s.empresa.id}`), 'indicadores').indicadores.some((i) => i.nome === 'Preço do diesel'), 'o indicador Preço do diesel');
      await comecar('Diesel 15% mais caro');
      await a.escolherEm(lista('Olhar'), 'Preço do diesel');
      await condicao('Variação (%)', 'maior que', '15');
      await publicarELigar('preco');
    });
    await exemplo('nada aconteceu: nenhum aviso', async () => {
      const r = await passada();
      e2e.igual(r.avisos, 0, 'avisos antes de acontecer');
    });
    await exemplo('aconteceu: cada uma avisa, uma vez só', async () => {
      await comprarPelaP3(s, daApi, { produto_id: s.diesel.id, local_id: s.local.id, unidade: 'L', quantidade: '50.0000', custo: '6.0000', dia: s.hoje, documento: 'NF-DIESEL-2' });
      certo(await daApi('POST', '/patrimonio-abastecimentos', { empresa_id: s.empresa.id, operation_id: op(), bem_id: s.trator.id, tanque_id: s.trator.tanques[0].id, produto_id: s.diesel.id, local_estoque_id: s.local.id, data_operacional: s.hoje, quantidade: '380', medidor_leitura: '1260', tanque_cheio: true, observacao: null, referencia_externa: null }), 'o abastecimento');
      e2e.igual((await passada()).avisos, 3, 'avisos depois de acontecer');
      e2e.igual((await passada()).avisos, 0, 'avisos repetidos na passada seguinte');
      await ir('/makstudio?parte=automacoes');
      await visivel(page.getByTestId('automacao-avisos-novos')).waitFor();
      await a.shot('avisos-na-lista');
      await tocar(page.getByRole('button', { name: 'Ver avisos' }));
      await visivel(page.getByTestId('automacao-aviso')).waitFor();
      e2e.igual(await page.getByTestId('automacao-aviso').count(), 3, 'avisos na tela');
      await a.shot('avisos');
    });
    e2e.exigir(feitas === 5, `${feitas} de 5 partes das automações`);
  };

  try {
    await (ATO === 'automacoes' ? automacoes() : modulo(MODULOS[ATO]));
  } catch (erro) {
    console.error(`parou: ${String(erro?.stack ?? erro).slice(0, 1200)}`);
  } finally {
    // Sem internet, as chamadas nem chegam ao servidor; o aplicativo que não mudou é recusado e a tela segue. O resto é divergência.
    e2e.fecharLargura(rotulo, registro, [(r) => r.status === 400 && r.metodo === 'POST' && /\/studio\/definicoes\/[^/]+\/publicar$/.test(r.caminho) && r.texto.includes('nada mudou')]);
    for (const at of atores) await at.fechar();
    await browser.close().catch(() => {});
    await s.prisma.$disconnect();
  }
};

let codigo = 1;
try {
  await executar();
  codigo = e2e.concluir(`${rotulo}: do começo ao fim, com servidor, banco e tela de verdade.`);
} catch (erro) {
  console.error(erro);
} finally {
  await e2e.encerrarProcessos();
}
process.exit(codigo);
