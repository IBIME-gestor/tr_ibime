import { Routes, Route, Navigate } from 'react-router-dom';
import ProtectedRoute from './components/ProtectedRoute';
import AdminLayout from './components/layout/AdminLayout';
import DriverLayout from './components/layout/DriverLayout';

import Login from './pages/Login';

import Dashboard from './pages/admin/Dashboard';
import Schools from './pages/admin/Schools';
import Students from './pages/admin/Students';
import StudentImport from './pages/admin/StudentImport';
import RouteAssignImport from './pages/admin/RouteAssignImport';
import DriversAdmin from './pages/admin/Drivers';
import Units from './pages/admin/Units';
import RoutesAdmin from './pages/admin/Routes';
import Reports from './pages/admin/Reports';
import FleetLive from './pages/admin/FleetLive';
import ActiveTrips from './pages/admin/ActiveTrips';
import Cashier from './pages/admin/Cashier';
import Payroll from './pages/admin/Payroll';
import AccessControl from './pages/admin/AccessControl';
import RouteBuilder from './pages/admin/RouteBuilder';
import MyList from './pages/driver/MyList';
import ListasAsistencia from './pages/admin/ListasAsistencia';
import MapasRecorridos from './pages/admin/MapasRecorridos';
import Planeacion from './pages/admin/Planeacion';
import RecorridoReal from './pages/admin/RecorridoReal';
import SpecialTripsAdmin from './pages/admin/SpecialTrips';
import Talleres from './pages/admin/Talleres';
import CalendarioEscolar from './pages/admin/CalendarioEscolar';
import CoberturaRutas from './pages/admin/CoberturaRutas';
import HistorialUnidad from './pages/admin/HistorialUnidad';
import AgendaAdmin from './pages/admin/Agenda';
import DriverSpecialTrips from './pages/driver/SpecialTrips';
import EventoTrasladoAdmin from './pages/admin/EventoTraslado';
import DriverEventoTraslado from './pages/driver/EventoTraslado';
import DriverNotices from './pages/driver/Notices';
import AvisosAdmin from './pages/admin/Avisos';
import AvisosFamilias from './pages/admin/AvisosFamilias';
import CorregirRecorridos from './pages/admin/CorregirRecorridos';
import AlumnosQuitados from './pages/admin/AlumnosQuitados';
import ListasConsulta from './pages/admin/ListasConsulta';
import AlumnosCompartidos from './pages/admin/AlumnosCompartidos';
import ListaAbordaje from './pages/admin/ListaAbordaje';
import ListasModificar from './pages/admin/ListasModificar';
import BancoAsignar from './pages/admin/BancoAsignar';
import Pricing from './pages/admin/Pricing';
import Finance from './pages/admin/Finance';
import Cobranza from './pages/admin/Cobranza';
import CometaBanco from './pages/admin/CometaBanco';
import Notifications from './pages/admin/Notifications';
import Cometa from './pages/admin/Cometa';
import OperatorLinks from './pages/admin/OperatorLinks';
import OperatorRouteView from './pages/admin/OperatorRouteView';
import ErroresUsuarios from './pages/admin/soporte/ErroresUsuarios';
import BitacoraCambios from './pages/admin/soporte/BitacoraCambios';
import EditorAlumnos from './pages/admin/soporte/EditorAlumnos';
import DiagnosticoOperador from './pages/admin/soporte/DiagnosticoOperador';
import SincronizarOperador from './pages/admin/soporte/SincronizarOperador';

import RouteHome from './pages/driver/RouteHome';
import TripRunner from './pages/driver/TripRunner';
import TripSummary from './pages/driver/TripSummary';
import TripHistory from './pages/driver/TripHistory';
import ReferenceRoute from './pages/driver/ReferenceRoute';
import KpisPersonal from './pages/admin/KpisPersonal';
import KpiIndicadores from './pages/admin/KpiIndicadores';
import IndicadoresGraficos from './pages/admin/IndicadoresGraficos';
import MyTasks from './pages/driver/MyTasks';

import PublicTrack from './pages/PublicTrack';
import OperatorPortal from './pages/OperatorPortal';

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />

      <Route
        path="/admin"
        element={
          <ProtectedRoute role={['admin', 'cashier']}>
            <AdminLayout />
          </ProtectedRoute>
        }
      >
        <Route index element={<Dashboard />} />
        <Route path="planteles" element={<Schools />} />
        <Route path="alumnos" element={<Students />} />
        <Route path="alumnos/importar" element={<StudentImport />} />
        <Route path="alumnos/asignar-rutas" element={<RouteAssignImport />} />
        <Route path="choferes" element={<DriversAdmin />} />
        <Route path="unidades" element={<Units />} />
        <Route path="rutas" element={<RoutesAdmin />} />
        <Route path="reportes" element={<Reports />} />
        <Route path="indicadores-graficos" element={<IndicadoresGraficos />} />
        <Route path="kpis-personal" element={<KpisPersonal />} />
        <Route path="kpis-indicadores" element={<KpiIndicadores />} />
        <Route path="en-vivo" element={<FleetLive />} />
        <Route path="recorridos-activos" element={<ActiveTrips />} />
        <Route path="vista-operador" element={<OperatorRouteView />} />
        <Route path="lista-abordaje" element={<ListaAbordaje />} />
        <Route path="caja" element={<Cashier />} />
        <Route path="nomina" element={<Payroll />} />
        <Route path="acceso" element={<AccessControl />} />
        <Route path="formar-ruta" element={<RouteBuilder />} />
        <Route path="listas/consultar" element={<ListasConsulta />} />
        <Route path="listas/modificar" element={<ListasModificar />} />
        <Route path="listas/compartidos" element={<AlumnosCompartidos />} />
        <Route path="listas/banco" element={<BancoAsignar />} />
        <Route path="listas/asistencia" element={<ListasAsistencia />} />
        <Route path="mapas-ruta" element={<MapasRecorridos />} />
        <Route path="planeacion" element={<Planeacion />} />
        <Route path="recorrido-real" element={<RecorridoReal />} />
        <Route path="viajes-especiales" element={<SpecialTripsAdmin />} />
        <Route path="evento-traslado" element={<EventoTrasladoAdmin />} />
        <Route path="talleres" element={<Talleres />} />
        <Route path="calendario" element={<CalendarioEscolar />} />
        <Route path="cobertura" element={<CoberturaRutas />} />
        <Route path="agenda" element={<AgendaAdmin />} />
        <Route path="avisos" element={<AvisosAdmin />} />
        <Route path="avisos-familias" element={<AvisosFamilias />} />
        <Route path="corregir-recorridos" element={<CorregirRecorridos />} />
        <Route path="alumnos-quitados" element={<AlumnosQuitados />} />
        <Route path="historial-unidades" element={<HistorialUnidad />} />
        <Route path="tarifas" element={<Pricing />} />
        <Route path="finanzas" element={<Finance />} />
        <Route path="cobranza" element={<Cobranza />} />
        <Route path="notificaciones" element={<Notifications />} />
        <Route path="cometa" element={<CometaBanco />} />
        <Route path="cometa-anterior" element={<Cometa />} />
        <Route path="solicitudes-operadores" element={<OperatorLinks />} />
        <Route path="soporte/errores" element={<ErroresUsuarios />} />
        <Route path="soporte/bitacora" element={<BitacoraCambios />} />
        <Route path="soporte/alumnos" element={<EditorAlumnos />} />
        <Route path="soporte/operador" element={<DiagnosticoOperador />} />
        <Route path="soporte/sincronizar" element={<SincronizarOperador />} />
      </Route>

      <Route
        path="/chofer"
        element={
          <ProtectedRoute role={['driver', 'nanny']}>
            <DriverLayout />
          </ProtectedRoute>
        }
      >
        <Route index element={<RouteHome />} />
        <Route path="recorrido/:routeId/:shift" element={<TripRunner />} />
        <Route path="resumen/:tripId" element={<TripSummary />} />
        <Route path="historial" element={<TripHistory />} />
        <Route path="viajes-especiales" element={<DriverSpecialTrips />} />
        <Route path="evento" element={<DriverEventoTraslado />} />
        <Route path="avisos" element={<DriverNotices />} />
        <Route path="tareas" element={<MyTasks />} />
        <Route path="lista" element={<MyList />} />
        <Route path="lista/:routeId" element={<MyList />} />
        <Route path="referencia/:routeId/:shift" element={<ReferenceRoute />} />
      </Route>

      {/* Seguimiento para el padre de familia: sin login, solo con matrícula. */}
      <Route path="/seguimiento" element={<PublicTrack />} />

      {/* Enlace externo para operadores: sin login, protegido por el token del enlace. */}
      <Route path="/operador/:token" element={<OperatorPortal />} />

      <Route path="/" element={<Navigate to="/login" replace />} />
      <Route path="*" element={<Navigate to="/login" replace />} />
    </Routes>
  );
}
