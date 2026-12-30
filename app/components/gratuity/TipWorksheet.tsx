'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Check, ChevronRight, Circle } from 'lucide-react';
import { buildWorksheet, classifyDay, latestWorkedDay } from '@/lib/tips/engine';
import type { CardDecision, DayDecisions, DayPerson, DayTile, Payout, SplitKey, StaffOption, TipCard, TipIssue, TipRules, TileState } from '@/lib/tips/types';
import { emptyDecisions, payoutTotal } from '@/lib/tips/types';
import { saveTipDecisions, useTipDecisions, useTipMonth } from '@/hooks/useTipFacts';
import { InfoTip } from '@/components/InfoTip';
import { OnTheClock } from './OnTheClock';
import { StaffPicker } from './StaffPicker';
import { TipRulesGuide } from './TipRulesGuide';

function money(cents: number): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cents / 100);
}

function dollarsToCents(value: string): number | null {
  const trimmed = value.trim().replace(/^\$/, '');
  if (!/^-?\d+(\.\d{1,2})?$/.test(trimmed)) return null;
  return Math.round(Number(trimmed) * 100);
}

const ROW_STATUS: Record<TileState, string> = {
  review: 'Review',
  confirmed: 'Confirmed',
  decide: 'Needs a decision',
  changed: 'Confirm again',
};

function groupState(states: TileState[]): TileState {
  if (states.some((state) => state === 'decide')) return 'decide';
  if (states.some((state) => state === 'changed')) return 'changed';
  if (states.length > 0 && states.every((state) => state === 'confirmed')) return 'confirmed';
  return 'review';
}

function nextPartyId(current: string, parties: DayTile[]): string | null {
  const pending = parties.filter((tile) => tile.state !== 'confirmed');
  if (!pending.length) return null;
  const start = parties.findIndex((tile) => tile.id === current);
  for (let i = 1; i <= parties.length; i++) {
    const tile = parties[(Math.max(start, 0) + i) % parties.length];
    if (tile.state !== 'confirmed') return tile.id;
  }
  return pending[0].id;
}

export function TipWorksheet({
  date,
  passcode,
  onDirty,
  readOnly = false,
}: {
  date: string;
  passcode: string;
  onDirty: (dirty: boolean) => void;
  readOnly?: boolean;
}) {
  const month = useTipMonth(date.slice(0, 7), passcode);
  const remote = useTipDecisions(date, date, passcode);
  const [draft, setDraft] = useState<DayDecisions>(emptyDecisions(date));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<'save' | 'close' | null>(null);
  const [openGroup, setOpenGroup] = useState<string | null>(null);
  const [openItem, setOpenItem] = useState<string | null>(null);
  const [clockOpen, setClockOpen] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [savedNote, setSavedNote] = useState<string | null>(null);
  const finishRef = useRef<HTMLElement>(null);

  useEffect(() => {
    setDraft(remote.days[date] ?? emptyDecisions(date));
    setError(null);
    setPending(null);
    setOpenGroup(null);
    setOpenItem(null);
    setSavedNote(null);
  }, [date]);

  useEffect(() => {
    const incoming = remote.days[date];
    if (!incoming) return;
    setDraft((current) => {
      const untouched = JSON.stringify(current) === JSON.stringify(emptyDecisions(date));
      return untouched ? incoming : current;
    });
  }, [date, remote.days]);

  const worksheet = useMemo(() => {
    if (!month.data?.rules) return null;
    const facts = month.data.days[date] ?? { tabs: [], punches: [], reservations: [] };
    return buildWorksheet(date, facts, month.data.directory, month.data.rules, draft);
  }, [month.data, date, draft]);

  useEffect(() => {
    if (!worksheet) return;
    const issues = worksheet.issues.filter((issue) => issue.kind === 'unpooled' || issue.kind === 'unmatched');
    if (openGroup === 'assign' && issues.length === 0) {
      setOpenGroup(null);
      setOpenItem(null);
    }
    if (openItem?.startsWith('issue:') && !issues.some((issue) => `issue:${issue.id}` === openItem)) {
      setOpenItem(issues[0] ? `issue:${issues[0].id}` : null);
    }
    if (openItem && !openItem.startsWith('issue:') && !worksheet.tiles.some((tile) => tile.id === openItem)) {
      setOpenItem(null);
    }
  }, [openGroup, openItem, worksheet]);

  const dirty = JSON.stringify(draft) !== JSON.stringify(remote.days[date] ?? emptyDecisions(date));
  useEffect(() => {
    onDirty(dirty);
    return () => onDirty(false);
  }, [dirty, onDirty]);

  if (month.loading || remote.loading) return <p className="text-secondary">Loading the day…</p>;
  if (month.failed) {
    return (
      <p className="text-amber-300">
        Could not load this month&apos;s tip data ({month.failed}). The file may exist but the site could not read it.
      </p>
    );
  }
  if (month.missing || !month.data || !worksheet) {
    return (
      <p className="text-secondary">
        No tip file for this month yet. The nightly export writes it, or from this machine run{' '}
        <code className="text-accent">py -3 scripts/export_tips.py</code>.
      </p>
    );
  }

  const monthFile = month.data;
  const state = classifyDay({
    date,
    monthLoaded: true,
    lastWorked: latestWorkedDay(monthFile.days),
    dayInFile: Boolean(monthFile.days[date]),
    worksheet,
    decisions: draft.closedAt ? draft : null,
  });
  const tilesLeft = worksheet.tiles.filter((tile) => tile.state !== 'confirmed');
  const canClose = (state === 'not-closed' || state === 'changed')
    && worksheet.totals.waitingCents === 0
    && worksheet.tiles.length > 0
    && tilesLeft.length === 0;
  const assigned = worksheet.cards.find((card) => card.id === 'assigned');
  const worked = new Set(worksheet.staff.filter((person) => person.worked).map((person) => person.id));
  const active = openItem && !openItem.startsWith('issue:')
    ? worksheet.tiles.find((tile) => tile.id === openItem) ?? null
    : null;
  const outside = worksheet.issues.filter((issue) => issue.kind === 'unpooled' || issue.kind === 'unmatched');
  const sourceTiles = worksheet.tiles.filter((tile) => tile.kind !== 'party');
  const partyTiles = worksheet.tiles.filter((tile) => tile.kind === 'party');
  const confirmedCount = worksheet.tiles.filter((tile) => tile.state === 'confirmed').length;
  const progress = `${confirmedCount} of ${worksheet.tiles.length} confirmed`;

  let status = 'Ready to close';
  if (state === 'no-data') status = 'No tips recorded yet';
  else if (state === 'nothing') status = 'Nothing to process';
  else if (state === 'processed') status = 'Closed';
  else if (state === 'changed') status = 'Changed since closing';
  else if (tilesLeft.some((tile) => tile.state === 'decide')) {
    const count = tilesLeft.filter((tile) => tile.state === 'decide').length;
    status = count === 1 ? '1 to decide' : `${count} to decide`;
  } else if (tilesLeft.length) {
    status = tilesLeft.length === 1 ? '1 to review' : `${tilesLeft.length} to review`;
  }

  function patch(recipe: (prev: DayDecisions) => DayDecisions) {
    setDraft((prev) => recipe({
      ...prev,
      closedAt: undefined,
      closedFingerprint: undefined,
    }));
  }

  function patchTileCard(cardId: string, next: Partial<CardDecision>) {
    if (!active || readOnly) return;
    patch((prev) => {
      const cards = { ...prev.cards };
      for (const id of active.cardIds) {
        const current = { ...(cards[id] ?? {}) };
        if (id === cardId) Object.assign(current, next);
        else if (!current.confirmedAt && !current.confirmedFingerprint) continue;
        delete current.confirmedAt;
        delete current.confirmedFingerprint;
        if (Object.keys(current).length === 0) delete cards[id];
        else cards[id] = current;
      }
      return { ...prev, cards };
    });
  }

  function assignIssue(issue: TipIssue, choice: { assignPool?: 'bar' | 'cafe'; assignEmployeeId?: string }) {
    if (readOnly) return;
    patch((prev) => ({
      ...prev,
      issues: {
        ...prev.issues,
        [issue.id]: { assignPool: choice.assignPool, assignEmployeeId: choice.assignEmployeeId },
      },
    }));
  }

  async function save(next: DayDecisions, code: string) {
    setSaving(true);
    setError(null);
    try {
      const stored = await saveTipDecisions(next, code);
      setDraft(stored);
      remote.setDays((prev) => ({ ...prev, [stored.date]: stored }));
      setPending(null);
      setSavedNote(next.closedAt ? 'Closed' : 'Draft saved');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed');
      setSavedNote(null);
    } finally {
      setSaving(false);
    }
  }

  function closeDraft(): DayDecisions | null {
    if (!worksheet || !canClose) return null;
    return {
      ...draft,
      closedAt: new Date().toISOString(),
      closedFingerprint: worksheet.fingerprint,
    };
  }

  function request(action: 'save' | 'close') {
    if (readOnly) return;
    const next = action === 'close' ? closeDraft() : draft;
    if (!next || !passcode) return;
    setPending(action);
    void save(next, passcode);
  }

  function confirmOpenTile() {
    if (readOnly || !worksheet || !active) return;
    if (active.state === 'decide' || active.state === 'confirmed') return;
    const cards = active.cardIds
      .map((id) => worksheet.cards.find((card) => card.id === id))
      .filter((card): card is TipCard => Boolean(card));
    if (cards.some((card) => card.unassignedCents !== 0)) return;
    const at = new Date().toISOString();
    patch((prev) => {
      const nextCards = { ...prev.cards };
      for (const card of cards) {
        nextCards[card.id] = {
          ...(prev.cards[card.id] ?? {}),
          confirmedAt: at,
          confirmedFingerprint: card.fingerprint,
        };
      }
      return { ...prev, cards: nextCards };
    });
    if (active.kind === 'party') {
      const remaining = partyTiles.map((tile) => (
        tile.id === active.id ? { ...tile, state: 'confirmed' as const } : tile
      ));
      const next = nextPartyId(active.id, remaining);
      setOpenGroup('parties');
      setOpenItem(next);
      if (!next) window.setTimeout(() => finishRef.current?.focus(), 0);
      return;
    }
    setOpenGroup(null);
    setOpenItem(null);
    window.setTimeout(() => finishRef.current?.focus(), 0);
  }

  function advanceAfterAssign(issueId: string) {
    const remaining = outside.filter((issue) => issue.id !== issueId);
    if (remaining[0]) {
      setOpenGroup('assign');
      setOpenItem(`issue:${remaining[0].id}`);
      return;
    }
    setOpenGroup(null);
    setOpenItem(null);
  }

  const saveState = saving
    ? (pending === 'close' ? 'Closing…' : 'Saving…')
    : error
      ? 'Save failed'
      : dirty
        ? 'Unsaved'
        : savedNote ?? (state === 'processed' ? 'Closed' : null);

  return (
    <div className="space-y-6">
      <section className="card p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-[11px] uppercase tracking-wide text-muted inline-flex items-center gap-1">
              Progress
              <InfoTip label="Progress">Each row is one review group. Confirm a group after its split is right. Unassigned money has to be placed first.</InfoTip>
            </p>
            <p className={`text-lg font-semibold mt-1 ${state === 'processed' ? 'text-accent' : state === 'changed' || tilesLeft.some((tile) => tile.state === 'decide') || outside.length ? 'text-amber-300' : 'text-foreground'}`}>
              {status}
            </p>
            {worksheet.tiles.length > 0 && (
              <p className="text-sm text-secondary mt-1" aria-live="polite">{progress}</p>
            )}
          </div>
          <div className="grid grid-cols-3 gap-4 sm:gap-6 w-full sm:w-auto">
            <Amount label="Collected" cents={worksheet.totals.collectedCents} tip="Tips and service charges recorded for this business day." />
            <Amount label="Allocated" cents={worksheet.totals.paidCents} tip="Amounts already placed on people or pools. This is not a payroll payment." />
            <Amount
              label="Unassigned"
              cents={worksheet.totals.waitingCents}
              tip="Money that still needs a decision before the day can close."
              alert={worksheet.totals.waitingCents !== 0}
            />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => setClockOpen(true)} className="px-4 py-2 rounded-full text-sm bg-overlay/5 text-foreground">
            Who was on the clock
          </button>
          <button type="button" onClick={() => setRulesOpen(true)} className="px-4 py-2 rounded-full text-sm bg-overlay/5 text-foreground">
            How tips are split
          </button>
          {saveState && <span className={`text-xs ${error ? 'text-amber-300' : 'text-secondary'}`}>{saveState}</span>}
        </div>
        {state === 'no-data' && (
          <p className="text-sm text-secondary">The nightly has not recorded tips or clock-ins for this day yet, so it stays out of the payroll totals.</p>
        )}
        {state === 'nothing' && (
          <p className="text-sm text-secondary">No tips or service charges for this day.</p>
        )}
        {remote.days[date]?.closedAt && remote.days[date]?.closedFingerprint !== worksheet.fingerprint && (
          <p className="text-sm text-amber-300">The nightly numbers changed after this day was closed. Review the groups and close it again.</p>
        )}
        {remote.note && <p className="text-sm text-amber-200/90">{remote.note}</p>}
        {error && <p className="text-sm text-amber-300" role="alert">{error}</p>}
        {readOnly && <p className="text-sm text-secondary">Read-only preview. Calculated splits only. Saved adjustments and day closures are not loaded.</p>}
      </section>

      {(outside.length > 0 || worksheet.tiles.length > 0) && (
        <section className="card overflow-hidden">
          <h2 className="sr-only">Day groups</h2>
          <ul className="divide-y divide-border">
            {outside.length > 0 && (
              <li>
                <ChecklistRow
                  title="Needs assignment"
                  detail={`${outside.length} ${outside.length === 1 ? 'item' : 'items'}`}
                  amount={outside.reduce((sum, issue) => sum + issue.cents, 0)}
                  status="Needs a decision"
                  tone="decide"
                  open={openGroup === 'assign'}
                  onToggle={() => {
                    const open = openGroup === 'assign';
                    setOpenGroup(open ? null : 'assign');
                    setOpenItem(open ? null : `issue:${outside[0].id}`);
                  }}
                />
                {openGroup === 'assign' && (
                  <ul className="border-t border-border/60 bg-overlay/5">
                    {outside.map((issue) => {
                      const id = `issue:${issue.id}`;
                      const open = openItem === id;
                      return (
                        <li key={id}>
                          <ChecklistRow
                            title={issue.message}
                            amount={issue.cents}
                            status="Needs a decision"
                            tone="decide"
                            open={open}
                            nested
                            onToggle={() => setOpenItem(open ? null : id)}
                          />
                          {open && (
                            <div className="px-4 pb-4 sm:px-8">
                              <OutsideRow
                                issue={issue}
                                staff={worksheet.staff}
                                readOnly={readOnly}
                                onAssign={(choice) => {
                                  assignIssue(issue, choice);
                                  advanceAfterAssign(issue.id);
                                }}
                              />
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </li>
            )}
            {sourceTiles.map((tile) => {
              const open = openGroup === tile.id;
              return (
                <li key={tile.id}>
                  <ChecklistRow
                    title={tile.title}
                    detail={tile.parts.length ? tile.parts.map((part) => `${part.label} ${money(part.cents)}`).join(' · ') : tile.subtitle}
                    amount={tile.totalCents}
                    status={ROW_STATUS[tile.state]}
                    tone={tile.state}
                    open={open}
                    onToggle={() => {
                      setOpenGroup(open ? null : tile.id);
                      setOpenItem(open ? null : tile.id);
                    }}
                  />
                  {open && (
                    <TileDetail
                      key={tile.id}
                      tile={tile}
                      cards={tile.cardIds
                        .map((id) => worksheet.cards.find((card) => card.id === id))
                        .filter((card): card is TipCard => Boolean(card))}
                      issues={worksheet.issues}
                      decisions={draft.cards}
                      rules={monthFile.rules}
                      staff={worksheet.staff}
                      worked={worked}
                      readOnly={readOnly}
                      onClock={() => setClockOpen(true)}
                      onConfirm={confirmOpenTile}
                      onPatch={patchTileCard}
                    />
                  )}
                </li>
              );
            })}
            {partyTiles.length > 0 && (
              <li>
                <ChecklistRow
                  title="Parties"
                  detail={`${partyTiles.filter((tile) => tile.state === 'confirmed').length} of ${partyTiles.length} confirmed`}
                  amount={partyTiles.reduce((sum, tile) => sum + tile.totalCents, 0)}
                  status={ROW_STATUS[groupState(partyTiles.map((tile) => tile.state))]}
                  tone={groupState(partyTiles.map((tile) => tile.state))}
                  open={openGroup === 'parties'}
                  onToggle={() => {
                    const open = openGroup === 'parties';
                    setOpenGroup(open ? null : 'parties');
                    setOpenItem(null);
                  }}
                />
                {openGroup === 'parties' && (
                  <ul className="border-t border-border/60 bg-overlay/5">
                    {partyTiles.map((tile) => {
                      const open = openItem === tile.id;
                      return (
                        <li key={tile.id}>
                          <ChecklistRow
                            title={tile.title}
                            detail={tile.subtitle}
                            amount={tile.totalCents}
                            status={ROW_STATUS[tile.state]}
                            tone={tile.state}
                            open={open}
                            nested
                            onToggle={() => setOpenItem(open ? null : tile.id)}
                          />
                          {open && (
                            <TileDetail
                              key={tile.id}
                              tile={tile}
                              cards={tile.cardIds
                                .map((id) => worksheet.cards.find((card) => card.id === id))
                                .filter((card): card is TipCard => Boolean(card))}
                              issues={worksheet.issues}
                              decisions={draft.cards}
                              rules={monthFile.rules}
                              staff={worksheet.staff}
                              worked={worked}
                              readOnly={readOnly}
                              onClock={() => setClockOpen(true)}
                              onConfirm={confirmOpenTile}
                              onPatch={patchTileCard}
                            />
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </li>
            )}
          </ul>
        </section>
      )}

      {assigned && assigned.moneyInCents !== 0 && (
        <p className="text-sm text-secondary">
          Paid to one person, not pooled: {money(assigned.moneyInCents)}. That amount is in the day totals and does not pay the 10% tip-out.
        </p>
      )}

      <section
        ref={finishRef}
        tabIndex={-1}
        className="card p-4 sm:p-5 space-y-4 outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
      >
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-foreground">Day balance</h2>
            <p className="text-sm text-secondary mt-1">
              Collected {money(worksheet.totals.collectedCents)} · Allocated {money(worksheet.totals.paidCents)}
              {worksheet.totals.waitingCents !== 0 && (
                <span className="text-amber-300"> · Unassigned {money(worksheet.totals.waitingCents)}</span>
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {!readOnly && dirty && state !== 'processed' && (
              <button type="button" onClick={() => request('save')} disabled={saving} className="px-4 py-2 rounded-full text-sm bg-overlay/5 text-foreground disabled:opacity-40">
                {saving && pending !== 'close' ? 'Saving…' : 'Save draft'}
              </button>
            )}
            <button
              type="button"
              onClick={() => request('close')}
              disabled={readOnly || saving || !canClose}
              className={`px-4 py-2 rounded-full text-sm disabled:opacity-40 ${canClose && !readOnly ? 'bg-accent text-accent-foreground' : 'bg-overlay/5 text-foreground'}`}
            >
              {saving && pending === 'close' ? 'Closing…' : state === 'processed' ? 'Closed' : 'Close day'}
            </button>
          </div>
        </div>
        {!canClose && (state === 'not-closed' || state === 'changed') && (
          <p className="text-sm text-amber-300">
            {outside.length || worksheet.totals.waitingCents !== 0
              ? 'Unassigned money is still open above.'
              : `${tilesLeft.length} ${tilesLeft.length === 1 ? 'group' : 'groups'} still need a confirmation.`}
          </p>
        )}
        {worksheet.people.length > 0 && (
          <DayTotals people={worksheet.people} staff={worksheet.staff} rules={monthFile.rules} />
        )}
      </section>

      <OnTheClock
        open={clockOpen}
        onClose={() => setClockOpen(false)}
        date={date}
        punches={worksheet.punches}
        parties={worksheet.parties}
        daypartHour={worksheet.daypartHour}
      />
      <TipRulesGuide open={rulesOpen} onClose={() => setRulesOpen(false)} rules={monthFile.rules} />
    </div>
  );
}

function ChecklistRow({
  title,
  detail,
  amount,
  status,
  tone,
  open,
  nested,
  onToggle,
}: {
  title: string;
  detail?: string;
  amount: number;
  status: string;
  tone: TileState;
  open: boolean;
  nested?: boolean;
  onToggle: () => void;
}) {
  const Icon = tone === 'confirmed' ? Check : tone === 'review' ? Circle : AlertTriangle;
  const color = tone === 'confirmed' ? 'text-accent' : tone === 'review' ? 'text-secondary' : 'text-amber-300';
  return (
    <button
      type="button"
      aria-expanded={open}
      onClick={onToggle}
      className={`w-full flex items-start gap-3 py-3 text-left hover:bg-overlay/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/40 ${nested ? 'px-6 sm:px-8' : 'px-4 sm:px-5'}`}
    >
      <Icon className={`w-5 h-5 mt-0.5 shrink-0 ${color}`} aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="block font-semibold text-foreground">{title}</span>
        {detail && <span className="block text-sm text-secondary mt-0.5">{detail}</span>}
        <span className={`block text-xs mt-1 ${color}`}>{status}</span>
      </span>
      <span className="tabular-nums font-semibold text-foreground shrink-0">{money(amount)}</span>
      <ChevronRight className={`w-4 h-4 mt-1 shrink-0 text-secondary transition-transform ${open ? 'rotate-90' : ''}`} aria-hidden />
    </button>
  );
}

const DEPT_LABEL: Record<string, string> = {
  bar: 'Bar',
  cafe: 'Cafe',
  floor: 'Floor',
  kitchen: 'Kitchen',
  coordinator: 'Parties',
  other: 'Other',
};

const DEPT_ORDER = ['bar', 'cafe', 'floor', 'kitchen', 'coordinator', 'other'];

const totalCols = 'grid grid-cols-[minmax(0,1fr)_4.5rem_4.5rem_4.5rem] sm:grid-cols-[minmax(0,1fr)_7.5rem_7.5rem_7.5rem] items-center gap-x-2 sm:gap-x-3';

function DayTotals({
  people,
  staff,
  rules,
}: {
  people: DayPerson[];
  staff: StaffOption[];
  rules: TipRules;
}) {
  const departments = useMemo(() => groupDayTotals(people, staff, rules), [people, staff, rules]);
  return (
    <details className="group/totals">
      <summary className="cursor-pointer text-lg font-semibold text-foreground mb-3 inline-flex items-center gap-1.5 list-none [&::-webkit-details-marker]:hidden">
        <ChevronRight className="w-4 h-4 shrink-0 transition-transform group-open/totals:rotate-90" />
        Day totals
        <InfoTip label="Day totals">Service charge and gratuity after the worksheet split, grouped by department and role. Expand a row to see people.</InfoTip>
      </summary>
      <div className={`${totalCols} text-xs text-muted pb-2`}>
        <span />
        <span className="text-right">Service charge</span>
        <span className="text-right">Gratuity</span>
        <span className="text-right">Total</span>
      </div>
      {departments.map((department) => (
        <details key={department.id} className="group/dept border-t border-border/60">
          <summary className={`${totalCols} py-2 cursor-pointer font-semibold text-foreground list-none [&::-webkit-details-marker]:hidden`}>
            <span className="inline-flex items-center gap-2 min-w-0">
              <ChevronRight className="w-4 h-4 shrink-0 transition-transform group-open/dept:rotate-90" />
              <span className="truncate">{department.label}</span>
              <span className="text-xs font-normal text-muted">{department.people} {department.people === 1 ? 'person' : 'people'}</span>
            </span>
            <MoneyCells service={department.service} gratuity={department.gratuity} strong />
          </summary>
          <div className="pb-1">
            {department.roles.map((role) => (
              <details key={role.label} className="group/role">
                <summary className={`${totalCols} py-1.5 cursor-pointer text-sm text-foreground list-none [&::-webkit-details-marker]:hidden`}>
                  <span className="inline-flex items-center gap-2 min-w-0 pl-6">
                    <ChevronRight className="w-3.5 h-3.5 shrink-0 transition-transform group-open/role:rotate-90" />
                    <span className="truncate">{role.label}</span>
                    <span className="text-xs text-muted">{role.people.length}</span>
                  </span>
                  <MoneyCells service={role.service} gratuity={role.gratuity} />
                </summary>
                {role.people.map((person) => (
                  <div key={person.employeeId} className={`${totalCols} py-1 text-sm`}>
                    <span className="pl-14 text-foreground truncate">{person.name}</span>
                    <MoneyCells service={person.serviceChargeCents} gratuity={person.gratuityCents} />
                  </div>
                ))}
              </details>
            ))}
          </div>
        </details>
      ))}
    </details>
  );
}

function MoneyCells({ service, gratuity, strong }: { service: number; gratuity: number; strong?: boolean }) {
  const weight = strong ? 'font-semibold' : '';
  return (
    <div className="contents">
      <span className={`text-right tabular-nums ${weight}`}>{money(service)}</span>
      <span className={`text-right tabular-nums ${weight}`}>{money(gratuity)}</span>
      <span className={`text-right tabular-nums text-accent ${weight}`}>{money(service + gratuity)}</span>
    </div>
  );
}

function groupDayTotals(people: DayPerson[], staff: StaffOption[], rules: TipRules) {
  const byId = new Map(staff.map((person) => [person.id, person]));
  const roleOrder = new Map<string, string[]>();
  for (const [pool, roles] of Object.entries(rules.pools)) roleOrder.set(pool, roles);
  const buckets = new Map<string, Map<string, DayPerson[]>>();
  for (const person of people) {
    const home = roleHome(byId.get(person.employeeId), rules);
    const roles = buckets.get(home.dept) ?? new Map<string, DayPerson[]>();
    const list = roles.get(home.role) ?? [];
    list.push(person);
    roles.set(home.role, list);
    buckets.set(home.dept, roles);
  }
  return DEPT_ORDER.filter((id) => buckets.has(id)).map((id) => {
    const roles = [...(buckets.get(id)?.entries() ?? [])];
    const order = roleOrder.get(id) ?? [];
    roles.sort((a, b) => {
      const ai = order.indexOf(a[0]);
      const bi = order.indexOf(b[0]);
      return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi) || a[0].localeCompare(b[0]);
    });
    const roleRows = roles.map(([label, members]) => {
      members.sort((a, b) => (b.serviceChargeCents + b.gratuityCents) - (a.serviceChargeCents + a.gratuityCents) || a.name.localeCompare(b.name));
      return {
        label,
        people: members,
        service: members.reduce((sum, person) => sum + person.serviceChargeCents, 0),
        gratuity: members.reduce((sum, person) => sum + person.gratuityCents, 0),
      };
    });
    return {
      id,
      label: DEPT_LABEL[id] ?? id,
      people: roleRows.reduce((sum, role) => sum + role.people.length, 0),
      service: roleRows.reduce((sum, role) => sum + role.service, 0),
      gratuity: roleRows.reduce((sum, role) => sum + role.gratuity, 0),
      roles: roleRows,
    };
  });
}

function roleHome(person: StaffOption | undefined, rules: TipRules): { dept: string; role: string } {
  const roles = person?.roles ?? [];
  if (!roles.length) return { dept: 'other', role: 'No clock-in' };
  const hours = new Map<string, { ms: number; start: number }>();
  for (const shift of person?.shifts ?? []) {
    const start = Date.parse(shift.in);
    const end = Date.parse(shift.out);
    const current = hours.get(shift.role) ?? { ms: 0, start: Number.POSITIVE_INFINITY };
    if (Number.isFinite(start) && Number.isFinite(end)) current.ms += Math.max(0, end - start);
    if (Number.isFinite(start) && start < current.start) current.start = start;
    hours.set(shift.role, current);
  }
  const [role] = [...roles].sort((a, b) => {
    const left = hours.get(a);
    const right = hours.get(b);
    return (right?.ms ?? 0) - (left?.ms ?? 0) || (left?.start ?? 0) - (right?.start ?? 0) || a.localeCompare(b);
  });
  for (const [pool, list] of Object.entries(rules.pools)) {
    if ((list ?? []).includes(role)) return { dept: pool, role };
  }
  return { dept: 'other', role };
}

function Amount({ label, cents, tip, alert }: { label: string; cents: number; tip?: string; alert?: boolean }) {
  return (
    <div>
      <p className="text-[11px] uppercase tracking-wide text-muted inline-flex items-center gap-1">
        {label}
        {tip ? <InfoTip label={label}>{tip}</InfoTip> : null}
      </p>
      <p className={`text-lg font-semibold mt-1 tabular-nums ${alert ? 'text-amber-300' : 'text-foreground'}`}>{money(cents)}</p>
    </div>
  );
}

function sectionTitle(card: TipCard): string {
  if (card.id === 'bar') return 'Bartenders and servers (90%)';
  if (card.id === 'floor') return 'Floor staff (10%)';
  if (card.id === 'cafe') return 'Cafe staff (90%)';
  if (card.id === 'kitchen') return 'Kitchen (10%)';
  return card.title;
}

function poolAccent(cardId: string): string {
  if (cardId === 'bar') return 'border-l-amber-400';
  if (cardId === 'floor') return 'border-l-sky-400';
  if (cardId === 'cafe') return 'border-l-emerald-400';
  if (cardId === 'kitchen') return 'border-l-rose-400';
  return 'border-l-border';
}

function poolRoles(card: TipCard, rules: TipRules): string[] {
  if (card.id === 'bar') return rules.pools.bar ?? [];
  if (card.id === 'floor') return rules.pools.floor ?? [];
  if (card.id === 'cafe') return rules.pools.cafe ?? [];
  if (card.id === 'kitchen') return rules.pools.kitchen ?? [];
  return [];
}

const SPLIT_TITLE: Record<SplitKey, string> = {
  coordinators: 'Coordinators (60%)',
  support: 'Kitchen and floor (40%)',
  bartenders: 'Bartenders',
};

const SPLIT_ACCENT: Record<SplitKey, { bar: string; box: string }> = {
  coordinators: { bar: 'border-l-violet-400', box: 'border-violet-400/70 bg-violet-400/15' },
  support: { bar: 'border-l-sky-400', box: 'border-sky-400/70 bg-sky-400/15' },
  bartenders: { bar: 'border-l-amber-400', box: 'border-amber-400/70 bg-amber-400/15' },
};

function splitRoles(key: SplitKey, rules: TipRules): string[] {
  if (key === 'coordinators') return rules.pools.coordinator ?? [];
  if (key === 'support') return [...(rules.pools.floor ?? []), ...(rules.pools.kitchen ?? [])];
  return rules.partyBartenderRoles ?? [];
}

function SectionHeader({
  title,
  cents,
  accent,
  actionLabel,
  onAction,
}: {
  title: string;
  cents: number;
  accent: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className={`flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-t border-border/80 pt-4 pl-3 border-l-4 ${accent}`}>
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 min-w-0">
        <h3 className="text-lg font-semibold text-foreground">{title}</h3>
        {onAction && actionLabel && (
          <button type="button" onClick={onAction} className="text-sm text-accent underline underline-offset-2">
            {actionLabel}
          </button>
        )}
      </div>
      <p className="text-lg font-semibold tabular-nums text-foreground">{money(cents)}</p>
    </div>
  );
}

function SubtotalBoxes({ party }: { party: TipCard }) {
  const boxes: { label: string; cents: number; className: string; note?: string }[] = [
    { label: 'Service charge', cents: party.serviceChargeCents, className: 'border-emerald-400/70 bg-emerald-400/15' },
    { label: 'Additional gratuity', cents: party.gratuityCents, className: 'border-fuchsia-400/70 bg-fuchsia-400/15' },
    { label: 'Bar sales', cents: party.facts?.barSalesCents ?? 0, className: 'border-border bg-overlay/10', note: 'Not part of the total' },
  ];
  for (const split of party.splits ?? []) {
    boxes.push({ label: SPLIT_TITLE[split.key], cents: split.cents, className: SPLIT_ACCENT[split.key].box });
  }
  return (
    <div className="space-y-3">
      {party.facts?.window && <p className="text-sm text-secondary text-center">{party.facts.window}</p>}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
        {boxes.map((box) => (
          <div key={box.label} className={`rounded-xl border px-3 py-2 ${box.className}`}>
            <p className="text-[11px] uppercase tracking-wide text-foreground/80">{box.label}</p>
            <p className="text-xl font-semibold tabular-nums text-foreground mt-1">{money(box.cents)}</p>
            {box.note && <p className="text-[11px] text-muted mt-0.5">{box.note}</p>}
          </div>
        ))}
      </div>
    </div>
  );
}

function returnedPhrase(card: TipCard): string | null {
  if (card.id === 'floor') return 'returned to bar';
  if (card.id === 'kitchen') return 'returned to cafe';
  return null;
}

function TileDetail({
  tile,
  cards,
  issues,
  decisions,
  rules,
  staff,
  worked,
  readOnly,
  onClock,
  onConfirm,
  onPatch,
}: {
  tile: DayTile;
  cards: TipCard[];
  issues: TipIssue[];
  decisions: Record<string, CardDecision>;
  rules: TipRules;
  staff: StaffOption[];
  worked: Set<string>;
  readOnly: boolean;
  onClock: () => void;
  onConfirm: () => void;
  onPatch: (cardId: string, patch: Partial<CardDecision>) => void;
}) {
  const [openSwap, setOpenSwap] = useState<SplitKey | null>(null);
  const [openEdit, setOpenEdit] = useState<string | null>(null);
  const party = cards.find((card) => card.kind === 'party') ?? null;
  const pools = cards.filter((card) => card.kind !== 'party');
  const source = cards.find((card) => card.id === 'bar' || card.id === 'cafe');
  const unassigned = cards.reduce((sum, card) => sum + card.unassignedCents, 0);
  const notices = issues.filter((issue) => cards.some((card) => (
    issue.id.endsWith(`:${card.id}`) || issue.id.startsWith(`tag:${card.id}:`)
  )));
  const partyDecision = party ? decisions[party.id] : undefined;

  return (
    <section className="px-4 pb-5 sm:px-5 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button type="button" onClick={onClock} className="text-sm text-secondary hover:text-foreground">Who was on the clock</button>
      </div>
      <div className="space-y-1">
        {source?.breakdown && <p className="text-sm text-secondary">{source.breakdown}</p>}
      </div>
      {party && <SubtotalBoxes party={party} />}
      {cards.flatMap((card) => card.notes).map((note) => (
        <p key={note} className="text-xs text-secondary text-center">{note}</p>
      ))}
      {notices.map((issue) => <p key={issue.id} className="text-sm text-amber-300 text-center">{issue.message}</p>)}

      {pools.map((card) => (
        <div key={card.id} className="space-y-2">
          <SectionHeader
            title={sectionTitle(card)}
            cents={card.moneyInCents}
            accent={poolAccent(card.id)}
            actionLabel={readOnly ? undefined : openEdit === card.id ? 'Hide changes' : 'Make changes'}
            onAction={readOnly ? undefined : () => setOpenEdit((current) => current === card.id ? null : card.id)}
          />
          <PayoutList card={card} worked={worked} returnedLabel={returnedPhrase(card)} />
          {openEdit === card.id && (
            <EditAmounts
              card={card}
              decision={decisions[card.id]}
              staff={staff}
              roles={poolRoles(card, rules)}
              onPatch={(next) => onPatch(card.id, next)}
            />
          )}
        </div>
      ))}

      {party && (party.splits ?? []).map((split) => {
        const selected = partyDecision?.[split.key] ?? party.roster?.[split.key] ?? [];
        return (
          <div key={split.key} className="space-y-2">
            <SectionHeader
              title={SPLIT_TITLE[split.key]}
              cents={split.cents}
              accent={SPLIT_ACCENT[split.key].bar}
              actionLabel={readOnly ? undefined : openSwap === split.key ? 'Hide list' : 'Swap out employees'}
              onAction={readOnly ? undefined : () => setOpenSwap((current) => current === split.key ? null : split.key)}
            />
            <p className="text-xs text-muted pl-3">{split.hint}</p>
            {openSwap === split.key && (
              <div className="pl-3">
                <StaffPicker
                  staff={staff}
                  roles={splitRoles(split.key, rules)}
                  selected={selected}
                  onToggle={(id) => toggleList(split.key, id, selected, (next) => onPatch(party.id, next))}
                />
              </div>
            )}
            {split.people.length === 0 && split.cents > 0 && <p className="text-sm text-amber-300 pl-3">Pick who gets this.</p>}
            {split.people.map((person) => (
              <div key={person.employeeId} className="flex items-baseline justify-between gap-3 text-sm pl-3">
                <span className="text-foreground">
                  {person.name}
                  {!worked.has(person.employeeId) && <span className="block text-xs text-amber-300">Did not work this day</span>}
                </span>
                <span className="tabular-nums">{money(person.cents)}</span>
              </div>
            ))}
          </div>
        );
      })}

      {cards.filter((card) => card.unassignedCents !== 0).map((card) => (
        <p key={card.id} className="text-sm text-amber-300 text-center">
          Unassigned {money(card.unassignedCents)} in {sectionTitle(card)}. This has to be placed before it can be confirmed.
        </p>
      ))}

      {cards.length > 0 && (
        <div className="flex justify-center">
          <button
            type="button"
            onClick={onConfirm}
            disabled={readOnly || unassigned !== 0 || tile.state === 'decide' || tile.state === 'confirmed'}
            className="px-4 py-2 rounded-full text-sm bg-accent text-accent-foreground disabled:opacity-40"
          >
            {tile.state === 'confirmed' ? 'Confirmed' : tile.state === 'changed' ? 'Confirm again' : 'Confirm & next'}
          </button>
        </div>
      )}
    </section>
  );
}

function PayoutList({ card, worked, returnedLabel }: { card: TipCard; worked: Set<string>; returnedLabel?: string | null }) {
  const returned = new Set((card.returned ?? []).map((row) => row.employeeId));
  if (card.payouts.length === 0) return <p className="text-sm text-muted text-center">Nobody is on this yet.</p>;
  return (
    <table className="w-full text-sm">
      <tbody>
        {card.payouts.map((row) => (
          <tr key={row.employeeId} className="border-t border-border/60">
            <td className="py-1.5 text-foreground">
              {row.name}
              {returnedLabel && returned.has(row.employeeId) && <span className="block text-xs text-secondary">{returnedLabel}</span>}
              {!worked.has(row.employeeId) && <span className="block text-xs text-amber-300">Did not work this day</span>}
            </td>
            <td className="py-1.5 text-right tabular-nums">{money(payoutTotal(row))}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function OutsideRow({
  issue,
  staff,
  readOnly,
  onAssign,
}: {
  issue: TipIssue;
  staff: StaffOption[];
  readOnly: boolean;
  onAssign: (choice: { assignPool?: 'bar' | 'cafe'; assignEmployeeId?: string }) => void;
}) {
  const [picking, setPicking] = useState(false);
  return (
    <div className="rounded-xl border border-amber-400/40 p-4 space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <p className="text-sm text-foreground">{issue.message}</p>
        <p className="text-sm font-semibold tabular-nums">{money(issue.cents)}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {issue.employeeId ? (
          <button type="button" disabled={readOnly} className="px-3 py-1.5 rounded-full text-xs bg-accent text-accent-foreground disabled:opacity-40" onClick={() => onAssign({ assignEmployeeId: issue.employeeId })}>
            Assign
          </button>
        ) : (
          <button type="button" disabled={readOnly} className="px-3 py-1.5 rounded-full text-xs bg-accent text-accent-foreground disabled:opacity-40" onClick={() => setPicking((value) => !value)}>
            Assign
          </button>
        )}
        <button type="button" disabled={readOnly} className="px-3 py-1.5 rounded-full text-xs bg-overlay/5 text-foreground disabled:opacity-40" onClick={() => onAssign({ assignPool: 'bar' })}>Bar pool</button>
        <button type="button" disabled={readOnly} className="px-3 py-1.5 rounded-full text-xs bg-overlay/5 text-foreground disabled:opacity-40" onClick={() => onAssign({ assignPool: 'cafe' })}>Cafe pool</button>
        <span className="text-xs text-muted">A pool pays the 10% tip-out. Paying the person does not.</span>
      </div>
      {picking && !issue.employeeId && (
        <StaffPicker staff={staff} selected={[]} onToggle={(id) => onAssign({ assignEmployeeId: id })} />
      )}
    </div>
  );
}

function EditAmounts({
  card,
  decision,
  staff,
  roles,
  onPatch,
}: {
  card: TipCard;
  decision: CardDecision | undefined;
  staff: StaffOption[];
  roles: string[];
  onPatch: (patch: Partial<CardDecision>) => void;
}) {
  const [adding, setAdding] = useState(false);
  return (
    <div className="space-y-3">
      {card.payouts.map((row) => (
        <AdjustRow
          key={row.employeeId}
          row={row}
          onRemove={() => onPatch({
            removed: [...new Set([...(decision?.removed ?? []), row.employeeId])],
            added: (decision?.added ?? []).filter((id) => id !== row.employeeId),
          })}
          onOverride={(cents, reason) => onPatch({
            overrides: [
              ...(decision?.overrides ?? []).filter((item) => item.employeeId !== row.employeeId),
              { employeeId: row.employeeId, cents, reason },
            ],
          })}
        />
      ))}
      <button type="button" onClick={() => setAdding((value) => !value)} className="text-sm text-accent">
        {adding ? 'Hide employee list' : 'Add someone'}
      </button>
      {adding && (
        <StaffPicker
          staff={staff}
          roles={roles}
          selected={decision?.added ?? []}
          onToggle={(id) => onPatch({
            added: [...new Set([...(decision?.added ?? []), id])],
            removed: (decision?.removed ?? []).filter((item) => item !== id),
          })}
        />
      )}
    </div>
  );
}

function AdjustRow({
  row,
  onRemove,
  onOverride,
}: {
  row: Payout;
  onRemove: () => void;
  onOverride: (cents: number, reason: string) => void;
}) {
  const [amount, setAmount] = useState((payoutTotal(row) / 100).toFixed(2));
  const [reason, setReason] = useState('');
  const [blocked, setBlocked] = useState<string | null>(null);
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-foreground w-40">{row.name}</span>
        <input value={amount} onChange={(event) => { setAmount(event.target.value); setBlocked(null); }} className="w-24 rounded-lg bg-background/40 border border-border px-2 py-1 text-sm" aria-label={`Amount for ${row.name}`} />
        <input value={reason} placeholder="Reason" onChange={(event) => { setReason(event.target.value); setBlocked(null); }} className="flex-1 min-w-[10rem] rounded-lg bg-background/40 border border-border px-2 py-1 text-sm" />
        <button
          type="button"
          className="text-xs text-accent"
          onClick={() => {
            const cents = dollarsToCents(amount);
            if (cents === null) {
              setBlocked('Enter a dollar amount.');
              return;
            }
            if (!reason.trim()) {
              setBlocked('Add a reason.');
              return;
            }
            onOverride(cents, reason.trim());
            setBlocked(null);
          }}
        >
          Apply
        </button>
        <button type="button" className="text-xs text-secondary" onClick={onRemove}>Remove</button>
      </div>
      {blocked && <p className="text-xs text-amber-300">{blocked}</p>}
    </div>
  );
}

function toggleList(
  field: 'coordinators' | 'support' | 'bartenders',
  id: string,
  current: string[],
  onPatch: (patch: Partial<CardDecision>) => void,
) {
  const next = current.includes(id) ? current.filter((item) => item !== id) : [...current, id];
  onPatch({ [field]: next });
}
