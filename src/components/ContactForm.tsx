'use client';

import { startTransition, useActionState, useEffect, useRef, useState, type FormEvent } from 'react';
import { sendContact } from '@/app/actions/contact';
import { capturePhone, withdrawPhone, type EarlyCapture } from '@/app/actions/early-capture';
import { attributionField, readAttribution } from '@/lib/attribution';
import {
  callRequestedField,
  captureIdField,
  captureTokenField,
  honeypotField,
  initialContactState,
  phoneTypeField,
  type ContactState,
  type PhoneType,
} from '@/lib/contact';
import { ContactFormView } from './ContactFormView';

/**
 * La tarjeta del formulario. "Enviar otro pedido" lo vuelve a montar con su estado en cero (key).
 */
export function ContactCard() {
  const [round, setRound] = useState(0);
  // De dónde llegó: se fija en el primer acceso de la pestaña (sessionStorage), no al enviar.
  useEffect(() => {
    readAttribution();
  }, []);
  return <ContactForm key={round} onReset={() => setRound((value) => value + 1)} />;
}

// La captura anticipada: un teléfono con al menos estos dígitos, y como mucho estos envíos por formulario.
const earlyMinDigits = 8;
const earlyMaxSends = 5;

/**
 * La lógica del formulario: el envío (la Server Action `sendContact`), la captura anticipada del teléfono, la
 * atribución y el id de cada envío. Lo que se ve es `ContactFormView` (el diseño de AI Studio), que recibe todo
 * por props: los nombres de los campos que lee el servidor están ahí, y no cambian.
 */
function ContactForm({ onReset }: { onReset: () => void }) {
  const [state, formAction, pending] = useActionState(sendContact, initialContactState);
  // El email del último envío, para decirle a dónde le vamos a escribir.
  const [sentTo, setSentTo] = useState('');
  const summary = useRef<HTMLDivElement>(null);
  // Un id por envío, para que notifications no duplique el email si el mismo envío llega dos veces.
  // Se reusa sólo después de un error de validación, que no llegó a mandar nada.
  const requestId = useRef<string | null>(null);
  const requestIdState = useRef<ContactState | null>(null);

  // La captura anticipada: con la casilla marcada, el teléfono se guarda antes de enviar (si la persona no
  // termina, la llama una persona). Vive sólo en la memoria del formulario: al recargar, empieza de nuevo.
  const form = useRef<HTMLFormElement>(null);
  const early = useRef<EarlyCapture | null>(null);
  const lastEarly = useRef('');
  const earlySends = useRef(0);
  // Las operaciones de la captura van de a una, en orden: un cambio no le gana al alta.
  const earlyQueue = useRef<Promise<void>>(Promise.resolve());
  const [askEarlyType, setAskEarlyType] = useState(false);

  function enqueue(work: () => Promise<void>) {
    // Silenciosa: si falla, el envío completo la reemplaza.
    earlyQueue.current = earlyQueue.current.then(work).catch(() => undefined);
  }

  function captureEarly() {
    if (!form.current) return;
    const data = new FormData(form.current);
    const phone = String(data.get('phone') ?? '').trim();
    if (data.get(callRequestedField) === null || phone.replace(/\D/g, '').length < earlyMinDigits) return;
    const rawType = data.get(phoneTypeField);
    const phoneType: PhoneType | undefined = rawType === 'mobile' || rawType === 'landline' ? rawType : undefined;
    const key = `${phone}|${phoneType ?? ''}`;
    if (key === lastEarly.current || earlySends.current >= earlyMaxSends) return;
    lastEarly.current = key;
    earlySends.current += 1;
    const website = String(data.get(honeypotField) ?? '');
    enqueue(async () => {
      early.current ??= { formSessionId: newRequestId() };
      const result = await capturePhone({
        ...early.current,
        requestId: newRequestId(),
        phone,
        phoneType,
        attribution: JSON.stringify(readAttribution()),
        website,
      });
      if (result.step === 'keep') {
        early.current = { formSessionId: result.formSessionId, capture: result.capture };
      } else if (result.step === 'ask_phone_type') {
        // Una vez que aparece, queda: la respuesta viaja también con el envío.
        setAskEarlyType(true);
        lastEarly.current = '';
      } else if (result.step === 'restart') {
        early.current = null;
        lastEarly.current = '';
      }
    });
  }

  // Desmarcó la casilla o borró el teléfono: la captura se retira y nadie la llama.
  function withdrawEarly() {
    lastEarly.current = '';
    enqueue(async () => {
      const capture = early.current?.capture;
      if (!capture) return;
      early.current = null; // la próxima, en una sesión nueva
      await withdrawPhone({ requestId: newRequestId(), capture });
    });
  }

  // Con errores, el foco va al resumen: lo anuncia el lector de pantalla y desde ahí se llega a cada campo.
  useEffect(() => {
    if (state.status === 'invalid') summary.current?.focus();
  }, [state]);

  // Con onSubmit (y no action) React no vacía el formulario: si algo falla, lo escrito queda.
  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    if (requestIdState.current !== state) {
      requestIdState.current = state;
      if (state.status !== 'invalid' || !requestId.current) requestId.current = newRequestId();
    }
    const formData = new FormData(event.currentTarget);
    setSentTo(String(formData.get('email') ?? '').trim());
    formData.set('request_id', requestId.current ?? newRequestId());
    formData.set(attributionField, JSON.stringify(readAttribution()));
    // Lo que esté en vuelo de la captura anticipada termina antes: así el envío va sobre esa captación.
    void earlyQueue.current.then(() => {
      const capture = early.current?.capture;
      if (capture) {
        formData.set(captureIdField, String(capture.id));
        formData.set(captureTokenField, capture.token);
      }
      startTransition(() => formAction(formData));
    });
  }

  return (
    <ContactFormView
      state={state}
      pending={pending}
      askPhoneType={(state.status === 'invalid' && state.askPhoneType === true) || askEarlyType}
      sentTo={sentTo}
      formRef={form}
      summaryRef={summary}
      onSubmit={onSubmit}
      onPhoneBlur={captureEarly}
      onPhoneChange={(value) => {
        if (value.trim() === '') withdrawEarly();
      }}
      onCallRequestedChange={(checked) => (checked ? captureEarly() : withdrawEarly())}
      onPhoneTypeChange={captureEarly}
      onReset={onReset}
    />
  );
}

function newRequestId(): string {
  // randomUUID necesita un contexto seguro (https o localhost).
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}
