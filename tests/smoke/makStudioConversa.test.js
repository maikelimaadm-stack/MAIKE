/** D-PROD-742 — modelos prontos e a conversa simulada do MAK Studio: regras puras, sem IA, sem rede. */
import { describe, expect, it } from 'vitest';
import * as S from '../../compartilhado/makStudio/index.js';
import { CATALOGO_DO_MAIKE as catalogo } from '../../compartilhado/makStudio/hospedeiro/maike.js';
import { MODELOS_DO_MAIKE as modelos } from '../../compartilhado/makStudio/hospedeiro/modelos/index.js';
import { criarConversaSimulada } from '../../compartilhado/makStudio/simulado/index.js';

const nova = (o = {}) => criarConversaSimulada({ hoje: '2026-12-22', modelos, catalogo, podeAbrir: () => true, ...o });
const falar = (c, falas, mesa = c.mesa()) => falas.reduce((a, f) => { const r = c.dizer(a.mesa, f); return { mesa: r.mesa, respostas: [...a.respostas, r.resposta] }; }, { mesa, respostas: [] });
const modulo = (x) => x.mesa.pecas.find((p) => p.documento.tipo === 'modulo').documento;
const campo = (x, rotulo) => modulo(x).campos.find((c) => c.rotulo === rotulo);
const rotulos = (x) => S.camposVivos(modulo(x)).map((c) => c.rotulo);

describe('o lugar do campo no formulário', () => {
  const secoes = (x) => modulo(x).telas.formulario.secoes.map((s) => [s.id, s.grupos.map((g) => g.join('+'))]);
  it('entra na seção que está aberta, ou na primeira; "depois de" segue o vizinho, e ele não aparece em duas', () => {
    const c = nova();
    const criada = c.dizer(c.mesa(), 'Crie um aplicativo offline de saída de madeira').mesa;
    const na = (frase, o) => c.dizer(criada, frase, o);
    expect(secoes(na('Adicione um campo de comprador'))[0]).toEqual(['s_carga', ['c_numero+c_data', 'c_especie+c_qual', 'c_quantidade+c_destino', 'c_comprador']]);
    expect(secoes(na('Adicione um campo de comprador', { secao: 's_registro' }))[3][1]).toEqual(['c_foto', 'c_posicao', 'c_obs+c_comprador']);
    expect(secoes(na('Adicione um campo de comprador', { secao: 'nao_existe' }))[0][1]).toContain('c_comprador');
    const movido = na('Coloque o destino depois do veículo');
    expect(secoes(movido).slice(0, 2)).toEqual([['s_carga', ['c_numero+c_data', 'c_especie+c_qual', 'c_quantidade']], ['s_transporte', ['c_motorista+c_responsavel', 'c_veiculo', 'c_destino+c_placa']]]);
  });
  it('seção que não existe é recusada, e módulo sem seções continua igual', () => {
    const def = S.pecasDoModelo(modelos[0])[0].documento;
    const pede = (d, secao) => S.CONSTRUTOR_DO_MODULO.aplicar(d, [{ op: 'adicionar_campo', campo: { tipo: 'texto_curto', rotulo: 'X' }, secao }], { publicados: [] });
    expect(pede(def, 's_nada').ok).toBe(false);
    expect(pede(S.CONSTRUTOR_DO_MODULO.vazia('A'), undefined).definicao.telas).toBeUndefined();
  });
});

describe('modelos prontos', () => {
  it('todos servem no MAIKE sem nenhum problema, e somem onde falta um cadastro que eles citam', () => {
    for (const m of modelos) expect([m.id, S.problemasDoModelo(m, { catalogo })]).toEqual([m.id, []]);
    expect(S.modelosQueServem(modelos, { catalogo }).map((m) => [m.nome, m.tem.map((t) => t.tipo)])).toEqual(['Saída de madeira', 'Checklist de máquinas', 'Romaneio de carga', 'Ordem de serviço', 'Frete', 'Compra de insumo', 'Visita técnica', 'Ocorrência', 'Controle de pragas', 'Controle de chuva', 'Folga e hora extra', 'Desconto de funcionário'].map((nome) => [nome, ['modulo', 'aplicativo']]));
    expect(S.modelosQueServem(modelos)).toEqual([]);
  });
  it('usar um modelo é copiar: mudar a cópia não mexe nele', () => {
    const [a] = S.pecasDoModelo(modelos[0], { nome: 'Cargas' });
    a.documento.campos.pop();
    expect(modelos[0].pecas[0].documento).toMatchObject({ nome: 'Saída de madeira' });
    expect(modelos[0].pecas[0].documento.campos.length).toBe(a.documento.campos.length + 1);
    expect(() => { modelos[0].pecas[0].documento.nome = 'x'; }).toThrow();
  });
  it('nenhum código conhece os modelos: só a lista deles e os testes', async () => {
    const { execFileSync } = await import('node:child_process');
    const quem = execFileSync('git', ['grep', '-lE', 'saidaDeMadeira|checklistDeMaquinas|saida-de-madeira|checklist-de-maquinas|SAIDA_DE_MADEIRA', '--', 'src', 'backend/src', 'compartilhado'], { encoding: 'utf8' }).trim().split('\n').filter((f) => !f.startsWith('compartilhado/makStudio/hospedeiro/modelos/'));
    expect(quem.filter(Boolean)).toEqual([]);
  });
});

describe('conversa simulada', () => {
  it('as frases do pedido, uma a uma: cada uma muda só o que pediu', () => {
    const c = nova();
    let x = falar(c, ['Crie um módulo de saída de madeira.']);
    expect(x.respostas[0]).toMatchObject({ simulado: true, modelo: 'saida-de-madeira' });
    const passo = (fala) => { const antes = modulo(x); x = falar(c, [fala], x.mesa); expect([fala, x.respostas[0].perguntas, x.respostas[0].nao_da]).toEqual([fala, [], []]); return S.CICLO_DO_STUDIO.comparar(antes, modulo(x)).map((m) => m.codigo).filter((k, _i, todos) => k !== 'telas' || todos.length === 1); };
    expect(passo('Adicione um campo de comprador.')).toEqual(['novo']);
    expect(passo('Coloque o motorista antes da data.')).toEqual(['ordem']);
    expect(rotulos(x).slice(0, 3)).toEqual(['Número', 'Motorista', 'Data']);
    expect(passo('Coloque uma fotografia obrigatória.')).toEqual(['novo']);
    expect(passo('Retire esse campo.')).toEqual(['removido']);
    expect(passo('O comprador precisa ser obrigatório.')).toEqual(['obrigatorio']);
    expect(passo('Quando o lançamento ultrapassar 20 mil, solicite aprovação do gerente.')).toEqual(['fluxo']);
    expect(modulo(x).fluxo).toEqual({ confirmacao: true, aprovacao: { quando: { campo: 'c_total', op: 'maior', valor: '20000' } } });
    expect(passo('Adicione uma fórmula de valor por metro cúbico.')).toEqual(['novo']);
    // A conta sobre um valor restrito nasce restrita.
    expect(campo(x, 'Valor por metro cúbico')).toMatchObject({ grupo_acesso: 'g_valores', formula: { op: 'dividir', args: [{ campo: 'c_total' }, { campo: 'c_quantidade' }] } });
    expect(passo('Desative a integração financeira.')).toEqual(['integracoes']);
    expect(passo('Quero visualizar isso em cartões.')).toEqual(['telas']);
    expect(passo('Permita trabalhar offline.')).toEqual([]);
    expect(passo('Adicione confirmação do gerente.')).toEqual(['fluxo']);
    expect(passo('Adicione a opção Mogno na espécie')).toEqual(['alterado']);
    expect(passo('Renomeie Destino para Cliente final')).toEqual(['alterado']);
    expect(campo(x, 'Cliente final').id).toBe('c_destino');
    expect(x.respostas[0].proposta.pecas.flatMap((p) => p.falta_para_publicar)).toEqual([]);
    expect(x.respostas[0].proposta.pecas[0].previa).toEqual(expect.arrayContaining([{ rotulo: 'Valor por metro cúbico', valor: '10' }]));
  });

  it('cria um aplicativo do zero, pergunta só o que falta e usa os cadastros que já existem', () => {
    const c = nova();
    let x = falar(c, ['Crie um aplicativo offline de entrega de ferramentas com data, responsável, máquina, quantidade, estado (boa, gasta), turno e foto obrigatória']);
    expect(x.respostas[0].perguntas).toEqual(['Quais são as opções de "Turno"?']);
    expect(x.respostas[0].proposta.pecas[0].falta_para_publicar).toHaveLength(1);
    x = falar(c, ['manhã, tarde e noite', 'Adicione os campos preço unitário e fazenda', 'valor total = quantidade x preço unitário', 'Peça aprovação acima de 1,5 mil', 'Gere uma despesa'], x.mesa);
    expect(x.respostas[1].nao_da[0]).toMatch(/já é da fazenda/);
    expect(modulo(x)).toMatchObject({ nome: 'Entrega de ferramentas', fluxo: { confirmacao: true, aprovacao: { quando: { valor: '1500' } } }, integracoes: [{ tipo: 'financeiro.despesa', liga: { valor: { campo: 'c_valor_total' }, data: { campo: 'c_data' } } }] });
    expect(campo(x, 'Máquina')).toMatchObject({ tipo: 'vinculo', alvo: 'bem_patrimonial' });
    expect(campo(x, 'Turno').opcoes.map((o) => o.rotulo)).toEqual(['Manhã', 'Tarde', 'Noite']);
    const p = x.respostas.at(-1).proposta;
    expect(p).toMatchObject({ efeitos_simulados: ['Gerar despesa no Financeiro'], permissoes: ['Usuário do sistema', 'Máquina, veículo ou implemento'] });
    expect(p.pecas.map((y) => [y.tipo, y.falta_para_publicar])).toEqual([['modulo', []], ['aplicativo', []]]);
    expect(x.mesa.pecas[1].documento).toMatchObject({ funcionamento: 'offline', itens: [{ modulo: 'modelo:principal' }] });
  });

  it('tudo numa frase só: o modelo pelo nome, o campo a mais e a aprovação, que não vira campo', () => {
    let x = falar(nova(), ['Crie um aplicativo offline de saída de madeira com motorista, comprador e aprovação acima de 20 mil reais']);
    expect(x.respostas[0]).toMatchObject({ modelo: 'saida-de-madeira', perguntas: [], nao_da: [] });
    expect(campo(x, 'Comprador')).toMatchObject({ tipo: 'vinculo', alvo: 'parceiro' });
    expect(rotulos(x).filter((r) => r === 'Motorista' || /aprova/i.test(r))).toEqual(['Motorista']);
    expect(modulo(x).fluxo.aprovacao).toEqual({ quando: { campo: 'c_total', op: 'maior', valor: '20000' } });
    // Sem modelo, o limite precisa de um valor em dinheiro: pergunta, e não cria um campo com esse nome.
    x = falar(nova(), ['Crie um módulo de visitas com nome e aprovação acima de 5 mil']);
    expect(rotulos(x)).toEqual(['Nome']);
    expect(x.respostas[0].perguntas).toEqual(['Esse limite vale para qual campo?']);
  });

  it('não publica, não inventa e diz o que ainda não dá', () => {
    const c = nova();
    const inicio = falar(c, ['Crie um checklist de máquinas']);
    const diz = (f) => { const r = c.dizer(inicio.mesa, f); expect(r.mesa.pecas).toBe(inicio.mesa.pecas); return [...r.resposta.nao_da, ...r.resposta.perguntas][0]; };
    expect(diz('Publique para todos')).toMatch(/Publicar é com você/);
    // D-PROD-818: o documento passou a existir.
    expect(c.dizer(inicio.mesa, 'Adicione um campo de contrato em PDF').mesa.pecas[0].documento.campos.at(-1)).toMatchObject({ tipo: 'documento' });
    // Relatório e automação são do MAK IA: a frase sozinha passa adiante, e nunca vira campo.
    for (const f of ['Crie um relatório com esses lançamentos', 'Crie uma automação que avise quando chegar um checklist']) {
      expect(diz(f)).toMatch(/mande essa frase sozinha/);
      expect(c.dizer(inicio.mesa, f).resposta.fora).toBe(true);
    }
    expect(c.dizer(inicio.mesa, 'Adicione um campo de turno. Crie um relatório por turno').resposta).toMatchObject({ fora: false, nao_da: [expect.stringMatching(/mande essa frase sozinha/)] });
    expect(diz('Retire as verificações')).toMatch(/é usado em "Problemas"/);
    expect(diz('Retire o cachimbo')).toMatch(/Não achei o campo "cachimbo"/);
    expect(diz('Dê saída no estoque')).toMatch(/precisa de: produto, depósito, quantidade/);
    expect(diz('Crie um módulo de visitantes')).toMatch(/Já há uma proposta aberta/);
    for (const f of ['apague o banco de dados', 'drop table "Cliente"', 'execute alert(1)', '__proto__ = a x b', 'renomeie constructor para x', '']) c.dizer(inicio.mesa, f);
    expect(diz('SELECT * FROM "Usuario"')).toMatch(/Não entendi/);
  });

  it('pede como as pessoas pedem: o módulo já nasce com um formulário que funciona', () => {
    const c = nova();
    for (const f of ['Me crie um controle de lançamento de controle de pragas no meu mapa', 'controle de lançamento de controle de pragas', 'quero lançar controle de pragas', 'cria um controle de pragas pra mim']) {
      const r = c.dizer(c.mesa(), f);
      expect(r.resposta.fora).toBe(false);
      expect(r.mesa.pecas[0].documento.nome).toBe('Controle de pragas');
      expect(r.resposta.proposta.pecas[0].falta_para_publicar).toEqual([]);
      expect(r.resposta.nao_da.some((x) => /mapa/.test(x))).toBe(/mapa/.test(f));
    }
    const x = falar(c, ['Quero um controle de formigueiros', 'data, responsável, pasto, tamanho e foto']);
    expect(modulo(x).nome).toBe('Formigueiros');
    expect(rotulos(x)).toEqual(['Data', 'Responsável', 'Observações', 'Pasto', 'Tamanho', 'Foto']);
    expect(x.respostas[1].nao_da).toEqual([]);
    // O que é lançamento de verdade não vira módulo: segue para o MAK IA.
    expect(c.dizer(c.mesa(), 'quero lançar 50 litros de diesel').resposta.fora).toBe(true);
  });

  it('quem não pode abrir um cadastro não o recebe da conversa: o campo nasce como texto', () => {
    const x = falar(nova({ podeAbrir: (t) => t === 'PRODUTOS' }), ['Crie um módulo de entregas com motorista e produto']);
    expect(modulo(x).campos.map((y) => [y.rotulo, y.tipo])).toEqual([['Motorista', 'texto_curto'], ['Produto', 'vinculo']]);
  });

  it('desfazer volta uma fala por vez; pedido recusado não conta como mudança', () => {
    const c = nova();
    let x = falar(c, ['Quero um controle de visitantes', 'nome, documento e hora de entrada', 'Adicione um campo de placa', 'Publique', 'desfaça']);
    expect(rotulos(x)).toEqual(['Data', 'Responsável', 'Observações', 'Nome', 'Documento', 'Hora de entrada']);
    x = falar(c, ['desfazer', 'desfazer'], x.mesa);
    expect(rotulos(x)).toEqual(['Data', 'Responsável', 'Observações']);
    expect(x.respostas[1].nao_da).toEqual(['Não há o que desfazer.']);
  });

  it('trocar uma conta troca também o que ela mede: volume com a unidade, dinheiro ou nada', () => {
    const c = nova();
    let x = falar(c, ['Crie um módulo de saída de madeira.']);
    const conta = (fala, nome = 'Valor total') => { x = falar(c, [fala], x.mesa); const { grandeza, unidade } = campo(x, nome) ?? {}; return [grandeza, unidade]; };
    expect(conta('Valor total = quantidade mais quantidade')).toEqual(['volume', 'm³']);
    expect(conta('Valor total = quantidade vezes valor por m³')).toEqual(['dinheiro', undefined]);
    expect(conta('Dobro = quantidade mais quantidade', 'Dobro')).toEqual(['volume', 'm³']);
    expect(conta('Dobro = quantidade dividido por quantidade', 'Dobro')).toEqual([undefined, undefined]);
    expect(conta('Estranho = quantidade mais valor por m³', 'Estranho')).toEqual([undefined, undefined]);
    expect(x.respostas[0].nao_da[0]).toMatch(/medem coisas diferentes/);
  });

  it('mudar o que já foi publicado manda só as alterações, e campo com registro se aposenta', () => {
    const c = nova();
    const documento = structuredClone(modelos[0].pecas[0].documento);
    const mesa = c.abrir([{ chave: 'saidas', id: 'mod1', versao: 4, documento, publicados: documento.campos.map((y) => y.id) }]);
    const x = falar(c, ['Retire as observações. Avise quando a quantidade passar de 40,5'], mesa);
    expect(x.respostas[0].proposta.pecas[0].mudancas).toEqual(expect.arrayContaining([{ nivel: 'atencao', mensagem: 'Observações deixa de aparecer; os valores antigos continuam guardados' }, { nivel: 'atencao', mensagem: 'muda as regras' }]));
    expect(c.paraGuardar(x.mesa)).toMatchObject([{ id: 'mod1', versao: 4, alteracoes: [{ op: 'remover_campo', campo: 'c_obs' }, { op: 'definir_regra', item: { quando: { campo: 'c_quantidade', op: 'maior', valor: '40.5' } } }] }]);
    expect(modulo(x).campos.find((y) => y.id === 'c_obs').aposentado).toBe(true);
    expect(c.paraGuardar(mesa)).toEqual([]);
  });

  it('a mudança feita na tela usa o mesmo caminho: entra na mesma proposta, pode ser desfeita e o que não dá volta com o motivo', () => {
    const c = nova();
    const criada = c.dizer(c.mesa(), 'Crie um aplicativo de saída de madeira').mesa;
    const x = c.mudar(criada, 'modulo', [{ op: 'alterar_campo', campo: 'c_destino', dados: { rotulo: 'Serraria' } }]);
    expect(x.problemas).toEqual([]);
    expect(campo(x, 'Serraria').id).toBe('c_destino');
    expect(modulo({ mesa: c.dizer(x.mesa, 'desfaça').mesa })).toEqual(modulo({ mesa: criada }));
    const ruim = c.mudar(criada, 'modulo', [{ op: 'alterar_campo', campo: 'c_nada', dados: { rotulo: 'X' } }]);
    expect([ruim.mesa, ruim.problemas.length]).toEqual([criada, 1]);
    const so = c.dizer(c.mesa(), 'Crie um módulo de visitas com nome').mesa;
    expect(c.mudar(so, 'aplicativo', [{ op: 'definir_dados', dados: { nome: 'X' } }]).problemas[0].mensagem).toBe('aqui só há o módulo');
  });

  it('começa em branco ou de um modelo, e o módulo já gravado ganha o aplicativo dele sem mudar', () => {
    const c = nova();
    expect(c.paraGuardar(c.doModelo(modelos[1])).map((p) => p.documento.tipo)).toEqual(['modulo', 'aplicativo']);
    const branco = c.comAplicativo(c.emBranco('Visitas'));
    expect(branco.pecas.map((p) => [p.documento.tipo, p.documento.nome, p.documento.itens?.[0].modulo])).toEqual([['modulo', 'Visitas', undefined], ['aplicativo', 'Visitas', 'modelo:principal']]);
    const gravado = c.abrir([{ chave: 'modulo', id: 'mod1', versao: 4, documento: structuredClone(modelos[0].pecas[0].documento) }]);
    const mesa = c.comAplicativo(gravado);
    expect(c.paraGuardar(mesa)).toMatchObject([{ chave: 'aplicativo', documento: { nome: 'Saída de madeira', itens: [{ modulo: 'mod1' }] } }]);
    expect(c.comAplicativo(mesa)).toBe(mesa);
  });

  it('diz quando a frase não é sobre montar módulo, para o assistente de sempre responder', () => {
    const c = nova();
    const criada = c.dizer(c.mesa(), 'Crie um aplicativo de saída de madeira').mesa;
    const fora = (mesa, frase) => c.dizer(mesa, frase).resposta.fora;
    expect([c.mesa(), criada].map((m) => fora(m, 'Quantas cabeças tenho hoje?'))).toEqual([true, true]);
    expect(['Lança 50 kg de ureia no galpão', 'Adicione um campo de comprador', 'Publique', 'Retire o campo que não existe', 'desfaça'].map((f) => fora(criada, f))).toEqual([true, false, false, false, false]);
    expect(fora(c.mesa(), 'Crie um módulo de visitas')).toBe(false);
  });
});
