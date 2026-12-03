import React from "react";
import { Item, Kpis, ListaItens } from "@/components/mapa/detalhes-lote/blocos";
import { IconeCategoria } from "@/components/mapa/detalhes-lote/pecas";
import { BarrasParticipacao, ChipSituacao } from "@/components/mapa/detalhes-lote/BlocosLote";
import { fmtInt, fmtNum, fmtPct, ordenarLotes } from "@/components/mapa/detalhes-lote/catalogo";
import { somarPorCategoria } from "@/domain/rebanho/somaPorCategoria";
import "@/styles/mk-dp-lotes.css";
import { usePasto } from "@/components/mapa/detalhes-lote/pastoContexto";

/** @typedef {import('@/components/mapa/detalhes-lote/catalogo').ModeloDetalhes} ModeloDetalhes */

/**
 * Vista Resumo da aba Lotes (v12): 5 números do pasto e a lista dos lotes por
 * nome e toque para abrir o lote. Os manejos continuam acessíveis para a área ou para o lote aberto.
 *
 * Rebanho por pasto × categoria, etapa 2: posições do MESMO grupo (categoria · sexo · categoria de manejo ·
 * identificador) vindas de entradas diferentes aparecem numa linha só, com as cabeças somadas. Só a lista muda:
 * tocar na linha abre a posição com mais cabeças do grupo, e os manejos continuam por posição.
 */
export function VistaResumo() {
  const { modelo, dados, empurrar } = usePasto();
  const m = /** @type {ModeloDetalhes} */ (modelo);
  const lotes = React.useMemo(() => ordenarLotes(m.lotes, { chave: "nome", dir: 1 }), [m.lotes]);
  const grupos = React.useMemo(() => somarPorCategoria(lotes), [lotes]);
  const pasto = m.area?.nome || dados.areaNome;
  const titulo = `${pasto} (${m.resumo.cab})`;

  return (
    <>
      <Kpis
        colunas={5}
        className="mk-dp-resumo-indicadores"
        distribuicao="var(--mk-dp-resumo-colunas)"
        itens={[
          { chave: "cab", rotulo: "Cabeças", valor: m.resumo.cab },
          { chave: "peso", rotulo: "Peso médio (kg)", valor: m.resumo.pesoMedio },
          { chave: "projetado", rotulo: <span title="Peso médio projetado (kg)">Projetado (kg)</span>, valor: m.resumo.pesoMedioProjetado },
          { chave: "uaha", rotulo: "UA/ha", valor: m.resumo.uaHa },
          { chave: "kgpvha", rotulo: "kg PV/ha", valor: m.resumo.kgPvHa },
        ]}
      />
      <ListaItens
        titulo={titulo}
        className="mk-dp-resumo-lotes"
        rotulo="Lotes do pasto"
      >
        {grupos.map((g) => {
          if (g.posicoes.length > 1) {
            const l = g.principal;
            const nome = [l.categoria, l.ident.sigla || l.ident.identificador].filter(Boolean).join(" · ") || l.nome;
            const peso = g.peso !== null ? `${fmtNum(g.peso, 1)} kg` : "—";
            const pior = g.posicoes.reduce((a, b) => (b.gravidade > a.gravidade ? b : a));
            return (
              <Item
                textoAutomatico
                key={g.chave}
                imagem={<IconeCategoria figura={l.subicone} tamanho={30} />}
                cor={l.ident.identificadorCor}
                titulo={nome}
                title={`${nome}: ${fmtInt(g.cab)} cab somadas de ${g.posicoes.length} entradas · ${peso}`}
                meta={`${fmtInt(g.cab)} cab · ${g.posicoes.length} entradas · ${peso}`}
                sub={
                  <BarrasParticipacao
                    curto
                    cab={g.partCab !== null ? { texto: fmtPct(g.partCab), barra: g.partCab } : null}
                    ua={g.partUA !== null ? { texto: fmtPct(g.partUA), barra: g.partUA } : null}
                  />
                }
                chip={<ChipSituacao situacao={pior.situacao} />}
                chevron
                onClick={() => empurrar({ tipo: "lote", loteId: l.id })}
              />
            );
          }
          const l = g.principal;
          return (
          <Item
            textoAutomatico
            key={l.id}
            imagem={<IconeCategoria figura={l.subicone} tamanho={30} />}
            cor={l.ident.identificadorCor}
            titulo={l.nome}
            title={`${l.nome}: ${l.textos.meta.replace(" cb ·", " cab ·")} · ${l.textos.pesoKg}`}
            meta={`${String(l.nome).startsWith(l.categoria) ? l.textos.meta.replace(" cb ·", " cab ·").replace(` · ${l.categoria}`, "") : l.textos.meta.replace(" cb ·", " cab ·")} · ${l.textos.pesoKg}`}
            sub={<BarrasParticipacao curto cab={l.valores?.partCab} ua={l.valores?.partUA} />}
            chip={<ChipSituacao situacao={l.situacao} />}
            chevron
            onClick={() => empurrar({ tipo: "lote", loteId: l.id })}
          />
          );
        })}
      </ListaItens>
    </>
  );
}

export default VistaResumo;
