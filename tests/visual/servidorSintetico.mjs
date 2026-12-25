/**
 * Servidor sintético das imagens de referência (D-PROD-690).
 *
 * Responde às rotas que as telas leem com dados fixos de uma fazenda inventada. Nada aqui fala com banco ou API
 * real, e nada muda com o dia: as datas partem de `AGORA`, a mesma hora que o navegador do teste enxerga.
 * Estoque e Financeiro vêm dos servidores falsos que os testes já usam (`tests/smoke/fixtures`), sem cópia.
 */
import { criarEstadoAbastecimentos, rotearAbastecimentos, semearAbastecimento } from '../smoke/fixtures/abastecimentosFakeCore.js';
import { rotearEstoque } from '../smoke/fixtures/estoqueConsultaFake.js';
import { itensDaLixeira, rotearLixeira } from '../smoke/fixtures/lixeiraFake.js';
import { aplicarNaAutomacao, automacaoVazia } from '../../compartilhado/plataforma/automacoes/index.js';
import { criarServidorDoImportador } from '../apoio/servidorDoImportador.js';
import { aplicarNoPainel, painelVazio } from '../../compartilhado/plataforma/paineis/index.js';
import { aplicarNoRelatorio, relatorioVazio } from '../../compartilhado/plataforma/relatorios/index.js';
import { FONTE_DO_MODULO, LANCAR_CONFERENCIA } from '../apoio/moduloComoFonte.js';
import { criarServidorDasAutomacoes } from '../apoio/servidorDasAutomacoes.js';
import { criarServidorDosRelatorios } from '../apoio/servidorDosRelatorios.js';
import { criarServidorDoStudio } from '../apoio/servidorDoStudio.js';
import { criarEstadoLancamentos, rotearLancamentos, semearDocumento } from '../smoke/fixtures/lancamentosFakeCore.js';

/** A hora parada do teste: segunda-feira, 16/11/2026, 10h em Brasília. */
export const AGORA = '2026-11-16T13:00:00.000Z';
const HOJE = '2026-11-16';
const EMPRESA = 'emp-1';
const CLIENTE = 'cli-1';

const comum = { empresa_id: EMPRESA, cliente_id: CLIENTE, ativo: true, excluido: false, created_date: '2026-08-10T12:00:00.000Z', updated_date: '2026-11-10T12:00:00.000Z' };

export const EMPRESAS = [{ id: EMPRESA, numero_empresa: 1, nome: 'FAZENDA DEMONSTRAÇÃO', apelido: 'DEMONSTRAÇÃO', ativo: true, fuso_horario: 'America/Sao_Paulo' }];

const base = { lat: -15.0067, lng: -59.9533 };
const ret = (dLat, dLng, w, h) => [
  [base.lat + dLat, base.lng + dLng], [base.lat + dLat, base.lng + dLng + w],
  [base.lat + dLat - h, base.lng + dLng + w], [base.lat + dLat - h, base.lng + dLng],
];
const area = (id, nome, numero, hectares, status, capacidade, coords, cor) => ({
  ...comum, id, nome, numero_area: numero, tamanho_hectares: hectares, status_ocupacao: status, capacidade_maxima: capacidade, coordenadas: { coords, cor },
});
export const AREAS = [
  area('a1', 'PASTO SEDE', 1, 18.4, 'Médio', 40, ret(0.002, -0.004, 0.004, 0.003), '#0d67ad'),
  area('a2', 'PASTO NORTE', 2, 9.1, 'Alto', 18, ret(0.002, 0.0003, 0.003, 0.003), '#92ca25'),
  area('a3', 'PASTO DO AÇUDE', 3, 12.7, 'Disponível', 25, ret(-0.0015, -0.004, 0.0035, 0.0025), '#efcb19'),
];

const grupo = (id, areaId, cabecas, categoria, peso, sexo) => ({
  id, posicao_id: id, empresa_id: EMPRESA, status: 'Ativo', area_atual_id: areaId, area_atual_nome: AREAS.find((a) => a.id === areaId)?.nome, quantidade_cabecas: cabecas, categoria, categoria_manejo_nome: categoria, sexo, peso_medio_kg: peso,
  projecao_peso: { disponivel: true, peso_kg: peso, peso_objetivo_kg: 540, data_prevista_objetivo: '2027-05-10', gmd_hoje_kg: 0.62 },
});
export const GRUPOS = [
  grupo('g1', 'a1', 42, 'Boi gordo', 462, 'Macho'),
  grupo('g2', 'a2', 28, 'Vaca parida', 438, 'Fêmea'),
  grupo('g3', 'a2', 11, 'Bezerro mamando', 118, 'Macho'),
];

const lote = (id, numero, nome, cabecas, categoria, sexo, peso, areaNome, data, extra = {}) => ({
  ...comum, id, numero_entrada: numero, codigo: String(numero), nome, quantidade_entrada: cabecas, quantidade_inicial: cabecas, quantidade_cabecas: cabecas,
  categoria, categoria_manejo_nome: categoria, sexo, peso_medio_kg: peso, peso_medio: peso, area_entrada_nome: areaNome, area_nome: areaNome, setor_nome: 'SEDE',
  data_entrada: data, motivo_entrada: 'Compra', status: 'Ativo', sistema_produtivo: 'Engorda', versao: 1, ...extra,
});
export const LOTES = [
  lote('l1', 1, 'Compra · Boa Vista · 10/08/2026', 42, 'Boi gordo', 'Macho', 462, 'PASTO SEDE', '2026-08-10', { area_atual_id: 'a1', identificador_cor: '#dc2626', identificador_sigla: 'BV', fornecedor_nome: 'AGROPECUÁRIA BOA VISTA' }),
  lote('l2', 2, 'Compra · Santa Rita · 02/09/2026', 28, 'Vaca parida', 'Fêmea', 438, 'PASTO NORTE', '2026-09-02', { area_atual_id: 'a2', identificador_cor: '#0d67ad', identificador_sigla: 'SR' }),
  lote('l3', 3, 'Nascimento · 21/10/2026', 11, 'Bezerro mamando', 'Macho', 118, 'PASTO NORTE', '2026-10-21', { area_atual_id: 'a2', motivo_entrada: 'Nascimento' }),
];

const produto = (id, numero, nome, uso, categoria, marca, unidade, saldo, minimo, extra = {}) => ({
  ...comum, id, numero_produto: String(numero), nome_produto: nome, tipo_uso: uso, codigo_interno: `P${String(numero).padStart(3, '0')}`, categoria, marca,
  unidade_medida: unidade, unidade_principal_estoque: unidade, estoque_atual: saldo, estoque_minimo: minimo, preco_custo: 5.9, preco_venda: 0, versao: 1, ...extra,
});
export const PRODUTOS = [
  produto('p-diesel', 1, 'Diesel S10', 'Combustível', 'Combustíveis', 'Posto', 'L', 4850, 1000),
  produto('p-glifosato', 2, 'Glifosato', 'Defensivo', 'Defensivos', 'Genérico', 'L', 120, 200),
  produto('p-sal', 3, 'Sal mineral', 'Suplemento', 'Suplementos', 'Campo', 'KG', 2400, 500),
  produto('p-ureia', 4, 'Ureia', 'Suplemento', 'Suplementos', 'Campo', 'KG', 0, 300),
  produto('p-vacina', 5, 'Vacina antiga', 'Medicamento', 'Medicamentos', 'Genérico', 'UN', 0, 0, { ativo: false }),
];

// O mapa só mostra a tarefa aberta que tem lugar.
const LUGAR_DA_TAREFA = { t1: [0.001, -0.0012], t2: [-0.003, -0.003], t3: [0.001, 0.0018] };
const tarefa = (id, titulo, status, data, hora, prioridade) => ({
  ...comum, id, titulo, status, data_prevista: data, hora_prevista: hora, prioridade, area_id: 'a1', area_nome: 'PASTO SEDE', responsavel_nome: 'DONO', versao: 1,
  coordenadas: { lat: base.lat + LUGAR_DA_TAREFA[id][0], lng: base.lng + LUGAR_DA_TAREFA[id][1] },
});
export const TAREFAS = [
  tarefa('t1', 'Repor sal no cocho da sede', 'Pendente', HOJE, '08:00', 'Alta'),
  tarefa('t2', 'Arrumar cerca do açude', 'Em Andamento', HOJE, '10:30', 'Média'),
  tarefa('t3', 'Limpar bebedouro', 'Pendente', '2026-11-12', '07:00', 'Urgente'),
];

// D-PROD-726: um ponto comum e uma cerca, para o detalhe do ponto e o filtro de setor.
export const PONTOS = [{ ...comum, id: 'pt1', numero_ponto: '1', nome: 'PORTEIRA GRANDE', sigla: 'PG', tipo: 'Porteira', cor: '#0066ff', coordenadas: { lat: base.lat + 0.0014, lng: base.lng - 0.0033 }, observacoes: 'Fica trancada à noite.' }];

const item = (produto_id, nome, unidade, saldo, valor) => ({ produto_id, nome, unidade, saldo, valor });
const RELATORIO_DO_ESTOQUE = {
  total: { valor: '40052.00' },
  categorias: [
    { categoria: 'Combustíveis', valor: '28712.00', produtos: 1, itens: [item('p-diesel', 'Diesel S10', 'L', '4850.0000', '28712.00')] },
    { categoria: 'Suplementos', valor: '7440.00', produtos: 2, itens: [item('p-sal', 'Sal mineral', 'KG', '2400.0000', '7440.00'), item('p-ureia', 'Ureia', 'KG', '0.0000', '0.00')] },
    { categoria: 'Defensivos', valor: '3900.00', produtos: 1, itens: [item('p-glifosato', 'Glifosato', 'L', '120.0000', '3900.00')] },
  ],
};

const CONTAS = [
  { ...comum, id: 'u1', login: 'dono', nome: 'DONO', email: null, papel: 'admin', eh_dono: true, status: 'Ativo' },
  { ...comum, id: 'u2', login: 'vaqueiro', nome: 'JOÃO DO CAMPO', email: null, papel: 'usuario', eh_dono: false, status: 'Ativo' },
];

const SALDOS_DO_REBANHO = { '2026-10-17': 70, '2026-10-22': 81, '2026-10-27': 81, '2026-11-01': 80, '2026-11-06': 80, '2026-11-11': 81, '2026-11-16': 81 };

// D-PROD-771: o que usa o Glifosato (a janela Vínculos).
const movimento = (n, tipo, data, detalhe, quantidade) => ({
  id: `mv${n}`, tipo_registro: 'MovimentacaoEstoque', empresa_id: EMPRESA, titulo: 'Glifosato', numero: String(n), data, detalhe, quantidade, unidade: 'L', local: 'Depósito sede', tipo, situacao: 'Ativa', excluido: false,
});
const compra = (id, numero, data, parceiro, valor, situacao) => ({
  id, tipo_registro: 'OperacaoFinanceira', empresa_id: EMPRESA, titulo: parceiro, numero, data, valor, moeda: 'BRL', situacao, tipo: 'PAGAR', tipo_detalhado: 'COM_PRODUTOS', excluido: false,
});
const VINCULOS_DO_GLIFOSATO = {
  entidade: 'Produto', id: 'p-glifosato', nome: 'Glifosato', rotulo: 'Produto', pode_excluir: false, so_inativa: false, total: 12, total_que_prende: 12, motivos: [{ codigo: 'movimentacoes_estoque', mensagem: null }],
  grupos: [
    {
      chave: 'movimentacoes_estoque', rotulo: 'Movimentações de estoque', tipo_registro: 'MovimentacaoEstoque', total: 8, prende: true, detalhes: true, proximo_cursor: 'c1',
      itens: [
        movimento(15, 'Saída', '2026-11-14', 'Aplicação no pasto', '40'), movimento(14, 'Saída', '2026-11-12', 'Aplicação no pasto', '40'), movimento(12, 'Saída', '2026-11-05', 'Aplicação no pasto', '25.5'),
        movimento(9, 'Saída', '2026-10-28', 'Perda', '5'), movimento(7, 'Entrada', '2026-10-20', 'Agropecuária Boa Vista', '200'),
      ],
    },
    {
      chave: 'lancamentos_financeiros', rotulo: 'Lançamentos financeiros', tipo_registro: 'OperacaoFinanceira', total: 3, prende: true, detalhes: true, proximo_cursor: null,
      itens: [
        compra('of101', '101', '2026-11-08', 'Agropecuária Boa Vista', '1250.00', 'CONFIRMADO'), compra('of96', '96', '2026-10-02', 'Agropecuária Boa Vista', '620.00', 'CONFIRMADO'),
        compra('of88', '88', '2026-09-11', 'Cooperativa Mista', '310.00', 'RASCUNHO'),
      ],
    },
    {
      chave: 'planejamentos', rotulo: 'Planejamentos', tipo_registro: 'ProcessoArea', total: 1, prende: true, detalhes: true, proximo_cursor: null,
      itens: [{ id: 'pl1', tipo_registro: 'ProcessoArea', empresa_id: EMPRESA, titulo: 'Dessecação', detalhe: 'Pasto sede', data: '2027-01-20', situacao: 'ABERTO', excluido: false }],
    },
  ],
};
/** D-PROD-759: o número já ligado, de quem está no piloto do MAK IA pelo WhatsApp. */
export const WHATSAPP_LIGADO = { ligado: true, simulado: false, numero_do_canal: null, vinculos: [{ id: 'z1', canal: 'whatsapp', numero: '•••• 6666', ligado_em: '2026-11-10T12:00:00.000Z', ultimo_uso_em: null, empresa_id: EMPRESA, avisos: 'todos' }] };

const pagina = (items) => ({ items, next_cursor: null, has_more: false, total: items.length, limit: 100 });

/** @type {Record<string, (query: URLSearchParams) => unknown>} */
const LEITURAS = {
  '/auth/contexto': () => ({ cliente_id: CLIENTE, usuario_id: 'u1', login: 'dono', nome: 'DONO', administrador_fazenda: true, papel_tenant: 'admin', eh_dono: true }),
  // D-PROD-729: a Minha conta de quem é o dono (as três guias).
  '/conta/exclusao': () => ({ administrador_fazenda: true, ultimo_administrador: false, organizacao_nome: 'DEMONSTRAÇÃO', dono: { id: 'u1', nome: 'DONO' }, eh_dono: true, usuarios_candidatos: [{ id: 'u2', nome: 'JOÃO DO CAMPO', papel_tenant: 'usuario' }] }),
  '/empresas': () => EMPRESAS,
  '/rebanho/posicoes': () => ({ ativo: true, itens: GRUPOS }),
  '/rebanho/saldos': (q) =>
    q.has('datas')
      ? { totais: String(q.get('datas')).split(',').map((data) => ({ data, total: SALDOS_DO_REBANHO[data] ?? 81 })) }
      : { total: SALDOS_DO_REBANHO[q.get('data') ?? HOJE] ?? 81 },
  '/areas-pastagem': () => AREAS,
  '/pontos-referencia': () => PONTOS,
  '/lotes': () => LOTES,
  '/produtos': () => PRODUTOS,
  '/produtos/page': () => pagina(PRODUTOS),
  '/vinculos/Produto/p-glifosato': () => VINCULOS_DO_GLIFOSATO,
  '/lancamentos-tarefa': () => TAREFAS,
  '/usuarios/page': () => pagina(CONTAS),
  '/usuarios': () => CONTAS,
  // D-PROD-820: a ficha de uma pessoa comum, com as tarefas liberadas para ver e criar.
  '/permissoes': () => [{
    ...comum, id: 'pe-1', user_email: 'vaqueiro', user_nome: 'JOÃO DO CAMPO', is_admin: false, mobile_menu_ids: [], modulos_permitidos: ['mapa', 'gestao-tarefas'],
    permissoes_telas: [{ modulo_id: 'gestao-tarefas', tela_id: 'gt-lancamentos', visualizar: true, novo: true, salvar: false, editar: false, excluir: false, importar: false, exportar: false }],
  }],
  '/estoque/relatorio/estoque-atual': () => RELATORIO_DO_ESTOQUE,
  '/estoque/motivos-entrada': () => ({ items: [{ id: 'mot-compra', nome: 'Compra', natureza: 'ENTRADA', ativo: true, padrao: true }] }),
  // D-PROD-724: a saída que gera a conta a receber.
  '/estoque/motivos-saida': () => ({ items: [{ id: 'ms-venda', nome: 'Venda', ativo: true }] }),
  '/estoque/entradas/opcoes/produtos': () => ({ itens: [{ id: 'pr2', nome: 'Milho moído', codigo: null, unidade_estoque: 'KG', peso_por_saco_kg: null, locais_estoque_ids: ['lo2'] }, { id: 'pr-vacina', nome: 'Vacina aftosa', codigo: null, unidade_estoque: 'UN', peso_por_saco_kg: null, controla_lote: true, controla_validade: true, locais_estoque_ids: ['lo2'] }], has_more: false, next_cursor: null }),
  // D-PROD-820: a contagem de um produto que controla lote; nenhum lote consultado entrou antes neste depósito.
  '/estoque/entradas/opcoes/locais': (q) => (q.get('produto_ids') === 'pr-vacina' ? { itens: [{ id: 'lo2', nome: 'Galpão de insumos' }], has_more: false, next_cursor: null } : []),
  '/estoque/ajustes/saldo': (/** @type {URLSearchParams} */ q) => ({
    produto_id: q.get('produto_id'), local_estoque_id: 'lo2', unidade_estoque: 'UN', saldo: '40.0000', custo_medio: '9.0000', controla_lote: true, controla_validade: true,
    lote: q.get('lote_fabricante') ? { lote_fabricante: q.get('lote_fabricante'), existe: false, custo_unitario: null, data_validade: null } : null,
  }),
};

/** D-PROD-743: os módulos criados no MAK Studio, um de cada situação. */
const semearStudio = async () => {
  const studio = criarServidorDoStudio({ agora: AGORA });
  const modulo = (/** @type {string} */ nome, /** @type {any[]} */ campos, /** @type {Record<string, any>} */ mais = {}) => [{ chave: 'principal', documento: { ...mais, formato: 1, tipo: 'modulo', nome, categoria: 'operacao', titulo: ['c_data'], campos: [{ id: 'c_data', tipo: 'data', rotulo: 'Data', obrigatorio: true, padrao: 'hoje' }, ...campos] } }];
  await studio.semear({ pecas: studio.doModelo('checklist-de-maquinas'), ate: 'todos', versoes: 3, registros: 48, alterado_em: '2026-11-10T12:00:00.000Z' });
  await studio.semear({ pecas: studio.doModelo('saida-de-madeira'), ate: 'teste', alterado_em: '2026-11-16T11:40:00.000Z' });
  await studio.semear({ pecas: modulo('Visitas na fazenda', [{ id: 'c_nome', tipo: 'texto_curto', rotulo: 'Nome', obrigatorio: true }, { id: 'c_motivo', tipo: 'texto_longo', rotulo: 'Motivo' }], { offline: { consultar: false, criar: false, editar: false } }), ate: 'todos', registros: 126, alterado_em: '2026-11-03T12:00:00.000Z' });
  await studio.semear({ pecas: modulo('Controle de chaves', [{ id: 'c_chave', tipo: 'texto_curto', rotulo: 'Chave', obrigatorio: true }]), alterado_em: '2026-11-13T12:00:00.000Z' });
  await studio.semear({ pecas: modulo('Chuva por pluviômetro', [{ id: 'c_mm', tipo: 'decimal', rotulo: 'Chuva', unidade: 'mm', obrigatorio: true }]), ate: 'todos', versoes: 2, registros: 210, alterado_em: '2026-10-27T12:00:00.000Z' });
  return studio;
};

/** D-PROD-737: as automações da imagem aprovada, com dois lançamentos esperando a confirmação. */
const semearAutomacoes = async () => {
  const horario = (/** @type {number} */ hora, /** @type {number[]|undefined} */ dias) => ({ op: 'no_horario', hora, ...(dias ? { dias } : {}) });
  const avisar = (/** @type {string} */ titulo, /** @type {string} */ texto, /** @type {string} */ categoria) => ({ op: 'avisar', aviso: { titulo, texto, categoria } });
  const montar = (/** @type {string} */ nome, /** @type {any[]} */ ...alteracoes) => /** @type {any} */ (aplicarNaAutomacao(automacaoVazia(nome), alteracoes)).definicao;
  const servidor = criarServidorDasAutomacoes({
    agora: AGORA,
    simulacao: {
      agora: { total: 4, exemplos: [], aviso: { titulo: 'Produtos para repor', texto: 'Diesel S10 · Tanque da sede: 420 L → 4.580 L\nMilho moído · Barracão: 1.200 kg → 8.800 kg\nSal mineral · Barracão: 90 kg → 910 kg\nVermífugo · Farmácia: 3 L → 17 L' } },
      historico: { dias: 7, fatos: null, avisos: 2, cortado: false }, avisos: [],
    },
    propostas: [
      { id: 'prop-1', titulo: 'Revisão de Trator TP-02', operacao_nome: 'Manutenção de máquina', vence_em: '2026-11-23T13:00:00.000Z', linhas: [{ rotulo: 'Máquina', valor: 'Trator TP-02' }, { rotulo: 'Data', valor: '16/11/2026' }, { rotulo: 'Descrição', valor: 'Revisão de Trator TP-02' }, { rotulo: 'Tipo', valor: 'PREVENTIVA' }], corrigir: [{ id: 'data', nome: 'Data', especie: 'data', obrigatorio: true, valor: '2026-11-16' }, { id: 'horas_parada', nome: 'Horas parada', especie: 'numero', obrigatorio: true, casas: 4, valor: '3.5' }, { id: 'descricao', nome: 'Descrição', especie: 'texto', obrigatorio: false, valor: 'Revisão de Trator TP-02' }], linhas_fixas: [{ rotulo: 'Máquina', valor: 'Trator TP-02' }, { rotulo: 'Tipo', valor: 'PREVENTIVA' }] },
      { id: 'prop-2', titulo: 'Revisão de Pá carregadeira', operacao_nome: 'Manutenção de máquina', vence_em: '2026-11-23T13:00:00.000Z', linhas: [{ rotulo: 'Máquina', valor: 'Pá carregadeira' }, { rotulo: 'Data', valor: '16/11/2026' }, { rotulo: 'Descrição', valor: 'Revisão de Pá carregadeira' }, { rotulo: 'Tipo', valor: 'PREVENTIVA' }], corrigir: [{ id: 'data', nome: 'Data', especie: 'data', obrigatorio: true, valor: '2026-11-16' }, { id: 'horas_parada', nome: 'Horas parada', especie: 'numero', obrigatorio: true, casas: 4, valor: '3.5' }, { id: 'descricao', nome: 'Descrição', especie: 'texto', obrigatorio: false, valor: 'Revisão de Pá carregadeira' }], linhas_fixas: [{ rotulo: 'Máquina', valor: 'Pá carregadeira' }, { rotulo: 'Tipo', valor: 'PREVENTIVA' }] },
    ],
    decididas: [
      { id: 'dec-1', titulo: 'Revisão de Caminhão 01', operacao_nome: 'Manutenção de máquina', situacao: 'CONFIRMADA', decidida_por_nome: 'ANA', decidida_em: '2026-11-13T13:00:00.000Z', vence_em: '2026-11-20T13:00:00.000Z', registro: { tipo: 'studio.mod-1', id: 'reg-1', numero: 128 }, linhas: [{ rotulo: 'Máquina', valor: 'Caminhão 01' }, { rotulo: 'Data', valor: '13/11/2026' }, { rotulo: 'Tipo', valor: 'PREVENTIVA' }] },
      { id: 'dec-2', titulo: 'Revisão de Trator TP-05', operacao_nome: 'Manutenção de máquina', situacao: 'CONFIRMADA', decidida_por_nome: 'DONO', decidida_em: '2026-11-09T13:00:00.000Z', vence_em: '2026-11-16T13:00:00.000Z', registro: null, linhas: [{ rotulo: 'Máquina', valor: 'Trator TP-05' }, { rotulo: 'Data', valor: '09/11/2026' }, { rotulo: 'Tipo', valor: 'PREVENTIVA' }] },
    ],
    avisos: [
      { id: 'av-1', modulo: 'estoque', categoria: 'estoque', prioridade: 'critica', titulo: 'Sal mineral acabando', texto: 'Sal mineral · Barracão: 90 kg → 910 kg', registro_tipo: 'Produto', registro_id: 'p-sal', criado_em: '2026-11-16T10:00:00.000Z' },
      { id: 'av-2', modulo: 'studio', categoria: 'tarefa', titulo: 'Venda de madeira entregue', texto: 'Saída 128 para Serraria Boa Vista: entregue.', registro_tipo: 'studio.mod-1', registro_id: 'reg-1', criado_em: '2026-11-15T19:40:00.000Z' },
      { id: 'av-3', modulo: 'financeiro', categoria: 'financeiro', titulo: 'Contas a vencer', texto: 'Agropecuária Central: R$ 4.820,00\nInsumos do Vale: R$ 1.260,00', criado_em: '2026-11-15T11:00:00.000Z' },
      { id: 'av-4', modulo: 'automacoes', categoria: 'informacao', titulo: 'Conferir a balança', texto: 'Lembrete de toda segunda.', lido_em: AGORA, criado_em: '2026-11-09T11:00:00.000Z' },
    ],
  });
  const ligada = (/** @type {string} */ ultima_em, /** @type {string} */ proxima_em, /** @type {number} */ valendo_agora) => ({ publicada: true, linha: { ativo: true, ultima_em, proxima_em, valendo_agora } });
  await servidor.semear(montar('Produto no ponto de reposição', horario(6), { op: 'olhar_dados', fonte: 'estoque.reposicao' }, { op: 'definir_condicao', condicao: { campo: 'pede_reposicao', op: 'igual', valor: true } }, avisar('Produtos para repor', '{produto} · {local}: {saldo} → {repor}', 'estoque')), ligada('2026-11-16T10:00:00.000Z', '2026-11-17T10:00:00.000Z', 4));
  await servidor.semear(montar('Contas que vencem em 3 dias', horario(7), { op: 'olhar_dados', fonte: 'financeiro.titulos', periodo: { tipo: 'proximos_dias', dias: 3 } }, { op: 'definir_condicao', condicao: { campo: 'direcao', op: 'igual', valor: 'PAGAR' } }, avisar('Contas a vencer', '{parceiro}: {saldo}', 'financeiro')), ligada('2026-11-16T11:00:00.000Z', '2026-11-17T11:00:00.000Z', 2));
  await servidor.semear(montar('Revisão de máquina vencida', horario(7), { op: 'olhar_dados', fonte: 'patrimonio.preventivas' }, { op: 'definir_condicao', condicao: { campo: 'situacao', op: 'igual', valor: 'VENCIDO' } }, { op: 'propor', proposta: { titulo: 'Revisão de {bem}', operacao: 'manutencao.confirmar', corpo: { bem_id: { campo: 'bem_id' }, tipo: 'PREVENTIVA', descricao: { texto: 'Revisão de {bem}' }, data: { hoje: true } } } }), ligada('2026-11-16T11:00:00.000Z', '2026-11-17T11:00:00.000Z', 2));
  await servidor.semear(montar('Abastecimento acima de 300 litros', { op: 'quando_acontecer', fatos: ['abastecimento.confirmado'] }, { op: 'olhar_dados', fonte: 'patrimonio.abastecimentos', so_do_fato: true }, { op: 'definir_condicao', condicao: { campo: 'quantidade', op: 'maior', valor: '300' } }, avisar('Abastecimento grande', '{bem}: {quantidade}', 'maquinas')), { publicada: true, linha: { ativo: false, falhas: 8, ultimo_erro: 'a consulta demorou demais; use um período menor', ultima_em: '2026-11-15T18:40:00.000Z' } });
  await servidor.semear(montar('Mortalidade acima de 1% no mês', horario(7, [1]), { op: 'olhar_indicador', indicador: 'rebanho.mortalidade', periodo: { tipo: 'mes_atual' } }, { op: 'definir_condicao', condicao: { campo: 'valor', op: 'maior', valor: '1' } }, avisar('Mortalidade alta', 'No mês: {valor}', 'pecuaria')));
  await servidor.semear(montar('Conferência das saídas grandes', horario(7), { op: 'olhar_dados', fonte: Object.keys(FONTE_DO_MODULO)[0], periodo: { tipo: 'ontem' } }, { op: 'definir_condicao', condicao: { campo: 'c_quantidade', op: 'maior', valor: '20' } }, {
    op: 'propor', proposta: { titulo: 'Conferir carga de {c_motorista_nome}', operacao: LANCAR_CONFERENCIA, corpo: { c_data: { hoje: true }, c_saida: { campo: 'registro' }, c_pedido: { texto: 'Conferir {c_quantidade} de {c_especie_nome}' }, c_volume: { campo: 'c_quantidade' }, c_tipo: 'o_pesagem' } },
  }));
  return servidor;
};

/** D-PROD-738: os relatórios da imagem aprovada. */
const semearRelatorios = async () => {
  const servidor = criarServidorDosRelatorios({ agora: AGORA, bens: Object.fromEntries(BENS.map((b) => [b.id, b.nome])) });
  const montar = (/** @type {string} */ nome, /** @type {string} */ fonte, /** @type {any} */ periodo, /** @type {string|null} */ comparar, /** @type {any[]} */ ...alteracoes) => /** @type {any} */ (aplicarNoRelatorio(relatorioVazio(nome), [{ op: 'escolher_dados', fonte }, { op: 'definir_periodo', periodo, comparar }, ...alteracoes])).definicao;
  const soma = (/** @type {string} */ campo, /** @type {string} */ nome) => ({ id: `total_${campo}`, nome, conta: 'soma', campo });
  const por = (/** @type {string} */ campo, /** @type {any[]} */ ...colunas) => [{ op: 'agrupar', grupos: [{ campo }] }, { op: 'definir_colunas', colunas }];
  const mes = { tipo: 'mes_ate_hoje' };
  const combustivel = await servidor.semear(montar(
    'Combustível por máquina', 'patrimonio.abastecimentos', mes, 'periodo_anterior', { op: 'agrupar', grupos: [{ campo: 'bem' }, { campo: 'unidade' }] },
    { op: 'definir_colunas', colunas: [soma('quantidade', 'Quantidade'), soma('custo', 'Custo'), { id: 'parte', percentual: 'total_custo' }, { id: 'antes', anterior: 'total_custo' }, { id: 'mudou', variacao: 'total_custo' }] },
    { op: 'ordenar', por: [{ coluna: 'total_custo', sentido: 'decresce' }] }, { op: 'definir_grafico', grafico: { tipo: 'colunas', colunas: ['total_custo'] } }, { op: 'escolher_indicadores', ids: ['patrimonio.custo_combustivel', 'patrimonio.litros_por_hora', 'patrimonio.km_por_litro'], metas: { 'patrimonio.custo_combustivel': { valor: '22000', quando: 'ate' }, 'patrimonio.litros_por_hora': { valor: '10', quando: 'ate' } } },
  ), 'todos');
  const gastos = await servidor.semear(montar(
    'Gastos por natureza', 'financeiro.por_natureza', { tipo: 'mes_ate_hoje' }, 'periodo_anterior', { op: 'definir_condicao', condicao: { campo: 'direcao', op: 'igual', valor: 'GASTO' } }, { op: 'agrupar', grupos: [{ campo: 'natureza' }] },
    { op: 'definir_colunas', colunas: [{ id: 'total_valor', nome: 'Valor', conta: 'soma', campo: 'valor' }, { id: 'parte', percentual: 'total_valor' }, { id: 'antes', anterior: 'total_valor' }, { id: 'mudou', variacao: 'total_valor' }] },
    { op: 'ordenar', por: [{ coluna: 'total_valor', sentido: 'decresce' }] }, { op: 'definir_grafico', grafico: { tipo: 'barras', colunas: ['total_valor'] } },
  ), 'todos');
  const contas = await servidor.semear(montar('Contas a pagar da semana', 'financeiro.titulos', { tipo: 'proximos_dias', dias: 7 }, null, { op: 'definir_colunas', colunas: [{ id: 'vencimento', campo: 'vencimento' }, { id: 'parceiro', campo: 'parceiro' }, { id: 'saldo', campo: 'saldo', total: 'soma' }] }), 'todos');
  await servidor.semear(montar('Entradas de estoque por fornecedor', 'estoque.movimentos', { tipo: 'mes_anterior' }, 'mesmo_periodo_ano_anterior', ...por('fornecedor', soma('valor', 'Valor'))), 'todos');
  await servidor.semear(montar('Rebanho por pasto e categoria', 'rebanho.grupos', null, null, ...por('pasto', soma('cabecas', 'Cabeças'))));
  await servidor.semear(montar('Gasto com diesel no mês', 'patrimonio.abastecimentos', mes, null, ...por('bem', soma('custo', 'Custo')), { op: 'definir_indicador', indicador: { coluna: 'total_custo', meta: { valor: '25000', quando: 'ate' } } }), 'so_eu');
  await servidor.semear(montar('Tarefas por responsável', 'tarefas.lancamentos', null, null, ...por('responsavel', { id: 'quantos', conta: 'contagem' })), 'so_eu');
  // D-PROD-857: um painel montado com eles.
  const relatorio = (/** @type {string} */ chave) => ({ tipo: 'relatorio', [chave.startsWith('g:') ? 'salvo' : 'relatorio']: chave.slice(2) });
  const partes = [
    { tipo: 'indicador', indicador: 'rebanho.cabecas' }, { tipo: 'indicador', indicador: 'patrimonio.custo_combustivel' }, { tipo: 'indicador', indicador: 'financeiro.a_pagar' }, { tipo: 'indicador', indicador: 'estoque.valor' },
    relatorio(gastos), relatorio(combustivel), { tipo: 'titulo', texto: 'O que vence' }, { ...relatorio(contas), mostra: 'tabela', largura: 'inteira' },
  ];
  await servidor.semear(/** @type {any} */ (aplicarNoPainel(painelVazio('Minha fazenda hoje'), [{ op: 'definir_periodo', periodo: mes }, ...partes.map((parte) => ({ op: 'incluir_parte', parte }))])).definicao, 'so_eu');
  return servidor;
};

/** D-PROD-739: as planilhas da imagem aprovada: uma esperando, uma gravada e uma cancelada. */
const semearImportador = async () => {
  const servidor = criarServidorDoImportador({ comEstoque: true });
  // D-PROD-859: dois dos parafusos não saem ao desfazer.
  const PRESOS = /** @type {Record<string, string>} */ ({ 'Parafuso 3': 'tem movimentação de estoque', 'Parafuso 8': 'alguém mudou depois que entrou; confira e exclua na tela dele' });
  const { desfazer } = servidor.rota;
  servidor.rota.desfazer = async (linha) => { const preso = PRESOS[servidor.cadastro.find((p) => p.id === linha.id)?.nome_produto]; return preso ? { status: 409, mensagem: preso, cota: null } : desfazer(linha); };
  servidor.modelos.push({ id: 'mod-1', destino: 'produtos', nome: 'Lista do fornecedor', criado_por: 'u1', updatedAt: new Date('2026-11-10T12:00:00Z'), documento: { colunas: [{ titulo: 'Descrição', campo: 'nome_produto' }, { titulo: 'UN', campo: 'unidade_medida' }, { titulo: 'Fabricante', campo: 'marca' }], padroes: { estoque_minimo: '10' } } });
  const TITULOS = 'Descrição;Und;Grupo;Fabricante;EAN;Mínimo;Preço';
  const bons = [['Sal mineral 80', 'KG', 'Nutrição', 'Boa Safra', '7891234567895', '300', '4,75'], ['Milho moído', 'KG', 'Nutrição', '', '', '1500,5', '1,20'], ['Diesel S10', 'L', 'Combustível', 'Rio Verde', '', '2000', '6,10'], ['Vermífugo oral', 'L', 'Veterinário', 'Campo Bom', '', '20', '89,90'], ['Arame liso', 'UN', 'Cercas', 'Forte', '', '15', '720,00']];
  const outros = Array.from({ length: 24 }, (_, i) => [`Parafuso ${i + 1}`, 'UN', 'Cercas', 'Forte', '', '10', '0,50']);
  const ruins = [['Fio de nylon', 'ROLO', 'Cercas', 'Forte', '', '4', '35,00'], ['Sal branco', 'KG', 'Nutrição', 'Boa Safra', '', '100', '2,10'], ['', 'KG', 'Nutrição', '', '', '', '3,00'], ['Milho moído', 'KG', 'Nutrição', '', '', '', '1,20'], ['Graxa azul', 'KG', 'Combustível', 'Rio Verde', '', 'dois', '28,00']];
  const csv = (/** @type {string[][]} */ ...linhas) => [TITULOS, ...linhas.map((l) => l.join(';'))].join('\n');
  await servidor.semear('itens-antigos.csv', csv(...outros.slice(0, 9)), 'cancelada', '2026-11-12T14:30:00.000Z');
  await servidor.semear('ferragens.csv', csv(...outros.slice(0, 12), ['Sal branco', 'KG', 'Nutrição', '', '', '', '1']), 'gravada', '2026-11-14T13:05:00.000Z');
  const SALDOS = ['Produto;Depósito;Quantidade;Unidade;Custo unitário', 'Sal mineral;Galpão central;1.200,5;KG;4,75', 'Sal mineral;Sala de sal;300;KG;4,75', 'Ureia;Galpão central;850;KG;3,1825', 'Diesel S10;Tanque;4.820,5;L;6,10', 'Arame farpado;Galpão central;0;UN;12,00', 'Vacina;Galpão central;5;UN;12,00', 'Ureia;Barracão;40;KG;3,20'];
  await servidor.semear('saldos-dezembro.csv', SALDOS.join('\n'), 'enviada', '2026-11-15T10:20:00.000Z', 'estoque_inicial');
  await servidor.semear('produtos-2026.csv', csv(...bons, ...ruins, ...outros.slice(12)), 'enviada', '2026-11-16T12:40:00.000Z');
  return servidor;
};

/** D-PROD-744: a Saída de madeira publicada e em uso, com uma carga de cada situação. O módulo é sempre `mod_1`. */
const semearUsoDoStudio = async () => {
  const cadastro = (/** @type {string} */ id, /** @type {string} */ rotulo, /** @type {Record<string, any>} */ dados = {}) => [id, { id, rotulo, ativo: true, dados, listas: {} }];
  const studio = criarServidorDoStudio({
    agora: AGORA,
    cadastros: {
      parceiro: Object.fromEntries([cadastro('m1', 'João Pereira'), cadastro('m2', 'Carlos Souza'), cadastro('m3', 'Ana Lima')]),
      bem_patrimonial: Object.fromEntries([cadastro('v1', 'Caminhão 01', { placa: 'ABC1D23' }), cadastro('v2', 'Caminhão 02', { placa: 'DEF4G56' }), cadastro('v3', 'Caminhão 03', { placa: 'GHI7J89' })]),
      usuario: Object.fromEntries([cadastro('u1', 'DONO')]),
    },
  });
  const [modulo] = await studio.semear({ pecas: studio.doModelo('saida-de-madeira'), ate: 'todos', alterado_em: '2026-11-03T12:00:00.000Z' });
  await studio.semear({ pecas: studio.doModelo('checklist-de-maquinas'), ate: 'todos', alterado_em: '2026-11-03T12:00:00.000Z' });
  const cargas = [
    ['2026-11-11', 'm2', 'v1', 'o_eucalipto', '36.5', '250', 'Serraria Central', true], ['2026-11-12', 'm3', 'v3', 'o_pinus', '30', '180', 'Cerâmica Boa Vista', false],
    ['2026-11-13', 'm1', 'v2', 'o_eucalipto', '38', '250', 'Serraria Central', true], ['2026-11-15', 'm2', 'v1', 'o_teca', '12', '780', 'Madeireira Sul', true],
    ['2026-11-16', 'm1', 'v2', 'o_eucalipto', '42.5', '250', 'Serraria Central', true],
  ];
  for (const [i, [data, motorista, veiculo, especie, quantidade, preco, destino, confirmar]] of cargas.entries()) {
    const onde = { modulo_id: modulo, versao_definicao: 1, empresa_id: 'emp-1', ambiente: 'real', registro_id: `00000000-0000-4000-8000-00000000000${i + 1}` };
    const { registro } = await studio.registros.executar(studio.EU, /** @type {any} */ ({ ...onde, operation_id: `semente-uso-${i}`, acao: 'criar', valores: { c_data: data, c_responsavel: { id: 'u1', rotulo: 'DONO' }, c_motorista: { id: motorista }, c_veiculo: { id: veiculo }, c_especie: especie, c_quantidade: quantidade, c_preco: preco, c_destino: destino } }));
    if (confirmar) await studio.registros.executar(studio.EU, /** @type {any} */ ({ ...onde, operation_id: `semente-uso-${i}-c`, acao: 'confirmar', versao_registro: registro.versao }));
  }
  return studio;
};

/** D-PROD-775: um módulo que deixa a saída de estoque pronta, com um registro já confirmado, e outro ainda sem a ligação. */
const semearEfeito = async () => {
  const item = (/** @type {string} */ id, /** @type {string} */ rotulo) => [id, { id, rotulo, ativo: true, dados: {}, listas: {} }];
  const studio = criarServidorDoStudio({ agora: AGORA, efeitosLigados: ['estoque.saida'], cadastros: { produto: Object.fromEntries([item('p1', 'Sal mineral 80'), item('p2', 'Diesel S10')]), local_estoque: Object.fromEntries([item('d1', 'Barracão'), item('d2', 'Tanque da sede')]) } });
  const documento = {
    formato: 1, tipo: 'modulo', nome: 'Uso de insumo', nome_plural: 'Usos de insumo', categoria: 'operacao', titulo: ['c_produto'], fluxo: { confirmacao: true },
    campos: [
      { id: 'c_data', tipo: 'data', rotulo: 'Data', obrigatorio: true }, { id: 'c_produto', tipo: 'vinculo', alvo: 'produto', rotulo: 'Produto', obrigatorio: true }, { id: 'c_deposito', tipo: 'vinculo', alvo: 'local_estoque', rotulo: 'Depósito', obrigatorio: true },
      { id: 'c_peso', tipo: 'peso', unidade: 'kg', rotulo: 'Quanto usou', obrigatorio: true }, { id: 'c_onde', tipo: 'texto_curto', rotulo: 'Onde usou' },
    ],
  };
  const liga = { produto: { campo: 'c_produto' }, deposito: { campo: 'c_deposito' }, quantidade: { campo: 'c_peso' }, data: { campo: 'c_data' } };
  const alterado_em = '2026-11-14T12:00:00.000Z';
  const [modulo] = await studio.semear({ pecas: [{ chave: 'principal', documento: { ...documento, integracoes: [{ id: 'i_saida', tipo: 'estoque.saida', liga }] } }], ate: 'todos', alterado_em });
  await studio.semear({ pecas: [{ chave: 'principal', documento: { ...documento, nome: 'Trato do gado', nome_plural: 'Tratos do gado' } }], alterado_em });
  for (const [i, [data, produto, deposito, peso, onde, confirmar]] of [['2026-11-13', 'p1', 'd1', '120', 'Pasto 4', false], ['2026-11-16', 'p1', 'd1', '90', 'Pasto 7', true]].entries()) {
    const base = { modulo_id: modulo, versao_definicao: 1, empresa_id: 'emp-1', ambiente: 'real', registro_id: `00000000-0000-4000-8000-00000000001${i}` };
    const { registro } = await studio.registros.executar(studio.EU, /** @type {any} */ ({ ...base, operation_id: `semente-efeito-${i}`, acao: 'criar', valores: { c_data: data, c_produto: { id: produto }, c_deposito: { id: deposito }, c_peso: peso, c_onde: onde } }));
    if (confirmar) await studio.registros.executar(studio.EU, /** @type {any} */ ({ ...base, operation_id: `semente-efeito-${i}-c`, acao: 'confirmar', versao_registro: registro.versao }));
  }
  return studio;
};

/** O uso como a ficha o oferece. @type {Record<string, string>} */
const USO = { Combustível: 'Operacional', Defensivo: 'Lavoura', Suplemento: 'Nutrição Animal', Medicamento: 'Produção Animal' };
const bem = (/** @type {string} */ id, /** @type {number} */ numero, /** @type {string} */ nome, /** @type {string} */ frota, /** @type {string} */ natureza, /** @type {string} */ tipo, /** @type {any} */ extras, /** @type {any} */ mais = {}) => ({
  ...comum, id, numero: String(numero), nome, codigo_frota: frota, natureza, tipo: { id: `t-${tipo}`, nome: tipo, ativo: true }, propriedade: 'PROPRIO', ativo: true, versao: 1, tanques: [],
  medidor_tipo: 'HORIMETRO', medidor: { tipo: 'HORIMETRO', leitura_inicial: '1250.0000', leitura_atual: '1300.0000', data_leitura: '2026-11-01' }, extras, ...mais,
});
const SEGURADORA = { id: 'f1', rotulo: 'AGROPECUÁRIA CENTRAL' };
/** D-PROD-774: as máquinas com os campos criados para elas. */
const BENS = [
  bem('b-trator', 1, 'TRATOR TP-02', 'TP-02', 'MAQUINA', 'Trator de pneus', { c_apolice: 'AP-1020', c_seguro: 'o_dia', c_seguradora: SEGURADORA, c_vence: '2027-06-30' }),
  bem('b-pa', 2, 'PÁ CARREGADEIRA', 'PC-01', 'MAQUINA', 'Pá carregadeira', { c_apolice: 'AP-0877', c_seguro: 'o_venc', c_seguradora: { id: 'f2', rotulo: 'INSUMOS DO VALE' }, c_vence: '2026-09-15' }),
  bem('b-caminhonete', 3, 'CAMINHONETE', 'UT-04', 'VEICULO', 'Caminhonete', { c_apolice: 'AP-1021', c_seguro: 'o_dia' }, { placa: 'ABC1D23', medidor_tipo: 'ODOMETRO', medidor: { tipo: 'ODOMETRO', leitura_inicial: '42000.0000', leitura_atual: '48500.0000', data_leitura: '2026-11-01' } }),
  bem('b-rocadeira', 4, 'ROÇADEIRA', 'RC-03', 'IMPLEMENTO', 'Roçadeira', {}, { medidor_tipo: null, medidor: null }),
];
/** D-PROD-774: Parceiros, Setores e Depósitos, cada um com os campos que uma fazenda criaria. */
const OUTROS_CADASTROS = [
  {
    alvo: 'parceiro', nome: 'Parceiros', caminho: '/parceiros', emPaginas: true,
    campos: [
      { id: 'c_banco', tipo: 'texto_curto', rotulo: 'Chave Pix' },
      { id: 'c_prazo', tipo: 'lista', rotulo: 'Prazo combinado', opcoes: [{ id: 'o_30', rotulo: '30 dias' }, { id: 'o_60', rotulo: '60 dias' }] },
      { id: 'c_desde', tipo: 'data', rotulo: 'Parceiro desde' },
    ],
    linhas: [
      { ...comum, id: 'pa-1', numero_cadastro: '1', nome: 'AGROPECUÁRIA CENTRAL', tipo_pessoa: 'Jurídica', papeis: ['FORNECEDOR'], cidade: 'CUIABÁ', estado: 'MT', extras: { c_banco: 'contato@exemplo.com', c_prazo: 'o_30', c_desde: '2024-03-01' } },
      { ...comum, id: 'pa-2', numero_cadastro: '2', nome: 'INSUMOS DO VALE', tipo_pessoa: 'Jurídica', papeis: ['FORNECEDOR'], cidade: 'RONDONÓPOLIS', estado: 'MT', extras: { c_banco: 'vendas@exemplo.com', c_prazo: 'o_60' } },
      { ...comum, id: 'pa-3', numero_cadastro: '3', nome: 'TRANSPORTES RIO CLARO', tipo_pessoa: 'Jurídica', papeis: ['TRANSPORTADORA'], cidade: 'SINOP', estado: 'MT', extras: {} },
    ],
  },
  {
    alvo: 'setor', nome: 'Setores', caminho: '/setores',
    campos: [
      { id: 'c_energia', tipo: 'lista', rotulo: 'Energia', opcoes: [{ id: 'o_rede', rotulo: 'Rede' }, { id: 'o_solar', rotulo: 'Solar' }] },
      { id: 'c_matricula', tipo: 'texto_curto', rotulo: 'Matrícula do imóvel' },
      { id: 'c_vistoria', tipo: 'data', rotulo: 'Última vistoria' },
    ],
    linhas: [
      { ...comum, id: 'se-1', numero_setor: 1, nome: 'SEDE', sigla: 'SED', tipo: 'Próprio', responsavel: 'JOÃO', endereco: 'ESTRADA DO RIO, KM 12', cidade: 'CUIABÁ', estado: 'MT', area_total: 820, extras: { c_energia: 'o_rede', c_matricula: 'M-4410', c_vistoria: '2026-10-05' } },
      { ...comum, id: 'se-2', numero_setor: 2, nome: 'RETIRO NORTE', sigla: 'RNO', tipo: 'Arrendado', responsavel: 'PEDRO', endereco: 'ESTRADA DO RIO, KM 30', cidade: 'CUIABÁ', estado: 'MT', area_total: 460, extras: { c_energia: 'o_solar', c_matricula: 'M-5102' } },
    ],
  },
  {
    alvo: 'local_estoque', nome: 'Locais de Estoque', caminho: '/locais-estoque',
    campos: [
      { id: 'c_chave', tipo: 'texto_curto', rotulo: 'Quem tem a chave' },
      { id: 'c_coberto', tipo: 'lista', rotulo: 'Cobertura', opcoes: [{ id: 'o_sim', rotulo: 'Coberto' }, { id: 'o_nao', rotulo: 'A céu aberto' }] },
      { id: 'c_limpeza', tipo: 'data', rotulo: 'Última limpeza' },
    ],
    linhas: [
      { ...comum, empresa_id: null, id: 'lo-1', numero_local: 1, nome: 'GALPÃO SEDE', capacidade: '500 SACAS', extras: { c_chave: 'JOÃO', c_coberto: 'o_sim', c_limpeza: '2026-11-03' } },
      { ...comum, empresa_id: null, id: 'lo-2', numero_local: 2, nome: 'TANQUE DE DIESEL', capacidade: '15.000 L', extras: { c_chave: 'PEDRO', c_coberto: 'o_nao' } },
    ],
  },
];
/** D-PROD-875: os abastecimentos da fazenda, com os campos criados para eles. @param {any} studio */
const semearAbastecimentosComCampos = async (studio) => {
  await studio.semearExtensao('abastecimento', 'Abastecimentos', [
    { id: 'c_bomba', tipo: 'texto_curto', rotulo: 'Número da bomba' },
    { id: 'c_turno', tipo: 'lista', rotulo: 'Turno', opcoes: [{ id: 'o_dia', rotulo: 'Dia' }, { id: 'o_noite', rotulo: 'Noite' }] },
    { id: 'c_nivel', tipo: 'volume', rotulo: 'Nível do tanque da sede' },
  ]);
  const estado = criarEstadoAbastecimentos();
  estado.hoje = '2026-11-16';
  for (const b of estado.bens) b.nome = b.nome.toUpperCase();
  estado.produtos[0].nome = 'DIESEL S10';
  for (const p of estado.produtos) Object.assign(p, { nome: p.nome.toUpperCase(), estoque_atual: '1800.0000' });
  for (const id of Object.keys(estado.locais)) estado.locais[id] = estado.locais[id].toUpperCase();
  for (const l of estado.lotes) l.disponivel = '900.0000';
  const extras = /** @type {Record<string, any>} */ ({});
  for (const [corpo, valores] of /** @type {Array<[any, any]>} */ ([
    [{ bem_id: 'b2', produto_id: 'p2', local_estoque_id: 'l2', data_operacional: '2026-11-12', quantidade: '42', medidor_leitura: '35480', tanque_cheio: true, responsavel_id: 'f2' }, { c_bomba: '02', c_turno: 'o_noite' }],
    [{ bem_id: 'b1', produto_id: 'p1', local_estoque_id: 'l1', data_operacional: '2026-11-13', quantidade: '95', medidor_leitura: '1532', tanque_cheio: true, responsavel_id: 'f1' }, { c_bomba: '01', c_turno: 'o_dia', c_nivel: '4200' }],
    [{ bem_id: 'b3', produto_id: 'p1', local_estoque_id: 'l1', data_operacional: '2026-11-14', quantidade: '30', responsavel_id: 'f2' }, {}],
    [{ bem_id: 'b1', produto_id: 'p1', local_estoque_id: 'l1', data_operacional: '2026-11-15', quantidade: '110', medidor_leitura: '1544.5', tanque_cheio: true, responsavel_id: 'f1' }, { c_bomba: '01', c_turno: 'o_dia', c_nivel: '3850' }],
  ])) extras[(await semearAbastecimento(estado, corpo)).id] = valores;
  return studio.lancamentoComExtras('abastecimento', '/patrimonio-abastecimentos', (/** @type {any} */ req) => (req.path.startsWith('/patrimonio-abastecimentos') ? rotearAbastecimentos(estado, req) : null), extras);
};
/** D-PROD-880: as atividades lançadas na fazenda, com os campos criados para elas. @param {any} studio */
const semearAtividadesComCampos = async (studio) => {
  await studio.semearExtensao('atividade', 'Atividades', [
    { id: 'c_equipe', tipo: 'texto_curto', rotulo: 'Equipe' },
    { id: 'c_clima', tipo: 'lista', rotulo: 'Clima no dia', opcoes: [{ id: 'o_sol', rotulo: 'Sol' }, { id: 'o_nublado', rotulo: 'Nublado' }, { id: 'o_chuva', rotulo: 'Chuva' }] },
    { id: 'c_altura', tipo: 'texto_curto', rotulo: 'Altura do capim' },
  ]);
  const TIPOS = [['t-rocada', 'ROÇADA'], ['t-adubacao', 'ADUBAÇÃO'], ['t-cerca', 'CONSERTO DE CERCA']].map(([id, nome]) => ({ ...comum, id, nome, medido_em: 'HA', pede_maquina: false, pede_produto: false, pastagem: true }));
  const lancada = (/** @type {string} */ id, /** @type {number} */ tipo, /** @type {any} */ area, /** @type {string} */ data, /** @type {number} */ quantidade, /** @type {any} */ extras) => ({
    ...comum, id, area_id: area.id, area_nome: area.nome, tipo_atividade_id: TIPOS[tipo].id, tipo_atividade_nome: TIPOS[tipo].nome, data, quantidade, medido_em: 'HA', operador_id: 'u1', operador_nome: 'DONO',
    usuario_id: 'u1', usuario_nome: 'DONO', observacao: null, produtos: [], maquinas: [], mao_de_obra: [], extras, extras_versao: 1,
  });
  const listas = /** @type {Record<string, any>} */ ({
    '/tipos-atividade': TIPOS,
    '/processos-area': [],
    '/processos-area/avulsos': [
      lancada('at-4', 0, AREAS[0], '2026-11-15', 6.5, { c_equipe: 'EQUIPE DO JOÃO', c_clima: 'o_sol', c_altura: '35 CM' }),
      lancada('at-3', 1, AREAS[1], '2026-11-13', 9.1, { c_equipe: 'EQUIPE DA SEDE', c_clima: 'o_nublado' }),
      lancada('at-2', 2, AREAS[2], '2026-11-10', 2, {}),
      lancada('at-1', 0, AREAS[2], '2026-10-28', 12.7, { c_equipe: 'EQUIPE DO JOÃO', c_clima: 'o_chuva', c_altura: '42 CM' }),
    ],
  });
  return (/** @type {any} */ req) => (req.method === 'GET' && listas[req.path] ? { status: 200, body: listas[req.path] } : null);
};
/** D-PROD-749: campos criados em Produtos, como na imagem aprovada. */
const semearCampos = async () => {
  const studio = criarServidorDoStudio({ agora: AGORA, cadastros: { parceiro: { f1: { id: 'f1', rotulo: 'AGROPECUÁRIA CENTRAL', ativo: true, dados: {}, listas: {} }, f2: { id: 'f2', rotulo: 'INSUMOS DO VALE', ativo: true, dados: {}, listas: {} } } } });
  await studio.semearExtensao('produto', 'Produtos', [
    { id: 'c_principio', tipo: 'texto_curto', rotulo: 'Princípio ativo', ajuda: 'Está no rótulo do produto' },
    { id: 'c_classe', tipo: 'lista', rotulo: 'Classe toxicológica', opcoes: [1, 2, 3, 4, 5].map((n) => ({ id: `o_${n}`, rotulo: `Classe ${n}` })) },
    { id: 'c_fabricante', tipo: 'vinculo', rotulo: 'Fabricante', alvo: 'parceiro' },
    { id: 'c_vence', tipo: 'data', rotulo: 'Registro vence em' },
  ]);
  const extras = {
    'p-glifosato': { c_principio: 'GLIFOSATO 480 G/L', c_classe: 'o_5', c_fabricante: { id: 'f1', rotulo: 'AGROPECUÁRIA CENTRAL' }, c_vence: '2027-06-30' },
    'p-ureia': { c_principio: 'NITROGÊNIO 45%', c_fabricante: { id: 'f2', rotulo: 'INSUMOS DO VALE' } },
  };
  const produtos = studio.cadastroComExtras('produto', '/produtos', PRODUTOS.map((p) => ({ ...p, tipo_uso: USO[p.tipo_uso] ?? p.tipo_uso, extras: extras[p.id] ?? {} })));
  // As listas da ficha: sem elas, os campos do sistema apareceriam vazios na foto.
  const lista = (/** @type {string} */ campo) => [...new Set(PRODUTOS.map((p) => p[campo]))].map((nome, i) => ({ ...comum, id: `${campo}-${i}`, nome, sigla: nome, descricao: nome, ativo: true, status: 'Ativo' }));
  const listas = { '/categorias': lista('categoria'), '/marcas': { items: lista('marca'), next_cursor: null, has_more: false, total: 3, limit: 500 }, '/unidades-medida': [['L', 'LITRO'], ['KG', 'QUILO'], ['UN', 'UNIDADE']].map(([sigla, descricao]) => ({ ...comum, id: `u-${sigla}`, sigla, descricao, ativo: true })) };
  await studio.semearExtensao('bem_patrimonial', 'Bens Patrimoniais', [
    { id: 'c_apolice', tipo: 'texto_curto', rotulo: 'Número da apólice' },
    { id: 'c_seguro', tipo: 'lista', rotulo: 'Situação do seguro', opcoes: [{ id: 'o_dia', rotulo: 'Em dia' }, { id: 'o_venc', rotulo: 'Vencido' }] },
    { id: 'c_seguradora', tipo: 'vinculo', rotulo: 'Seguradora', alvo: 'parceiro' },
    { id: 'c_vence', tipo: 'data', rotulo: 'Seguro vence em' },
  ]);
  const bens = studio.cadastroComExtras('bem_patrimonial', '/bens-patrimoniais', BENS, { emPaginas: true });
  for (const c of OUTROS_CADASTROS) await studio.semearExtensao(c.alvo, c.nome, c.campos);
  const outros = OUTROS_CADASTROS.map((c) => studio.cadastroComExtras(c.alvo, c.caminho, c.linhas, { emPaginas: c.emPaginas }));
  // D-PROD-881: a Entrada de animais, com o que veio na viagem.
  await studio.semearExtensao('entrada_animais', 'Entrada de animais', [
    { id: 'c_viagem', tipo: 'texto_curto', rotulo: 'Número da viagem' },
    { id: 'c_rastreado', tipo: 'lista', rotulo: 'Rastreado', opcoes: [{ id: 'o_sim', rotulo: 'Sim' }, { id: 'o_nao', rotulo: 'Não' }] },
    { id: 'c_protocolo', tipo: 'texto_curto', rotulo: 'Protocolo de chegada' },
  ]);
  const doLote = { l1: { c_viagem: 'VIAGEM 118', c_rastreado: 'o_sim', c_protocolo: 'VERMÍFUGO E VACINA' }, l2: { c_viagem: 'VIAGEM 124', c_rastreado: 'o_nao' } };
  Object.assign(listas, {
    '/lotes': LOTES.map((l) => ({ ...l, rotulo: l.nome, extras: doLote[/** @type {'l1'} */ (l.id)] ?? {}, extras_versao: 1 })),
    '/lotes/l1/elegibilidade-correcao-entrada': { lote_id: 'l1', elegivel: true, motivo: null },
  });
  const abastecimentos = await semearAbastecimentosComCampos(studio);
  const atividades = await semearAtividadesComCampos(studio);
  const dosOutros = async (/** @type {any} */ req) => { for (const r of outros) { const x = await r(req); if (x) return x; } return null; };
  return { ...studio, responder: async (/** @type {any} */ req) => (listas[req.path] ? { status: 200, body: listas[req.path] } : (await studio.responder(req)) ?? (await produtos(req)) ?? (await bens(req)) ?? (await dosOutros(req)) ?? atividades(req) ?? abastecimentos(req)) };
};

/**
 * Um estado por página aberta, para um teste não ver o que o outro fez.
 * @param {{ comStudio?: boolean | 'em-uso' | 'campos' | 'efeito' }} [o] `comStudio`: a conta tem o MAK Studio ligado; `em-uso`: com um módulo já lançado; `campos`: com campos criados nos cinco cadastros; `efeito`: com um módulo que deixa a saída de estoque pronta
 */
export const criarServidorSintetico = ({ comStudio = false } = {}) => {
  const automacoes = comStudio === true ? semearAutomacoes() : null;
  const relatorios = comStudio === true ? semearRelatorios() : null;
  const importador = comStudio === true ? semearImportador() : null;
  const studio = comStudio ? ({ 'em-uso': semearUsoDoStudio, campos: semearCampos, efeito: semearEfeito }[String(comStudio)] ?? semearStudio)() : null;
  // D-PROD-724: a entrada que já recebeu a mercadoria da compra (com menos milho que a nota).
  const lancamentos = criarEstadoLancamentos({
    entradasDoEstoque: [{
      id: 'e7', numero: 7, status: 'CONFIRMADA', data_entrada: '2026-11-14', documento_numero: 'NF 77', fornecedor_id: 'pa1', fornecedor_nome: 'AGROPECUÁRIA BOA VISTA', operacao_financeira_id: null,
      itens: [{ produto_id: 'pr2', produto_nome: 'MILHO MOÍDO', quantidade_estoque: '80.0000', unidade_estoque: 'KG' }],
    }],
  });
  const corpo = (extra) => ({
    empresa_id: EMPRESA, direcao: 'PAGAR', conteudo: 'SEM_PRODUTOS', condicao: 'AVISTA', parceiro_id: 'pa1', data_emissao: '2026-11-08', valor_bruto: '1250.00', rateio_modo: 'VALOR',
    rateios: [{ natureza_id: 'nd3', valor: '1250.00' }], parcelas: [{ vencimento: '2026-11-08', valor: '1250.00' }], ...extra,
  });
  semearDocumento(lancamentos, corpo({ descricao: 'ENERGIA DO RETIRO' }), { confirmar: true });
  semearDocumento(
    lancamentos,
    corpo({
      direcao: 'RECEBER', parceiro_id: 'pa2', condicao: 'PARCELADO', valor_bruto: '30000.00', rateios: [{ natureza_id: 'nr2', valor: '30000.00' }],
      parcelas: [{ vencimento: '2026-12-08', valor: '15000.00' }, { vencimento: '2027-01-07', valor: '15000.00' }],
    }),
    { confirmar: true },
  );
  semearDocumento(lancamentos, corpo({ parceiro_id: 'pa3', valor_bruto: '480.00', rateios: [{ natureza_id: 'nd2', valor: '480.00' }], parcelas: [{ vencimento: '2026-11-20', valor: '480.00' }] }));

  const milho = (extra) => corpo({
    conteudo: 'COM_PRODUTOS', valor_bruto: undefined, data_operacional: '2026-11-14', efeito_fisico_confirmado: true, data_emissao: '2026-11-14', rateio_escopo: 'GERAL',
    itens: [{ tipo_item: 'MERCADORIA', produto_id: 'pr2', local_estoque_id: 'lo2', unidade: 'KG', quantidade: '100', valor_unitario: '2.5' }],
    rateios: [{ natureza_id: 'nd1', valor: '250.00' }], parcelas: [{ vencimento: '2026-11-14', valor: '250.00' }], ...extra,
  });
  semearDocumento(lancamentos, milho({
    documento_referencia: 'NF 77', itens: [{ tipo_item: 'MERCADORIA', produto_id: 'pr2', local_estoque_id: 'lo2', unidade: 'KG', quantidade: '100', valor_unitario: '2.6' }],
    rateios: [{ natureza_id: 'nd1', valor: '260.00' }], parcelas: [{ vencimento: '2026-11-14', valor: '260.00' }],
  }));
  const venda = semearDocumento(lancamentos, milho({ direcao: 'RECEBER', parceiro_id: 'pa4', rateios: [{ natureza_id: 'nr1', valor: '250.00' }] }), { confirmar: true });
  Object.assign(venda, { efeito_estoque: 'GERA', resultado_venda: { receita_mercadorias: '250.00', custo_mercadorias: '180.00', resultado: '70.00' } });

  // D-PROD-735: a lixeira com os itens da imagem aprovada.
  const naLixeira = itensDaLixeira();

  /**
   * @param {{ method: string, path: string, query: URLSearchParams, body?: any }} req `path` sem `/api/native`
   * @returns {Promise<{ status: number, body: unknown }>}
   */
  return async (req) => {
    const fixa = req.method === 'GET' && !(comStudio === 'campos' && (req.path.startsWith('/produtos') || req.path === '/lotes')) ? LEITURAS[req.path] : undefined;
    if (fixa) return { status: 200, body: studio && req.path === '/auth/contexto' ? { .../** @type {any} */ (fixa(req.query)), mak_studio: true } : fixa(req.query) };
    const lixeira = rotearLixeira(naLixeira, req, { agora: AGORA });
    if (lixeira) return lixeira;
    const dasAutomacoes = await (await automacoes)?.responder(req);
    if (dasAutomacoes) return dasAutomacoes;
    const dosRelatorios = await (await relatorios)?.responder(req);
    if (dosRelatorios) return dosRelatorios;
    const doImportador = await (await importador)?.responder(req);
    if (doImportador) return doImportador;
    const doStudio = await (await studio)?.responder(req);
    if (doStudio) return doStudio;
    const estoque = await rotearEstoque(/** @type {any} */ (req));
    if (estoque) return estoque;
    const financeiro = await rotearLancamentos(lancamentos, /** @type {any} */ (req));
    if (financeiro && !(/** @type {any} */ (financeiro).rede)) return /** @type {any} */ (financeiro);
    // As máquinas que o relatório e o painel deixam escolher.
    const bem = comStudio === true && req.method === 'GET' ? /^\/bens-patrimoniais(?:\/([^/]+))?$/.exec(req.path) : null;
    if (bem) return { status: 200, body: bem[1] ? BENS.find((b) => b.id === bem[1]) : { items: BENS, next_cursor: null, has_more: false, total: BENS.length, limit: 100 } };
    // O resto existe no servidor de verdade e aqui fica vazio; gravação nenhuma é aceita.
    if (req.method !== 'GET') return { status: 503, body: { code: 'SERVICE_UNAVAILABLE', message: 'servidor sintético: sem gravação', request_id: 'req_visual' } };
    return { status: 200, body: [] };
  };
};
