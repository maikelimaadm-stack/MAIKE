import { readFileSync } from 'node:fs';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import DesignLab from '@/components/design-lab/DesignLab';
import { ADAPTADORES_DS, aplicarAdaptadorDs, adaptadorDs } from '@/lib/designSystem/adaptadores';
import { CONTRATOS_DS, chavePodeMudar, pressaoDsTemDono, validarContrato } from '@/lib/designSystem/contratos';
import { lerPerfilDeInteracaoDoHost } from '@/config/runtimeConfig';
import { designLabDisponivel } from '@/lib/designSystem/laboratorio';
import { desligarInteracoesDoDocumento } from '@/lib/designSystem/interacoesAdaptativas';

beforeEach(() => {
  window.history.replaceState({}, '', '/designlab');
  vi.stubGlobal('matchMedia', vi.fn(() => ({matches:false,addEventListener:vi.fn(),removeEventListener:vi.fn()})));
});
afterEach(() => {cleanup();desligarInteracoesDoDocumento(document);vi.unstubAllGlobals();window.history.replaceState({},'','/');document.documentElement.removeAttribute('data-ds-motion');document.documentElement.removeAttribute('data-ds-generation');});

function escolher(label,opcao) { fireEvent.click(screen.getByRole('combobox',{name:label,exact:true})); fireEvent.click(screen.getByRole('option',{name:opcao,exact:true})); }

describe('Design Lab G4', () => {
  it('cada rota técnica autorizada tem encaminhamento explícito no deploy SPA',()=>{
    const scope=JSON.parse(readFileSync('config/mapa-manejo-scope.json','utf8'));
    const config=JSON.parse(readFileSync('vercel.json','utf8'));
    for(const route of scope.allowedManualRoutes) {
      expect(config.rewrites.some(r=>r.source==='/'+route && r.destination==='/index.html')).toBe(true);
    }
  });
  it('é fechado por padrão no build comum', () => expect(designLabDisponivel()).toBe(false));
  it('muda o perfil somente nos documentos de comparação, sem alterar o host real', () => {
    render(<DesignLab/>);
    escolher('Perfil de apresentação','Windows');
    expect(screen.getByTitle('Comparação G4').getAttribute('src')).toContain('platform=windows');
    expect(lerPerfilDeInteracaoDoHost()).toBe('web');
    expect(document.documentElement.dataset.dsInteracaoHost).not.toBe('windows');
    expect(screen.getByRole('button',{name:'Testar menu UIKit no host real'})).toBeDisabled();
  });
  it('mantém tema, redução e velocidade explícitos nos dois painéis', () => {
    render(<DesignLab/>);
    escolher('Tema do laboratório','Escuro');
    escolher('Movimento','Reduzir movimento');
    escolher('Velocidade da animação','Câmera lenta · 3× mais lento');
    for(const g of ['G3','G4']) expect(screen.getByTitle('Comparação '+g).getAttribute('src')).toContain('theme=escuro&motion=reduced&speed=3');
  });
  it('usa os campos, filtros, chave e ações reais sem invocar persistência', () => {
    window.history.replaceState({},'','/designlab?panel=g4&platform=ios');render(<DesignLab/>);
    fireEvent.click(screen.getByRole('button',{name:'Ação principal'}));
    expect(screen.getByText('Cliques únicos: 1')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('switch',{name:'Ativar amostra'}));
    expect(screen.getByRole('switch',{name:'Ativar amostra'})).toHaveAttribute('aria-checked','true');
    fireEvent.change(screen.getByRole('textbox',{name:'Filtrar pastos'}),{target:{value:'NORTE'}});
    expect(screen.getByText('PASTO NORTE')).toBeInTheDocument();expect(screen.queryByText('PASTO SUL')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button',{name:'Mostrar erro'}));
    expect(screen.getByRole('alert')).toHaveTextContent('Informe o nome');
  });
  it('limpa tokens e listeners ao desmontar a amostra e não aceita plataforma desconhecida', () => {
    const antes=document.documentElement.style.getPropertyValue('--ds-motion-return-duration');
    window.history.replaceState({},'','/designlab?panel=g4&platform=inexistente');
    const {unmount}=render(<DesignLab/>);
    expect(document.documentElement.dataset.dsInteracaoHost).toBe('web');unmount();
    expect(document.documentElement.style.getPropertyValue('--ds-motion-return-duration')).toBe('130ms');
    expect(document.documentElement.dataset.dsInteracaoHost).toBe('web');
  });
  it('G3 não instala o controlador G4 nem troca o resolver do host',()=>{
    window.history.replaceState({},'','/designlab?panel=g3&platform=ios');render(<DesignLab/>);
    expect(document.documentElement.dataset.dsGeneration).toBe('g3');expect(lerPerfilDeInteracaoDoHost()).toBe('web');
  });
});
describe('adaptadores e contrato da chave',()=>{
  it.each(Object.keys(ADAPTADORES_DS))('restaura tokens com perfil %s',p=>{
    const r=document.createElement('div');r.style.setProperty('--ds-motion-press-duration','99','important');
    const priority=r.style.getPropertyPriority('--ds-motion-press-duration');
    const stop=aplicarAdaptadorDs(r,p,0);expect(r.style.getPropertyValue('--ds-motion-press-offset')).toBe('0px');
    stop();expect(r.style.getPropertyValue('--ds-motion-press-duration')).toBe('99');expect(r.style.getPropertyPriority('--ds-motion-press-duration')).toBe(priority);expect(r.style.getPropertyValue('--ds-motion-return-duration')).toBe('');
  });
  it('cede a pressão marcada a um único dono e mantém o legado para G3 e controles não migrados',()=>{
    const doc=document.implementation.createHTMLDocument();const button=doc.createElement('button');
    button.dataset.dsInteraction='button';expect(pressaoDsTemDono(button,doc)).toBe(false);
    doc.documentElement.dataset.dsInteracaoHost='web';expect(pressaoDsTemDono(button,doc)).toBe(true);
    delete doc.documentElement.dataset.dsInteracaoHost;expect(pressaoDsTemDono(button,doc)).toBe(false);
    doc.documentElement.dataset.dsInteracaoHost='web';delete button.dataset.dsInteraction;expect(pressaoDsTemDono(button,doc)).toBe(false);
  });
  it('fallback não inventa uma plataforma nativa',()=>expect(adaptadorDs('desconhecido')).toBe(ADAPTADORES_DS.web));
  it('ação de chave exige callback e estado habilitado',()=>{expect(chavePodeMudar(false,undefined)).toBe(false);expect(chavePodeMudar(true,vi.fn())).toBe(false);expect(chavePodeMudar(false,vi.fn())).toBe(true);});
});
describe('contratos verificáveis e unidades dos tokens',()=>{
  it('cada contrato tem id, família, atributos data-ds e validarContrato',()=>{
    for(const c of CONTRATOS_DS){expect(c.id).toBeTruthy();expect(c.familia).toBeTruthy();expect(typeof c.atributos).toBe('object');expect(typeof c.validarContrato).toBe('function');}
  });
  it('valida o elemento real e acusa atributo ausente',()=>{
    const b=document.createElement('button');expect(validarContrato('button',b)).toEqual({ok:false,falhas:['data-ds-interaction="button" ausente']});
    b.dataset.dsInteraction='button';expect(validarContrato('button',b).ok).toBe(true);
    expect(validarContrato('button',null).ok).toBe(false);expect(validarContrato('nada',b).ok).toBe(false);
    expect(validarContrato('field',b)).toEqual({ok:false,falhas:['estrutura "label[for]" ausente']});
  });
  it('D-PROD-690: campo, seletor, cabeçalho e tabela reais cumprem a estrutura do contrato',()=>{
    window.history.replaceState({},'','/designlab?panel=g4&platform=web');const {container}=render(<DesignLab/>);
    for(const id of ['field','select','navigation','table']) expect(validarContrato(id,container),id).toEqual({ok:true,falhas:[]});
    for(const t of ['Datas, horas e valores','Escolha segmentada e selos','Botões redondos e menus','Biblioteca de ícones']) expect(screen.getByRole('heading',{name:t})).toBeInTheDocument();
  });
  it('tokens de duração e deslocamento sempre levam unidade',()=>{
    const r=document.createElement('div');const stop=aplicarAdaptadorDs(r,'ios',1);
    expect(r.style.getPropertyValue('--ds-motion-press-duration')).toBe('110ms');
    expect(r.style.getPropertyValue('--ds-motion-return-duration')).toBe('220ms');
    expect(r.style.getPropertyValue('--ds-motion-surface-duration')).toBe('240ms');
    expect(r.style.getPropertyValue('--ds-motion-press-offset')).toBe('1.25px');stop();
    const css=readFileSync('src/styles/ds-tokens.css','utf8');expect(css).toContain('--ds-motion-press-duration: 75ms');
  });
  it('ds-motion.css não usa !important nem .01ms e não toca descendentes das superfícies',()=>{
    const css=readFileSync('src/styles/ds-motion.css','utf8');
    expect(css).not.toMatch(/!important/);expect(css).not.toContain('.01ms');expect(css).not.toMatch(/\[data-ds-surface\]\s*\*/);
    expect(css).not.toContain('data-ds-generation');expect(css).not.toContain('data-ds-motion');
    expect(css).toContain('ds-fade-in');
  });
});
describe('plataformas: contratos novos e tokens por perfil',()=>{
  it('contratos migrados do legado existem e têm atributos data-ds',()=>{
    for(const id of ['field-ui','select-ui','sheet','tooltip']){const c=CONTRATOS_DS.find(x=>x.id===id);expect(c,id).toBeTruthy();expect(Object.keys(c.atributos).length).toBeGreaterThan(0);}
  });
  it('ds-plataformas.css é importado em index.css e não declara cor literal',()=>{
    expect(readFileSync('src/index.css','utf8')).toContain('ds-plataformas.css');
    expect(readFileSync('src/styles/ds-plataformas.css','utf8').replace(/#ds-g3/g,'')).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(/);
  });
  it.each(['ios','android','windows','web'])('perfil %s grava curva e superfície por token e restaura',p=>{
    const r=document.createElement('div');const stop=aplicarAdaptadorDs(r,p,1);
    expect(r.style.getPropertyValue('--ds-motion-return-curve')).toBe(ADAPTADORES_DS[p].curva);
    expect(r.style.getPropertyValue('--ds-motion-surface-duration')).toBe(`${ADAPTADORES_DS[p].superficie}ms`);
    stop();expect(r.style.getPropertyValue('--ds-motion-return-curve')).toBe('');
  });
});
