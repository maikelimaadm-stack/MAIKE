import React from "react";
import { getCurrentUser, ehAdministrador } from "@/services/sessionService";
import { useQuery } from "@tanstack/react-query";
import { Info, Layers, Lock } from "lucide-react";
import GerenciadorIcones from "../components/configuracoes/GerenciadorIcones";
import CadastroWorkspace from "@/components/cadastro/CadastroWorkspace";

/**
 * Configurações Gerais — escopo P0.1.
 *
 * Mantém apenas a configuração de ícones (`ConfiguracaoIcone`), que é consumida
 * pelo Mapa Geral para renderizar áreas, pontos, cochos, depósitos e lotes.
 *
 * O editor de menus foi removido: a navegação passou a ter SSOT único em
 * `src/lib/menuConfig.js`, validado por `gate:product-scope`.
 */
export default function ConfiguracoesGerais() {
  const { data: currentUser = null, isPending: usuarioCarregando } = useQuery({
    queryKey: ['configuracoes-gerais-user'],
    queryFn: () => getCurrentUser(),
    staleTime: 5 * 60 * 1000
  });

  // D-PROD-539: enquanto o usuário não chega, nada de "Acesso restrito" piscando para o administrador.
  if (usuarioCarregando) {
    return (
      <CadastroWorkspace mode="list" title="Configurações Gerais" subtitle="Carregando…">
        {null}
      </CadastroWorkspace>
    );
  }

  // A regra de admin vive no service: era a mesma linha aqui e no Layout.
  const isAdmin = ehAdministrador(currentUser);

  if (!isAdmin) {
    return (
      <CadastroWorkspace
        mode="list"
        title="Configurações Gerais"
        subtitle="Acesso restrito a administradores."
      >
        {/* D-PROD-555: aviso numa linha da lista agrupada, nas cores do tema (sem caixa âmbar). */}
        <div className="mk-fm mx-auto w-full max-w-2xl">
          <section className="mk-fm__secao" aria-label="Acesso restrito">
            <div className="mk-fm__grupo">
              <div className="mk-fm__linha" style={{ cursor: "default" }}>
                <span className="mk-fm__icone" aria-hidden="true"><Lock /></span>
                <span className="mk-fm__textos">
                  <span className="mk-fm__nome">Acesso restrito</span>
                  <span className="mk-fm__sub">As configurações do sistema são exibidas apenas para administrador.</span>
                </span>
              </div>
            </div>
          </section>
        </div>
      </CadastroWorkspace>
    );
  }

  return (
    <CadastroWorkspace
      mode="list"
      title="Configurações Gerais"
      subtitle="Ícones e parâmetros do Mapa Geral."
    >
      {/* D-PROD-555: a tela é uma lista de ajustes em grupos (cartão arredondado, linhas finas), nas cores do tema. */}
      <div className="mk-fm mx-auto h-full w-full max-w-2xl overflow-y-auto">
      <GerenciadorIcones />

      <section className="mk-fm__secao" aria-label="Regras de Ícones Mistos">
        <div className="mk-fm__titulo">Regras de Ícones Mistos</div>
        <div className="mk-fm__grupo">
          <div className="mk-fm__linha" style={{ cursor: "default", alignItems: "flex-start" }}>
            <span className="mk-fm__icone" aria-hidden="true"><Info /></span>
            <div className="mk-fm__textos">
              <span className="mk-fm__nome">Como funciona</span>
            <div className="mk-fm__sub mt-1 space-y-1">
              <p>Quando há múltiplos lotes de categorias diferentes na mesma área, o sistema agrupa e mostra o total de cabeças.</p>
              <p>O ícone <strong>MISTO</strong> sai pronto do próprio sistema, pelo sexo e pela faixa de idade da Categoria de Manejo de cada lote.</p>
              <p>Não é preciso cadastrar nada no gerenciador acima: o ícone do lote não é mais cadastrado lá.</p>
            </div>
            </div>
          </div>
          <div className="mk-fm__linha" style={{ cursor: "default", alignItems: "flex-start" }}>
            <span className="mk-fm__icone" aria-hidden="true"><Layers /></span>
            <div className="mk-fm__textos">
              <span className="mk-fm__nome">Exemplo de uso</span>
              <div className="mk-fm__sub mt-1 space-y-1">
                <p>Área com 50 Bezerros + 30 Vacas = mostra 80 cabeças com ícone MISTO.</p>
                <p>Área com apenas 100 Bois = mostra 100 cabeças com o ícone específico de Boi.</p>
              </div>
            </div>
          </div>
        </div>
        <p className="mk-fm__explica">Configure ícones para áreas com múltiplas categorias</p>
      </section>
      </div>
    </CadastroWorkspace>
  );
}
