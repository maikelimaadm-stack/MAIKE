/** Importar planilha na tela (D-PROD-739): as situações da importação e das linhas, e o que se diz de cada cadastro. */
import { t } from '@/lib/i18n';
import { urlDoModuloCriado } from '@/lib/menuConfig';

/** `espera`: a pessoa ainda não mandou gravar; `faltou`: gravou uma parte e parou. @typedef {'espera'|'faltou'|'concluida'|'cancelada'|'venceu'} SituacaoDaImportacao */
export const ROTULO_DA_SITUACAO = Object.freeze({
  get espera() { return t('importer.esperaVoce', 'Espera você'); }, get faltou() { return t('importer.faltaTerminar', 'Falta terminar'); }, get concluida() { return t('importer.concluida', 'Concluída'); },
  get cancelada() { return t('importer.cancelada', 'Cancelada'); }, get venceu() { return t('importer.venceu', 'Venceu'); }, get desfeita() { return t('importer.desfeita', 'Desfeita'); },
});
/** Tudo o que ela pôs no cadastro já saiu. @param {any} i */
const saiuTudo = (i) => Boolean(i.relatorio.desfeitas) && i.relatorio.desfeitas === i.relatorio.gravadas;
/** O que o selo diz: a situação, ou que foi desfeita. @typedef {SituacaoDaImportacao|'desfeita'} SeloDaPlanilha @param {any} i @returns {SeloDaPlanilha} */
export const seloDa = (i) => (saiuTudo(i) ? 'desfeita' : situacaoDa(i));
/** @param {any} i @returns {SituacaoDaImportacao} */
export const situacaoDa = (i) => (i.vencida ? 'venceu' : i.situacao === 'CONCLUIDA' ? 'concluida' : i.situacao === 'CANCELADA' ? 'cancelada' : i.situacao === 'GRAVANDO' ? 'faltou' : 'espera');

/** Quantas linhas de dados a planilha tem: as conferidas ou, antes disso, as da maior aba. @param {any} i @returns {number} */
export const quantasLinhas = (i) => i.relatorio.linhas - i.relatorio.puladas || Math.max(0, ...i.abas.map((/** @type {any} */ a) => a.linhas - (a.cabecalho ? 1 : 0)));

/**
 * @typedef {{ id: string, arquivo: string, cadastro: string, linhas: number, gravadas: number|null, situacao: SeloDaPlanilha, enviada: string }} LinhaDaImportacao
 * @param {any} i @returns {LinhaDaImportacao}
 */
export const linhaDaImportacao = (i) => {
  const situacao = situacaoDa(i);
  return { id: i.id, arquivo: i.arquivo.nome, cadastro: i.destino_nome, linhas: quantasLinhas(i), gravadas: situacao === 'espera' || situacao === 'venceu' ? null : i.relatorio.gravadas, situacao: seloDa(i), enviada: i.criado_em };
};

/** O que entrou, contado com o nome do cadastro; cadastro novo no servidor aparece como "registros". @type {Readonly<Record<string, (count: number) => string>>} */
const CONTADOS = Object.freeze({
  produtos: (count) => t('importer.nProdutos', { one: '{{count}} produto', other: '{{count}} produtos' }, { count }),
  parceiros: (count) => t('importer.nParceiros', { one: '{{count}} parceiro', other: '{{count}} parceiros' }, { count }),
  maquinas: (count) => t('importer.nMaquinas', { one: '{{count}} máquina', other: '{{count}} máquinas' }, { count }),
  setores: (count) => t('importer.nSetores', { one: '{{count}} setor', other: '{{count}} setores' }, { count }),
  depositos: (count) => t('importer.nDepositos', { one: '{{count}} depósito', other: '{{count}} depósitos' }, { count }),
  estoque_inicial: (count) => t('importer.nSaldos', { one: '{{count}} saldo', other: '{{count}} saldos' }, { count }),
});
/** @param {string} destino @param {number} count */
export const contado = (destino, count) => CONTADOS[destino]?.(count) ?? t('importer.nRegistros', { one: '{{count}} registro', other: '{{count}} registros' }, { count });

/** @type {Readonly<Record<string, string>>} */
const TELA_DO_CADASTRO = Object.freeze({ produtos: 'Produtos', parceiros: 'Parceiros', maquinas: 'BensPatrimoniais', setores: 'CadastroSetores', depositos: 'LocaisEstoque', estoque_inicial: 'Estoque' });
const DE_MODULO = 'm_';
/** O módulo criado como cadastro que recebe planilha. @param {string} id */
export const destinoDoModulo = (id) => `${DE_MODULO}${id}`;
/** A tela onde o que entrou está: a do cadastro, ou a do módulo criado. @param {string} destino @returns {string|null} */
export const telaDoDestino = (destino) => TELA_DO_CADASTRO[destino] ?? (destino.startsWith(DE_MODULO) ? urlDoModuloCriado(destino.slice(DE_MODULO.length)) : null);

/** @typedef {'pronta'|'gravada'|'desfeita'|'existe'|'repetida'|'erro'|'recusada'} SituacaoDaLinha */
export const ROTULO_DA_LINHA = Object.freeze({
  get pronta() { return t('importer.pronta', 'Pronta'); }, get gravada() { return t('importer.gravada', 'Gravada'); }, get existe() { return t('importer.jaExiste', 'Já existe'); }, get desfeita() { return t('importer.desfeita', 'Desfeita'); },
  get repetida() { return t('importer.repetida', 'Repetida'); }, get erro() { return t('importer.comErro', 'Com erro'); }, get recusada() { return t('importer.recusada', 'Não aceita'); },
});
const temAviso = (/** @type {any} */ l, /** @type {string} */ codigo) => l.avisos?.some((/** @type {any} */ a) => a.codigo === codigo);
/** @param {any} l @returns {SituacaoDaLinha} */
export const situacaoDaLinha = (l) => {
  if (l.situacao === 'DUPLICADA') return l.motivos.some((/** @type {any} */ m) => m.codigo === 'JA_CADASTRADA') ? 'existe' : 'repetida';
  if (temAviso(l, 'DESFEITA')) return 'desfeita';
  return /** @type {Record<string, SituacaoDaLinha>} */ ({ PRONTA: 'pronta', GRAVADA: 'gravada', RECUSADA: 'recusada' })[l.situacao] ?? 'erro';
};

/** @param {string} m */
export const frase = (m) => `${m.charAt(0).toUpperCase()}${m.slice(1)}`;
const LETRAS_DO_ESCRITO = 40;
/** Por que a linha não saiu do cadastro ao desfazer. @param {any} l */
export const motivoDeFicar = (l) => frase(l.avisos.find((/** @type {any} */ a) => a.codigo === 'FICOU')?.mensagem ?? '');
/** O que se pergunta antes de desfazer: o que acontece com o que ela criou, conforme o cadastro. @param {any} i a importação */
export const perguntaDeDesfazer = (i) => {
  const quantos = contado(i.destino, i.desfazer.quantas);
  const mudou = (i.relatorio.atualizadas ?? 0) - (i.relatorio.iguais ?? 0) > 0;
  return [
    i.desfazer.jeito === 'inativa' ? t('importer.desfazerInativa', 'O que ela criou ({{quantos}}) fica inativo, porque este cadastro não exclui. Numa próxima planilha, conta como já cadastrado.', { quantos })
      : i.destino === 'estoque_inicial' ? t('importer.desfazerEstoque', 'O que ela lançou ({{quantos}}) é excluído, e a quantidade sai do estoque.', { quantos })
        : i.destino_criado ? t('importer.desfazerModulo', 'O que ela criou ({{quantos}}) sai de {{nome}}.', { quantos, nome: i.destino_nome })
          : t('importer.desfazerExclui', 'O que ela criou ({{quantos}}) sai do cadastro e fica 30 dias na Lixeira.', { quantos }),
    t('importer.desfazerFica', 'O que já foi usado, ou alguém mudou depois, continua como está.'),
    ...(mudou ? [t('importer.desfazerNaoVolta', 'Quem já existia e a planilha mudou não volta: o histórico dele diz como era.')] : []),
  ].join(' ');
};
/** Os motivos da linha, juntos, com o que está escrito na célula de cada um. @param {any} l */
export const motivoDaLinha = (l) => frase(l.motivos.map((/** @type {any} */ m) => {
  const escrito = l.celulas?.[m.coluna ?? -1] ?? '';
  return escrito ? `${m.mensagem} ("${escrito.length > LETRAS_DO_ESCRITO ? `${escrito.slice(0, LETRAS_DO_ESCRITO)}…` : escrito}")` : m.mensagem;
}).join('; '));

/** O que falta para conferir, uma frase por coisa. @param {{ semColuna: string[], comoLer: string[], emBranco: string[], nenhumaColuna: boolean, quemE?: string[], quemETodas?: string[] }} falta @returns {string[]} */
export const faltaEmPalavras = ({ semColuna, comoLer, emBranco, nenhumaColuna, quemE = [], quemETodas = [] }) => [
  ...quemETodas.map((campos) => t('importer.faltaQuemE', 'Para achar quem já existe, ligue a coluna de {{campos}}.', { campos })),
  ...(quemE.length ? [t('importer.faltaQuemE', 'Para achar quem já existe, ligue a coluna de {{campos}}.', { campos: quemE.join(t('importer.ou', ' ou ')) })] : []),
  ...semColuna.map((campo) => t('importer.faltaCampo', '{{campo}}: escolha a coluna ou ponha um valor igual para todas as linhas.', { campo })),
  ...(nenhumaColuna && !semColuna.length && !quemE.length && !quemETodas.length ? [t('importer.faltaColuna', 'Ligue pelo menos uma coluna da planilha.')] : []),
  ...comoLer.map((coluna) => t('importer.faltaComoLer', '{{coluna}}: escolha como ler.', { coluna })),
  ...emBranco.map((campo) => t('importer.faltaValor', '{{campo}}: ponha o valor ou tire o campo.', { campo })),
];

/** Como a coluna foi escrita, quando o conteúdo não prova. */
export const COMO_LER = Object.freeze(/** @type {Record<string, { value: string, readonly label: string }[]>} */ ({
  data: [{ value: 'dma', get label() { return t('importer.diaPrimeiro', 'Dia primeiro: 31/12/2026'); } }, { value: 'mda', get label() { return t('importer.mesPrimeiro', 'Mês primeiro: 12/31/2026'); } }],
  numero: [{ value: 'virgula', get label() { return t('importer.virgulaNasCasas', 'Vírgula nas casas: 1.234,56'); } }, { value: 'ponto', get label() { return t('importer.pontoNasCasas', 'Ponto nas casas: 1,234.56'); } }],
}));
