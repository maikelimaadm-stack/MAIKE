/**
 * MAK Studio (D-PROD-787) — o que o módulo recusa, dito no idioma da pessoa. O núcleo diz o código e uma frase em português; aqui
 * o código vira a frase da tela. Código que esta tela não conhece mostra a frase que veio.
 */
import { t } from '@/lib/i18n';
import { condicaoEmPalavras, valorNaTela } from './textosDoStudio';
import { valorNoRegistro } from './usoNaTela';
import { LIMITES } from '../../../compartilhado/makStudio/constantes.js';
import { campoDe, etapasDe } from '../../../compartilhado/makStudio/definicao.js';
import { casasDoCampo, ehDocumento, tipoDe, vazio } from '../../../compartilhado/makStudio/tipos.js';

/** @typedef {import('../../../compartilhado/makStudio/registro.js').Falha} Falha */

/** O valor fora do formato: cada tipo pede uma coisa. @type {Record<string, (campo: string) => string>} */
const FORMATO = {
  numero: (campo) => t('studio.falhaNumero', '{{campo}} deve ser um número', { campo }),
  data: (campo) => t('studio.falhaData', '{{campo}} deve ser uma data', { campo }),
  hora: (campo) => t('studio.falhaHora', '{{campo}} deve ser uma hora', { campo }),
  data_hora: (campo) => t('studio.falhaDataHora', '{{campo}} deve ter data e hora', { campo }),
  periodo: (campo) => t('studio.falhaComecoEFim', '{{campo}} deve ter começo e fim', { campo }),
  email: (campo) => t('studio.falhaEmail', '{{campo}} deve ser um e-mail', { campo }),
  telefone: (campo) => t('studio.falhaTelefone', '{{campo}} deve ser um telefone', { campo }),
  url: (campo) => t('studio.falhaSite', '{{campo}} deve começar com http:// ou https://', { campo }),
  codigo: (campo) => t('studio.falhaCodigo', '{{campo}} aceita letras, números, ponto, barra e hífen', { campo }),
};
/** O limite como se lê no registro. @param {Record<string, any>} c @param {any} v */
const limite = (c, v) => (tipoDe(c.tipo)?.base === 'data' ? valorNaTela(c, v) : valorNoRegistro(c, String(v), { comUnidade: true }));

const quantosArquivos = (/** @type {Record<string, any>} */ c) => Math.min(Number(c.limite) || LIMITES.arquivosPorCampo, LIMITES.arquivosPorCampo);
/** @type {Record<string, (campo: string, c: Record<string, any>) => string>} */
const FALHAS = {
  obrigatorio: (campo) => t('studio.falhaObrigatorio', '{{campo}} é obrigatório', { campo }),
  formato: (campo, c) => (FORMATO[c.tipo] ?? FORMATO[String(tipoDe(c.tipo)?.base)] ?? ((/** @type {string} */ x) => t('studio.falhaFormato', '{{campo}} não está no formato certo', { campo: x })))(campo),
  casas: (campo, c) => (casasDoCampo(/** @type {any} */ (c)) === 0 ? t('studio.falhaSemCasas', '{{campo}} não aceita casas decimais', { campo })
    : t('studio.falhaCasas', { one: '{{campo}} aceita até {{count}} casa decimal', other: '{{campo}} aceita até {{count}} casas decimais' }, { campo, count: casasDoCampo(/** @type {any} */ (c)) })),
  minimo: (campo, c) => (vazio(c.minimo) ? t('studio.falhaNegativo', '{{campo}} não pode ser negativo', { campo }) : tipoDe(c.tipo)?.base === 'data'
    ? t('studio.falhaAPartirDe', '{{campo}} deve ser a partir de {{limite}}', { campo, limite: limite(c, c.minimo) }) : t('studio.falhaMinimo', '{{campo}} deve ser no mínimo {{limite}}', { campo, limite: limite(c, c.minimo) })),
  maximo: (campo, c) => (tipoDe(c.tipo)?.base === 'data'
    ? t('studio.falhaAte', '{{campo}} deve ser até {{limite}}', { campo, limite: limite(c, c.maximo) }) : t('studio.falhaMaximo', '{{campo}} deve ser no máximo {{limite}}', { campo, limite: limite(c, c.maximo) })),
  tamanho: (campo, c) => (c.max_caracteres ? t('studio.falhaLetras', '{{campo}} passa de {{quantidade}} letras', { campo, quantidade: c.max_caracteres }) : t('studio.falhaTamanho', '{{campo}} é comprido demais', { campo })),
  caractere_invalido: (campo) => t('studio.falhaCaractere', '{{campo}} tem uma letra ou sinal que não é aceito', { campo }),
  periodo: (campo) => t('studio.falhaPeriodo', '{{campo}}: o fim vem antes do começo', { campo }),
  opcao: (campo) => t('studio.falhaOpcao', '{{campo}} tem uma opção que não é da lista', { campo }),
  quantidade: (campo, c) => (tipoDe(c.tipo)?.base === 'linhas' ? t('studio.falhaItens', '{{campo}} aceita até {{quantidade}} itens', { campo, quantidade: LIMITES.linhas })
    : ehDocumento(c) ? t('studio.falhaDocumentos', { one: '{{campo}} aceita até {{count}} documento', other: '{{campo}} aceita até {{count}} documentos' }, { campo, count: quantosArquivos(c) })
      : t('studio.falhaFotos', { one: '{{campo}} aceita até {{count}} foto', other: '{{campo}} aceita até {{count}} fotos' }, { campo, count: quantosArquivos(c) })),
  arquivo: (campo, c) => (ehDocumento(c) ? t('studio.falhaDocumento', '{{campo}}: um documento não foi aceito. Escolha um PDF, uma planilha (XLSX ou CSV) ou uma imagem', { campo })
    : t('studio.falhaFoto', '{{campo}}: uma foto não foi aceita. Tire ou escolha outra', { campo })),
  conta: (campo) => t('studio.falhaConta', '{{campo}} não pôde ser calculado', { campo }),
  somente_leitura: (campo) => t('studio.falhaSoLeitura', '{{campo}} não pode ser alterado', { campo }),
  sem_permissao_campo: (campo) => t('studio.falhaPermissaoCampo', '{{campo}} não pode ser alterado por você', { campo }),
  vinculo: (campo) => t('studio.falhaVinculo', '{{campo}}: este cadastro não existe ou não está liberado para você', { campo }),
  fora_da_lista: (campo) => t('studio.falhaForaDaLista', '{{campo}} não serve para o cadastro escolhido', { campo }),
  inativo: (campo) => t('studio.falhaInativo', '{{campo}}: o cadastro escolhido está inativo', { campo }),
  etapa_so_passando: (campo) => t('studio.falhaEtapa', '{{campo}} não mudou aqui: use a ação de passar de etapa', { campo }),
};

/** Os nomes das duas etapas de uma passagem. @param {Record<string, any>} def @param {Record<string, any>} d */
const passo = (def, d) => {
  const campo = campoDe(def, etapasDe(def)?.campo);
  const nome = (/** @type {any} */ id) => String(campo?.opcoes?.find((/** @type {any} */ o) => o.id === id)?.rotulo ?? '');
  return { de: nome(d.de), para: nome(d.para) };
};
/** @type {Record<string, (detalhes: Record<string, any>, def: Record<string, any>) => string>} */
const RECUSAS = {
  acao_nao_permitida: () => t('studio.recusaAcao', 'A situação do registro ou a sua permissão não aceita esta ação'),
  sem_permissao: () => t('studio.recusaPermissao', 'Você não tem permissão para esta ação'),
  situacao_nao_permite: () => t('studio.recusaSituacao', 'A situação do registro não permite esta ação'),
  registro_desatualizado: () => t('studio.recusaDesatualizado', 'Este registro foi mudado por outra pessoa'),
  sem_internet: (d) => (d.fotos ? t('studio.recusaArquivoSemInternet', 'Neste módulo, foto, documento e assinatura só com internet') : t('studio.recusaSemInternet', 'Esta ação só pode ser feita com internet')),
  envio_parado: (d) => (d.corrigir ? t('studio.recusaCorrijaAntes', 'Corrija e salve este registro antes') : t('studio.recusaEnvioParado', 'Há outra mudança deste registro na fila. Resolva em Sincronização')),
  fotos_grandes: () => t('studio.recusaArquivosGrandes', 'Os arquivos juntos passam do tamanho aceito num envio. Salve com menos fotos ou documentos e acrescente os outros depois'),
  falta_motivo: () => t('studio.escrevaOMotivo', 'Escreva o motivo.'),
  sem_etapas: () => t('studio.recusaSemEtapas', 'Este módulo não tem mais etapas'),
  etapa_desconhecida: () => t('studio.recusaEtapaQueSaiu', 'Essa etapa não existe mais neste módulo'),
  mesma_etapa: (d, def) => t('studio.recusaMesmaEtapa', 'O registro já está em {{para}}', passo(def, d)),
  passagem_nao_permitida: (d, def) => t('studio.recusaPassagem', 'Neste módulo não se passa de {{de}} para {{para}}', passo(def, d)),
  sem_permissao_etapa: (d, def) => t('studio.recusaPassagemSua', 'Você não pode passar de {{de}} para {{para}}', passo(def, d)),
  condicao_da_etapa: (d, def) => t('studio.recusaCondicao', 'Para passar para {{para}}, falta: {{condicao}}', { ...passo(def, d), condicao: condicaoEmPalavras(etapasDe(def)?.passagens?.find((p) => p.de === d.de && p.para === d.para)?.quando, def.campos ?? []) }),
  comentario_invalido: () => t('studio.recusaComentario', 'O comentário aceita até {{maximo}} letras', { maximo: LIMITES.letrasDoComentario }),
  pessoa_sem_acesso: () => t('studio.recusaMarcado', 'Uma das pessoas marcadas não usa mais este módulo. Tire e tente de novo'),
  so_o_autor_apaga: () => t('studio.recusaApagarComentario', 'Só quem escreveu apaga o comentário'),
  nome_em_uso: () => t('studio.recusaNomeDaVisao', 'Já há uma visão com este nome. Escolha outro'),
  visoes_demais: () => t('studio.recusaVisoesDemais', 'Cada pessoa guarda até {{maximo}} visões por módulo. Apague uma antes', { maximo: LIMITES.visoesPorPessoa }),
  visao_desatualizada: () => t('studio.recusaVisaoDesatualizada', 'Outra pessoa mudou esta visão. Abra de novo e repita'),
  falta_revisar: () => t('studio.recusaFaltaRevisar', 'Complete o registro antes de confirmar'),
};

/** Uma falha de campo, ou a mensagem que quem montou o módulo escreveu na regra. @param {Record<string, any>} def @param {Falha} f @returns {string} */
export const fraseDaFalha = (def, f) => {
  const campo = f.campo ? campoDe(def, f.campo) : null;
  const c = f.item ? campo?.campos?.find((/** @type {any} */ x) => x.id === f.item) : campo;
  return c && Object.hasOwn(FALHAS, f.codigo) ? FALHAS[f.codigo](String(c.rotulo ?? c.id), c) : f.mensagem;
};

/** Estas dizem de que etapa para qual. */
const COM_ETAPAS = new Set(['mesma_etapa', 'passagem_nao_permitida', 'sem_permissao_etapa', 'condicao_da_etapa']);
/** Por que um pedido não foi aceito. @param {Record<string, any>} def @param {{ codigo?: string|null, mensagem?: string|null, erros?: Falha[], detalhes?: Record<string, any> }} r @returns {string} */
export const fraseDaRecusa = (def, r) => {
  const mensagem = String(r.mensagem ?? '');
  if (r.erros?.length) return fraseDaFalha(def, { ...r.erros[0], mensagem });
  // O envio parado na fila guarda só o código e a frase, que já traz os nomes.
  if (COM_ETAPAS.has(String(r.codigo)) && !r.detalhes?.para) return mensagem;
  return Object.hasOwn(RECUSAS, String(r.codigo)) ? RECUSAS[String(r.codigo)](r.detalhes ?? {}, def) : mensagem;
};
/** Os campos preenchidos que saíram do módulo com o formulário aberto. @param {string[]} sairam @returns {string|null} */
export const avisoDosQueSairam = (sairam) => (sairam.length ? t('studio.camposQueSairam', { one: 'O campo {{campos}} não existe mais. O que foi preenchido nele não será salvo.', other: 'Os campos {{campos}} não existem mais. O que foi preenchido neles não será salvo.' }, { count: sairam.length, campos: sairam.join(', ') }) : null);
/** A recusa vem sem maiúscula nem ponto. @param {string} frase */
export const comoFrase = (frase) => { const f = frase.charAt(0).toLocaleUpperCase() + frase.slice(1); return !f || /[.!?]$/.test(f) ? f : `${f}.`; };
