/** Automações prontas para começar (D-PROD-737). São rascunhos: nada roda antes de publicar e ligar. */
import { t } from '@/lib/i18n';
import { aplicarNaAutomacao, automacaoVazia, conferirAutomacao } from '../../../compartilhado/plataforma/automacoes/index.js';

const avisar = (/** @type {string} */ titulo, /** @type {string} */ texto, /** @type {string} */ categoria, extra = {}) => ({ op: 'avisar', aviso: { titulo, texto, categoria, ...extra } });

/** @type {ReadonlyArray<{ id: string, nome: string, descricao: string, alteracoes: () => any[] }>} */
export const PRONTAS = Object.freeze([
  {
    id: 'contas-a-vencer', get nome() { return t('automation.prontaContas', 'Contas que vencem em 3 dias'); }, get descricao() { return t('automation.prontaContasNota', 'Todo dia de manhã, o que vence e para quem.'); },
    // Hoje e os três dias seguintes.
    alteracoes: () => [
      { op: 'no_horario', hora: 7 }, { op: 'olhar_dados', fonte: 'financeiro.titulos', periodo: { tipo: 'proximos_dias', dias: 4 } },
      { op: 'definir_condicao', condicao: { e: [{ campo: 'direcao', op: 'igual', valor: 'PAGAR' }, { campo: 'situacao', op: 'em', valor: ['ABERTO', 'PARCIAL'] }] } },
      avisar(t('automation.prontaContas', 'Contas que vencem em 3 dias'), '{parceiro}: {saldo} · {vencimento}', 'financeiro', { prioridade: 'alta' }),
    ],
  },
  {
    id: 'ponto-de-reposicao', get nome() { return t('automation.prontaReposicao', 'Produto no ponto de reposição'); }, get descricao() { return t('automation.prontaReposicaoNota', 'O que chegou ao mínimo em cada depósito e quanto repor.'); },
    alteracoes: () => [
      { op: 'no_horario', hora: 6 }, { op: 'olhar_dados', fonte: 'estoque.reposicao' }, { op: 'definir_condicao', condicao: { campo: 'pede_reposicao', op: 'igual', valor: true } },
      avisar(t('automation.prontaReposicaoTitulo', 'Produtos para repor'), '{produto} · {local}: {saldo} → {repor}', 'estoque'),
    ],
  },
  {
    id: 'lote-perto-de-vencer', get nome() { return t('automation.prontaValidade', 'Lote perto de vencer'); }, get descricao() { return t('automation.prontaValidadeNota', 'Toda segunda, os lotes com saldo que vencem em 30 dias.'); },
    alteracoes: () => [
      { op: 'no_horario', hora: 7, dias: [1] }, { op: 'olhar_dados', fonte: 'estoque.camadas' },
      { op: 'definir_condicao', condicao: { e: [{ campo: 'validade', op: 'menor_igual', valor: { hoje: true, dias: 30 } }, { campo: 'quantidade', op: 'maior', valor: '0' }] } },
      avisar(t('automation.prontaValidadeTitulo', 'Lotes que vencem em 30 dias'), '{produto} · {lote}: {validade}', 'estoque'),
    ],
  },
  {
    id: 'revisao-vencida', get nome() { return t('automation.prontaRevisao', 'Revisão de máquina vencida'); }, get descricao() { return t('automation.prontaRevisaoNota', 'Deixa a manutenção pronta para você confirmar.'); },
    alteracoes: () => {
      const texto = t('automation.revisaoDe', 'Revisão de {{maquina}}', { maquina: '{bem}' });
      return [
        { op: 'no_horario', hora: 7 }, { op: 'olhar_dados', fonte: 'patrimonio.preventivas' }, { op: 'definir_condicao', condicao: { campo: 'situacao', op: 'igual', valor: 'VENCIDO' } },
        { op: 'propor', proposta: { titulo: texto, operacao: 'manutencao.confirmar', corpo: { bem_id: { campo: 'bem_id' }, tipo: 'PREVENTIVA', plano_id: { campo: 'plano_id' }, leitura: { campo: 'leitura' }, descricao: { texto }, data: { hoje: true } } } },
      ];
    },
  },
  {
    id: 'abastecimento-grande', get nome() { return t('automation.prontaAbastecimento', 'Abastecimento acima de 300 litros'); }, get descricao() { return t('automation.prontaAbastecimentoNota', 'Avisa logo depois do lançamento.'); },
    alteracoes: () => [
      { op: 'quando_acontecer', fatos: ['abastecimento.confirmado'] }, { op: 'olhar_dados', fonte: 'patrimonio.abastecimentos', so_do_fato: true }, { op: 'definir_condicao', condicao: { campo: 'quantidade', op: 'maior', valor: '300' } },
      avisar(t('automation.prontaAbastecimentoTitulo', 'Abastecimento grande'), '{bem}: {quantidade} · {data}', 'maquinas', { juntar: false }),
    ],
  },
  {
    id: 'tarefa-atrasada', get nome() { return t('automation.prontaTarefa', 'Tarefa atrasada'); }, get descricao() { return t('automation.prontaTarefaNota', 'As tarefas abertas com o prazo vencido.'); },
    alteracoes: () => [
      { op: 'no_horario', hora: 7 }, { op: 'olhar_dados', fonte: 'tarefas.lancamentos' },
      { op: 'definir_condicao', condicao: { e: [{ campo: 'prazo', op: 'menor', valor: { hoje: true } }, { campo: 'situacao', op: 'nao_em', valor: ['Concluída', 'Cancelada'] }] } },
      avisar(t('automation.prontaTarefaTitulo', 'Tarefas atrasadas'), '{titulo} · {prazo}', 'tarefa'),
    ],
  },
  {
    id: 'morte-no-rebanho', get nome() { return t('automation.prontaMorte', 'Morte no rebanho'); }, get descricao() { return t('automation.prontaMorteNota', 'Avisa na hora, com o pasto e a causa.'); },
    alteracoes: () => [
      { op: 'quando_acontecer', fatos: ['rebanho.morte_registrada'] }, { op: 'olhar_dados', fonte: 'rebanho.acontecimentos', so_do_fato: true },
      avisar(t('automation.prontaMorteTitulo', 'Morte em {{pasto}}', { pasto: '{pasto}' }), '{cabecas} · {categoria_oficial} · {causa}', 'pecuaria', { prioridade: 'alta', juntar: false }),
    ],
  },
  {
    id: 'compra-de-animais', get nome() { return t('automation.prontaCompra', 'Compra de animais'); }, get descricao() { return t('automation.prontaCompraNota', 'Avisa na hora, com quantas cabeças e o custo de cada uma.'); },
    alteracoes: () => [
      { op: 'quando_acontecer', fatos: ['cadastros.animais_entraram'] }, { op: 'olhar_dados', fonte: 'rebanho.entradas', so_do_fato: true }, { op: 'definir_condicao', condicao: { campo: 'motivo', op: 'igual', valor: 'Compra' } },
      avisar(t('automation.prontaCompraTitulo', 'Compra de {{quem}}', { quem: '{fornecedor}' }), '{cabecas} · {categorias} · {custo_por_cabeca}', 'pecuaria', { juntar: false }),
    ],
  },
  {
    id: 'cocho-vazio', get nome() { return t('automation.prontaCocho', 'Cocho vazio'); }, get descricao() { return t('automation.prontaCochoNota', 'Avisa quando a leitura encontrar um cocho vazio.'); },
    alteracoes: () => [
      { op: 'quando_acontecer', fatos: ['cadastros.cocho_lido'] }, { op: 'olhar_dados', fonte: 'pastos.leituras_de_cocho', so_do_fato: true }, { op: 'definir_condicao', condicao: { campo: 'escore', op: 'igual', valor: 'VAZIO' } },
      avisar(t('automation.prontaCochoTitulo', 'Cocho vazio: {{cocho}}', { cocho: '{cocho}' }), '{pasto} · {data}', 'pecuaria', { prioridade: 'alta', juntar: false }),
    ],
  },
  {
    id: 'pagamento-grande', get nome() { return t('automation.prontaPagamento', 'Pagamento acima de 5 mil'); }, get descricao() { return t('automation.prontaPagamentoNota', 'Avisa logo depois da baixa, com quem recebeu.'); },
    alteracoes: () => [
      { op: 'quando_acontecer', fatos: ['financeiro.baixado'] }, { op: 'olhar_dados', fonte: 'financeiro.baixas', so_do_fato: true },
      { op: 'definir_condicao', condicao: { e: [{ campo: 'direcao', op: 'igual', valor: 'PAGAR' }, { campo: 'valor', op: 'maior', valor: '5000' }] } },
      avisar(t('automation.prontaPagamentoTitulo', 'Pagamento grande'), '{parceiro}: {valor} · {data}', 'financeiro', { juntar: false }),
    ],
  },
  {
    id: 'mortalidade-alta', get nome() { return t('automation.prontaMortalidade', 'Mortalidade acima de 1% no mês'); }, get descricao() { return t('automation.prontaMortalidadeNota', 'Toda segunda, com o mês anterior ao lado.'); },
    alteracoes: () => [
      { op: 'no_horario', hora: 7, dias: [1] }, { op: 'olhar_indicador', indicador: 'rebanho.mortalidade', periodo: { tipo: 'mes_atual' } }, { op: 'definir_condicao', condicao: { campo: 'valor', op: 'maior', valor: '1' } },
      avisar(t('automation.prontaMortalidadeTitulo', 'Mortalidade alta'), t('automation.prontaMortalidadeTexto', 'No mês: {{agora}}. Antes: {{antes}}', { agora: '{valor}', antes: '{anterior}' }), 'pecuaria', { prioridade: 'alta' }),
    ],
  },
]);

/** @param {string} id @returns {any} o documento, ou nulo */
export const documentoPronto = (id) => {
  const p = PRONTAS.find((x) => x.id === id);
  if (!p) return null;
  const r = /** @type {any} */ (aplicarNaAutomacao(automacaoVazia(p.nome), p.alteracoes()));
  return r.ok ? r.definicao : null;
};
/** Só as que esta pessoa pode publicar. @param {any} existe */
export const prontasQueServem = (existe) => PRONTAS.filter((p) => conferirAutomacao(documentoPronto(p.id), { existe }).ok);
