import React from "react";

/**
 * A trava por rótulo do Layout lê o texto do botão ("Excluir", "Salvar"…) e exige a ação comum da tela. Onde os botões já
 * seguem a regra EXATA do servidor, ela não vale: a marca `data-permissao-explicita` avisa. As janelas, os menus e as
 * folhas nascem fora da tela (portal no `body`) e perdiam a marca; por este contexto elas a herdam de quem as abriu.
 * O servidor continua decidindo (403).
 */
const PermissaoExplicitaContext = React.createContext(false);

const MARCA = Object.freeze({ "data-permissao-explicita": "" });
const SEM_MARCA = Object.freeze({});

/** As props da raiz de uma janela, menu ou folha: a marca, se quem abriu a tem. @returns {Record<string, string>} */
export const usePermissaoExplicita = () => (React.useContext(PermissaoExplicitaContext) ? MARCA : SEM_MARCA);

/** A tela (ou parte dela) cujos botões já seguem a regra do servidor. @param {{ children: React.ReactNode }} props */
export default function AreaPermissaoExplicita({ children }) {
  return (
    <PermissaoExplicitaContext.Provider value>
      <div {...MARCA} className="contents">
        {children}
      </div>
    </PermissaoExplicitaContext.Provider>
  );
}
