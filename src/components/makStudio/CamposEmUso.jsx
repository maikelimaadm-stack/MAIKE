import React, { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import B1Escolha from "@/components/cadastro/base1/B1Escolha";
import B1Field, { B1_FIELD_CTL_CLS } from "@/components/cadastro/base1/B1Field";
import B1Linha, { B1Conteudo, B1ValorEscolha } from "@/components/cadastro/base1/B1Linha";
import B1MultiSelecao from "@/components/cadastro/base1/B1MultiSelecao";
import { useCelular } from "@/components/common/MobileSheet";
import SeletorPaginadoGestao from "@/components/financeiroGestao/SeletorPaginadoGestao";
import VisualizadorDeFotos from "@/components/tarefas/VisualizadorDeFotos";
import CampoDeAssinatura from "./CampoDeAssinatura";
import DocumentosEmUso from "./DocumentosEmUso";
import { CodigoEmUso, PontoEmUso } from "./PontoECodigo";
import { comoFrase, fraseDaFalha } from "@/domain/makStudio/frasesDoUso";
import { valorNoRegistro } from "@/domain/makStudio/usoNaTela";
import { CHAVE_DO_USO, prepararFoto, usoDoStudio } from "@/services/usoDoStudioService";
import { ACOES_DO_MODELO } from "@/lib/base1/modeloMobile";
import { ICONE_DA_ACAO } from "@/lib/icones/iconesDoSistema";
import { mensagemErroGeolocation, parseGeolocationPosition } from "@/lib/maplibre/gpsCapture";
import { avisar } from "@/lib/maikeConfirmar";
import { listaDoSistemaDisponivel } from "@/lib/nativo/abasNativasIos";
import { localizacaoDisponivel, localizacaoNativa } from "@/lib/nativo/localizacaoNativa";
import { menuDoSistemaLigado } from "@/lib/nativo/menuDoSistema";
import { numeroNaTela } from "@/lib/regional/formato";
import { t } from "@/lib/i18n";

/** @typedef {import("@/services/usoDoStudioService").Disponivel} Disponivel @typedef {import("@/services/usoDoStudioService").Quem} Quem */
/**
 * @typedef {{ modulo: Disponivel, quem: Quem, registroId: string|null, valores: Record<string, any>, novas: Map<string, Blob>,
 *   aoIncluirFoto: (arquivo: { arquivo_id: string, mime: string, conteudo: Blob }) => void, aoComecar?: (leitura: Promise<unknown>) => void, abrirLigado?: ((moduloId: string, registroId: string) => void)|null, abrem?: ReadonlySet<string> }} EmUso
 *   `novas`: as fotos escolhidas agora, que ainda não foram salvas; `aoComecar`: algo que o aparelho começou a ler e ainda vai pôr no campo; `abrirLigado`: leva a um registro de outro módulo; `abrem`: os módulos que esta pessoa usa
 */
const Camera = ICONE_DA_ACAO.tirarFoto.web;
const Tirar = ICONE_DA_ACAO.fechar.web;
const Posicao = ICONE_DA_ACAO.marcarPosicao.web;
const CTL = B1_FIELD_CTL_CLS.replace(" uppercase", " normal-case");
/** Quantas opções a janela de marcar várias mostra. */
const MAIS_OPCOES = 200;
const rotuloDaOpcao = (/** @type {any} */ o) => String(o?.rotulo ?? "");

/**
 * O registro de outro módulo criado, que abre com um toque; com vários, primeiro se escolhe qual. @param {{ campo: any, aoAbrir: (id: string) => void }} props
 */
function RegistroLigado({ campo, aoAbrir }) {
  const celular = useCelular();
  const [qual, setQual] = useState(false);
  const lugar = useRef(/** @type {HTMLDivElement|null} */ (null));
  const escolhidos = /** @type {Array<{ id: string, rotulo: string }>} */ (Array.isArray(campo.valor) ? campo.valor : [campo.valor]);
  const texto = valorNoRegistro(campo, campo.valor);
  const abrir = () => (escolhidos.length > 1 ? setQual(true) : aoAbrir(escolhidos[0].id));
  const comum = { "data-testid": `uso-${campo.id}`, "aria-label": t("studio.abrirLigado", "{{campo}}: abrir {{nome}}", { campo: campo.rotulo, nome: texto }) };
  return (
    <>
      {celular ? <B1Linha rotulo={campo.rotulo} valor={texto} seta="abrir" aoTocar={abrir} linhaRef={lugar} testId={`uso-${campo.id}`} aria-label={comum["aria-label"]} /> : (
        <B1Field label={campo.rotulo} hasValue locked dica={campo.ajuda ?? undefined}>
          <button type="button" {...comum} onClick={abrir} className={`cmd-display ${CTL} text-left`} style={{ color: "var(--ds-acento-texto)", textDecoration: "underline" }}>{texto}</button>
        </B1Field>
      )}
      {escolhidos.length > 1 ? <B1Escolha aberto={qual} onFechar={() => setQual(false)} ancora={() => lugar.current} titulo={campo.rotulo} valor={null} opcoes={escolhidos.map((x) => ({ id: x.id, rotulo: rotuloDaOpcao(x) }))} onEscolher={aoAbrir} /> : null}
    </>
  );
}

/** O cadastro de verdade da fazenda; sem internet, o que está guardado no aparelho. @param {{ campo: any, onChange: (v: any) => void, uso: EmUso }} props */
export function CadastroEmUso({ campo, onChange, uso }) {
  const { modulo, quem } = uso;
  const origem = campo.origem ?? campo.id;
  const valores = campo.valores_do_item ?? uso.valores;
  const depende = campo.restrito_por ? valores[campo.restrito_por.vinculo]?.id ?? "" : "";
  const buscar = (/** @type {string} */ busca, /** @type {number} */ limite) => usoDoStudio.opcoes(modulo, quem, { campo_id: origem, busca, valores, limite });
  const chave = [CHAVE_DO_USO, modulo.id, modulo.versao, quem.empresa_id, quem.ambiente, origem, depende];
  const varias = useQuery({ queryKey: [...chave, "varias"], queryFn: () => buscar("", MAIS_OPCOES), enabled: campo.multiplo && campo.editavel });
  if (!campo.editavel) {
    const outro = String(campo.alvo ?? "").startsWith("modulo:") ? campo.alvo.slice(7) : null;
    const abrirLigado = outro && uso.abrem?.has(outro) ? uso.abrirLigado : null;
    if (abrirLigado && (Array.isArray(campo.valor) ? campo.valor.length : campo.valor)) return <RegistroLigado campo={campo} aoAbrir={(id) => abrirLigado(/** @type {string} */ (outro), id)} />;
    return (
      <B1Field label={campo.rotulo} required={campo.obrigatorio} hasValue locked dica={campo.ajuda ?? undefined}>
        <input type="text" readOnly aria-label={campo.rotulo} value={valorNoRegistro(campo, campo.valor)} className={CTL} data-testid={`uso-${campo.id}`} />
      </B1Field>
    );
  }
  const escolhidos = /** @type {Array<{ id: string, rotulo: string }>} */ (campo.multiplo ? campo.valor ?? [] : []);
  // Cadastro grande não cabe na janela de marcar: abre a lista com pesquisa, em que cada toque põe ou tira um.
  if (campo.multiplo && varias.data?.completo === false) {
    const marcado = (/** @type {any} */ o) => escolhidos.some((x) => x.id === o.id);
    return (
      <SeletorPaginadoGestao
        rotulo={campo.rotulo}
        testId={`uso-${campo.id}`}
        chave={[...chave, "um-a-um", escolhidos.map((x) => x.id).join(" ")]}
        buscar={async ({ q, limit }) => {
          const { itens } = await buscar(q, limit);
          // Sem pesquisa, os já escolhidos vêm primeiro: é por aqui que se tira um.
          return { itens: q ? itens : [...escolhidos, ...itens.filter((o) => !marcado(o))], has_more: false, next_cursor: null };
        }}
        value={escolhidos.length ? { id: "", rotulo: escolhidos.map(rotuloDaOpcao).join(", ") } : null}
        onChange={(o) => {
          if (!o) { onChange(null); return; }
          const ficam = marcado(o) ? escolhidos.filter((x) => x.id !== o.id) : [...escolhidos, { id: o.id, rotulo: rotuloDaOpcao(o) }];
          onChange(ficam.length ? ficam : null);
        }}
        rotuloDaOpcao={rotuloDaOpcao}
        detalheDaOpcao={(o) => (marcado(o) ? t("studio.escolhidoToqueParaTirar", "Escolhido. Toque para tirar") : null)}
        obrigatorio={campo.obrigatorio}
        permitirLimpar={!campo.obrigatorio}
        erro={campo.erro ?? undefined}
        dica={campo.ajuda ?? undefined}
        maiusculas={false}
        comNumero={false}
      />
    );
  }
  if (campo.multiplo) {
    // O que já estava escolhido continua marcado, mesmo fora do que a lista trouxe.
    const todas = new Map([...escolhidos, ...(varias.data?.itens ?? [])].map((o) => [o.id, o]));
    return (
      <B1Field label={campo.rotulo} required={campo.obrigatorio} hasValue={escolhidos.length > 0} error={campo.erro ?? undefined} dica={campo.ajuda ?? undefined}>
        <B1MultiSelecao
          rotulo={campo.rotulo}
          opcoes={[...todas.values()].map((o) => ({ value: o.id, label: rotuloDaOpcao(o) }))}
          valor={escolhidos.map((x) => x.id)}
          onChange={(ids) => onChange(ids.length ? ids.map((id) => ({ id, rotulo: rotuloDaOpcao(todas.get(id)) })) : null)}
        />
      </B1Field>
    );
  }
  return (
    <SeletorPaginadoGestao
      rotulo={campo.rotulo}
      testId={`uso-${campo.id}`}
      chave={chave}
      buscar={async ({ q, limit }) => ({ itens: (await buscar(q, limit)).itens, has_more: false, next_cursor: null })}
      value={campo.valor ?? null}
      onChange={onChange}
      rotuloDaOpcao={rotuloDaOpcao}
      obrigatorio={campo.obrigatorio}
      permitirLimpar={!campo.obrigatorio}
      erro={campo.erro ?? undefined}
      dica={campo.ajuda ?? undefined}
      maiusculas={false}
      comNumero={false}
    />
  );
}

/** Base64 (o que o servidor manda) ou o arquivo (o que ainda está no aparelho) → o endereço que a imagem usa. @param {any} conteudo @param {string} mime */
const enderecoDe = (conteudo, mime) => (typeof conteudo === "string" ? `data:${mime};base64,${conteudo}` : URL.createObjectURL(conteudo));

/** O endereço de cada foto do campo; some junto com o campo. @param {any[]} fotos @param {EmUso} uso @returns {Record<string, string>} */
function useEnderecos(fotos, { modulo, quem, registroId, novas }) {
  const [enderecos, setEnderecos] = useState(/** @type {Record<string, string>} */ ({}));
  const feitos = useRef(new Map());
  const ids = fotos.map((f) => f.arquivo_id).join(" ");
  const vivo = useRef(false);
  useEffect(() => {
    vivo.current = true;
    const guardados = feitos.current;
    return () => {
      vivo.current = false;
      for (const url of guardados.values()) if (String(url).startsWith("blob:")) URL.revokeObjectURL(url);
      guardados.clear();
    };
  }, []);
  useEffect(() => {
    for (const f of fotos) {
      if (feitos.current.has(f.arquivo_id)) continue;
      feitos.current.set(f.arquivo_id, "");
      const nova = novas.get(f.arquivo_id);
      const buscada = nova ? Promise.resolve({ conteudo: nova, mime: f.mime }) : registroId ? usoDoStudio.foto(modulo, quem, registroId, f.arquivo_id).catch(() => null) : Promise.resolve(null);
      void buscada.then((r) => {
        // Sem a foto (sem internet, e ela não está no aparelho), o lugar dela fica com a câmera cinza.
        if (!vivo.current || !r?.conteudo) return;
        const url = enderecoDe(r.conteudo, r.mime ?? f.mime);
        feitos.current.set(f.arquivo_id, url);
        setEnderecos((a) => ({ ...a, [f.arquivo_id]: url }));
      });
    }
  }, [ids]);
  return enderecos;
}

/** As fotos do campo: as miniaturas e o lugar de incluir mais uma. @param {{ campo: any, onChange: (v: any) => void, uso: EmUso }} props */
export function FotosEmUso({ campo, onChange, uso }) {
  const celular = useCelular();
  const fotos = /** @type {any[]} */ (campo.valor ?? []);
  const enderecos = useEnderecos(fotos, uso);
  const [vendo, setVendo] = useState(/** @type {number|null} */ (null));
  const [origem, setOrigem] = useState(false);
  const [lendo, setLendo] = useState(false);
  const botao = useRef(/** @type {HTMLButtonElement|null} */ (null));
  const camera = useRef(/** @type {HTMLInputElement|null} */ (null));
  const galeria = useRef(/** @type {HTMLInputElement|null} */ (null));
  const atuais = useRef(fotos);
  atuais.current = fotos;
  const limite = campo.limite ?? null;
  const cabem = limite === null ? Infinity : limite - fotos.length;
  const conta = limite ? t("studio.fotosDe", "{{count}} de {{limite}}", { count: fotos.length, limite }) : fotos.length ? numeroNaTela(fotos.length) : "";

  const ler = async (/** @type {File[]} */ escolhidos) => {
    const arquivos = escolhidos.slice(0, cabem === Infinity ? undefined : cabem);
    setLendo(true);
    try {
      for (const arquivo of arquivos) {
        const r = await prepararFoto(arquivo);
        if (r.ok === false) { await avisar(t("studio.fotoNaoEntrou", "A foto não entrou"), r.motivo); continue; }
        const { valor, arquivo: novo } = usoDoStudio.novaFoto(r.foto, r.nome);
        uso.aoIncluirFoto({ ...novo, conteudo: r.foto });
        atuais.current = [...atuais.current, valor];
        onChange(atuais.current);
      }
      if (escolhidos.length > arquivos.length) await avisar(t("studio.fotoNaoEntrou", "A foto não entrou"), comoFrase(fraseDaFalha(uso.modulo.documento, { campo: campo.id, codigo: "quantidade", mensagem: "" })));
    } finally { setLendo(false); }
  };
  const incluir = (/** @type {React.ChangeEvent<HTMLInputElement>} */ e) => {
    const lendoAgora = ler(Array.from(e.target.files ?? []));
    e.target.value = "";
    uso.aoComecar?.(lendoAgora);
  };
  const abrir = () => {
    // O iPhone pergunta sozinho de onde vem a foto; no computador é sempre um arquivo.
    if (!celular || menuDoSistemaLigado() || listaDoSistemaDisponivel()) galeria.current?.click();
    else setOrigem(true);
  };
  const urls = fotos.map((f) => enderecos[f.arquivo_id]).filter(Boolean);
  const nome = celular ? null : <span className="mk-studio__fotos-nome">{campo.rotulo}{campo.obrigatorio ? <span className="req">{"\u00A0*"}</span> : null}{conta ? <small>{conta}</small> : null}</span>;
  return (
    <>
      {celular ? <B1Linha rotulo={campo.rotulo} obrigatorio={campo.obrigatorio} valor={conta} cinza erro={Boolean(campo.erro)} nota={campo.erro ?? campo.ajuda ?? null} /> : null}
      <B1Conteudo classeNoComputador="col-span-12 mk-studio__fotos" data-testid={`uso-${campo.id}`}>
        {nome}
        <ul className="mk-studio__miniaturas" aria-label={campo.rotulo}>
          {fotos.map((f, i) => (
            <li key={f.arquivo_id}>
              <button type="button" className="mk-studio__miniatura" disabled={!enderecos[f.arquivo_id]} onClick={() => setVendo(urls.indexOf(enderecos[f.arquivo_id]))} aria-label={t("studio.verFoto", "Ver a foto {{numero}}", { numero: i + 1 })}>
                {enderecos[f.arquivo_id] ? <img src={enderecos[f.arquivo_id]} alt="" /> : <Camera className="h-5 w-5" aria-hidden />}
              </button>
              {campo.editavel ? (
                <button type="button" className="mk-studio__tirar" onClick={() => onChange(fotos.length > 1 ? fotos.filter((x) => x !== f) : null)} aria-label={t("studio.tirarFoto", "Tirar a foto {{numero}}", { numero: i + 1 })}>
                  <Tirar className="h-3.5 w-3.5" aria-hidden />
                </button>
              ) : null}
            </li>
          ))}
          {campo.editavel && cabem > 0 ? (
            <li>
              <button ref={botao} type="button" className="mk-studio__miniatura is-incluir" onClick={abrir} disabled={lendo} aria-haspopup={celular ? "menu" : undefined} aria-label={ICONE_DA_ACAO.tirarFoto.rotulo} data-testid={`uso-${campo.id}-incluir`}>
                <Camera className="h-5 w-5" aria-hidden />
              </button>
            </li>
          ) : null}
        </ul>
        {!celular && campo.erro ? <p className="mg-b1-field-msg" role="alert">{campo.erro}</p> : null}
        <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={incluir} aria-label={ACOES_DO_MODELO.tirarFoto} />
        <input ref={galeria} type="file" accept="image/*" multiple={cabem > 1} hidden onChange={incluir} aria-label={ACOES_DO_MODELO.daGaleria} data-testid={`uso-${campo.id}-arquivo`} />
      </B1Conteudo>
      <B1Escolha
        aberto={origem}
        onFechar={() => setOrigem(false)}
        ancora={() => botao.current}
        titulo={campo.rotulo}
        valor={null}
        opcoes={[{ id: "camera", rotulo: ACOES_DO_MODELO.tirarFoto }, { id: "galeria", rotulo: ACOES_DO_MODELO.daGaleria }]}
        onEscolher={(id) => (id === "camera" ? camera : galeria).current?.click()}
        semPesquisa
      />
      <VisualizadorDeFotos fotos={urls} indice={vendo} onMudar={setVendo} onFechar={() => setVendo(null)} />
    </>
  );
}

/** "Marcada, a 6 m". @param {any} v */
export const posicaoEmPalavras = (v) => (v?.precisao_m ? t("studio.posicaoMarcadaA", "Marcada, a {{metros}} m", { metros: numeroNaTela(Math.round(v.precisao_m)) }) : t("studio.posicaoMarcada", "Marcada"));

/** Pergunta ao aparelho onde ele está. @param {(v: any) => void} onChange @param {EmUso["aoComecar"]} [aoComecar] */
function useMarcar(onChange, aoComecar) {
  const [marcando, setMarcando] = useState(false);
  const vivo = useRef(true);
  useEffect(() => { vivo.current = true; return () => { vivo.current = false; }; }, []);
  const falhou = (/** @type {string} */ motivo) => { if (vivo.current) { setMarcando(false); void avisar(t("studio.posicaoNaoMarcada", "A posição não foi marcada"), motivo); } };
  const marcar = () => {
    if (!localizacaoDisponivel()) { falhou(mensagemErroGeolocation({ code: 2 })); return; }
    setMarcando(true);
    let acabou = () => {};
    aoComecar?.(new Promise((r) => { acabou = () => r(null); }));
    localizacaoNativa.getCurrentPosition((p) => {
      acabou();
      const lida = parseGeolocationPosition(p);
      if (!lida) { falhou(mensagemErroGeolocation({ code: 2 })); return; }
      if (!vivo.current) return;
      setMarcando(false);
      onChange({ lat: lida.lat, lng: lida.lng, ...(lida.accuracy === null ? {} : { precisao_m: lida.accuracy }), em: new Date(lida.timestamp).toISOString() });
    }, (e) => { acabou(); falhou(mensagemErroGeolocation(e)); }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
  };
  return { marcando, marcar };
}

/** @param {{ campo: any, onChange: (v: any) => void, uso: EmUso }} props */
const PontoDoAparelho = ({ uso, ...props }) => <PontoEmUso {...props} {...useMarcar(props.onChange, uso.aoComecar)} />;

/** Onde o aparelho está: um toque marca, outro marca de novo. @param {{ campo: any, onChange: (v: any) => void, uso: EmUso }} props */
export function PosicaoEmUso({ campo, onChange, uso }) {
  const celular = useCelular();
  const { marcando, marcar } = useMarcar(onChange, uso.aoComecar);
  const texto = marcando ? t("studio.marcando", "Marcando…") : campo.valor ? posicaoEmPalavras(campo.valor) : "";
  const dentro = campo.valor || marcando
    ? <span className="mk-studio__posicao">{campo.valor && !marcando ? <Posicao className="h-4 w-4" aria-hidden /> : null}{texto}</span>
    : null;
  const acao = t("studio.marcar", "Marcar");
  const comum = { "data-testid": `uso-${campo.id}`, "aria-label": `${campo.rotulo}: ${texto || acao}` };
  // Marcada, a linha do celular mostra o pino e a precisão, sem a setinha: não abre escolha, marca de novo.
  if (celular && (dentro || !campo.editavel)) {
    return <B1Linha rotulo={campo.rotulo} obrigatorio={campo.obrigatorio} valor={dentro ?? ""} erro={Boolean(campo.erro)} nota={campo.erro ?? campo.ajuda ?? null} aoTocar={campo.editavel && !marcando ? marcar : null} testId={`uso-${campo.id}`} />;
  }
  // No computador o botão já mostra "Marcar": o nome do campo fica em cima, e não por cima dele.
  const botao = { ...comum, onClick: marcar, disabled: !campo.editavel || marcando };
  return (
    <B1Field label={campo.rotulo} required={campo.obrigatorio} hasValue={Boolean(dentro) || !campo.editavel || !celular} locked={!campo.editavel} error={campo.erro ?? undefined} dica={campo.ajuda ?? undefined}>
      {celular
        ? <B1ValorEscolha {...botao} acao={acao} />
        : <button type="button" {...botao} className={`cmd-display ${CTL} text-left`}>{dentro ?? <span className="mk-studio__marcar">{campo.editavel ? acao : ""}</span>}</button>}
    </B1Field>
  );
}

/**
 * O que os campos precisam para funcionar de verdade, por controle (`CampoDoModulo`).
 * @param {EmUso} uso @returns {Record<string, (campo: any, onChange: (valor: any) => void) => React.ReactElement>}
 */
export function useCamposEmUso(uso) {
  return useMemo(() => ({
    cadastro: (campo, onChange) => <CadastroEmUso campo={campo} onChange={onChange} uso={uso} />,
    fotos: (campo, onChange) => <FotosEmUso campo={campo} onChange={onChange} uso={uso} />,
    documentos: (campo, onChange) => <DocumentosEmUso campo={campo} onChange={onChange} uso={uso} />,
    assinatura: (campo, onChange) => <CampoDeAssinatura campo={campo} onChange={onChange} uso={uso} />,
    posicao: (campo, onChange) => <PosicaoEmUso campo={campo} onChange={onChange} uso={uso} />,
    ponto: (campo, onChange) => <PontoDoAparelho campo={campo} onChange={onChange} uso={uso} />,
    codigo: (campo, onChange) => <CodigoEmUso campo={campo} onChange={onChange} aoComecar={uso.aoComecar} />,
  }), [uso]);
}
