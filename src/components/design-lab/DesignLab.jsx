import React, { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogTrigger,
  DialogClose,
} from '@/components/ui/dialog';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Table, TableHeader, TableHead, TableBody, TableRow, TableCell } from '@/components/ui/table';
import { Progress } from '@/components/ui/progress';
import { PillBtn, IconBtn, MenuList, ViewSwitch } from '@/components/cadastro/base1/Base1Ui';
import B1Field from '@/components/cadastro/base1/B1Field';
import B1Select from '@/components/cadastro/base1/B1Select';
import B1Switch from '@/components/cadastro/base1/B1Switch';
import CadastroWorkspaceHeader from '@/components/cadastro/base1/CadastroWorkspaceHeader';
import { CONTRATOS_DS } from '@/lib/designSystem/contratos';
import { ADAPTADORES_DS, aplicarAdaptadorDs } from '@/lib/designSystem/adaptadores';
import { lerPerfilDeInteracaoDoHost } from '@/config/runtimeConfig';
import { desligarInteracoesDoDocumento, ligarInteracoesAdaptativas } from '@/lib/designSystem/interacoesAdaptativas';
import { abrirMenuDoSistema, menuDoSistemaLigado } from '@/lib/nativo/menuDoSistema';
import { useMovimentoBase1 } from '@/components/cadastro/base1/movimentoBase1';
import { definirOverrideMovimentoDoLab } from '@/lib/designSystem/movimento';
import { DESIGN_LAB_PATH } from '@/lib/designSystem/laboratorio';
import { ICONE_DA_ACAO } from '@/lib/icones/iconesDoSistema';
import AmostrasExtras from './AmostrasExtras';
import './design-lab.css';

/** Ícones das ações padrão, da biblioteca única (R17). */
const IconeMaisOpcoes = ICONE_DA_ACAO.maisOpcoes.web;
const IconeBuscar = ICONE_DA_ACAO.buscar.web;

function Amostras() {
  useMovimentoBase1();
  const [cliques, setCliques] = useState(0);
  const [checked, setChecked] = useState(false);
  const [check, setCheck] = useState(false);
  const [nome, setNome] = useState('PASTO SEDE');
  const [status, setStatus] = useState('ativo');
  const [busca, setBusca] = useState('');
  const [view, setView] = useState(/** @type {'record'|'table'|'cards'} */ ('table'));
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState(false);
  const [progresso, setProgresso] = useState(35);
  const [menu, setMenu] = useState(false);
  const [evento, setEvento] = useState('Pronto para testar');
  const timer = useRef(/** @type {ReturnType<typeof setTimeout>|null} */ (null));
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  const carregar = () => {
    setCarregando(true);
    timer.current = setTimeout(() => {
      setCarregando(false);
      setProgresso(100);
      setEvento('Carregamento local concluído');
    }, 1300);
  };
  const linhas = ['PASTO SEDE', 'PASTO NORTE', 'PASTO SUL'].filter((n) =>
    n.toLowerCase().includes(busca.toLowerCase()),
  );
  return (
    <div className="lab-specimen cadastro-b1">
      <CadastroWorkspaceHeader
        title="Cadastro de pasto"
        subtitle="Amostra local • componentes reais • sem gravação no banco"
        isDetail
        onBack={() => setEvento('Voltar acionado')}
        toolbar={
          <IconBtn aria-label="Pesquisar" onClick={() => document.getElementById('lab-busca')?.focus()}>
            <IconeBuscar size={16} />
          </IconBtn>
        }
      />
      <section>
        <h3>Botões e pressão</h3>
        <div className="lab-row">
          <Button onClick={() => setCliques((v) => v + 1)}>Ação principal</Button>
          <PillBtn tone="gray" onClick={() => setEvento('Ação secundária')}>
            Secundária
          </PillBtn>
          <Button disabled>Desativado</Button>
          <Button disabled={carregando} aria-busy={carregando} onClick={carregar}>
            {carregando ? 'Carregando…' : 'Carregar'}
          </Button>
        </div>
        <p role="status">Cliques únicos: {cliques}</p>
      </section>
      <section>
        <h3>Campos, seletores e validação</h3>
        <div className="b1 mg-b1-form-grid">
          <B1Field label="Nome" required hasValue={!!nome} error={erro && !nome ? 'Informe o nome' : undefined}>
            <input className="mg-input" value={nome} onChange={(e) => setNome(e.target.value)} />
          </B1Field>
          <B1Field label="Situação" hasValue>
            <B1Select aria-label="Situação" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="ativo">Ativo</option>
              <option value="descanso">Em descanso</option>
              <option value="inativo">Inativo</option>
            </B1Select>
          </B1Field>
        </div>
        <div className="lab-row">
          <Button
            variant="outline"
            onClick={() => {
              setNome('');
              setErro(true);
            }}
          >
            Mostrar erro
          </Button>
          <Input aria-label="Campo desativado" value="Somente demonstração" disabled />
        </div>
      </section>
      <section>
        <h3>Interruptores e checkboxes</h3>
        <div className="lab-row">
          <B1Switch checked={checked} onChange={setChecked} ariaLabel="Ativar amostra" showText />
          <B1Switch checked disabled ariaLabel="Chave desativada" />
          <label className="lab-row">
            <Checkbox checked={check} onCheckedChange={(v) => setCheck(v === true)} aria-label="Selecionar registro" />{' '}
            Selecionar registro
          </label>
          <Checkbox disabled aria-label="Checkbox desativado" />
        </div>
      </section>
      <section>
        <h3>Menus, popovers e modais</h3>
        <div className="lab-row">
          <Popover open={menu} onOpenChange={setMenu}>
            <PopoverTrigger asChild>
              <IconBtn aria-label="Mais opções">
                <IconeMaisOpcoes size={18} />
              </IconBtn>
            </PopoverTrigger>
            <PopoverContent>
              <MenuList
                items={[
                  { key: 'editar', label: 'Editar amostra' },
                  { key: 'duplicar', label: 'Duplicar amostra' },
                  { key: 'indisponivel', label: 'Indisponível', disabled: true },
                ]}
                onPick={(key) => {
                  setEvento(key);
                  setMenu(false);
                }}
              />
            </PopoverContent>
          </Popover>
          <Dialog>
            <DialogTrigger asChild>
              <Button variant="outline">Abrir janela</Button>
            </DialogTrigger>
            <DialogContent>
              <DialogTitle>Janela do sistema</DialogTitle>
              <DialogDescription>
                Teste Tab, Shift+Tab, Escape e retorno de foco. Nenhum dado será salvo.
              </DialogDescription>
              <Input aria-label="Observação da janela" placeholder="Digite para testar" />
              <DialogClose asChild>
                <Button>Concluir</Button>
              </DialogClose>
            </DialogContent>
          </Dialog>
        </div>
      </section>
      <section>
        <h3>Listas, tabelas, filtros e navegação</h3>
        <div className="lab-row">
          <Input
            id="lab-busca"
            aria-label="Filtrar pastos"
            placeholder="Filtrar pastos…"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
          />
          <ViewSwitch value={view} onChange={setView} />
        </div>
        {view === 'table' ? (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Pasto</TableHead>
                <TableHead>Situação</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {linhas.map((n) => (
                <TableRow key={n}>
                  <TableCell>{n}</TableCell>
                  <TableCell>Ativo</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <ul className={view === 'cards' ? 'lab-cards' : ''}>
            {linhas.map((n) => (
              <li key={n}>{n} · Ativo</li>
            ))}
          </ul>
        )}
        {!linhas.length && <p role="status">Nenhum registro encontrado</p>}
      </section>
      <section>
        <h3>Animações e estados</h3>
        <Progress value={progresso} />
        <div className="lab-row">
          <Button variant="outline" onClick={() => setProgresso((v) => (v === 100 ? 20 : 100))}>
            Animar progresso
          </Button>
          <span role="status">{evento}</span>
        </div>
        <p>
          Gestos: pressione, arraste para cancelar, role durante a pressão e use Enter/Espaço. Reduzir movimento remove
          deslocamentos.
        </p>
      </section>
      <AmostrasExtras />
    </div>
  );
}

function Painel({ geracao, plataforma, tema, movimento, velocidade }) {
  useEffect(() => {
    const raiz = document.documentElement;
    const antes = {
      tema: raiz.getAttribute('data-tema'),
      geracao: raiz.getAttribute('data-ds-generation'),
      motion: raiz.getAttribute('data-ds-motion'),
    };
    desligarInteracoesDoDocumento(document);
    raiz.dataset.tema = tema;
    raiz.dataset.dsGeneration = geracao;
    raiz.dataset.dsMotion = movimento;
    // Override exclusivo do Lab; em produção a única fonte é matchMedia.
    const soltarOverride = definirOverrideMovimentoDoLab(() => movimento === 'reduced');
    const desligar = geracao === 'g4' ? ligarInteracoesAdaptativas({ perfil: plataforma }) : () => {};
    const restaurar = aplicarAdaptadorDs(raiz, plataforma, movimento === 'reduced' ? 0 : velocidade);
    return () => {
      restaurar();
      desligar();
      soltarOverride();
      for (const [k, v] of [
        ['data-tema', antes.tema],
        ['data-ds-generation', antes.geracao],
        ['data-ds-motion', antes.motion],
      ])
        v === null ? raiz.removeAttribute(k) : raiz.setAttribute(k, v);
      ligarInteracoesAdaptativas();
    };
  }, [geracao, plataforma, tema, movimento, velocidade]);
  return (
    <main className="lab-panel">
      <div className="lab-panel-label">
        <strong>{geracao.toUpperCase()}</strong>
        <span>
          {geracao === 'g3' ? 'Componentes atuais, sem a camada G4' : 'Contratos e motion centralizados'} · {plataforma}{' '}
          · simulação web
        </span>
      </div>
      <p className="lab-motion-readout">
        {geracao === 'g3'
          ? 'G3: tempos originais de cada componente.'
          : `G4: pressão ${ADAPTADORES_DS[plataforma].pressionar * (movimento === 'reduced' ? 0 : velocidade)} ms · retorno ${ADAPTADORES_DS[plataforma].retornar * (movimento === 'reduced' ? 0 : velocidade)} ms · superfícies ${ADAPTADORES_DS[plataforma].superficie * (movimento === 'reduced' ? 0 : velocidade)} ms.`}
      </p>
      <Amostras />
    </main>
  );
}

export default function DesignLab() {
  const query = new URLSearchParams(window.location.search);
  const painel = query.get('panel');
  const [plataforma, setPlataforma] = useState('ios');
  const [tema, setTema] = useState('claro');
  const [movimento, setMovimento] = useState('normal');
  const [velocidade, setVelocidade] = useState('1');
  const [largura, setLargura] = useState('desktop');
  const [nativo, setNativo] = useState('Nenhuma demonstração nativa foi executada nesta sessão.');
  if (painel === 'g3' || painel === 'g4') {
    const p = query.get('platform') || 'web';
    return (
      <Painel
        geracao={painel}
        plataforma={Object.hasOwn(ADAPTADORES_DS, p) ? p : 'web'}
        tema={query.get('theme') === 'escuro' ? 'escuro' : 'claro'}
        movimento={query.get('motion') === 'reduced' ? 'reduced' : 'normal'}
        velocidade={query.get('speed') === '3' ? 3 : 1}
      />
    );
  }
  const url = (g) =>
    `${DESIGN_LAB_PATH}?${new URLSearchParams({ panel: g, platform: plataforma, theme: tema, motion: movimento, speed: velocidade })}`;
  const testarNativo = async (e) => {
    const r = await abrirMenuDoSistema(e.currentTarget, {
      titulo: 'Amostra nativa do MAIKE',
      opcoes: [
        { id: 'ativo', titulo: 'Ativo', marcado: true },
        { id: 'descanso', titulo: 'Em descanso' },
      ],
    });
    setNativo(
      r === null
        ? 'Bridge indisponível. Nenhum menu nativo foi renderizado.'
        : 'Resposta do menu UIKit: ' + ('id' in r ? r.id : 'cancelado'),
    );
  };
  return (
    <main className="design-lab">
      <header className="lab-header">
        <div>
          <p>MAIKE · DESIGN SYSTEM</p>
          <h1>
            Design Lab <span>G3 ↔ G4</span>
          </h1>
          <p>
            Comparação interativa dos componentes do aplicativo. Acesso pela sessão normal; amostras sem escrita remota.
          </p>
        </div>
        <a href="/">Voltar ao sistema</a>
      </header>
      <div className="lab-controls">
        <label>
          Perfil de apresentação
          <B1Select
            aria-label="Perfil de apresentação"
            value={plataforma}
            onChange={(e) => setPlataforma(e.target.value)}
          >
            {Object.keys(ADAPTADORES_DS).map((p) => (
              <option key={p} value={p}>
                {p === 'ios' ? 'iOS' : p === 'android' ? 'Android' : p === 'windows' ? 'Windows' : 'Web'}
              </option>
            ))}
          </B1Select>
        </label>
        <label>
          Tema
          <B1Select aria-label="Tema do laboratório" value={tema} onChange={(e) => setTema(e.target.value)}>
            <option value="claro">Claro</option>
            <option value="escuro">Escuro</option>
          </B1Select>
        </label>
        <label>
          Movimento
          <B1Select aria-label="Movimento" value={movimento} onChange={(e) => setMovimento(e.target.value)}>
            <option value="normal">Normal</option>
            <option value="reduced">Reduzir movimento</option>
          </B1Select>
        </label>
        <label>
          Velocidade
          <B1Select
            aria-label="Velocidade da animação"
            value={velocidade}
            onChange={(e) => setVelocidade(e.target.value)}
          >
            <option value="1">Normal · 1×</option>
            <option value="3">Câmera lenta · 3× mais lento</option>
          </B1Select>
        </label>
        <label>
          Viewport
          <B1Select aria-label="Viewport" value={largura} onChange={(e) => setLargura(e.target.value)}>
            <option value="desktop">Comparação ampla</option>
            <option value="mobile">Celular · 390 px</option>
            <option value="tablet">Tablet · 768 px</option>
          </B1Select>
        </label>
      </div>
      <aside className="lab-note">
        <strong>Simulação web.</strong> Os perfis alteram apenas os tokens de apresentação nos painéis isolados. Não
        trocam o host real ({lerPerfilDeInteracaoDoHost()}) e não transformam HTML em UIKit, Material ou WinUI. G3/G4
        mantêm as mesmas posições em repouso. {ADAPTADORES_DS[plataforma].referencia}.
      </aside>
      <div className={`lab-comparison lab-comparison--${largura}`}>
        {['g3', 'g4'].map((g) => (
          <div className="lab-frame-wrap" key={g}>
            <iframe title={`Comparação ${g.toUpperCase()}`} src={url(g)} />
          </div>
        ))}
      </div>
      <section className="lab-native">
        <h2>Renderização nativa real</h2>
        <p>
          Menus e listas UIKit, barra de navegação e seletor de data já têm bridges no app iOS. O switch WebKit não é um
          UISwitch UIKit. Nesta URL web, as amostras acima são web.
        </p>
        <Button disabled={!menuDoSistemaLigado()} onClick={testarNativo}>
          Testar menu UIKit no host real
        </Button>
        <p role="status">{nativo}</p>
        <p>
          iOS/Android: sem certificação em aparelho nesta entrega. Windows: fallback web, sem host WinUI implementado.
          SwiftUI não foi inserido sobre controles UIKit já existentes.
        </p>
      </section>
      <section className="lab-coverage">
        <h2>Contratos e cobertura</h2>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Família</TableHead>
              <TableHead>Contrato</TableHead>
              <TableHead>Cobertura real</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {CONTRATOS_DS.map((c) => (
              <TableRow key={c.id}>
                <TableCell>
                  <strong>{c.nome}</strong>
                  <small>{c.dono}</small>
                </TableCell>
                <TableCell>{c.contrato}</TableCell>
                <TableCell>{c.cobertura}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </section>
    </main>
  );
}
