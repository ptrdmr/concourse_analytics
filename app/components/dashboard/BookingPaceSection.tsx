'use client';

import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { InfoTip } from '@/components/InfoTip';
import { useBookingPace } from '@/hooks/useBookingPace';
import { useUrlParams } from '@/hooks/useUrlFilters';
import { paceChanges, paceMonths } from '@/lib/reservation-changes';
import {
  addDays,
  alignedCompareDate,
  buildPaceSeries,
  compareAsOf,
  daysBetween,
  defaultDayRange,
  historyCoverageFor,
  snapshotNotice,
  listRows,
  monthEnd,
  monthLabel,
  paceTotals,
  paymentsForMonth,
  shortDate,
  targetGaps,
  type PaceGrain,
  type PaceListRow,
  type PacePayment,
  type PacePoint,
  type TargetGap,
} from '@/lib/booking-pace';
import { formatCurrency, formatNumber } from '@/lib/format';
import { formatPctChange, pctChange, RESERVATION_GROUPS } from '@/lib/reservations';

const THIS_YEAR = '#22c55e';
const LAST_YEAR = '#94a3b8';

const GROUP_LABEL = new Map(RESERVATION_GROUPS.map((group) => [group.id, group.label]));
const GROUP_COLOR = new Map(RESERVATION_GROUPS.map((group) => [group.id, group.color]));

function groupLabel(id: string | null): string {
  if (!id) return 'Other';
  return GROUP_LABEL.get(id) || id;
}

function statusLabel(status: string): string {
  if (status === 'booked') return 'Booked';
  if (status === 'completed') return 'Happened';
  if (status === 'unredeemed') return 'Not redeemed';
  if (status === 'cancelled') return 'Cancelled';
  return 'No date';
}

function PaceChart({
  title,
  data,
  focusKey,
  compareKey,
  aheadKey,
  focusName,
  compareName,
  aheadName,
  fullMonth,
  grain = 'week',
  formatValue,
  formatAxis,
  expanded = false,
  dayParties,
  onOpenDay,
}: {
  title: string;
  data: PacePoint[];
  focusKey: string;
  compareKey: string;
  aheadKey: string;
  focusName: string;
  compareName: string;
  aheadName?: string;
  fullMonth: boolean;
  grain?: PaceGrain;
  formatValue: (value: number) => string;
  formatAxis?: (value: number) => string;
  expanded?: boolean;
  dayParties?: DayPartyLookup;
  onOpenDay?: (point: PacePoint) => void;
}) {
  const [pinned, setPinned] = useState<{ point: PacePoint; x: number; y: number } | null>(null);
  const tick = expanded ? 13 : 11;
  const axisInterval = grain === 'week'
    ? (expanded ? 2 : 'preserveStartEnd')
    : grain === 'month'
      ? (data.length > 18 && !expanded ? 'preserveStartEnd' : 0)
      : 'preserveStartEnd';

  useEffect(() => {
    setPinned(null);
  }, [data]);

  useEffect(() => {
    if (!pinned) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPinned(null);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [pinned]);

  const pinPayload = pinned ? seriesPayload(pinned.point, { focusKey, compareKey, aheadKey, focusName, compareName, aheadName, fullMonth }) : null;

  return (
    <>
      <h3 className={expanded ? 'text-lg font-semibold text-foreground' : 'text-sm font-medium text-foreground mb-3'}>{title}</h3>
      <div
        className={`relative ${expanded ? 'h-[calc(100vh-9rem)]' : 'h-64'}`}
        onMouseDown={dayParties ? (event) => event.stopPropagation() : undefined}
        onClick={dayParties ? (event) => event.stopPropagation() : undefined}
      >
        <ResponsiveContainer width="100%" height="100%">
          <LineChart
            data={data}
            margin={{ top: 8, right: expanded ? 24 : 8, left: 0, bottom: 0 }}
            onClick={dayParties ? (state) => {
              const point = state?.activePayload?.[0]?.payload as PacePoint | undefined;
              if (!point?.focusDay || state.chartX == null || state.chartY == null) return;
              setPinned({ point, x: state.chartX, y: state.chartY });
            } : undefined}
          >
            <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
            <XAxis
              dataKey="label"
              tick={{ fill: '#a3a3a3', fontSize: tick }}
              interval={axisInterval}
              minTickGap={grain === 'day' ? (expanded ? 8 : 24) : undefined}
            />
            <YAxis tick={{ fill: '#a3a3a3', fontSize: tick }} width={expanded ? 72 : 44} tickFormatter={(v) => (formatAxis || formatValue)(Number(v))} />
            {dayParties ? (
              <Tooltip
                active={pinned ? false : undefined}
                content={(props) => (
                  <DayPartiesTooltip
                    active={props.active}
                    payload={props.payload}
                    formatValue={formatValue}
                  />
                )}
              />
            ) : (
              <Tooltip
                formatter={(value, name) => [formatValue(Number(value ?? 0)), String(name)]}
                labelFormatter={(label, items) => {
                  const row = items?.[0]?.payload as PacePoint | undefined;
                  return row?.hint || String(label ?? '');
                }}
                contentStyle={{ background: '#171717', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 8 }}
                labelStyle={{ color: '#a3a3a3', fontSize: 12 }}
              />
            )}
            <Legend />
            <Line type="monotone" dataKey={focusKey} name={focusName} stroke={THIS_YEAR} strokeWidth={expanded ? 2.5 : 2} dot={false} connectNulls={false} />
            {compareName && <Line type="monotone" dataKey={compareKey} name={compareName} stroke={LAST_YEAR} strokeWidth={expanded ? 2.5 : 2} dot={false} connectNulls={false} />}
            {fullMonth && (
              <Line type="monotone" dataKey={aheadKey} name={aheadName || `${compareName} rest of month`} stroke={LAST_YEAR} strokeWidth={expanded ? 2.5 : 2} strokeDasharray="6 4" dot={false} connectNulls={false} />
            )}
          </LineChart>
        </ResponsiveContainer>
        {pinned && pinPayload && (
          <div
            className="absolute z-40"
            style={{ left: pinned.x, top: Math.max(8, pinned.y - 12), transform: 'translate(12px, -100%)' }}
            onClick={(event) => event.stopPropagation()}
          >
            <DayPartiesTooltip
              active
              pinned
              payload={pinPayload}
              formatValue={formatValue}
              onOpenDay={onOpenDay}
            />
          </div>
        )}
      </div>
    </>
  );
}

function seriesPayload(
  point: PacePoint,
  series: {
    focusKey: string;
    compareKey: string;
    aheadKey: string;
    focusName: string;
    compareName: string;
    aheadName?: string;
    fullMonth: boolean;
  },
) {
  const rows: { name: string; value: number | null; color: string }[] = [
    { name: series.focusName, value: point[series.focusKey as keyof PacePoint] as number | null, color: THIS_YEAR },
    { name: series.compareName, value: point[series.compareKey as keyof PacePoint] as number | null, color: LAST_YEAR },
  ];
  if (series.fullMonth) {
    rows.push({
      name: series.aheadName || `${series.compareName} rest of month`,
      value: point[series.aheadKey as keyof PacePoint] as number | null,
      color: LAST_YEAR,
    });
  }
  return rows
    .filter((row) => row.name && row.value != null)
    .map((row) => ({ ...row, payload: point }));
}

function PaceChartCard(props: {
  title: string;
  data: PacePoint[];
  focusKey: string;
  compareKey: string;
  aheadKey: string;
  focusName: string;
  compareName: string;
  aheadName?: string;
  fullMonth: boolean;
  grain?: PaceGrain;
  formatValue: (value: number) => string;
  formatAxis?: (value: number) => string;
  dayParties?: DayPartyLookup;
}) {
  const [open, setOpen] = useState(false);
  const [inspected, setInspected] = useState<PacePoint | null>(null);

  useEffect(() => {
    if (!open && !inspected) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (inspected) setInspected(null);
      else setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = previous;
    };
  }, [open, inspected]);

  return (
    <>
      <div
        className="card p-4 sm:p-5 text-left cursor-pointer hover:border-accent/40 transition-colors"
        role="button"
        tabIndex={0}
        aria-label={`Enlarge ${props.title}`}
        onClick={() => setOpen(true)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            setOpen(true);
          }
        }}
      >
        <PaceChart {...props} onOpenDay={props.dayParties ? setInspected : undefined} />
        <p className="text-xs text-muted mt-2">
          {props.dayParties ? 'Hover a day, then click it to keep that day. Click here to enlarge.' : 'Click to enlarge'}
        </p>
      </div>
      {open && createPortal(
        <div className="fixed inset-0 z-[110] p-3 sm:p-6" role="dialog" aria-modal="true" aria-label={props.title}>
          <div className="absolute inset-0 bg-black/75" onClick={() => setOpen(false)} aria-hidden="true" />
          <div className="relative h-full bg-[var(--color-card)] border border-[var(--color-border)] rounded-xl shadow-xl flex flex-col p-4 sm:p-6">
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="absolute top-4 right-4 p-2 rounded-lg text-secondary hover:text-foreground hover:bg-overlay/5"
              aria-label="Close"
            >
              <X className="w-5 h-5" />
            </button>
            <div className="pr-12 flex-1 min-h-0">
              <PaceChart {...props} expanded onOpenDay={props.dayParties ? setInspected : undefined} />
            </div>
          </div>
        </div>,
        document.body,
      )}
      {inspected && props.dayParties && (
        <DayPartiesModal
          point={inspected}
          lookup={props.dayParties}
          onClose={() => setInspected(null)}
        />
      )}
    </>
  );
}

interface DayPartyLookup {
  focusName: string;
  compareName: string;
  focusRows: PacePayment[];
  compareRows: PacePayment[];
}

function bookedOn(rows: PacePayment[], day: string | undefined): PaceListRow[] {
  if (!day) return [];
  return listRows(rows).filter((row) => row.paid === day);
}

function DayPartiesTooltip({
  active,
  payload,
  formatValue,
  onOpenDay,
  pinned = false,
}: {
  active?: boolean;
  payload?: ReadonlyArray<{ name?: unknown; value?: unknown; color?: string; payload?: PacePoint }>;
  formatValue: (value: number) => string;
  onOpenDay?: (point: PacePoint) => void;
  pinned?: boolean;
}) {
  if (!active || !payload?.length) return null;
  const point = payload[0]?.payload;
  if (!point) return null;
  return (
    <div
      className="rounded-lg border border-white/10 bg-[#171717] px-3 py-2 text-xs shadow-lg"
      onClick={(event) => event.stopPropagation()}
      onMouseDown={(event) => event.stopPropagation()}
    >
      <div className="text-muted mb-1">{point.hint || point.label}</div>
      {payload.map((item) => (
        <div key={String(item.name)} className="flex items-center gap-2 py-0.5">
          <span className="inline-block w-2 h-2 rounded-full" style={{ background: item.color }} />
          <span className="text-secondary">{String(item.name)}</span>
          <span className="ml-auto font-mono text-foreground">{formatValue(Number(item.value ?? 0))}</span>
        </div>
      ))}
      {pinned && point.focusDay && onOpenDay ? (
        <button
          type="button"
          className="mt-2 w-full rounded-md bg-white/10 px-2 py-1.5 text-foreground hover:bg-white/15"
          onClick={(event) => {
            event.stopPropagation();
            onOpenDay(point);
          }}
        >
          Parties booked this day
        </button>
      ) : (
        point.focusDay && <div className="mt-2 text-muted">Click to keep this day</div>
      )}
    </div>
  );
}

function DayPartiesModal({
  point,
  lookup,
  onClose,
}: {
  point: PacePoint;
  lookup: DayPartyLookup;
  onClose: () => void;
}) {
  const focus = bookedOn(lookup.focusRows, point.focusDay);
  const compare = bookedOn(lookup.compareRows, point.compareDay);

  return createPortal(
    <div className="fixed inset-0 z-[120] p-3 sm:p-6 flex items-center justify-center" role="dialog" aria-modal="true" aria-label="Parties booked this day">
      <div className="absolute inset-0 bg-black/75" onClick={onClose} aria-hidden="true" />
      <div className="relative w-full max-w-3xl max-h-[85vh] overflow-hidden bg-[var(--color-card)] border border-[var(--color-border)] rounded-xl shadow-xl flex flex-col">
        <div className="flex items-start justify-between gap-4 px-5 pt-5 pb-3">
          <div>
            <h3 className="text-lg font-semibold text-foreground">Parties booked {point.label}</h3>
            <p className="text-xs text-muted mt-1">First deposit paid that day, for this event month.</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-secondary hover:text-foreground hover:bg-overlay/5"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 px-5 pb-5 overflow-y-auto">
          <PartyDayColumn
            name={lookup.focusName}
            date={point.focusDay}
            color={THIS_YEAR}
            rows={focus}
          />
          {lookup.compareName && <PartyDayColumn
            name={lookup.compareName}
            date={point.compareDay}
            color={LAST_YEAR}
            rows={compare}
          />}
        </div>
      </div>
    </div>,
    document.body,
  );
}

function PartyDayColumn({
  name,
  date,
  color,
  rows,
}: {
  name: string;
  date?: string;
  color: string;
  rows: PaceListRow[];
}) {
  return (
    <div className="min-w-0">
      <div className="flex items-baseline gap-2 mb-2">
        <span className="inline-block w-2.5 h-2.5 rounded-full" style={{ background: color }} />
        <span className="text-sm font-medium text-foreground">{name}</span>
        <span className="text-xs text-muted">{date ? shortDate(date) : ''}</span>
        <span className="ml-auto text-xs text-muted">{rows.length}</span>
      </div>
      {rows.length === 0 ? (
        <p className="text-sm text-muted">No parties booked this day.</p>
      ) : (
        <ul className="space-y-1.5">
          {rows.map((row, index) => (
            <li key={`${row.party}-${row.event}-${index}`} className="flex items-baseline justify-between gap-3 text-sm">
              <span className="truncate text-foreground">{row.party}</span>
              <span className="shrink-0 text-secondary">{row.type}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function BookingPaceSection({ posThrough }: { posThrough: string | null }) {
  const { data, loading, error } = useBookingPace();
  const { get, replaceParams } = useUrlParams();
  const month = get('month');
  const [compareYear, setCompareYear] = useState<number | null>(null);
  const [fullMonth, setFullMonth] = useState(true);
  const [grain, setGrain] = useState<PaceGrain>('week');
  const [dayRange, setDayRange] = useState<[string, string] | null>(null);

  const calendar = useMemo(() => data?.payments.length && data.dataThrough
    ? paceMonths(data.payments, data.dataThrough) : null, [data]);
  const months = calendar?.choices ?? [];
  const focusMonth = month && months.includes(month) ? month : calendar?.next;
  const focusYear = focusMonth ? Number(focusMonth.slice(0, 4)) : 0;
  const otherYears = months.filter(key => key.slice(5) === focusMonth?.slice(5) && calendar?.observed.has(key))
    .map(key => Number(key.slice(0, 4))).filter(year => year < focusYear).reverse();
  const selectedCompare = compareYear != null && otherYears.includes(compareYear)
    ? compareYear
    : (otherYears.includes(focusYear - 1) ? focusYear - 1 : null);
  const dayDefault = data?.dataThrough && focusMonth
    ? defaultDayRange(data.dataThrough, focusMonth)
    : null;
  const activeDayRange = dayRange ?? dayDefault;
  const dayStart = activeDayRange?.[0] ?? null;
  const dayEnd = activeDayRange?.[1] ?? null;

  const view = useMemo(() => {
    if (!data || !focusMonth || !data.dataThrough) return null;
    const asOf = data.dataThrough;
    const focusRows = paymentsForMonth(data.payments, focusMonth, asOf);
    const compareMonth = selectedCompare != null
      ? `${selectedCompare}-${focusMonth.slice(5, 7)}`
      : null;
    const cutoff = selectedCompare != null ? compareAsOf(asOf, focusMonth, selectedCompare) : null;
    const throughMonth = (year: number) => monthEnd(`${year}-${focusMonth.slice(5, 7)}`);
    let compareThrough = selectedCompare != null ? throughMonth(selectedCompare) : null;
    if (cutoff && compareThrough && cutoff > compareThrough) compareThrough = cutoff;
    if (grain === 'day' && dayEnd && selectedCompare != null && compareThrough) {
      const alignedEnd = alignedCompareDate(dayEnd, focusMonth, selectedCompare);
      if (alignedEnd > compareThrough) compareThrough = alignedEnd;
    }
    const compareRows = compareMonth && cutoff
      ? paymentsForMonth(data.payments, compareMonth, cutoff)
      : [];
    const compareAll = compareMonth && compareThrough
      ? paymentsForMonth(data.payments, compareMonth, compareThrough)
      : [];
    const focus = paceTotals(focusRows);
    const compare = paceTotals(compareRows);
    const changes = cutoff ? paceChanges(focusRows, compareRows, addDays(asOf, -6), addDays(cutoff, -6)) : null;
    const seriesOptions = {
      fullMonth: grain === 'day' ? Boolean(dayEnd && dayEnd > asOf) : fullMonth,
      grain,
      range: dayStart && dayEnd ? [dayStart, dayEnd] as [string, string] : undefined,
    };
    const series = selectedCompare != null && cutoff
      ? buildPaceSeries(focusRows, compareAll, focusMonth, selectedCompare, asOf, cutoff, seriesOptions)
      : buildPaceSeries(focusRows, [], focusMonth, focusYear, asOf, asOf, seriesOptions);
    const targets = selectedCompare != null && cutoff
      ? [targetGaps(focus, compareAll, selectedCompare, focusMonth, cutoff)]
      : [];
    const byGroup = new Map<string, { focus: PacePayment[]; compare: PacePayment[] }>();
    for (const row of focusRows) {
      const key = row.group || 'other';
      const bucket = byGroup.get(key) || { focus: [], compare: [] };
      bucket.focus.push(row);
      byGroup.set(key, bucket);
    }
    for (const row of compareRows) {
      const key = row.group || 'other';
      const bucket = byGroup.get(key) || { focus: [], compare: [] };
      bucket.compare.push(row);
      byGroup.set(key, bucket);
    }
    const order = [...RESERVATION_GROUPS.map((group) => group.id), 'other'];
    const groups = order
      .filter((id) => byGroup.has(id))
      .map((id) => {
        const bucket = byGroup.get(id)!;
        return {
          id,
          label: groupLabel(id === 'other' ? null : id),
          color: GROUP_COLOR.get(id) || '#a3a3a3',
          focus: paceTotals(bucket.focus),
          compare: paceTotals(bucket.compare),
        };
      });
    return {
      asOf,
      changes,
      cutoff,
      focus,
      compare,
      series,
      groups,
      targets,
      list: listRows(focusRows),
      focusRows,
      compareRows: compareAll,
    };
  }, [data, focusMonth, focusYear, selectedCompare, fullMonth, grain, dayStart, dayEnd]);

  if (loading) {
    return (
      <section className="card p-5">
        <div className="text-secondary animate-pulse">Loading booking pace...</div>
      </section>
    );
  }

  if (error || !data || !view || !focusMonth) {
    return (
      <section className="card p-5">
        <h2 className="text-lg font-semibold text-foreground inline-flex items-center gap-1.5">
          Booking pace
          <InfoTip label="Booking pace">Deposits toward an event month, compared at the same cutoff last year. First deposits count parties; dollar totals are deposits collected.</InfoTip>
        </h2>
        <p className="text-sm text-muted mt-1">{error
          ? 'Booking pace could not be loaded.'
          : 'No dated payment export is available. Counts and deposits are unknown.'}</p>
      </section>
    );
  }

  const focusName = String(focusYear);
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Los_Angeles' });
  const compareName = selectedCompare != null ? String(selectedCompare) : '';
  const showAhead = !!compareName && (grain === 'day' ? Boolean(dayEnd && dayEnd > view.asOf) : fullMonth);
  const plottedRange: [string, string] | null = dayStart && dayEnd ? [dayStart, dayEnd] : null;

  function setDayBound(index: 0 | 1, value: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !dayStart || !dayEnd) return;
    const next: [string, string] = [dayStart, dayEnd];
    next[index] = value;
    if (next[0] > next[1]) next[index === 0 ? 1 : 0] = value;
    setDayRange(next);
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-col lg:flex-row lg:items-end gap-4">
        <div className="flex-1">
          <h2 className="text-lg font-semibold text-foreground inline-flex items-center gap-1.5">
            Booking pace
            <InfoTip label="Booking pace">
              Compare deposits at the same point relative to the event month.
              {view.cutoff && ` ${compareSentence(focusMonth, compareName, view.asOf, view.cutoff)}`}
            </InfoTip>
          </h2>
          <p className="text-sm text-muted mt-1">
            {monthLabel(focusMonth)} events · Deposits through {view.asOf}
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <label className="flex flex-col gap-1 text-xs text-muted">
            Event month
            <select
              value={focusMonth}
              onChange={(event) => {
                replaceParams({ month: event.target.value });
                setCompareYear(null);
                setDayRange(null);
              }}
              className="rounded-lg bg-background/40 border border-border px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-accent/40"
            >
              {[...months].reverse().map((key) => (
                <option key={key} value={key}>{monthLabel(key)}</option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs text-muted">
            Compare with
            <select
              value={selectedCompare ?? ''}
              disabled={!otherYears.length}
              onChange={(event) => setCompareYear(Number(event.target.value))}
              className="rounded-lg bg-background/40 border border-border px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-accent/40"
            >
              {!otherYears.includes(focusYear - 1) && <option value="">{focusYear - 1} unavailable</option>}
              {otherYears.map((year) => (
                <option key={year} value={year}>{year}</option>
              ))}
            </select>
          </label>
          <div className="flex flex-col gap-1 text-xs text-muted">
            <span id="pace-grain-label">By</span>
            <div role="group" aria-labelledby="pace-grain-label" className="inline-flex rounded-lg border border-border overflow-hidden">
              {(['day', 'week', 'month'] as const).map((id) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={grain === id}
                  onClick={() => setGrain(id)}
                  className={`px-3 py-2 text-sm capitalize ${
                    grain === id
                      ? 'bg-accent/20 text-accent'
                      : 'text-secondary hover:bg-overlay/5 hover:text-foreground'
                  }`}
                >
                  {id}
                </button>
              ))}
            </div>
          </div>
          {grain === 'day' && plottedRange && (
            <>
              <label className="flex flex-col gap-1 text-xs text-muted">
                From
                <input
                  type="date"
                  value={plottedRange[0]}
                  onChange={(event) => setDayBound(0, event.target.value)}
                  className="rounded-lg bg-background/40 border border-border px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-accent/40"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs text-muted">
                Through
                <input
                  type="date"
                  value={plottedRange[1]}
                  onChange={(event) => setDayBound(1, event.target.value)}
                  className="rounded-lg bg-background/40 border border-border px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-accent/40"
                />
              </label>
              {dayRange != null && (
                <button
                  type="button"
                  onClick={() => setDayRange(null)}
                  className="self-end pb-2 text-xs text-accent hover:underline"
                >
                  Reset
                </button>
              )}
            </>
          )}
          {grain !== 'day' && (
            <label className="flex items-center gap-2 text-xs text-muted self-end pb-2">
              <input
                type="checkbox"
                checked={fullMonth}
                onChange={(event) => setFullMonth(event.target.checked)}
                className="accent-accent"
              />
              Show full month
            </label>
          )}
        </div>
      </div>

      <div className="text-sm text-secondary space-y-1" role="status">
        {month && month !== focusMonth && <p>Requested month unavailable. Showing {monthLabel(focusMonth)}.</p>}
        {!calendar?.observed.has(focusMonth) && <p>No event records for this month. Zeros mean no recorded deposits, not confirmed absence of bookings.</p>}
        {!view.cutoff && <p>No data for this month in {focusYear - 1}. No comparison shown.</p>}
        {!posThrough ? <p>POS cutoff unavailable; payment freshness is unverified.</p>
          : posThrough !== view.asOf && <p>Payments through {view.asOf} do not match POS through {posThrough}. Business review pace is unavailable for that cutoff.</p>}
        <p>{snapshotNotice({
          dbStatus: data.dbStatus,
          dbAsOf: data.dbAsOf,
          paymentsThrough: view.asOf,
          today,
        }).text}{' '}{historyFootnote(data.history, selectedCompare, focusMonth)}</p>
      </div>
      {data.unknownEvent.count > 0 && (
        <p className="text-xs text-muted">
          {formatNumber(data.unknownEvent.count)} deposits ({formatCurrency(data.unknownEvent.amount)}) have no event date, so they are not on this chart.
        </p>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Kpi label="First deposits" value={formatNumber(view.focus.events)} compare={view.cutoff ? view.compare.events : undefined} current={view.focus.events} name={compareName} tip="One count per party when its first deposit is paid for this event month." />
        <Kpi label="Deposit dollars" value={money(view.focus.dollars)} compare={view.cutoff ? view.compare.dollars : undefined} current={view.focus.dollars} name={compareName} tip="All deposits collected for this event month, including later payments. Not earned revenue." />
        {view.cutoff && <>
          <Kpi label={`${compareName} first deposits`} value={formatNumber(view.compare.events)} />
          <Kpi label={`${compareName} dollars`} value={money(view.compare.dollars)} />
        </>}
      </div>

      {view.changes && view.cutoff && (
        <PaceExplanation changes={view.changes} asOf={view.asOf} cutoff={view.cutoff}
          events={view.focus.events - view.compare.events} dollars={view.focus.dollars - view.compare.dollars} />
      )}

      {view.targets.length > 0 && (
        <div className="card overflow-x-auto">
          <h3 className="text-sm font-medium text-foreground px-4 pt-4 inline-flex items-center gap-1.5">
            Earlier years&apos; recorded deposits
            <InfoTip label="Earlier years' recorded deposits">“To match” is the gap between {focusName} deposits and each year’s recorded total at the date shown.</InfoTip>
          </h3>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-muted border-b border-border">
                <th className="px-4 py-3 font-medium">Year</th>
                <th className="px-4 py-3 font-medium text-right">At this point</th>
                <th className="px-4 py-3 font-medium text-right">By {shortDate(`${focusMonth}-01`)}</th>
                <th className="px-4 py-3 font-medium text-right">To match that</th>
                <th className="px-4 py-3 font-medium text-right">Full month</th>
                <th className="px-4 py-3 font-medium text-right">To match that</th>
              </tr>
            </thead>
            <tbody>
              {view.targets.map((target) => (
                <tr key={target.year} className="border-b border-border/60">
                  <td className="px-4 py-2.5">{target.year}</td>
                  <AimCell totals={target.atPoint} />
                  <AimCell totals={target.atMonthStart} />
                  <AimCell totals={target.toMatchStart} />
                  <AimCell totals={target.atMonthEnd} />
                  <AimCell totals={target.toMatchEnd} />
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="flex items-center gap-1.5">
        <h3 className="text-sm font-medium text-foreground">Pace charts</h3>
        <InfoTip label="Pace charts">Each line is a running total by paid date. Click a chart to enlarge it. On the daily first-deposit chart, hover a day, then click it to list parties booked that day.</InfoTip>
      </div>
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <PaceChartCard
          title="Cumulative deposit dollars"
          data={view.series}
          focusKey="focusDollars"
          compareKey="compareDollars"
          aheadKey="compareAheadDollars"
          focusName={focusName}
          compareName={compareName}
          aheadName={grain === 'day' ? `${compareName} after ${shortDate(view.asOf)}` : undefined}
          fullMonth={showAhead}
          grain={grain}
          formatValue={(value) => formatCurrency(value)}
          formatAxis={(value) => (value >= 1000 ? `$${Math.round(value / 1000)}k` : formatCurrency(value))}
        />
        <PaceChartCard
          title="Cumulative first deposits"
          data={view.series}
          focusKey="focusEvents"
          compareKey="compareEvents"
          aheadKey="compareAheadEvents"
          focusName={focusName}
          compareName={compareName}
          aheadName={grain === 'day' ? `${compareName} after ${shortDate(view.asOf)}` : undefined}
          fullMonth={showAhead}
          grain={grain}
          formatValue={(value) => formatNumber(value)}
          dayParties={grain === 'day' ? {
            focusName,
            compareName,
            focusRows: view.focusRows,
            compareRows: view.compareRows,
          } : undefined}
        />
      </div>
      <p className="text-xs text-muted -mt-2">
        {compareName ? seriesFootnote(grain, fullMonth, view.asOf, plottedRange, compareName, focusMonth) : 'Cumulative totals by payment date.'}
      </p>

      <div className="card overflow-x-auto">
        <div className="px-4 pt-4 pb-1 flex items-center gap-1.5">
          <h3 className="text-sm font-medium text-foreground">By reservation group</h3>
          <InfoTip label="By reservation group">First deposits and deposit dollars for this event month, split by reservation family. Comparison columns use the same cutoff.</InfoTip>
        </div>
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-muted border-b border-border">
              <th className="px-4 py-3 font-medium">Group</th>
              <th className="px-4 py-3 font-medium text-right">{focusName} first deposits</th>
              <th className="px-4 py-3 font-medium text-right">{focusName} dollars</th>
              {compareName && <>
                <th className="px-4 py-3 font-medium text-right">{compareName} first deposits</th>
                <th className="px-4 py-3 font-medium text-right">{compareName} dollars</th>
              </>}
            </tr>
          </thead>
          <tbody>
            {view.groups.map((group) => (
              <tr key={group.id} className="border-b border-border/60">
                <td className="px-4 py-2.5">
                  <span className="inline-block w-2.5 h-2.5 rounded-full mr-2" style={{ background: group.color }} />
                  {group.label}
                </td>
                <td className="px-4 py-2.5 text-right font-mono">{formatNumber(group.focus.events)}</td>
                <td className="px-4 py-2.5 text-right font-mono">{formatCurrency(group.focus.dollars)}</td>
                {compareName && <>
                  <td className="px-4 py-2.5 text-right font-mono text-secondary">{formatNumber(group.compare.events)}</td>
                  <td className="px-4 py-2.5 text-right font-mono text-secondary">{formatCurrency(group.compare.dollars)}</td>
                </>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="card overflow-x-auto max-h-[32rem] overflow-y-auto">
        <div className="px-4 pt-4 pb-1 flex items-center gap-1.5">
          <h3 className="text-sm font-medium text-foreground">Deposit list</h3>
          <InfoTip label="Deposit list">Each row is a deposit paid toward this event month. Status is booked, happened, not redeemed, cancelled, or no date.</InfoTip>
        </div>
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-card">
            <tr className="text-left text-xs text-muted border-b border-border">
              <th className="px-4 py-3 font-medium">Party</th>
              <th className="px-4 py-3 font-medium">Paid</th>
              <th className="px-4 py-3 font-medium">Event</th>
              <th className="px-4 py-3 font-medium">Type</th>
              <th className="px-4 py-3 font-medium">Status</th>
              <th className="px-4 py-3 font-medium text-right">Amount</th>
            </tr>
          </thead>
          <tbody>
            {view.list.map((row, index) => (
              <tr key={`${row.party}-${row.paid}-${row.event}-${index}`} className="border-b border-border/60">
                <td className="px-4 py-2">{row.party}{row.conflict ? ' *' : ''}</td>
                <td className="px-4 py-2 font-mono text-secondary">{row.paid}</td>
                <td className="px-4 py-2 font-mono text-secondary">{row.event}</td>
                <td className="px-4 py-2">{row.type}</td>
                <td className="px-4 py-2 text-secondary">{statusLabel(row.status)}</td>
                <td className="px-4 py-2 text-right font-mono">{formatCurrency(row.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted">A star marks a party whose booked date, close-out, and typed name disagree.</p>
    </section>
  );
}

const dollarsFormatter = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const money = (value: number) => dollarsFormatter.format(value);

function PaceExplanation({ changes, asOf, cutoff, events, dollars }: {
  changes: ReturnType<typeof paceChanges>;
  asOf: string;
  cutoff: string;
  events: number;
  dollars: number;
}) {
  const { parties, cents, recent, previousRecent } = changes;
  return (
    <div className="card p-4 text-sm space-y-1">
      <h3 className="font-semibold">Change through {asOf} vs {cutoff}</h3>
      <p>First deposits, not confirmed bookings: {events > 0 ? '+' : ''}{formatNumber(events)}. {parties
        ? `Largest count change: ${parties.type} (${formatNumber(parties.current)} vs ${formatNumber(parties.previous)}).`
        : 'Counts unchanged by type.'}</p>
      <p>Deposits: {dollars >= 0.005 ? '+' : ''}{money(Math.round(dollars * 100) / 100)}. {cents
        ? `Largest dollar change: ${cents.type} (${money(cents.current / 100)} vs ${money(cents.previous / 100)}).`
        : 'Deposits unchanged by type.'}</p>
      <p className="text-secondary">In the seven days ending at each cutoff: {recent.parties} first payments
        {' '}and {money(recent.cents / 100)} in total deposits vs {previousRecent.parties} and {money(previousRecent.cents / 100)}.
        {' '}These differences describe payment timing, not the cause of the change.</p>
    </div>
  );
}

function AimCell({ totals }: { totals: TargetGap['atPoint'] }) {
  return (
    <td className="px-4 py-2.5 text-right font-mono text-secondary">
      <div>{formatNumber(totals.events)} parties</div>
      <div>{formatCurrency(totals.dollars)}</div>
    </td>
  );
}

function historyFootnote(
  coverage: { source: string; from: string | null; to: string | null }[] | undefined,
  year: number | null,
  focusMonth: string,
): string {
  if (year == null) return '';
  const kind = historyCoverageFor(coverage, year, focusMonth);
  if (kind === 'partial') {
    const from = (coverage || []).find((item) => item.from)?.from;
    return `${year} before ${from ? shortDate(from) : 'the history window'} is only partly rebuilt, so that comparison is partial.`;
  }
  if (kind === 'rebuilt') {
    return `${year} party deposits use 17hats paid dates matched to POS accounts.`;
  }
  return '';
}

function seriesFootnote(
  grain: PaceGrain,
  fullMonth: boolean,
  asOf: string,
  range: [string, string] | null,
  compareName: string,
  focusMonth: string,
): string {
  if (grain === 'day' && range) {
    const ahead = range[1] > asOf ? ` Dashed line is ${compareName} after ${shortDate(asOf)}.` : '';
    return `Each day from ${shortDate(range[0])} through ${shortDate(range[1])}. Totals stay cumulative, so deposits paid before the window are included.${ahead}`;
  }
  if (grain === 'month') {
    const eventEnd = monthEnd(focusMonth);
    if (fullMonth && asOf < eventEnd) {
      return `Each point is a month-end. Solid lines stop at ${shortDate(asOf)}. Dashed lines are what that year still booked through the end of the month.`;
    }
    const last = asOf < eventEnd ? shortDate(asOf) : shortDate(eventEnd);
    return `Each point is a month-end. The last point is ${last}.`;
  }
  return fullMonth
    ? `Solid lines stop at ${shortDate(asOf)}. Dashed lines are what that year still booked, by paid date, through the end of the month.`
    : `Weeks before the month starts. The last point is ${shortDate(asOf)}.`;
}

function compareSentence(focusMonth: string, compareName: string, asOf: string, cutoff: string): string {
  const lag = daysBetween(asOf, `${focusMonth}-01`);
  const monthName = monthLabel(focusMonth).replace(/ \d{4}$/, '');
  if (lag > 0) {
    return `${compareName} stops at ${shortDate(cutoff)}, ${lag} days before ${monthName} ${compareName}.`;
  }
  return `${compareName} includes deposits paid through ${shortDate(cutoff)}.`;
}

function Kpi({
  label,
  value,
  compare,
  current,
  name,
  tip,
}: {
  label: string;
  value: string;
  compare?: number;
  current?: number;
  name?: string;
  tip?: string;
}) {
  const change = compare != null && current != null ? pctChange(compare, current) : null;
  return (
    <div className="card p-5">
      <div className="text-sm text-secondary mb-1 inline-flex items-center gap-1">
        {label}
        {tip ? <InfoTip label={label}>{tip}</InfoTip> : null}
      </div>
      <div className="text-2xl font-bold font-mono text-gradient">{value}</div>
      {change != null && (
        <div className={`text-xs font-mono mt-1 ${change >= 0 ? 'text-accent' : 'text-red-400'}`}>
          {formatPctChange(change)} vs {name}
        </div>
      )}
    </div>
  );
}
