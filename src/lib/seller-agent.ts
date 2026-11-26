import { createHash } from 'node:crypto';
import { callConsent, whatsappConsent } from '@/content/landing';
import type { Attribution } from './attribution';
import { outcomeOf, type CaptureOutcome } from './capture-outcome';
import type { ContactSubmission, PhoneType } from './contact';

/**
 * La captación del formulario va a seller-agent (/api/v1/website-captures, los leads del Sitio Web), con un
 * token client_credentials de IAM (client landing-page-leads, audiencia seller-agent, scope
 * seller-agent:website-capture). Sólo corre en el servidor: lo usan las Server Actions, nunca el navegador.
 *
 * - `sendCapture`: el formulario enviado completo, en una captación nueva (POST, stage submitted).
 * - `sendEarlyCapture`: la captura anticipada, la casilla marcada y el teléfono antes de enviar (POST, phone_only).
 * - `updateCapturePhone`: el teléfono nuevo de esa captura (PATCH), con su token.
 * - `submitCapture`: el envío completo sobre la captura anticipada (POST .../submit), con su token.
 * - `withdrawCapture`: la persona desmarcó la casilla o borró el teléfono (POST .../withdraw), con su token.
 *
 * Nunca tira: todo lo que sale mal es un `failed` (sin datos de la persona). Sin el client configurado es
 * `not_configured`: el formulario sigue como antes. El token de una captación va sólo en el header y nunca se loguea.
 */

interface SellerAgentConfig {
  tokenUrl: string;
  sellerAgentUrl: string;
  clientId: string;
  clientSecret: string;
}

/** Lo que viaja además de lo que escribió la persona. */
export interface CaptureContext {
  /** El id de la operación: la idempotencia en seller-agent. */
  requestId: string;
  attribution?: Attribution;
  /** De quien manda el formulario: seller-agent guarda sólo un HMAC de cada uno. */
  ip?: string;
  userAgent?: string;
}

/** Una captación que la landing puede seguir actualizando: su id y su token (X-Capture-Token). */
export interface CaptureHandle {
  id: number;
  token: string;
}

// La landing espera la respuesta: más que esto, va al buzón.
const TIMEOUT_MS = 10_000;
const PATH = '/api/v1/website-captures';

function env(name: string, fallback = ''): string {
  return process.env[name]?.trim() || fallback;
}

/** Se lee en cada envío (y no al importar), para que `next build` no exija las variables. */
function sellerAgentConfig(): SellerAgentConfig | undefined {
  const config = {
    // Los defaults son la red de Docker, como en notifications.ts.
    tokenUrl: env('IAM_TOKEN_URL', 'http://iam:8080/token'),
    sellerAgentUrl: env('SELLER_AGENT_URL', 'http://seller-agent:8080').replace(/\/+$/, ''),
    clientId: env('WEBSITE_CAPTURE_CLIENT_ID'),
    clientSecret: env('WEBSITE_CAPTURE_CLIENT_SECRET'),
  };
  if (!config.clientId && !config.clientSecret) return undefined;
  if (!config.clientId || !config.clientSecret) {
    console.error('contacto: falta WEBSITE_CAPTURE_CLIENT_ID o WEBSITE_CAPTURE_CLIENT_SECRET; va sólo al buzón');
    return undefined;
  }
  return config;
}

class CaptureError extends Error {}

let cachedToken: { value: string; expiresAt: number } | undefined;

async function accessToken(config: SellerAgentConfig, force: boolean): Promise<string> {
  // Se renueva 60 s antes de que venza.
  if (!force && cachedToken && cachedToken.expiresAt - 60_000 > Date.now()) return cachedToken.value;

  let response: Response;
  try {
    response = await fetch(config.tokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: config.clientId,
        client_secret: config.clientSecret,
        audience: 'seller-agent',
        scope: 'seller-agent:website-capture',
      }),
      cache: 'no-store',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new CaptureError('IAM no responde');
  }
  const body = (await response.json().catch(() => ({}))) as {
    access_token?: string;
    expires_in?: number;
    error?: string;
  };
  if (!response.ok || !body.access_token) {
    throw new CaptureError(`IAM respondió ${response.status} (${body.error ?? 'sin token'})`);
  }
  cachedToken = { value: body.access_token, expiresAt: Date.now() + (body.expires_in ?? 300) * 1000 };
  return cachedToken.value;
}

async function send(
  config: SellerAgentConfig,
  method: 'POST' | 'PATCH',
  path: string,
  payload: unknown,
  extraHeaders: Record<string, string>,
  forceToken: boolean,
): Promise<Response> {
  const token = await accessToken(config, forceToken);
  try {
    return await fetch(`${config.sellerAgentUrl}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, ...extraHeaders },
      body: JSON.stringify(payload),
      cache: 'no-store',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new CaptureError('seller-agent no responde');
  }
}

/** Una operación sobre las captaciones, con un reintento si el token de IAM venció. Nunca tira. */
async function call(
  method: 'POST' | 'PATCH',
  path: string,
  payload: unknown,
  capture?: CaptureHandle,
): Promise<CaptureOutcome> {
  const config = sellerAgentConfig();
  if (!config) return { kind: 'not_configured' };
  const headers: Record<string, string> = capture ? { 'X-Capture-Token': capture.token } : {};
  try {
    let response = await send(config, method, path, payload, headers, false);
    if (response.status === 401) response = await send(config, method, path, payload, headers, true);
    // El cuerpo nunca trae datos de la persona: el recibo o el código del error.
    return outcomeOf(response.status, await response.json().catch(() => undefined));
  } catch (error) {
    const reason = error instanceof CaptureError ? error.message : `error inesperado (${String(error)})`;
    return { kind: 'failed', reason };
  }
}

/** La casilla marcada: la versión del aviso y la huella del texto exacto que vio la persona. */
function consentPayload() {
  return {
    call_requested: true,
    notice_version: callConsent.version,
    text_sha256: createHash('sha256').update(callConsent.text, 'utf8').digest('hex'),
  };
}

/** La casilla de WhatsApp marcada: lo mismo que la de la llamada, con su propio texto (sólo en el envío completo). */
function whatsappConsentPayload() {
  return {
    whatsapp_requested: true,
    notice_version: whatsappConsent.version,
    text_sha256: createHash('sha256').update(whatsappConsent.text, 'utf8').digest('hex'),
  };
}

/** Lo que se sabe de quien manda: el primer acceso y su navegador (seller-agent guarda sólo un HMAC). */
function contextPayload(context: Omit<CaptureContext, 'requestId'>): Record<string, unknown> {
  const client = {
    ...(context.ip && { ip: context.ip.slice(0, 64) }),
    ...(context.userAgent && { user_agent: context.userAgent.slice(0, 512) }),
  };
  return {
    ...(context.attribution && { attribution: context.attribution }),
    ...(Object.keys(client).length > 0 && { client }),
  };
}

/** Los datos del formulario enviado, los mismos en el POST nuevo y en el .../submit. */
function submissionPayload(submission: ContactSubmission, context: CaptureContext): Record<string, unknown> {
  const { contact } = submission;
  return {
    request_id: context.requestId,
    name: contact.name,
    email: contact.email,
    company: contact.company,
    message: contact.message,
    ...(contact.phone && { phone: contact.phone }),
    ...(contact.phone && submission.phoneType && { phone_type: submission.phoneType }),
    ...(contact.topic && { topic: contact.topic }),
    ...(contact.phone && submission.callRequested && { consent: consentPayload() }),
    ...(submission.whatsappRequested && { whatsapp_consent: whatsappConsentPayload() }),
    ...contextPayload(context),
  };
}

/** El cuerpo del POST: el formulario enviado completo (stage submitted), en una captación nueva. */
export function capturePayload(submission: ContactSubmission, context: CaptureContext): Record<string, unknown> {
  // Un envío, una sesión: su id es también el de la sesión del formulario.
  return { form_session_id: context.requestId, stage: 'submitted', ...submissionPayload(submission, context) };
}

/** Registra el formulario completo. El mismo requestId dos veces es la misma captación (seller-agent responde 200). */
export async function sendCapture(submission: ContactSubmission, context: CaptureContext): Promise<CaptureOutcome> {
  return call('POST', PATH, capturePayload(submission, context));
}

/** El envío completo sobre la captura anticipada: la misma captación pasa a submitted. */
export async function submitCapture(
  capture: CaptureHandle,
  submission: ContactSubmission,
  context: CaptureContext,
): Promise<CaptureOutcome> {
  return call('POST', `${PATH}/${capture.id}/submit`, submissionPayload(submission, context), capture);
}

/** El teléfono de una captura anticipada: lo único que viaja antes de enviar, con la casilla marcada. */
export interface EarlyPhone {
  requestId: string;
  phone: string;
  phoneType?: PhoneType;
}

/** La captura anticipada nueva de una sesión del formulario (POST, stage phone_only). */
export async function sendEarlyCapture(
  formSessionId: string,
  early: EarlyPhone,
  context: Omit<CaptureContext, 'requestId'>,
): Promise<CaptureOutcome> {
  return call('POST', PATH, {
    form_session_id: formSessionId,
    request_id: early.requestId,
    stage: 'phone_only',
    phone: early.phone,
    ...(early.phoneType && { phone_type: early.phoneType }),
    consent: consentPayload(),
    ...contextPayload(context),
  });
}

/** El teléfono nuevo de la captura anticipada (PATCH). */
export async function updateCapturePhone(capture: CaptureHandle, early: EarlyPhone): Promise<CaptureOutcome> {
  return call(
    'PATCH',
    `${PATH}/${capture.id}`,
    {
      request_id: early.requestId,
      phone: early.phone,
      ...(early.phoneType && { phone_type: early.phoneType }),
      consent: consentPayload(),
    },
    capture,
  );
}

/** La persona desmarcó la casilla o borró el teléfono: la captura anticipada queda retirada y nadie la contacta. */
export async function withdrawCapture(capture: CaptureHandle, requestId: string): Promise<CaptureOutcome> {
  return call('POST', `${PATH}/${capture.id}/withdraw`, { request_id: requestId }, capture);
}
