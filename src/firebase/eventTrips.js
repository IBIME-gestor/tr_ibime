import {
  collection, doc, addDoc, setDoc, getDocs, updateDoc, deleteDoc, onSnapshot,
  query, where, writeBatch, serverTimestamp, deleteField,
} from 'firebase/firestore';
import { db } from './config';
import { checkUnitOdometer } from './specialTrips';

/**
 * Eventos con traslado de personal (ida y vuelta) con pase de lista.
 *
 * eventTrips/{id}
 *   name, date 'YYYY-MM-DD', notes, operatorIds: [staffId], operatorNames: { [staffId]: nombre }
 *
 * eventPassengers/{id}            (personal que se traslada)
 *   eventId, num, school, schoolShort, empId, firstName, lastName1, lastName2,
 *   fullName (MAYÚSCULAS), phone, operatorId ('' = cualquier unidad)
 *
 * eventLegs/{eventId}_{operatorId}_{ida|vuelta}   (un tramo por operador)
 *   eventId, operatorId, operatorName, leg, unitId, unitName,
 *   status: 'en_curso' | 'completado', kmInicial, kmFinal, startedAt, endedAt,
 *   marks: { [passengerId]: { s: 'si' | 'no', at: ms, by } }
 *     si = abordó · no = se pasó lista y no abordó · sin marca = aún sin pasar lista
 */

const EVENTS = 'eventTrips';
const PAX = 'eventPassengers';
const LEGS = 'eventLegs';

export const LEG_LABEL = { ida: 'Ida', vuelta: 'Vuelta' };
export const legId = (eventId, operatorId, leg) => `${eventId}_${operatorId}_${leg}`;

const withId = (snap) => snap.docs.map((d) => ({ id: d.id, ...d.data() }));
const clean = (obj) => {
  const out = {};
  Object.entries(obj).forEach(([k, v]) => { if (v !== undefined) out[k] = v; });
  return out;
};

/** NOMBRE(S) + APELLIDO PATERNO + APELLIDO MATERNO → una sola cadena en mayúsculas. */
export const joinName = (first, last1, last2) =>
  [first, last1, last2].map((s) => String(s ?? '').trim()).filter(Boolean).join(' ').replace(/\s+/g, ' ').toUpperCase();

/**
 * Convierte texto pegado desde Excel/Sheets (columnas separadas por tabulador, o
 * por coma / punto y coma / 2+ espacios) en personas.
 * Orden de columnas: # · Plantel · Abreviatura · ID · Nombre(s) · Ap. paterno · Ap. materno · Teléfono
 */
export function parsePassengers(text) {
  const rows = [];
  const bad = [];
  String(text || '').split(/\r?\n/).forEach((line, i) => {
    if (!line.trim()) return;
    let cols = line.split('\t');
    if (cols.length < 5) cols = line.split(/\s{2,}/);
    if (cols.length < 5) cols = line.split(/[;,]/);
    cols = cols.map((c) => c.trim());
    if (cols.length < 5) { bad.push(i + 1); return; }
    // Encabezado pegado por error: la primera columna no es número y la ID tampoco
    if (i === 0 && Number.isNaN(Number(cols[0])) && /plantel|nombre|id/i.test(line)) return;
    const [num, school, schoolShort, empId, firstName, lastName1 = '', lastName2 = '', ...rest] = cols;
    const fullName = joinName(firstName, lastName1, lastName2);
    if (!fullName) { bad.push(i + 1); return; }
    rows.push({
      num: Number(num) || rows.length + 1,
      school: school || '',
      schoolShort: (schoolShort || '').toUpperCase(),
      empId: empId || '',
      firstName, lastName1, lastName2,
      fullName,
      phone: (rest[0] || '').replace(/[^\d+]/g, ''),
      operatorId: '',
    });
  });
  return { rows, bad };
}

/* ---------------- Eventos ---------------- */
export const EventTrips = {
  async list() {
    return withId(await getDocs(collection(db, EVENTS))).sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  },
  async listByOperator(staffId) {
    const rows = withId(await getDocs(query(collection(db, EVENTS), where('operatorIds', 'array-contains', staffId))));
    return rows.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  },
  async create(data) {
    const ref = await addDoc(collection(db, EVENTS), { ...clean(data), createdAt: serverTimestamp() });
    return ref.id;
  },
  async update(id, data) {
    await updateDoc(doc(db, EVENTS, id), { ...clean(data), updatedAt: serverTimestamp() });
  },
  async remove(id) {
    const pax = await getDocs(query(collection(db, PAX), where('eventId', '==', id)));
    const legs = await getDocs(query(collection(db, LEGS), where('eventId', '==', id)));
    const refs = [...pax.docs, ...legs.docs, { ref: doc(db, EVENTS, id) }].map((d) => d.ref);
    for (let i = 0; i < refs.length; i += 400) {
      const b = writeBatch(db);
      refs.slice(i, i + 400).forEach((r) => b.delete(r));
      // eslint-disable-next-line no-await-in-loop
      await b.commit();
    }
  },
};

/* ---------------- Personal ---------------- */
export const EventPassengers = {
  async listByEvent(eventId) {
    return withId(await getDocs(query(collection(db, PAX), where('eventId', '==', eventId))))
      .sort((a, b) => (a.num || 0) - (b.num || 0));
  },
  subscribeByEvent(eventId, cb, onError) {
    return onSnapshot(
      query(collection(db, PAX), where('eventId', '==', eventId)),
      (snap) => cb(withId(snap).sort((a, b) => (a.num || 0) - (b.num || 0))),
      (e) => { console.error(e); if (onError) onError(e); },
    );
  },
  async importMany(eventId, rows) {
    for (let i = 0; i < rows.length; i += 400) {
      const b = writeBatch(db);
      rows.slice(i, i + 400).forEach((r) => {
        b.set(doc(collection(db, PAX)), { ...clean(r), eventId, createdAt: serverTimestamp() });
      });
      // eslint-disable-next-line no-await-in-loop
      await b.commit();
    }
  },
  async save(id, data) {
    const payload = { ...data };
    if ('firstName' in payload || 'lastName1' in payload || 'lastName2' in payload) {
      payload.fullName = joinName(payload.firstName, payload.lastName1, payload.lastName2);
    }
    await updateDoc(doc(db, PAX, id), { ...clean(payload), updatedAt: serverTimestamp() });
  },
  async add(eventId, data) {
    const fullName = joinName(data.firstName, data.lastName1, data.lastName2);
    await addDoc(collection(db, PAX), { ...clean(data), fullName, eventId, createdAt: serverTimestamp() });
  },
  async remove(id) {
    await deleteDoc(doc(db, PAX, id));
  },
  async removeAll(eventId) {
    const snap = await getDocs(query(collection(db, PAX), where('eventId', '==', eventId)));
    for (let i = 0; i < snap.docs.length; i += 400) {
      const b = writeBatch(db);
      snap.docs.slice(i, i + 400).forEach((d) => b.delete(d.ref));
      // eslint-disable-next-line no-await-in-loop
      await b.commit();
    }
  },
};

/* ---------------- Tramos (ida / vuelta por operador) ---------------- */
export const EventLegs = {
  subscribeByEvent(eventId, cb, onError) {
    return onSnapshot(
      query(collection(db, LEGS), where('eventId', '==', eventId)),
      (snap) => cb(withId(snap)),
      (e) => { console.error(e); if (onError) onError(e); },
    );
  },
  subscribeMine(eventId, operatorId, cb, onError) {
    return onSnapshot(
      query(collection(db, LEGS), where('eventId', '==', eventId), where('operatorId', '==', operatorId)),
      (snap) => cb(withId(snap)),
      (e) => { console.error(e); if (onError) onError(e); },
    );
  },
  /** Edición del admin (unidad, km, estado, marcas). */
  async adminUpdate(id, data) {
    await updateDoc(doc(db, LEGS, id), { ...clean(data), updatedAt: serverTimestamp() });
  },
  async adminCreate(eventId, operatorId, operatorName, leg, data) {
    await setDoc(doc(db, LEGS, legId(eventId, operatorId, leg)), {
      eventId, operatorId, operatorName, leg, marks: {}, ...clean(data), createdAt: serverTimestamp(),
    }, { merge: true });
  },
  async remove(id) {
    await deleteDoc(doc(db, LEGS, id));
  },
};

/** El operador inicia un tramo: elige unidad y captura el km inicial. */
export async function startLeg({ event, operatorId, operatorName, leg, unitId, kmInicial, ignoreKmAlert = false }) {
  if (!unitId) throw new Error('Elige la unidad que vas a usar.');
  if (kmInicial === '' || kmInicial == null || Number.isNaN(Number(kmInicial))) throw new Error('Se requiere el kilometraje inicial.');
  const { unit, kmAlert } = await checkUnitOdometer(unitId, kmInicial, ignoreKmAlert);
  await setDoc(doc(db, LEGS, legId(event.id, operatorId, leg)), {
    eventId: event.id, operatorId, operatorName, leg,
    unitId, unitName: unit?.plate || '',
    status: 'en_curso', kmInicial: Number(kmInicial), kmAlert: kmAlert || null,
    startedAt: serverTimestamp(), updatedAt: serverTimestamp(),
    marks: {},
  }, { merge: true });
}

/** Cierra el tramo con el km final y deja ese km como último de la unidad. */
export async function finishLeg(legDoc, kmFinal) {
  if (kmFinal === '' || kmFinal == null || Number.isNaN(Number(kmFinal))) throw new Error('Se requiere el kilometraje final.');
  if (Number(kmFinal) < Number(legDoc.kmInicial || 0)) throw new Error('El kilometraje final no puede ser menor al inicial.');
  await updateDoc(doc(db, LEGS, legDoc.id), {
    status: 'completado', kmFinal: Number(kmFinal), endedAt: serverTimestamp(), updatedAt: serverTimestamp(),
  });
  if (legDoc.unitId) {
    try {
      await updateDoc(doc(db, 'units', legDoc.unitId), {
        lastKm: Number(kmFinal), lastKmAt: serverTimestamp(), lastKmTripId: `event_${legDoc.id}`,
      });
    } catch (e) { console.error('No se pudo actualizar el último km de la unidad:', e); }
  }
}

/** Pase de lista: 'si' abordó, 'no' no abordó, null quita la marca (vuelve a «sin pasar lista»). */
export async function markPassenger(legDocId, passengerId, status, by = '') {
  const ref = doc(db, LEGS, legDocId);
  await updateDoc(ref, {
    [`marks.${passengerId}`]: status ? { s: status, at: Date.now(), by } : deleteField(),
    updatedAt: serverTimestamp(),
  });
}

/** Cuenta abordaron / no abordaron / sin lista para un conjunto de personas. */
export function tally(marks, passengers) {
  let si = 0; let no = 0;
  passengers.forEach((p) => {
    const s = marks?.[p.id]?.s;
    if (s === 'si') si += 1; else if (s === 'no') no += 1;
  });
  return { si, no, pend: passengers.length - si - no, total: passengers.length };
}
