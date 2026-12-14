import React from 'react';
import { Check, ChevronDown, ChevronsUpDown, Search, X } from 'lucide-react';
import { Root as Popover, Content as PopoverContent, Trigger as PopoverTrigger, Portal } from '@radix-ui/react-popover';
import { useCelular } from '@/components/common/MobileSheet';
import { focoFicaOndeEsta } from '@/components/cadastro/base1/janelaUnica';
import { abrirMenuDoSistema, menuDoSistemaLigado } from '@/lib/nativo/menuDoSistema';
import { listaDoSistemaDisponivel } from '@/lib/nativo/abasNativasIos';
import { useListaDoSistema } from '@/lib/nativo/listaDoSistema';
import { filtroSemRestricao } from '@/lib/mapaFiltroSelecao';
import { cn } from '@/lib/utils';
import '@/styles/mk-chave.css';

/** Acima disto (contando "Todos") a lista ganha a pesquisa no alto. */
const LIMITE_SEM_PESQUISA = 8;

/**
 * Campo de filtro do mapa, com seleção múltipla. No computador e no tablet a lista abre ancorada ao campo.
 *
 * D-PROD-564 — no celular o campo é um menu suspenso preso a ele (como os da D-PROD-535): no app do iPhone com o
 * pop-up do sistema (`menuDoSistema`, D-PROD-505), é ele que abre, com a marca nas opções escolhidas; cada toque
 * marca ou desmarca uma opção e o campo mostra "N selecionados". No site, no Android, num app sem o pop-up e se o
 * sistema não abrir, abre o menu da página, com o ✓ à esquerda das marcadas; ele fica aberto enquanto se marca e
 * fecha ao tocar fora ou com Esc. A primeira opção ("Todos") é o filtro sem restrição: marcá-la limpa a escolha.
 *
 * D-PROD-564 (padrão do sistema) — no app do iPhone com a lista do sistema, o campo abre a lista do sistema que marca
 * vários (as mesmas opções, na mesma ordem): pesquisa do sistema na lista longa, letras do sistema e a caixa de
 * marcar do sistema; cada toque marca ou desmarca na hora e a folha fecha no Concluir. Sem ela, o pop-up acima.
 */
export default function MapaFiltroSelecao({ value, onChange, children, className = '', 'aria-label': rotulo }) {
  const [busca, setBusca] = React.useState('');
  const [aberta, setAberta] = React.useState(false);
  const botao = React.useRef(/** @type {HTMLButtonElement | null} */ (null));
  const listaRef = React.useRef(/** @type {HTMLDivElement | null} */ (null));
  const vivo = React.useRef(true);
  // D-PROD-571: saiu da tela com o pop-up do sistema aberto → ele fecha também.
  const desistencia = React.useRef(/** @type {AbortController | null} */ (null));
  React.useEffect(() => {
    vivo.current = true;
    return () => {
      vivo.current = false;
      desistencia.current?.abort();
    };
  }, []);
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
  /** Um toque numa linha do menu: "Todos" limpa; as outras marcam ou desmarcam. */
  const tocar = (valor) => {
    if (valor === padrao?.value) onChange({ target: { value: padrao.value } });
    else marcar(valor);
  };
  const celular = useCelular();
  // D-PROD-564: no app do iPhone com a lista do sistema, o menu do celular é a lista do sistema que marca vários.
  const naLista = useListaDoSistema({
    aberta: celular && aberta && listaDoSistemaDisponivel(),
    titulo: rotulo || '',
    opcoes: opcoes.map((o) => ({ id: o.value, rotulo: o.label })),
    marcados: todas ? (padrao ? [padrao.value] : []) : selecionados,
    multipla: true,
    aoMarcar: (ids) => {
      // "Todos" acabou de ser marcado: limpa. Senão, as marcadas sem o "Todos" (nenhuma: volta ao "Todos").
      const semTodos = ids.filter((v) => v !== padrao?.value);
      if (padrao && ids.includes(padrao.value) && !todas) onChange({ target: { value: padrao.value } });
      else onChange({ target: { value: semTodos.length ? semTodos : padrao?.value } });
    },
    aoFechar: () => {
      setAberta(false);
      setBusca('');
    },
  });
  const pesquisavel = opcoes.length > LIMITE_SEM_PESQUISA;
  const termo = busca.toLocaleLowerCase('pt-BR');
  const visiveis = opcoes.slice(1).filter(o => o.label.toLocaleLowerCase('pt-BR').includes(termo));

  if (celular) {
    const fechar = () => {
      setAberta(false);
      setBusca('');
    };
    const abrir = async () => {
      if (listaDoSistemaDisponivel() || !menuDoSistemaLigado()) {
        setAberta(true);
        return;
      }
      desistencia.current?.abort();
      const esta = new AbortController();
      desistencia.current = esta;
      const r = await abrirMenuDoSistema(botao.current, {
        titulo: rotulo || '',
        opcoes: opcoes.map((o, i) => ({ id: o.value, titulo: o.label, marcado: i === 0 ? todas : selecionados.includes(o.value) })),
      }, { sinal: esta.signal });
      if (desistencia.current === esta) desistencia.current = null;
      if (!vivo.current) return;
      // `null`: o sistema não abriu; abre o menu da página.
      if (r === null) setAberta(true);
      else if ('id' in r) tocar(r.id);
    };
    const itens = () => /** @type {HTMLElement[]} */ (Array.from(listaRef.current?.querySelectorAll("[role='menuitemcheckbox']") ?? []));
    /** @param {React.KeyboardEvent<HTMLDivElement>} e */
    const andar = (e) => {
      const lista = itens();
      if (!lista.length || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
      e.preventDefault();
      const i = lista.indexOf(/** @type {HTMLElement} */ (document.activeElement));
      const prox = e.key === 'Home' ? 0 : e.key === 'End' ? lista.length - 1 : e.key === 'ArrowDown' ? (i + 1) % lista.length : (i - 1 + lista.length) % lista.length;
      lista[prox]?.focus();
    };
    /** @param {{ value: string, label: string }} o @param {boolean} on */
    const linha = (o, on) => (
      <button
        key={o.value}
        type="button"
        role="menuitemcheckbox"
        aria-checked={on}
        data-state={on ? 'checked' : 'unchecked'}
        className={cn('mk-mapa-menu__item', on && 'is-on')}
        data-opcao={o.value}
        onClick={() => tocar(o.value)}
      >
        <span className="mk-mapa-menu__marca" aria-hidden>{on ? <Check size={16} /> : null}</span>
        <span className="mk-mapa-menu__txt">{o.label}</span>
      </button>
    );
    return (
      <Popover open={aberta && !naLista} onOpenChange={(o) => (o ? abrir() : fechar())}>
        <PopoverTrigger asChild>
          <button ref={botao} type="button" role="combobox" aria-label={rotulo} aria-haspopup="menu" aria-expanded={aberta} className={cn(className, 'mk-mapa-menu__campo')}>
            <span>{texto || padrao?.label}</span><ChevronsUpDown aria-hidden size={14} />
          </button>
        </PopoverTrigger>
        <Portal>
          <PopoverContent
            align="end"
            sideOffset={6}
            collisionPadding={8}
            className="mk-menu mk-mapa-menu z-[10000]"
            data-ds-surface="overlay"
            // O Esc fecha só o menu (o Radix já o fechou): não chega à folha de baixo.
            onKeyDown={(e) => {
              if (e.key === 'Escape') e.stopPropagation();
            }}
            onOpenAutoFocus={(e) => {
              e.preventDefault();
              if (pesquisavel) return;
              const lista = itens();
              (lista.find((el) => el.getAttribute('aria-checked') === 'true') ?? lista[0])?.focus();
            }}
            onCloseAutoFocus={(e) => {
              if (focoFicaOndeEsta(e)) return;
              e.preventDefault();
              botao.current?.focus();
            }}
          >
            {pesquisavel ? (
              <div className="mk-mapa-menu__busca">
                <Search size={14} aria-hidden />
                <input type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Pesquisar…" aria-label={`Pesquisar ${rotulo}`} />
                {busca ? (
                  <button type="button" aria-label="Limpar pesquisa" onClick={() => setBusca('')}>
                    <X size={14} aria-hidden />
                  </button>
                ) : null}
              </div>
            ) : null}
            <div ref={listaRef} role="menu" aria-label={rotulo} className="mk-mapa-menu__lista" onKeyDown={andar}>
              {padrao ? linha(padrao, todas) : null}
              {visiveis.map((o) => linha(o, selecionados.includes(o.value)))}
            </div>
          </PopoverContent>
        </Portal>
      </Popover>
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
      {pesquisavel && <input type="search" aria-label={`Pesquisar ${rotulo}`} placeholder="Procurar opção..." value={busca} onChange={e => setBusca(e.target.value)} />}
      {linhas}
    </PopoverContent></Portal>
  </Popover>;
}
