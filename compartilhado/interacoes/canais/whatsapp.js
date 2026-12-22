/**
 * Interações — o canal WhatsApp Cloud API (D-PROD-753): traduz o aviso da Meta para a mensagem única, e a resposta para o
 * formato da Meta. Só tradução: não fala com a rede, não conhece módulo e não sabe quem é a pessoa. A assinatura do aviso
 * é conferida antes, no servidor, sobre os bytes originais.
 *
 * Limites lidos na documentação da Meta em 22/12/2026: texto 4096; botões até 3, com título de 20 e código de 256; corpo
 * de mensagem com botões 1024; lista até 10 linhas, com título de 24 e descrição de 72.
 */
import { normalizarMensagem } from '../mensagem.js';

export const CANAL = 'whatsapp';
export const LIMITES = Object.freeze({ texto: 4096, corpo: 1024, botoes: 3, titulo_botao: 20, linhas: 10, titulo_linha: 24, descricao_linha: 72, botao_lista: 20 });
const SITUACOES = Object.freeze({ sent: 'enviada', delivered: 'entregue', read: 'lida', failed: 'falhou' });
const MIDIAS = Object.freeze(['image', 'document', 'audio', 'video', 'sticker']);
const lista = (/** @type {unknown} */ v) => (Array.isArray(v) ? v : []);

const instante = (/** @type {unknown} */ segundos) => { const n = Number(segundos); return Number.isFinite(n) && n > 0 && n < 1e11 ? new Date(n * 1000).toISOString() : ''; };

/** O telefone pode não vir (a pessoa usa nome de usuário); o código da pessoa na empresa vem sempre. @param {any} m @param {any} contato */
const identidades = (m, contato) => [
  ...[m?.from_user_id, contato?.user_id].filter(Boolean).map((x) => `usuario:${x}`),
  ...[m?.from, contato?.wa_id].filter(Boolean).map((x) => `telefone:${String(x).replace(/\D/g, '')}`),
];

/**
 * Lê um aviso inteiro (até mil itens). Um item estranho não derruba os outros: vai para `ignoradas`, sem o conteúdo.
 * @param {any} aviso
 */
export const lerAviso = (aviso) => {
  /** @type {import('../mensagem.js').Mensagem[]} */ const mensagens = [];
  /** @type {Array<{ id_externo: string, situacao: string, em: string, erro: string|null, cobrada: boolean|null, categoria: string|null }>} */ const situacoes = [];
  /** @type {Array<{ motivo: string }>} */ const ignoradas = [];
  if (aviso?.object !== 'whatsapp_business_account') return { mensagens, situacoes, ignoradas: [{ motivo: 'aviso_desconhecido' }] };
  for (const mudanca of lista(aviso.entry).flatMap((e) => lista(e?.changes))) {
    const v = mudanca?.value;
    if (mudanca?.field !== 'messages' || !v?.metadata?.phone_number_id) { ignoradas.push({ motivo: 'assunto_nao_tratado' }); continue; }
    const contatos = lista(v.contacts);
    for (const m of lista(v.messages)) {
      const contato = contatos.find((c) => (m?.from_user_id && c?.user_id === m.from_user_id) || (m?.from && c?.wa_id === m.from)) ?? (contatos.length === 1 ? contatos[0] : null);
      const tipoDaMidia = MIDIAS.includes(m?.type) ? m[m.type] : null;
      const resposta = m?.interactive?.button_reply ?? m?.interactive?.list_reply;
      try {
        mensagens.push(normalizarMensagem({
          canal: CANAL, conta: v.metadata.phone_number_id, id_externo: m?.id, remetente: identidades(m, contato), enviada_em: instante(m?.timestamp), responde_a: m?.context?.id,
          texto: m?.text?.body ?? tipoDaMidia?.caption ?? resposta?.title ?? m?.button?.text, escolha: resposta?.id ?? m?.button?.payload,
          midia: tipoDaMidia ? { id: tipoDaMidia.id, mime: tipoDaMidia.mime_type, sha256: tipoDaMidia.sha256, nome: tipoDaMidia.filename } : null,
          local: m?.location ? { latitude: m.location.latitude, longitude: m.location.longitude, nome: m.location.name } : null,
        }));
      } catch { ignoradas.push({ motivo: 'mensagem_incompleta' }); }
    }
    for (const s of lista(v.statuses)) {
      const situacao = Object.hasOwn(SITUACOES, String(s?.status)) ? SITUACOES[/** @type {keyof typeof SITUACOES} */ (s.status)] : null;
      if (!s?.id || !situacao) { ignoradas.push({ motivo: 'situacao_desconhecida' }); continue; }
      situacoes.push({ id_externo: s.id, situacao, em: instante(s.timestamp), erro: s.errors?.[0]?.code != null ? String(s.errors[0].code) : null, cobrada: typeof s.pricing?.billable === 'boolean' ? s.pricing.billable : null, categoria: s.pricing?.category ?? null });
    }
  }
  return { mensagens, situacoes, ignoradas };
};

/** A ordem de chegada dos avisos não é garantida: uma situação só avança. @param {string|null} atual @param {string} nova */
export const situacaoMaisNova = (atual, nova) => { const ordem = ['enviada', 'entregue', 'lida']; if (atual === 'falhou' || nova === 'falhou') return atual === 'lida' || atual === 'entregue' ? atual : 'falhou'; return ordem.indexOf(nova) > ordem.indexOf(atual ?? '') ? nova : /** @type {string} */ (atual); };

/** Corta sem partir linha, palavra nem símbolo; nada se perde. @param {string} t @param {number} max @returns {string[]} */
export const emPartes = (t, max) => {
  const partes = [];
  let resto = t.trim();
  while (resto.length > max) {
    const janela = resto.slice(0, max + 1);
    let corte = janela.lastIndexOf('\n');
    if (corte < max / 2) corte = Math.max(corte, janela.lastIndexOf(' '));
    if (corte <= 0) corte = /[\uD800-\uDBFF]/.test(resto[max - 1]) ? max - 1 : max;
    partes.push(resto.slice(0, corte).trimEnd());
    resto = resto.slice(corte).trimStart();
  }
  return resto ? [...partes, resto] : partes;
};
const curto = (/** @type {string} */ t, /** @type {number} */ max) => (t.length <= max ? t : `${[...t].slice(0, max - 1).join('').slice(0, max - 1)}…`);

/** O texto do MAK IA no jeito do WhatsApp: negrito de um asterisco, sem títulos nem tabelas de marcação. @param {string} t */
export const escritaDoWhatsApp = (t) => t.replace(/^#{1,6}\s+(.+)$/gm, '*$1*').replace(/\*\*(?=\S)([^*\n]+?)\*\*/g, '*$1*').replace(/\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)/g, '$1: $2').replace(/`([^`\n]+)`/g, '$1');

const baseDoEnvio = (/** @type {{ telefone?: string|null, usuario?: string|null, responde_a?: string|null }} */ para) => {
  if (!para.telefone && !para.usuario) throw new Error('envio sem destinatário');
  return { messaging_product: 'whatsapp', recipient_type: 'individual', ...(para.usuario ? { recipient: para.usuario } : { to: para.telefone }), ...(para.responde_a ? { context: { message_id: para.responde_a } } : {}) };
};
/**
 * Mensagem de modelo aprovado: a única que a Meta aceita depois de 24 h sem conversa. O valor de um modelo não leva quebra
 * de linha nem muitos espaços seguidos.
 * @param {{ nome: string, idioma: string, valores: readonly string[] }} modelo @param {{ telefone?: string|null, usuario?: string|null }} para
 */
export const montarModelo = ({ nome, idioma, valores }, para) => ({
  ...baseDoEnvio(para), type: 'template',
  template: { name: nome, language: { code: idioma }, components: [{ type: 'body', parameters: valores.map((v) => ({ type: 'text', text: v.replace(/\s+/g, ' ').trim() || '-' })) }] },
});

/**
 * A resposta do motor no formato da Meta, em ordem. O texto comprido vai inteiro, em mais de uma mensagem, e os botões só
 * no fim: ninguém confirma antes de receber tudo.
 * @param {{ texto: string, escolhas?: ReadonlyArray<{ codigo: string, titulo: string, descricao?: string }>, titulo_da_lista?: string }} r
 * @param {{ telefone?: string|null, usuario?: string|null, responde_a?: string|null }} para
 */
export const montarEnvios = (r, para) => {
  const base = baseDoEnvio(para);
  const deTexto = (/** @type {string} */ body) => ({ ...base, type: 'text', text: { body, preview_url: false } });
  const escolhas = r.escolhas ?? [];
  if (!escolhas.length) return emPartes(r.texto, LIMITES.texto).map(deTexto);
  if (escolhas.length > LIMITES.linhas) return emPartes([r.texto, ...escolhas.map((e, i) => `${i + 1}. ${e.titulo}`)].join('\n'), LIMITES.texto).map(deTexto);
  const partes = r.texto.length <= LIMITES.corpo ? [r.texto] : emPartes(r.texto, LIMITES.corpo);
  const ultima = /** @type {string} */ (partes.pop());
  const botoes = escolhas.length <= LIMITES.botoes;
  const action = botoes
    ? { buttons: escolhas.map((e) => ({ type: 'reply', reply: { id: e.codigo, title: curto(e.titulo, LIMITES.titulo_botao) } })) }
    : { button: curto(r.titulo_da_lista ?? 'Escolher', LIMITES.botao_lista), sections: [{ rows: escolhas.map((e) => ({ id: e.codigo, title: curto(e.titulo, LIMITES.titulo_linha), ...(e.descricao ? { description: curto(e.descricao, LIMITES.descricao_linha) } : {}) })) }] };
  return [...emPartes(partes.join('\n'), LIMITES.texto).map(deTexto), { ...base, type: 'interactive', interactive: { type: botoes ? 'button' : 'list', body: { text: ultima }, action } }];
};
