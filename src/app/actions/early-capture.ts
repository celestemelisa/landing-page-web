'use server';

import { headers } from 'next/headers';
import { parseAttribution } from '@/lib/attribution';
import { earlyStep } from '@/lib/capture-outcome';
import { clientIp } from '@/lib/client-ip';
import { contactLimits, type PhoneType } from '@/lib/contact';
import { allowEarlyCapture } from '@/lib/rate-limit';
import {
  sendEarlyCapture,
  updateCapturePhone,
  withdrawCapture,
  type CaptureHandle,
  type EarlyPhone,
} from '@/lib/seller-agent';

/**
 * La captura anticipada: con la casilla "Quiero que Agent Crew me llame" marcada, el teléfono se guarda en
 * seller-agent antes de enviar el formulario. Si la persona no termina de enviarlo, pasado el plazo de la
 * configuración la llama una persona (nunca el agente). Sólo viaja el teléfono, nunca el resto del formulario.
 *
 * - `capturePhone` guarda el teléfono (la primera vez, una captación nueva; después, el PATCH de esa).
 * - `withdrawPhone` la retira: la persona desmarcó la casilla o borró el teléfono.
 *
 * Son silenciosas: nunca le muestran un error a la persona ni mandan nada al buzón (el envío completo lo hace).
 * Next ya rechaza un Origin distinto del host (CSRF). Nunca se loguean los datos de la persona ni el token.
 */

/** Lo que el formulario guarda en memoria para seguir con la misma captación. */
export interface EarlyCapture {
  formSessionId: string;
  capture?: CaptureHandle;
}

export interface CapturePhoneInput extends EarlyCapture {
  requestId: string;
  phone: string;
  phoneType?: PhoneType;
  /** La atribución del primer acceso (JSON, como en el envío). */
  attribution?: string;
  /** El campo trampa: un bot lo completa. */
  website?: string;
}

export type CapturePhoneResult =
  /** Guardada: el formulario se queda con la sesión y la captación (puede ser otra sesión, si hubo que empezar de nuevo). */
  | { step: 'keep'; formSessionId: string; capture: CaptureHandle }
  /** "¿Celular o fijo?" enseguida. */
  | { step: 'ask_phone_type' }
  /** Esa captación ya no sirve y no se pudo empezar otra: la próxima vez, una sesión nueva. */
  | { step: 'restart' }
  /** Nada que hacer (apagado, sin respuesta, un número que no sirve, el límite, el campo trampa). */
  | { step: 'ignore' };

const idPattern = /^[A-Za-z0-9-]{8,64}$/;
const tokenPattern = /^[A-Za-z0-9_-]{16,128}$/;
const phonePattern = /^\+?[\d\s().-]{6,}$/;

function validHandle(capture: CaptureHandle | undefined): CaptureHandle | undefined {
  if (!capture) return undefined;
  return Number.isSafeInteger(capture.id) && capture.id > 0 && tokenPattern.test(capture.token) ? capture : undefined;
}

async function allowed(): Promise<{ ok: boolean; ip?: string; userAgent?: string }> {
  const requestHeaders = await headers();
  const ip = clientIp(requestHeaders);
  return {
    ok: allowEarlyCapture(ip ?? 'directo'),
    ip,
    userAgent: requestHeaders.get('user-agent') ?? undefined,
  };
}

function newSessionId(): string {
  return crypto.randomUUID();
}

export async function capturePhone(input: CapturePhoneInput): Promise<CapturePhoneResult> {
  // Un bot completó el campo trampa: se le responde como si nada.
  if (input.website?.trim()) return { step: 'ignore' };
  const phone = input.phone.replace(/\s+/g, ' ').trim();
  const phoneType = input.phoneType === 'mobile' || input.phoneType === 'landline' ? input.phoneType : undefined;
  if (
    !idPattern.test(input.formSessionId) ||
    !idPattern.test(input.requestId) ||
    phone.length > contactLimits.phone ||
    !phonePattern.test(phone)
  ) {
    return { step: 'ignore' };
  }
  const visitor = await allowed();
  if (!visitor.ok) return { step: 'ignore' };

  const early: EarlyPhone = { requestId: input.requestId, phone, ...(phoneType && { phoneType }) };
  const context = { attribution: parseAttribution(input.attribution ?? ''), ip: visitor.ip, userAgent: visitor.userAgent };
  const capture = validHandle(input.capture);

  let formSessionId = input.formSessionId;
  let outcome = capture
    ? await updateCapturePhone(capture, early)
    : await sendEarlyCapture(formSessionId, early, context);
  let step = earlyStep(outcome);
  if (step === 'restart') {
    // Esa captación ya no se toca (se envió, se retiró o venció), o la sesión tenía otra que el formulario no
    // conoce (se perdió una respuesta): una sesión nueva, con un pedido nuevo.
    formSessionId = newSessionId();
    outcome = await sendEarlyCapture(formSessionId, { ...early, requestId: newSessionId() }, context);
    step = earlyStep(outcome);
  }
  if (outcome.kind === 'failed') console.error(`contacto: la captura anticipada no entró (${outcome.reason})`);

  if (step === 'keep' && outcome.kind === 'saved' && outcome.captureId !== undefined && outcome.token) {
    return { step: 'keep', formSessionId, capture: { id: outcome.captureId, token: outcome.token } };
  }
  if (step === 'ask_phone_type') return { step: 'ask_phone_type' };
  return { step: step === 'restart' ? 'restart' : 'ignore' };
}

export async function withdrawPhone(input: { requestId: string; capture: CaptureHandle }): Promise<void> {
  const capture = validHandle(input.capture);
  if (!capture || !idPattern.test(input.requestId)) return;
  // Sin el límite por IP: retirarla protege a la persona, y sin el token de su captación no hace nada.
  const outcome = await withdrawCapture(capture, input.requestId);
  if (outcome.kind === 'failed') console.error(`contacto: la captura anticipada no se retiró (${outcome.reason})`);
}
