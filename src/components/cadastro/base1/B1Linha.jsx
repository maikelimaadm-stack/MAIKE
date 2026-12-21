import React from "react";
import { ICONE_DA_ACAO, ICONE_DO_CONTROLE, ICONE_DO_STATUS } from "@/lib/icones/iconesDoSistema";
import { useCelular } from "@/components/common/MobileSheet";
import { marcarLugarDaLinha, marcarNoFimDoCartao } from "@/lib/base1/lugarDaLinha";
import { ACOES_DO_MODELO, RECORTE_DA_SETA, TRACO_DA_SETA, VAZIO_DO_MODELO } from "@/lib/base1/modeloMobile";
import { ContextoDaLinha } from "@/lib/base1/contextoDaLinha";
import { ehCaixaDecimal, unidadeDoNome } from "@/lib/base1/unidadeDoCampo";

// R17: os ícones vêm da biblioteca única.
const SetaAbrir = ICONE_DO_CONTROLE.seguinte.web;
const Alerta = ICONE_DO_STATUS.erro.web;
/** O sinal do campo (D-PROD-653): diz se é para digitar, se é data ou hora, ou se está travado. */
const SINAIS = Object.freeze({ digitar: ICONE_DO_CONTROLE.digitar.web, data: ICONE_DO_CONTROLE.data.web, hora: ICONE_DO_CONTROLE.hora.web, trava: ICONE_DO_STATUS.travado.web });

/** Caixa de número (inteiro ou decimal): ganha a cápsula de digitar. */
const ehCaixaDeNumero = (/** @type {HTMLInputElement} */ caixa) => caixa.type === "number" || /^(decimal|numeric)$/.test(caixa.getAttribute("inputmode") || "");
/** Travado de verdade: só o campo. O registro inteiro em leitura (`fieldset` desligado) não enche a tela de cadeados. */
const ehTravada = (/** @type {any} */ caixa) => Boolean(caixa.disabled || caixa.readOnly) && !caixa.closest("fieldset:disabled");
const soDeLeitura = (/** @type {any} */ caixa) => Boolean(caixa.disabled || caixa.readOnly || caixa.closest("fieldset:disabled"));

/** O que a linha avisa ao controle de dentro (a escolha só oferece "Limpar seleção" no campo opcional). */
const LINHA_OPCIONAL = Object.freeze({ obrigatorio: false });
const LINHA_OBRIGATORIA = Object.freeze({ obrigatorio: true });

/** A setinha › do modelo, do tamanho da do iPhone: desenho de 7 × 12 (o estilo dá o tamanho, o lugar e o traço), só a seta. */
function Seta() {
  return <SetaAbrir size={12} viewBox={RECORTE_DA_SETA} strokeWidth={TRACO_DA_SETA} className="b1l__seta" aria-hidden />;
}

/**
 * O texto do campo de ESCOLHA vazio. Pedido genérico da tela ("Escolher o produto", "— Selecione —", "Buscar…")
 * vira o do modelo ("Selecionar"); texto com sentido ("Nenhum", "O mesmo da atividade") fica como a tela mandou.
 * Travado e vazio não convida a tocar: "—".
 * @param {React.ReactNode} vazio @param {boolean} [travado]
 */
export function textoDeEscolhaVazia(vazio, travado = false) {
  const texto = typeof vazio === "string" ? vazio.trim() : vazio;
  const generico = !texto || (typeof texto === "string" && /^[—–\-\s]*(selecion|escolh|busc|pesquis)/i.test(texto));
  if (!generico) return texto;
  return travado ? VAZIO_DO_MODELO.semValor : VAZIO_DO_MODELO.escolher;
}

/** O que a linha mostra na caixa de digitar vazia: "0,00" no número decimal, "Digitar" no resto. */
const textoDeDigitarVazio = (/** @type {HTMLInputElement} */ caixa) => (ehCaixaDecimal(caixa) ? VAZIO_DO_MODELO.decimal : VAZIO_DO_MODELO.digitar);

/**
 * MODELO BASE1 DO CELULAR — A LINHA. A ÚNICA peça que desenha uma linha de formulário no celular.
 *
 * Todo campo do sistema no celular passa por aqui: cadastro (`B1Field`), lançamento (`LancField`), atividades e
 * máquinas (`CampoEscolha`, `CampoNumero`, `CampoTexto`), lotes (`EscolhaPasto`, `LancLoteSegmento`, linhas de
 * categoria), entrada de animais, resumos. Mudou aqui (ou no bloco "3. O MODELO" do CSS), mudou em todas as telas.
 * Não existe ajuste por tela: se uma tela sair diferente, o defeito é desta peça.
 *
 * Desenho: o NOME à esquerda, em preto (de 30% a 57% da linha, conforme o texto) e o VALOR à direita (escuro; vazio ou
 * travado, cinza), com o sinal do que fazer: lápis, setinha, calendário, "=" ou cadeado; número tem cápsula.
 * Os dois quebram em quantas linhas precisarem, sem reticências: a altura da linha é a do texto maior.
 * Campo vazio diz "Digitar", "Selecionar" (escolha, data e hora) ou "0,00" (nunca o exemplo próprio de cada campo). Medidas em
 * `src/lib/base1/modeloMobile.js`.
 *
 * Número decimal com unidade: o nome que traz a unidade no fim ("Peso médio (kg)") sai sem ela e a unidade vai para
 * o lado do valor ("0,00 kg"), sozinha (`src/lib/base1/unidadeDoCampo.js`). A linha cujo nome não é o do campo (a
 * linha de item: o nome é a categoria, o produto) diz a unidade em `unidade="kg"`.
 * Texto longo (Observações): o nome em cima com "Recolher" à direita; recolhido, vira uma linha com "Expandir".
 *
 * Três jeitos de usar:
 *  1. Só leitura / navegação:  <B1Linha rotulo="Implemento" valor="Grade" />
 *  2. Linha que é um botão:     <B1Linha rotulo="Máquina" valor={nome} vazio="Escolher" seta="escolher" aoTocar={abrir} />
 *  3. Com um controle dentro:   <B1Linha rotulo="Sigla" htmlFor={id}><input id={id} … /></B1Linha>
 *     (caixa de digitar, data, chave, texto longo, ou o valor de escolha `B1ValorEscolha`).
 *
 * O `tipo` ("longo" = nome em cima e texto embaixo; "chave" = liga/desliga) é descoberto sozinho pelo controle
 * que vier dentro; só passe quando quiser forçar.
 *
 * @param {{
 *   rotulo: React.ReactNode, detalhe?: React.ReactNode, detalheAlerta?: boolean, obrigatorio?: boolean, erro?: boolean|string|null,
 *   nota?: React.ReactNode, travado?: boolean, tipo?: "auto"|"linha"|"longo"|"chave"|"data"|"item",
 *   valor?: React.ReactNode, vazio?: React.ReactNode, cinza?: boolean, seta?: "escolher"|"abrir"|null, unidade?: string,
 *   aoTocar?: (() => void)|null, htmlFor?: string, idMensagem?: string, testId?: string, className?: string,
 *   linhaRef?: React.Ref<any>, antes?: React.ReactNode, children?: React.ReactNode, [k: string]: any
 * }} props
 */
export default function B1Linha({
  rotulo,
  detalhe = null,
  detalheAlerta = false,
  obrigatorio = false,
  erro = false,
  nota = null,
  travado = false,
  tipo = "auto",
  valor = undefined,
  vazio = "",
  cinza = false,
  seta = null,
  unidade: unidadeDaTela = undefined,
  aoTocar = null,
  htmlFor = undefined,
  idMensagem = undefined,
  testId = undefined,
  className = "",
  linhaRef = undefined,
  antes = null,
  children = undefined,
  ...resto
}) {
  const temControle = children !== undefined && children !== null && children !== false;
  const ehBotao = typeof aoTocar === "function" && !temControle;
  const ctlRef = React.useRef(/** @type {HTMLDivElement|null} */ (null));
  const rotRef = React.useRef(/** @type {HTMLElement|null} */ (null));
  const raizRef = React.useRef(/** @type {HTMLElement|null} */ (null));
  const juntarRaiz = React.useCallback(
    (/** @type {HTMLElement|null} */ el) => {
      raizRef.current = el;
      if (typeof linhaRef === "function") linhaRef(el);
      else if (linhaRef) /** @type {any} */ (linhaRef).current = el;
    },
    [linhaRef],
  );
  // O LUGAR da linha: no celular, ela marca o cartão e a tela onde está, e o CSS do modelo desenha pelas marcas
  // (cartão, bordas de 8 px, fundo). É isso que deixa toda tela igual sem ajuste por tela.
  const celular = useCelular();
  React.useLayoutEffect(() => (celular ? marcarLugarDaLinha(raizRef.current) : undefined), [celular]);
  const [espelho, setEspelho] = React.useState("");
  const [exemplo, setExemplo] = React.useState("");
  const [achado, setAchado] = React.useState(/** @type {"linha"|"longo"|"chave"|"data"} */ ("linha"));
  const tipoFinal = tipo === "auto" ? achado : tipo;
  // Texto longo (Observações): "letras|limite|travado", para o "Digitar" do vazio e o contador.
  const [longo, setLongo] = React.useState("");
  // Data e hora sem valor: "vazia" diz "Selecionar"; "travada" (só de leitura) diz "—". Com valor: "".
  const [dataVazia, setDataVazia] = React.useState(/** @type {""|"vazia"|"travada"} */ (""));
  /** Lê a caixa de data ou de hora da linha (se for esse o controle). */
  const lerData = (/** @type {Element|null} */ dentro) => {
    const caixa = /** @type {HTMLInputElement|null} */ (dentro?.querySelector(CAIXA_DE_DATA) ?? null);
    const como = caixa && !caixa.value ? (caixa.disabled || caixa.readOnly ? "travada" : "vazia") : "";
    setDataVazia((a) => (a === como ? a : como));
  };
  // Observações recolhidas (só o nome e "Expandir"). Com erro, a linha abre sozinha.
  const [recolhido, setRecolhido] = React.useState(false);
  // A unidade do número decimal ("kg"): sai do nome e vai para o lado do valor. "": o campo não tem, ou a tela já a
  // desenha ao lado da caixa (aí só o nome perde a unidade repetida).
  const [unidade, setUnidade] = React.useState(/** @type {{ texto: string, daLinha: boolean }} */ ({ texto: "", daLinha: false }));
  // Como o campo se apresenta: o sinal à direita e se é número ("solto" = a caixa mora direto na linha).
  const [cara, setCara] = React.useState("||");

  /** Texto longo cresce sozinho com o que foi escrito (a altura mínima é do estilo). */
  const lerTextoLongo = (/** @type {HTMLTextAreaElement} */ area) => {
    area.style.setProperty("height", "auto", "important");
    area.style.setProperty("height", `${area.scrollHeight}px`, "important");
    const info = `${area.value.length}|${area.maxLength > 0 ? area.maxLength : ""}|${area.disabled || area.readOnly ? 1 : 0}`;
    setLongo((a) => (a === info ? a : info));
  };

  /** A caixa de digitar de UMA linha que mora nesta linha (se for esse o controle). Senha nunca é espelhada. */
  const caixaDeDigitar = () => {
    const el = ctlRef.current;
    if (!el || el.querySelector('[role="combobox"], [role="switch"], textarea, select, .b1l__botao, .mg-dp-field')) return null;
    const caixas = el.querySelectorAll(CAIXA_DE_TEXTO);
    return caixas.length === 1 ? /** @type {HTMLInputElement} */ (caixas[0]) : null;
  };

  // O que tem dentro: descobre o tipo da linha e lê o texto da caixa de digitar.
  // Caixa de digitar só tem UMA linha; para o valor comprido QUEBRAR como os outros, fora da digitação quem aparece é
  // o "espelho" do texto (ou do exemplo); ao tocar, volta a caixa de digitar.
  React.useLayoutEffect(() => {
    const el = ctlRef.current;
    if (!el) return;
    const novo = el.querySelector("textarea") ? "longo" : el.querySelector('[role="switch"]') ? "chave" : el.querySelector(CAIXA_DE_DATA) ? "data" : "linha";
    setAchado((a) => (a === novo ? a : novo));
    const caixa = novo === "linha" ? caixaDeDigitar() : null;
    const v = caixa?.value ?? "";
    // Vazio: quem pode digitar vê "Digitar" (ou "0,00"); campo só de leitura vê "—". O exemplo próprio do campo não aparece.
    const ex = caixa ? (caixa.disabled || caixa.readOnly ? VAZIO_DO_MODELO.semValor : textoDeDigitarVazio(caixa)) : "";
    setEspelho((a) => (a === v ? a : v));
    setExemplo((a) => (a === ex ? a : ex));
    // A unidade: só no número decimal cujo nome a traz no fim. Se a tela já a escreve ao lado da caixa, a linha não repete.
    const doNome = caixa && ehCaixaDecimal(caixa) ? unidadeDoNome(rotulo) : null;
    const jaEscrita = doNome ? Array.from(el.querySelectorAll("span, small, b, em, abbr")).some((s) => !s.classList.contains("b1l__unid") && (s.textContent || "").trim() === doNome.unidade) : false;
    const un = { texto: doNome?.unidade ?? "", daLinha: Boolean(doNome) && !jaEscrita };
    setUnidade((a) => (a.texto === un.texto && a.daLinha === un.daLinha ? a : un));
    const campo = caixa ?? /** @type {HTMLInputElement|null} */ (el.querySelector(novo === "data" ? CAIXA_DE_DATA_DE_DIGITAR : novo === "longo" ? "textarea" : "select:not([aria-hidden=true])"));
    const digita = Boolean(campo) && novo !== "chave" && !soDeLeitura(campo);
    const sinal = campo && ehTravada(campo) ? "trava"
      : novo === "data" ? (campo && !digita ? "" : campo?.type === "time" ? "hora" : "data")
        : el.querySelector("output") ? "conta"
          : caixa && digita && !ehCaixaDeNumero(caixa) ? "digitar" : "";
    const numero = caixa && digita && ehCaixaDeNumero(caixa) ? (caixa.parentElement === el ? "direto" : "dentro") : "";
    const nova = `${sinal}|${numero}|${digita ? 1 : ""}`;
    setCara((a) => (a === nova ? a : nova));
    const area = novo === "longo" ? el.querySelector("textarea") : null;
    if (area) lerTextoLongo(area);
    lerData(novo === "data" ? el : null);
  });

  // A DIVISÃO da linha é pelo texto. O nome mede, uma vez por texto, a largura dele inteiro (numa linha só) e a da
  // maior palavra, e entrega as duas ao estilo: o nome nunca quebra no meio de uma palavra e, enquanto couber em 43%
  // da linha, fica inteiro numa linha (quem quebra é o valor). O resto da conta é do estilo (bloco 3.2).
  // (guarda o texto E o elemento medido: quando o nome troca de elemento — vira `label` ao receber o `for` — mede de novo)
  const nomeMedido = React.useRef(/** @type {{ el: HTMLElement|null, texto: string }} */ ({ el: null, texto: "" }));
  const medirNome = React.useCallback(() => {
    const el = rotRef.current;
    const nome = /** @type {HTMLElement|null} */ (el?.firstElementChild ?? null);
    if (!el || !nome) return;
    // fora da tela (a janela ainda fechada) ou num lugar que não desenha: não há o que medir; mede quando aparecer
    if (el.offsetWidth <= 0) return;
    const letras = nome.textContent || "";
    const texto = `${letras}|${el.clientHeight > 0 ? 1 : 0}`;
    if (texto === nomeMedido.current.texto && el === nomeMedido.current.el) return;
    // Mede com uma sonda dentro do nome (mesma letra, numa linha só) e pela largura de desenho (`offsetWidth`): a conta
    // não muda com a janela que abre crescendo (a animação com escala engana a medida pelo retângulo na tela).
    const sonda = document.createElement("span");
    sonda.setAttribute("aria-hidden", "true");
    sonda.style.cssText = "position:absolute;left:0;top:0;visibility:hidden;white-space:nowrap;pointer-events:none";
    nome.appendChild(sonda);
    sonda.textContent = letras;
    const inteiro = sonda.offsetWidth;
    let maior = 0;
    // só o espaço comum separa palavras (o asterisco do obrigatório vai colado na última por um espaço que não quebra)
    for (const palavra of letras.split(/[ \t\n]+/)) {
      if (!palavra) continue;
      sonda.textContent = palavra;
      maior = Math.max(maior, sonda.offsetWidth);
    }
    nome.removeChild(sonda);
    if (inteiro <= 0) return;
    nomeMedido.current = { el, texto };
    el.style.setProperty("--b1l-nome-inteiro", `${inteiro + 1}px`);
    el.style.setProperty("--b1l-nome-palavra", `${maior + 1}px`);
  }, []);

  // Nome em duas linhas: a caixa do nome encolhe até a linha mais larga do texto, para não sobrar um vão entre o
  // nome e o valor (o navegador deixaria a caixa na largura máxima).
  const ajustarNome = React.useCallback(() => {
    const el = rotRef.current;
    const nome = el?.firstElementChild;
    if (!el || !nome) return;
    if (el.style.width) el.style.width = "";
    medirNome();
    if (tipoFinal === "longo" || tipoFinal === "item" || nome.nextElementSibling || el.offsetHeight < 30) return;
    const faixa = document.createRange();
    if (typeof faixa.getBoundingClientRect !== "function") return;
    faixa.selectNodeContents(nome);
    // A janela que abre crescendo desenha tudo menor por um instante: a medida na tela é desfeita pela mesma escala.
    const naTela = el.getBoundingClientRect().width;
    const escala = naTela > 0 ? naTela / el.offsetWidth : 1;
    const largura = Math.ceil(faixa.getBoundingClientRect().width / (escala || 1)) + 1;
    if (largura > 0 && largura < el.offsetWidth - 2) el.style.width = `${largura}px`;
  }, [tipoFinal, medirNome]);
  React.useLayoutEffect(() => {
    ajustarNome();
  });
  // A largura da linha muda sem a linha redesenhar (a janela abrindo, o aparelho girando): mede de novo.
  React.useEffect(() => {
    const linha = rotRef.current?.parentElement;
    if (!linha || typeof ResizeObserver === "undefined") return undefined;
    let larguraVista = linha.clientWidth;
    const olho = new ResizeObserver(() => {
      if (linha.clientWidth === larguraVista) return;
      larguraVista = linha.clientWidth;
      ajustarNome();
    });
    olho.observe(linha);
    return () => olho.disconnect();
  }, [ajustarNome]);

  // O espelho vale na linha comum e na linha de item (categoria com peso): o vazio é o do modelo ("0,00"), nunca um
  // número de exemplo, que em cinza passaria por valor preenchido.
  const comEspelho = temControle && (tipoFinal === "linha" || tipoFinal === "item") && Boolean(espelho || exemplo);
  const [sinalAchado, numero, digita] = cara.split("|");
  const sinal = travado ? "trava" : !temControle ? "" : sinalAchado === "digitar" && espelho ? "" : sinalAchado;
  const Sinal = SINAIS[/** @type {keyof typeof SINAIS} */ (sinal)];
  const [longoLetras, longoLimite, longoTrava] = longo.split("|");
  const longoVazio = longo !== "" && longoLetras === "0";
  const longoTravado = longoTrava === "1";
  const ehLongo = tipoFinal === "longo";
  // Observações é o último campo do cartão onde está (no celular; a ordem dos campos da tela não muda).
  const ehObservacoes = ehLongo && typeof rotulo === "string" && /^observa(ção|ções)$/i.test(rotulo.trim());
  React.useLayoutEffect(() => (celular && ehObservacoes ? marcarNoFimDoCartao(raizRef.current) : undefined), [celular, ehObservacoes]);
  // Recolhido: só o nome e "Expandir". O texto continua lá (só não aparece); com erro a linha fica aberta.
  const fechado = ehLongo && recolhido && !erro;
  const letrasEscritas = Number(longoLetras) || 0;
  const contagem = longoLimite ? `${letrasEscritas} / ${longoLimite}` : `${letrasEscritas} ${letrasEscritas === 1 ? "caractere" : "caracteres"}`;
  // A unidade do número decimal sai do nome ("Peso médio (kg)" → "Peso médio") e fica ao lado do valor.
  const nomeSemUnidade = unidade.texto && tipoFinal === "linha" ? unidadeDoNome(rotulo)?.nome : undefined;
  const caixaSoDeLeitura = exemplo === VAZIO_DO_MODELO.semValor;
  const unidadeEscrita = unidadeDaTela || (nomeSemUnidade && unidade.daLinha ? unidade.texto : "");
  const unidadeAoLado = Boolean(unidadeEscrita) && comEspelho && !(caixaSoDeLeitura && !espelho);
  const mensagem = typeof erro === "string" && erro && erro !== "true" ? erro : erro ? "Campo obrigatório" : "";
  // "Obrigatório" / "Campo obrigatório" já está dito na linha (nome em vermelho + símbolo): o texto embaixo só aparece
  // quando explica outra coisa (ex.: "CNPJ inválido"). Para o leitor de tela a mensagem existe sempre.
  const mensagemVisivel = Boolean(mensagem) && !/^(campo\s+)?obrigat[óo]ri[oa]\.?$/i.test(mensagem.trim());
  const semValor = valor === undefined || valor === null || valor === "" || valor === false;

  /** Tocar em qualquer lugar da linha que não seja um controle leva ao controle (a linha inteira responde ao toque). */
  const tocarNaLinha = (/** @type {React.MouseEvent} */ e) => {
    const tocado = /** @type {HTMLElement} */ (e.target);
    if (fechado) {
      // Observações recolhidas: tocar em qualquer lugar da linha abre (o botão "Expandir" já faz isso sozinho).
      if (!tocado.closest("button")) setRecolhido(false);
      return;
    }
    const nome = tocado.closest("label");
    if (nome) {
      // O nome do campo já leva ao controle quando aponta para ele (`for`); quando não aponta para nada desta linha
      // (campo de escolha sem `id`), a linha leva, como em qualquer outro lugar dela.
      const id = nome.getAttribute("for");
      const dele = id ? document.getElementById(id) : nome.querySelector("button, input, textarea, select");
      if (dele && e.currentTarget.contains(dele)) return;
    } else if (tocado.closest("button, input, textarea, select, a, [role='switch'], [role='combobox']")) return;
    const alvo = /** @type {HTMLElement|null} */ (
      ctlRef.current?.querySelector("button:not([disabled]), input:not([disabled]):not([type=hidden]), textarea:not([disabled]), select:not([disabled])")
    );
    if (!alvo) return;
    if (alvo.tagName === "BUTTON") alvo.click();
    else alvo.focus();
  };

  const classes = [
    "b1l",
    tipoFinal === "longo" && "b1l--longo",
    tipoFinal === "chave" && "b1l--chave",
    tipoFinal === "data" && "b1l--data",
    tipoFinal === "item" && "b1l--item",
    fechado && "is-recolhido",
    tipoFinal === "data" && dataVazia && "is-data-vazia",
    unidadeAoLado && "tem-unidade",
    !ehBotao && "b1l--fixa",
    erro && "is-erro",
    travado && "is-travado",
    sinal === "trava" && "tem-trava",
    temControle && numero && "b1l--numero",
    temControle && numero === "direto" && "is-direto",
    temControle && digita && "b1l--digita",
    comEspelho && "tem-espelho",
    className,
  ]
    .filter(Boolean)
    .join(" ");

  const Raiz = /** @type {any} */ (ehBotao ? "button" : "div");
  const Rot = /** @type {any} */ (htmlFor && !ehBotao ? "label" : "span");
  const nomeDoCampo = (
    <Rot className="b1l__rot" ref={rotRef} {...(Rot === "label" ? { htmlFor } : {})}>
      <span className="b1l__nome">
        {nomeSemUnidade ?? rotulo}
        {obrigatorio ? <span className="b1l__req">{" *"}</span> : null}
      </span>
      {travado ? <span className="b1l__leitura">Somente leitura</span> : null}
      {detalhe ? <span className={`b1l__det${detalheAlerta ? " is-alerta" : ""}`}>{detalhe}</span> : null}
      {fechado && letrasEscritas > 0 ? <span className="b1l__det">{contagem}</span> : null}
    </Rot>
  );

  return (
    <>
      <Raiz
        ref={juntarRaiz}
        className={classes}
        data-b1-linha=""
        data-testid={testId}
        aria-invalid={ehBotao && erro ? true : undefined}
        {...(ehBotao ? { type: "button", onClick: aoTocar, disabled: travado || undefined } : { onClick: temControle ? tocarNaLinha : undefined })}
        {...resto}
      >
        {antes}
        {ehLongo ? (
          // Observações: o nome em cima e, à direita dele, "Recolher" (ou "Expandir").
          <div className="b1l__cabeca">
            {nomeDoCampo}
            {erro ? (
              // com erro a linha fica aberta: no lugar da ação, o símbolo de atenção
              <Alerta size={18} className="b1l__alerta" aria-label="Falta preencher" />
            ) : (
              <button type="button" className="b1l__recolher" aria-expanded={!fechado} onClick={() => setRecolhido(!fechado)}>
                {fechado ? ACOES_DO_MODELO.expandir : ACOES_DO_MODELO.recolher}
              </button>
            )}
          </div>
        ) : (
          nomeDoCampo
        )}
        {temControle ? (
          <div
            className="b1l__ctl"
            ref={ctlRef}
            onInput={(e) => {
              if (e.target === caixaDeDigitar()) setEspelho(/** @type {HTMLInputElement} */ (e.target).value);
              else if (/** @type {HTMLElement} */ (e.target).tagName === "TEXTAREA") lerTextoLongo(/** @type {HTMLTextAreaElement} */ (e.target));
              else if (tipoFinal === "data") lerData(ctlRef.current);
            }}
          >
            {comEspelho ? (
              <span className={`b1l__texto b1l__espelho${espelho ? "" : " is-vazio"}`} aria-hidden onClick={() => caixaDeDigitar()?.focus()}>
                {espelho || exemplo}
              </span>
            ) : null}
            {tipoFinal === "data" && dataVazia ? (
              // Data e hora sem valor dizem "Selecionar" (o formato "dd/mm/aaaa" só aparece para quem vai digitar).
              <span className="b1l__texto b1l__dica-data is-vazio" aria-hidden>
                {dataVazia === "travada" ? VAZIO_DO_MODELO.semValor : VAZIO_DO_MODELO.escolher}
              </span>
            ) : null}
            {ehLongo && longoVazio ? (
              <span className="b1l__dica" aria-hidden>
                {longoTravado ? VAZIO_DO_MODELO.semValor : VAZIO_DO_MODELO.digitar}
              </span>
            ) : null}
            <ContextoDaLinha.Provider value={obrigatorio ? LINHA_OBRIGATORIA : LINHA_OPCIONAL}>{children}</ContextoDaLinha.Provider>
            {unidadeAoLado ? <span className={`b1l__unid${unidadeEscrita === "%" ? " is-colada" : ""}`}>{unidadeEscrita}</span> : null}
            {ehLongo && longoLimite && !longoTravado ? (
              <span className="b1l__conta" aria-hidden>
                {contagem}
              </span>
            ) : null}
          </div>
        ) : semValor && !vazio && !seta ? null : (
          <span className={`b1l__val${semValor ? " is-vazio" : ""}${cinza && !semValor ? " is-cinza" : ""}`}>
            <span className="b1l__texto">{semValor ? (seta ? textoDeEscolhaVazia(vazio, Boolean(travado)) : vazio) : valor}</span>
          </span>
        )}
        {erro && !ehLongo ? <Alerta size={18} className="b1l__alerta" aria-label="Falta preencher" /> : null}
        {seta ? <Seta /> : null}
        {sinal && !erro ? (
          <span className={`b1l__sinal is-${sinal}`} aria-hidden>
            {Sinal ? <Sinal size={16} /> : "="}
          </span>
        ) : null}
      </Raiz>
      {mensagem ? (
        <p id={idMensagem} className={`b1l__msg${mensagemVisivel ? "" : " is-so-leitor"}`} role="alert">
          {mensagem}
        </p>
      ) : null}
      {nota ? typeof nota === "string" ? <p className="b1l__nota">{nota}</p> : <div className="b1l__nota">{nota}</div> : null}
    </>
  );
}

/** Data e hora: controle de largura certa (o nome fica com o resto da linha). */
const CAIXA_DE_DATA = '.mg-dp-field, input[type="date"], input[type="time"], input[type="datetime-local"], input[type="month"]';

/** A caixa de verdade da data ou da hora (dentro do campo de data do sistema ou solta na linha). */
const CAIXA_DE_DATA_DE_DIGITAR = '.mg-dp-field input:not([type="hidden"]), input[type="date"], input[type="time"], input[type="datetime-local"], input[type="month"]';

/** Caixas de digitar de uma linha que podem ter o texto espelhado. Senha fica de fora (nunca aparece escrita). */
const CAIXA_DE_TEXTO =
  "input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=file]):not([type=date]):not([type=time]):not([type=password]):not([type=range]):not([type=color])";

/**
 * O VALOR DE ESCOLHA dentro de uma linha — a única peça que desenha "valor + setinha ›" de um campo que abre menu ou
 * lista (seletor, campo de busca, marcar várias, seletor paginado). Vazio diz "Selecionar".
 * A setinha fica sempre: limpar o campo opcional é por dentro do menu e da lista ("Limpar seleção", `B1Escolha`).
 * `acao`: no lugar do valor, a ação de texto azul ("Adicionar"), sem setinha.
 *
 * @param {{ texto?: React.ReactNode, vazio?: React.ReactNode, acao?: string|null, [k: string]: any }} props
 */
export const B1ValorEscolha = /** @type {React.ForwardRefExoticComponent<any>} */ (React.forwardRef(function B1ValorEscolha(/** @type {any} */ { texto = "", vazio = "", acao = null, className: _ignorada, ...props }, ref) {
  const tem = texto !== undefined && texto !== null && texto !== "" && texto !== false;
  if (acao) {
    return (
      <span className="b1l__escolha">
        <button ref={/** @type {any} */ (ref)} type="button" className="b1l__botao is-acao" {...props}>
          <span className="b1l__texto">{acao}</span>
        </button>
      </span>
    );
  }
  return (
    <span className="b1l__escolha">
      <button ref={/** @type {any} */ (ref)} type="button" className="b1l__botao" {...(tem ? {} : { "data-placeholder": "" })} {...props}>
        <span className={`b1l__texto${tem ? "" : " is-vazio"}`}>{tem ? texto : textoDeEscolhaVazia(vazio, Boolean(props.disabled))}</span>
      </button>
      {props.disabled ? null : <Seta />}
    </span>
  );
}));

const Mais = ICONE_DA_ACAO.novo.web;

/**
 * Toda peça do modelo marca o lugar dela no celular (cartão, embrulhos, tela), não só a linha: assim o embrulho que
 * guarda um título interno ou uma nota fica neutro, e a peça não ganha a margem do cartão duas vezes.
 * @returns {{ celular: boolean, ref: React.MutableRefObject<any> }}
 */
function useLugarNoModelo() {
  const ref = React.useRef(/** @type {HTMLElement|null} */ (null));
  const celular = useCelular();
  React.useLayoutEffect(() => (celular ? marcarLugarDaLinha(ref.current) : undefined), [celular]);
  return { celular, ref };
}

/**
 * Linha de AÇÃO dentro do cartão (acrescentar, incluir outro): texto verde com o "+" (vermelho com `tom="erro"`).
 * @param {{ rotulo: React.ReactNode, aoTocar: () => void, desabilitado?: boolean, tom?: "acento"|"erro", semIcone?: boolean, nota?: React.ReactNode, testId?: string }} props
 */
export function B1LinhaAcao({ rotulo, aoTocar, desabilitado = false, tom = "acento", semIcone = false, nota = null, testId = undefined }) {
  // A linha de ação também marca o lugar dela (cartão, tela): fica com a mesma borda e a mesma margem das outras linhas.
  const { ref: raiz } = useLugarNoModelo();
  return (
    <>
      <button ref={raiz} type="button" className={`b1l b1l--acao${tom === "erro" ? " is-erro" : ""}`} onClick={aoTocar} disabled={desabilitado} data-testid={testId}>
        {semIcone ? null : <Mais size={18} aria-hidden />}
        <span>{rotulo}</span>
      </button>
      {nota ? <p className="b1l__nota">{nota}</p> : null}
    </>
  );
}

/**
 * Botão de apoio dentro de um formulário (acrescentar uma linha, mostrar mais, marcar no mapa, tirar). No celular é a
 * linha de ação do modelo; no computador, o botão de sempre, que vem pronto em `noComputador`. `tom="erro"`: a ação
 * que tira ou apaga (texto vermelho).
 * @param {{ rotulo: React.ReactNode, onClick: () => void, comMais?: boolean, disabled?: boolean, tom?: "erro", testId?: string, noComputador: React.ReactNode }} props
 */
export function B1BotaoDeApoio({ rotulo, onClick, comMais = false, disabled = false, tom = undefined, testId = undefined, noComputador }) {
  const celular = useCelular();
  if (celular) return <B1LinhaAcao rotulo={rotulo} aoTocar={onClick} semIcone={!comMais} desabilitado={disabled} tom={tom} testId={testId} />;
  return <>{noComputador}</>;
}

/**
 * Título interno de um cartão: o nome de um subgrupo de linhas ("Produto 1", "Parcela 2/3", "Linha 1"). No celular é
 * o título interno do modelo, com a ação de texto à direita se houver (ex.: "Tirar"); no computador, o que vier pronto
 * em `noComputador`.
 * @param {{ titulo: React.ReactNode, acao?: { rotulo: string, onClick: () => void, tom?: "erro", ariaLabel?: string, titulo?: string, testId?: string, desabilitado?: boolean } | null,
 *   noComputador?: React.ReactNode, testId?: string }} props
 */
export function B1TituloInterno({ titulo, acao = null, noComputador = null, testId = undefined }) {
  const { celular, ref } = useLugarNoModelo();
  if (!celular) return <>{noComputador}</>;
  return (
    <div ref={ref} className={`col-span-12 b1l-secao b1l-secao--dentro${acao ? " b1l-secao--acao" : ""}`} role="heading" aria-level={3} data-testid={testId}>
      <span>{titulo}</span>
      {acao ? (
        <button type="button" className={`b1l-secao__acao${acao.tom === "erro" ? " is-erro" : ""}`} onClick={acao.onClick} disabled={acao.desabilitado} aria-label={acao.ariaLabel} title={acao.titulo} data-testid={acao.testId}>
          {acao.rotulo}
        </button>
      ) : null}
    </div>
  );
}

/**
 * Bloco de conteúdo dentro de um cartão: o que não é campo (miniaturas de fotos, uma prévia). No celular só ganha o
 * recuo do cartão; no computador é uma `div` comum com a classe de lá.
 * `className`: o arranjo do que vai dentro (ex.: "flex flex-wrap gap-2" das miniaturas), que vale nos dois.
 * @param {{ classeNoComputador?: string, className?: string, children: React.ReactNode, [k: string]: any }} props
 */
export function B1Conteudo({ classeNoComputador = "", className = "", children, ...props }) {
  const { celular, ref } = useLugarNoModelo();
  const classes = `${celular ? "col-span-12 b1l-conteudo" : classeNoComputador} ${className}`.trim();
  return <div ref={ref} className={classes} data-b1-conteudo={celular ? "" : undefined} {...props}>{children}</div>;
}

/**
 * A caixa de OBSERVAÇÕES. No celular é o texto longo do modelo (várias linhas, cresce sozinho, com "Recolher"): a
 * linha (`B1Linha`) reconhece o `textarea` e desenha o resto. No computador, a caixa de uma linha de sempre, que vem
 * pronta em `noComputador`. O valor é o mesmo texto nos dois.
 * @param {{ value?: string, onChange: (texto: string) => void, maxLength?: number, noComputador: React.ReactNode, [k: string]: any }} props
 */
export function B1CaixaDeObservacao({ value = "", onChange, maxLength = undefined, noComputador, ...props }) {
  const celular = useCelular();
  if (!celular) return <>{noComputador}</>;
  return <textarea value={value ?? ""} onChange={(e) => onChange(e.target.value)} maxLength={maxLength} rows={2} {...props} />;
}

/**
 * Texto de apoio dentro de um formulário do motor. No celular é a nota do modelo (pequena, cinza, na margem da
 * linha; vermelha com `alerta`); no computador, o parágrafo de sempre com a classe de lá.
 * @param {{ classeNoComputador: string, alerta?: boolean, children: React.ReactNode, [k: string]: any }} props
 */
export function B1TextoDeApoio({ classeNoComputador, alerta = false, children, ...props }) {
  const { celular, ref } = useLugarNoModelo();
  return <p ref={ref} className={celular ? `col-span-12 b1l-apoio${alerta ? " is-alerta" : ""}` : classeNoComputador} {...props}>{children}</p>;
}
