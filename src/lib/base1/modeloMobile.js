/**
 * MODELO BASE1 DO CELULAR — as configurações do padrão, num lugar só.
 *
 * Toda tela do celular (cadastro, lançamento, manejo, atividade, máquina, tarefa, financeiro, folha, menu, lista)
 * desenha com estas medidas. O CSS lê as mesmas medidas como variáveis `--b1l-*` em
 * `src/styles/base1-modelo-linhas.css` (bloco `:root`), e o teste `tests/smoke/modeloMobileBase1.test.js` confere
 * que os dois lados estão iguais: para mudar o padrão, mude aqui E lá.
 *
 * Tela de referência: "Adicionar máquina" (Atividades) e o cadastro rápido "Novo setor".
 * Guia: docs/engineering/MODELO-LINHAS-BASE1.md.
 */

/** Medidas (px, salvo onde diz). */
export const MEDIDAS_DO_MODELO = Object.freeze({
  /** A letra do aparelho (a do sistema), em toda a tela do modelo. */
  fonte: '-apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif',
  /** Do cartão até a borda da tela, dos dois lados. */
  borda: "16px",
  /** Dentro do cartão: onde começa o texto e a divisória. */
  recuo: "16px",
  /** Canto do cartão, do menu e da folha. */
  canto: "25px",
  /** Altura mínima de uma linha (1 linha de texto; 2 linhas = 72, 3 = 94, 4 = 116). */
  linha: "52px",
  /** Em cima e embaixo do texto da linha. */
  linhaRespiro: "14px",
  /** Entre o nome e o valor. */
  entreNomeValor: "10px",
  /** Altura de um item do menu de escolha. */
  itemMenu: "44px",
  /** Entre a pesquisa e a lista, nas folhas. */
  entreGrupos: "22px",
  /** Entre um cartão e o que vem depois dele (medido no iPhone: 35). */
  entreCartoes: "35px",
  /** Do que vem antes até o título do grupo (o espaço é o do cartão de cima), e do título até o cartão dele. */
  secaoAcima: "0px",
  secaoAbaixo: "6px",
  /** Do cartão até a explicação dele. */
  notaAcima: "8px",
  /** Letra do nome do campo e do valor. */
  letra: "17px",
  letraAltura: "22px",
  letraEspaco: "-0.35px",
  /** Título do grupo, em cima do cartão (cinza, seminegrito). */
  secaoLetra: "17px",
  secaoAltura: "22px",
  secaoEspaco: "-0.35px",
  secaoPeso: "600",
  /** Explicação, detalhe, mensagem e contador (cinza, pequena). */
  notaLetra: "13px",
  notaAltura: "18px",
  notaEspaco: "-0.35px",
  /** "Somente leitura", embaixo do nome do campo travado. */
  leituraLetra: "12px",
  /** A ação de texto à direita ("Adicionar", "Editar", "Tirar") e o asterisco do obrigatório. */
  acaoLetra: "14px",
  reqLetra: "14px",
  /** Observações: entrelinha e altura mínima do texto. */
  longoAltura: "24px",
  longoMinimo: "74px",
  /** A divisão da linha é pelo texto: o nome ocupa de 30% a 57% e o valor fica com o resto (43% a 70%). */
  minNome: "30%",
  baseNome: "43%",
  maxNome: "57%",
  minValor: "43%",
  maxValor: "70%",
  /** O que a pessoa digitou ou escolheu é forte; o vazio e o só de leitura têm peso normal (D-PROD-653). */
  valorPeso: "600",
  /** A cápsula cinza do número (digitar): altura e largura mínima. */
  numeroAltura: "38px",
  numeroMinimo: "104px",
  /** A setinha ›, do tamanho da do iPhone: desenho de 7 × 12 encostado na margem da linha, 12 px depois do valor (7 + 12 = 19). */
  setaLargura: "7px",
  setaAltura: "12px",
  setaEspaco: "19px",
  /** O traço da setinha, no desenho de 24 × 24 do ícone: na tela dá 2 px, como no iPhone. */
  setaTraco: "2.4",
  /** Interruptor: 62 × 28, com o botão de 36 × 24. */
  chaveLargura: "62px",
  chaveAltura: "28px",
  chaveBola: "36px",
});

/** O traço da setinha › (o mesmo de `setaTraco`; quem manda na tela é o estilo, que passa por cima da regra geral dos ícones). */
export const TRACO_DA_SETA = 2.4;
/**
 * O recorte do desenho da setinha: só a seta com o traço dela (6 × 12 do ícone + 1,2 de cada lado), sem a sobra em
 * volta que o ícone traz. Assim o desenho ocupa a caixa de 7 × 12 inteira e a ponta encosta na margem da linha
 * (16 px da borda do cartão), como no iPhone.
 */
export const RECORTE_DA_SETA = "7.8 4.8 8.4 14.4";

/**
 * O que aparece no campo VAZIO. Nada de exemplo comprido dentro do campo ("Ex.: Sal mineral…"): sempre uma destas.
 */
export const VAZIO_DO_MODELO = Object.freeze({
  digitar: "Digitar",
  escolher: "Selecionar",
  decimal: "0,00",
  adicionar: "Adicionar",
  semValor: "—",
  nadaAchado: "Nenhum resultado",
});

/**
 * As AÇÕES de texto do modelo (azuis): o mesmo texto em toda tela.
 * `limpar`: dentro do menu e da lista do campo opcional que já tem valor (não existe ✕ na linha).
 * `recolher` / `expandir`: à direita do nome das Observações. `tirarFoto` / `daGaleria`: de onde vem a foto.
 */
export const ACOES_DO_MODELO = Object.freeze({
  limpar: "Limpar seleção",
  recolher: "Recolher",
  expandir: "Expandir",
  tirarFoto: "Tirar foto",
  daGaleria: "Escolher da galeria",
});

/**
 * Até que largura a tela é "celular". É a MESMA consulta de `useCelular` (quem decide o desenho das peças) e do
 * CSS do modelo (`@media (max-width: 639px)`); o teste confere os três.
 */
export const LARGURA_DO_CELULAR = 639;
export const CONSULTA_DO_CELULAR = `(max-width: ${LARGURA_DO_CELULAR}px)`;

/**
 * Onde o CARTÃO do modelo já existe no motor. `.b1l-grupo` é o cartão do modelo (telas novas e peças comuns);
 * os outros são a grade de campos do motor de cadastro e o formulário do editor do mapa (um cartão só), que no celular viram o cartão sem ninguém escrever nada
 * na tela: a linha (`B1Linha`) acha a grade onde está e marca (`src/lib/base1/lugarDaLinha.js`).
 * Tela nova NÃO entra nesta lista: usa `B1LinhasGrupo`.
 */
export const CARTOES_DO_MOTOR = Object.freeze([".b1l-grupo", ".mg-b1-form-grid", "form.mk-mapa-form"]);

/**
 * Onde a subida da linha PARA: daqui para fora não é mais a tela do formulário (a janela, a folha, a página).
 * O que rola (a "tela") é achado sozinho; estes são só o limite de segurança.
 */
export const LIMITES_DA_TELA = Object.freeze(['[role="dialog"]', ".mk-ll-dlg", ".mk-sheet", "main", "#root", "body"]);

/** Cores por papel (tema claro). Escuro e "aumentar contraste" ficam no CSS. */
export const CORES_DO_MODELO = Object.freeze({
  fundoTela: "rgb(242, 242, 247)",
  fundoCartao: "rgb(255, 255, 255)",
  rotulo: "rgb(0, 0, 0)",
  secundario: "rgb(108, 108, 114)",
  valor: "rgb(28, 28, 30)",
  vazio: "rgb(108, 108, 114)",
  campo: "rgb(236, 238, 243)",
  foco: "rgb(239, 253, 243)",
  seta: "rgb(120, 120, 128)",
  divisoria: "rgb(231, 231, 232)",
  toque: "rgb(229, 229, 234)",
  acao: "rgb(0, 122, 255)",
  acento: "rgb(52, 199, 89)",
  chaveDesligada: "rgb(197, 197, 200)",
  erro: "rgb(194, 45, 40)",
  aviso: "rgb(255, 141, 40)",
});

/** Regras do modelo (o que o CSS e as peças fazem). Texto para quem constrói tela nova. */
export const REGRAS_DO_MODELO = Object.freeze([
  "Letra do aparelho (a do sistema), 17/22, espaço −0,35; título da tela 17 seminegrito.",
  "Topo: ✕ ou ‹ à esquerda, título e subtítulo no meio, ✓ verde à direita. Salvar é sempre o ✓ do topo.",
  "Corpo: título do grupo (17 seminegrito, cinza) 6 px acima do cartão; cartão branco de canto 25 a 16 px da borda; 35 px entre cartões; explicação 13 px cinza, 8 px abaixo do cartão.",
  "Linha: 52 px no mínimo, 14 px em cima e embaixo; nome preto à esquerda (30% a 57%), valor à direita: escuro e forte quando preenchido, cinza quando vazio ou travado; os dois quebram em quantas linhas precisarem, sem reticências (72, 94, 116 px…).",
  "Vazio: 'Digitar' (texto), 'Selecionar' (escolha), '0,00' (decimal), 'Adicionar' (foto). Nunca exemplo comprido dentro do campo.",
  "Sinal do campo, à direita: lápis (digitar, some quando preenchido), setinha › (escolher), calendário e relógio (data e hora), '=' (calculado), cadeado (travado).",
  "Número de digitar: cápsula cinza sem borda, contorno verde na digitação, sem botões de mais e menos. O limite fica embaixo do nome ('Tem 60 · ficam 55'); passou, avisa em vermelho ('Só tem 60').",
  "A linha em que se está digitando fica com o fundo verde bem claro e um traço verde na beirada.",
  "Escolha: setinha › cinza à direita, sempre (não existe ✕ na linha); tocar abre o MENU colado na linha (✓ na escolhida, 'Pesquisar' em cima); 'Pesquisar' abre a LISTA em folha. A pesquisa não liga para acento nem maiúscula.",
  "Campo opcional com valor: 'Limpar seleção' (azul) é a primeira opção do menu e da lista. Campo obrigatório não limpa.",
  "Número decimal com unidade: a unidade fica ao lado do valor ('0,00 kg', '0,00 ha'), fora do nome do campo.",
  "Foto: nome à esquerda e 'Adicionar' (azul) à direita; pergunta se é da câmera ou da galeria.",
  "Marcar várias: caixa quadrada à direita, verde quando marcada; confirma no ✓.",
  "Poucas opções (Sim/Não, tipo): também é linha de escolha com menu, nunca botões lado a lado.",
  "Ação (adicionar, editar, tirar): azul. Campo travado: 'Somente leitura' embaixo do nome.",
  "Observações: nome em cima com 'Recolher' (azul) à direita, texto embaixo que cresce sozinho (mínimo 74 px), contador embaixo à direita. Recolhido vira uma linha com 'Expandir'.",
  "Interruptor: 62 × 28, verde ligado, cinza desligado.",
  "Erro: nome e mensagem em vermelho, com o símbolo (nunca só pela cor).",
  "Nome que vem do cadastro em maiúsculas aparece em escrita normal (códigos com número ficam).",
  "Toda linha do celular é a peça `B1Linha`; todo cartão é `.b1l-grupo` (ou a grade do motor marcada pela linha). Não existe ajuste por tela.",
  "Tela nova: B1LinhasTela, B1LinhasGrupo, B1Linha, B1LinhaEscolha, B1Escolha. Não desenhe cartão, linha, lista ou menu próprios.",
]);

const kebab = (/** @type {string} */ s) => s.replace(/[A-Z]/g, (l) => `-${l.toLowerCase()}`);
/** As medidas como variáveis CSS: `{ "--b1l-linha": "52px", ... }`. */
export function variaveisDoModelo() {
  /** @type {Record<string, string>} */
  const saida = {};
  for (const [chave, valor] of Object.entries(MEDIDAS_DO_MODELO)) saida[`--b1l-${kebab(chave)}`] = valor;
  return saida;
}
