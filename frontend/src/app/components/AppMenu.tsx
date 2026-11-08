import { NavLink } from 'react-router-dom';

export function AppMenu() {
  return (
    <div className="actions">
      <NavLink to="/booking">Reservas</NavLink>
      <NavLink to="/calendar">Calendario general</NavLink>
      <NavLink to="/institutional-schedule">Configuracion institucional</NavLink>
      <NavLink to="/professionals">Gestionar profesionales</NavLink>
      <NavLink to="/availability">Definir disponibilidad</NavLink>
    </div>
  );
}

