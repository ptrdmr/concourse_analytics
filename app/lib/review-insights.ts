import { rollup, type Kind, type Review, type Span } from './review';

const moneyFmt = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const money = (cents: number) => moneyFmt.format(cents / 100);
const signed = (cents: number) => (cents > 0 ? '+' : '') + money(cents);

export const PUBLIC_GROUPS = ['Cafe', 'Bar', 'Bowling', 'Parties', 'Leagues', 'Other'] as const;
export const HOLIDAY_NAMES = [
  'Christmas Day',
  'Christmas Day (observed)',
  'Columbus Day',
  'Independence Day',
  'Independence Day (observed)',
  'Juneteenth National Independence Day',
  'Juneteenth National Independence Day (observed)',
  'Labor Day',
  'Martin Luther King Jr. Day',
  'Memorial Day',
  "New Year's Day",
  "New Year's Day (observed)",
  'Thanksgiving Day',
  'Veterans Day',
  'Veterans Day (observed)',
  "Washington's Birthday",
] as const;
const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const KINDS = ['week', 'month', 'quarter', 'year'] as const;
const CODES = [
  'streak', 'reversal', 'record', 'weekday_count', 'holiday', 'mix',
  'weekday_pattern', 'shape', 'busy_day', 'quiet_day', 'closed', 'momentum', 'traffic_food',
] as const;

const holidaySet = new Set<string>(HOLIDAY_NAMES);
const groupSet = new Set<string>(PUBLIC_GROUPS);
const codeSet = new Set<string>(CODES);

const same = (a: Span, b: Span) => a[0] === b[0] && a[1] === b[1];
const iso = (value: unknown) =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const integer = (value: unknown): value is number => Number.isSafeInteger(value);
const spanOk = (value: unknown): value is Span =>
  Array.isArray(value) && value.length === 2 && iso(value[0]) && iso(value[1]) && value[0] <= value[1];

function holidaysOk(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((name) => typeof name === 'string' && holidaySet.has(name));
}

function factOk(fact: unknown): boolean {
  if (!fact || typeof fact !== 'object' || Array.isArray(fact)) return false;
  const row = fact as Record<string, unknown>;
  if (typeof row.code !== 'string' || !codeSet.has(row.code)) return false;
  const keys = Object.keys(row).sort().join(',');
  switch (row.code) {
    case 'streak':
      return keys === 'code,count,direction,group' && integer(row.count) && row.count >= 2 &&
        (row.direction === 'up' || row.direction === 'down') &&
        (row.group === null || (typeof row.group === 'string' && groupSet.has(row.group)));
    case 'reversal':
      return keys === 'code,count,group' && integer(row.count) && row.count >= 3 &&
        (row.group === null || (typeof row.group === 'string' && groupSet.has(row.group)));
    case 'record':
      return keys === 'code,scope,since' &&
        (row.scope === 'all' || row.scope === 'slot' || row.scope === 'since') &&
        (row.since === null || iso(row.since));
    case 'weekday_count':
      return keys === 'averageCents,code,now,then,weekday' && integer(row.weekday) &&
        row.weekday >= 0 && row.weekday <= 6 && integer(row.now) && integer(row.then) &&
        row.now >= 0 && row.then >= 0 && row.now !== row.then &&
        integer(row.averageCents) && row.averageCents >= 0;
    case 'holiday':
      return keys === 'code,now,then' && holidaysOk(row.now) && holidaysOk(row.then);
    case 'mix':
      return keys === 'code,group,share,shareThen' && typeof row.group === 'string' &&
        groupSet.has(row.group) && finite(row.share) && finite(row.shareThen);
    case 'weekday_pattern':
      return keys === 'code,down,weekday,weeks' && integer(row.weekday) &&
        row.weekday >= 0 && row.weekday <= 6 && integer(row.down) && integer(row.weeks) &&
        row.weeks >= 3 && row.down >= 0 && row.down <= row.weeks;
    case 'shape':
      return keys === 'changePct,code' && finite(row.changePct);
    case 'busy_day':
    case 'quiet_day':
      return keys === 'code,date,salesCents,weekday' && iso(row.date) &&
        integer(row.weekday) && row.weekday >= 0 && row.weekday <= 6 && integer(row.salesCents);
    case 'closed':
      return keys === 'code,now,then' && integer(row.now) && integer(row.then) &&
        row.now >= 0 && row.then >= 0 && row.now !== row.then;
    case 'momentum':
      return keys === 'code,first,last,mid' && finite(row.first) && finite(row.mid) && finite(row.last);
    case 'traffic_food':
      return keys === 'code,foodNow,foodThen,gamesNow,gamesThen' &&
        finite(row.gamesNow) && finite(row.gamesThen) && integer(row.foodNow) && integer(row.foodThen) &&
        row.gamesNow >= 0 && row.gamesThen >= 0;
    default:
      return false;
  }
}

export function readInsight(
  review: Review, kind: Kind, period: Span, comparison: Span,
) {
  const key = kind.toLowerCase();
  if (!KINDS.includes(key as (typeof KINDS)[number])) return null;
  const insight = review.insights?.[key];
  if (!insight || insight.coverage !== 'complete') return null;
  if (!spanOk(insight.period) || !spanOk(insight.comparison) || !Array.isArray(insight.facts))
    return null;
  if (!same(insight.period, period) || !same(insight.comparison, comparison)) return null;
  if (!insight.facts.every(factOk) || insight.facts.length > 8) return null;
  if (!review.days || !rollup(review, period) || !rollup(review, comparison)) return null;
  return insight;
}

function noun(kind: Kind) {
  const key = kind.toLowerCase();
  return key === 'week' || key === 'month' || key === 'quarter' || key === 'year' ? key : 'period';
}

function holidayList(names: string[]) {
  return names.length ? names.join(', ') : 'none';
}

function pct(value: number) {
  return `${value > 0 ? '+' : ''}${value.toFixed(1)}%`;
}

export function insightNotes(review: Review, kind: Kind, period: Span, comparison: Span) {
  const insight = readInsight(review, kind, period, comparison);
  if (!insight) return { lead: [] as string[], more: [] as string[] };
  const notes: string[] = [];
  const unit = noun(kind);
  const rank = [
    'streak', 'reversal', 'record', 'weekday_count', 'holiday', 'mix',
    'traffic_food', 'weekday_pattern', 'shape', 'busy_day', 'quiet_day', 'closed', 'momentum',
  ];
  const facts = [...insight.facts].sort(
    (a, b) => rank.indexOf(String(a.code)) - rank.indexOf(String(b.code)),
  );
  for (const fact of facts) {
    if (fact.code === 'streak') {
      const subject = fact.group ? String(fact.group) : 'Net sales';
      notes.push(`${subject} ${fact.direction} vs last year for ${fact.count} ${unit}s in a row.`);
    } else if (fact.code === 'reversal') {
      const subject = fact.group ? String(fact.group) : 'Net sales';
      notes.push(`${subject} up vs last year after ${fact.count} ${unit}s down.`);
    } else if (fact.code === 'record') {
      if (fact.scope === 'all')
        notes.push(`Highest ${unit} net sales among complete ${unit}s in this snapshot.`);
      else if (fact.scope === 'slot')
        notes.push(`Highest matching ${unit} net sales among complete periods in this snapshot.`);
      else if (typeof fact.since === 'string')
        notes.push(`Highest ${unit} net sales since ${fact.since}.`);
    } else if (fact.code === 'weekday_count') {
      const day = WEEKDAYS[Number(fact.weekday)];
      notes.push(
        `${fact.now} ${day}s vs ${fact.then} in the comparison. Average ${day} sales ${money(Number(fact.averageCents))} for context; this is not a measured loss.`,
      );
    } else if (fact.code === 'holiday') {
      notes.push(
        `Holidays this ${unit}: ${holidayList(fact.now as string[])}. Comparison: ${holidayList(fact.then as string[])}.`,
      );
    } else if (fact.code === 'mix') {
      notes.push(
        `${fact.group} was ${Number(fact.share).toFixed(0)}% of sales, vs ${Number(fact.shareThen).toFixed(0)}% in the comparison.`,
      );
    } else if (fact.code === 'weekday_pattern') {
      const day = WEEKDAYS[Number(fact.weekday)];
      notes.push(`${day}s were at least 10% below the paired comparison day in ${fact.down} of ${fact.weeks} weeks.`);
    } else if (fact.code === 'shape') {
      const change = Number(fact.changePct);
      notes.push(
        change < 0
          ? `Last ten days averaged ${Math.abs(change).toFixed(0)}% below the first ten.`
          : `Last ten days averaged ${change.toFixed(0)}% above the first ten.`,
      );
    } else if (fact.code === 'busy_day') {
      notes.push(`Highest day ${fact.date}: ${money(Number(fact.salesCents))}.`);
    } else if (fact.code === 'quiet_day') {
      notes.push(`Lowest open day ${fact.date}: ${money(Number(fact.salesCents))}.`);
    } else if (fact.code === 'closed') {
      notes.push(`${fact.now} closed days vs ${fact.then} in the comparison.`);
    } else if (fact.code === 'momentum') {
      notes.push(
        `Last three ${unit}s vs last year: ${pct(Number(fact.first))}, then ${pct(Number(fact.mid))}, then ${pct(Number(fact.last))}.`,
      );
    } else if (fact.code === 'traffic_food') {
      notes.push(
        `Bowling games ${Number(fact.gamesNow).toFixed(0)} vs ${Number(fact.gamesThen).toFixed(0)}; Cafe sales ${money(Number(fact.foodNow))} vs ${money(Number(fact.foodThen))}.`,
      );
    }
  }
  return { lead: notes.slice(0, 2), more: notes.slice(2) };
}

type LaborSlice = {
  covered: number;
  days: number;
  labor: number;
  matched: number;
  pct: number | null;
};

export function laborCostSales(now: LaborSlice, then: LaborSlice | null) {
  if (!then) return { ok: false as const, reason: 'Comparison unavailable. Labor cost vs sales is not compared.' };
  if (now.covered !== now.days || then.covered !== then.days)
    return {
      ok: false as const,
      reason: `Labor coverage is ${now.covered}/${now.days} days this period and ${then.covered}/${then.days} comparison days. Cost vs sales comparison withheld.`,
    };
  if (now.pct == null || then.pct == null || now.matched <= 0 || then.matched <= 0)
    return { ok: false as const, reason: 'Labor share unavailable because matched sales are zero.' };
  return {
    ok: true as const,
    nowCost: now.labor,
    thenCost: then.labor,
    nowSales: now.matched,
    thenSales: then.matched,
    nowPct: now.pct,
    thenPct: then.pct,
    cost: now.labor - then.labor,
    sales: now.matched - then.matched,
    points: now.pct - then.pct,
  };
}

export function laborCostSalesNote(now: LaborSlice, then: LaborSlice | null) {
  const row = laborCostSales(now, then);
  if (!row.ok) return row.reason;
  const share = row.points > 0 ? 'rose' : row.points < 0 ? 'fell' : 'held';
  return (
    `Labor cost ${money(row.nowCost)} on matched sales ${money(row.nowSales)} (${row.nowPct.toFixed(1)}%). ` +
    `Comparison cost ${money(row.thenCost)} on matched sales ${money(row.thenSales)} (${row.thenPct.toFixed(1)}%). ` +
    `Cost ${signed(row.cost)} · matched sales ${signed(row.sales)} · share ${share} ${Math.abs(row.points).toFixed(1)} points.`
  );
}

type Pace = NonNullable<Review['pace']>;

function perParty(deposits: number, events: number) {
  return events > 0 ? Math.round(deposits / events) : null;
}
function perPayment(deposits: number, payments: number) {
  return payments > 0 ? Math.round(deposits / payments) : null;
}

export function bookingNotes(pace: Pace | null) {
  if (!pace) return ['Current booking data unavailable.'];
  const notes = [
    `${pace.events} parties` +
      (pace.payments != null ? ` · ${pace.payments} payments` : '') +
      ` · ${money(pace.deposits)} deposits`,
  ];
  const partyAvg = perParty(pace.deposits, pace.events);
  const paymentAvg = pace.payments != null ? perPayment(pace.deposits, pace.payments) : null;
  if (partyAvg != null || paymentAvg != null) {
    const bits = [];
    if (partyAvg != null) bits.push(`average deposit per party ${money(partyAvg)}`);
    if (paymentAvg != null) bits.push(`average payment ${money(paymentAvg)}`);
    notes.push(bits.join(' · '));
  }
  if (pace.payments == null)
    notes.push('Payment count unavailable on this snapshot; average payment withheld.');
  if (pace.previous != null && pace.previousDeposits != null) {
    let line = `Same point last year: ${pace.previous} parties`;
    if (pace.previousPayments != null) line += ` · ${pace.previousPayments} payments`;
    line += ` · ${money(pace.previousDeposits)} deposits`;
    const prevParty = perParty(pace.previousDeposits, pace.previous);
    const prevPay = pace.previousPayments != null
      ? perPayment(pace.previousDeposits, pace.previousPayments)
      : null;
    if (prevParty != null) line += ` · average deposit per party ${money(prevParty)}`;
    if (prevPay != null) line += ` · average payment ${money(prevPay)}`;
    notes.push(line);
  } else {
    notes.push('No comparable booking history');
  }
  return notes;
}
