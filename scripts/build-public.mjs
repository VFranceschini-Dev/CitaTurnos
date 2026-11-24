// Arma la carpeta public/ que Vercel publica: solo las páginas y los recursos públicos.
// El código del servidor (api/, lib/) no se expone como archivos descargables.
import { cpSync, mkdirSync, rmSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "public");
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
for (const f of ["index.html", "panel.html"]) cpSync(join(root, f), join(out, f));
if (existsSync(join(root, "assets"))) cpSync(join(root, "assets"), join(out, "assets"), { recursive: true, filter: (src) => !src.endsWith(".gitkeep") });
console.log("public/ lista");
