import { useEffect, useMemo, useState } from 'react';
import { Check, X, Search, Phone, RotateCcw } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { Units } from '../../firebase/services';
import {
  EventTrips, EventPassengers, EventLegs, LEG_LABEL, legId, startLeg, finishLeg, markPassenger, tally,
} from '../../firebase/eventTrips';
import LoadingOverlay from '../../components/LoadingOverlay';

/**
 * Evento · vista del operador
 * Dos tramos independientes: IDA y VUELTA. En cada uno elige unidad, captura el km
 * inicial, pasa lista al personal (abordó / no abordó) y cierra con el km final.
 */

const inputCls = 'w-full rounded-xl border border-navy-100 px-3 py-2.5 text-base bg-white';
const fmtDate = (d) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long' }) : '');

function LegPanel({ event, leg, legDoc, units, people, profile, prevLeg }) {
  const [unitId, setUnitId] = useState('');
  const [km, setKm] = useState('');
  const [kmEnd, setKmEnd] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('all'); // all | pend

  // Para la vuelta, sugiere la misma unidad y su km final de la ida.
  useEffect(() => {
    if (!legDoc && prevLeg) {
      if (prevLeg.unitId) setUnitId(prevLeg.unitId);
      if (prevLeg.kmFinal != null) setKm(String(prevLeg.kmFinal));
    }
  }, [legDoc, prevLeg]);

  const marks = legDoc?.marks || {};
  const t = tally(marks, people);
  const live = legDoc?.status === 'en_curso';

  async function handleStart(e) {
    e.preventDefault();
    setBusy(true); setError('');
    let ignoreKmAlert = false;
    try {
      for (let i = 0; i < 2; i += 1) {
        try {
          // eslint-disable-next-line no-await-in-loop
          await startLeg({ event, operatorId: profile.staffId, operatorName: profile.name || '', leg, unitId, kmInicial: km, ignoreKmAlert });
          break;
        } catch (err) {
          if (err.code === 'KM_LOWER' && !ignoreKmAlert && window.confirm(`${err.message}\n\n¿Confirmas que el kilometraje es correcto?`)) {
            ignoreKmAlert = true;
          } else throw err;
        }
      }
    } catch (err) {
      setError(err?.message || 'No se pudo iniciar el tramo.');
    }
    setBusy(false);
  }

  async function handleFinish(e) {
    e.preventDefault();
    if (t.pend > 0 && !window.confirm(`Aún hay ${t.pend} persona(s) sin pasar lista. ¿Terminar de todos modos?`)) return;
    setBusy(true); setError('');
    try { await finishLeg(legDoc, kmEnd); } catch (err) { setError(err?.message || 'No se pudo cerrar.'); }
    setBusy(false);
  }

  async function mark(p, status) {
    const current = marks[p.id]?.s;
    try { await markPassenger(legDoc.id, p.id, current === status ? null : status, profile.name || ''); }
    catch (err) { setError(err?.message || 'No se pudo guardar la marca.'); }
  }

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return people.filter((p) => {
      if (filter === 'pend' && marks[p.id]?.s) return false;
      if (!s) return true;
      return `${p.fullName} ${p.school} ${p.schoolShort} ${p.empId}`.toLowerCase().includes(s);
    });
  }, [people, q, filter, marks]);

  if (!legDoc) {
    return (
      <form onSubmit={handleStart} className="card space-y-2">
        <p className="text-sm font-semibold text-navy-900">Iniciar {LEG_LABEL[leg].toLowerCase()}</p>
        <select value={unitId} onChange={(e) => setUnitId(e.target.value)} className={inputCls} required>
          <option value="">¿Qué unidad vas a usar?</option>
          {units.map((u) => <option key={u.id} value={u.id}>{u.plate}{u.model ? ` — ${u.model}` : ''}{u.capacity ? ` (${u.capacity} lugares)` : ''}</option>)}
        </select>
        <input value={km} onChange={(e) => setKm(e.target.value)} type="number" inputMode="decimal" placeholder="Kilometraje inicial" className={inputCls} required />
        {error && <p className="text-stop text-sm">{error}</p>}
        <button type="submit" className="btn-go w-full" disabled={busy}>{busy ? 'Iniciando…' : `Iniciar ${LEG_LABEL[leg].toLowerCase()} y pasar lista`}</button>
      </form>
    );
  }

  return (
    <div className="space-y-3">
      <div className="card text-sm space-y-1">
        <p><b>Unidad {legDoc.unitName || '—'}</b> · km inicial {legDoc.kmInicial}{legDoc.kmFinal != null ? ` · km final ${legDoc.kmFinal} (${Math.max(0, legDoc.kmFinal - legDoc.kmInicial)} km)` : ''}</p>
        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-lg bg-green-50 text-green-800 py-1.5"><div className="text-lg font-bold leading-none">{t.si}</div><div className="text-[11px]">Abordaron</div></div>
          <div className="rounded-lg bg-red-50 text-red-800 py-1.5"><div className="text-lg font-bold leading-none">{t.no}</div><div className="text-[11px]">No abordaron</div></div>
          <div className="rounded-lg bg-amber-50 text-amber-800 py-1.5"><div className="text-lg font-bold leading-none">{t.pend}</div><div className="text-[11px]">Sin lista</div></div>
        </div>
      </div>

      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-navy-300" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar nombre, plantel…" className={`${inputCls} !pl-9 !py-2`} />
        </div>
        <button type="button" onClick={() => setFilter(filter === 'all' ? 'pend' : 'all')}
          className={`px-3 rounded-xl border text-sm font-semibold ${filter === 'pend' ? 'bg-navy-900 text-white border-navy-900' : 'bg-white border-navy-100 text-navy-700'}`}>
          {filter === 'pend' ? 'Faltan' : 'Todos'}
        </button>
      </div>

      {error && <p className="text-stop text-sm">{error}</p>}

      <div className="space-y-2">
        {shown.length === 0 && <div className="card text-sm text-navy-400 text-center">{people.length === 0 ? 'No hay personal cargado para este evento.' : 'Sin resultados.'}</div>}
        {shown.map((p) => {
          const s = marks[p.id]?.s;
          return (
            <div key={p.id} className={`rounded-xl border px-3 py-2.5 bg-white ${s === 'si' ? 'border-green-300 bg-green-50/50' : s === 'no' ? 'border-red-300 bg-red-50/50' : 'border-navy-100'}`}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold text-sm text-navy-900 leading-tight">{p.fullName}</p>
                  <p className="text-[11px] text-navy-400">{p.schoolShort || p.school}{p.empId ? ` · ID ${p.empId}` : ''}</p>
                </div>
                {p.phone && <a href={`tel:${p.phone}`} className="shrink-0 text-navy-400 p-1" aria-label={`Llamar a ${p.fullName}`}><Phone size={16} /></a>}
              </div>
              {live ? (
                <div className="grid grid-cols-2 gap-2 mt-2">
                  <button type="button" onClick={() => mark(p, 'si')}
                    className={`flex items-center justify-center gap-1 rounded-lg py-2 text-sm font-bold border ${s === 'si' ? 'bg-green-600 text-white border-green-600' : 'bg-white text-green-700 border-green-200'}`}>
                    <Check size={16} /> Abordó
                  </button>
                  <button type="button" onClick={() => mark(p, 'no')}
                    className={`flex items-center justify-center gap-1 rounded-lg py-2 text-sm font-bold border ${s === 'no' ? 'bg-red-600 text-white border-red-600' : 'bg-white text-red-700 border-red-200'}`}>
                    <X size={16} /> No abordó
                  </button>
                </div>
              ) : (
                <p className={`mt-1 text-xs font-semibold ${s === 'si' ? 'text-green-700' : s === 'no' ? 'text-red-700' : 'text-amber-700'}`}>
                  {s === 'si' ? 'Abordó' : s === 'no' ? 'No abordó' : 'Sin pasar lista'}
                </p>
              )}
            </div>
          );
        })}
      </div>

      {live && (
        <form onSubmit={handleFinish} className="card space-y-2 sticky bottom-2 shadow-panel">
          <input value={kmEnd} onChange={(e) => setKmEnd(e.target.value)} type="number" inputMode="decimal" placeholder="Kilometraje final" className={inputCls} required />
          <button type="submit" className="btn-go w-full" disabled={busy}>{busy ? 'Cerrando…' : `Terminar ${LEG_LABEL[leg].toLowerCase()}`}</button>
        </form>
      )}
      {!live && <p className="text-xs text-center text-navy-400 flex items-center justify-center gap-1"><RotateCcw size={12} /> Tramo cerrado. Si hay un error, avisa al administrador para corregirlo.</p>}
    </div>
  );
}

export default function DriverEventoTraslado() {
  const { profile } = useAuth();
  const [events, setEvents] = useState([]);
  const [eventId, setEventId] = useState('');
  const [units, setUnits] = useState([]);
  const [people, setPeople] = useState([]);
  const [legs, setLegs] = useState([]);
  const [leg, setLeg] = useState('ida');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let off = false;
    (async () => {
      if (!profile?.staffId) { setLoading(false); return; }
      try {
        const [ev, u] = await Promise.all([EventTrips.listByOperator(profile.staffId), Units.list()]);
        if (off) return;
        setEvents(ev || []); setUnits(u || []);
        if (ev?.length) setEventId(ev[0].id);
      } catch (e) { console.error(e); setError(e?.message || 'No se pudieron cargar tus eventos.'); }
      setLoading(false);
    })();
    return () => { off = true; };
  }, [profile?.staffId]);

  useEffect(() => {
    if (!eventId || !profile?.staffId) return undefined;
    const u1 = EventPassengers.subscribeByEvent(eventId, setPeople, (e) => setError(e?.message || 'No se pudo leer la lista.'));
    const u2 = EventLegs.subscribeMine(eventId, profile.staffId, setLegs, (e) => setError(e?.message || 'No se pudo leer el avance.'));
    return () => { u1(); u2(); };
  }, [eventId, profile?.staffId]);

  const event = events.find((e) => e.id === eventId);
  // Mi lista: lo asignado a mí + lo que el administrador dejó sin asignar a una unidad.
  const mine = useMemo(() => people.filter((p) => !p.operatorId || p.operatorId === profile?.staffId), [people, profile?.staffId]);
  const legByKind = (k) => legs.find((l) => l.id === legId(eventId, profile?.staffId, k));

  if (loading) return <LoadingOverlay show label="Cargando evento…" />;
  if (profile?.role !== 'driver') return <div className="card text-center text-sm text-navy-500">El traslado del evento lo registra el operador asignado.</div>;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-display font-bold text-lg text-navy-900">Evento · traslado de personal</h1>
        {event && <p className="text-xs text-navy-400 capitalize">{event.name} · {fmtDate(event.date)}</p>}
      </div>
      {error && <p className="text-stop text-sm">{error}</p>}
      {events.length === 0 && <div className="card text-sm text-navy-400 text-center">No tienes un evento asignado.</div>}
      {events.length > 1 && (
        <select className={inputCls} value={eventId} onChange={(e) => setEventId(e.target.value)}>
          {events.map((e) => <option key={e.id} value={e.id}>{e.name} · {e.date}</option>)}
        </select>
      )}
      {event && (
        <>
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-navy-50 p-1">
            {['ida', 'vuelta'].map((k) => {
              const l = legByKind(k);
              return (
                <button key={k} type="button" onClick={() => setLeg(k)}
                  className={`rounded-lg py-2 text-sm font-bold ${leg === k ? 'bg-navy-900 text-white shadow' : 'text-navy-600'}`}>
                  {LEG_LABEL[k]}
                  <span className="block text-[10px] font-medium opacity-80">
                    {!l ? 'Sin iniciar' : l.status === 'completado' ? 'Terminado' : 'En curso'}
                  </span>
                </button>
              );
            })}
          </div>
          <LegPanel key={`${eventId}_${leg}`} event={event} leg={leg} legDoc={legByKind(leg)} units={units} people={mine}
            profile={profile} prevLeg={leg === 'vuelta' ? legByKind('ida') : null} />
        </>
      )}
    </div>
  );
}
