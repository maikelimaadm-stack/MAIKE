/**
 * D-PROD-609 — Esfera do MAK IA: a "cara" do assistente, desenhada em canvas.
 *
 * Uma esfera de barrinhas verdes que gira e ondula; cada estado da conversa tem o seu jeito
 * (ouvindo ondula com a voz, pensando gira devagar e deforma mais, falando vibra e brilha,
 * parado respira de leve). Verde nos dois temas: no claro as barrinhas são verde-escuro sobre
 * o branco, no escuro brilham. Modelo aprovado no desenho "MAK IA: tela de conversa por voz".
 *
 * Só visual: não ouve nem fala nada sozinha; quem manda o estado é o AssistenteFlutuante.
 * Respeita "reduzir movimento" (fica parada) e para de desenhar com a aba escondida.
 * Sem canvas (teste, aparelho muito antigo) não desenha nada e não quebra.
 */
import React, { useEffect, useRef } from 'react';

/** @typedef {'ouvindo'|'pensando'|'falando'|'esperando'} EstadoEsfera */

const ALVO = {
  ouvindo: { rot: 0.35, amp: 0.1, gl: 0.55 },
  pensando: { rot: 0.1, amp: 0.17, gl: 0.35 },
  falando: { rot: 0.45, amp: 0.13, gl: 0.85 },
  esperando: { rot: 0.2, amp: 0.07, gl: 0.35 },
};

const lerp = (p, q, k) => p + (q - p) * k;

/** Pontos da esfera (latitude × longitude); poucos para tamanhos pequenos. */
const pontosDaEsfera = (peq) => {
  const LAT = peq ? 18 : 30;
  const LON = peq ? 36 : 60;
  const pts = [];
  for (let i = 1; i < LAT; i++) {
    const th = (Math.PI * i) / LAT;
    for (let j = 0; j < LON; j++) {
      const ph = (2 * Math.PI * j) / LON;
      pts.push([Math.sin(th) * Math.cos(ph), Math.cos(th), Math.sin(th) * Math.sin(ph)]);
    }
  }
  return pts;
};

const temaEscuro = () => typeof document !== 'undefined' && document.documentElement?.dataset?.tema === 'escuro';

/**
 * @param {{ estado?: EstadoEsfera, tamanho?: number, className?: string, testId?: string }} props
 */
export default function EsferaMakIA({ estado = 'esperando', tamanho = 40, className = '', testId }) {
  const canvasRef = useRef(/** @type {HTMLCanvasElement|null} */ (null));
  const estadoRef = useRef(estado);
  estadoRef.current = estado;

  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv || typeof window === 'undefined') return undefined;
    let ctx = null;
    try {
      ctx = cv.getContext('2d');
    } catch {
      ctx = null;
    }
    if (!ctx) return undefined;

    const S = tamanho;
    const peq = S < 120;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    cv.width = Math.round(S * dpr);
    cv.height = Math.round(S * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const pts = pontosDaEsfera(peq);
    const cur = { rot: 0.2, amp: 0.08, gl: 0.4 };
    let lvl = 0;
    let t = 0;
    let ang = 0;
    let last = performance.now();
    let raf = 0;
    let parado = false;

    const nivelSim = (e) => {
      if (e === 'falando') return Math.max(0, 0.45 + 0.32 * Math.sin(t * 9.1) + 0.22 * Math.sin(t * 14.7 + 1) + 0.14 * Math.sin(t * 23.3));
      if (e === 'ouvindo') return Math.max(0, 0.22 + 0.16 * Math.sin(t * 6.3) + 0.12 * Math.sin(t * 11.9 + 2));
      if (e === 'pensando') return 0.08 + 0.05 * Math.sin(t * 2);
      return 0.04 + 0.04 * Math.sin(t * 1.4);
    };

    const desenhar = () => {
      const c = S / 2;
      const claro = !temaEscuro();
      const R = S * (peq ? 0.36 : 0.3) * (1 + lvl * 0.1);
      ctx.globalCompositeOperation = 'source-over';
      ctx.clearRect(0, 0, S, S);
      const gl = claro ? 0.06 + cur.gl * 0.08 + lvl * 0.1 : 0.14 + cur.gl * 0.2 + lvl * 0.2;
      const raio = Math.min(c, R * 1.9);
      const gg = ctx.createRadialGradient(c, c, R * 0.3, c, c, raio);
      gg.addColorStop(0, `rgba(62,180,90,${gl.toFixed(3)})`);
      gg.addColorStop(1, 'rgba(62,180,90,0)');
      ctx.fillStyle = gg;
      ctx.beginPath();
      ctx.arc(c, c, raio, 0, 6.2832);
      ctx.fill();

      ctx.globalCompositeOperation = claro ? 'source-over' : 'lighter';
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      const ct = Math.cos(0.38);
      const st = Math.sin(0.38);
      const amp = cur.amp + lvl * 0.16;
      const bw = peq ? 0.8 : 1.3;
      const lista = [];
      for (let i = 0; i < pts.length; i++) {
        const [x, y, z] = pts[i];
        const d =
          Math.sin(x * 3.1 + t * 1.3) * Math.sin(y * 2.7 - t * 0.9) * Math.cos(z * 3.3 + t * 1.1) +
          0.5 * Math.sin(x * 5.7 - t * 1.7 + y * 4.1) * Math.cos(z * 5.3 + t * 1.4) +
          0.25 * Math.sin(y * 8.3 + t * 2.1 + z * 3.7);
        const r = 1 + amp * d;
        const X = x * r;
        const Y = y * r;
        const Z = z * r;
        const X2 = X * ca + Z * sa;
        const Z2 = -X * sa + Z * ca;
        const Y2 = Y * ct - Z2 * st;
        const Z3 = Y * st + Z2 * ct;
        lista.push([X2, Y2, Z3, d]);
      }
      if (claro) lista.sort((p, q) => p[2] - q[2]);
      for (const [X2, Y2, Z3, d] of lista) {
        const px = c + X2 * R;
        const py = c + Y2 * R;
        const fr = Math.max(0, Math.min(1, (Z3 + 1.15) / 2.3));
        const u = Math.max(0, Math.min(1, (X2 - Y2 * 0.6 + 1.4) / 2.8));
        let cr;
        let cg;
        let cb;
        let b;
        if (claro) {
          cr = lerp(12, 62, u);
          cg = lerp(78, 172, u);
          cb = lerp(40, 88, u);
          b = 0.1 + 0.85 * fr * fr;
        } else {
          cr = u < 0.5 ? lerp(29, 62, u * 2) : lerp(62, 182, u * 2 - 1);
          cg = u < 0.5 ? lerp(122, 180, u * 2) : lerp(180, 232, u * 2 - 1);
          cb = u < 0.5 ? lerp(60, 90, u * 2) : lerp(90, 138, u * 2 - 1);
          b = 0.08 + 0.8 * fr * fr + d * 0.1;
        }
        if (b <= 0.03) continue;
        const h = bw * (1.2 + Math.max(0, d + 0.6) * (1.4 + lvl * 2)) * (0.5 + fr * 0.8);
        ctx.fillStyle = `rgba(${cr | 0},${cg | 0},${cb | 0},${Math.min(1, b).toFixed(3)})`;
        ctx.fillRect(px - bw / 2, py - h / 2, bw, h);
      }
      ctx.globalCompositeOperation = 'source-over';
    };

    const mq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    const quadro = (agora) => {
      const dt = Math.min(0.05, (agora - last) / 1000);
      last = agora;
      t += dt;
      const e = estadoRef.current;
      const a = ALVO[e] || ALVO.esperando;
      const k = 1 - Math.pow(0.03, dt);
      cur.rot += (a.rot - cur.rot) * k;
      cur.amp += (a.amp - cur.amp) * k;
      cur.gl += (a.gl - cur.gl) * k;
      ang += cur.rot * dt;
      lvl += (nivelSim(e) - lvl) * (1 - Math.pow(0.002, dt));
      desenhar();
      if (!parado && !(mq && mq.matches) && !document.hidden) raf = requestAnimationFrame(quadro);
    };
    const ligar = () => {
      cancelAnimationFrame(raf);
      last = performance.now();
      if (mq && mq.matches) {
        t = 1.2;
        desenhar();
      } else if (!document.hidden) raf = requestAnimationFrame(quadro);
    };
    if (mq?.addEventListener) mq.addEventListener('change', ligar);
    document.addEventListener('visibilitychange', ligar);
    ligar();
    return () => {
      parado = true;
      cancelAnimationFrame(raf);
      if (mq?.removeEventListener) mq.removeEventListener('change', ligar);
      document.removeEventListener('visibilitychange', ligar);
    };
  }, [tamanho]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden
      data-testid={testId}
      data-estado={estado}
      className={`block shrink-0 ${className}`}
      style={{ width: tamanho, height: tamanho }}
    />
  );
}
