# CitaBot · producto para clientes

CitaBot es un producto de **</>vlf_ Soluciones IT**. Esta carpeta tiene la versión que se instala a cada negocio que lo contrata. La demo de ventas está en la carpeta hermana `demo-turnos`.

© VLF Soluciones IT. Todos los derechos reservados. Contacto: @vlf_soluciones.it.

## Cómo funciona

Cada negocio tiene **su propia instalación**, en Vercel o en un servidor con Docker, y su propio dominio o link:

- **Página de turnos** (`/`): la ven los clientes del negocio. Tiene la marca del negocio (nombre, logo y color), el chat con Cita, los servicios y precios, los horarios y la política de seña.
- **Panel del dueño** (`/panel`, con contraseña), con tres pestañas:
  - **Agenda:** turnos de la semana, ingresos, recordatorios, consultas derivadas y descarga a Excel.
  - **Mi negocio:** datos, horarios (con horario cortado), equipo, servicios, precios y seña. Se cambian sin tocar código.
  - **Compartir:** link, código QR y textos para Instagram, WhatsApp y Google Maps.
- **Cita** (con IA, en los planes Profesional y Premium) responde, consulta la agenda, reserva, cancela con el código de reserva y deriva a una persona. En el plan Esencial funciona con botones.
- **Google Calendar** es la agenda real. Lo que el negocio carga a mano también ocupa el horario.
- **Recordatorios por WhatsApp** 24 h antes (planes Profesional y Premium).
- **Mails con Gmail** (opcional): si el cliente deja su mail, recibe la confirmación con una invitación que agrega el turno a su Google Calendar, un recordatorio antes del turno (planes Profesional y Premium) y un aviso si se cancela. Se configura con `SMTP_USER` y `SMTP_PASS`.

Toda la lógica de turnos corre en el servidor: precios, duraciones, horarios y disponibilidad salen de los datos del negocio, no de lo que mande el navegador.

## Planes

Se eligen con la variable `CITABOT_PLAN`. La define VLF Soluciones IT; el dueño no la ve ni la puede cambiar.

| Plan | IA | Recordatorios por WhatsApp | Profesionales |
|---|---|---|---|
| `esencial` | No (respuestas con botones) | No | hasta 2 |
| `profesional` | Sí | Sí | hasta 5 |
| `premium` | Sí | Sí | hasta 30 |

Los límites se cambian en `PLANES`, dentro de `lib/negocio.js`.

## Dar de alta un cliente

Seguí la guía paso a paso en [docs/ALTA-DE-CLIENTE.md](docs/ALTA-DE-CLIENTE.md).

## Probar en tu computadora

Necesitás Node.js 18 o más nuevo.

1. Copiá `.env.example` como `.env` y completá al menos `PANEL_PASSWORD`.
2. En esta carpeta ejecutá:

   ```powershell
   npm run dev
   ```

3. Abrí http://localhost:3000 (página de turnos) y http://localhost:3000/panel (panel).

Sin Google Calendar, la página muestra la información del negocio pero no reserva: ofrece escribir por WhatsApp.

## Qué hay en la carpeta

| Archivo | Para qué sirve |
|---|---|
| `index.html` | Página de turnos para los clientes del negocio. |
| `panel.html` | Panel del dueño: Agenda, Mi negocio y Compartir. |
| `api/chat.js` | Chat con IA: arma las instrucciones con los datos del negocio, habla con Qwen y ejecuta las herramientas. |
| `api/turnos.js` | Disponibilidad, reserva, cancelación y derivación para el modo con botones. |
| `api/config.js` | Datos públicos del negocio y funciones activas. |
| `api/negocio.js` | Guarda los datos que el dueño carga en Mi negocio. |
| `api/panel.js` | Sesión del panel y lista de turnos con datos de clientes. |
| `api/reminders.js` | Recordatorios para un cron externo (Vercel). |
| `lib/turnos.js` | Lógica de turnos: horarios libres, reservas, cancelaciones y consultas. |
| `lib/negocio.js` | Datos del negocio, validación y planes. |
| `lib/email.js` y `lib/mail-turnos.js` | Envío de mails por Gmail (SMTP) con invitación de calendario. |
| `config/negocio-ejemplo.js` | Datos de ejemplo hasta que el dueño cargue los suyos. |
| `data/` | En Docker, los datos reales del negocio (`negocio.json`). No se suben a GitHub. |
| `secrets/` | Clave de la cuenta de servicio de Google. No se sube a GitHub. |

## Dónde se guardan los datos del negocio

- **Docker:** en `data/negocio.json`. La carpeta se monta en el contenedor, así que no se pierde al actualizar.
- **Vercel:** no se puede guardar en disco. Al tocar **Guardar** en el panel aparece el texto para pegar en la variable `NEGOCIO_JSON`; después hay que hacer **Redeploy**.

Los datos de los clientes finales (nombre, celular y turno) se guardan solo en el Google Calendar del negocio.

## Cómo identifica cada turno

- Los turnos de Cita se guardan como `Servicio · Cliente [Profesional]`, con la marca interna `vlf=1`. También se reconocen los turnos viejos marcados con `adige=1`.
- Un turno cargado a mano con `[Nombre]` en el título ocupa solo a esa persona. Sin corchetes, ocupa a todo el equipo.
- Las consultas derivadas se guardan como eventos **Disponible** (no ocupan horario) con el título "Consulta para responder".
- El código de reserva tiene el formato `CB-XXXXXX` y sirve para cancelar desde el chat.

## Pendientes conocidos

- Responder directo los mensajes de Instagram (plan Premium) necesita la API de mensajes de Instagram de Meta. Todavía no está hecho: hoy el cliente llega por el link de la bio.
- Horarios distintos por profesional: hoy todo el equipo usa el horario del negocio.
- El pago de la seña no está integrado con Mercado Pago: Cita informa cómo pagarla.
- Las consultas derivadas llegan al Google Calendar y al panel, pero no le avisan al dueño por WhatsApp.
