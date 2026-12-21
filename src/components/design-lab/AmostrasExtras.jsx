import React, { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
import B1Field from '@/components/cadastro/base1/B1Field';
import B1HoraPicker from '@/components/cadastro/base1/B1HoraPicker';
import { B1DatePicker, IconBtn } from '@/components/cadastro/base1/Base1Ui';
import { CampoNumero, EscolhaSegmentada } from '@/components/financeiroGestao/CamposLancamento';
import BotaoVoltar from '@/components/common/BotaoVoltar';
import FolhaDeMenu from '@/components/common/FolhaDeMenu';
import MenuSuspenso from '@/components/common/MenuSuspenso';
import { montarMenuDaConta } from '@/lib/conta/menuDaConta';
import { ICONE_DA_ABA, ICONE_DA_ACAO, ICONE_DO_CONTROLE, ICONE_DO_MODULO, ICONE_DO_STATUS } from '@/lib/icones/iconesDoSistema';
import { ANIMAIS_SVG } from '@/assets/icones/lotes/animais';
import { MISTOS_SVG } from '@/assets/icones/lotes/mistos';

/** @param {string} svg */
const comoImagem = (svg) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

/** @param {{ titulo: string, icones: Record<string, { rotulo: string, web: any }> }} props */
function GradeDeIcones({ titulo, icones }) {
  return (
    <>
      <h4>{titulo}</h4>
      <ul className="lab-icones">
        {Object.entries(icones).map(([id, { rotulo, web: Icone }]) => (
          <li key={id} title={rotulo}>
            <Icone size={20} aria-hidden />
            <small>{id}</small>
          </li>
        ))}
      </ul>
    </>
  );
}

/** Os animais do mapa e dos detalhes (desenho próprio do MAIKE), como as telas os recebem. */
function IconesDoRebanho() {
  return (
    <>
      <h4>Rebanho</h4>
      <ul className="lab-icones lab-icones--rebanho">
        {[...Object.entries(ANIMAIS_SVG), ...Object.entries(MISTOS_SVG)].map(([nome, svg]) => (
          <li key={nome}>
            <img src={comoImagem(svg)} alt="" />
            <small>{nome}</small>
          </li>
        ))}
      </ul>
    </>
  );
}

const LOCALE = 'pt-BR';
const DINHEIRO = { casas: 2, inteiros: 12 };
const OPCOES_DE_DIRECAO = [
  { value: 'PAGAR', label: 'A pagar' },
  { value: 'RECEBER', label: 'A receber' },
];

/**
 * As famílias que faltavam no laboratório (D-PROD-656): data, hora, dinheiro, escolha segmentada, selos, botões
 * redondos, menus suspenso e da conta, e a biblioteca de ícones. Só componentes reais, sem gravação.
 */
export default function AmostrasExtras() {
  const [dia, setDia] = useState('2026-11-16');
  const [hora, setHora] = useState('08:30');
  const [valor, setValor] = useState('1.250,00');
  const [direcao, setDirecao] = useState('PAGAR');
  const [nota, setNota] = useState('Conferir a cerca do açude.');
  const [folha, setFolha] = useState(false);
  const [escolhido, setEscolhido] = useState('Nada escolhido');
  const conta = useRef(
    montarMenuDaConta({
      nome: 'DONO',
      empresas: [
        { id: 'e1', nome: 'FAZENDA DEMONSTRAÇÃO' },
        { id: 'e2', nome: 'RETIRO DO AÇUDE' },
      ],
      empresaSelecionada: 'e1',
      empresaNome: 'FAZENDA DEMONSTRAÇÃO',
      naoEnviados: 2,
    }),
  );
  const Novo = ICONE_DA_ACAO.novo.web;
  const Filtrar = ICONE_DA_ACAO.filtrar.web;
  const MaisOpcoes = ICONE_DA_ACAO.maisOpcoes.web;
  return (
    <>
      <section data-lab="datas-e-valores">
        <h3>Datas, horas e valores</h3>
        <div className="b1 mg-b1-form-grid">
          <B1Field label="Data" hasValue={!!dia}>
            <B1DatePicker aria-label="Data da amostra" value={dia} onChange={setDia} />
          </B1Field>
          <B1Field label="Hora" hasValue={!!hora}>
            <B1HoraPicker aria-label="Hora da amostra" value={hora} onChange={setHora} />
          </B1Field>
          <CampoNumero label="Valor (R$)" value={valor} onChange={setValor} locale={LOCALE} limites={DINHEIRO} casasMin={2} span={6} />
          <CampoNumero label="Total calculado" value="1.250,00" onChange={() => {}} locale={LOCALE} limites={DINHEIRO} casasMin={2} span={6} readOnly />
          <B1Field label="Observação" multiline hasValue={!!nota}>
            <Textarea {.../** @type {any} */ ({ value: nota, onChange: (/** @type {any} */ e) => setNota(e.target.value) })} />
          </B1Field>
        </div>
      </section>
      <section data-lab="escolhas-e-selos">
        <h3>Escolha segmentada e selos</h3>
        <EscolhaSegmentada rotulo="Direção" opcoes={OPCOES_DE_DIRECAO} value={direcao} onChange={setDirecao} segmentado />
        <EscolhaSegmentada rotulo="Direção em botões" opcoes={OPCOES_DE_DIRECAO} value={direcao} onChange={setDirecao} />
        <div className="lab-row">
          <Badge tom="ok">Em dia</Badge>
          <Badge tom="aviso">Atenção</Badge>
          <Badge tom="erro">Vencido</Badge>
          <Badge tom="info">Informação</Badge>
          <Badge tom="neutro">Rascunho</Badge>
        </div>
      </section>
      <section data-lab="botoes-e-menus">
        <h3>Botões redondos e menus</h3>
        <div className="lab-row">
          <BotaoVoltar rotulo="Voltar da amostra" onClick={() => setEscolhido('Voltar')} />
          <IconBtn aria-label="Novo registro" onClick={() => setEscolhido('Novo')}>
            <Novo size={18} />
          </IconBtn>
          <IconBtn aria-label="Filtrar a lista" onClick={() => setEscolhido('Filtrar')}>
            <Filtrar size={18} />
          </IconBtn>
          <IconBtn aria-label="Novo registro desativado" disabled>
            <Novo size={18} />
          </IconBtn>
          <MenuSuspenso
            rotulo="Opções do registro"
            icone={<MaisOpcoes size={18} aria-hidden />}
            menu={{
              itens: [
                { id: 'editar', titulo: 'Editar' },
                { id: 'duplicar', titulo: 'Duplicar' },
                { id: 'excluir', titulo: 'Excluir', destrutivo: true },
              ],
              aoEscolher: (/** @type {string} */ id) => setEscolhido(id),
            }}
          />
          <Button variant="outline" onClick={() => setFolha(true)}>
            Abrir menu da conta
          </Button>
          <span role="status">{escolhido}</span>
        </div>
        <FolhaDeMenu
          aberta={folha}
          aoFechar={() => setFolha(false)}
          titulo="Conta"
          itens={conta.current}
          aoEscolher={(/** @type {string} */ id) => {
            setEscolhido(id);
            setFolha(false);
          }}
        />
      </section>
      <section data-lab="icones">
        <h3>Biblioteca de ícones</h3>
        <GradeDeIcones titulo="Módulos" icones={ICONE_DO_MODULO} />
        <GradeDeIcones titulo="Barra de baixo" icones={ICONE_DA_ABA} />
        <GradeDeIcones titulo="Ações" icones={ICONE_DA_ACAO} />
        <GradeDeIcones titulo="Status" icones={ICONE_DO_STATUS} />
        <GradeDeIcones titulo="Controles" icones={ICONE_DO_CONTROLE} />
        <IconesDoRebanho />
      </section>
    </>
  );
}
