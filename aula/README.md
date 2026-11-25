# AulaPlan · planificación docente

AulaPlan es un producto de **</>vlf_ Soluciones IT** para que los docentes organicen sus clases y planes de lección, y para que la escuela vea el avance de todos los cursos en un solo lugar.

## El problema que resuelve

Un docente planifica en marzo, pero el año real tiene feriados, actos, paros y jornadas. A mitad de año ya no sabe qué clase toca cada día ni si va a llegar con el programa. AulaPlan resuelve eso:

- **La planificación se ubica sola en el calendario.** Cargás el horario del curso y las clases en orden; AulaPlan asigna cada clase a un encuentro real (fecha y hora), salteando feriados.
- **Replanificación automática.** Si se suspende un día (de un curso o de toda la escuela), todas las clases siguientes se corren al próximo encuentro libre. No hay que rehacer nada.
- **Alerta temprana.** Compara los encuentros que quedan hasta fin de ciclo con los que necesita lo planificado y avisa: "vas bien, te sobran 4", "margen justo" o "te faltan 6 encuentros". También estima la fecha de cierre de cada unidad.
- **Asistente de planificación (sin IA, sin costo por uso).** Arma la secuencia de una unidad (introducción → conceptos → práctica → aplicación → repaso → evaluación) y el borrador de cada clase (objetivos, inicio/desarrollo/cierre con minutos, recursos, evaluación) según la metodología: expositiva dialogada, proyectos, aula invertida, indagación o taller.
- **Banco de clases de la escuela.** Los docentes comparten clases que funcionaron y las demás las traen a sus cursos.
- **Reutilizar.** Duplicar la planificación completa de 3° A para 3° B en un clic.
- **Registro de lo que pasó.** "Marcar dictada" guarda la fecha real y notas (qué quedó pendiente).
- **Vista para directivos.** Avance de cada docente y curso, calendario escolar, días sin clase para toda la escuela.
- **Exportar** cada curso a Google Calendar / Outlook (.ics) e **imprimir** el plan de clase o la semana.

## Pantallas

| Pantalla | Qué tiene |
|---|---|
| **Hoy** | Clases del día con objetivos y qué llevar, botón "Marcar dictada", próximas clases y alertas. |
| **Semana** | Grilla de lunes a viernes (o sábado) con todos los cursos. Se imprime. |
| **Mis cursos** | Avance y margen de cada curso. Dentro: unidades, clases con su fecha, suspender un día, duplicar, exportar. |
| **Clase** | Plan de lección completo, asistente, guardado automático, imprimir, guardar en el banco. |
| **Banco de clases** | Clases compartidas por la escuela, con búsqueda y filtro por materia. |
| **Escuela** | (Directivo) código para sumar docentes, ciclo lectivo, feriados, días sin clase y avance del equipo. |

## Roles

- **Directivo/a:** crea la escuela al registrarse y recibe un **código** para invitar docentes. Ve (sin poder modificar) todos los cursos, maneja el calendario escolar y los días sin clase generales.
- **Docente:** se registra con el código. Crea y edita solo sus cursos; puede suspender días de sus propios cursos.

Cada escuela ve solo sus datos.

## Probar en tu computadora

Necesitás Node.js 18 o más nuevo. No hay dependencias que instalar.

```bash
cd aula
npm run dev
```

Abrí http://localhost:3100, tocá **Crear cuenta → Registrar mi escuela**.

Pruebas automáticas (motor de calendario, asistente, API, permisos y seguridad):

```bash
npm test
```

## Instalar en un servidor (Docker)

```bash
cd aula
docker compose up -d --build
```

Los datos quedan en `aula/data/aulaplan.json` (montado como volumen). Para respaldar, copiá ese archivo. Detrás de HTTPS, poné `COOKIE_SECURE=1`.

| Variable | Para qué |
|---|---|
| `PORT` | Puerto (por defecto 3100). |
| `AULA_DATA` | Archivo de datos (por defecto `data/aulaplan.json`). |
| `TZ` | Huso horario para saber qué día es "hoy" (por defecto Argentina). |
| `COOKIE_SECURE` | `1` para que la sesión solo viaje por HTTPS. |

## Cómo está hecho

| Archivo | Para qué sirve |
|---|---|
| `server.mjs` | Servidor HTTP sin dependencias: archivos de `web/`, API, cookies, protección CSRF y límite de intentos de login. |
| `lib/calendario.js` | El corazón: encuentros según horario y feriados, proyección de clases, replanificación, alertas y exportación .ics. Código puro, fácil de probar. |
| `lib/asistente.js` | Metodologías, reparto de minutos, borradores de clase y secuencias. |
| `lib/api.js` | Rutas de la API, validación y permisos por rol y escuela. |
| `lib/auth.js` | Contraseñas con scrypt y sesiones (en la base se guarda solo el hash del token). |
| `lib/store.js` | Almacenamiento con escritura atómica y cambios en serie. |
| `web/` | Interfaz (HTML, CSS y JS sin frameworks). Funciona en celular, tiene modo oscuro y se imprime. |
| `test/` | Pruebas con `node --test`. |

## Cómo escala

- **Multi-escuela desde el día uno:** todo está separado por `escuelaId` y los permisos se chequean en el servidor.
- **Almacenamiento intercambiable:** la app solo usa `store.get()` y `store.update()`. Para muchas escuelas, se reemplaza `lib/store.js` por una versión con PostgreSQL (una tabla por colección) sin tocar el resto.
- **El cálculo es barato:** la proyección de un curso recorre como mucho un ciclo lectivo; se calcula al vuelo y no hace falta guardarla.

## Próximos pasos sugeridos

- Borradores con IA (opcional, por plan) partiendo del diseño curricular de cada jurisdicción.
- Asistencia y calificaciones por estudiante vinculadas a cada clase.
- Comentarios del directivo sobre las planificaciones (devoluciones).
- Recordatorio por WhatsApp o mail la noche anterior con la clase y qué llevar (se puede reutilizar `lib/whatsapp.js` de CitaBot).
- Base PostgreSQL para instalaciones grandes.
