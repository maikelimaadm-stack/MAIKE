import React, { useRef, useState } from "react";
import B1Field, { B1_FIELD_CTL_CLS } from "@/components/cadastro/base1/B1Field";
import { B1Conteudo } from "@/components/cadastro/base1/B1Linha";
import { coordenadaEscrita, enderecoNoMapa, lerCoordenada } from "@/domain/makStudio/ponto";
import { avisar } from "@/lib/maikeConfirmar";
import { ondeRoda } from "@/lib/nativo/ondeRoda";
import { t } from "@/lib/i18n";

const CTL = B1_FIELD_CTL_CLS.replace(" uppercase", " normal-case");
/** A caixa de sempre e, embaixo, o que mais dá para fazer com o campo. @param {{ campo: any, texto: string, digitar: (v: string) => void, exemplo?: string, children: React.ReactNode } & Record<string, any>} props */
function CaixaComBotoes({ campo, texto, digitar, exemplo = undefined, children, ...resto }) {
  return (
    <>
      <B1Field label={campo.rotulo} required={campo.obrigatorio} hasValue={Boolean(texto) || !campo.editavel} locked={!campo.editavel} error={campo.erro ?? undefined} dica={campo.ajuda ?? undefined}>
        <input type="text" autoComplete="off" aria-label={campo.rotulo} className={CTL} value={texto} placeholder={exemplo} readOnly={!campo.editavel} onChange={(e) => digitar(e.target.value)} data-testid={`uso-${campo.id}`} {...resto} />
      </B1Field>
      {children ? <B1Conteudo classeNoComputador="col-span-12" className="mk-studio__conta-acoes">{children}</B1Conteudo> : null}
    </>
  );
}

/**
 * O ponto marcado: a posição do aparelho ou a coordenada digitada, com o caminho para o aplicativo de mapas do aparelho.
 * @param {{ campo: any, onChange: (v: any) => void, marcando: boolean, marcar: () => void }} props
 */
export function PontoEmUso({ campo, onChange, marcando, marcar }) {
  const [digitado, setDigitado] = useState(/** @type {string|null} */ (null));
  const valor = campo.valor && typeof campo.valor === "object" ? campo.valor : null;
  return (
    <CaixaComBotoes
      campo={campo}
      texto={digitado ?? (valor ? coordenadaEscrita(valor) : String(campo.valor ?? ""))}
      exemplo="-15.601, -56.097"
      digitar={(v) => { setDigitado(v); onChange(v.trim() ? lerCoordenada(v) ?? v : null); }}
      onBlur={() => setDigitado(null)}
    >
      {campo.editavel || valor ? (
        <>
          {campo.editavel ? <button type="button" className="tb-btn tb-btn-gray" onClick={() => { setDigitado(null); marcar(); }} disabled={marcando} data-testid={`uso-${campo.id}-marcar`}>{marcando ? t("studio.marcando", "Marcando…") : t("studio.marcarOndeEstou", "Marcar onde estou")}</button> : null}
          {valor ? <a className="tb-btn tb-btn-gray" href={enderecoNoMapa(valor, ondeRoda())} target="_blank" rel="noreferrer" data-testid={`uso-${campo.id}-mapa`}>{t("studio.abrirNoMapa", "Abrir no mapa")}</a> : null}
        </>
      ) : null}
    </CaixaComBotoes>
  );
}

/** O leitor do próprio navegador; o iPhone e parte dos computadores não têm, e ali se digita. */
const leitor = () => (typeof window === "undefined" ? null : /** @type {any} */ (window).BarcodeDetector ?? null);

/** Código de barras ou QR: digitado ou lido de uma foto tirada agora, no próprio aparelho. @param {{ campo: any, onChange: (v: any) => void, aoComecar?: (leitura: Promise<unknown>) => void }} props */
export function CodigoEmUso({ campo, onChange, aoComecar = undefined }) {
  const camera = useRef(/** @type {HTMLInputElement|null} */ (null));
  const [lendo, setLendo] = useState(false);
  const ler = async (/** @type {File} */ foto) => {
    setLendo(true);
    const achados = await createImageBitmap(foto).then((x) => new (leitor())().detect(x)).catch(() => []);
    setLendo(false);
    const codigo = String(achados[0]?.rawValue ?? "").replace(/\s+/g, " ").trim();
    if (codigo) onChange(codigo.slice(0, 255));
    else await avisar(t("studio.codigoNaoLido", "O código não foi lido"), t("studio.codigoNaoLidoNota", "Tire a foto mais de perto, com o código inteiro e sem reflexo, ou digite o código."));
  };
  const lerFoto = (/** @type {React.ChangeEvent<HTMLInputElement>} */ e) => {
    const foto = e.target.files?.[0];
    e.target.value = "";
    if (foto) aoComecar ? aoComecar(ler(foto)) : void ler(foto);
  };
  return (
    <CaixaComBotoes campo={campo} texto={String(campo.valor ?? "")} digitar={onChange}>
      {campo.editavel && leitor() ? (
        <>
          <button type="button" className="tb-btn tb-btn-gray" onClick={() => camera.current?.click()} disabled={lendo} data-testid={`uso-${campo.id}-ler`}>{lendo ? t("studio.lendoCodigo", "Lendo…") : t("studio.lerComACamera", "Ler com a câmera")}</button>
          <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={lerFoto} aria-label={t("studio.lerComACamera", "Ler com a câmera")} data-testid={`uso-${campo.id}-foto`} />
        </>
      ) : null}
    </CaixaComBotoes>
  );
}
