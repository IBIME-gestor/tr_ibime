import { useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import Drawer from '../../components/Drawer';
import { CalendarCheck, Plus, Upload, RefreshCw, Pencil } from 'lucide-react';
import { Drivers, Units } from '../../firebase/services';
import {
  EventTrips, EventPassengers, EventLegs, LEG_LABEL, legId, joinName, parsePassengers, tally, markPassenger,
} from '../../firebase/eventTrips';
import { tsMs } from '../../utils/tripOrder';

/**
 * Evento · traslado de personal (solo admin)
 * Panel en vivo: por unidad/operador se ve el tramo de ida y el de vuelta (km, quién
 * abordó, quién no y a quién aún no se le pasa lista) y la lista completa del personal.
 * Todo es editable después de cargado.
 */

const todayStr = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
const fmtTime = (ts) => { const ms = tsMs(ts); return ms ? new Date(ms).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' }) : ''; };
const numOrNull = (v) => (v === '' || v == null || Number.isNaN(Number(v)) ? null : Number(v));
const MARK_LABEL = { si: 'Abordó', no: 'No abordó' };
const MARK_CLS = { si: 'bg-green-100 text-green-800', no: 'bg-red-100 text-red-800' };

function Pill({ s }) {
  return <span className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold ${MARK_CLS[s] || 'bg-amber-100 text-amber-800'}`}>{MARK_LABEL[s] || 'Sin lista'}</span>;
}

export default function EventoTrasladoAdmin() {
  const [events, setEvents] = useState([]);
  const [eventId, setEventId] = useState('');
  const [drivers, setDrivers] = useState([]);
  const [units, setUnits] = useState([]);
  const [people, setPeople] = useState([]);
  const [legs, setLegs] = useState([]);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [search, setSearch] = useState('');
  const [fOp, setFOp] = useState('');
  const [fSchool, setFSchool] = useState('');
  const [fState, setFState] = useState('');

  // Drawers
  const [evOpen, setEvOpen] = useState(false);
  const [evForm, setEvForm] = useState(null); // { id?, name, date, notes, operatorIds:[] }
  const [impOpen, setImpOpen] = useState(false);
  const [impText, setImpText] = useState('');
  const [impReplace, setImpReplace] = useState(false);
  const [paxForm, setPaxForm] = useState(null); // persona en edición (id vacío = nueva)
  const [legForm, setLegForm] = useState(null); // tramo en edición
  const [busy, setBusy] = useState(false);

  async function loadBase(selectId) {
    try {
      const [ev, d, u] = await Promise.all([EventTrips.list(), Drivers.list(), Units.list()]);
      setEvents(ev || []);
      setDrivers((d || []).filter((x) => x.role !== 'nanny'));
      setUnits(u || []);
      setEventId((cur) => selectId || cur || ev?.[0]?.id || '');
      setError('');
    } catch (e) {
      console.error(e);
      setError(e?.message || 'No se pudo cargar (¿están publicadas las reglas de Firestore?).');
    }
  }
  useEffect(() => { loadBase(); }, []);

  useEffect(() => {
    if (!eventId) { setPeople([]); setLegs([]); return undefined; }
    const u1 = EventPassengers.subscribeByEvent(eventId, setPeople, (e) => setError(e?.message || 'No se pudo leer el personal.'));
    const u2 = EventLegs.subscribeByEvent(eventId, setLegs, (e) => setError(e?.message || 'No se pudo leer el avance.'));
    return () => { u1(); u2(); };
  }, [eventId]);

  const event = events.find((e) => e.id === eventId);
  const legOf = (opId, kind) => legs.find((l) => l.id === legId(eventId, opId, kind));
  const opName = (id) => event?.operatorNames?.[id] || drivers.find((d) => d.id === id)?.name || id;
  const eventOps = event?.operatorIds || [];

  /** Personas que le corresponden a un operador (asignadas a él + las sin asignar). */
  const peopleFor = (opId) => people.filter((p) => !p.operatorId || p.operatorId === opId);

  /** Estado de una persona en ida/vuelta: la marca más reciente entre las unidades. */
  function stateOf(p, kind) {
    let best = null;
    legs.filter((l) => l.leg === kind).forEach((l) => {
      const m = l.marks?.[p.id];
      if (m && (!best || (m.at || 0) > (best.at || 0))) best = { ...m, unitName: l.unitName, operatorName: l.operatorName };
    });
    return best;
  }

  /* ---------- Evento ---------- */
  function openNewEvent() { setEvForm({ name: '', date: todayStr(), notes: '', operatorIds: [] }); setEvOpen(true); setError(''); }
  function openEditEvent() { setEvForm({ ...event, notes: event.notes || '', operatorIds: event.operatorIds || [] }); setEvOpen(true); setError(''); }
  async function saveEvent(e) {
    e.preventDefault();
    if (!evForm.name.trim() || !evForm.date) { setError('Indica el nombre y la fecha del evento.'); return; }
    setBusy(true); setError('');
    try {
      const operatorNames = Object.fromEntries(evForm.operatorIds.map((id) => [id, drivers.find((d) => d.id === id)?.name || '']));
      const data = { name: evForm.name.trim(), date: evForm.date, notes: evForm.notes.trim(), operatorIds: evForm.operatorIds, operatorNames };
      if (evForm.id) { await EventTrips.update(evForm.id, data); await loadBase(evForm.id); }
      else { const id = await EventTrips.create(data); await loadBase(id); }
      setEvOpen(false);
    } catch (err) { setError(err?.message || 'No se pudo guardar el evento.'); }
    setBusy(false);
  }
  async function deleteEvent() {
    if (!window.confirm('¿Eliminar este evento con todo su personal y pases de lista? No se puede deshacer.')) return;
    setBusy(true);
    try { await EventTrips.remove(eventId); setEventId(''); await loadBase(''); } catch (err) { setError(err?.message || 'No se pudo eliminar.'); }
    setBusy(false);
  }

  /* ---------- Importar ---------- */
  const parsed = useMemo(() => parsePassengers(impText), [impText]);
  async function readFile(file) {
    if (!file) return;
    try {
      const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false, defval: '' });
      setImpText(rows.map((r) => r.join('\t')).join('\n'));
    } catch (err) { setError(`No se pudo leer el archivo: ${err?.message || err}`); }
  }
  async function doImport() {
    if (!parsed.rows.length) { setError('No hay filas válidas para importar.'); return; }
    setBusy(true); setError('');
    try {
      if (impReplace) await EventPassengers.removeAll(eventId);
      const start = impReplace ? 0 : people.reduce((m, p) => Math.max(m, p.num || 0), 0);
      const rows = parsed.rows.map((r, i) => ({ ...r, num: impReplace ? r.num : start + i + 1 }));
      await EventPassengers.importMany(eventId, rows);
      setMsg(`Se cargaron ${rows.length} personas.`); setImpOpen(false); setImpText(''); setImpReplace(false);
    } catch (err) { setError(err?.message || 'No se pudo importar.'); }
    setBusy(false);
  }

  /* ---------- Persona ---------- */
  const emptyPax = () => ({ id: '', num: people.reduce((m, p) => Math.max(m, p.num || 0), 0) + 1, school: '', schoolShort: '', empId: '', firstName: '', lastName1: '', lastName2: '', phone: '', operatorId: '' });
  async function savePax(e) {
    e.preventDefault();
    const f = paxForm;
    if (!joinName(f.firstName, f.lastName1, f.lastName2)) { setError('Escribe al menos el nombre.'); return; }
    setBusy(true); setError('');
    try {
      const data = {
        num: Number(f.num) || 0, school: f.school.trim(), schoolShort: f.schoolShort.trim().toUpperCase(), empId: String(f.empId).trim(),
        firstName: f.firstName.trim(), lastName1: f.lastName1.trim(), lastName2: f.lastName2.trim(),
        phone: String(f.phone).replace(/[^\d+]/g, ''), operatorId: f.operatorId || '',
      };
      if (f.id) await EventPassengers.save(f.id, data); else await EventPassengers.add(eventId, data);
      // Correcciones manuales del pase de lista (solo al editar)
      if (f.id && f.marks) {
        await Promise.all(Object.entries(f.marks).map(([lid, val]) => {
          const l = legs.find((x) => x.id === lid);
          const prev = l?.marks?.[f.id]?.s || '';
          if (!l || prev === val) return null;
          return markPassenger(lid, f.id, val || null, 'Admin');
        }));
      }
      setPaxForm(null);
    } catch (err) { setError(err?.message || 'No se pudo guardar.'); }
    setBusy(false);
  }
  async function deletePax(p) {
    if (!window.confirm(`¿Quitar a ${p.fullName} del evento?`)) return;
    try { await EventPassengers.remove(p.id); } catch (err) { setError(err?.message || 'No se pudo eliminar.'); }
  }
  function editPax(p) {
    const marks = {};
    legs.forEach((l) => { marks[l.id] = l.marks?.[p.id]?.s || ''; });
    setPaxForm({ ...p, empId: p.empId ?? '', phone: p.phone ?? '', operatorId: p.operatorId || '', marks });
    setError('');
  }

  /* ---------- Tramo (unidad / km / estado) ---------- */
  function editLeg(opId, kind) {
    const l = legOf(opId, kind);
    setLegForm({
      opId, kind, exists: !!l, id: legId(eventId, opId, kind),
      unitId: l?.unitId || '', kmInicial: l?.kmInicial ?? '', kmFinal: l?.kmFinal ?? '', status: l?.status || 'en_curso',
    });
    setError('');
  }
  async function saveLeg(e) {
    e.preventDefault();
    const f = legForm;
    const ki = numOrNull(f.kmInicial); const kf = numOrNull(f.kmFinal);
    if (kf != null && ki != null && kf < ki) { setError('El km final no puede ser menor al inicial.'); return; }
    if (f.status === 'completado' && (ki == null || kf == null)) { setError('Para marcarlo terminado captura km inicial y final.'); return; }
    setBusy(true); setError('');
    try {
      const unitName = units.find((u) => u.id === f.unitId)?.plate || '';
      const data = { unitId: f.unitId, unitName, kmInicial: ki, kmFinal: kf, status: f.status };
      if (f.exists) await EventLegs.adminUpdate(f.id, data);
      else await EventLegs.adminCreate(eventId, f.opId, opName(f.opId), f.kind, data);
      if (f.status === 'completado' && f.unitId && kf != null) {
        const unit = units.find((u) => u.id === f.unitId);
        if (unit?.lastKm == null || unit.lastKm === '' || kf > Number(unit.lastKm)) await Units.update(f.unitId, { lastKm: kf });
      }
      setLegForm(null);
    } catch (err) { setError(err?.message || 'No se pudo guardar el tramo.'); }
    setBusy(false);
  }
  async function deleteLeg() {
    if (!window.confirm('¿Borrar este tramo con todo su pase de lista?')) return;
    try { await EventLegs.remove(legForm.id); setLegForm(null); } catch (err) { setError(err?.message || 'No se pudo borrar.'); }
  }

  /* ---------- Filtros de la tabla ---------- */
  const schoolsList = useMemo(() => [...new Set(people.map((p) => p.schoolShort || p.school).filter(Boolean))].sort(), [people]);
  const view = useMemo(() => {
    const q = search.trim().toLowerCase();
    return people.filter((p) => {
      if (fOp && (p.operatorId || '') !== (fOp === '_none' ? '' : fOp)) return false;
      if (fSchool && (p.schoolShort || p.school) !== fSchool) return false;
      if (fState) {
        const i = stateOf(p, 'ida')?.s || 'pend'; const v = stateOf(p, 'vuelta')?.s || 'pend';
        if (fState === 'ida_pend' && i !== 'pend') return false;
        if (fState === 'vuelta_pend' && v !== 'pend') return false;
        if (fState === 'ida_no' && i !== 'no') return false;
        if (fState === 'vuelta_no' && v !== 'no') return false;
      }
      if (q && !`${p.fullName} ${p.school} ${p.schoolShort} ${p.empId} ${p.phone}`.toLowerCase().includes(q)) return false;
      return true;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [people, legs, search, fOp, fSchool, fState]);

  const totalIda = people.reduce((n, p) => n + (stateOf(p, 'ida')?.s === 'si' ? 1 : 0), 0);
  const totalVuelta = people.reduce((n, p) => n + (stateOf(p, 'vuelta')?.s === 'si' ? 1 : 0), 0);
  const setEv = (k) => (e) => setEvForm({ ...evForm, [k]: e.target.value });
  const setPx = (k) => (e) => setPaxForm({ ...paxForm, [k]: e.target.value });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="admin-h1 mb-1 flex items-center gap-2"><CalendarCheck size={22} /> Evento · traslado de personal</h1>
          <p className="text-sm text-navy-400 max-w-3xl">Viaje de ida y de vuelta con pase de lista. Cada operador elige su unidad, captura km y marca quién abordó. Aquí ves el avance en vivo y puedes corregir cualquier dato.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-admin-ghost" onClick={() => loadBase()}><RefreshCw size={14} className="inline mr-1" />Actualizar</button>
          <button type="button" onClick={openNewEvent} className="btn-admin-primary"><Plus size={16} /> Nuevo evento</button>
        </div>
      </div>
      {error && <p className="rounded-lg border border-red-200 bg-red-50 text-red-800 text-sm px-3 py-2">{error}</p>}
      {msg && <p className="rounded-lg border border-green-200 bg-green-50 text-green-800 text-sm px-3 py-2" onClick={() => setMsg('')}>{msg}</p>}

      {events.length === 0 && <div className="admin-card text-sm text-navy-400 text-center py-8">Aún no hay eventos. Crea uno con «Nuevo evento».</div>}

      {event && (
        <>
          <div className="admin-card flex flex-wrap items-center gap-3 justify-between">
            <div className="flex flex-wrap items-center gap-2">
              <select className="admin-select max-w-[280px]" value={eventId} onChange={(e) => setEventId(e.target.value)}>
                {events.map((e) => <option key={e.id} value={e.id}>{e.name} · {e.date}</option>)}
              </select>
              <button type="button" className="link-action" onClick={openEditEvent}><Pencil size={13} className="inline mr-1" />Editar evento</button>
              <button type="button" className="link-danger" onClick={deleteEvent}>Eliminar</button>
            </div>
            <div className="text-sm text-navy-600">
              <b>{people.length}</b> personas · Ida: <b className="text-green-700">{totalIda}</b> abordaron · Vuelta: <b className="text-green-700">{totalVuelta}</b> abordaron
            </div>
          </div>

          {/* Panel por unidad */}
          <div>
            <h2 className="font-semibold text-navy-900 mb-2">Unidades y pase de lista</h2>
            {eventOps.length === 0 && <div className="admin-card text-sm text-navy-400">No hay operadores asignados. Usa «Editar evento» para elegirlos.</div>}
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
              {eventOps.map((opId) => (
                <div key={opId} className="admin-card space-y-2">
                  <p className="font-semibold text-navy-900">{opName(opId)}</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {['ida', 'vuelta'].map((kind) => {
                      const l = legOf(opId, kind);
                      const t = tally(l?.marks, peopleFor(opId));
                      const km = l?.kmFinal != null && l?.kmInicial != null ? Math.max(0, l.kmFinal - l.kmInicial) : null;
                      return (
                        <div key={kind} className="rounded-lg border border-navy-100 p-3 space-y-1.5">
                          <div className="flex items-center justify-between">
                            <span className="font-semibold text-sm">{LEG_LABEL[kind]}</span>
                            <span className={`text-[11px] font-semibold rounded-full px-2 py-0.5 ${!l ? 'bg-navy-50 text-navy-500' : l.status === 'completado' ? 'bg-green-100 text-green-800' : 'bg-blue-100 text-blue-800'}`}>
                              {!l ? 'Sin iniciar' : l.status === 'completado' ? 'Terminado' : 'En curso'}
                            </span>
                          </div>
                          <p className="text-xs text-navy-600">
                            Unidad: <b>{l?.unitName || '—'}</b>{l?.startedAt ? ` · salió ${fmtTime(l.startedAt)}` : ''}{l?.endedAt ? ` · llegó ${fmtTime(l.endedAt)}` : ''}
                            <br />Km: <b>{l?.kmInicial ?? '—'}</b> → <b>{l?.kmFinal ?? '—'}</b>{km != null ? ` (${km.toFixed(1)} km)` : ''}
                          </p>
                          <div className="grid grid-cols-3 gap-1 text-center text-[11px]">
                            <div className="rounded bg-green-50 text-green-800 py-1"><b className="text-base block leading-none">{t.si}</b>Abordaron</div>
                            <div className="rounded bg-red-50 text-red-800 py-1"><b className="text-base block leading-none">{t.no}</b>No abordaron</div>
                            <div className="rounded bg-amber-50 text-amber-800 py-1"><b className="text-base block leading-none">{t.pend}</b>Sin lista</div>
                          </div>
                          <button type="button" className="link-action text-xs" onClick={() => editLeg(opId, kind)}>{l ? 'Editar unidad / km' : 'Capturar manualmente'}</button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Personal */}
          <div className="admin-card space-y-3">
            <div className="flex flex-wrap items-center gap-2 justify-between">
              <h2 className="font-semibold text-navy-900">Personal ({view.length}{view.length !== people.length ? ` de ${people.length}` : ''})</h2>
              <div className="flex gap-2">
                <button type="button" className="btn-admin-ghost" onClick={() => { setImpOpen(true); setError(''); }}><Upload size={14} className="inline mr-1" />Cargar personal</button>
                <button type="button" className="btn-admin-ghost" onClick={() => { setPaxForm(emptyPax()); setError(''); }}><Plus size={14} className="inline mr-1" />Agregar persona</button>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input className="admin-input max-w-[220px]" placeholder="Buscar nombre, plantel, ID…" value={search} onChange={(e) => setSearch(e.target.value)} />
              <select className="admin-select max-w-[190px]" value={fSchool} onChange={(e) => setFSchool(e.target.value)}><option value="">Todos los planteles</option>{schoolsList.map((s) => <option key={s} value={s}>{s}</option>)}</select>
              <select className="admin-select max-w-[200px]" value={fOp} onChange={(e) => setFOp(e.target.value)}>
                <option value="">Todas las asignaciones</option><option value="_none">Sin operador fijo</option>
                {eventOps.map((id) => <option key={id} value={id}>{opName(id)}</option>)}
              </select>
              <select className="admin-select max-w-[210px]" value={fState} onChange={(e) => setFState(e.target.value)}>
                <option value="">Cualquier estado</option>
                <option value="ida_pend">Ida: sin pasar lista</option><option value="ida_no">Ida: no abordó</option>
                <option value="vuelta_pend">Vuelta: sin pasar lista</option><option value="vuelta_no">Vuelta: no abordó</option>
              </select>
            </div>
            <div className="overflow-x-auto">
              <table className="table-admin min-w-[900px]">
                <thead><tr><th>#</th><th>Nombre</th><th>Plantel</th><th>ID</th><th>Teléfono</th><th>Operador fijo</th><th>Ida</th><th>Vuelta</th><th /></tr></thead>
                <tbody>
                  {view.length === 0 && <tr><td colSpan={9} className="text-center text-navy-400 py-6">{people.length === 0 ? 'Aún no hay personal. Usa «Cargar personal» y pega los datos.' : 'Sin resultados con esos filtros.'}</td></tr>}
                  {view.map((p) => {
                    const i = stateOf(p, 'ida'); const v = stateOf(p, 'vuelta');
                    return (
                      <tr key={p.id}>
                        <td>{p.num}</td>
                        <td className="font-semibold whitespace-nowrap">{p.fullName}</td>
                        <td>{p.schoolShort || '—'}<br /><span className="text-[11px] text-navy-400">{p.school}</span></td>
                        <td>{p.empId || '—'}</td>
                        <td>{p.phone || '—'}</td>
                        <td>{p.operatorId ? opName(p.operatorId) : <span className="text-navy-300">—</span>}</td>
                        <td><Pill s={i?.s} />{i?.unitName ? <span className="block text-[11px] text-navy-400">{i.unitName}</span> : null}</td>
                        <td><Pill s={v?.s} />{v?.unitName ? <span className="block text-[11px] text-navy-400">{v.unitName}</span> : null}</td>
                        <td className="whitespace-nowrap">
                          <button type="button" className="link-action mr-2" onClick={() => editPax(p)}>Editar</button>
                          <button type="button" className="link-danger" onClick={() => deletePax(p)}>Quitar</button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* Evento */}
      <Drawer open={evOpen} onClose={() => setEvOpen(false)} title={evForm?.id ? 'Editar evento' : 'Nuevo evento'} size="lg">
        {evForm && (
          <form onSubmit={saveEvent} className="space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div><label className="admin-label">Nombre del evento</label><input className="admin-input" value={evForm.name} onChange={setEv('name')} required /></div>
              <div><label className="admin-label">Fecha</label><input type="date" className="admin-input" value={evForm.date} onChange={setEv('date')} required /></div>
              <div className="md:col-span-2"><label className="admin-label">Notas</label><textarea rows={2} className="admin-input" value={evForm.notes} onChange={setEv('notes')} /></div>
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="admin-label !mb-0">Operadores asignados ({evForm.operatorIds.length})</label>
                <div className="flex gap-3 text-xs">
                  <button type="button" className="link-action" onClick={() => setEvForm({ ...evForm, operatorIds: drivers.map((d) => d.id) })}>Todos</button>
                  <button type="button" className="link-action" onClick={() => setEvForm({ ...evForm, operatorIds: [] })}>Ninguno</button>
                </div>
              </div>
              <div className="rounded-lg border border-navy-100 max-h-72 overflow-y-auto divide-y divide-navy-100 bg-white">
                {drivers.map((d) => {
                  const on = evForm.operatorIds.includes(d.id);
                  return (
                    <label key={d.id} className={`flex items-center gap-2 px-3 py-2 text-sm cursor-pointer ${on ? 'bg-signal-light' : ''}`}>
                      <input type="checkbox" checked={on} onChange={() => setEvForm({ ...evForm, operatorIds: on ? evForm.operatorIds.filter((x) => x !== d.id) : [...evForm.operatorIds, d.id] })} />
                      {d.name}
                    </label>
                  );
                })}
              </div>
            </div>
            {error && <p className="text-sm text-stop">{error}</p>}
            <div className="drawer-actions">
              <button type="submit" className="btn-admin-primary" disabled={busy}>{busy ? 'Guardando…' : 'Guardar'}</button>
              <button type="button" className="btn-admin-ghost" onClick={() => setEvOpen(false)}>Cancelar</button>
            </div>
          </form>
        )}
      </Drawer>

      {/* Importar */}
      <Drawer open={impOpen} onClose={() => setImpOpen(false)} title="Cargar personal" size="xl">
        <div className="space-y-3">
          <p className="text-sm text-navy-500">Pega las filas desde Excel o Google Sheets, o sube un .xlsx/.csv. Columnas en este orden: <b>#, Plantel, Abreviatura, ID, Nombre(s), Apellido paterno, Apellido materno, Teléfono</b>. El nombre se junta y se pone en MAYÚSCULAS automáticamente.</p>
          <input type="file" accept=".xlsx,.xls,.csv,.txt" onChange={(e) => readFile(e.target.files?.[0])} className="text-sm" />
          <textarea rows={8} className="admin-input font-mono text-xs" placeholder={'1\tMontes Secundaria\tMONTES\t2441\tBeatriz Elena\tSolis\tEspinosa\t5516976845'} value={impText} onChange={(e) => setImpText(e.target.value)} />
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={impReplace} onChange={(e) => setImpReplace(e.target.checked)} /> Reemplazar el personal que ya está cargado ({people.length})</label>
          {impText.trim() && (
            <div className="text-sm">
              <p><b>{parsed.rows.length}</b> filas válidas{parsed.bad.length ? <span className="text-stop"> · {parsed.bad.length} con error (líneas {parsed.bad.slice(0, 10).join(', ')}{parsed.bad.length > 10 ? '…' : ''})</span> : null}</p>
              <div className="overflow-x-auto max-h-56 mt-2 border border-navy-100 rounded-lg">
                <table className="table-admin min-w-[600px]"><thead><tr><th>#</th><th>Nombre</th><th>Plantel</th><th>ID</th><th>Tel.</th></tr></thead>
                  <tbody>{parsed.rows.slice(0, 8).map((r, i) => <tr key={i}><td>{r.num}</td><td>{r.fullName}</td><td>{r.schoolShort}</td><td>{r.empId}</td><td>{r.phone}</td></tr>)}</tbody></table>
              </div>
              {parsed.rows.length > 8 && <p className="text-xs text-navy-400 mt-1">Mostrando 8 de {parsed.rows.length}.</p>}
            </div>
          )}
          {error && <p className="text-sm text-stop">{error}</p>}
          <div className="drawer-actions">
            <button type="button" className="btn-admin-primary" disabled={busy || !parsed.rows.length} onClick={doImport}>{busy ? 'Cargando…' : `Cargar ${parsed.rows.length || ''} personas`}</button>
            <button type="button" className="btn-admin-ghost" onClick={() => setImpOpen(false)}>Cancelar</button>
          </div>
        </div>
      </Drawer>

      {/* Persona */}
      <Drawer open={!!paxForm} onClose={() => setPaxForm(null)} title={paxForm?.id ? 'Editar persona' : 'Agregar persona'} size="lg">
        {paxForm && (
          <form onSubmit={savePax} className="space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div><label className="admin-label">Nombre(s)</label><input className="admin-input" value={paxForm.firstName} onChange={setPx('firstName')} required /></div>
              <div><label className="admin-label">Apellido paterno</label><input className="admin-input" value={paxForm.lastName1} onChange={setPx('lastName1')} /></div>
              <div><label className="admin-label">Apellido materno</label><input className="admin-input" value={paxForm.lastName2} onChange={setPx('lastName2')} /></div>
              <p className="md:col-span-3 text-xs text-navy-500">Se mostrará como: <b>{joinName(paxForm.firstName, paxForm.lastName1, paxForm.lastName2) || '—'}</b></p>
              <div><label className="admin-label">Plantel</label><input className="admin-input" value={paxForm.school} onChange={setPx('school')} /></div>
              <div><label className="admin-label">Abreviatura</label><input className="admin-input" value={paxForm.schoolShort} onChange={setPx('schoolShort')} /></div>
              <div><label className="admin-label">ID</label><input className="admin-input" value={paxForm.empId} onChange={setPx('empId')} /></div>
              <div><label className="admin-label">Teléfono</label><input className="admin-input" inputMode="tel" value={paxForm.phone} onChange={setPx('phone')} /></div>
              <div><label className="admin-label"># (orden)</label><input type="number" className="admin-input" value={paxForm.num} onChange={setPx('num')} /></div>
              <div>
                <label className="admin-label">Operador fijo (opcional)</label>
                <select className="admin-select" value={paxForm.operatorId} onChange={setPx('operatorId')}>
                  <option value="">Cualquiera / sin fijar</option>
                  {eventOps.map((id) => <option key={id} value={id}>{opName(id)}</option>)}
                </select>
              </div>
            </div>
            {paxForm.id && legs.length > 0 && (
              <div className="pt-3 border-t border-navy-100">
                <p className="text-xs text-navy-500 mb-2">Pase de lista (corrígelo solo si el operador se equivocó)</p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {legs.map((l) => (
                    <div key={l.id}>
                      <label className="admin-label">{LEG_LABEL[l.leg]} · {l.operatorName || opName(l.operatorId)} · {l.unitName || 'sin unidad'}</label>
                      <select className="admin-select" value={paxForm.marks?.[l.id] || ''} onChange={(e) => setPaxForm({ ...paxForm, marks: { ...paxForm.marks, [l.id]: e.target.value } })}>
                        <option value="">Sin pasar lista</option><option value="si">Abordó</option><option value="no">No abordó</option>
                      </select>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {error && <p className="text-sm text-stop">{error}</p>}
            <div className="drawer-actions">
              <button type="submit" className="btn-admin-primary" disabled={busy}>{busy ? 'Guardando…' : 'Guardar'}</button>
              <button type="button" className="btn-admin-ghost" onClick={() => setPaxForm(null)}>Cancelar</button>
            </div>
          </form>
        )}
      </Drawer>

      {/* Tramo */}
      <Drawer open={!!legForm} onClose={() => setLegForm(null)} title={legForm ? `${LEG_LABEL[legForm.kind]} · ${opName(legForm.opId)}` : ''} size="md">
        {legForm && (
          <form onSubmit={saveLeg} className="space-y-3">
            <div>
              <label className="admin-label">Unidad</label>
              <select className="admin-select" value={legForm.unitId} onChange={(e) => setLegForm({ ...legForm, unitId: e.target.value })}>
                <option value="">Sin unidad</option>
                {units.map((u) => <option key={u.id} value={u.id}>{u.plate}{u.model ? ` — ${u.model}` : ''}</option>)}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div><label className="admin-label">Km inicial</label><input type="number" className="admin-input" value={legForm.kmInicial} onChange={(e) => setLegForm({ ...legForm, kmInicial: e.target.value })} /></div>
              <div><label className="admin-label">Km final</label><input type="number" className="admin-input" value={legForm.kmFinal} onChange={(e) => setLegForm({ ...legForm, kmFinal: e.target.value })} /></div>
            </div>
            <div>
              <label className="admin-label">Estado</label>
              <select className="admin-select" value={legForm.status} onChange={(e) => setLegForm({ ...legForm, status: e.target.value })}>
                <option value="en_curso">En curso (el operador puede pasar lista)</option>
                <option value="completado">Terminado</option>
              </select>
            </div>
            {error && <p className="text-sm text-stop">{error}</p>}
            <div className="drawer-actions">
              <button type="submit" className="btn-admin-primary" disabled={busy}>{busy ? 'Guardando…' : 'Guardar'}</button>
              <button type="button" className="btn-admin-ghost" onClick={() => setLegForm(null)}>Cancelar</button>
              {legForm.exists && <button type="button" className="link-danger ml-auto" onClick={deleteLeg}>Borrar tramo</button>}
            </div>
          </form>
        )}
      </Drawer>
    </div>
  );
}
