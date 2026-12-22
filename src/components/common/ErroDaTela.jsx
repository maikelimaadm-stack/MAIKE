/**
 * D-PROD-567 — tela de erro: um erro ao desenhar uma tela não deixa o app em branco e sem saída.
 *
 * Envolve as rotas (`App.jsx`) e o conteúdo do `Layout` (o menu continua usável quando só a tela quebra). Mostra
 * "Algo deu errado nesta tela" com "Tentar de novo" (desenha a tela outra vez) e "Voltar ao início". Trocar de
 * endereço também limpa o erro (`chave`), para o menu levar a outra tela normalmente. Igual no app e no site (R14).
 */
import React from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { registrarErroDoApp } from '@/lib/app/errosDoApp';
import { t } from '@/lib/i18n';

/**
 * @typedef {{ children?: React.ReactNode, chave?: string, aoVoltarAoInicio?: () => void }} PropsDaFronteira
 * @typedef {{ erro: unknown }} EstadoDaFronteira
 */

/** @extends {React.Component<PropsDaFronteira, EstadoDaFronteira>} */
export class FronteiraDeErroDaTela extends React.Component {
  /** @param {PropsDaFronteira} props */
  constructor(props) {
    super(props);
    /** @type {EstadoDaFronteira} */
    this.state = { erro: null };
    this.tentarDeNovo = this.tentarDeNovo.bind(this);
    this.voltarAoInicio = this.voltarAoInicio.bind(this);
  }

  /** @param {unknown} erro */
  static getDerivedStateFromError(erro) {
    return { erro: erro ?? new Error('erro ao desenhar a tela') };
  }

  /** @param {unknown} erro */
  componentDidCatch(erro) {
    console.error('Erro ao desenhar a tela:', erro);
    registrarErroDoApp(erro, 'tela');
  }

  /** @param {PropsDaFronteira} anteriores */
  componentDidUpdate(anteriores) {
    if (this.state.erro && anteriores.chave !== this.props.chave) this.setState({ erro: null });
  }

  tentarDeNovo() {
    this.setState({ erro: null });
  }

  voltarAoInicio() {
    this.setState({ erro: null });
    if (typeof this.props.aoVoltarAoInicio === 'function') this.props.aoVoltarAoInicio();
    else if (typeof window !== 'undefined') window.location.assign('/');
  }

  render() {
    if (!this.state.erro) return this.props.children ?? null;
    return (
      <div role="alert" data-testid="erro-da-tela" className="mx-auto max-w-md p-6 text-center text-foreground">
        <p className="text-base font-semibold">{t("errors.algoDeuErradoNestaTela", "Algo deu errado nesta tela")}</p>
        <p className="mt-2 text-sm text-muted-foreground">{t("errors.tenteDeNovoSeContinuarVolteAo", "Tente de novo. Se continuar, volte ao início e abra a tela outra vez.")}</p>
        <div className="mt-4 flex flex-wrap justify-center gap-2">
          <Button variant="outline" onClick={this.voltarAoInicio} data-testid="erro-da-tela-inicio">
            {t("common.voltarAoInicio", "Voltar ao início")}
          </Button>
          <Button onClick={this.tentarDeNovo} data-testid="erro-da-tela-tentar">
            {t("errors.tentarDeNovo", "Tentar de novo")}
          </Button>
        </div>
      </div>
    );
  }
}

/**
 * A fronteira ligada ao roteador: o endereço atual é a chave (mudou, limpa o erro) e "Voltar ao início" navega para
 * a raiz sem recarregar o app.
 * @param {{ children?: React.ReactNode }} props
 */
export default function ErroDaTela({ children }) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  return (
    <FronteiraDeErroDaTela chave={pathname} aoVoltarAoInicio={() => navigate('/')}>
      {children}
    </FronteiraDeErroDaTela>
  );
}
