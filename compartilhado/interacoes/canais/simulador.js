/**
 * Interações — o simulador do WhatsApp (D-PROD-753): escreve avisos no MESMO formato da Meta, para entrarem pela mesma
 * porta dos verdadeiros (assinatura, repetição, vínculo, motor). Não há atalho de teste dentro do motor.
 */
/** @param {{ conta?: string, telefone?: string|null, usuario?: string, nome?: string, inicio?: number }} [o] */
export const criarSimulador = ({ conta = 'numero-de-teste', telefone = '5565900000001', usuario = 'BR.simulado1', nome = 'Pessoa de teste', inicio = 1_797_948_000 } = {}) => {
  let n = 0;
  const aviso = (/** @type {any} */ value) => ({ object: 'whatsapp_business_account', entry: [{ id: 'conta-de-teste', changes: [{ field: 'messages', value: { messaging_product: 'whatsapp', metadata: { display_phone_number: '0', phone_number_id: conta }, ...value } }] }] });
  const mensagem = (/** @type {any} */ m, /** @type {any} */ o = {}) => {
    n += 1;
    return aviso({ contacts: [{ profile: { name: nome }, user_id: usuario, ...(telefone ? { wa_id: telefone } : {}) }], messages: [{ id: o.id ?? `wamid.sim${n}`, timestamp: String(inicio + (o.segundos ?? n)), from_user_id: usuario, ...(telefone ? { from: telefone } : {}), ...(o.responde_a ? { context: { id: o.responde_a } } : {}), ...m }] });
  };
  const midia = (/** @type {string} */ type, /** @type {string} */ mime) => (/** @type {any} */ d = {}, /** @type {any} */ o = {}) => mensagem({ type, [type]: { id: d.id ?? `midia-${n + 1}`, mime_type: d.mime ?? mime, sha256: d.sha256 ?? 'simulado', ...(d.legenda ? { caption: d.legenda } : {}), ...(d.nome ? { filename: d.nome } : {}) } }, o);
  return {
    texto: (/** @type {string} */ body, /** @type {any} */ o) => mensagem({ type: 'text', text: { body } }, o),
    foto: midia('image', 'image/jpeg'), pdf: midia('document', 'application/pdf'), audio: midia('audio', 'audio/ogg; codecs=opus'),
    botao: (/** @type {string} */ id, title = 'Confirmar', /** @type {any} */ o = {}) => mensagem({ type: 'interactive', interactive: { type: 'button_reply', button_reply: { id, title } } }, o),
    local: (/** @type {number} */ latitude, /** @type {number} */ longitude, /** @type {any} */ o) => mensagem({ type: 'location', location: { latitude, longitude } }, o),
    estranha: (/** @type {any} */ o) => mensagem({ type: 'unsupported', errors: [{ code: 131051 }] }, o),
    situacao: (/** @type {string} */ id, /** @type {string} */ status, /** @type {any} */ extra = {}) => aviso({ statuses: [{ id, status, timestamp: String(inicio + (extra.segundos ?? 0)), recipient_user_id: usuario, ...(extra.erro ? { errors: [{ code: extra.erro }] } : {}), ...(extra.pricing ? { pricing: extra.pricing } : {}) }] }),
    juntar: (/** @type {any[]} */ ...avisos) => ({ object: 'whatsapp_business_account', entry: avisos.flatMap((a) => a.entry) }),
  };
};
