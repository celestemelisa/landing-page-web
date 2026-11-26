import type { ContactRequest } from './contact';

/**
 * La consulta del formulario va por notifications (POST /api/notifications, tipo contact_request)
 * al buzón de CONTACT_INBOX_EMAIL, con un token client_credentials de IAM (client
 * landing-page-notifier, audiencia notifications). Sólo corre en el servidor: lo usa la Server
 * Action, nunca el navegador.
 */

interface NotificationsConfig {
  tokenUrl: string;
  notificationsUrl: string;
  clientId: string;
  clientSecret: string;
  inbox: string;
  source: string;
}

/** Sin configurar o sin respuesta: la consulta no salió y se puede volver a intentar. */
export class ContactDeliveryError extends Error {}

function env(name: string, fallback = ''): string {
  return process.env[name]?.trim() || fallback;
}

/** Se lee en cada envío (y no al importar), para que `next build` no exija las variables. */
function notificationsConfig(): NotificationsConfig {
  const config = {
    // Los defaults son la red de Docker, como en seller-agent.
    tokenUrl: env('IAM_TOKEN_URL', 'http://iam:8080/token'),
    notificationsUrl: env('NOTIFICATIONS_URL', 'http://notifications:8080').replace(/\/+$/, ''),
    clientId: env('NOTIFICATIONS_CLIENT_ID'),
    clientSecret: env('NOTIFICATIONS_CLIENT_SECRET'),
    inbox: env('CONTACT_INBOX_EMAIL'),
    source: env('CONTACT_SOURCE', 'la landing de Agent Crew'),
  };
  const missing = (['clientId', 'clientSecret', 'inbox'] as const).filter((key) => !config[key]);
  if (missing.length > 0) {
    throw new ContactDeliveryError(
      'falta configurar NOTIFICATIONS_CLIENT_ID, NOTIFICATIONS_CLIENT_SECRET o CONTACT_INBOX_EMAIL (ver .env.example)',
    );
  }
  return config;
}

let cachedToken: { value: string; expiresAt: number } | undefined;

async function accessToken(config: NotificationsConfig, force: boolean): Promise<string> {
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
        audience: 'notifications',
        scope: 'notifications:write',
      }),
      cache: 'no-store',
    });
  } catch {
    throw new ContactDeliveryError('IAM no responde');
  }
  const body = (await response.json().catch(() => ({}))) as {
    access_token?: string;
    expires_in?: number;
    error?: string;
  };
  if (!response.ok || !body.access_token) {
    throw new ContactDeliveryError(`IAM respondió ${response.status} (${body.error ?? 'sin token'})`);
  }
  cachedToken = { value: body.access_token, expiresAt: Date.now() + (body.expires_in ?? 300) * 1000 };
  return cachedToken.value;
}

async function post(config: NotificationsConfig, payload: unknown, forceToken: boolean): Promise<Response> {
  const token = await accessToken(config, forceToken);
  try {
    return await fetch(`${config.notificationsUrl}/api/notifications`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload),
      cache: 'no-store',
    });
  } catch {
    throw new ContactDeliveryError('notifications no responde');
  }
}

/**
 * Encola el email. La idempotency_key es `contact:<id del envío>`: el mismo envío dos veces es un
 * solo email (notifications devuelve el mismo id).
 */
export async function sendContactRequest(contact: ContactRequest, requestId: string): Promise<void> {
  const config = notificationsConfig();
  const payload = {
    type: 'contact_request',
    channel: 'email',
    recipient: { email: config.inbox },
    data: { ...contact, source: config.source },
    idempotency_key: `contact:${requestId}`,
  };

  let response = await post(config, payload, false);
  if (response.status === 401) response = await post(config, payload, true); // el token venció
  if (response.status !== 202) {
    // Sin el cuerpo: puede repetir los datos de la persona.
    throw new ContactDeliveryError(`notifications respondió ${response.status}`);
  }
}
