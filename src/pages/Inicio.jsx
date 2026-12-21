/**
 * D-PROD-504 — Início: a primeira aba e a tela em que o app abre.
 *
 * Um resumo da fazenda em gráficos, lido das mesmas rotas que o mapa e a gestão já usam (nada novo no servidor):
 * rebanho (total e a linha dos 30 dias), cabeças por categoria, ocupação dos pastos, estoque por valor com os
 * zerados e abaixo do mínimo, peso projetado × objetivo e as tarefas de hoje.
 *
 * Ícones só na barra de abas (pedido do proprietário: "quero gráficos, nada genérico"). Igual no app, no site e no
 * celular (R14); no computador os cartões se arrumam em colunas.
 */
import React from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useEmpresaSelecionadaId } from '@/hooks/useEmpresaSelecionadaId';
import {
  lerRebanhoDoInicio,
  lerSerieDoRebanho,
  lerAreasDoInicio,
  lerEstoqueDoInicio,
  lerTarefasDoInicio,
} from '@/services/inicioService';
import { estaAtrasada } from '@/lib/tarefas/regrasDaTarefa';
import { createPageUrl } from '@/utils';
import {
  FAIXAS_DE_OCUPACAO,
  caminhoDaSerie,
  diaCurto,
  diaIsoAtras,
  gmdMedioDoRebanho,
  gruposEPastos,
  inteiro,
  ocupacaoDosPastos,
  periodoDaVariacao,
  pesoPorCategoria,
  reaisCurto,
  rebanhoPorCategoria,
  resumoDoEstoque,
  rotuloDoUltimoPonto,
  tarefasDeHoje,
  totalDeCabecas,
} from '@/domain/inicio/resumoInicio';

const STALE = 60_000;

function Cartao({ titulo, legenda, children, testId }) {
  return (
    <section className="mk-inicio__cartao" data-testid={testId} aria-label={titulo}>
      <header className="mk-inicio__cab">
        <h2>{titulo}</h2>
        {legenda ? <span>{legenda}</span> : null}
      </header>
      {children}
    </section>
  );
}

function Vazio({ children }) {
  return <p className="mk-inicio__vazio">{children}</p>;
}

/** Barras horizontais: rótulo, trilho e valor (o valor em texto, nunca só a cor). */
/**
 * @param {{ linhas: { nome: string, valor: number }[], formatar: (n: number) => string, tom?: string, larguraValor?: string }} p
 */
function Barras({ linhas, formatar, tom = 'verde', larguraValor = undefined }) {
  const max = Math.max(1, ...linhas.map((l) => l.valor));
  return (
    <ul className={`mk-inicio__barras mk-inicio__barras--${tom}`} style={larguraValor ? /** @type {React.CSSProperties} */ ({ ['--mk-inicio-valor']: larguraValor }) : undefined}>
      {linhas.map((l) => (
        <li key={l.nome}>
          {/* D-PROD-568 (item 13): o nome longo quebra em duas linhas (antes cortava e o nome inteiro ficava só no `title`). */}
          <span className="mk-inicio__rot">{l.nome}</span>
          <span className="mk-inicio__trilho" aria-hidden>
            <i style={{ width: `${Math.max(2, (l.valor / max) * 100)}%` }} />
          </span>
          <span className="mk-inicio__num">{formatar(l.valor)}</span>
        </li>
      ))}
    </ul>
  );
}

function LinhaDoRebanho({ pontos }) {
  const largura = 320;
  const altura = 64;
  const desenho = caminhoDaSerie(pontos, { largura, altura });
  if (!desenho) return null;
  // D-PROD-567: o rótulo do meio fica no X do próprio ponto (o X é pela data), e o do fim só diz "hoje" se for hoje.
  const indiceMeio = Math.floor(pontos.length / 2);
  const meio = pontos[indiceMeio];
  // D-PROD-568 (item 6): os rótulos saem do SVG (que estica na largura do cartão) e ficam numa linha de texto abaixo,
  // com a fonte do tema; o do meio vai na mesma posição horizontal do ponto, em porcentagem da largura.
  const xMeio = desenho.coords[indiceMeio]?.x ?? largura / 2;
  const posicaoMeio = Math.min(85, Math.max(15, (xMeio / largura) * 100));
  // Amostra até 15 barras verticais suaves sob a linha dos 30 dias (visual limpo sem poluir)
  const passoBarra = Math.max(1, Math.ceil(desenho.coords.length / 15));
  const barras = desenho.coords.filter((_, idx) => idx % passoBarra === 0 || idx === desenho.coords.length - 1);
  const larguraBarra = Math.min(12, Math.max(5, Math.floor((largura / Math.max(barras.length, 1)) * 0.52)));
  return (
    <figure className="mk-inicio__serie-fig" data-testid="inicio-serie">
      <svg
        className="mk-inicio__serie"
        viewBox={`0 0 ${largura} ${altura}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={`Cabeças nos últimos 30 dias: de ${inteiro(pontos[0].total)} para ${inteiro(pontos[pontos.length - 1].total)}`}>
        <line x1="0" x2={largura} y1={altura} y2={altura} className="mk-inicio__eixo" vectorEffect="non-scaling-stroke" />
        {barras.map((pt, idx) => {
          const topo = Math.min(altura - 6, pt.y + 8);
          const h = Math.max(6, altura - topo);
          const x = Math.max(0, Math.min(largura - larguraBarra, pt.x - larguraBarra / 2));
          return <rect key={idx} x={x} y={topo} width={larguraBarra} height={h} rx="3" className="mk-inicio__serie-barra" />;
        })}
        <path d={desenho.linha} className="mk-inicio__serie-linha" vectorEffect="non-scaling-stroke" />
      </svg>
      <figcaption className="mk-inicio__eixo-txt" aria-hidden>
        <span>{diaCurto(pontos[0].data)}</span>
        <span className="mk-inicio__eixo-meio" style={{ left: `${posicaoMeio}%` }}>{diaCurto(meio.data)}</span>
        <span>{rotuloDoUltimoPonto(pontos[pontos.length - 1], diaIsoAtras(0))}</span>
      </figcaption>
    </figure>
  );
}

export default function Inicio() {
  const empresaId = useEmpresaSelecionadaId();
  const ligado = Boolean(empresaId);

  const posicoes = useQuery({
    queryKey: ['inicio', 'posicoes', empresaId],
    queryFn: () => lerRebanhoDoInicio(empresaId),
    enabled: ligado,
    staleTime: STALE,
  });
  const serie = useQuery({
    queryKey: ['inicio', 'serie', empresaId, diaIsoAtras(0)],
    queryFn: () => lerSerieDoRebanho(empresaId),
    enabled: ligado,
    staleTime: STALE,
  });
  const areas = useQuery({ queryKey: ['inicio', 'areas', empresaId], queryFn: lerAreasDoInicio, enabled: ligado, staleTime: STALE });
  const estoque = useQuery({
    queryKey: ['inicio', 'estoque', empresaId],
    queryFn: () => lerEstoqueDoInicio(empresaId),
    enabled: ligado,
    staleTime: STALE,
  });
  const tarefas = useQuery({ queryKey: ['inicio', 'tarefas', empresaId], queryFn: lerTarefasDoInicio, enabled: ligado, staleTime: STALE });

  const itens = Array.isArray(posicoes.data) ? posicoes.data : [];
  const carregando = (q) => ligado && q.isLoading;
  // D-PROD-558: sem internet (a leitura fica parada) ou com erro, e sem cópia guardada, o cartão diz que não leu —
  // nunca "0 cabeças" ou "Nenhum pasto" como se fosse dado real.
  const semLeitura = (q) => ligado && q.data === undefined && (q.isError || q.fetchStatus === 'paused');
  const SEM_LEITURA = 'Sem conexão: não foi possível ler agora.';

  // —— Rebanho ——
  const total = totalDeCabecas(itens);
  const { grupos, pastos } = gruposEPastos(itens);
  const pontos = Array.isArray(serie.data) ? serie.data : [];
  const variacao = pontos.length >= 2 ? pontos[pontos.length - 1].total - pontos[0].total : null;
  const categorias = rebanhoPorCategoria(itens);

  // —— Pastos ——
  const ocupacao = Array.isArray(areas.data) ? ocupacaoDosPastos(areas.data, empresaId, itens) : null;

  // —— Estoque ——
  // Sem a leitura do estoque (sem permissão ou sem internet) o bloco some.
  const estoqueSemAcesso = ligado && estoque.isFetched && !estoque.data;
  const resumoEstoque = estoque.data ? resumoDoEstoque(estoque.data.relatorio, estoque.data.produtos, empresaId) : null;

  // —— Peso ——
  const pesos = pesoPorCategoria(itens);
  // D-PROD-567 (item 4): o GMD médio é de TODO o rebanho, não só das 4 categorias que o cartão desenha.
  const gmdMedio = gmdMedioDoRebanho(itens);

  // —— Hoje ——
  const hoje = Array.isArray(tarefas.data) ? tarefasDeHoje(tarefas.data, empresaId, diaIsoAtras(0), (t) => estaAtrasada(t)) : null;

  return (
    <div className="mk-inicio" data-testid="tela-inicio">
      <div className="mk-inicio__grade">
        <Cartao titulo="Rebanho" legenda="últimos 30 dias" testId="inicio-rebanho">
          {carregando(posicoes) ? (
            <Vazio>Carregando…</Vazio>
          ) : semLeitura(posicoes) ? (
            <Vazio>{SEM_LEITURA}</Vazio>
          ) : (
            <>
              <p className="mk-inicio__heroi">
                {inteiro(total)}
                <small>cabeças</small>
              </p>
              <p className="mk-inicio__nota">
                {variacao ? (
                  <>
                    <em className={variacao > 0 ? 'is-sobe' : 'is-desce'}>
                      {variacao > 0 ? '+' : '−'}
                      {inteiro(Math.abs(variacao))}
                    </em>
                    {`${periodoDaVariacao(pontos) ?? ' no mês'} · `}
                  </>
                ) : null}
                {grupos === 1 ? '1 lote' : `${inteiro(grupos)} lotes`} em {pastos === 1 ? '1 pasto' : `${inteiro(pastos)} pastos`}
              </p>
              <LinhaDoRebanho pontos={pontos} />
            </>
          )}
        </Cartao>

        <Cartao titulo="Rebanho por categoria" legenda="cabeças" testId="inicio-categorias">
          {categorias.length ? (
            <Barras linhas={categorias.map((c) => ({ nome: c.nome, valor: c.cabecas }))} formatar={inteiro} />
          ) : (
            <Vazio>{carregando(posicoes) ? 'Carregando…' : semLeitura(posicoes) ? SEM_LEITURA : 'Nenhum animal no rebanho.'}</Vazio>
          )}
        </Cartao>

        <Cartao
          titulo="Ocupação dos pastos"
          legenda={ocupacao ? (ocupacao.total === 1 ? '1 pasto' : `${inteiro(ocupacao.total)} pastos`) : null}
          testId="inicio-pastos">
          {ocupacao && ocupacao.total > 0 ? (
            <>
              <div
                className="mk-inicio__seg"
                role="img"
                aria-label={FAIXAS_DE_OCUPACAO.map((f) => `${f.nome}: ${ocupacao.contagem[f.status]}`).join(', ')}>
                {FAIXAS_DE_OCUPACAO.filter((f) => ocupacao.contagem[f.status] > 0).map((f) => (
                  <i key={f.status} style={{ flexGrow: ocupacao.contagem[f.status], background: f.cor }} />
                ))}
              </div>
              <ul className="mk-inicio__legenda">
                {FAIXAS_DE_OCUPACAO.map((f) => (
                  <li key={f.status}>
                    <i style={{ background: f.cor }} aria-hidden />
                    {f.nome} <b>{ocupacao.contagem[f.status]}</b>
                  </li>
                ))}
              </ul>
              {ocupacao.maisCarregados.length ? (
                <ul className="mk-inicio__lista" aria-label="Pastos mais carregados">
                  {ocupacao.maisCarregados.map((a) => (
                    <li key={a.id}>
                      <span>{a.nome}</span>
                      <span className={Number(a.carga) > 1 ? 'is-perigo' : undefined}>
                        {a.uaPorHa != null ? `${a.uaPorHa.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} UA/ha · ` : ''}
                        {Math.round(Number(a.carga) * 100)}%
                      </span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </>
          ) : (
            <Vazio>{carregando(areas) ? 'Carregando…' : semLeitura(areas) ? SEM_LEITURA : 'Nenhum pasto cadastrado.'}</Vazio>
          )}
        </Cartao>

        {!estoqueSemAcesso ? (
          <Cartao titulo="Estoque" legenda="valor por categoria" testId="inicio-estoque">
            {resumoEstoque ? (
              <>
                <p className="mk-inicio__heroi mk-inicio__heroi--menor">{reaisCurto(resumoEstoque.total)}</p>
                <p className="mk-inicio__nota">
                  {resumoEstoque.produtosComSaldo === 1 ? '1 produto com saldo' : `${inteiro(resumoEstoque.produtosComSaldo)} produtos com saldo`}
                </p>
                {resumoEstoque.porValor.length ? (
                  <Barras
                    linhas={resumoEstoque.porValor.map((c) => ({ nome: c.nome, valor: c.valor }))}
                    formatar={reaisCurto}
                    tom="tinta"
                    larguraValor="84px"
                  />
                ) : null}
                {resumoEstoque.alertas.length ? (
                  <ul className="mk-inicio__lista" aria-label="Produtos zerados ou abaixo do mínimo">
                    {resumoEstoque.alertas.map((a) => (
                      <li key={a.nome}>
                        <span>{a.nome}</span>
                        <span className={a.situacao === 'zerado' ? 'is-perigo' : 'is-aviso'}>
                          {a.situacao === 'zerado'
                            ? 'zerado'
                            : `abaixo do mínimo · ${a.saldo.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}${a.unidade ? ` ${a.unidade}` : ''}`}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : null}
                <Link className="mk-inicio__mais" to={createPageUrl('Estoque')}>Ver estoque</Link>
              </>
            ) : (
              <Vazio>Carregando…</Vazio>
            )}
          </Cartao>
        ) : null}

        {pesos.length ? (
          <Cartao titulo="Peso projetado" legenda="hoje × objetivo" testId="inicio-peso">
            <ul className="mk-inicio__pesos">
              {pesos.map((p) => {
                const escala = Math.max(p.pesoKg, p.objetivoKg || 0) * 1.1;
                return (
                  <li key={p.nome}>
                    <span>
                      {p.nome} <b>{inteiro(p.pesoKg)} kg</b>
                    </span>
                    <small>
                      {p.objetivoKg ? `objetivo ${inteiro(p.objetivoKg)} kg${p.data ? ` · ${diaCurto(p.data)}` : ''}` : 'sem objetivo'}
                    </small>
                    <span className="mk-inicio__medidor" aria-hidden>
                      <i style={{ width: `${(p.pesoKg / escala) * 100}%` }} />
                      {p.objetivoKg ? <u style={{ left: `${(p.objetivoKg / escala) * 100}%` }} /> : null}
                    </span>
                  </li>
                );
              })}
            </ul>
            {gmdMedio != null ? (
              <p className="mk-inicio__nota">GMD médio {gmdMedio.toLocaleString('pt-BR', { maximumFractionDigits: 2 })} kg/dia</p>
            ) : null}
          </Cartao>
        ) : null}

        <Cartao
          titulo="Hoje"
          legenda={hoje && hoje.atrasadas ? (hoje.atrasadas === 1 ? '1 atrasada' : `${inteiro(hoje.atrasadas)} atrasadas`) : null}
          testId="inicio-hoje">
          {hoje && hoje.lista.length ? (
            <ul className="mk-inicio__lista mk-inicio__lista--topo mk-inicio__lista--hoje">
              {hoje.lista.map((t, idx) => (
                <li key={t.id}>
                  <span className="mk-inicio__tarefa-esq">
                    <i className={`mk-inicio__chk${idx === 0 && !t.atrasada ? ' is-destaque' : ''}`} aria-hidden />
                    <span className="mk-inicio__tarefa-txt">{t.titulo}</span>
                  </span>
                  <span className={t.atrasada ? 'is-perigo' : undefined}>{t.quando}</span>
                </li>
              ))}
            </ul>
          ) : (
            <Vazio>{carregando(tarefas) ? 'Carregando…' : semLeitura(tarefas) ? SEM_LEITURA : 'Nenhuma tarefa para hoje.'}</Vazio>
          )}
        </Cartao>
      </div>
    </div>
  );
}
