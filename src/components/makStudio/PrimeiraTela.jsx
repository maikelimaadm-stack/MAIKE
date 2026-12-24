import React, { useEffect } from "react";
import CadastroWorkspace from "@/components/cadastro/CadastroWorkspace";
import { BASE1_WORKSPACE_LIST_VISUAL } from "@/components/cadastro/base1/base1VisualPreset";
import MenuSuspenso from "@/components/common/MenuSuspenso";
import { Botao, Nota } from "./PecasDoStudio";
import { ICONE_DA_ACAO } from "@/lib/icones/iconesDoSistema";
import { t } from "@/lib/i18n";

const Mais = ICONE_DA_ACAO.maisOpcoes.web;

/** @typedef {{ id: string, nome: string, nota: string, Icone: any }} Pronto */
/** @typedef {{ id: string, nome: string, nota: React.ReactNode, Icone: any, lado: React.ReactNode }} Meu */
/**
 * A primeira tela de cada parte do MAK Studio: a pergunta, os prontos para escolher e, embaixo, o que a pessoa já tem. O
 * mesmo desenho em módulos, automações e relatórios, para quem aprendeu uma saber as outras.
 * @param {{ alto: React.ReactNode, pergunta: string, nota: string, prontos: Pronto[], quantos: number, aoEscolher: (id: string) => void, verTodos: () => void,
 *   botoes: Array<{ id: string, rotulo: string, Icone: any, fazer: () => void }>, mais?: Array<{ id: string, titulo: string, simbolo?: any, fazer: () => void }>,
 *   titulo: string, meus: Meu[]|null, erro?: React.ReactNode, verTabela: () => void, testId?: string }} props `meus` nulo: ainda carrega
 */
export default function PrimeiraTela({ alto, pergunta, nota, prontos, quantos, aoEscolher, verTodos, botoes, mais = [], titulo, meus, erro = null, verTabela, testId = undefined }) {
  // O botão da conversa cobriria o Abrir da lista; aqui ele já está em "Pedir ao MAK IA".
  useEffect(() => { document.body.classList.add("is-studio-inicio"); return () => document.body.classList.remove("is-studio-inicio"); }, []);
  return (
    <CadastroWorkspace title="MAK Studio" {...BASE1_WORKSPACE_LIST_VISUAL}>
      <div className="mk-studio" data-testid="studio-inicio" data-parte={testId}>
        {alto}
        <div className="mk-studio__corpo">
          <div className="mk-inicio__pergunta"><h2>{pergunta}</h2><p>{nota}</p></div>
          {prontos.length ? (
            <div className="mk-inicio__prontos">
              {prontos.map(({ id, nome, nota: sobre, Icone }) => (
                <button key={id} type="button" className="mk-inicio__pronto" onClick={() => aoEscolher(id)}>
                  <span className="mk-inicio__icone"><Icone aria-hidden /></span>
                  <span className="mk-inicio__texto"><b>{nome}</b><span>{sobre}</span></span>
                </button>
              ))}
            </div>
          ) : null}
          <div className="mk-inicio__outros">
            {quantos ? <Botao rotulo={t("studio.verTodosOsProntos", "Ver os {{n}} prontos", { n: quantos })} onClick={verTodos} /> : null}
            {botoes.map(({ id, rotulo, Icone, fazer }) => <button key={id} type="button" className="tb-btn tb-btn-gray" onClick={fazer}><Icone className="h-4 w-4" aria-hidden /> {rotulo}</button>)}
            {mais.length ? (
              <MenuSuspenso
                className="tb-btn tb-btn-icon" rotulo={t("common.maisOpcoes", "Mais opções")} icone={<Mais className="h-4 w-4" aria-hidden />}
                menu={{ itens: mais.map(({ fazer: _fazer, ...i }) => i), aoEscolher: (id) => mais.find((i) => i.id === id)?.fazer() }}
              />
            ) : null}
          </div>
          {erro}
          {meus?.length ? (
            <section className="mk-inicio__meus" data-testid="studio-meus">
              <div className="mk-studio__cab"><h3>{titulo}</h3><button type="button" className="mk-inicio__link" onClick={verTabela}>{t("studio.verEmTabela", "Ver em tabela")}</button></div>
              <ul className="mk-studio__linhas">
                {meus.map(({ id, nome, nota: detalhe, Icone, lado }) => (
                  <li key={id} className="mk-studio__linha">
                    <span className="mk-inicio__icone"><Icone aria-hidden /></span>
                    <div className="mk-studio__texto"><b>{nome}</b><span>{detalhe}</span></div>
                    {lado}
                  </li>
                ))}
              </ul>
            </section>
          ) : meus || erro ? null : <Nota>{t("common.carregando", "Carregando…")}</Nota>}
        </div>
      </div>
    </CadastroWorkspace>
  );
}

/** Mudar em cinza e Abrir em verde; o que falta terminar tem um botão só. @param {{ nome: string, pronto: boolean, abrir: () => void, mudar: () => void }} props */
export const AbrirOuMudar = ({ nome, pronto, abrir, mudar }) => (pronto ? (
  <>
    <Botao rotulo={t("studio.mudar", "Mudar")} nome={`${t("studio.mudar", "Mudar")}: ${nome}`} onClick={mudar} />
    <button type="button" className="tb-btn tb-btn-green" aria-label={`${t("studio.abrirModulo", "Abrir")}: ${nome}`} onClick={abrir}>{t("studio.abrirModulo", "Abrir")}</button>
  </>
) : <Botao rotulo={t("studio.continuar", "Continuar")} nome={`${t("studio.continuar", "Continuar")}: ${nome}`} onClick={mudar} />);
