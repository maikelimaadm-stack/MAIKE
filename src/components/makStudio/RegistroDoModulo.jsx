import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ComentariosDoRegistro from "./ComentariosDoRegistro";
import EfeitosDoRegistro from "./EfeitosDoRegistro";
import FormularioDoModulo from "./FormularioDoModulo";
import HistoricoDoRegistro from "./HistoricoDoRegistro";
import LigadosDoRegistro from "./LigadosDoRegistro";
import MenuSuspenso from "@/components/common/MenuSuspenso";
import SeloDoRegistro from "./SeloDoRegistro";
import { Botao } from "./PecasDoStudio";
import { useCamposEmUso } from "./CamposEmUso";
import { avisoDosQueSairam, comoFrase, fraseDaFalha, fraseDaRecusa } from "@/domain/makStudio/frasesDoUso";
import { avisoDaAprovacao, envioParado } from "@/domain/makStudio/usoNaTela";
import { usoDoStudio } from "@/services/usoDoStudioService";
import { ICONE_DA_ACAO, ICONE_DO_STATUS } from "@/lib/icones/iconesDoSistema";
import { useCelular } from "@/components/common/MobileSheet";
import { useModulosCriados } from "@/hooks/useModulosCriados";
import { t } from "@/lib/i18n";
import { campoDe, etapasDe } from "../../../compartilhado/makStudio/definicao.js";
import { etapaDoRegistro } from "../../../compartilhado/makStudio/etapas.js";
import { entradaInicial, formularioDoRegistro, soOQueExiste } from "../../../compartilhado/makStudio/tela.js";

const Aprovar = ICONE_DA_ACAO.aprovar.web;
const Atencao = ICONE_DO_STATUS.erro.web;
const Testar = ICONE_DA_ACAO.testar.web;
/** Na versão em teste, o que se lança não é de verdade: isso fica à vista na lista e no registro, em qualquer tamanho de tela. */
/** @param {{ acao?: React.ReactNode }} props `acao`: o que dá para fazer dali */
export const AvisoDeTeste = ({ acao = null }) => (
  <p className="mk-uso__nota mk-uso__teste" role="note" data-testid="uso-em-teste"><Testar className="h-4 w-4" aria-hidden /> <span>{t("studio.emTesteNota", "Em teste: o que você lançar aqui não entra nos registros de verdade.")}</span>{acao}</p>
);
const Passar = ICONE_DA_ACAO.trocarImplemento.web;
/** Até aqui, um botão para cada etapa; mais do que isso, um menu. */
const BOTOES = 3;
/** Em que etapa está e para onde pode ir. @param {{ definicao: Record<string, any>, registro: any, destinos: Array<{ id: string, rotulo: string }>, aoPassar: (etapa: string) => void, ocupado: boolean }} props */
function EtapaDoRegistro({ definicao, registro, destinos, aoPassar, ocupado }) {
  const campo = campoDe(definicao, etapasDe(definicao)?.campo);
  const atual = campo?.opcoes?.find((/** @type {any} */ o) => o.id === etapaDoRegistro(definicao, registro.valores));
  const rotulo = t("studio.passarPara", "Passar para");
  return (
    <div className="mk-studio__cartao mk-studio__conta" style={useCelular() ? { marginBottom: 12 } : undefined} data-testid="uso-etapa">
      <span className="mk-studio__texto"><b>{campo?.rotulo}: {atual?.rotulo}</b></span>
      <div className="mk-studio__conta-acoes" style={{ flexWrap: "wrap" }}>
        {destinos.length > BOTOES ? (
          <MenuSuspenso className="tb-btn tb-btn-gray" rotulo={rotulo} titulo={rotulo} desativado={ocupado} testId="uso-etapa-menu" icone={<><Passar className="h-4 w-4" aria-hidden /> {rotulo}</>} menu={{ itens: destinos.map((o) => ({ id: o.id, titulo: o.rotulo })), aoEscolher: aoPassar }} />
        ) : destinos.map((o) => <Botao key={o.id} rotulo={t("studio.passarParaEtapa", "Passar para {{etapa}}", { etapa: o.rotulo })} onClick={() => aoPassar(o.id)} disabled={ocupado} testId={`uso-etapa-${o.id}`} />)}
      </div>
    </div>
  );
}
const SEM_ACOES = /** @type {string[]} */ ([]);

/**
 * Um registro de um módulo criado: a mesma tela para lançar, corrigir e ver. As contas, as condições e as recusas são as do
 * módulo; o que ainda falta só fica vermelho depois de tentar salvar.
 * @param {{ modulo: import("@/services/usoDoStudioService").Disponivel, quem: import("@/services/usoDoStudioService").Quem, registro: any|null, editando: boolean, formId: string,
 *   destinos?: Array<{ id: string, rotulo: string }>, aoPassar?: (etapa: string) => void, ocupado?: boolean, aoSalvar: (o: { entrada: Record<string, any>, copias: Record<string, any>, arquivos: any[] }) => void,
 *   aoEsperar?: (acao: () => Promise<any>) => Promise<any>, online?: boolean, comeco?: { entrada: Record<string, any>, copias?: Record<string, any>, sairam?: string[] }|null, volta?: { nome: string, aoVoltar: () => void }|null,
 *   aoIr?: ((moduloId: string, para: { registro?: string, entrada?: Record<string, any> }) => void)|null }} props `destinos`: as etapas para onde esta pessoa pode passar o registro;
 *   `aoEsperar`: segura o Salvar enquanto a ação corre, e devolve nulo se a tela já estava ocupada; `comeco`: com o que um registro novo já vem preenchido, e o que não deu para copiar; `volta`: o registro de onde se veio; `aoIr`: abre um registro de outro módulo, ou um lançamento novo nele
 */
export default function RegistroDoModulo({ modulo, quem, registro, editando, formId, aoSalvar, aoEsperar = (acao) => acao(), destinos = [], aoPassar = () => {}, ocupado = false, online = true, comeco = null, volta = null, aoIr = null }) {
  const def = modulo.documento;
  const celular = useCelular();
  // O que o servidor recusou volta para o formulário como foi digitado.
  const [digitado, setDigitado] = useState(/** @type {Record<string, any>} */ (registro?._digitado ?? comeco?.entrada ?? {}));
  const [copias, setCopias] = useState(/** @type {Record<string, any>} */ (registro?._copias ?? comeco?.copias ?? {}));
  const [secao, setSecao] = useState("");
  const [tentou, setTentou] = useState(false);
  const novas = useRef(/** @type {Map<string, any>} */ (new Map()));

  const contexto = useMemo(() => ({ hoje: quem.hoje, fuso: quem.fuso, agora: new Date().toISOString(), usuario: quem.usuario, grupos: modulo.grupos ?? null }), [quem, modulo]);
  const inicial = useMemo(() => (registro ? {} : entradaInicial(def, contexto)), [registro, def, contexto]);
  // O módulo pode ser publicado de novo com o formulário aberto: o que saiu dele não vai no envio, e a tela diz.
  const { entrada, sairam } = useMemo(() => soOQueExiste(def, editando ? { ...inicial, ...digitado } : {}, registro?.valores), [def, editando, inicial, digitado, registro]);
  const frase = useCallback((/** @type {any} */ f) => fraseDaFalha(def, f), [def]);
  const tela = useMemo(
    () => formularioDoRegistro(def, { registro, entrada, contexto: { ...contexto, copias }, acoes: editando ? modulo.acoes : SEM_ACOES, mostrar_erros: tentou, frase }),
    [def, registro, entrada, contexto, copias, editando, modulo, tentou, frase],
  );

  const por = (/** @type {any} */ campo, /** @type {any} */ valor) => {
    if (campo.controle !== "cadastro" || campo.multiplo) { setDigitado((d) => ({ ...d, [campo.id]: valor })); return; }
    // O que uma condição escondeu ainda está no envio ou no registro, e também deixa de servir.
    const aVista = Object.fromEntries(Object.entries(tela.valores).filter(([, v]) => v !== null));
    const r = usoDoStudio.escolher(modulo, campo.id, valor, { ...registro?.valores, ...entrada, ...aVista });
    setDigitado((d) => ({ ...d, ...r.entrada }));
    setCopias((c) => ({ ...c, ...r.copias }));
  };
  const aoIncluirFoto = useCallback((/** @type {any} */ arquivo) => { novas.current.set(arquivo.arquivo_id, arquivo); }, []);
  // A foto, a posição ou o código que o aparelho ainda está lendo: salvar espera por eles, senão sumiriam sem aviso.
  const chegando = useRef(/** @type {Set<Promise<unknown>>} */ (new Set()));
  const aoComecar = useCallback((/** @type {Promise<unknown>} */ leitura) => { chegando.current.add(leitura); void leitura.finally(() => chegando.current.delete(leitura)); }, []);
  const [chegou, setChegou] = useState(0);
  const conteudos = useMemo(() => ({ get: (/** @type {string} */ id) => novas.current.get(id)?.conteudo }), []);
  const modulos = useModulosCriados({ ambiente: quem.ambiente }).data;
  const abrem = useMemo(() => new Set((modulos ?? []).map((m) => m.id)), [modulos]);
  // Com o formulário aberto, sair dele perderia o que foi digitado: a ligação só abre vendo o registro.
  const vai = aoIr !== null;
  const irPara = useRef(aoIr);
  irPara.current = aoIr;
  const abrirLigado = useMemo(() => (editando || !vai ? null : (/** @type {string} */ outro, /** @type {string} */ id) => irPara.current?.(outro, { registro: id })), [editando, vai]);
  const uso = useMemo(() => ({ modulo, quem, registroId: registro?.id ?? null, valores: tela.valores, novas: /** @type {any} */ (conteudos), aoIncluirFoto, aoComecar, abrirLigado, abrem }), [modulo, quem, registro?.id, tela.valores, conteudos, aoIncluirFoto, aoComecar, abrirLigado, abrem]);
  const emUso = useCamposEmUso(uso);

  const enviar = () => {
    if (chegando.current.size) {
      void aoEsperar(() => Promise.all([...chegando.current]).then(() => true)).then((foi) => { if (foi) setChegou((n) => n + 1); });
      return;
    }
    if (!tela.pronto) {
      setTentou(true);
      // Leva à primeira parte que tem o que corrigir.
      const conferida = formularioDoRegistro(def, { registro, entrada, contexto: { ...contexto, copias }, acoes: modulo.acoes, mostrar_erros: true });
      const comErro = new Set(conferida.erros.map((/** @type {any} */ e) => e.campo));
      const parte = conferida.secoes.find((/** @type {any} */ s) => s.grupos.flat().some((/** @type {any} */ c) => comErro.has(c.id)));
      if (parte) setSecao(parte.id);
      return;
    }
    // Só sobe a foto que ficou no campo.
    const usadas = new Set(JSON.stringify(entrada).match(/"arquivo_id":"[^"]+"/g)?.map((x) => x.slice(14, -1)));
    aoSalvar({ entrada, copias, arquivos: [...novas.current.values()].filter((a) => usadas.has(a.arquivo_id)) });
  };

  // Chegou: salva com o que está na tela agora.
  useEffect(() => { if (chegou && editando) enviar(); }, [chegou]);

  const aviso = tela.pede_aprovacao && (editando || registro?.situacao === "aberto" || registro?.situacao === "recusado") ? avisoDaAprovacao(def) : null;
  const doAviso = aviso ? tela.secoes.find((/** @type {any} */ s) => s.grupos.flat().some((/** @type {any} */ c) => c.id === aviso.campo)) ?? tela.secoes[tela.secoes.length - 1] : null;
  const motivo = registro?.motivo && ["recusado", "cancelado"].includes(registro.situacao) ? registro.motivo : null;
  const parado = envioParado(registro) ? comoFrase(fraseDaRecusa(def, { codigo: registro._codigo, mensagem: registro._motivo })) || t("studio.envioParado", "O servidor não aceitou a última mudança. Corrija e salve de novo, ou descarte em Sincronização.") : null;
  const doQueSaiu = avisoDosQueSairam(sairam);
  // O que recusa e não tem um campo à vista onde aparecer: a regra sem campo, ou de um campo escondido.
  const aVista = new Set(tela.secoes.flatMap((/** @type {any} */ s) => s.grupos.flat()).flatMap((/** @type {any} */ c) => [c.id, ...(c.itens ?? []).flatMap((/** @type {any} */ l) => l.campos.map((/** @type {any} */ f) => `${c.id}.${l.linha_id}.${f.id}`))]));
  const semLugar = [...new Set(tela.erros.filter((e) => !aVista.has(e.linha ? `${e.campo}.${e.linha}.${e.item}` : e.campo)).map(frase))];
  return (
    <div className="mk-uso__registro" data-testid="uso-registro">
      {volta ? <div className="mk-uso__situacao"><Botao rotulo={t("studio.voltarAoRegistro", "Voltar para {{nome}}", { nome: volta.nome })} onClick={volta.aoVoltar} testId="uso-voltar-ao-ligado" /></div> : null}
      {/* No tablet e no computador o aviso já está no topo, também com o registro aberto. */}
      {celular && quem.ambiente === "teste" ? <AvisoDeTeste /> : null}
      {registro && !editando ? <div className="mk-uso__situacao"><SeloDoRegistro registro={registro} /></div> : null}
      {parado || motivo ? (
        <p className="mk-uso__nota is-erro" role="status">
          <Atencao className="h-4 w-4" aria-hidden /> <span>{parado ?? t("studio.motivoDado", "Motivo: {{motivo}}", { motivo })}</span>
        </p>
      ) : null}
      {semLugar.map((x) => <p key={x} className="mk-uso__nota is-erro" role="alert"><Atencao className="h-4 w-4" aria-hidden /> <span>{comoFrase(x)}</span></p>)}
      {doQueSaiu ? <p className="mk-uso__nota" role="status" data-testid="uso-campos-que-sairam"><Atencao className="h-4 w-4" aria-hidden /> <span>{doQueSaiu}</span></p> : null}
      {comeco?.sairam?.length ? <p className="mk-uso__nota" role="status" data-testid="uso-nao-copiados"><Atencao className="h-4 w-4" aria-hidden /> <span>{t("studio.naoCopiados", "Não serve mais e não foi copiado: {{campos}}. Escolha de novo.", { campos: comeco.sairam.join(", ") })}</span></p> : null}
      {registro && !editando && destinos.length ? <EtapaDoRegistro definicao={def} registro={registro} destinos={destinos} aoPassar={aoPassar} ocupado={ocupado} /> : null}
      {registro && !editando ? <EfeitosDoRegistro modulo={modulo} quem={quem} registro={registro} /> : null}
      <div className="mg-b1-record-form">
        <FormularioDoModulo
          tela={tela}
          secao={secao}
          aoMudarSecao={setSecao}
          por={por}
          emUso={emUso}
          formId={formId}
          aoEnviar={editando ? enviar : undefined}
          testId="uso-formulario"
          depoisDaSecao={(s) => (aviso && s.id === doAviso?.id ? <p className="mk-uso__nota" role="note" data-testid="uso-aprovacao"><Aprovar className="h-4 w-4" aria-hidden /> <span>{aviso.texto}</span></p> : null)}
        />
      </div>
      {/* O que o servidor ainda não conhece não tem quem aponte para ele nem histórico, e ninguém o comentou. */}
      {registro?.versao && !editando ? (
        <div>
          {aoIr ? <LigadosDoRegistro modulo={modulo} modulos={modulos ?? []} quem={quem} registro={registro} online={online} aoIr={aoIr} /> : null}
          <ComentariosDoRegistro modulo={modulo} quem={quem} registro={registro} online={online} />
          <HistoricoDoRegistro modulo={modulo} quem={quem} registro={registro} online={online} />
        </div>
      ) : null}
    </div>
  );
}
