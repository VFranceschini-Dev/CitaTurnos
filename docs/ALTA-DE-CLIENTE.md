# Alta de un cliente nuevo

Lista para poner en marcha CitaBot en un negocio. Lleva entre 2 y 5 días hábiles, sobre todo por la aprobación de WhatsApp en Meta.

## 1. Antes de empezar (pedile al cliente)

- [ ] Nombre del negocio, dirección, Instagram, WhatsApp y logo (PNG o JPG).
- [ ] Horarios de atención, incluido el horario cortado si lo tiene.
- [ ] Equipo: nombre y especialidad de cada persona.
- [ ] Servicios: nombre, duración, precio y quién hace cada uno.
- [ ] Política de seña y de cancelación, y medios de pago.
- [ ] La cuenta de Google con la que maneja su agenda.
- [ ] Para recordatorios: un número para WhatsApp Business que **no** esté en uso en la app común.

## 2. Crear la instalación

### Opción A: Vercel (recomendada para empezar)

1. Subí esta carpeta a un repositorio privado de GitHub. Usá uno por cliente, o un mismo repositorio con un proyecto de Vercel por cliente.
2. En vercel.com: **Add New → Project** → importá el repositorio, con el nombre `citabot-<negocio>`.
3. En **Settings → Environment Variables**, cargá:
   - `CITABOT_PLAN`: `esencial`, `profesional` o `premium`.
   - `PANEL_PASSWORD`: una contraseña larga. Se la pasás al dueño por un canal privado.
   - `QWEN_API_KEY` (y `QWEN_MODEL` si no usás `qwen-plus`).
   - `GOOGLE_CALENDAR_ID` y `GOOGLE_SERVICE_ACCOUNT_JSON` (el contenido completo del archivo JSON de la cuenta de servicio).
   - Para recordatorios: `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID` y `CRON_SECRET`.
4. Opcional: conectá un dominio en **Settings → Domains** (por ejemplo `turnos.negocio.com.ar`).
5. **Redeploy**.
6. Límites contra abuso en Vercel: creá una base Upstash Redis gratis (o Vercel KV, desde Storage en el proyecto) y cargá `UPSTASH_REDIS_REST_URL` y `UPSTASH_REDIS_REST_TOKEN` (Vercel KV crea `KV_REST_API_URL` y `KV_REST_API_TOKEN` solo). Sin esto, cada instancia de Vercel cuenta por separado y los límites de reservas y de intentos de contraseña casi no frenan nada. Después hacé **Redeploy**.
7. Recordatorios en Vercel: configurá un cron externo (por ejemplo cron-job.org) que llame cada 10 minutos a `https://<dominio>/api/reminders` con el encabezado `Authorization: Bearer <CRON_SECRET>`.

### Opción B: servidor propio con Docker

1. Copiá la carpeta al servidor y creá el `.env` a partir de `.env.example`.
2. Guardá el JSON de la cuenta de servicio en `secrets/google-service-account.json`.
3. En Linux, dale permiso a la carpeta de datos:

   ```powershell
   sudo chown 1000:1000 data
   ```

4. Levantá el contenedor:

   ```powershell
   docker compose up -d --build
   ```

5. Poné delante un proxy con HTTPS (Caddy o Nginx) y agregá `TRUST_PROXY=1` en el `.env`.

## 3. Conectar Google Calendar

La cuenta de servicio de VLF se crea una sola vez y sirve para todos los clientes. Los pasos están en el README de `demo-turnos`, sección "Conectar el Google Calendar".

1. El dueño comparte el calendario del negocio con el mail de la cuenta de servicio, con permiso **Hacer cambios en los eventos**.
2. Copiá el **ID del calendario** en `GOOGLE_CALENDAR_ID`.
3. Probá la conexión. En Docker:

   ```powershell
   docker compose exec citabot node scripts/check.mjs calendar
   ```

## 4. WhatsApp (planes Profesional y Premium)

Seguí la sección "Recordatorios por WhatsApp" del README de `demo-turnos`. La plantilla `recordatorio_turno` tiene que estar aprobada por Meta antes de activar los recordatorios. Para probarla:

```powershell
docker compose exec citabot node scripts/check.mjs whatsapp 3621234567
```

## 4 bis. Mails al cliente con Gmail (opcional, cualquier plan)

Con esto, el cliente que deja su mail recibe la confirmación con una invitación de calendario (el turno queda en su Google Calendar, con sus avisos), un recordatorio antes del turno (planes Profesional y Premium) y un aviso si el turno se cancela.

1. Usá una cuenta de Gmail del negocio, por ejemplo `turnos.negocio@gmail.com`.
2. Activá la **verificación en 2 pasos** en myaccount.google.com → Seguridad.
3. Entrá a myaccount.google.com/apppasswords, creá una contraseña de aplicación llamada `CitaBot` y copiá las 16 letras.
4. Cargá `SMTP_USER` (el mail) y `SMTP_PASS` (las 16 letras, sin espacios) y hacé **Redeploy** o reiniciá el contenedor.
5. Probá:

```powershell
docker compose exec citabot node scripts/check.mjs email tu-mail@gmail.com
```

Gmail permite unos 500 mails por día. Los recordatorios por mail salen con el mismo cron (o el mismo ciclo en Docker) que los de WhatsApp.

## 5. Cargar los datos del negocio

1. Entrá a `/panel` con la contraseña.
2. En **Mi negocio**, cargá los datos, horarios, equipo, servicios y seña, y tocá **Guardar cambios**.
   - En Vercel aparece un texto para copiar: pegalo en la variable `NEGOCIO_JSON` y hacé **Redeploy**.
3. Tocá **Descargar copia** y guardá el archivo en la carpeta del cliente, como respaldo.

## 6. Prueba final con el cliente

- [ ] Abrí la página de turnos en el celular: nombre, logo y color correctos.
- [ ] Reservá un turno de prueba desde el chat y revisá que aparezca en Google Calendar y en el panel.
- [ ] Cargá un turno a mano en Google Calendar con `[Nombre]` y comprobá que Cita no ofrezca ese horario.
- [ ] Cancelá el turno de prueba desde el chat con el código.
- [ ] Pedí "hablar con una persona" y revisá que la consulta aparezca en el panel.
- [ ] Si tiene recordatorios: revisá que llegue el WhatsApp de prueba.

## 7. Entregar

- [ ] En el panel, **Compartir**: descargá el QR y pasale al dueño los textos para la bio de Instagram, la respuesta automática y WhatsApp Business.
- [ ] Explicale cómo cargar turnos a mano con `[Nombre]` en el título y `Tel: ...` en la descripción.
- [ ] Explicale que las consultas derivadas aparecen en su calendario y que las borre cuando las responda.
- [ ] Anotá en tu registro de clientes: plan, fecha de alta, dominio y vencimiento.
