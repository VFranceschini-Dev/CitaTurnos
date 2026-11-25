// Almacenamiento de AulaPlan.
// Hoy guarda todo en un archivo JSON (data/aulaplan.json) con escritura atómica: alcanza para
// una escuela o un grupo de escuelas chicas. Toda la app usa solo `get()` y `update()`, así que
// para escalar se puede cambiar este archivo por uno que use PostgreSQL sin tocar el resto.
import { readFileSync, existsSync, mkdirSync } from "node:fs";
import { writeFile, rename } from "node:fs/promises";
import { dirname } from "node:path";
import { randomBytes } from "node:crypto";

const COLECCIONES = ["escuelas", "usuarios", "sesiones", "cursos", "unidades", "clases", "suspensiones", "plantillas"];

export const nuevoId = (prefijo) => prefijo + "_" + randomBytes(9).toString("base64url");

function vacio() {
  const s = { version: 1 };
  for (const c of COLECCIONES) s[c] = [];
  return s;
}

export function crearStore(archivo) {
  let estado = vacio();
  if (archivo && existsSync(archivo)) {
    const leido = JSON.parse(readFileSync(archivo, "utf8"));
    estado = { ...vacio(), ...leido };
  }
  let cola = Promise.resolve();

  async function guardar() {
    if (!archivo) return;
    mkdirSync(dirname(archivo), { recursive: true });
    const tmp = archivo + "." + process.pid + ".tmp";
    await writeFile(tmp, JSON.stringify(estado));
    await rename(tmp, archivo); // atómico: nunca queda un archivo a medio escribir
  }

  return {
    /** Lectura del estado actual (no modificar el objeto devuelto). */
    get: () => estado,
    /**
     * Cambio en serie: las modificaciones se aplican de a una, en orden, y se guardan en disco.
     * Si `fn` tira un error, no se guarda nada (se trabaja sobre una copia).
     */
    update(fn) {
      const run = cola.then(async () => {
        const copia = structuredClone(estado);
        const r = await fn(copia);
        estado = copia;
        await guardar();
        return r;
      });
      cola = run.catch(() => {});
      return run;
    },
  };
}
