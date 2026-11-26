'use server';

import { headers } from 'next/headers';
import { attributionField, parseAttribution } from '@/lib/attribution';
import { nextStep, submitStep, type CaptureOutcome } from '@/lib/capture-outcome';
import { clientIp } from '@/lib/client-ip';
import {
  captureIdField,
  captureTokenField,
  parseContact,
  parseRequestId,
  phoneMessages,
  type ContactState,
} from '@/lib/contact';
import { ContactDeliveryError, sendContactRequest } from '@/lib/notifications';
import { allowContact } from '@/lib/rate-limit';
import { sendCapture, submitCapture, type CaptureContext, type CaptureHandle } from '@/lib/seller-agent';

/**
 * El envío del formulario de contacto. Next ya rechaza un Origin distinto del host (CSRF); acá se
 * valida y se aplica el límite por IP. Después:
 *
 * 1. La captación va a seller-agent (los leads del Sitio Web), si la landing tiene su client: sobre la captura
 *    anticipada, si la hubo (POST .../submit); si no, o si esa ya no se puede enviar, como una nueva (POST).
 * 2. Si quedó en Sales (con un lead, el agente o una restricción que manda), listo.
 * 3. Si no (sin teléfono, sin rutear, seller-agent apagado o sin respuesta), la consulta va al buzón
 *    por notifications, como siempre: un pedido nunca se pierde.
 * 4. Un teléfono que seller-agent no entiende vuelve a la persona.
 *
 * Nunca se loguean los datos de la persona.
 */
export async function sendContact(_previous: ContactState, formData: FormData): Promise<ContactState> {
  const parsed = parseContact(formData);
  // Un bot completó el campo trampa: se le responde como si hubiera salido.
  if (parsed.kind === 'spam') return { status: 'sent' };
  if (parsed.kind === 'invalid') return { status: 'invalid', errors: parsed.errors };

  const requestHeaders = await headers();
  const ip = clientIp(requestHeaders);
  if (!allowContact(ip ?? 'directo')) return { status: 'rate_limited' };

  const requestId = parseRequestId(formData) ?? crypto.randomUUID();
  const { submission } = parsed;
  const context: CaptureContext = {
    requestId,
    attribution: parseAttribution(String(formData.get(attributionField) ?? '')),
    ip,
    userAgent: requestHeaders.get('user-agent') ?? undefined,
  };
  const early = earlyCapture(formData);
  let outcome: CaptureOutcome | undefined;
  if (early) {
    outcome = await submitCapture(early, submission, context);
    // Esa captación ya no se puede enviar (venció y la tomó una persona, o la persona la retiró): va como nueva.
    if (submitStep(outcome) === 'post_fresh') outcome = undefined;
  }
  outcome ??= await sendCapture(submission, context);
  if (outcome.kind === 'failed') {
    console.error(`contacto: la captación no entró a seller-agent (${outcome.reason}): va al buzón`);
  }

  switch (nextStep(outcome)) {
    case 'done':
      return { status: 'sent' };
    // Nada quedó guardado: el mismo envío se reintenta con el mismo id.
    case 'ask_phone_type':
      return { status: 'invalid', errors: { phone: phoneMessages.askType }, askPhoneType: true };
    case 'invalid_phone':
      return { status: 'invalid', errors: { phone: phoneMessages.invalid } };
    case 'inbox':
      break;
  }

  try {
    await sendContactRequest(submission.contact, requestId);
    return { status: 'sent' };
  } catch (error) {
    const reason = error instanceof ContactDeliveryError ? error.message : `error inesperado (${String(error)})`;
    console.error(`contacto: la consulta no salió: ${reason}`);
    return { status: 'unavailable' };
  }
}

/** El id y el token de la captura anticipada, si el formulario los mandó y tienen la forma esperada. */
function earlyCapture(formData: FormData): CaptureHandle | undefined {
  const id = Number(formData.get(captureIdField));
  const token = String(formData.get(captureTokenField) ?? '');
  if (!Number.isSafeInteger(id) || id <= 0 || !/^[A-Za-z0-9_-]{16,128}$/.test(token)) return undefined;
  return { id, token };
}
