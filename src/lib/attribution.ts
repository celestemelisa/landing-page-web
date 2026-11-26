/**
 * De dónde llegó la persona: los UTM, los ids de clic de Google y Meta, el sitio que la trajo y la página
 * donde entró, del primer acceso de la pestaña. La arma el navegador (`readAttribution`) y la guarda en
 * sessionStorage, sin cookies: se va al cerrar la pestaña. Viaja con el formulario en un campo oculto, y el
 * servidor la vuelve a validar (`parseAttribution`): sólo estas claves, con sus topes (los del contrato de
 * seller-agent).
 */

export interface Attribution {
  utm_source?: string;
  utm_medium?: string;
  utm_campaign?: string;
  utm_content?: string;
  utm_term?: string;
  gclid?: string;
  gbraid?: string;
  wbraid?: string;
  fbclid?: string;
  referrer?: string;
  landing_path?: string;
  first_seen_at?: string;
}

type AttributionKey = keyof Attribution;

const queryLimits = {
  utm_source: 200,
  utm_medium: 200,
  utm_campaign: 200,
  utm_content: 200,
  utm_term: 200,
  gclid: 500,
  gbraid: 500,
  wbraid: 500,
  fbclid: 500,
} as const satisfies Partial<Record<AttributionKey, number>>;

const limits: Record<AttributionKey, number> = {
  ...queryLimits,
  referrer: 2000,
  landing_path: 2000,
  first_seen_at: 40,
};

/** El campo oculto del formulario y la clave de sessionStorage. */
export const attributionField = 'attribution';
const storageKey = 'agentcrew:attribution:v1';

/** La del primer acceso de la pestaña: la guardada, o la de esta página (y se guarda). */
export function readAttribution(): Attribution {
  try {
    const saved = window.sessionStorage.getItem(storageKey);
    if (saved) return parseAttribution(saved) ?? {};
  } catch {
    // Sin sessionStorage (modo privado, bloqueado): vale la de esta página.
  }
  const current = attributionOf(window.location, document.referrer, new Date());
  try {
    window.sessionStorage.setItem(storageKey, JSON.stringify(current));
  } catch {
    // Igual: se manda la de esta página.
  }
  return current;
}

/** La atribución de una página: la query, el sitio que la trajo (sin la query: puede traer datos) y la ruta. */
export function attributionOf(
  location: Pick<Location, 'search' | 'pathname' | 'origin'>,
  referrer: string,
  now: Date,
): Attribution {
  const query = new URLSearchParams(location.search);
  const result: Attribution = { landing_path: location.pathname, first_seen_at: now.toISOString() };
  for (const key of Object.keys(queryLimits) as (keyof typeof queryLimits)[]) {
    const value = query.get(key)?.trim();
    if (value) result[key] = value.slice(0, limits[key]);
  }
  const from = externalReferrer(referrer, location.origin);
  if (from) result.referrer = from;
  return result;
}

function externalReferrer(referrer: string, origin: string): string | undefined {
  try {
    const url = new URL(referrer);
    // La misma landing (un reload, un ancla) no es de dónde llegó.
    if (url.origin === origin || !/^https?:$/.test(url.protocol)) return undefined;
    return `${url.origin}${url.pathname}`.slice(0, limits.referrer);
  } catch {
    return undefined;
  }
}

/** Lo que manda el navegador, validado: sólo las claves conocidas, como texto, dentro de su tope. */
export function parseAttribution(raw: string): Attribution | undefined {
  if (!raw || raw.length > 8000) return undefined;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return undefined;
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  const result: Attribution = {};
  for (const key of Object.keys(limits) as AttributionKey[]) {
    const field = (value as Record<string, unknown>)[key];
    if (typeof field !== 'string') continue;
    const text = field.trim();
    if (!text || text.length > limits[key]) continue;
    if (key === 'first_seen_at' && Number.isNaN(Date.parse(text))) continue;
    result[key] = text;
  }
  return Object.keys(result).length > 0 ? result : undefined;
}
