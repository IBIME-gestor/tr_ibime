import { useEffect } from 'react';
import { Outlet, useNavigate, useLocation } from 'react-router-dom';
import { EventTrips } from '../../firebase/eventTrips';
import { Home, History, ListChecks, Bus, Bell, ClipboardCheck, CalendarCheck } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import useNotices from '../../hooks/useNotices';
import NoticeGate from '../NoticeGate';
import OperatorPending from '../OperatorPending';
import OperatorNav from '../OperatorNav';
import useMyTasks from '../../hooks/useMyTasks';

export default function DriverLayout() {
  const { logout, profile } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const { pending, ack } = useNotices();
  const { actionable: tasksPending } = useMyTasks(profile);

  // Al entrar: si el operador tiene evento HOY, abre esa pantalla; si no, se queda en Inicio.
  // Solo una vez por sesión, para poder volver a Inicio con el menú.
  useEffect(() => {
    if (profile?.role !== 'driver' || !profile?.staffId || location.pathname !== '/chofer') return;
    let seen = false;
    try { seen = sessionStorage.getItem('eventoRedirect') === profile.staffId; } catch { /* sin storage */ }
    if (seen) return;
    const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
    const today = d.toISOString().slice(0, 10);
    EventTrips.listByOperator(profile.staffId)
      .then((rows) => {
        try { sessionStorage.setItem('eventoRedirect', profile.staffId); } catch { /* sin storage */ }
        if (rows.some((e) => e.date === today)) navigate('/chofer/evento', { replace: true });
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.role, profile?.staffId]);

  return (
    <div className="min-h-screen bg-paper flex flex-col">
      <NoticeGate pending={pending} ack={ack} />
      <header className="bg-navy-900 text-white sticky top-0 z-10 shadow-panel">
        <div className="px-4 py-3 flex items-center justify-between gap-2 flex-wrap">
          <button
            onClick={() => navigate('/chofer')}
            className="flex items-center gap-2 font-display font-semibold text-lg shrink-0"
          >
            <img src="/ibime-shield.png" alt="" className="w-7 h-7" />
            Ruta Segura
          </button>
          <div className="flex items-center gap-3 text-sm">
            <span className="text-navy-100 truncate max-w-[40vw] sm:max-w-none">
              {profile?.name}
              {profile?.role === 'nanny' && <span className="text-navy-300"> · Nanny</span>}
            </span>
            <button
              onClick={logout}
              className="border border-white/15 bg-white/5 hover:bg-white/10 font-bold px-3 py-1.5 rounded-lg shrink-0"
            >
              Salir
            </button>
          </div>
        </div>
        {/* Menú del operador: solo íconos; el módulo activo muestra su nombre.
            Solo consulta bajo demanda, sin listeners en vivo. */}
        <OperatorNav
          items={[
            { to: '/chofer', label: 'Inicio', icon: Home, end: true },
            { to: '/chofer/lista', label: 'Mi lista', icon: ListChecks },
            { to: '/chofer/viajes-especiales', label: 'Viajes especiales', icon: Bus },
            { to: '/chofer/evento', label: 'Evento', icon: CalendarCheck },
            { to: '/chofer/tareas', label: 'Mis tareas', icon: ClipboardCheck, badge: tasksPending },
            { to: '/chofer/avisos', label: 'Avisos', icon: Bell, badge: pending.length },
            { to: '/chofer/historial', label: 'Mis recorridos', icon: History },
          ]}
        />
      </header>
      <main className="flex-1 max-w-md w-full mx-auto p-4">
        {location.pathname === '/chofer' && <OperatorPending pendingNotices={pending.length} />}
        <Outlet />
      </main>
    </div>
  );
}
