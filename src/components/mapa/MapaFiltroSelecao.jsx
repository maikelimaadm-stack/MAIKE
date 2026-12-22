import React from 'react';
import { Root as Popover, Content as PopoverContent, Trigger as PopoverTrigger, Portal } from '@radix-ui/react-popover';
import { useCelular } from '@/components/common/MobileSheet';
import B1MultiSelecao from '@/components/cadastro/base1/B1MultiSelecao';
import { filtroSemRestricao } from '@/lib/mapaFiltroSelecao';
import { ICONE_DO_CONTROLE } from '@/lib/icones/iconesDoSistema';
import { t } from '@/lib/i18n';

// R17: o ícone vem da biblioteca única (o mesmo desenho de antes).
const ChevronDown = ICONE_DO_CONTROLE.setaAbaixo.web;

/** Acima disto (contando "Todos") a lista ganha a pesquisa no alto. */
const LIMITE_SEM_PESQUISA = 8;

/**
 * Campo de filtro do mapa, com seleção múltipla. No computador e no tablet a lista abre ancorada ao campo.
 *
 * MODELO BASE1 DO CELULAR (D-PROD-593): no celular o campo é o "marcar vários" do modelo (`B1MultiSelecao`), dentro
 * da linha (`B1Linha`) que quem monta põe em volta: o valor à direita com a setinha; tocar abre a lista do modelo
 * (pesquisa, caixa quadrada à direita, ✓ do topo conclui) e, no app do iPhone, a lista do sistema que marca vários
 * (R16, já dentro da peça). A primeira opção ("Todos") é o filtro sem restrição: não entra na lista; nada marcado é
 * "Todos" (o campo mostra o nome dela) e desmarcar a última volta a ele.
 */
export default function MapaFiltroSelecao({ value, onChange, children, className = '', 'aria-label': rotulo }) {
  const [busca, setBusca] = React.useState('');
  const opcoes = [];
  const ler = (nos) => React.Children.forEach(nos, (no) => {
    if (!React.isValidElement(no)) return;
    const props = /** @type {{value?: string, children?: React.ReactNode}} */ (no.props);
    if (no.type === 'option') opcoes.push({ value: String(props.value), label: String(props.children) });
    else if (no.type === React.Fragment) ler(props.children);
  });
  ler(children);
  const padrao = opcoes[0];
  const todas = filtroSemRestricao(value);
  const selecionados = todas ? [] : Array.isArray(value) ? value : [value];
  const texto = todas ? padrao?.label : selecionados.length > 1 ? t("maps.selecionados", "{{nSelecionados}} selecionados", { nSelecionados: selecionados.length }) : opcoes.find(o => o.value === selecionados[0])?.label;
  const marcar = (valor) => {
    const novos = selecionados.includes(valor) ? selecionados.filter(v => v !== valor) : [...selecionados, valor];
    onChange({ target: { value: novos.length ? novos : padrao.value } });
  };
  const celular = useCelular();
  const pesquisavel = opcoes.length > LIMITE_SEM_PESQUISA;
  const termo = busca.toLocaleLowerCase('pt-BR');
  const visiveis = opcoes.slice(1).filter(o => o.label.toLocaleLowerCase('pt-BR').includes(termo));

  if (celular) {
    return (
      <B1MultiSelecao
        rotulo={rotulo || ''}
        opcoes={opcoes.slice(1)}
        valor={selecionados}
        // Nada marcado: volta ao "Todos" (o filtro sem restrição), como antes.
        onChange={(proximos) => onChange({ target: { value: proximos.length ? proximos : padrao?.value } })}
        placeholder={padrao?.label}
      />
    );
  }

  const linhas = <div className="mk-map-multi-options">
    {padrao && <label><span>{padrao.label}</span><input type="checkbox" checked={todas} onChange={() => onChange({ target: { value: padrao.value } })} /></label>}
    {visiveis.map(o => <label key={o.value}>
      <span>{o.label}</span><input type="checkbox" checked={selecionados.includes(o.value)} onChange={() => marcar(o.value)} />
    </label>)}
  </div>;

  return <Popover onOpenChange={() => setBusca('')}>
    <PopoverTrigger asChild>
      <button type="button" role="combobox" aria-label={rotulo} className={className}>
        <span>{texto || padrao?.label}</span><ChevronDown aria-hidden size={12} />
      </button>
    </PopoverTrigger>
    <Portal><PopoverContent align="end" sideOffset={5} collisionPadding={8} className="mk-map-multi-popup" aria-label={rotulo}>
      {/* D-PROD-555: sem título cinza no pop-up (o rótulo já está no campo e no aria-label). */}
      {pesquisavel && <input type="search" aria-label={t("common.pesquisar", "Pesquisar {{rotulo}}", { rotulo })} placeholder={t("maps.procurarOpcao", "Procurar opção...")} value={busca} onChange={e => setBusca(e.target.value)} />}
      {linhas}
    </PopoverContent></Portal>
  </Popover>;
}
