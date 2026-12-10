import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Circle, Download, RefreshCw, Search, Sun, Sunset, RotateCcw, Users } from 'lucide-react';
import * as XLSX from 'xlsx';
import { Routes, Schools } from '../../firebase/services';
import { useAuth } from '../../context/AuthContext';
import { todayString } from '../../firebase/trips';
import { getCalendarDay } from '../../firebase/schoolCalendar';
import { listCoveragesByDate } from '../../firebase/coverages';
import { boardingId, subscribeBoarding, setBoarded, clearBoarding } from '../../firebase/boardingChecks';
import { loadShiftRosters, applyExcluded, runPool } from '../../utils/rosterView';

/**
 * Lista de abordaje por plantel
 * Para quien espera a los alumnos en el punto de reunión del transporte (supervisores,
 * personal del plantel): ve a quién le toca ir ese día y ese turno, y va marcando a los que
 * llegan. Las marcas son compartidas y en tiempo real.
 *
 * La lista sale con la MISMA lógica que la del operador (lista del periodo, servicio del
 * alumno, calendario escolar y los «no irá» de las coberturas), reunida de todas las rutas;
 * un alumno aparece en el plantel al que pertenece aunque viaje en la ruta de otro plantel.
 */

const collator = new Intl.Collator('es', { sensitivity: 'base', numeric: true });
const cmp = (a, b) => collator.compare(String(a || ''), String(b || ''));
const t = (x) => String(x ?? '').trim();
const groupOf = (s) => t(s.grupoEsp || s.grupo);
const hhmm = (ms) => new Date(ms).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' });

const SORTS = {
  az: { label: 'Nombre A → Z', fn: (a, b) => cmp(a.name, b.name) },
  za: { label: 'Nombre Z → A', fn: (a, b) => cmp(b.name, a.name) },
  grade: { label: 'Nivel, grado y grupo', fn: (a, b) => cmp(a.nivel, b.nivel) || cmp(a.grado, b.grado) || cmp(groupOf(a), groupOf(b)) || cmp(a.name, b.name) },
  route: { label: 'Ruta y nombre', fn: (a, b) => cmp(a.routeNames[0], b.routeNames[0]) || cmp(a.name, b.name) },
};
const GROUPS = {
  none: 'Sin agrupar',
  nivel: 'Por nivel',
  grupo: 'Por nivel y grupo',
  ruta: 'Por ruta',
};

// Los rosters de un día se guardan unos minutos para cambiar de plantel o de turno sin volver a leer.
const rosterCache = new Map(); // date -> { at, data }
const CACHE_MS = 5 * 60 * 1000;

async function loadDay(date, routes, onProgress) {
  const [calendarDay, coverages] = await Promise.all([getCalendarDay(date), listCoveragesByDate(date)]);
  const perRoute = [];
  let done = 0;
  await runPool(routes, 4, async (route) => {
    try {
      const x = await loadShiftRosters(route, date, { calendarDay, coverages });
      perRoute.push({
        route,
        morning: applyExcluded(x.ida, x.excluded.morning),
        afternoon: applyExcluded(x.vuelta, x.excluded.afternoon),
      });
    } catch (e) {
      console.error('ListaAbordaje:', route?.name, e);
      perRoute.push({ route, morning: [], afternoon: [], failed: true });
    }
    done += 1;
    onProgress(done);
  });
  return { calendarDay, perRoute };
}

export default function ListaAbordaje() {
  const { profile, user } = useAuth();
  const by = profile?.name || user?.email || '';

  const [schools, setSchools] = useState([]);
  const [routes, setRoutes] = useState([]);
  const [schoolId, setSchoolId] = useState('');
  const [date, setDate] = useState(todayString());
  const [shift, setShift] = useState(new Date().getHours() < 12 ? 'morning' : 'afternoon');

  const [day, setDay] = useState(null); // { calendarDay, perRoute }
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const [checked, setChecked] = useState({});
  const [busyId, setBusyId] = useState('');
  const [notice, setNotice] = useState('');

  const [nivel, setNivel] = useState('');
  const [grado, setGrado] = useState('');
  const [grupo, setGrupo] = useState('');
  const [status, setStatus] = useState('all'); // all | pending | arrived
  const [q, setQ] = useState('');
  const [sort, setSort] = useState('az');
  const [groupBy, setGroupBy] = useState('none');

  // Catálogos
  useEffect(() => {
    let off = false;
    Promise.all([Schools.list(), Routes.list()])
      .then(([s, r]) => {
        if (off) return;
        setSchools([...s].sort((a, b) => cmp(a.name, b.name)));
        setRoutes(r);
        try {
          const saved = window.localStorage.getItem('rs_abordaje_school');
          if (saved && s.some((x) => x.id === saved)) setSchoolId(saved);
        } catch { /* sin almacenamiento */ }
      })
      .catch((e) => { console.error(e); if (!off) setError('No se pudieron cargar los planteles y rutas.'); });
    return () => { off = true; };
  }, []);

  const loadSeq = useRef(0);
  const load = useCallback(async (force = false) => {
    if (!routes.length) return;
    const seq = ++loadSeq.current;
    const hit = rosterCache.get(date);
    if (!force && hit && Date.now() - hit.at < CACHE_MS) { setDay(hit.data); return; }
    setLoading(true); setError(''); setProgress({ done: 0, total: routes.length });
    try {
      const data = await loadDay(date, routes, (done) => { if (seq === loadSeq.current) setProgress({ done, total: routes.length }); });
      if (seq !== loadSeq.current) return;
      rosterCache.set(date, { at: Date.now(), data });
      setDay(data);
      if (data.perRoute.some((x) => x.failed)) setError('Algunas rutas no se pudieron consultar; la lista puede estar incompleta. Usa «Actualizar».');
    } catch (e) {
      console.error(e);
      if (seq === loadSeq.current) setError(e?.message || 'No se pudo cargar la lista.');
    }
    if (seq === loadSeq.current) setLoading(false);
  }, [date, routes]);

  useEffect(() => { setDay(null); load(false); }, [load]);

  // Marcas de llegada en tiempo real (solo cuando hay plantel elegido).
  const checkId = schoolId ? boardingId(date, schoolId, shift) : '';
  useEffect(() => {
    setChecked({});
    if (!checkId) return undefined;
    return subscribeBoarding(checkId, setChecked, () => setError('No se pudieron leer las marcas de llegada (permisos o conexión).'));
  }, [checkId]);

  // Alumnos de este plantel y turno, sin repetir, con las rutas en que viajan.
  const students = useMemo(() => {
    if (!day || !schoolId) return [];
    const map = new Map();
    day.perRoute.forEach(({ route, morning, afternoon }) => {
      (shift === 'morning' ? morning : afternoon).forEach((s) => {
        if ((s.schoolId || route.schoolId) !== schoolId) return;
        const cur = map.get(s.id);
        if (cur) { if (!cur.routeNames.includes(route.name)) cur.routeNames.push(route.name); return; }
        map.set(s.id, { ...s, routeNames: [route.name], isTaller: route.kind === 'taller' });
      });
    });
    return [...map.values()];
  }, [day, schoolId, shift]);

  // Opciones de filtro (cada una depende de las anteriores).
  const niveles = useMemo(() => [...new Set(students.map((s) => t(s.nivel)).filter(Boolean))].sort(cmp), [students]);
  const grados = useMemo(
    () => [...new Set(students.filter((s) => !nivel || t(s.nivel) === nivel).map((s) => t(s.grado)).filter(Boolean))].sort(cmp),
    [students, nivel]
  );
  const grupos = useMemo(
    () => [...new Set(students
      .filter((s) => (!nivel || t(s.nivel) === nivel) && (!grado || t(s.grado) === grado))
      .map(groupOf).filter(Boolean))].sort(cmp),
    [students, nivel, grado]
  );
  useEffect(() => { if (nivel && !niveles.includes(nivel)) setNivel(''); }, [niveles, nivel]);
  useEffect(() => { if (grado && !grados.includes(grado)) setGrado(''); }, [grados, grado]);
  useEffect(() => { if (grupo && !grupos.includes(grupo)) setGrupo(''); }, [grupos, grupo]);

  const filtered = useMemo(() => {
    const needle = t(q).toLowerCase();
    return students
      .filter((s) => (!nivel || t(s.nivel) === nivel)
        && (!grado || t(s.grado) === grado)
        && (!grupo || groupOf(s) === grupo)
        && (status === 'all' || (status === 'arrived' ? !!checked[s.id] : !checked[s.id]))
        && (!needle || `${s.name} ${s.matricula || ''}`.toLowerCase().includes(needle)))
      .sort(SORTS[sort].fn);
  }, [students, nivel, grado, grupo, status, q, sort, checked]);

  const sections = useMemo(() => {
    if (groupBy === 'none') return [{ key: 'all', title: '', rows: filtered }];
    const keyOf = (s) => {
      if (groupBy === 'nivel') return t(s.nivel) || 'Sin nivel';
      if (groupBy === 'grupo') return [t(s.nivel) || 'Sin nivel', t(s.grado), groupOf(s) ? `Grupo ${groupOf(s)}` : ''].filter(Boolean).join(' · ');
      return s.routeNames[0] || 'Sin ruta';
    };
    const m = new Map();
    filtered.forEach((s) => { const k = keyOf(s); if (!m.has(k)) m.set(k, []); m.get(k).push(s); });
    return [...m.entries()].sort((a, b) => cmp(a[0], b[0])).map(([k, rows]) => ({ key: k, title: k, rows }));
  }, [filtered, groupBy]);

  const total = students.length;
  const arrived = students.filter((s) => checked[s.id]).length;
  const pct = total ? Math.round((arrived / total) * 100) : 0;
  const school = schools.find((s) => s.id === schoolId);
  const meta = { id: checkId, date, schoolId, shift };
  const noService = day?.calendarDay?.mode === 'all';

  async function toggle(s) {
    if (!checkId || busyId === s.id) return;
    setBusyId(s.id); setNotice('');
    try { await setBoarded(meta, s.id, !checked[s.id], by); }
    catch (e) { console.error(e); setNotice('No se pudo guardar la marca. Revisa tu conexión e inténtalo de nuevo.'); }
    setBusyId('');
  }

  async function reset() {
    if (!arrived || !window.confirm(`¿Quitar las ${arrived} marcas de llegada de ${school?.name || 'este plantel'}? Aplica para todos los que tienen abierta esta lista.`)) return;
    try { await clearBoarding(meta); } catch (e) { console.error(e); setNotice('No se pudieron limpiar las marcas.'); }
  }

  function exportXlsx() {
    const rows = filtered.map((s, i) => ({
      '#': i + 1,
      Alumno: s.name,
      Matrícula: s.matricula || '',
      Nivel: s.nivel || '',
      Grado: s.grado || '',
      Grupo: groupOf(s),
      Ruta: s.routeNames.join(' / '),
      Llegó: checked[s.id] ? 'Sí' : 'No',
      Hora: checked[s.id] ? hhmm(checked[s.id].at) : '',
      'Marcó': checked[s.id]?.by || '',
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    ws['!cols'] = [{ wch: 4 }, { wch: 34 }, { wch: 14 }, { wch: 14 }, { wch: 10 }, { wch: 8 }, { wch: 26 }, { wch: 7 }, { wch: 8 }, { wch: 20 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Abordaje');
    XLSX.writeFile(wb, `abordaje_${(school?.name || 'plantel').replace(/[^\w]+/g, '_')}_${date}_${shift === 'morning' ? 'ida' : 'vuelta'}.xlsx`);
  }

  const chooseSchool = (id) => {
    setSchoolId(id); setNivel(''); setGrado(''); setGrupo('');
    try { window.localStorage.setItem('rs_abordaje_school', id); } catch { /* sin almacenamiento */ }
  };
  const clearFilters = () => { setNivel(''); setGrado(''); setGrupo(''); setStatus('all'); setQ(''); };
  const hasFilters = nivel || grado || grupo || status !== 'all' || q;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-display text-2xl font-bold text-navy-900 flex items-center gap-2"><CheckCircle2 size={22} /> Lista de abordaje por plantel</h1>
        <p className="text-sm text-navy-500 mt-1 max-w-3xl">
          Alumnos que van a usar el transporte ese día, para marcar quién ya llegó al punto de reunión. Las marcas se comparten en tiempo real
          con quien tenga abierta la misma lista.
        </p>
      </div>

      {/* Plantel, fecha y turno */}
      <div className="admin-card">
        <div className="grid grid-cols-1 md:grid-cols-[1.4fr_.8fr_auto] gap-3 items-end">
          <div>
            <label className="admin-label">Plantel</label>
            <select className="admin-select" value={schoolId} onChange={(e) => chooseSchool(e.target.value)}>
              <option value="">— elige un plantel —</option>
              {schools.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
          <div>
            <label className="admin-label">Fecha</label>
            <input type="date" className="admin-input" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
          </div>
          <div className="flex gap-2">
            {[['morning', 'Ida', Sun], ['afternoon', 'Vuelta', Sunset]].map(([k, label, Icon]) => (
              <button
                key={k} type="button" onClick={() => setShift(k)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-4 py-2 text-sm font-bold ${shift === k ? 'bg-navy-700 text-white border-navy-700' : 'bg-white text-navy-700 border-navy-200 hover:bg-navy-50'}`}
              ><Icon size={15} /> {label}</button>
            ))}
          </div>
        </div>
      </div>

      {error && <p className="rounded-lg border border-red-200 bg-red-50 text-red-800 text-sm px-3 py-2">{error}</p>}
      {notice && <p className="rounded-lg border border-amber-300 bg-amber-50 text-amber-900 text-sm px-3 py-2">{notice}</p>}

      {loading && (
        <p className="text-sm text-navy-500">
          Reuniendo alumnos de las rutas… {progress.done}/{progress.total}
        </p>
      )}

      {!schoolId && !loading && <p className="text-sm text-navy-400 py-6 text-center">Elige un plantel para ver su lista.</p>}

      {schoolId && day && !loading && (
        <>
          {noService && (
            <p className="rounded-lg bg-red-50 border border-red-200 text-red-800 text-sm px-3 py-2">
              Ese día no hay labores{day.calendarDay.reason ? ` (${day.calendarDay.reason})` : ''}: no sale ninguna ruta.
            </p>
          )}
          {!noService && day.calendarDay && (
            <p className="rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs px-3 py-1.5">
              Ese día tiene ajuste en el calendario escolar{day.calendarDay.reason ? ` (${day.calendarDay.reason})` : ''}: solo salen los niveles que sí asisten.
            </p>
          )}

          {/* Avance */}
          <div className="admin-card">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <p className="text-xs text-navy-400">{school?.name} · {shift === 'morning' ? 'Ida' : 'Vuelta'}</p>
                <p className="font-display text-3xl font-bold text-navy-900 tabular-nums">
                  {arrived}<span className="text-navy-300"> / {total}</span>
                  <span className="text-base font-semibold text-navy-500 ml-2">han llegado</span>
                </p>
                <p className="text-sm text-stop font-semibold">{total - arrived} faltan</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" className="btn-admin-ghost" onClick={() => load(true)}><RefreshCw size={14} className="inline mr-1" />Actualizar lista</button>
                <button type="button" className="btn-admin-ghost" onClick={exportXlsx} disabled={!filtered.length}><Download size={14} className="inline mr-1" />Excel</button>
                <button type="button" className="btn-admin-ghost" onClick={reset} disabled={!arrived}><RotateCcw size={14} className="inline mr-1" />Limpiar marcas</button>
              </div>
            </div>
            <div className="mt-3 h-2.5 rounded-full bg-navy-100 overflow-hidden" aria-label={`${pct}% han llegado`}>
              <div className="h-full bg-go transition-all" style={{ width: `${pct}%` }} />
            </div>
          </div>

          {/* Filtros */}
          <div className="admin-card">
            <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
              <div>
                <label className="admin-label">Nivel</label>
                <select className="admin-select" value={nivel} onChange={(e) => { setNivel(e.target.value); setGrado(''); setGrupo(''); }}>
                  <option value="">Todos</option>
                  {niveles.map((x) => <option key={x}>{x}</option>)}
                </select>
              </div>
              <div>
                <label className="admin-label">Grado</label>
                <select className="admin-select" value={grado} onChange={(e) => { setGrado(e.target.value); setGrupo(''); }}>
                  <option value="">Todos</option>
                  {grados.map((x) => <option key={x}>{x}</option>)}
                </select>
              </div>
              <div>
                <label className="admin-label">Grupo</label>
                <select className="admin-select" value={grupo} onChange={(e) => setGrupo(e.target.value)}>
                  <option value="">Todos</option>
                  {grupos.map((x) => <option key={x}>{x}</option>)}
                </select>
              </div>
              <div>
                <label className="admin-label">Estado</label>
                <select className="admin-select" value={status} onChange={(e) => setStatus(e.target.value)}>
                  <option value="all">Todos</option>
                  <option value="pending">Faltan por llegar</option>
                  <option value="arrived">Ya llegaron</option>
                </select>
              </div>
              <div>
                <label className="admin-label">Ordenar</label>
                <select className="admin-select" value={sort} onChange={(e) => setSort(e.target.value)}>
                  {Object.entries(SORTS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                </select>
              </div>
              <div>
                <label className="admin-label">Agrupar</label>
                <select className="admin-select" value={groupBy} onChange={(e) => setGroupBy(e.target.value)}>
                  {Object.entries(GROUPS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </div>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <div className="relative flex-1 min-w-[220px]">
                <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-navy-400" />
                <input className="admin-input pl-8" placeholder="Buscar por nombre o matrícula" value={q} onChange={(e) => setQ(e.target.value)} />
              </div>
              <span className="text-xs text-navy-500">Mostrando {filtered.length} de {total}</span>
              {hasFilters && <button type="button" className="link-action text-xs" onClick={clearFilters}>Quitar filtros</button>}
            </div>
          </div>

          {/* Lista */}
          {!total ? (
            <p className="text-sm text-navy-400 py-6 text-center flex items-center justify-center gap-2"><Users size={16} /> Nadie de este plantel tiene servicio en ese turno.</p>
          ) : !filtered.length ? (
            <p className="text-sm text-navy-400 py-6 text-center">Ningún alumno coincide con los filtros.</p>
          ) : (
            <div className="space-y-4">
              {sections.map((sec) => {
                const secArrived = sec.rows.filter((s) => checked[s.id]).length;
                return (
                  <section key={sec.key} className="admin-card !p-0 overflow-hidden">
                    {sec.title && (
                      <div className="px-4 py-2 bg-navy-50 border-b border-navy-100 flex items-center justify-between">
                        <p className="text-sm font-bold text-navy-800">{sec.title}</p>
                        <p className="text-xs text-navy-500">{secArrived} / {sec.rows.length}</p>
                      </div>
                    )}
                    <ul className="divide-y divide-navy-100">
                      {sec.rows.map((s, i) => {
                        const c = checked[s.id];
                        const ref = [t(s.nivel), t(s.grado), groupOf(s) ? `Grupo ${groupOf(s)}` : ''].filter(Boolean).join(' · ');
                        return (
                          <li key={s.id}>
                            <button
                              type="button"
                              onClick={() => toggle(s)}
                              disabled={busyId === s.id}
                              aria-pressed={!!c}
                              className={`w-full text-left px-4 py-3 flex items-center gap-3 active:scale-[0.995] transition-colors ${c ? 'bg-go-light/50' : 'hover:bg-navy-50'}`}
                            >
                              <span className="w-6 text-[11px] text-navy-300 tabular-nums text-right shrink-0">{i + 1}</span>
                              {c ? <CheckCircle2 size={26} className="text-go shrink-0" /> : <Circle size={26} className="text-navy-300 shrink-0" />}
                              <span className="min-w-0 flex-1">
                                <span className={`block text-sm font-semibold truncate ${c ? 'text-navy-500' : 'text-navy-900'}`}>{s.name}</span>
                                <span className="block text-xs text-navy-500 truncate">{ref || 'Sin nivel / grado registrado'}</span>
                                <span className="block text-[11px] text-navy-400 truncate">
                                  {s.matricula ? `Mat. ${s.matricula} · ` : ''}{s.routeNames.join(' / ')}{s.isTaller ? ' · Taller' : ''}
                                </span>
                              </span>
                              {c && (
                                <span className="text-[11px] text-go font-semibold text-right shrink-0">
                                  {hhmm(c.at)}
                                  {c.by && <span className="block font-normal text-navy-400 truncate max-w-[110px]">{c.by}</span>}
                                </span>
                              )}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}
