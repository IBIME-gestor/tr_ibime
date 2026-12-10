import { doc, onSnapshot, setDoc, updateDoc, deleteField } from 'firebase/firestore';
import { db } from './config';

/**
 * Lista de abordaje por plantel: quién ya llegó al punto de reunión del transporte.
 * boardingChecks/{fecha}_{plantel}_{morning|afternoon}
 *   checked: { [studentId]: { at: ms, by: 'Nombre de quien marcó' } }
 * Es compartida y en tiempo real: si dos supervisores abren el mismo plantel, ven las
 * marcas del otro al instante.
 */
const COL = 'boardingChecks';
export const boardingId = (date, schoolId, shift) => `${date}_${schoolId}_${shift}`;

export function subscribeBoarding(id, callback, onError) {
  return onSnapshot(
    doc(db, COL, id),
    (snap) => callback(snap.exists() ? snap.data().checked || {} : {}),
    (err) => { console.error('subscribeBoarding:', err); if (onError) onError(err); }
  );
}

export async function setBoarded({ id, date, schoolId, shift }, studentId, on, by = '') {
  const ref = doc(db, COL, id);
  if (on) {
    await setDoc(ref, { date, schoolId, shift, checked: { [studentId]: { at: Date.now(), by } } }, { merge: true });
    return;
  }
  try {
    await updateDoc(ref, { [`checked.${studentId}`]: deleteField() });
  } catch (err) {
    if (err?.code !== 'not-found') throw err; // sin documento no hay nada que desmarcar
  }
}

export async function clearBoarding({ id, date, schoolId, shift }) {
  await setDoc(doc(db, COL, id), { date, schoolId, shift, checked: {} });
}
