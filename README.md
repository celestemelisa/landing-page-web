# landing-page-web

La landing de **Agent Crew**: una página estática sobre cómo llevamos agentes de IA a una empresa y la acompañamos etapa por etapa, con el formulario "Pedí un diagnóstico". El diseño salió de Google AI Studio (negro y blanco, con un video hecho con Kling de fondo), integrado sobre la misma lógica del formulario.

## Cómo está armado

```
navegador ──GET /──▶ landing-page-web (Next, :3001)   página prerenderizada
   │
   └──Server Action (el formulario)──▶ landing-page-web ──token client_credentials──▶ IAM
                                              ├──POST /api/v1/website-captures (la captación)──▶ seller-agent ──▶ el lead en Sales y el aviso al vendedor
                                              └──POST /api/notifications (contact_request)──▶ notifications ──▶ Resend ──▶ CONTACT_INBOX_EMAIL
                                                   (sólo si el pedido no quedó en Sales)
```

- **La página** (`src/app/page.tsx`) es estática: se arma en el build y no consulta nada.
  - Las secciones están en `src/components/`.
  - **Los textos están todos en `src/content/landing.ts`:** un cambio de copy va ahí.
  - Las secciones: la barra (`TopBar`), el inicio (`Hero`), "Cómo funciona" (`Methodology`), los módulos (`Modules`: atención y ventas, administración y cobranzas, stock y logística), los beneficios (`Benefits`), las etapas (`Stages`), el comparador de costos (`Calculator`), el formulario (`Contact`, con el recuadro "Probalo en vivo") y el pie (`Footer`).
  - Sólo tres piezas usan JavaScript en el navegador: el video de fondo (`BackgroundVideo`, con su botón en la barra), el comparador y el formulario (`ContactForm`). El menú de la barra (Inicio, Cómo funciona, Módulos, Beneficios, Comparador, Etapas y Contacto, en `navLinks`) aparece desde 1280 px (`xl`): los siete links necesitan unos 1.180 px y no se achican, y más chico la barra se cortaba a la derecha. Por debajo, la barra muestra la marca, "Pedí un diagnóstico" y el botón del video, y el inicio ya tiene los accesos a cada sección.
  - **El comparador de costos** (`Calculator.tsx`): un puesto tradicional (jornada, horas efectivas, sueldo y cargas) contra el costo mensual del servicio, calculado en el navegador y sin enviar nada. Los precios de referencia por cantidad de módulos son públicos y están en `calculatorSection` (`src/content/landing.ts`). Los montos se formatean a mano, sin `Intl`, para que el prerender y el navegador escriban lo mismo.
  - **El video de fondo** (`BackgroundVideo.tsx`, con `public/video/hero.mp4` y su poster, `hero-poster.webp`): hecho con Kling, 1280x720, 10 s, H.264 sin audio (1,7 MB). Queda fijo detrás de toda la página y cada sección lo tapa con su fondo semitransparente. El botón para pausarlo y reanudarlo (`VideoToggle`) está en la barra, así que el estado se comparte por contexto (`BackgroundVideoProvider` envuelve la página). Con "reducir movimiento" no arranca. Para cambiarlo, se reemplazan los dos archivos.
  - **El Instagram** (`social.instagram` en `src/content/landing.ts`): el botón redondo abajo a la derecha del inicio, que abre la cuenta en otra pestaña.
  - **Navegación:** la barra queda fija arriba al bajar (`sticky`). Las anclas se deslizan hasta la sección (`scroll-behavior: smooth`, salvo con "reducir movimiento") y quedan debajo de la barra (`scroll-padding-top`, del alto de la barra). El `body` usa `overflow-x: clip` y no `hidden`, que lo volvería un contenedor de scroll y la barra dejaría de quedar fija. El logo apunta a `#inicio`, la página entera: vuelve arriba de todo.
  - **Los estilos:** los tokens del diseño (`@theme`) y las clases propias (`.btn`, `.field`) están en `src/app/globals.css`. Las fuentes (Plus Jakarta Sans y DM Sans) las carga `next/font` en el layout.
- **La información legal** (`src/app/informacion-legal/page.tsx`, también estática): quién es el titular de la marca (Agent Crew es una marca comercial operada por Franco Rebollo, en Argentina), para que se pueda relacionar el sitio con él. La pide la verificación del negocio en Meta Business, y tiene que coincidir con lo que figura ahí.
  - Los textos están en `legalInfo` y en `footerContent.legalNotice` (`src/content/landing.ts`). Sólo lo que se publica a propósito: sin CUIT, domicilio, teléfono ni email.
  - El footer la nombra en todas las páginas, con el link "Información legal".
  - Se indexa a propósito: sin `noindex`.
- **El formulario** (`src/components/ContactForm.tsx`) llama a la Server Action `sendContact` (`src/app/actions/contact.ts`). Lo que se ve es `ContactFormView`, que no tiene estado: recibe todo por props de `ContactForm`, que tiene la lógica (el envío, la captura anticipada, la atribución y el id de cada envío). Un cambio de diseño va en la vista; los nombres de sus campos son los que lee el servidor y no cambian.
  - **Origen:** Next rechaza un `Origin` distinto del host (CSRF).
  - **Validación** (`src/lib/contact.ts`): nombre, email, empresa, el teléfono y el mensaje son obligatorios, y de las dos casillas (la llamada y WhatsApp) hace falta al menos una (el error `contact_method`, el del grupo, que en el resumen lleva a la primera casilla); el área ("Área principal a evaluar") viaja como `topic` y "Todavía no lo sé" no la manda. Los errores van por campo y en un resumen arriba que recibe el foco, y lo escrito queda en el formulario si algo falla. El teléfono y las casillas los exige la landing, no seller-agent: su API sigue aceptando un envío sin teléfono (queda `no_phone`) o sin casillas (va a una persona), por los otros clientes.
  - **El teléfono se formatea en el navegador** (`src/lib/phone.ts`, sólo la vista): el selector de provincia completa el código de área (`+54 9 <área> `) y el número queda como `+54 9 11 5555-1234` al salir del campo, al responder "¿celular o fijo?" y antes de enviar. El selector no tiene `name`: no viaja. Lo que viaja es el input ya formateado, que el servidor vuelve a validar y seller-agent interpreta como siempre: sin el 9 ni el 15 sigue siendo ambiguo y se pregunta. Si la persona contesta "Fijo", gana su respuesta aunque haya escrito un 9.
  - **La casilla "Quiero que Agent Crew me llame…"**, sin marcar por defecto: su texto y su versión están en `callConsent` (`src/content/landing.ts`), y seller-agent guarda la versión y el SHA-256 del texto exacto como evidencia de lo que aceptó la persona. Cambiar una palabra es otra versión. **El texto es un borrador hasta la revisión legal.**
  - **La casilla "Quiero que Agent Crew me escriba por WhatsApp…"** (el WhatsApp del agente, desde el 2026-11-25), sin marcar por defecto, con el mismo mecanismo: su texto y su versión en `whatsappConsent`, y viaja como `whatsapp_consent` (`whatsappConsentPayload()` en `src/lib/seller-agent.ts`), sólo en el envío completo. También es un borrador hasta la revisión legal. Con sólo esa casilla, el agente le escribe enseguida, a cualquier hora; con las dos, la llama y, si no atiende, le escribe. Si el WhatsApp no sale o no contesta, el lead va a una persona. Lo decide seller-agent, con "Escribir por WhatsApp" de su configuración (ver "El WhatsApp del agente" en `services/seller-agent/WEBSITE-LEADS.md`); el recuadro "Probalo en vivo" lo cuenta (`liveCallDemo`).
  - **La atribución** (`src/lib/attribution.ts`): los UTM, `gclid`, `gbraid`, `wbraid`, `fbclid`, el sitio que la trajo (sin la query) y la página donde entró, del primer acceso de la pestaña. Se guarda en `sessionStorage` (sin cookies), viaja en un campo oculto y el servidor la vuelve a validar.
  - **Campo trampa:** `website` está escondido. Si un bot lo completa, recibe "enviado" y no sale nada.
  - **Límite** (`src/lib/rate-limit.ts`): 5 envíos cada 10 minutos por IP, en memoria del proceso. El IP es el primero de `X-Forwarded-For`, que arma el ingress: esta app no tiene que quedar expuesta sin él.
  - **Idempotencia:** cada envío lleva un id que arma el formulario, y la `idempotency_key` es `contact:<id>`. El mismo envío repetido es un solo email.
  - **La captación** (`src/lib/seller-agent.ts`, los leads del Sitio Web; ver `services/seller-agent/WEBSITE-LEADS.md`): con el client `landing-page-leads` (audiencia `seller-agent`, scope `seller-agent:website-capture`) manda el formulario completo a `POST /api/v1/website-captures`, con la casilla, la atribución, la IP y el user agent (seller-agent guarda sólo un HMAC de esos dos). El id del envío es la idempotencia (`request_id`) y la sesión del formulario (`form_session_id`). Qué hace con la respuesta lo deciden las reglas puras de `src/lib/capture-outcome.ts`:

    | seller-agent | El formulario |
    |---|---|
    | `completed` (abrió un lead o se ató al abierto), `queued_agent`, `processing` (también el WhatsApp del agente), `blocked`… | "Enviado", sin el email al buzón: el aviso al vendedor lo reemplaza |
    | `no_phone` (sin teléfono no hay lead), `pending_handoff`, `unrouted` u otro | El email al buzón, como antes, y "Enviado" |
    | `404 website_leads_disabled` | El email al buzón, como antes |
    | `422 ambiguous_phone` | Pregunta "¿Es un celular o un teléfono fijo?" y se reenvía con el mismo id |
    | `422 invalid_phone` | El error en el teléfono |
    | Cualquier otro error, o IAM o seller-agent sin respuesta (10 s) | El email al buzón: el pedido nunca se pierde |

    Sin el client (`WEBSITE_CAPTURE_CLIENT_ID` y `..._SECRET`), el formulario sigue como antes: sólo el buzón. Si la captación se guardó y el email al buzón falla, el reintento es un envío nuevo (otro id): puede dejar dos captaciones.
  - **La captura anticipada** (`src/app/actions/early-capture.ts`, las Server Actions `capturePhone` y `withdrawPhone`): con la casilla de la llamada marcada (la de WhatsApp no la dispara), el teléfono se guarda en seller-agent antes de enviar, para que quien no termina el formulario igual quede en Sales (pasado el plazo de la configuración, lo llama una persona, nunca el agente). Sólo viaja el teléfono, con la casilla:
    - **cuándo:** al salir del teléfono con la casilla marcada, o al marcar la casilla con el teléfono escrito; con 8 dígitos como mínimo, un número distinto del último y hasta 5 por formulario. Elegir "celular o fijo" lo reenvía;
    - **cómo:** la primera vez es un `POST` con `stage: phone_only` y una sesión del formulario (un UUID por formulario); después, el `PATCH` con el token. Desmarcar la casilla o vaciar el teléfono es el `POST .../withdraw`: nadie la contacta. Las operaciones van de a una, en orden, y el envío espera a la que está en vuelo;
    - **el envío:** con una captura anticipada, el formulario va por `POST .../submit` con su token; si esa ya no se puede enviar (venció y la tomó una persona, se retiró, o la clave del token cambió: `submitStep`), va como un `POST` nuevo;
    - **lo que guarda:** el id y el token, sólo en la memoria del formulario (nunca en el `sessionStorage` ni en una cookie). Al recargar, empieza de nuevo;
    - **lo que muestra:** nada, salvo "¿celular o fijo?" apenas seller-agent responde `ambiguous_phone`. Si falla, no avisa ni sale al buzón: el envío completo la reemplaza;
    - **el límite:** 20 cada 10 minutos por IP (`allowEarlyCapture`, aparte del del envío). Retirarla no lo gasta.
  - **El email al buzón** (`src/lib/notifications.ts`): pide un token `client_credentials` a IAM (client `landing-page-notifier`, audiencia `notifications`), lo cachea hasta 60 s antes de que venza y manda el `contact_request`. Lleva sólo lo de siempre: ni las casillas ni la atribución.
  - **Sin configuración o sin respuesta del buzón:** el formulario muestra "No pudimos enviar tu pedido" y el log dice por qué, nunca con los datos de la persona.

## Variables (`.env`, ver `.env.example`)

| Variable | Default | Para qué |
|---|---|---|
| `IAM_TOKEN_URL` | `http://iam:8080/token` | El token para notifications. |
| `NOTIFICATIONS_URL` | `http://notifications:8080` | Dónde se encola el email. |
| `NOTIFICATIONS_CLIENT_ID` / `NOTIFICATIONS_CLIENT_SECRET` | — | El client `landing-page-notifier` (en dev, de `services/iam/scripts/dev-seed-clients.sql`). |
| `CONTACT_INBOX_EMAIL` | — | El buzón que recibe las consultas. |
| `CONTACT_SOURCE` | `la landing de Agent Crew` | De dónde llegó, como lo dice el email. |
| `SELLER_AGENT_URL` | `http://seller-agent:8080` | Dónde se registra la captación. |
| `WEBSITE_CAPTURE_CLIENT_ID` / `WEBSITE_CAPTURE_CLIENT_SECRET` | — | El client `landing-page-leads` (en dev, de `dev-seed-clients.sql`). Sin él, sólo el buzón. |

Todas son de runtime: la imagen no lleva URLs ni secretos. La página anda sin ellas; el formulario, no.

## Correrla

Con el compose de la raíz, en http://localhost:3001:

```bash
cp apps/landing-page-web/.env.example apps/landing-page-web/.env   # y completar CONTACT_INBOX_EMAIL
docker compose up --build -d landing-page-web
```

En modo desarrollo, con IAM y notifications del compose (los puertos del host ya están en el `.env.example`):

```bash
cd apps/landing-page-web
npm install
npm run dev   # http://localhost:3001
```

En local notifications no tiene `RESEND_API_KEY`: la consulta queda en `db_notifications` como `dead`, que es lo esperado. Para verla:

```sql
select notification_type, status, created_at from notifications order by created_at desc limit 5;
```

## Producción

Corre en el VPS con el resto del stack, en `https://agentcrew.cloud` (`www` redirige ahí). Ver `infra/vps/README.md`.

- **La imagen:** `ghcr.io/francorebollo/seller-agent/landing-page-web:sha-<commit>`, que construye `.github/workflows/deploy.yml` como las demás.
- **El ruteo:** el ingress (`infra/vps/caddy/Caddyfile`) la sirve en `SA_LANDING_HOST` y arma el `X-Forwarded-For` que usa el límite por IP.
- **El `.env`:** lo crea `infra/vps/scripts/bootstrap-env.sh`, con un secreto aleatorio. `CONTACT_INBOX_EMAIL` se carga a mano en el VPS, nunca en el repo.
- **El client `landing-page-notifier`:** lo da de alta `infra/vps/scripts/seed-prod-clients.sh` con ese secreto.
- **El client `landing-page-leads`:** el mismo script lo da de alta si el `.env` tiene `WEBSITE_CAPTURE_CLIENT_SECRET`. Sin él (o con `WEBSITE_LEADS_ENABLED` apagado en seller-agent), el formulario sigue yendo sólo al buzón.
- **El remitente:** el de notifications, `no-reply@agentcrew.cloud`.
