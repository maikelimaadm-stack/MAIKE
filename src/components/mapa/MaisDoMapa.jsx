/*
 * D-PROD-602 — o "+" do Mapa Geral no celular.
 *
 * No celular a régua deixou de ser um botão solto na coluna do mapa: ela é uma opção do "+" ("Medir distância e área"),
 * junto das ações da aba (Editar pontos na aba Pontos, Lançar atividade na aba Atividades). O "+" usa as mesmas peças
 * do "+" do editor no mapa (D-PROD-449): o véu com desfoque, as opções que sobem uma a uma e o + que vira ✕.
 * Computador e tablet continuam com os botões de sempre (MapaGeral decide pelo `useCelular`).
 */
import React from "react";
import { ICONE_DA_ACAO } from "@/lib/icones/iconesDoSistema";
import { useVoltar } from "@/lib/app/botaoVoltar";
import "@/styles/editor-no-mapa.css";
import { t } from "@/lib/i18n";

/**
 * @typedef {{ id: string, texto: string, icone: any, onEscolher: () => void }} OpcaoDoMais
 */

/**
 * @param {{ opcoes: OpcaoDoMais[] }} props
 */
export default function MaisDoMapa({ opcoes }) {
  const [aberto, setAberto] = React.useState(false);
  const fechar = React.useCallback(() => setAberto(false), []);
  // o voltar do Android fecha as opções (como o ✕)
  useVoltar(fechar, { ativo: aberto });
  if (!opcoes.length) return null;
  const IconeMais = ICONE_DA_ACAO.novo.web;
  return (
    <>
      {aberto ? <div className="mk-editor-mapa__fundo mk-dial-mapa__veu mk-mapa-mais__veu" onClick={fechar} data-testid="mapa-mais-veu" /> : null}
      <div className={aberto ? "mk-mapa-mais mk-dial-mapa is-open" : "mk-mapa-mais mk-dial-mapa"} data-testid="mapa-mais">
        {aberto ? (
          <div className="mk-editor-mapa__opcoes" role="menu" aria-label={t("maps.acoesDoMapa", "Ações do mapa")}>
            {opcoes.map((o, i) => {
              const Icone = o.icone;
              return (
                <button key={o.id} type="button" role="menuitem" className="mk-editor-mapa__opcao mk-dial__item" data-testid={`mapa-mais-${o.id}`}
                  style={/** @type {React.CSSProperties} */ ({ "--d": `${(opcoes.length - 1 - i) * 38}ms` })}
                  onClick={() => { setAberto(false); o.onEscolher(); }}>
                  <span className="mk-dial__rotulo">{o.texto}</span>
                  <span className="mk-dial__ic" aria-hidden><Icone aria-hidden /></span>
                </button>
              );
            })}
          </div>
        ) : null}
        <button type="button" className="mk-mapa-novo-ponto" data-mk-novo-ponto="" data-testid="mapa-mais-botao"
          aria-label={aberto ? t("common.fechar", "Fechar") : t("maps.acoesDoMapa", "Ações do mapa")} title={aberto ? t("common.fechar", "Fechar") : t("maps.acoesDoMapa", "Ações do mapa")} aria-expanded={aberto} aria-haspopup="menu"
          onClick={() => setAberto((v) => !v)}>
          <IconeMais size={30} strokeWidth={2.6} aria-hidden />
        </button>
      </div>
    </>
  );
}
