/**
 * D-PROD-504 — Início: a primeira aba e a tela em que o app abre.
 *
 * Um resumo da fazenda em gráficos, lido das mesmas rotas que o mapa e a gestão já usam (nada novo no servidor):
 * rebanho (total e a linha dos 30 dias), cabeças por categoria, ocupação dos pastos, estoque por valor com os
 * zerados e abaixo do mínimo, peso projetado × objetivo e as tarefas de hoje.
 *
 * No alto, uma faixa de números (rebanho, ganho médio, estoque e tarefas); embaixo, os cartões com o detalhe.
 * Ícones só na barra de abas (pedido do proprietário: "quero gráficos, nada genérico"). Igual no app, no site e no
 * celular (R14): uma coluna no celular, duas no tablet, três ou quatro no computador, na largura toda (D-PROD-728).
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
import { Button } from '@/components/ui/button';
import {
  FAIXAS_DE_OCUPACAO,
  caminhoDaSerie,
  diaCurto,
  diaIsoAtras,
  diaPorExtenso,
  escalaDaSerie,
  gmdMedioDoRebanho,
  gruposEPastos,
  inteiro,
  ocupacaoDosPastos,
  partesDoValor,
  periodoDaVariacao,
  pesoPorCategoria,
  reaisCurto,
  rebanhoPorCategoria,
  resumoDoEstoque,
  rotuloDoUltimoPonto,
  tarefasDeHoje,
  totalDeCabecas,
} from '@/domain/inicio/resumoInicio';
import { numeroNaTela } from '@/lib/regional/formato';
import { t, tn } from '@/lib/i18n';

const STALE = 60_000;
const STALE_DA_SERIE = 5 * STALE;

/** @param {{ titulo: string, legenda?: React.ReactNode, children: React.ReactNode, testId: string, lugar: 'serie'|'hoje'|'categorias'|'pastos'|'estoque'|'peso' }} p */
function Cartao({ titulo, legenda, children, testId, lugar }) {
  return (
    <section className={`mk-inicio__cartao mk-inicio__cartao--${lugar}`} data-testid={testId} aria-label={titulo}>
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

/**
 * Um número da faixa do alto. Sem leitura (`aviso`), o traço e o motivo: nunca um zero que não foi lido.
 * @param {{ rotulo: string, valor: React.ReactNode, unidade?: string, nota?: React.ReactNode, aviso?: string|null, testId: string }} p
 */
function Numero({ rotulo, valor, unidade = '', nota = null, aviso = null, testId }) {
  return (
    <div className="mk-inicio__kpi" data-testid={testId}>
      <p className="mk-inicio__kpi-rot">{rotulo}</p>
      <p className="mk-inicio__kpi-valor">
        {aviso ? '–' : valor}
        {!aviso && unidade ? <small>{unidade}</small> : null}
      </p>
      <p className="mk-inicio__nota">{aviso || nota}</p>
    </div>
  );
}

/**
 * Barras horizontais: rótulo, trilho e valor (o valor em texto, nunca só a cor).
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

/**
 * A linha dos 30 dias, com a régua à esquerda e o número do dia ao passar o mouse ou tocar.
 * @param {{ pontos: { data: string, total: number }[] }} p
 */
function LinhaDoRebanho({ pontos }) {
  const [marcado, setMarcado] = React.useState(/** @type {number|null} */ (null));
  const largura = 320;
  const altura = 100;
  const escala = escalaDaSerie(pontos.map((p) => p.total));
  const desenho = caminhoDaSerie(pontos, { largura, altura, escala });
  if (!desenho || !escala) return null;
  const naLargura = (/** @type {number} */ i) => (desenho.coords[i].x / largura) * 100;
  // D-PROD-567: o rótulo do meio fica no X do próprio ponto (o X é pela data), e o do fim só diz "hoje" se for hoje.
  // D-PROD-568 (item 6): os rótulos ficam fora do SVG (que estica na largura do cartão), com a fonte do tema.
  const indiceMeio = Math.floor(pontos.length / 2);
  const posicaoMeio = Math.min(85, Math.max(15, naLargura(indiceMeio)));
  const nomeDoDia = (/** @type {{ data: string }} */ p) => rotuloDoUltimoPonto(p, diaIsoAtras(0));
  const indice = marcado != null && marcado < pontos.length ? marcado : pontos.length - 1;
  const apontar = (/** @type {React.PointerEvent<HTMLDivElement>} */ e) => {
    const caixa = e.currentTarget.getBoundingClientRect();
    if (!caixa.width) return;
    const x = ((e.clientX - caixa.left) / caixa.width) * largura;
    let perto = 0;
    desenho.coords.forEach((c, i) => {
      if (Math.abs(c.x - x) < Math.abs(desenho.coords[perto].x - x)) perto = i;
    });
    setMarcado(perto);
  };
  const xMarcado = naLargura(indice);
  return (
    <figure className="mk-inicio__serie-fig" data-testid="inicio-serie">
      <div className="mk-inicio__regua" aria-hidden>
        {escala.marcas.map((m) => (
          <span key={m}>{inteiro(m)}</span>
        ))}
      </div>
      <div
        className="mk-inicio__serie-area"
        onPointerMove={apontar}
        onPointerDown={apontar}
        onPointerLeave={() => setMarcado(null)}
        onPointerCancel={() => setMarcado(null)}>
        <svg
          className="mk-inicio__serie"
          viewBox={`0 0 ${largura} ${altura}`}
          preserveAspectRatio="none"
          role="img"
          aria-label={t("common.cabecasNosUltimos30DiasDePara", "Cabeças nos últimos 30 dias: de {{total}} para {{total2}}", { total: inteiro(pontos[0].total), total2: inteiro(pontos[pontos.length - 1].total) })}>
          {[0, altura / 2, altura].map((y) => (
            <line key={y} x1="0" x2={largura} y1={y} y2={y} className="mk-inicio__eixo" vectorEffect="non-scaling-stroke" />
          ))}
          <path d={desenho.linha} className="mk-inicio__serie-linha" vectorEffect="non-scaling-stroke" />
        </svg>
        <i className="mk-inicio__ponto" style={{ left: `${xMarcado}%`, top: `${(desenho.coords[indice].y / altura) * 100}%` }} aria-hidden />
        {marcado != null ? (
          <div
            className="mk-inicio__dica"
            style={{ left: `${xMarcado}%`, transform: `translateX(${xMarcado < 25 ? '0' : xMarcado > 75 ? '-100%' : '-50%'})` }}
            data-testid="inicio-serie-dica"
            aria-hidden>
            <b>{inteiro(pontos[indice].total)}</b> {tn("common.cabecas2", "cabeças · {{pontos}}", { pontos: nomeDoDia(pontos[indice]) })}
          </div>
        ) : null}
      </div>
      <figcaption className="mk-inicio__eixo-txt" aria-hidden>
        <span>{diaCurto(pontos[0].data)}</span>
        <span className="mk-inicio__eixo-meio" style={{ left: `${posicaoMeio}%` }}>{diaCurto(pontos[indiceMeio].data)}</span>
        <span>{nomeDoDia(pontos[pontos.length - 1])}</span>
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
    // Os dias passados quase não mudam, e todo manejo já marca o Início como velho (D-PROD-701).
    staleTime: STALE_DA_SERIE,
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
  const SEM_LEITURA = t("common.semConexaoNaoFoiPossivelLerAgora", "Sem conexão: não foi possível ler agora.");
  // O serviço devolve `null` quando a conta não pode ler a tela de origem.
  const semAcesso = (q) => ligado && q.data === null;
  /** O que o número do alto diz quando não há o que mostrar. */
  const avisoDe = (q) =>
    carregando(q) ? t("common.carregando", "Carregando…") : semLeitura(q) ? t("common.semConexao", "Sem conexão") : semAcesso(q) ? t("common.semAcesso", "Sem acesso") : null;
  /** O que o cartão diz sem dado para desenhar: por que não leu, ou (lido e vazio) o texto de vazio dele. */
  const semDado = (q, vazio) =>
    carregando(q) ? t("common.carregando", "Carregando…") : semLeitura(q) ? SEM_LEITURA : semAcesso(q) ? t("common.voceNaoTemAcessoAEstesDados", "Você não tem acesso a estes dados.") : vazio;

  // —— Rebanho ——
  const total = totalDeCabecas(itens);
  const { grupos } = gruposEPastos(itens);
  const pontos = Array.isArray(serie.data) ? serie.data : [];
  const variacao = pontos.length >= 2 ? pontos[pontos.length - 1].total - pontos[0].total : null;
  const categorias = rebanhoPorCategoria(itens);

  // —— Pastos ——
  const ocupacao = Array.isArray(areas.data) ? ocupacaoDosPastos(areas.data, empresaId, itens) : null;

  // —— Estoque ——
  // Sem a leitura do estoque (sem permissão ou sem internet) o bloco some.
  const estoqueSemAcesso = ligado && estoque.isFetched && !estoque.data;
  const resumoEstoque = estoque.data ? resumoDoEstoque(estoque.data.relatorio, estoque.data.produtos, empresaId) : null;
  const valorEstoque = resumoEstoque ? partesDoValor(resumoEstoque.total) : null;

  // —— Peso ——
  const pesos = pesoPorCategoria(itens);
  // D-PROD-567 (item 4): o GMD médio é de TODO o rebanho, não só das 4 categorias que o cartão desenha.
  const gmdMedio = gmdMedioDoRebanho(itens);

  // —— Hoje ——
  const hoje = Array.isArray(tarefas.data) ? tarefasDeHoje(tarefas.data, empresaId, diaIsoAtras(0), (t) => estaAtrasada(t)) : null;

  // O lugar de cada cartão no computador depende de quais estão na tela (CSS, D-PROD-728).
  const semCartoes = [estoqueSemAcesso && 'estoque', !pesos.length && 'peso'].filter(Boolean).join(' ');

  return (
    <div className="mk-inicio" data-testid="tela-inicio">
      <div className="mk-inicio__pagina">
        {/* no celular o nome da tela já está no topo do app */}
        <div className="mk-inicio__titulo">
          <h1>{t("common.inicio", "Início")}</h1>
          <p>{diaPorExtenso()}</p>
        </div>

        <section className="mk-inicio__kpis" aria-label={t("common.resumo", "Resumo")} data-numeros={estoqueSemAcesso ? 3 : 4}>
          <Numero
            rotulo={t("common.rebanho", "Rebanho")}
            valor={inteiro(total)}
            unidade={total === 1 ? t("common.cabeca", "cabeça") : t("common.cabecas", "cabeças")}
            aviso={avisoDe(posicoes)}
            testId="inicio-kpi-rebanho"
            nota={
              <>
                {variacao ? (
                  <>
                    <em className={variacao > 0 ? 'is-sobe' : 'is-desce'}>
                      {variacao > 0 ? '+' : '−'}
                      {inteiro(Math.abs(variacao))}
                    </em>
                    {`${periodoDaVariacao(pontos) ?? t("common.noMes", " no mês")} · `}
                  </>
                ) : null}
                {grupos === 1 ? t("common.n1Lote", "1 lote") : t("common.lotes2", "{{grupos}} lotes", { grupos: inteiro(grupos) })}
              </>
            }
          />
          <Numero
            rotulo={t("common.ganhoMedio", "Ganho médio")}
            valor={gmdMedio != null ? numeroNaTela(gmdMedio, { maximumFractionDigits: 2 }) : '–'}
            unidade={gmdMedio != null ? t("common.kgDia", "kg/dia") : ''}
            aviso={avisoDe(posicoes)}
            testId="inicio-kpi-gmd"
            nota={gmdMedio != null ? t("common.gmdDeTodoORebanho", "GMD de todo o rebanho") : t("common.semProjecaoDePeso", "Sem projeção de peso")}
          />
          {!estoqueSemAcesso ? (
            <Numero
              rotulo={t("common.estoque", "Estoque")}
              valor={valorEstoque?.valor}
              unidade={valorEstoque?.unidade}
              aviso={resumoEstoque ? null : (avisoDe(estoque) ?? t("common.carregando", "Carregando…"))}
              testId="inicio-kpi-estoque"
              nota={
                resumoEstoque?.produtosComSaldo === 1 ? t("common.n1ProdutoComSaldo", "1 produto com saldo") : t("common.produtosComSaldo", "{{n}} produtos com saldo", { n: inteiro(resumoEstoque?.produtosComSaldo ?? 0) })
              }
            />
          ) : null}
          <Numero
            rotulo={t("common.tarefasDeHoje", "Tarefas de hoje")}
            valor={inteiro(hoje?.deHoje ?? 0)}
            aviso={avisoDe(tarefas)}
            testId="inicio-kpi-tarefas"
            nota={
              hoje?.atrasadas ? (
                <em className="is-desce">{hoje.atrasadas === 1 ? t("common.n1Atrasada", "1 atrasada") : t("common.atrasadas", "{{atrasadas}} atrasadas", { atrasadas: inteiro(hoje.atrasadas) })}</em>
              ) : (
                t("common.nenhumaAtrasada", "Nenhuma atrasada")
              )
            }
          />
        </section>

        <div className="mk-inicio__grade" data-sem={semCartoes || undefined}>
          <Cartao titulo={t("common.cabecasNoRebanho", "Cabeças no rebanho")} legenda={t("common.ultimos30Dias", "últimos 30 dias")} testId="inicio-rebanho" lugar="serie">
            {pontos.length >= 2 ? (
              <LinhaDoRebanho pontos={pontos} />
            ) : (
              <Vazio>{semDado(serie, t("common.aindaNaoHaLeiturasParaOGrafico", "Ainda não há leituras para o gráfico."))}</Vazio>
            )}
          </Cartao>

          <Cartao
            titulo={t("common.hoje", "Hoje")}
            legenda={hoje && hoje.atrasadas ? (hoje.atrasadas === 1 ? t("common.n1Atrasada", "1 atrasada") : t("common.atrasadas", "{{atrasadas}} atrasadas", { atrasadas: inteiro(hoje.atrasadas) })) : null}
            testId="inicio-hoje"
            lugar="hoje">
            {hoje && hoje.lista.length ? (
              <ul className="mk-inicio__lista mk-inicio__lista--topo mk-inicio__lista--hoje">
                {hoje.lista.map((t) => (
                  <li key={t.id}>
                    <span className="mk-inicio__tarefa">{t.titulo}</span>
                    <span className={t.atrasada ? 'is-perigo' : undefined}>{t.quando}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <Vazio>{semDado(tarefas, t("common.nenhumaTarefaParaHoje", "Nenhuma tarefa para hoje."))}</Vazio>
            )}
          </Cartao>

          <Cartao titulo={t("common.rebanhoPorCategoria", "Rebanho por categoria")} legenda={t("common.cabecas", "cabeças")} testId="inicio-categorias" lugar="categorias">
            {categorias.length ? (
              <Barras linhas={categorias.map((c) => ({ nome: c.nome, valor: c.cabecas }))} formatar={inteiro} />
            ) : (
              <Vazio>{semDado(posicoes, t("common.nenhumAnimalNoRebanho", "Nenhum animal no rebanho."))}</Vazio>
            )}
          </Cartao>

          <Cartao
            titulo={t("common.ocupacaoDosPastos", "Ocupação dos pastos")}
            legenda={ocupacao ? (ocupacao.total === 1 ? t("common.n1Pasto", "1 pasto") : t("common.pastos", "{{total}} pastos", { total: inteiro(ocupacao.total) })) : null}
            testId="inicio-pastos"
            lugar="pastos">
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
                  <ul className="mk-inicio__lista" aria-label={t("common.pastosMaisCarregados", "Pastos mais carregados")}>
                    {ocupacao.maisCarregados.map((a) => (
                      <li key={a.id}>
                        <span>{a.nome}</span>
                        <span className={Number(a.carga) > 1 ? 'is-perigo' : undefined}>
                          {a.uaPorHa != null ? `${numeroNaTela(a.uaPorHa, { maximumFractionDigits: 1 })} UA/ha · ` : ''}
                          {Math.round(Number(a.carga) * 100)}%
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </>
            ) : (
              <Vazio>{semDado(areas, t("common.nenhumPastoCadastrado", "Nenhum pasto cadastrado."))}</Vazio>
            )}
          </Cartao>

          {!estoqueSemAcesso ? (
            <Cartao titulo={t("common.estoque", "Estoque")} legenda={t("common.valorPorCategoria", "valor por categoria")} testId="inicio-estoque" lugar="estoque">
              {resumoEstoque ? (
                <>
                  {resumoEstoque.porValor.length ? (
                    <Barras
                      linhas={resumoEstoque.porValor.map((c) => ({ nome: c.nome, valor: c.valor }))}
                      formatar={reaisCurto}
                      tom="tinta"
                      larguraValor="76px"
                    />
                  ) : (
                    <Vazio>{t("common.nenhumProdutoComValorEmEstoque", "Nenhum produto com valor em estoque.")}</Vazio>
                  )}
                  {resumoEstoque.alertas.length ? (
                    <ul className="mk-inicio__lista" aria-label={t("common.produtosZeradosOuAbaixoDoMinimo", "Produtos zerados ou abaixo do mínimo")}>
                      {resumoEstoque.alertas.map((a) => (
                        <li key={a.nome}>
                          <span>{a.nome}</span>
                          <span className={a.situacao === 'zerado' ? 'is-perigo' : 'is-aviso'}>
                            {a.situacao === 'zerado'
                              ? t("common.zerado", "zerado")
                              : t("common.abaixoDoMinimo", "abaixo do mínimo · {{saldo}}{{valor}}", { saldo: numeroNaTela(a.saldo, { maximumFractionDigits: 2 }), valor: a.unidade ? ` ${a.unidade}` : '' })}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  <div className="mk-inicio__pe">
                    <Button asChild variant="outline" size="sm">
                      <Link to={createPageUrl('Estoque')}>{t("common.verEstoque", "Ver estoque")}</Link>
                    </Button>
                  </div>
                </>
              ) : (
                <Vazio>{t("common.carregando", "Carregando…")}</Vazio>
              )}
            </Cartao>
          ) : null}

          {pesos.length ? (
            <Cartao titulo={t("common.pesoProjetado", "Peso projetado")} legenda={t("common.hojeObjetivo", "hoje × objetivo")} testId="inicio-peso" lugar="peso">
              <ul className="mk-inicio__pesos">
                {pesos.map((p) => {
                  const escala = Math.max(p.pesoKg, p.objetivoKg || 0) * 1.1;
                  return (
                    <li key={p.nome}>
                      <span className="mk-inicio__peso-nome">{p.nome}</span>
                      <b>{inteiro(p.pesoKg)} kg</b>
                      <span className="mk-inicio__medidor" aria-hidden>
                        <i style={{ width: `${(p.pesoKg / escala) * 100}%` }} />
                        {p.objetivoKg ? <u style={{ left: `${(p.objetivoKg / escala) * 100}%` }} /> : null}
                      </span>
                      <small>
                        {p.objetivoKg ? t("common.objetivoKg", "objetivo {{objetivoKg}} kg{{valor}}", { objetivoKg: inteiro(p.objetivoKg), valor: p.data ? ` · ${diaCurto(p.data)}` : '' }) : t("common.semObjetivo", "sem objetivo")}
                      </small>
                    </li>
                  );
                })}
              </ul>
            </Cartao>
          ) : null}
        </div>
      </div>
    </div>
  );
}
