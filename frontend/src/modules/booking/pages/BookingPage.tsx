import { AxiosError } from 'axios';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { AppMenu } from '../../../app/components/AppMenu';
import {
  isProblemDetail,
  toProblemMessage,
} from '../../../shared/api/problem-details';
import type { ProblemDetail } from '../../../shared/api/problem-details';
import {
  useActiveProfessionalsQuery,
  useCreateBatchReservationMutation,
  useAvailabilitySearchMutation,
  useCreateReservationMutation,
  useReservationsByRangeQuery,
  useUpdateReservationStatusMutation,
} from '../hooks/useBookingData';
import { useInstitutionalScheduleQuery } from '../../institutional/hooks/useInstitutionalData';
import type {
  AvailabilitySlot,
  BatchReservationResponse,
  Reservation,
} from '../types/booking.types';

type SlotsByDate = Record<string, AvailabilitySlot[]>;
type ReservationsByDate = Record<string, Reservation[]>;
type CreateMode = 'single' | 'batch';
type BatchStrategy = 'dates' | 'recurrence';
type CalendarMode = 'availability' | 'reservations' | 'mixed';

const SHOW_ADVANCED_TIME_FIELDS = false;
const SHOW_CALENDAR_MODE_TOGGLE = false;

const WEEK_DAYS: Array<{ value: number; label: string }> = [
  { value: 1, label: 'Lunes' },
  { value: 2, label: 'Martes' },
  { value: 3, label: 'Miercoles' },
  { value: 4, label: 'Jueves' },
  { value: 5, label: 'Viernes' },
  { value: 6, label: 'Sabado' },
  { value: 7, label: 'Domingo' },
];

function errorToMessage(error: unknown): string {
  if (!error) {
    return 'Ocurrio un error inesperado.';
  }
  if (error instanceof AxiosError && isProblemDetail(error.response?.data)) {
    return toProblemMessage(error.response.data as ProblemDetail);
  }
  return 'No se pudo completar la solicitud.';
}

function toDateInput(dateIso: string): string {
  return dateIso.slice(0, 10);
}

function getSlotDateKey(slot: AvailabilitySlot): string {
  return slot.startsAt.slice(0, 10);
}

function formatDateLabel(dateKey: string): string {
  const date = new Date(`${dateKey}T00:00:00`);
  return date.toLocaleDateString('es-CL', {
    weekday: 'short',
    day: '2-digit',
    month: '2-digit',
  });
}

function formatSlotTime(slotDateTime: string): string {
  return slotDateTime.slice(11, 16);
}

function toLocalTimePart(slotDateTime: string): string {
  return slotDateTime.slice(11, 19);
}

function parseSessionDatesInput(value: string): string[] {
  const parsed = value
    .split(/[\s,;]+/)
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
  return [...new Set(parsed)];
}

function addDays(date: Date, days: number): Date {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result;
}

function getWeekStartMonday(dateKey: string): Date {
  const baseDate = new Date(`${dateKey}T00:00:00`);
  const day = baseDate.getDay();
  const diffToMonday = day === 0 ? -6 : 1 - day;
  return addDays(baseDate, diffToMonday);
}

function formatDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = `${date.getMonth() + 1}`.padStart(2, '0');
  const day = `${date.getDate()}`.padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function buildWeekDateKeys(referenceDateKey: string): string[] {
  const monday = getWeekStartMonday(referenceDateKey);
  return Array.from({ length: 7 }, (_, index) =>
    formatDateKey(addDays(monday, index)),
  );
}

function getIsoWeekNumber(dateKey: string): number {
  const date = new Date(`${dateKey}T00:00:00`);
  const target = new Date(date.valueOf());
  const dayNr = (date.getDay() + 6) % 7;
  target.setDate(target.getDate() - dayNr + 3);
  const firstThursday = new Date(target.getFullYear(), 0, 4);
  const firstDayNr = (firstThursday.getDay() + 6) % 7;
  firstThursday.setDate(firstThursday.getDate() - firstDayNr + 3);
  return 1 + Math.round((target.getTime() - firstThursday.getTime()) / 604800000);
}

function formatLongDate(dateKey: string): string {
  const date = new Date(`${dateKey}T00:00:00`);
  return date.toLocaleDateString('es-CL', {
    weekday: 'long',
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });
}

function formatMonthYear(dateKey: string): string {
  const date = new Date(`${dateKey}T00:00:00`);
  return date.toLocaleDateString('es-CL', {
    month: 'long',
    year: 'numeric',
  });
}

function isWeekendDateKey(dateKey: string): boolean {
  const day = new Date(`${dateKey}T00:00:00`).getDay();
  return day === 0 || day === 6;
}

function shiftDateKey(dateKey: string, deltaDays: number): string {
  return formatDateKey(addDays(new Date(`${dateKey}T00:00:00`), deltaDays));
}

function groupSlotsByDate(slots: AvailabilitySlot[]): SlotsByDate {
  return slots.reduce<SlotsByDate>((acc, slot) => {
    const dateKey = getSlotDateKey(slot);
    if (!acc[dateKey]) {
      acc[dateKey] = [];
    }
    acc[dateKey].push(slot);
    return acc;
  }, {});
}

function groupReservationsByDate(reservations: Reservation[]): ReservationsByDate {
  return reservations.reduce<ReservationsByDate>((acc, reservation) => {
    const dateKey = reservation.startsAt.slice(0, 10);
    if (!acc[dateKey]) {
      acc[dateKey] = [];
    }
    acc[dateKey].push(reservation);
    return acc;
  }, {});
}

function reservationTitle(reservation: Reservation): string {
  if (reservation.referenceCode && reservation.referenceCode.trim().length > 0) {
    return reservation.referenceCode;
  }
  return `Reserva ${reservation.id.slice(0, 8)}`;
}

export function BookingPage() {
  const isNavigatingCalendarRef = useRef(false);
  const professionalsQuery = useActiveProfessionalsQuery();
  const institutionalScheduleQuery = useInstitutionalScheduleQuery();
  const availabilityMutation = useAvailabilitySearchMutation();
  const createReservationMutation = useCreateReservationMutation();
  const createBatchReservationMutation = useCreateBatchReservationMutation();
  const updateReservationStatusMutation = useUpdateReservationStatusMutation();

  const [selectedProfessionalIds, setSelectedProfessionalIds] = useState<string[]>([]);
  const [startDate, setStartDate] = useState<string>(() => {
    const today = toDateInput(new Date().toISOString());
    return buildWeekDateKeys(today)[0];
  });
  const [endDate, setEndDate] = useState<string>(() => {
    const today = toDateInput(new Date().toISOString());
    return buildWeekDateKeys(today)[6];
  });
  const [durationMinutes, setDurationMinutes] = useState<number>(45);
  const [stepMinutes, setStepMinutes] = useState<number>(45);
  const [selectedSlot, setSelectedSlot] = useState<AvailabilitySlot | null>(null);
  const [referenceCode, setReferenceCode] = useState<string>('DEMO-UI-001');
  const [description, setDescription] = useState<string>('');
  const [reservation, setReservation] = useState<Reservation | null>(null);
  const [batchResult, setBatchResult] = useState<BatchReservationResponse | null>(null);
  const [createMode, setCreateMode] = useState<CreateMode>('single');
  const [batchStrategy, setBatchStrategy] = useState<BatchStrategy>('dates');
  const [batchSessionDatesInput, setBatchSessionDatesInput] = useState<string>('');
  const [batchRecurrenceStartDate, setBatchRecurrenceStartDate] = useState<string>(
    toDateInput(new Date().toISOString()),
  );
  const [batchRecurrenceOccurrences, setBatchRecurrenceOccurrences] = useState<number>(5);
  const [batchRecurrenceIntervalWeeks, setBatchRecurrenceIntervalWeeks] = useState<number>(1);
  const [batchRecurrenceDaysOfWeek, setBatchRecurrenceDaysOfWeek] = useState<number[]>([1]);
  const [calendarMode, setCalendarMode] = useState<CalendarMode>('mixed');
  const [showWeekend, setShowWeekend] = useState<boolean>(false);
  const [isReservationModalOpen, setIsReservationModalOpen] = useState<boolean>(false);
  const [weekAnchor, setWeekAnchor] = useState<string>(toDateInput(new Date().toISOString()));
  const [isCalendarRefreshing, setIsCalendarRefreshing] = useState<boolean>(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!institutionalScheduleQuery.data) {
      return;
    }
    setDurationMinutes(institutionalScheduleQuery.data.slotMinutes);
    setStepMinutes(institutionalScheduleQuery.data.slotMinutes);
  }, [institutionalScheduleQuery.data]);

  const slots = availabilityMutation.data?.slots ?? [];
  const groupedSlots = groupSlotsByDate(slots);
  const weekReferenceDateKey = weekAnchor;

  const weekDateKeys = useMemo(
    () => buildWeekDateKeys(weekReferenceDateKey),
    [weekReferenceDateKey],
  );
  const visibleWeekDateKeys = useMemo(
    () => (showWeekend ? weekDateKeys : weekDateKeys.filter((dateKey) => !isWeekendDateKey(dateKey))),
    [showWeekend, weekDateKeys],
  );
  const todayKey = toDateInput(new Date().toISOString());
  const weekNumber = useMemo(() => getIsoWeekNumber(weekDateKeys[0]), [weekDateKeys]);
  const visibleMonth = useMemo(() => formatMonthYear(weekDateKeys[0]), [weekDateKeys]);
  const isTodayVisible = useMemo(() => weekDateKeys.includes(todayKey), [weekDateKeys, todayKey]);
  const reservationsQuery = useReservationsByRangeQuery(weekDateKeys[0], weekDateKeys[6]);
  const warning = availabilityMutation.data?.warning;

  const reservations = useMemo(
    () => (reservationsQuery.data ?? []).filter((item) => item.status !== 'CANCELLED'),
    [reservationsQuery.data],
  );

  const filteredReservations = useMemo(() => {
    if (selectedProfessionalIds.length === 0) {
      return reservations;
    }
    return reservations.filter((reservation) =>
      reservation.professionalIds.some((id) => selectedProfessionalIds.includes(id)),
    );
  }, [reservations, selectedProfessionalIds]);

  const reservationsByDate = useMemo(
    () => groupReservationsByDate(filteredReservations),
    [filteredReservations],
  );

  const professionalNamesById = useMemo(() => {
    const map = new Map<string, string>();
    for (const professional of professionalsQuery.data ?? []) {
      map.set(professional.id, professional.displayName);
    }
    return map;
  }, [professionalsQuery.data]);

  const canSearch = useMemo(() => {
    return (
      selectedProfessionalIds.length > 0 &&
      startDate.length > 0 &&
      endDate.length > 0 &&
      durationMinutes > 0
    );
  }, [selectedProfessionalIds, startDate, endDate, durationMinutes]);

  const onToggleProfessional = (professionalId: string, checked: boolean) => {
    setSelectedProfessionalIds((current) => {
      if (checked) {
        return [...current, professionalId];
      }
      return current.filter((id) => id !== professionalId);
    });
  };

  const onSearch = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    setReservation(null);
    setBatchResult(null);
    setSelectedSlot(null);

    if (!canSearch) {
      setFormError('Selecciona profesionales, rango de fechas y duracion.');
      return;
    }

    try {
      await availabilityMutation.mutateAsync({
        professionalIds: selectedProfessionalIds,
        startDate,
        endDate,
        durationMinutes,
        stepMinutes,
      });
    } catch (error) {
      setFormError(errorToMessage(error));
    }
  };

  const refreshAvailabilityIfPossible = async (rangeStart: string, rangeEnd: string) => {
    if (selectedProfessionalIds.length === 0) {
      return;
    }

    await availabilityMutation.mutateAsync({
      professionalIds: selectedProfessionalIds,
      startDate: rangeStart,
      endDate: rangeEnd,
      durationMinutes,
      stepMinutes,
    });
  };

  const refreshCalendarAfterNavigation = async (rangeStart: string, rangeEnd: string) => {
    setIsCalendarRefreshing(true);
    try {
      await refreshAvailabilityIfPossible(rangeStart, rangeEnd);
    } finally {
      setIsCalendarRefreshing(false);
    }
  };

  const preserveScrollDuring = async (action: () => Promise<void>) => {
    if (typeof window === 'undefined') {
      await action();
      return;
    }

    const scrollY = window.scrollY;
    isNavigatingCalendarRef.current = true;
    try {
      await action();
    } finally {
      requestAnimationFrame(() => {
        window.scrollTo({ top: scrollY, left: 0, behavior: 'auto' });
        isNavigatingCalendarRef.current = false;
      });
    }
  };

  const onMoveWeek = async (deltaWeeks: number) => {
    const nextAnchor = shiftDateKey(weekAnchor, deltaWeeks * 7);
    const nextWeek = buildWeekDateKeys(nextAnchor);
    setWeekAnchor(nextAnchor);
    setStartDate(nextWeek[0]);
    setEndDate(nextWeek[6]);

    try {
      await preserveScrollDuring(async () => {
        await refreshCalendarAfterNavigation(nextWeek[0], nextWeek[6]);
      });
    } catch (error) {
      setFormError(errorToMessage(error));
    }
  };

  const onMoveMonth = async (deltaMonths: number) => {
    const base = new Date(`${weekAnchor}T00:00:00`);
    base.setMonth(base.getMonth() + deltaMonths);
    const nextAnchor = formatDateKey(base);
    const nextWeek = buildWeekDateKeys(nextAnchor);
    setWeekAnchor(nextAnchor);
    setStartDate(nextWeek[0]);
    setEndDate(nextWeek[6]);

    try {
      await preserveScrollDuring(async () => {
        await refreshCalendarAfterNavigation(nextWeek[0], nextWeek[6]);
      });
    } catch (error) {
      setFormError(errorToMessage(error));
    }
  };

  const onGoToCurrentWeek = async () => {
    const currentWeek = buildWeekDateKeys(todayKey);
    setWeekAnchor(todayKey);
    setStartDate(currentWeek[0]);
    setEndDate(currentWeek[6]);

    try {
      await preserveScrollDuring(async () => {
        await refreshCalendarAfterNavigation(currentWeek[0], currentWeek[6]);
      });
    } catch (error) {
      setFormError(errorToMessage(error));
    }
  };

  const onCreateReservation = async () => {
    setFormError(null);
    setBatchResult(null);
    if (!selectedSlot) {
      setFormError('Selecciona un bloque antes de crear la reserva.');
      return;
    }

    try {
      const created = await createReservationMutation.mutateAsync({
        professionalIds: selectedProfessionalIds,
        startsAt: selectedSlot.startsAt,
        endsAt: selectedSlot.endsAt,
        referenceCode,
        description,
      });
      setReservation(created);
      await reservationsQuery.refetch();

      if (canSearch) {
        await availabilityMutation.mutateAsync({
          professionalIds: selectedProfessionalIds,
          startDate,
          endDate,
          durationMinutes,
          stepMinutes,
        });
      }
    } catch (error) {
      setFormError(errorToMessage(error));
    }
  };

  const onToggleBatchDay = (day: number, checked: boolean) => {
    setBatchRecurrenceDaysOfWeek((current) => {
      if (checked) {
        return [...new Set([...current, day])].sort((a, b) => a - b);
      }
      return current.filter((item) => item !== day);
    });
  };

  const onCreateBatchReservation = async () => {
    setFormError(null);
    setReservation(null);
    setBatchResult(null);

    if (!selectedSlot) {
      setFormError('Selecciona un bloque antes de crear el lote.');
      return;
    }

    if (selectedProfessionalIds.length === 0) {
      setFormError('Selecciona al menos un profesional para el lote.');
      return;
    }

    const referenceCodeTrimmed = referenceCode.trim();
    const descriptionTrimmed = description.trim();

    const payloadBase = {
      professionalIds: selectedProfessionalIds,
      startTime: toLocalTimePart(selectedSlot.startsAt),
      endTime: toLocalTimePart(selectedSlot.endsAt),
      referenceCode: referenceCodeTrimmed || undefined,
      description: descriptionTrimmed || undefined,
    };

    try {
      if (batchStrategy === 'dates') {
        const sessionDates = parseSessionDatesInput(batchSessionDatesInput);
        const allValid = sessionDates.every((item) => /^\d{4}-\d{2}-\d{2}$/.test(item));
        if (sessionDates.length === 0 || !allValid) {
          setFormError('Ingresa fechas validas en formato YYYY-MM-DD separadas por coma o salto de linea.');
          return;
        }

        const result = await createBatchReservationMutation.mutateAsync({
          ...payloadBase,
          sessionDates,
        });
        setBatchResult(result);
        await reservationsQuery.refetch();

        if (canSearch) {
          await availabilityMutation.mutateAsync({
            professionalIds: selectedProfessionalIds,
            startDate,
            endDate,
            durationMinutes,
            stepMinutes,
          });
        }
        return;
      }

      if (!batchRecurrenceStartDate) {
        setFormError('Selecciona la fecha de inicio de la recurrencia.');
        return;
      }
      if (batchRecurrenceOccurrences < 1) {
        setFormError('La cantidad de sesiones debe ser mayor o igual a 1.');
        return;
      }
      if (batchRecurrenceIntervalWeeks < 1) {
        setFormError('El intervalo en semanas debe ser mayor o igual a 1.');
        return;
      }
      if (batchRecurrenceDaysOfWeek.length === 0) {
        setFormError('Selecciona al menos un dia de semana para la recurrencia.');
        return;
      }

      const result = await createBatchReservationMutation.mutateAsync({
        ...payloadBase,
        recurrence: {
          startDate: batchRecurrenceStartDate,
          occurrences: batchRecurrenceOccurrences,
          intervalWeeks: batchRecurrenceIntervalWeeks,
          daysOfWeek: batchRecurrenceDaysOfWeek,
        },
      });
      setBatchResult(result);
      await reservationsQuery.refetch();

      if (canSearch) {
        await availabilityMutation.mutateAsync({
          professionalIds: selectedProfessionalIds,
          startDate,
          endDate,
          durationMinutes,
          stepMinutes,
        });
      }
    } catch (error) {
      setFormError(errorToMessage(error));
    }
  };

  const onUpdateStatus = async (status: 'CONFIRMED' | 'CANCELLED') => {
    setFormError(null);
    if (!reservation) {
      return;
    }

    try {
      const updated = await updateReservationStatusMutation.mutateAsync({
        reservationId: reservation.id,
        status,
      });
      setReservation(updated);
      await reservationsQuery.refetch();

      if (canSearch) {
        await availabilityMutation.mutateAsync({
          professionalIds: selectedProfessionalIds,
          startDate,
          endDate,
          durationMinutes,
          stepMinutes,
        });
      }
    } catch (error) {
      setFormError(errorToMessage(error));
    }
  };

  const onOpenReservationModal = () => {
    if (!selectedSlot) {
      setFormError('Selecciona un bloque antes de abrir la reserva.');
      return;
    }
    setIsReservationModalOpen(true);
  };

  const onCloseReservationModal = () => {
    setIsReservationModalOpen(false);
  };

  return (
    <main className="page">
      <div className="page-header">
        <h1>Reserva de horas</h1>
        <AppMenu />
      </div>
      <p className="subtitle">
        Busca disponibilidad con malla institucional configurable, selecciona un bloque y crea una reserva.
      </p>

      <section className="card booking-search-card">
          <h2>Busqueda</h2>
          {professionalsQuery.isLoading && <p>Cargando profesionales...</p>}
          {professionalsQuery.error && (
            <p className="error">{errorToMessage(professionalsQuery.error)}</p>
          )}

          {!professionalsQuery.isLoading && professionalsQuery.data && (
            <form onSubmit={onSearch} className="booking-search-form">
              <div className="booking-search-layout">
                <div className="booking-filters-left">
                  <div className="grid">
                    <label>
                      Fecha inicio
                      <input
                        type="date"
                        value={startDate}
                        onChange={(event) => setStartDate(event.target.value)}
                      />
                    </label>
                    <label>
                      Fecha fin
                      <input
                        type="date"
                        value={endDate}
                        onChange={(event) => setEndDate(event.target.value)}
                      />
                    </label>
                    {SHOW_ADVANCED_TIME_FIELDS && (
                      <>
                        <label>
                          Duracion (minutos)
                          <input
                            type="number"
                            min={45}
                            step={45}
                            value={durationMinutes}
                            onChange={(event) => setDurationMinutes(Number(event.target.value))}
                            disabled
                          />
                        </label>
                        <label>
                          Paso (minutos)
                          <input
                            type="number"
                            min={45}
                            step={45}
                            value={stepMinutes}
                            onChange={(event) => setStepMinutes(Number(event.target.value))}
                            disabled
                          />
                        </label>
                      </>
                    )}
                  </div>
                  <p className="subtitle">
                    {institutionalScheduleQuery.data
                      ? `Horario institucional activo: ${institutionalScheduleQuery.data.dayStart.slice(0, 5)}-${institutionalScheduleQuery.data.dayEnd.slice(0, 5)} | Sesion ${institutionalScheduleQuery.data.slotMinutes} min.`
                      : 'Cargando horario institucional...'}
                  </p>
                </div>

                <fieldset className="booking-professionals-right">
                  <legend>Profesionales</legend>
                  <div className="professionals">
                    {professionalsQuery.data.map((professional) => {
                      const isSelected = selectedProfessionalIds.includes(professional.id);
                      const inputId = `professional-${professional.id}`;
                      return (
                        <div key={professional.id} className="professional-chip-item">
                          <input
                            id={inputId}
                            className="professional-chip-checkbox"
                            type="checkbox"
                            checked={isSelected}
                            onChange={(event) =>
                              onToggleProfessional(professional.id, event.target.checked)
                            }
                          />
                          <label
                            htmlFor={inputId}
                            className={`professional-chip-label${isSelected ? ' is-selected' : ''}`}
                          >
                            {professional.displayName} ({professional.specialty ?? 'Sin especialidad'})
                          </label>
                        </div>
                      );
                    })}
                  </div>
                </fieldset>
              </div>

              <button
                type="submit"
                className="btn-primary"
                disabled={availabilityMutation.isPending || !canSearch}
              >
                {availabilityMutation.isPending
                  ? 'Buscando...'
                  : 'Buscar disponibilidad'}
              </button>
            </form>
          )}

          {formError && <p className="error">{formError}</p>}
      </section>

      <section className="card booking-calendar-card">
          <h2>Bloques disponibles</h2>
        <div className="actions">
          <button type="button" className="btn-secondary" onClick={onGoToCurrentWeek}>
            Semana actual
          </button>
          <button type="button" className="btn-neutral" onClick={() => onMoveMonth(-1)}>
            Mes anterior
          </button>
          <button type="button" className="btn-secondary" onClick={() => onMoveWeek(-1)}>
            Semana anterior
          </button>
          <button type="button" className="btn-secondary" onClick={() => onMoveWeek(1)}>
            Semana siguiente
          </button>
          <button type="button" className="btn-neutral" onClick={() => onMoveMonth(1)}>
            Mes siguiente
          </button>
          <button
            type="button"
            className="btn-neutral btn-small"
            onClick={() => setShowWeekend((current) => !current)}
          >
            {showWeekend ? 'Ocultar sabado/domingo' : 'Mostrar sabado/domingo'}
          </button>
        </div>
        <p className="subtitle">
          Vista temporal: {visibleMonth} | Semana {weekNumber} | Hoy: {formatLongDate(todayKey)}
          {isTodayVisible ? ' (visible)' : ' (fuera de la semana actual)'}
        </p>
        {isCalendarRefreshing && (
          <p className="subtitle">Actualizando disponibilidad...</p>
        )}
        {SHOW_CALENDAR_MODE_TOGGLE && (
          <div className="actions">
            <button
              type="button"
              className={calendarMode === 'availability' ? 'slot selected' : 'slot'}
              onClick={() => setCalendarMode('availability')}
            >
              Solo disponibilidad
            </button>
            <button
              type="button"
              className={calendarMode === 'reservations' ? 'slot selected' : 'slot'}
              onClick={() => setCalendarMode('reservations')}
            >
              Solo reservas activas
            </button>
            <button
              type="button"
              className={calendarMode === 'mixed' ? 'slot selected' : 'slot'}
              onClick={() => setCalendarMode('mixed')}
            >
              Modo mixto
            </button>
          </div>
        )}
        {warning && <p className="warning">{warning}</p>}
        {slots.length > 0 && (
          <p className="subtitle">Semana mostrada desde {weekDateKeys[0]} hasta {weekDateKeys[6]}.</p>
        )}
        {calendarMode === 'availability' && slots.length === 0 ? (
          <p>No hay bloques disponibles para los filtros actuales.</p>
        ) : calendarMode !== 'availability' && reservationsQuery.isLoading ? (
          <p>Cargando reservas activas...</p>
        ) : calendarMode !== 'availability' && reservationsQuery.error ? (
          <p className="error">{errorToMessage(reservationsQuery.error)}</p>
        ) : calendarMode === 'reservations' && filteredReservations.length === 0 ? (
          <p>No hay reservas activas para el rango y filtro actual.</p>
        ) : (
          <div className="calendar-scroll">
            <div
              className="calendar-grid"
              style={{
                gridTemplateColumns: `repeat(${visibleWeekDateKeys.length}, minmax(180px, 1fr))`,
                minWidth: `${visibleWeekDateKeys.length * 192}px`,
              }}
            >
              {visibleWeekDateKeys.map((dateKey) => {
                const daySlots = groupedSlots[dateKey] ?? [];
                const dayReservations = (reservationsByDate[dateKey] ?? []).slice().sort((a, b) =>
                  a.startsAt.localeCompare(b.startsAt),
                );
                return (
                  <div key={dateKey} className="calendar-day">
                    <h3 className="calendar-day-title">{formatDateLabel(dateKey)}</h3>
                    {(calendarMode === 'availability' || calendarMode === 'mixed') && (
                      <>
                        <p className="calendar-day-subtitle">Disponibles</p>
                        {daySlots.length === 0 ? (
                          <p className="calendar-day-empty">Sin bloques</p>
                        ) : (
                          <ul className="slots">
                            {daySlots.map((slot) => {
                              const selected =
                                selectedSlot?.startsAt === slot.startsAt &&
                                selectedSlot?.endsAt === slot.endsAt;
                              return (
                                <li key={`${slot.startsAt}-${slot.endsAt}`}>
                                  <button
                                    type="button"
                                    className={selected ? 'slot selected' : 'slot'}
                                    onClick={() => setSelectedSlot(slot)}
                                  >
                                    {formatSlotTime(slot.startsAt)} - {formatSlotTime(slot.endsAt)}
                                  </button>
                                </li>
                              );
                            })}
                          </ul>
                        )}
                      </>
                    )}

                    {(calendarMode === 'reservations' || calendarMode === 'mixed') && (
                      <>
                        <p className="calendar-day-subtitle">Reservadas</p>
                        {dayReservations.length === 0 ? (
                          <p className="calendar-day-empty">Sin reservas</p>
                        ) : (
                          <ul className="slots">
                            {dayReservations.map((reservation) => {
                              const professionalNames = reservation.professionalIds.map((id) =>
                                professionalNamesById.get(id) ?? `Profesional ${id.slice(0, 8)}`,
                              );

                              return (
                                <li key={reservation.id}>
                                  <article className={`reservation-card reservation-card-${reservation.status.toLowerCase()}`}>
                                    <p className="reservation-card-time">
                                      {formatSlotTime(reservation.startsAt)} - {formatSlotTime(reservation.endsAt)}
                                    </p>
                                    <p className="reservation-card-title">{reservationTitle(reservation)}</p>
                                    <p className="reservation-card-description">
                                      {reservation.description?.trim() || 'Sin descripcion'}
                                    </p>
                                    <p className="reservation-card-professionals">
                                      Profesionales:{' '}
                                      <span className="reservation-card-professionals-names">
                                        {professionalNames.join(', ')}
                                      </span>
                                    </p>
                                  </article>
                                </li>
                              );
                            })}
                          </ul>
                        )}
                      </>
                    )}

                    {calendarMode === 'mixed' && daySlots.length === 0 && dayReservations.length === 0 && (
                      <p className="calendar-day-empty">Sin bloques</p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

          <div className="actions" style={{ marginTop: '0.75rem' }}>
            <button type="button" className="btn-primary" onClick={onOpenReservationModal} disabled={!selectedSlot}>
              Reservar bloque seleccionado
            </button>
            {selectedSlot && (
              <p className="subtitle">
                Bloque seleccionado: {formatSlotTime(selectedSlot.startsAt)} - {formatSlotTime(selectedSlot.endsAt)}
              </p>
            )}
          </div>
      </section>

      {isReservationModalOpen && (
        <div className="modal-overlay" role="dialog" aria-modal="true">
          <section className="modal-card">
            <h2>Crear reserva</h2>
            {selectedSlot && (
              <p className="subtitle">
                Bloque base: {formatSlotTime(selectedSlot.startsAt)} - {formatSlotTime(selectedSlot.endsAt)}
              </p>
            )}

            <div className="actions">
              <button
                type="button"
                className={createMode === 'single' ? 'slot selected' : 'slot'}
                onClick={() => setCreateMode('single')}
              >
                Sesion unica
              </button>
              <button
                type="button"
                className={createMode === 'batch' ? 'slot selected' : 'slot'}
                onClick={() => setCreateMode('batch')}
              >
                Lote de sesiones
              </button>
            </div>

            <label>
              Codigo de referencia
              <input
                type="text"
                value={referenceCode}
                onChange={(event) => setReferenceCode(event.target.value)}
              />
            </label>
            <label>
              Descripcion breve
              <input
                type="text"
                maxLength={255}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
              />
            </label>

            {createMode === 'single' ? (
              <button
                type="button"
                className="btn-success"
                disabled={createReservationMutation.isPending || !selectedSlot}
                onClick={onCreateReservation}
              >
                {createReservationMutation.isPending ? 'Creando...' : 'Crear HOLD'}
              </button>
            ) : (
              <>
                <label>
                  Estrategia
                  <select
                    value={batchStrategy}
                    onChange={(event) => setBatchStrategy(event.target.value as BatchStrategy)}
                  >
                    <option value="dates">Fechas explicitas</option>
                    <option value="recurrence">Recurrencia semanal</option>
                  </select>
                </label>

                {batchStrategy === 'dates' ? (
                  <label>
                    Fechas de sesion (YYYY-MM-DD)
                    <textarea
                      rows={4}
                      value={batchSessionDatesInput}
                      onChange={(event) => setBatchSessionDatesInput(event.target.value)}
                      placeholder="2026-10-19, 2026-10-26"
                    />
                  </label>
                ) : (
                  <>
                    <div className="grid">
                      <label>
                        Fecha inicio
                        <input
                          type="date"
                          value={batchRecurrenceStartDate}
                          onChange={(event) => setBatchRecurrenceStartDate(event.target.value)}
                        />
                      </label>
                      <label>
                        Cantidad de sesiones
                        <input
                          type="number"
                          min={1}
                          value={batchRecurrenceOccurrences}
                          onChange={(event) =>
                            setBatchRecurrenceOccurrences(Number(event.target.value))
                          }
                        />
                      </label>
                      <label>
                        Cada cuantas semanas
                        <input
                          type="number"
                          min={1}
                          value={batchRecurrenceIntervalWeeks}
                          onChange={(event) =>
                            setBatchRecurrenceIntervalWeeks(Number(event.target.value))
                          }
                        />
                      </label>
                    </div>
                    <fieldset>
                      <legend>Dias de semana</legend>
                      <div className="batch-days">
                        {WEEK_DAYS.map((day) => {
                          const isSelected = batchRecurrenceDaysOfWeek.includes(day.value);
                          const inputId = `batch-day-${day.value}`;
                          return (
                            <div key={day.value} className="batch-day-item">
                              <input
                                id={inputId}
                                className="batch-day-checkbox"
                                type="checkbox"
                                checked={isSelected}
                                onChange={(event) =>
                                  onToggleBatchDay(day.value, event.target.checked)
                                }
                              />
                              <label
                                htmlFor={inputId}
                                className={`batch-day-label${isSelected ? ' is-selected' : ''}`}
                              >
                                {day.label}
                              </label>
                            </div>
                          );
                        })}
                      </div>
                    </fieldset>
                  </>
                )}

                <button
                  type="button"
                  className="btn-primary"
                  disabled={createBatchReservationMutation.isPending || !selectedSlot}
                  onClick={onCreateBatchReservation}
                >
                  {createBatchReservationMutation.isPending
                    ? 'Creando lote...'
                    : 'Crear lote HOLD'}
                </button>
              </>
            )}

            {reservation && (
              <div className="reservation-result">
                <p>
                  Reserva <strong>{reservation.id}</strong>
                </p>
                <p>
                  {reservation.startsAt} - {reservation.endsAt}
                </p>
                <p>Descripcion: {reservation.description ?? 'Sin descripcion'}</p>
                <p>Estado: {reservation.status}</p>
                <div className="actions">
                  <button
                    type="button"
                    className="btn-success"
                    disabled={
                      updateReservationStatusMutation.isPending ||
                      reservation.status !== 'HOLD'
                    }
                    onClick={() => onUpdateStatus('CONFIRMED')}
                  >
                    Confirmar
                  </button>
                  <button
                    type="button"
                    className="btn-danger"
                    disabled={
                      updateReservationStatusMutation.isPending ||
                      (reservation.status !== 'HOLD' &&
                        reservation.status !== 'CONFIRMED')
                    }
                    onClick={() => onUpdateStatus('CANCELLED')}
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            )}

            {batchResult && (
              <div className="reservation-result">
                <p>
                  Lote creado: <strong>{batchResult.createdSessions}</strong> de{' '}
                  <strong>{batchResult.requestedSessions}</strong> sesiones.
                </p>
                <ul className="slots">
                  {batchResult.reservations.map((item) => (
                    <li key={item.id}>
                      {item.startsAt} - {item.endsAt} | {item.status} | {item.referenceCode ?? 'Sin codigo'}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="actions modal-footer-actions">
              <button type="button" className="btn-neutral" onClick={onCloseReservationModal}>
                Cerrar
              </button>
            </div>
          </section>
        </div>
      )}
    </main>
  );
}
