/**
 * D-PROD-759 — a guia WhatsApp da Minha conta: ligar e desligar o próprio número e escolher os avisos que chegam nele.
 * As mesmas peças e textos no computador, no celular e nos aplicativos.
 */
import React, { useEffect, useRef, useState } from "react";
import B1Select from "@/components/cadastro/base1/B1Select";
import { Acao, Bloco, CampoDeEscolha, CLASSE_CAMPO_PC, CLASSE_ERRO, CLASSE_ERRO_PC, CLASSE_SUCESSO, CLASSE_SUCESSO_PC, DadoFixo, Linha } from "@/components/conta/PecasDaConta";
import { dataNaTela } from "@/lib/regional/formato";
import { t } from "@/lib/i18n";

/** "•••• 6666"; sem o telefone (a pessoa o escondeu no WhatsApp), só o canal. @param {{ numero: string|null }} v */
export const nomeDoNumero = (v) => v.numero ?? "WhatsApp";
/** "9:41" */
export const relogio = (/** @type {number} */ s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

/** @param {{ whatsapp: ReturnType<typeof import("@/hooks/useWhatsappDaConta").default>, celular: boolean }} props */
export default function WhatsappDaConta({ whatsapp, celular }) {
  const { vinculos, codigo, falta, fazendo, erro, sucesso, numeroDoCanal } = whatsapp;
  const [confirmando, setConfirmando] = useState(/** @type {string|null} */ (null));
  const ocupado = fazendo !== null;
  const acoes = celular ? "mk-conta__acoes mk-conta__acoes--largas" : "mk-conta__acoes";
  const varios = vinculos.length > 1;

  if (!whatsapp.disponivel) {
    return (
      <div className="mk-conta-b1__blocos" data-testid="bloco-whatsapp">
        <Bloco celular={celular} titulo={t("settings.whatsappNoMakIa", "MAK IA no WhatsApp")} testId="whatsapp-indisponivel">
          {celular ? <p className="mk-conta__rotulo">{t("settings.whatsappNoMakIa", "MAK IA no WhatsApp")}</p> : null}
          <Linha celular={celular}>
            <p className="mk-conta__texto">{t("settings.whatsappIndisponivel", "Ainda não está disponível. Quando estiver, você liga o seu número aqui.")}</p>
          </Linha>
        </Bloco>
      </div>
    );
  }

  return (
    <div className="mk-conta-b1__blocos" data-testid="bloco-whatsapp">
      {sucesso ? <p className={celular ? CLASSE_SUCESSO : CLASSE_SUCESSO_PC} role="status" data-testid="whatsapp-sucesso">{sucesso}</p> : null}
      {erro ? <p className={celular ? CLASSE_ERRO : CLASSE_ERRO_PC} role="alert" data-testid="whatsapp-erro">{erro}</p> : null}

      {vinculos.map((v) => {
        const onde = varios ? `: ${nomeDoNumero(v)}` : "";
        const desde = t("settings.whatsappDesde", "{{numero}}, desde {{data}}", { numero: nomeDoNumero(v), data: dataNaTela(new Date(v.ligado_em)) });
        const desligar = (
          <Acao celular={celular} papel="secundario" disabled={ocupado} onClick={() => setConfirmando(v.id)} testId="whatsapp-desligar">
            {t("settings.whatsappDesligar", "Desligar")}
          </Acao>
        );
        return (
          <React.Fragment key={v.id}>
            <Bloco celular={celular} titulo={t("settings.whatsappSeuNumero", "Seu número")} testId="whatsapp-numero">
              {celular ? (
                <div>
                  <p className="mk-conta__rotulo">{t("settings.whatsappNumeroLigadoRotulo", "Número ligado")}</p>
                  <p className="mk-conta__texto" data-testid="whatsapp-numero-ligado">{desde}</p>
                </div>
              ) : null}
              {confirmando === v.id ? (
                <Linha celular={celular} testId="whatsapp-confirmar-desligar">
                  <p className="mk-conta__texto">{t("settings.whatsappDesligarPergunta", "Desligar {{numero}}? Ele deixa de conversar com o MAK IA e de receber avisos.", { numero: nomeDoNumero(v) })}</p>
                  <div className={acoes}>
                    <Acao celular={celular} papel="secundario" disabled={ocupado} onClick={() => setConfirmando(null)}>{t("common.cancelar", "Cancelar")}</Acao>
                    <Acao celular={celular} papel="perigo" disabled={ocupado} onClick={async () => { if (await whatsapp.desligar(v.id)) setConfirmando(null); }} testId="whatsapp-desligar-confirmar">
                      {fazendo === "desligar" ? t("settings.whatsappDesligando", "Desligando…") : t("settings.whatsappDesligarNumero", "Desligar número")}
                    </Acao>
                  </div>
                </Linha>
              ) : celular ? <div className={acoes}>{desligar}</div> : (
                <div className="mk-conta__lado">
                  <div className="mk-conta__lado-campo"><DadoFixo rotulo={t("settings.whatsappNumeroLigadoRotulo", "Número ligado")} valor={desde} testId="whatsapp-numero-ligado" /></div>
                  {desligar}
                </div>
              )}
            </Bloco>
            <Bloco celular={celular} titulo={t("settings.whatsappAvisosTitulo", "Avisos do sistema neste número")} testId="whatsapp-avisos">
              {celular ? <p className="mk-conta__rotulo">{t("settings.whatsappAvisosTitulo", "Avisos do sistema neste número")}</p> : null}
              <div className="mk-conta__lado">
                <div className="mk-conta__lado-campo">
                  <CampoDeEscolha celular={celular} rotuloNoCelular rotulo={t("settings.whatsappReceber", "Receber")}>
                    <B1Select
                      value={v.avisos}
                      onChange={(/** @type {React.ChangeEvent<HTMLSelectElement>} */ e) => whatsapp.escolherAvisos(v.id, /** @type {any} */ (e.target.value))}
                      className={celular ? "w-full" : CLASSE_CAMPO_PC}
                      aria-label={`${t("settings.whatsappReceber", "Receber")}${onde}`}
                      data-testid="whatsapp-receber"
                      disabled={ocupado}
                      semOpcaoVazia
                    >
                      <option value="todos">{t("settings.whatsappAvisosTodos", "Todos os avisos")}</option>
                      <option value="criticos">{t("settings.whatsappAvisosCriticos", "Só os críticos")}</option>
                      <option value="nenhum">{t("settings.whatsappAvisosNenhum", "Nenhum aviso")}</option>
                    </B1Select>
                  </CampoDeEscolha>
                </div>
              </div>
              <Linha celular={celular}>
                <p className="mk-conta__dica">{t("settings.whatsappAvisosDica", "Vão só os avisos que você já pode ver aqui, fora do seu horário de silêncio. Para parar, escreva “Parar avisos” na conversa.")}</p>
              </Linha>
            </Bloco>
          </React.Fragment>
        );
      })}

      <Bloco celular={celular} titulo={vinculos.length ? t("settings.whatsappLigarOutro", "Ligar outro número") : t("settings.whatsappLigarSeu", "Ligar o seu número")} testId="whatsapp-ligar">
        {celular ? <p className="mk-conta__rotulo">{vinculos.length ? t("settings.whatsappLigarOutro", "Ligar outro número") : t("settings.whatsappLigarSeu", "Ligar o seu número")}</p> : null}
        <div className="mk-conta__lado">
          <p className="mk-conta__dica mk-conta__lado-campo">{t("settings.whatsappLigarDica", "Peça o código e envie pelo WhatsApp do número que você quer usar. Ele vale por 10 minutos e uma vez só.")}</p>
          <div className={celular ? acoes : undefined}>
            <Acao celular={celular} disabled={ocupado} onClick={whatsapp.pedirCodigo} testId="whatsapp-pedir-codigo">
              {fazendo === "codigo" ? t("settings.whatsappGerando", "Gerando…") : codigo ? t("settings.whatsappPedirOutro", "Pedir outro código") : t("settings.whatsappPedirCodigo", "Pedir código")}
            </Acao>
          </div>
        </div>
        {codigo ? (
          <Linha celular={celular}>
            <PainelDoCodigo celular={celular} codigo={codigo.texto} falta={falta} para={numeroDoCanal} />
          </Linha>
        ) : null}
      </Bloco>
    </div>
  );
}

/** @param {{ celular: boolean, codigo: string, falta: number, para: string|null }} props */
function PainelDoCodigo({ celular, codigo, falta, para }) {
  const [copiado, setCopiado] = useState(false);
  const codigoRef = useRef(/** @type {HTMLParagraphElement|null} */ (null));
  useEffect(() => setCopiado(false), [codigo]);
  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(codigo);
      setCopiado(true);
    } catch {
      // Sem a área de transferência: deixa o código selecionado para a pessoa copiar.
      const s = window.getSelection?.();
      if (s && codigoRef.current) s.selectAllChildren(codigoRef.current);
    }
  };
  if (falta <= 0) return <p className="mk-conta__codigo mk-conta__texto" role="status" data-testid="whatsapp-codigo-vencido">{t("settings.whatsappCodigoVenceu", "O código venceu. Peça outro.")}</p>;
  return (
    <div className="mk-conta__codigo" data-testid="whatsapp-codigo">
      <div className="min-w-0">
        <p className="mk-conta__dica">{para ? t("settings.whatsappEnvieEstaMensagemPara", "Envie esta mensagem para {{numero}}", { numero: para }) : t("settings.whatsappEnvieEstaMensagem", "Envie esta mensagem")}</p>
        <p ref={codigoRef} className="mk-conta__codigo-texto">{codigo}</p>
        <p className="mk-conta__dica" role="timer">{t("settings.whatsappFalta", "Falta {{tempo}} para vencer.", { tempo: relogio(falta) })}</p>
      </div>
      <Acao celular={celular} papel="secundario" onClick={copiar} testId="whatsapp-copiar">{copiado ? t("settings.whatsappCopiado", "Copiado") : t("settings.whatsappCopiar", "Copiar")}</Acao>
    </div>
  );
}
