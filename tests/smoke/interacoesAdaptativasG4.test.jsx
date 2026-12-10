import React from 'react';
import { fireEvent, render, screen, cleanup } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Button } from '@/components/ui/button';
import { PillBtn } from '@/components/cadastro/base1/Base1Ui';
import B1Switch from '@/components/cadastro/base1/B1Switch';
import ChaveDoSistema from '@/components/common/ChaveDoSistema';
import { ligarInteracoesAdaptativas } from '@/lib/designSystem/interacoesAdaptativas';
import { lerPerfilDeInteracaoDoHost } from '@/config/runtimeConfig';

let desligar, animate, reduced, watchers;
const tokens='--ds-motion-press-duration:75;--ds-motion-return-duration:130;--ds-motion-press-offset:.5px;--ds-motion-return-curve:ease-out;--ds-motion-drag-tolerance:8px';
const pointer=(target,type,extra={})=>{
 const event=new Event(type,{bubbles:true});
 Object.assign(event,{pointerId:1,button:0,isPrimary:true,clientX:0,clientY:0,...extra});
 target.dispatchEvent(event);
 return event;
};
const install=(perfil='web')=>{desligar=ligarInteracoesAdaptativas({perfil});return desligar;};
const control=(extra={})=>{
 const b=document.createElement('button');b.dataset.dsInteraction='button';b.style.cssText=tokens;Object.assign(b,extra);document.body.append(b);return b;
};
beforeEach(()=>{
 reduced=false;watchers=new Set();
 vi.stubGlobal('matchMedia',vi.fn(()=>({get matches(){return reduced;},addEventListener:(_e,fn)=>watchers.add(fn),removeEventListener:(_e,fn)=>watchers.delete(fn),addListener:fn=>watchers.add(fn),removeListener:fn=>watchers.delete(fn)})));
 animate=vi.fn(()=>({cancel:vi.fn(),finished:new Promise(()=>{})}));
 Object.defineProperty(HTMLElement.prototype,'animate',{configurable:true,writable:true,value:animate});
});
afterEach(()=>{desligar?.();desligar=undefined;cleanup();document.body.innerHTML='';document.documentElement.removeAttribute('data-ds-interacao-host');vi.unstubAllGlobals();vi.restoreAllMocks();delete HTMLElement.prototype.animate;delete window.Capacitor;});

describe('G4: apresentação compartilhada sem mudar ações',()=>{
 it('marca o Button real e executa a ação uma única vez',()=>{
  const action=vi.fn();render(<Button onClick={action} style={{'--ds-motion-press-duration':'75','--ds-motion-press-offset':'.5px'}}>Salvar</Button>);install();const b=screen.getByRole('button',{name:'Salvar'});expect(b.dataset.dsInteraction).toBe('button');pointer(b,'pointerdown');expect(action).not.toHaveBeenCalled();pointer(b,'pointerup');fireEvent.click(b);expect(action).toHaveBeenCalledTimes(1);expect(animate).toHaveBeenCalled();
 });
 it('preserva ref e consumidores Base1',()=>{const ref=React.createRef();const action=vi.fn();render(<PillBtn ref={ref} onClick={action}>Novo</PillBtn>);expect(ref.current.dataset.dsInteraction).toBe('button');fireEvent.click(ref.current);expect(action).toHaveBeenCalledTimes(1);});
 it('switch real não altera valor no pointerdown e emite uma única intenção no clique',()=>{const change=vi.fn();render(<B1Switch checked={false} onChange={change} ariaLabel="Ativo"/>);const s=screen.getByRole('switch');expect(s.dataset.dsInteraction).toBe('switch');install();pointer(s,'pointerdown');expect(change).not.toHaveBeenCalled();pointer(s,'pointerup');fireEvent.click(s);expect(change).toHaveBeenCalledTimes(1);expect(change).toHaveBeenCalledWith(true);});
 it('preserva read-only e disabled do switch',()=>{const change=vi.fn();const {rerender}=render(<B1Switch checked ariaLabel="Ativo"/>);install();pointer(screen.getByRole('switch'),'pointerdown');fireEvent.click(screen.getByRole('switch'));expect(animate).not.toHaveBeenCalled();rerender(<B1Switch checked disabled onChange={change} ariaLabel="Ativo"/>);fireEvent.click(screen.getByRole('switch'));expect(change).not.toHaveBeenCalled();});
 it('a chave WebKit mantém seu contrato e a marca de apresentação',()=>{const change=vi.fn();render(<ChaveDoSistema checked={false} onChange={change} ariaLabel="Chave"/>);const s=screen.getByRole('switch');expect(s.dataset.dsInteraction).toBe('switch');fireEvent.click(s);expect(change).toHaveBeenCalledTimes(1);expect(change).toHaveBeenCalledWith(true);});
 it.each(['disabled','aria-disabled','aria-readonly','aria-busy'])('não anima estado %s',state=>{const b=control();if(state==='disabled')b.disabled=true;else b.setAttribute(state,'true');install();pointer(b,'pointerdown');expect(animate).not.toHaveBeenCalled();});
 it('não anima controles fora das famílias marcadas',()=>{const b=document.createElement('button');b.textContent='Marcador do mapa';document.body.append(b);install();pointer(b,'pointerdown');expect(animate).not.toHaveBeenCalled();});
 it('não interfere no clique com motor de animação ausente',()=>{delete HTMLElement.prototype.animate;const b=control(),click=vi.fn();b.onclick=click;install();pointer(b,'pointerdown');pointer(b,'pointerup');b.click();expect(click).toHaveBeenCalledTimes(1);});
 it('falha de animação não impede a ação',()=>{animate.mockImplementation(()=>{throw Error('Sem suporte');});const b=control(),click=vi.fn();b.onclick=click;install();pointer(b,'pointerdown');b.click();expect(click).toHaveBeenCalledTimes(1);});
 it('não repete a instalação no mesmo documento',()=>{const a=install();expect(ligarInteracoesAdaptativas()).toBe(a);const b=control();pointer(b,'pointerdown');expect(animate).toHaveBeenCalledTimes(1);});
 it('redução de movimento impede animação, inclusive se mudar durante o toque',()=>{const b=control();install();reduced=true;pointer(b,'pointerdown');expect(animate).not.toHaveBeenCalled();reduced=false;pointer(b,'pointerdown');const animation=animate.mock.results[0].value;reduced=true;watchers.forEach(fn=>fn());expect(animation.cancel).toHaveBeenCalled();});
 it('scroll cancela a pressão sem bloquear o evento',()=>{const b=control();install();const down=pointer(b,'pointerdown');const animation=animate.mock.results[0].value;const scroll=new Event('scroll',{bubbles:true,cancelable:true});document.dispatchEvent(scroll);expect(animation.cancel).toHaveBeenCalled();expect(scroll.defaultPrevented).toBe(false);expect(down.defaultPrevented).toBe(false);});
 it('arrastar e pointercancel cancelam sem iniciar retorno',()=>{const b=control();install();pointer(b,'pointerdown');const a=animate.mock.results[0].value;pointer(b,'pointermove',{clientX:20});expect(a.cancel).toHaveBeenCalled();pointer(b,'pointerup');expect(animate).toHaveBeenCalledTimes(1);pointer(b,'pointerdown');const c=animate.mock.results[1].value;pointer(b,'pointercancel');expect(c.cancel).toHaveBeenCalled();});
 it('teclado mantém foco e ignora repetição de tecla',()=>{const b=control();install();b.focus();fireEvent.keyDown(b,{key:' ',repeat:false});fireEvent.keyDown(b,{key:' ',repeat:true});expect(animate).toHaveBeenCalledTimes(1);fireEvent.keyUp(b,{key:' '});expect(document.activeElement).toBe(b);});
 it('desmontagem cancela tudo e permite reinstalar sem listener duplicado',()=>{const b=control();const stop=install();pointer(b,'pointerdown');const a=animate.mock.results[0].value;stop();stop();expect(a.cancel).toHaveBeenCalled();expect(watchers.size).toBe(0);pointer(b,'pointerdown');expect(animate).toHaveBeenCalledTimes(1);install();pointer(b,'pointerdown');expect(animate).toHaveBeenCalledTimes(2);});
 it('não instala quando desabilitado',()=>{const b=control();desligar=ligarInteracoesAdaptativas({habilitado:false});pointer(b,'pointerdown');expect(animate).not.toHaveBeenCalled();});
});
describe('G4: resolução confiável do host',()=>{
 it('Safari/Windows no navegador continuam web',()=>{expect(lerPerfilDeInteracaoDoHost()).toBe('web');});
 it('nome de plataforma sem container nativo não é host',()=>{window.Capacitor={isNativePlatform:()=>false,getPlatform:()=> 'ios'};expect(lerPerfilDeInteracaoDoHost()).toBe('web');});
 it.each(['ios','android'])('reconhece %s somente com bridge confirmado',perfil=>{window.Capacitor={isNativePlatform:()=>true,getPlatform:()=>perfil};expect(lerPerfilDeInteracaoDoHost()).toBe(perfil);});
 it('bridge antigo, desconhecido ou com falha usa web',()=>{window.Capacitor={isNativePlatform:()=>true};expect(lerPerfilDeInteracaoDoHost()).toBe('web');window.Capacitor.getPlatform=()=>{throw Error('Falha');};expect(lerPerfilDeInteracaoDoHost()).toBe('web');window.Capacitor.getPlatform=()=> 'windows';expect(lerPerfilDeInteracaoDoHost()).toBe('web');});
});
