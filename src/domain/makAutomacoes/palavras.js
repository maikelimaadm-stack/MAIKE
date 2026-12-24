/** Automações na tela (D-PROD-737): os nomes curtos dos fatos, das opções gravadas, dos operadores e dos períodos. */
import { t } from '@/lib/i18n';
import { localeDaEmpresa } from '@/lib/regional/formato';
import { horasDo } from '../../../compartilhado/plataforma/automacoes/definicao.js';

/** @type {Readonly<Record<string, () => string>>} */
const FATOS = Object.freeze({
  'estoque.entrada_confirmada': () => t('automation.quandoEntrar', 'Quando entrar no estoque'),
  'estoque.entrada_excluida': () => t('automation.quandoExcluirEntrada', 'Quando excluírem uma entrada'),
  'estoque.saida_confirmada': () => t('automation.quandoSair', 'Quando sair do estoque'),
  'estoque.saida_excluida': () => t('automation.quandoExcluirSaida', 'Quando excluírem uma saída'),
  'estoque.ajuste_confirmado': () => t('automation.quandoAjustar', 'Quando ajustarem o estoque'),
  'estoque.ajuste_excluido': () => t('automation.quandoExcluirAjuste', 'Quando excluírem um ajuste'),
  'abastecimento.confirmado': () => t('automation.quandoAbastecer', 'Quando abastecerem'),
  'abastecimento.corrigido': () => t('automation.quandoCorrigirAbastecimento', 'Quando corrigirem um abastecimento'),
  'abastecimento.cancelado': () => t('automation.quandoCancelarAbastecimento', 'Quando cancelarem um abastecimento'),
  'atividades.lancada': () => t('automation.quandoLancarAtividade', 'Quando lançarem uma atividade'),
  'manutencao.lancada': () => t('automation.quandoLancarManutencao', 'Quando lançarem uma manutenção'),
  'rebanho.morte_registrada': () => t('automation.quandoMorrer', 'Quando registrarem uma morte'),
  'rebanho.abate_registrado': () => t('automation.quandoAbater', 'Quando registrarem um abate'),
  'rebanho.nascido': () => t('automation.quandoNascer', 'Quando registrarem um nascimento'),
  'rebanho.pesado': () => t('automation.quandoPesar', 'Quando pesarem um grupo'),
  'rebanho.categoria_mudada': () => t('automation.quandoMudarCategoria', 'Quando mudarem a categoria'),
  'rebanho.transferido': () => t('automation.quandoMudarDePasto', 'Quando mudarem animais de pasto'),
  'cadastros.animais_entraram': () => t('automation.quandoEntrarAnimais', 'Quando entrarem animais na fazenda'),
  'cadastros.cocho_lido': () => t('automation.quandoLerCocho', 'Quando lerem um cocho'),
  'financeiro.confirmado': () => t('automation.quandoConfirmarLancamento', 'Quando confirmarem um lançamento financeiro'),
  'financeiro.cancelado': () => t('automation.quandoCancelarLancamento', 'Quando cancelarem um lançamento financeiro'),
  'financeiro.baixado': () => t('automation.quandoPagar', 'Quando pagarem ou receberem uma conta'),
});
/** O que acontece com um registro de um módulo criado no Studio (D-PROD-798). @type {Readonly<Record<string, (de: string, campo: string) => string>>} */
const DO_MODULO = Object.freeze({
  criado: (de) => t('automation.moduloCriado', '{{de}}: quando nascer um registro', { de }),
  alterado: (de) => t('automation.moduloAlterado', '{{de}}: quando mudarem um registro', { de }),
  confirmado: (de) => t('automation.moduloConfirmado', '{{de}}: quando confirmarem um registro', { de }),
  cancelado: (de) => t('automation.moduloCancelado', '{{de}}: quando cancelarem um registro', { de }),
  aguardando_aprovacao: (de) => t('automation.moduloEspera', '{{de}}: quando um registro esperar aprovação', { de }),
  recusado: (de) => t('automation.moduloRecusado', '{{de}}: quando recusarem um registro', { de }),
  excluido: (de) => t('automation.moduloExcluido', '{{de}}: quando excluírem um registro', { de }),
  mudou: (de, campo) => t('automation.moduloMudou', '{{de}}: quando mudar {{campo}}', { de, campo }),
});
/** Fato novo no servidor aparece com a frase dele, sem esperar a tela. @param {string} id @param {{ nome?: string, passo?: string, campo?: string, de?: string }|null} [visto] */
export const nomeDoFato = (id, visto = null) => FATOS[id]?.() ?? (visto?.de ? DO_MODULO[visto.passo ?? '']?.(visto.de, visto.campo ?? '') : undefined) ?? String(visto?.nome ?? id).replace(/\.$/, '');

/** @type {Readonly<Record<string, () => string>>} */
const OPCOES = Object.freeze({
  PAGAR: () => t('automation.aPagar', 'A pagar'), RECEBER: () => t('automation.aReceber', 'A receber'),
  ABERTO: () => t('automation.aberto', 'Aberto'), PARCIAL: () => t('automation.parcial', 'Parcial'), QUITADO: () => t('automation.quitado', 'Quitado'),
  SALDO_ABERTURA: () => t('automation.saldoInicial', 'Saldo inicial'), ENTRADA: () => t('automation.entrada', 'Entrada'), TRANSFERENCIA: () => t('automation.transferencia', 'Transferência'),
  MORTE: () => t('automation.morte', 'Morte'), ABATE: () => t('automation.abate', 'Abate'), NASCIMENTO: () => t('automation.nascimento', 'Nascimento'), PESAGEM: () => t('automation.pesagem', 'Pesagem'),
  MUDANCA_CATEGORIA: () => t('automation.mudancaDeCategoria', 'Mudança de categoria'), JUNCAO: () => t('automation.juncao', 'Junção de grupos'),
  BENFEITORIA: () => t('automation.benfeitoria', 'Benfeitoria'), MAQUINA: () => t('automation.maquina', 'Máquina'), VEICULO: () => t('automation.veiculo', 'Veículo'),
  IMPLEMENTO: () => t('automation.implemento', 'Implemento'), EQUIPAMENTO: () => t('automation.equipamento', 'Equipamento'), OUTRO: () => t('automation.outro', 'Outro'),
  ESTOQUE: () => t('automation.doEstoque', 'Do estoque'), EXTERNO: () => t('automation.externo', 'De fora'),
  HORIMETRO: () => t('automation.horimetro', 'Horímetro'), ODOMETRO: () => t('automation.odometro', 'Odômetro'), CICLOS: () => t('automation.ciclos', 'Ciclos'), SEM_MEDIDOR: () => t('automation.semMedidor', 'Sem medidor'),
  LITROS_POR_HORA: () => t('automation.litrosPorHora', 'Litros por hora'), KG_POR_HORA: () => t('automation.kgPorHora', 'Quilos por hora'),
  KM_POR_LITRO: () => t('automation.kmPorLitro', 'Km por litro'), KM_POR_KG: () => t('automation.kmPorKg', 'Km por quilo'),
  TANQUE_CHEIO: () => t('automation.tanqueCheio', 'Tanque cheio'), ESTIMADO: () => t('automation.estimado', 'Estimado'),
  dia: () => t('automation.diaDeTrabalho', 'Dia de trabalho'), deslocamento: () => t('automation.deslocamento', 'Deslocamento'), troca_implemento: () => t('automation.trocaDeImplemento', 'Troca de implemento'),
  parada: () => t('automation.parada', 'Parada'), abastecimento: () => t('automation.abastecimento', 'Abastecimento'), manutencao: () => t('automation.manutencao', 'Manutenção'), insumos: () => t('automation.insumos', 'Insumos'),
  PREVENTIVA: () => t('automation.preventiva', 'Preventiva'), CORRETIVA: () => t('automation.corretiva', 'Corretiva'),
  ABERTA: () => t('automation.aberta', 'Aberta'), CONCLUIDA: () => t('automation.concluida', 'Concluída'),
  ENTROU: () => t('automation.entrou', 'Entrou'), SAIU: () => t('automation.saiu', 'Saiu'),
  VAZIO: () => t('automation.vazio', 'Vazio'), ADEQUADO: () => t('automation.adequado', 'Adequado'), CHEIO: () => t('automation.cheio', 'Cheio'),
  BOA: () => t('automation.boa', 'Boa'), REPARO: () => t('automation.reparo', 'Precisa de reparo'), QUEBRADA: () => t('automation.quebrada', 'Quebrada'),
  NADA: () => t('automation.nada', 'Nada'), LIMPAR: () => t('automation.limpar', 'Limpar'), CONSERTAR: () => t('automation.consertar', 'Consertar'),
  MAIS_ANIMAIS: () => t('automation.maisAnimais', 'Mais animais'), PASTO_FRACO: () => t('automation.pastoFraco', 'Pasto fraco'), PERDA: () => t('automation.perda', 'Perda'), AGUA_LONGE: () => t('automation.aguaLonge', 'Água longe'),
  PASTO_BOM: () => t('automation.pastoBom', 'Pasto bom'), COCHO_RUIM: () => t('automation.cochoRuim', 'Cocho ruim'), GADO_SAIU: () => t('automation.gadoSaiu', 'O gado saiu'),
  COMPRA: () => t('automation.compra', 'Compra'), VENDA: () => t('automation.venda', 'Venda'), GASTO: () => t('automation.gasto', 'Gasto'), RECEITA: () => t('automation.receita', 'Receita'), HORA: () => t('automation.hora', 'Hora'), DIARIA: () => t('automation.diaria', 'Diária'), CONCLUIDO: () => t('automation.concluido', 'Concluído'), CANCELADO: () => t('automation.cancelado', 'Cancelado'),
  RAPADO: () => t('automation.rapado', 'Rapado'), DESCANSO: () => t('automation.emDescanso', 'Em descanso'), PRONTO: () => t('automation.prontoParaEntrar', 'Pronto'), PASSOU: () => t('automation.passouDoPonto', 'Passou do ponto'),
  EM_DIA: () => t('automation.emDia', 'Em dia'), PROXIMO: () => t('automation.proximo', 'Perto de vencer'), VENCIDO: () => t('automation.vencido', 'Vencido'),
});
/** Só para mostrar: o que se guarda e se compara é o valor gravado. A opção que a pessoa escreveu fica como ela escreveu. @param {unknown} v @param {{ opcoes_da_pessoa?: boolean }|null} [campo] @returns {string} */
export const nomeDaOpcao = (v, campo = null) => {
  const s = String(v ?? '');
  if (campo?.opcoes_da_pessoa) return s;
  if (Object.hasOwn(OPCOES, s)) return OPCOES[s]();
  if (!/^[A-Z][A-Z_]{3,}$/.test(s)) return s;
  const limpo = s.replace(/_/g, ' ').toLowerCase();
  return limpo.charAt(0).toUpperCase() + limpo.slice(1);
};

export const HORAS_DO_DIA = Array.from({ length: 24 }, (_, h) => ({ value: String(h), label: `${String(h).padStart(2, '0')}:00` }));
/** 1 = segunda. */
export const DIAS_DA_SEMANA = Object.freeze([
  { id: 1, get curto() { return t('automation.seg', 'Seg'); }, get nome() { return t('automation.segunda', 'Segunda'); } },
  { id: 2, get curto() { return t('automation.ter', 'Ter'); }, get nome() { return t('automation.terca', 'Terça'); } },
  { id: 3, get curto() { return t('automation.qua', 'Qua'); }, get nome() { return t('automation.quarta', 'Quarta'); } },
  { id: 4, get curto() { return t('automation.qui', 'Qui'); }, get nome() { return t('automation.quinta', 'Quinta'); } },
  { id: 5, get curto() { return t('automation.sex', 'Sex'); }, get nome() { return t('automation.sexta', 'Sexta'); } },
  { id: 6, get curto() { return t('automation.sab', 'Sáb'); }, get nome() { return t('automation.sabado', 'Sábado'); } },
  { id: 7, get curto() { return t('automation.dom', 'Dom'); }, get nome() { return t('automation.domingo', 'Domingo'); } },
]);
const horaCurta = (/** @type {number} */ h) => t('automation.horaCurta', '{{hora}}h', { hora: h });

/** "7h e 17h", com a palavra do idioma. @param {string[]} v */
const listaNaTela = (v) => new Intl.ListFormat(localeDaEmpresa(), { type: 'conjunction' }).format(v);

/** "Todo dia, às 7h", "Segunda, às 7h", "Quando abastecerem". @param {any} quando @param {any} [fatos] os que o montador trouxe */
export const quandoEmPalavras = (quando, fatos = null) => {
  if (!quando) return '';
  if (quando.tipo === 'fato') {
    const nomes = (quando.fatos ?? []).map((/** @type {string} */ f) => nomeDoFato(f, fatos?.[f]));
    return nomes.length > 1 ? t('automation.fatoEMais', '{{fato}} e mais {{n}}', { fato: nomes[0], n: nomes.length - 1 }) : nomes[0] ?? '';
  }
  const dias = quando.dias?.length && quando.dias.length < 7 ? DIAS_DA_SEMANA.filter((d) => quando.dias.includes(d.id)) : [];
  const hora = listaNaTela(horasDo(quando).map(horaCurta));
  if (quando.dias_do_mes?.length) return t('automation.nosDiasDoMes', 'Dia {{dias}} de cada mês, às {{hora}}', { dias: listaNaTela([...quando.dias_do_mes].sort((a, b) => a - b).map(String)), hora });
  if (!dias.length) return t('automation.todoDiaAs', 'Todo dia, às {{hora}}', { hora });
  return t('automation.nosDiasAs', '{{dias}}, às {{hora}}', { dias: dias.length === 1 ? dias[0].nome : dias.map((d) => d.curto).join(', '), hora });
};

/** @param {readonly string[]} faz */
export const fazEmPalavras = (faz) => {
  const [avisa, propoe] = [faz.includes('avisar'), faz.includes('propor')];
  return avisa && propoe ? t('automation.avisaEDeixaPronto', 'Avisa e deixa pronto') : propoe ? t('automation.deixaPronto', 'Deixa pronto') : avisa ? t('automation.avisa', 'Avisa') : '';
};

/** @typedef {'ligada'|'desligada'|'parou'|'rascunho'|'fora'} SituacaoDaAutomacao */
/** @type {Readonly<Record<SituacaoDaAutomacao, string>>} */
export const ROTULO_DA_SITUACAO = Object.freeze({
  get ligada() { return t('automation.ligada', 'Ligada'); },
  get desligada() { return t('automation.desligada', 'Desligada'); },
  get parou() { return t('automation.parou', 'Parou'); },
  get rascunho() { return t('automation.faltaLigar', 'Falta ligar'); },
  get fora() { return t('automation.foraDeUso', 'Fora de uso'); },
});

/** @type {Readonly<Record<string, () => string>>} */
const OPERADORES = Object.freeze({
  igual: () => t('automation.e', 'é'), diferente: () => t('automation.naoE', 'não é'), em: () => t('automation.eUmDe', 'é um de'), nao_em: () => t('automation.naoENenhumDe', 'não é nenhum de'),
  maior: () => t('automation.maiorQue', 'maior que'), menor: () => t('automation.menorQue', 'menor que'), maior_igual: () => t('automation.aPartirDe', 'a partir de'), menor_igual: () => t('automation.ate', 'até'),
  entre: () => t('automation.entre', 'entre'), comeca_com: () => t('automation.comecaCom', 'começa com'),
  contem: () => t('automation.contem', 'contém'), nao_contem: () => t('automation.naoContem', 'não contém'), vazio: () => t('automation.estaVazio', 'está vazio'), nao_vazio: () => t('automation.estaPreenchido', 'está preenchido'),
});
const DE_DATA = Object.freeze({ maior: () => t('automation.depoisDe', 'depois de'), menor: () => t('automation.antesDe', 'antes de') });
const DE_CAMPO = Object.freeze(/** @type {Record<string, () => string>} */ ({
  igual: () => t('automation.igualAoCampo', 'igual ao campo'), diferente: () => t('automation.diferenteDoCampo', 'diferente do campo'), maior: () => t('automation.maiorQueOCampo', 'maior que o campo'), menor: () => t('automation.menorQueOCampo', 'menor que o campo'),
  maior_igual: () => t('automation.aPartirDoCampo', 'a partir do campo'), menor_igual: () => t('automation.ateOCampo', 'até o campo'),
}));
const DE_CAMPO_DATA = Object.freeze(/** @type {Record<string, () => string>} */ ({ maior: () => t('automation.depoisDoCampo', 'depois do campo'), menor: () => t('automation.antesDoCampo', 'antes do campo') }));
/** Comparar com outro campo. @param {string} op @param {string} tipo */
export const nomeDoOperadorDeCampo = (op, tipo) => (tipo === 'data' ? DE_CAMPO_DATA[op]?.() : undefined) ?? DE_CAMPO[op]?.() ?? op;
/** @param {string} op @param {string} tipo */
export const nomeDoOperador = (op, tipo) => (tipo === 'data' ? /** @type {any} */ (DE_DATA)[op]?.() : undefined) ?? OPERADORES[op]?.() ?? op;

/** @type {Readonly<Record<string, () => string>>} */
const PERIODOS = Object.freeze({
  hoje: () => t('automation.hoje', 'Hoje'), ontem: () => t('automation.ontem', 'Ontem'), ultimos_dias: () => t('automation.ultimosDias', 'Últimos dias'), proximos_dias: () => t('automation.proximosDias', 'Próximos dias'),
  mes_atual: () => t('automation.esteMes', 'Este mês'), mes_ate_hoje: () => t('automation.esteMesAteHoje', 'Este mês, até hoje'), mes_anterior: () => t('automation.mesPassado', 'Mês passado'),
  ano_atual: () => t('automation.esteAno', 'Este ano'), ano_ate_hoje: () => t('automation.esteAnoAteHoje', 'Este ano, até hoje'), ano_anterior: () => t('automation.anoPassado', 'Ano passado'),
  intervalo: () => t('automation.entreDuasDatas', 'Entre duas datas'),
});
export const PERIODOS_DA_TELA = Object.freeze(['hoje', 'ontem', 'ultimos_dias', 'proximos_dias', 'mes_atual', 'mes_ate_hoje', 'mes_anterior', 'ano_ate_hoje', 'ano_anterior']);
/** @param {string} tipo */
export const nomeDoPeriodo = (tipo) => PERIODOS[tipo]?.() ?? tipo;
