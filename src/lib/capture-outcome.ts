/**
 * Qué hace el formulario con lo que respondió seller-agent al registrar la captación: las reglas puras,
 * sin red ni variables (las usa la Server Action y se pueden probar solas). Sin imports a propósito.
 *
 * - **Con un lead** (o algo que lo reemplaza: el agente que va a llamar, una restricción que manda), el pedido
 *   ya está en Sales: no sale el email al buzón.
 * - **Sin un lead** (sin teléfono, sin rutear, esperando a una persona), o si seller-agent no está, no
 *   responde o está apagado, el pedido va al buzón por email, como siempre: nunca se pierde.
 * - **El teléfono** que seller-agent no entiende vuelve a la persona: "¿celular o fijo?", o revisarlo.
 * - **La captura anticipada** (la casilla marcada y el teléfono, antes de enviar) nunca le muestra un error a la
 *   persona ni sale al buzón: si no se pudo guardar, el envío completo la reemplaza.
 */

/** Lo que pasó al mandar la captación. */
export type CaptureOutcome =
  /** Sin el client de la landing: el formulario sigue como antes. */
  | { kind: 'not_configured' }
  /** seller-agent con la funcionalidad apagada (WEBSITE_LEADS_ENABLED): 404 website_leads_disabled. */
  | { kind: 'disabled' }
  /**
   * Guardada (201, o 200 si el pedido se repitió), con su estado. `captureId` y `token`, para seguir
   * actualizándola (sólo los de una captura anticipada se guardan, en la memoria del formulario).
   */
  | { kind: 'saved'; status: string; stage?: string; replay: boolean; captureId?: number; token?: string }
  /** Un número argentino que puede ser un fijo o un celular: hay que preguntarle a la persona. */
  | { kind: 'ambiguous_phone' }
  /** No es un número, o no es el de una persona (un 0800). */
  | { kind: 'invalid_phone' }
  /** La captación ya se envió, se retiró o se cerró (409 capture_not_editable): no se toca más. */
  | { kind: 'not_editable' }
  /** El token no es el de esa captación (403 invalid_capture_token: la clave cambió). */
  | { kind: 'invalid_token' }
  /** La captación no existe (404 not_found). */
  | { kind: 'not_found' }
  /** La sesión del formulario ya tiene una captación que la landing no conoce (409 capture_exists). */
  | { kind: 'capture_exists' }
  /** Cualquier otra cosa: IAM o seller-agent sin respuesta, un 5xx, un 4xx inesperado. Sin datos de la persona. */
  | { kind: 'failed'; reason: string };

/** El próximo paso del formulario después de un envío completo. */
export type NextStep = 'done' | 'inbox' | 'ask_phone_type' | 'invalid_phone';

/**
 * Los estados en que el pedido ya quedó en Sales (o no se tiene que contactar): no hace falta el buzón.
 * Cualquier otro, también uno que todavía no existe, va al buzón: ante la duda, que no se pierda.
 */
const handledStatuses: ReadonlySet<string> = new Set([
  'completed', // atada a un lead, con el aviso al vendedor
  'queued_agent', // el agente la llama en su franja (Fase 5)
  'processing',
  'needs_review',
  'blocked', // una baja, un número equivocado, un reclamo o el tope por teléfono: manda la restricción
  'discarded',
]);

export function nextStep(outcome: CaptureOutcome): NextStep {
  switch (outcome.kind) {
    case 'saved':
      return handledStatuses.has(outcome.status) ? 'done' : 'inbox';
    case 'ambiguous_phone':
      return 'ask_phone_type';
    case 'invalid_phone':
      return 'invalid_phone';
    default:
      return 'inbox';
  }
}

/**
 * El envío completo sobre una captura anticipada (POST .../submit). Si esa captación ya no se puede enviar (venció
 * y la tomó una persona, la persona la retiró, o el token ya no vale), el envío va como uno nuevo
 * (`post_fresh`): un POST con su propia sesión. Si no, lo de siempre.
 */
export function submitStep(outcome: CaptureOutcome): NextStep | 'post_fresh' {
  switch (outcome.kind) {
    case 'not_editable':
    case 'invalid_token':
    case 'not_found':
      return 'post_fresh';
    default:
      return nextStep(outcome);
  }
}

/** Qué hace el formulario con la respuesta a una captura anticipada (el POST con phone_only o el PATCH). */
export type EarlyStep =
  /** Guardada: el formulario se queda con su id y su token, para cambiarla, retirarla o enviarla. */
  | 'keep'
  /** "¿Celular o fijo?" enseguida, sin esperar al envío: elegir una opción la vuelve a mandar. */
  | 'ask_phone_type'
  /** Esa captación ya no sirve (se envió, se retiró, venció o la sesión ya tenía otra): empezar otra. */
  | 'restart'
  /** Nada que hacer: apagado, sin respuesta o un número que no sirve (lo dice el envío completo). */
  | 'ignore';

export function earlyStep(outcome: CaptureOutcome): EarlyStep {
  switch (outcome.kind) {
    case 'saved':
      if (outcome.captureId === undefined || !outcome.token) return 'ignore';
      return outcome.stage === 'phone_only' && outcome.status === 'unrouted' ? 'keep' : 'restart';
    case 'ambiguous_phone':
      return 'ask_phone_type';
    case 'not_editable':
    case 'invalid_token':
    case 'not_found':
    case 'capture_exists':
      return 'restart';
    default:
      return 'ignore';
  }
}

/** Traduce la respuesta HTTP de las rutas /api/v1/website-captures. */
export function outcomeOf(status: number, body: unknown): CaptureOutcome {
  const fields = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
  const error = typeof fields.error === 'string' ? fields.error : undefined;
  if ((status === 200 || status === 201) && typeof fields.status === 'string') {
    return {
      kind: 'saved',
      status: fields.status,
      replay: fields.replay === true,
      ...(typeof fields.stage === 'string' && { stage: fields.stage }),
      ...(typeof fields.capture_id === 'number' && { captureId: fields.capture_id }),
      ...(typeof fields.update_token === 'string' && { token: fields.update_token }),
    };
  }
  if (status === 404 && error === 'website_leads_disabled') return { kind: 'disabled' };
  if (status === 404 && error === 'not_found') return { kind: 'not_found' };
  if (status === 403 && error === 'invalid_capture_token') return { kind: 'invalid_token' };
  if (status === 409 && error === 'capture_not_editable') return { kind: 'not_editable' };
  if (status === 409 && error === 'capture_exists') return { kind: 'capture_exists' };
  if (status === 422 && error === 'ambiguous_phone') return { kind: 'ambiguous_phone' };
  if (status === 422 && error === 'invalid_phone') return { kind: 'invalid_phone' };
  return { kind: 'failed', reason: `seller-agent respondió ${status} (${error ?? 'sin código'})` };
}
