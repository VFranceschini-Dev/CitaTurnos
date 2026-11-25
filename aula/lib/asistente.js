// Asistente de planificación: arma el borrador de una clase a partir del tema, la duración
// y la metodología. Funciona sin IA (reglas y plantillas), así que no tiene costo por uso
// y responde al instante. El docente después edita lo que quiera.

export const METODOLOGIAS = {
  expositiva: {
    nombre: "Clase expositiva dialogada",
    reparto: [0.15, 0.65, 0.2],
    inicio: (t) => `Pregunta disparadora para recuperar saberes previos sobre ${t}. Anotar en el pizarrón las ideas del grupo.`,
    desarrollo: (t) => `Explicación de ${t} con ejemplos cercanos al grupo. Pausas cada 10 minutos para preguntas. Ejercitación guiada en parejas.`,
    cierre: (t) => `Síntesis entre todos: ¿qué aprendimos hoy sobre ${t}? Ticket de salida con una pregunta corta.`,
    evaluacion: "Ticket de salida y participación durante la ejercitación guiada.",
  },
  proyecto: {
    nombre: "Aprendizaje basado en proyectos",
    reparto: [0.1, 0.75, 0.15],
    inicio: (t) => `Presentación del desafío del proyecto vinculado a ${t}. Revisión de lo hecho en la clase anterior y metas del día.`,
    desarrollo: (t) => `Trabajo en equipos con roles (coordinación, registro, materiales, comunicación). Avance del producto sobre ${t}; el docente recorre los grupos y hace preguntas.`,
    cierre: () => "Cada equipo comparte en un minuto qué logró, qué le falta y qué necesita para la próxima clase.",
    evaluacion: "Rúbrica de proceso: colaboración, avance del producto y registro en la bitácora del equipo.",
  },
  invertida: {
    nombre: "Aula invertida",
    reparto: [0.15, 0.7, 0.15],
    inicio: (t) => `Chequeo rápido del material previo sobre ${t} (video o lectura): tres preguntas de opción múltiple.`,
    desarrollo: (t) => `Resolución de problemas y casos sobre ${t} en grupos pequeños. El docente acompaña a quienes tuvieron más dificultad en el chequeo.`,
    cierre: () => "Puesta en común de las soluciones y aclaración de los errores más frecuentes.",
    evaluacion: "Resultados del chequeo inicial y producción de los grupos.",
  },
  indagacion: {
    nombre: "Indagación / experimentación",
    reparto: [0.2, 0.6, 0.2],
    inicio: (t) => `Planteo de una pregunta problema sobre ${t}. Cada estudiante escribe su hipótesis.`,
    desarrollo: () => "Diseño y realización de la experiencia o búsqueda de información en grupos. Registro de observaciones y datos.",
    cierre: () => "Contraste de las hipótesis con los resultados. Conclusiones grupales y nuevas preguntas.",
    evaluacion: "Registro de la experiencia y calidad de las conclusiones.",
  },
  taller: {
    nombre: "Taller / práctica",
    reparto: [0.1, 0.75, 0.15],
    inicio: (t) => `Demostración breve de la técnica o procedimiento de ${t}.`,
    desarrollo: () => "Práctica individual o en parejas con consignas de dificultad creciente. Ayuda entre pares.",
    cierre: () => "Muestra de producciones y autoevaluación con una lista de cotejo.",
    evaluacion: "Lista de cotejo y producciones del taller.",
  },
};

const VERBOS = ["Identificar", "Explicar", "Aplicar", "Comparar", "Analizar", "Producir"];

/** Reparte los minutos en inicio / desarrollo / cierre, redondeando a 5 y sin perder minutos. */
export function repartir(total, proporciones) {
  const r = proporciones.map((p) => Math.max(5, Math.round((total * p) / 5) * 5));
  r[1] += total - r.reduce((a, b) => a + b, 0);
  return r;
}

export function borradorClase({ tema, etapa = "", duracion = 80, metodologia = "expositiva", nivel = "", recursosDisponibles = "" } = {}) {
  const t = String(tema || "").trim().slice(0, 200);
  if (!t) throw new Error("Escribí el tema de la clase");
  const min = Math.max(20, Math.min(480, Math.round(Number(duracion) || 80)));
  const m = METODOLOGIAS[metodologia] || METODOLOGIAS.expositiva;
  const [a, b, c] = repartir(min, m.reparto);
  const tl = t.charAt(0).toLowerCase() + t.slice(1);
  const nivelTxt = nivel ? ` (${nivel})` : "";
  const etapaBase = String(etapa || "").replace(/ \d+$/, "");
  const foco = ETAPAS[etapaBase] ? `Foco de esta clase (${etapaBase.toLowerCase()}): ${ETAPAS[etapaBase]} ` : "";
  const esEvaluacion = etapaBase === "Evaluación";
  return {
    titulo: t.charAt(0).toUpperCase() + t.slice(1) + (etapa ? `: ${String(etapa).toLowerCase()}` : ""),
    duracion: min,
    metodologia,
    objetivos: [VERBOS[0], VERBOS[2], VERBOS[1]].map((v, i) =>
      i === 0 ? `${v} los conceptos centrales de ${tl}.` : i === 1 ? `${v} lo aprendido sobre ${tl} en situaciones concretas.` : `${v} con palabras propias el proceso seguido.`).join("\n"),
    inicio: `[${a} min] ${m.inicio(tl)}`,
    desarrollo: `[${b} min] ${foco}${esEvaluacion ? `Resolución individual de la evaluación sobre ${tl}.` : m.desarrollo(tl)}`,
    cierre: `[${c} min] ${m.cierre(tl)}`,
    recursos: recursosDisponibles ? String(recursosDisponibles).slice(0, 500) : "Pizarrón, fotocopias o proyector según disponibilidad.",
    evaluacion: esEvaluacion ? "Evaluación sumativa con criterios explícitos (rúbrica o grilla) compartidos con el grupo antes de empezar." : m.evaluacion,
    notasDocente: `Borrador generado para ${m.nombre.toLowerCase()}${nivelTxt}. Ajustalo a tu grupo.`,
  };
}

/** Propuesta de secuencia: divide un tema grande en N clases con una progresión típica. */
export function secuencia({ tema, clases = 4 } = {}) {
  const t = String(tema || "").trim().slice(0, 200);
  if (!t) throw new Error("Escribí el tema de la unidad");
  const n = Math.max(2, Math.min(20, Math.round(Number(clases) || 4)));
  const medio = ["Conceptos centrales", "Práctica guiada", "Aplicación en casos", "Profundización", "Integración"];
  const etapas = ["Introducción y saberes previos"];
  const lugares = n - 1 - (n > 3 ? 1 : 0) - 1; // sin la primera, el repaso y la evaluación
  for (let i = 0; i < lugares; i++) {
    const vuelta = Math.floor(i / medio.length);
    etapas.push(medio[i % medio.length] + (vuelta ? ` ${vuelta + 1}` : ""));
  }
  if (n > 3) etapas.push("Repaso");
  etapas.push("Evaluación");
  return etapas.map((etapa, i) => ({ titulo: `${t}: ${etapa.toLowerCase()}`, tema: t, etapa, orden: i + 1 }));
}

/** Indicaciones extra según la etapa de la secuencia en la que está la clase. */
export const ETAPAS = {
  "Introducción y saberes previos": "Priorizar la exploración: indagar qué saben, generar preguntas y presentar el recorrido de la unidad.",
  "Conceptos centrales": "Presentar y definir los conceptos clave con ejemplos y contraejemplos.",
  "Práctica guiada": "Ejercitación con andamiaje: primero resolver juntos, después en parejas, luego solos.",
  "Aplicación en casos": "Usar lo aprendido en situaciones nuevas o problemas de la vida real.",
  Profundización: "Ampliar con casos más complejos y desafíos para quienes avanzan más rápido.",
  Integración: "Relacionar los contenidos de la unidad entre sí y con unidades anteriores.",
  Repaso: "Repasar con juegos o preguntas, detectar dudas y reforzar antes de evaluar.",
  Evaluación: "Instancia de evaluación: consigna clara, criterios compartidos con el grupo y tiempo para revisar.",
};
