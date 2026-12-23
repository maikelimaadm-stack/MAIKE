import React, { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import B1Linha, { B1Conteudo } from "@/components/cadastro/base1/B1Linha";
import { useCelular } from "@/components/common/MobileSheet";
import { CHAVE_DO_USO, imagemDoArquivo, usoDoStudio } from "@/services/usoDoStudioService";
import { blobDoDataUrl } from "@/lib/arquivos/conteudoBinario";
import { t } from "@/lib/i18n";

/** O quadro tem sempre este tamanho por dentro: girar o aparelho muda só o desenho na tela, e nada do que foi assinado se perde. */
const LARGURA = 1000;
const ALTURA = 450;
/** Tinta escura em papel branco, para se ler igual no tema claro, no escuro e no papel. */
const [TINTA, PAPEL, TRACO] = ["#1b1b1b", "#ffffff", 5];
/** Um toque sem querer não é uma assinatura: precisa ter riscado pelo menos isto. */
const RISCO_MINIMO = 60;

/** @param {CanvasRenderingContext2D|null|undefined} ctx */
const papelEmBranco = (ctx) => { if (ctx) { ctx.fillStyle = PAPEL; ctx.fillRect(0, 0, LARGURA, ALTURA); } };

/**
 * O quadro de assinar com o dedo, a caneta ou o mouse. Cada risco já entrega a assinatura: quem salva sem tocar em "Pronto"
 * não a perde. @param {{ rotulo: string, aoAssinar: (png: string) => void, aoLimpar: () => void, aoTerminar: () => void, testId: string }} props
 */
function Quadro({ rotulo, aoAssinar, aoLimpar, aoTerminar, testId }) {
  const quadro = useRef(/** @type {HTMLCanvasElement|null} */ (null));
  const risco = useRef(/** @type {{ dedo: number, x: number, y: number }|null} */ (null));
  const riscado = useRef(0);
  useEffect(() => { papelEmBranco(quadro.current?.getContext("2d")); quadro.current?.focus({ preventScroll: true }); }, []);

  const riscarAte = (/** @type {{ clientX: number, clientY: number }} */ e) => {
    const de = risco.current;
    const ctx = quadro.current?.getContext("2d");
    const area = quadro.current?.getBoundingClientRect();
    if (!de || !ctx || !area) return;
    const x = ((e.clientX - area.left) * LARGURA) / (area.width || LARGURA);
    const y = ((e.clientY - area.top) * ALTURA) / (area.height || ALTURA);
    if (!Number.isNaN(de.x)) riscado.current += Math.hypot(x - de.x, y - de.y);
    Object.assign(ctx, { strokeStyle: TINTA, lineWidth: TRACO, lineCap: "round", lineJoin: "round" });
    ctx.beginPath();
    ctx.moveTo(Number.isNaN(de.x) ? x : de.x, Number.isNaN(de.y) ? y : de.y);
    ctx.lineTo(x, y);
    ctx.stroke();
    Object.assign(de, { x, y });
  };
  const comecar = (/** @type {React.PointerEvent<HTMLCanvasElement>} */ e) => {
    // Um dedo por vez: a palma apoiada não risca por cima.
    if (risco.current || e.button > 0) return;
    risco.current = { dedo: e.pointerId, x: NaN, y: NaN };
    // Sair do quadro no meio do risco não o interrompe.
    e.currentTarget.setPointerCapture?.(e.pointerId);
    riscarAte(e);
  };
  const seguir = (/** @type {React.PointerEvent<HTMLCanvasElement>} */ e) => {
    if (risco.current?.dedo !== e.pointerId) return;
    const pontos = e.nativeEvent.getCoalescedEvents?.() ?? [];
    for (const p of pontos.length ? pontos : [e]) riscarAte(p);
  };
  const terminar = (/** @type {React.PointerEvent<HTMLCanvasElement>} */ e) => {
    if (risco.current?.dedo !== e.pointerId) return;
    risco.current = null;
    if (quadro.current && riscado.current >= RISCO_MINIMO) aoAssinar(quadro.current.toDataURL("image/png"));
  };
  const limpar = () => {
    risco.current = null;
    riscado.current = 0;
    papelEmBranco(quadro.current?.getContext("2d"));
    aoLimpar();
  };
  return (
    <>
      <canvas
        ref={quadro}
        width={LARGURA}
        height={ALTURA}
        className="mk-studio__assinatura is-quadro"
        role="img"
        tabIndex={0}
        aria-label={t("studio.quadroDaAssinatura", "{{rotulo}}: quadro para assinar com o dedo, a caneta ou o mouse. Delete limpa.", { rotulo })}
        onPointerDown={comecar}
        onPointerMove={seguir}
        onPointerUp={terminar}
        onPointerCancel={terminar}
        onKeyDown={(e) => { if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); limpar(); } }}
        data-testid={`${testId}-quadro`}
      />
      <div className="mk-studio__acoes">
        <button type="button" className="tb-btn tb-btn-gray" onClick={limpar} data-testid={`${testId}-limpar`}>{t("common.limpar", "Limpar")}</button>
        <button type="button" className="tb-btn tb-btn-green" onClick={aoTerminar} data-testid={`${testId}-pronto`}>{t("studio.assinaturaPronta", "Pronto")}</button>
      </div>
    </>
  );
}

/**
 * O campo Assinatura (D-PROD-779): um PNG, guardado, enviado e lido pelo mesmo caminho da foto.
 * @param {{ campo: any, onChange: (v: any) => void, uso: import("./CamposEmUso").EmUso }} props
 */
export default function CampoDeAssinatura({ campo, onChange, uso }) {
  const celular = useCelular();
  const [assinando, setAssinando] = useState(false);
  const abrir = useRef(/** @type {HTMLButtonElement|null} */ (null));
  const arquivo = campo.valor?.[0] ?? null;
  const testId = `uso-${campo.id}`;
  const imagem = useQuery({
    queryKey: [CHAVE_DO_USO, "imagem", uso.quem.usuario.id, arquivo?.arquivo_id ?? ""], queryFn: () => imagemDoArquivo(uso, arquivo),
    // O arquivo nunca muda; o que não veio (sem internet) é pedido de novo quando o sinal volta.
    enabled: Boolean(arquivo) && !assinando, staleTime: (q) => (q.state.data ? Infinity : 0),
  }).data;

  const assinar = (/** @type {string} */ png) => {
    const conteudo = blobDoDataUrl(png);
    if (!conteudo) return;
    const { valor, arquivo: novo } = usoDoStudio.novaFoto(conteudo, "assinatura.png");
    uso.aoIncluirFoto({ ...novo, conteudo });
    onChange([valor]);
  };
  const pronto = () => { setAssinando(false); window.setTimeout(() => abrir.current?.focus(), 0); };
  const situacao = arquivo ? t("studio.assinado", "Assinado") : campo.editavel ? "" : t("studio.semAssinatura", "Sem assinatura");
  return (
    <>
      {celular ? <B1Linha rotulo={campo.rotulo} obrigatorio={campo.obrigatorio} valor={situacao} cinza erro={Boolean(campo.erro)} nota={campo.erro ?? campo.ajuda ?? null} /> : null}
      <B1Conteudo classeNoComputador="col-span-12 mk-studio__fotos" role="group" aria-label={campo.rotulo} data-testid={testId}>
        {celular ? null : <span className="mk-studio__fotos-nome">{campo.rotulo}{campo.obrigatorio ? <span className="req">{"\u00A0*"}</span> : null}{situacao ? <small>{situacao}</small> : null}</span>}
        {assinando ? <Quadro rotulo={campo.rotulo} aoAssinar={assinar} aoLimpar={() => onChange(null)} aoTerminar={pronto} testId={testId} /> : null}
        {!assinando && arquivo ? (imagem
          ? <img src={imagem} alt={campo.rotulo} className="mk-studio__assinatura" data-testid={`${testId}-imagem`} />
          : <p className="mk-studio__nota">{t("studio.assinaturaForaDoAparelho", "A assinatura existe, mas não está neste aparelho. Ela aparece quando houver internet.")}</p>) : null}
        {campo.editavel && !assinando ? (
          <div className="mk-studio__acoes">
            <button ref={abrir} type="button" className="tb-btn tb-btn-gray" onClick={() => setAssinando(true)} data-testid={`${testId}-assinar`}>
              {arquivo ? t("studio.assinarDeNovo", "Assinar de novo") : t("studio.assinar", "Assinar")}
            </button>
            {arquivo ? <button type="button" className="tb-btn tb-btn-gray" onClick={() => onChange(null)}>{t("common.limpar", "Limpar")}</button> : null}
          </div>
        ) : null}
        {!celular && campo.erro ? <p className="mg-b1-field-msg" role="alert">{campo.erro}</p> : null}
        {!celular && campo.ajuda && !campo.erro ? <p className="mk-studio__nota">{campo.ajuda}</p> : null}
      </B1Conteudo>
    </>
  );
}
