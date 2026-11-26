/**
 * El formulario de contacto: los campos, sus límites y la validación. La valida el servidor (la
 * Server Action), y el formulario sólo muestra lo que vuelve.
 */

import { contactForm } from '@/content/landing';

/**
 * Dónde le gustaría empezar (el campo topic de contact_request). Vacío es "Todavía no lo sé", y
 * entonces no viaja.
 */
export const contactAreas = [
  'Atención al cliente',
  'Ventas y seguimiento',
  'Operaciones',
  'Administración y cobranzas',
] as const;

/** contact_method no es un campo: es el grupo de las dos casillas, con al menos una marcada. */
export type ContactField = 'name' | 'email' | 'company' | 'phone' | 'contact_method' | 'topic' | 'message';

export type ContactErrors = Partial<Record<ContactField, string>>;

export type ContactState =
  | { status: 'idle' }
  | { status: 'sent' }
  // askPhoneType: seller-agent no sabe si el número es un celular o un fijo, y el formulario lo pregunta.
  | { status: 'invalid'; errors: ContactErrors; askPhoneType?: boolean }
  | { status: 'rate_limited' }
  | { status: 'unavailable' };

export const initialContactState: ContactState = { status: 'idle' };

/** Lo que viaja a notifications (contact_request): el email al buzón, como siempre. */
export interface ContactRequest {
  name: string;
  email: string;
  message: string;
  company: string;
  phone?: string;
  topic?: string;
}

export type PhoneType = 'mobile' | 'landline';

/** El envío completo: lo del buzón, más lo que sólo va a seller-agent (las casillas y el tipo de teléfono). */
export interface ContactSubmission {
  contact: ContactRequest;
  /** Marcó la casilla para que lo llamen. */
  callRequested: boolean;
  /** Marcó la casilla para que le escriban por WhatsApp. Con la de la llamada, al menos una. */
  whatsappRequested: boolean;
  /** La respuesta a "¿celular o fijo?", si se la preguntamos. */
  phoneType?: PhoneType;
}

export const contactLimits = { name: 120, email: 254, company: 120, phone: 40, message: 4000 } as const;

/** El campo trampa: invisible para una persona, un bot lo completa. */
export const honeypotField = 'website';

/** Las casillas (que lo llamen, que le escriban por WhatsApp) y la pregunta por el tipo de teléfono. */
export const callRequestedField = 'call_requested';
export const whatsappRequestedField = 'whatsapp_requested';
export const phoneTypeField = 'phone_type';

/** La captura anticipada de este formulario, si la hubo: la manda el formulario, desde su memoria. */
export const captureIdField = 'capture_id';
export const captureTokenField = 'capture_token';

/** Lo que dice el teléfono cuando seller-agent no lo entiende (después de la validación de acá). */
export const phoneMessages = {
  askType: 'Contanos si es un celular o un teléfono fijo.',
  invalid: 'Revisá el número: tiene que ser el teléfono de una persona, con el código de área.',
} as const;

// Una dirección y nada más: sin nombre, comas ni espacios (notifications la vuelve a validar).
const emailPattern = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:"]+$/;
const phonePattern = /^\+?[\d\s().-]{6,}$/;
// Caracteres de control salvo el salto de línea y el tab.
const controlChars = /[\u0000-\u0008\u000b-\u001f\u007f]/g;

function text(formData: FormData, field: string): string {
  const value = formData.get(field);
  return typeof value === 'string' ? value : '';
}

/** Una línea: sin saltos ni espacios repetidos. */
function oneLine(value: string): string {
  return value.replace(controlChars, ' ').replace(/\s+/g, ' ').trim();
}

export type ParsedContact =
  | { kind: 'ok'; submission: ContactSubmission }
  | { kind: 'invalid'; errors: ContactErrors }
  | { kind: 'spam' };

export function parseContact(formData: FormData): ParsedContact {
  if (text(formData, honeypotField).trim() !== '') return { kind: 'spam' };

  const name = oneLine(text(formData, 'name'));
  const email = oneLine(text(formData, 'email')).toLowerCase();
  const company = oneLine(text(formData, 'company'));
  const phone = oneLine(text(formData, 'phone'));
  const topic = oneLine(text(formData, 'topic'));
  const message = text(formData, 'message').replace(/\r\n?/g, '\n').replace(controlChars, '').trim();
  const callRequested = text(formData, callRequestedField) !== '';
  const whatsappRequested = text(formData, whatsappRequestedField) !== '';
  const rawPhoneType = text(formData, phoneTypeField);
  const phoneType = rawPhoneType === 'mobile' || rawPhoneType === 'landline' ? rawPhoneType : undefined;

  const errors: ContactErrors = {};
  if (!name) errors.name = 'Ingresá tu nombre.';
  else if (name.length > contactLimits.name) errors.name = `Usá hasta ${contactLimits.name} caracteres.`;

  if (!email) errors.email = 'Ingresá tu email.';
  else if (email.length > contactLimits.email || !emailPattern.test(email)) {
    errors.email = 'Ingresá un email válido, como ana@empresa.com.';
  }

  if (!company) errors.company = 'Ingresá el nombre de tu empresa.';
  else if (company.length > contactLimits.company) errors.company = `Usá hasta ${contactLimits.company} caracteres.`;

  if (!phone) errors.phone = 'Ingresá tu teléfono, con el código de área.';
  else if (phone.length > contactLimits.phone || !phonePattern.test(phone)) {
    errors.phone = 'Ingresá sólo números, espacios y el + del código de país.';
  }

  if (!callRequested && !whatsappRequested) errors.contact_method = contactForm.fields.contactMethod.required;

  if (topic && !(contactAreas as readonly string[]).includes(topic)) errors.topic = 'Elegí una de las opciones.';

  if (!message) errors.message = 'Contanos en pocas palabras cómo trabaja tu equipo.';
  else if (message.length > contactLimits.message) {
    errors.message = `Usá hasta ${contactLimits.message} caracteres.`;
  }

  if (Object.keys(errors).length > 0) return { kind: 'invalid', errors };
  return {
    kind: 'ok',
    submission: {
      contact: {
        name,
        email,
        message,
        company,
        phone,
        ...(topic && { topic }),
      },
      callRequested,
      whatsappRequested,
      ...(phoneType && { phoneType }),
    },
  };
}

/** El id de un envío (lo arma el formulario): sólo letras, números y guiones. */
export function parseRequestId(formData: FormData): string | undefined {
  const value = text(formData, 'request_id');
  return /^[A-Za-z0-9-]{8,64}$/.test(value) ? value : undefined;
}
