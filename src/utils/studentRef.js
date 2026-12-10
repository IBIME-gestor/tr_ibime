/**
 * Referencia escolar de un alumno para mostrar bajo su nombre en listas y búsquedas:
 * «Campus · Nivel · Grado · Grupo X». Omite lo que no esté registrado.
 */
const t = (x) => String(x ?? '').trim();

export function studentRefLine(s) {
  if (!s) return '';
  const campus = t(s.campus || s.schoolName || s.plantel);
  const grupo = t(s.grupoEsp || s.grupo);
  return [campus, t(s.nivel), t(s.grado), grupo ? `Grupo ${grupo}` : ''].filter(Boolean).join(' · ');
}
