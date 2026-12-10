import { useEffect, useState } from 'react';
import { Students } from '../firebase/services';
import { studentRefLine } from '../utils/studentRef';

/**
 * Línea de referencia bajo el nombre del alumno: «Campus · Nivel · Grado · Grupo».
 *
 * Usa primero los datos que ya trae el renglón (nivel, grado, campus…) y completa lo que
 * falte con el catálogo de alumnos (se busca por id o matrícula). El catálogo se carga una
 * sola vez y se comparte entre todas las listas de la pantalla.
 *
 * Props: student (objeto del renglón), studentId / matricula (si el objeto no los trae),
 * lookup=false para no consultar el catálogo (p. ej. portal del operador sin sesión).
 */
let indexPromise = null;
let indexValue = null;
const listeners = new Set();

function loadIndex() {
  if (indexValue || indexPromise) return;
  indexPromise = Students.refIndex()
    .then((idx) => { indexValue = idx; listeners.forEach((fn) => fn(idx)); })
    .catch(() => { indexPromise = null; })
    .finally(() => { setTimeout(() => { indexValue = null; indexPromise = null; }, 5 * 60 * 1000); });
}

export default function StudentRef({ student, studentId, matricula, lookup = true, className = 'block text-[11px] text-navy-400 truncate' }) {
  const [idx, setIdx] = useState(indexValue);
  useEffect(() => {
    if (!lookup) return undefined;
    listeners.add(setIdx);
    if (indexValue) setIdx(indexValue); else loadIndex();
    return () => listeners.delete(setIdx);
  }, [lookup]);

  const id = studentId || student?.studentId || student?.id;
  const mat = String(matricula || student?.matricula || '').trim();
  const fromIdx = (lookup && idx && ((id && idx.byId.get(id)) || (mat && idx.byMatricula.get(mat)))) || {};
  const own = student || {};
  const merged = {
    campus: own.campus || own.schoolName || own.plantel || fromIdx.campus,
    nivel: own.nivel || fromIdx.nivel,
    grado: own.grado || fromIdx.grado,
    grupoEsp: own.grupoEsp || own.grupo || fromIdx.grupoEsp || fromIdx.grupo,
  };
  const line = studentRefLine(merged);
  if (!line) return null;
  return <span className={className} title={line}>{line}</span>;
}
