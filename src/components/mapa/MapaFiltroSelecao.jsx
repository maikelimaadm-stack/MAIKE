import React from 'react';
import { Check, ChevronDown, ChevronRight, Search, X } from 'lucide-react';
import { Root as Popover, Content as PopoverContent, Trigger as PopoverTrigger, Portal } from '@radix-ui/react-popover';
import MobileSheet, { useCelular } from '@/components/common/MobileSheet';
import { useListaDoSistema } from '@/lib/nativo/listaDoSistema';
import { filtroSemRestricao } from '@/lib/mapaFiltroSelecao';

/**
 * Campo de filtro do mapa, com seleção múltipla. No computador e no tablet a lista abre ancorada ao campo.
 *
 * No celular a lista abre inteira, como toda lista de opções (D-PROD-494/495): no app do iPhone, na lista do
 * sistema; no resto, na folha da página aberta na altura grande, com as mesmas linhas (a caixa de marcar à
 * direita) e o ✓ que conclui. A primeira opção ("Todos") é o filtro sem restrição: no sistema ela é a linha de
 * limpar a escolha.
 */
export default function MapaFiltroSelecao({ value, onChange, children, className = '', 'aria-label': rotulo }) {
  const [busca, setBusca] = React.useState('');
  const [aberta, setAberta] = React.useState(false);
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
  const texto = todas ? padrao?.label : selecionados.length > 1 ? `${selecionados.length} selecionados` : opcoes.find(o => o.value === selecionados[0])?.label;
  const marcar = (valor) => {
    const novos = selecionados.includes(valor) ? selecionados.filter(v => v !== valor) : [...selecionados, valor];
    onChange({ target: { value: novos.length ? novos : padrao.value } });
  };
  const celular = useCelular();
  const noSistema = useListaDoSistema({
    aberta: celular && aberta,
    titulo: rotulo,
    opcoes: opcoes.slice(1).map((o) => ({ id: o.value, rotulo: o.label })),
    marcados: selecionados.map(String),
    multipla: true,
    limpar: padrao?.label,
    aoMarcar: (ids) => onChange({ target: { value: ids.length ? ids : padrao.value } }),
    aoFechar: () => setAberta(false),
  });
  const fechar = () => {
    setAberta(false);
    setBusca('');
  };
  const linhas = <div className="mk-map-multi-options">
    {padrao && <label><span>{padrao.label}</span><input type="checkbox" checked={todas} onChange={() => onChange({ target: { value: padrao.value } })} /></label>}
    {opcoes.slice(1).filter(o => o.label.toLocaleLowerCase('pt-BR').includes(busca.toLocaleLowerCase('pt-BR'))).map(o => <label key={o.value}>
      <span>{o.label}</span><input type="checkbox" checked={selecionados.includes(o.value)} onChange={() => marcar(o.value)} />
    </label>)}
  </div>;

  if (celular) {
    return <>
      <button type="button" role="combobox" aria-label={rotulo} aria-haspopup="dialog" aria-expanded={aberta} className={className} onClick={() => setAberta(true)}>
        <span>{texto || padrao?.label}</span><ChevronRight aria-hidden size={12} />
      </button>
      {aberta && !noSistema ? (
        <MobileSheet
          className="mk-base1-sheet"
          open
          initialLarge
          onClose={fechar}
          label={rotulo}
          title={rotulo}
          // Cada toque já marca; o ✓ só conclui, como o "Concluir" da lista do sistema.
          headerAction={
            <button type="button" className="mk-sheet__new mk-sheet__new--salvar" aria-label="Concluir" title="Concluir" onClick={fechar}>
              <Check size={22} aria-hidden />
            </button>
          }
        >
          {opcoes.length > 8 ? (
            <div className="mk-pill mgs__busca">
              {busca ? (
                <button type="button" className="mk-pill__clear" aria-label="Limpar pesquisa" onClick={() => setBusca('')}>
                  <X size={14} />
                </button>
              ) : (
                <span className="mk-pill__icon" aria-hidden>
                  <Search size={14} />
                </span>
              )}
              <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Pesquisar…" aria-label={`Pesquisar ${rotulo}`} />
            </div>
          ) : null}
          {linhas}
        </MobileSheet>
      ) : null}
    </>;
  }

  return <Popover onOpenChange={() => setBusca('')}>
    <PopoverTrigger asChild>
      <button type="button" role="combobox" aria-label={rotulo} className={className}>
        <span>{texto || padrao?.label}</span><ChevronDown aria-hidden size={12} />
      </button>
    </PopoverTrigger>
    <Portal><PopoverContent align="end" sideOffset={5} collisionPadding={8} className="mk-map-multi-popup" aria-label={rotulo}>
      {/* D-PROD-555: sem título cinza no pop-up (o rótulo já está no campo e no aria-label). */}
      {opcoes.length > 8 && <input type="search" aria-label={`Pesquisar ${rotulo}`} placeholder="Procurar opção..." value={busca} onChange={e => setBusca(e.target.value)} />}
      {linhas}
    </PopoverContent></Portal>
  </Popover>;
}
