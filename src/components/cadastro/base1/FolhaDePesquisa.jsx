import React from "react";
import { Check, Search, X } from "lucide-react";
import MobileSheet from "@/components/common/MobileSheet";
import { useListaDoSistema } from "@/lib/nativo/listaDoSistema";

/**
 * D-PROD-524 — a pesquisa da lista no celular abre no mesmo padrão do "Configurar colunas": uma folha com o título
 * "Pesquisar", o campo de pesquisa padrão (a pílula das folhas) e, embaixo, os registros que casam. ✓ aplica a
 * pesquisa na lista; ✕ descarta e volta ao que estava aplicado; tocar num registro o escolhe.
 *
 * No iPhone (app instalado) é a folha do sistema, com a barra de pesquisa da Apple (`useListaDoSistema`): o
 * "Filtrar" aplica, o "Cancelar" descarta, tocar num registro o escolhe. No site, no Android e se o sistema recusar,
 * a folha da página.
 *
 * @param {object} props
 * @param {boolean} props.aberta
 * @param {() => void} props.aoFechar
 * @param {string} props.valor o texto que está no campo
 * @param {(v: string) => void} props.aoMudar
 * @param {(v?: string) => void} [props.aoAplicar]
 * @param {string} [props.valorAplicado] o que está aplicado na lista (o ✕ volta para ele)
 * @param {string} [props.dica]
 * @param {{ id: string; label: string; secondary?: string }[]} [props.sugestoes]
 * @param {(item: { id: string; label: string; secondary?: string }) => void} [props.aoEscolherSugestao]
 */
export default function FolhaDePesquisa({
  aberta,
  aoFechar,
  valor,
  aoMudar,
  aoAplicar,
  valorAplicado = "",
  dica = "Pesquisar…",
  sugestoes = [],
  aoEscolherSugestao,
}) {
  const termo = valor.trim();
  const campo = React.useRef(/** @type {HTMLInputElement | null} */ (null));
  /** O que a pessoa escreveu na barra do sistema (o "Filtrar" aplica isso). */
  const digitado = React.useRef(valor);
  digitado.current = valor;

  const aplicar = (texto = valor) => {
    aoAplicar?.(texto);
    aoFechar();
  };
  const descartar = () => {
    if (valor !== valorAplicado) aoMudar(valorAplicado);
    aoFechar();
  };
  const escolher = (/** @type {{ id: string; label: string; secondary?: string }} */ item) => {
    if (aoEscolherSugestao) aoEscolherSugestao(item);
    else {
      aoMudar(item.label);
      aoAplicar?.(item.label);
    }
    aoFechar();
  };

  const vistas = termo ? sugestoes : [];
  const fechouPeloSistema = React.useRef(false);
  const noSistema = useListaDoSistema({
    aberta,
    titulo: "Pesquisar",
    opcoes: vistas.map((s) => ({ id: s.id, rotulo: s.label, ...(s.secondary ? { detalhe: s.secondary } : {}) })),
    remota: true,
    dica: dica.replace(/…$/, ""),
    vazio: termo ? "Nenhum registro encontrado" : "Digite para pesquisar",
    acao: "Filtrar",
    termo: valor,
    focar: true,
    aoPesquisar: (texto) => aoMudar(texto),
    aoEscolher: (id) => {
      const item = sugestoes.find((s) => s.id === id);
      fechouPeloSistema.current = true;
      if (item) escolher(item);
    },
    aoAcao: (texto) => {
      fechouPeloSistema.current = true;
      aplicar(texto || digitado.current);
    },
    aoFechar: () => {
      if (fechouPeloSistema.current) {
        fechouPeloSistema.current = false;
        return;
      }
      descartar();
    },
  });

  React.useEffect(() => {
    if (!aberta || noSistema) return;
    const t = setTimeout(() => campo.current?.focus(), 60);
    return () => clearTimeout(t);
  }, [aberta, noSistema]);

  if (!aberta || noSistema) return null;

  return (
    <MobileSheet
      open
      onClose={descartar}
      label="Pesquisar"
      title="Pesquisar"
      className="mk-config-sheet mk-pesquisa-sheet"
      headerAction={
        <button type="button" className="mk-sheet__new mk-btn-ok" aria-label="Aplicar pesquisa" title="Aplicar" onClick={() => aplicar()}>
          <Check size={22} aria-hidden />
        </button>
      }
    >
      <div className="mk-pill mgs__busca" data-testid="mk-pesquisa-campo">
        {valor ? (
          <button type="button" className="mk-pill__clear" aria-label="Limpar pesquisa" onClick={() => aoMudar("")}>
            <X size={14} />
          </button>
        ) : (
          <span className="mk-pill__icon" aria-hidden>
            <Search size={14} />
          </span>
        )}
        <input
          ref={campo}
          type="text"
          inputMode="search"
          enterKeyHint="search"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          value={valor}
          onChange={(e) => aoMudar(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              aplicar();
            }
          }}
          placeholder={dica}
          aria-label={dica}
        />
      </div>
      <div className="mgs__lista mk-pesquisa__lista" role="listbox" aria-label="Registros encontrados">
        {!termo ? <div className="mgs__vazio">Digite para pesquisar</div> : null}
        {termo && !vistas.length ? <div className="mgs__vazio">Nenhum registro encontrado</div> : null}
        {vistas.map((item) => (
          <button key={item.id} type="button" role="option" aria-selected={false} className="mgs__op mk-pesquisa__op" onClick={() => escolher(item)}>
            <span className="mk-pesquisa__rotulo">{item.label}</span>
            {item.secondary ? <span className="mk-pesquisa__detalhe">{item.secondary}</span> : null}
          </button>
        ))}
      </div>
    </MobileSheet>
  );
}
