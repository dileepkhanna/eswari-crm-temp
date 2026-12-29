/**
 * Shared "Advanced Filters" pieces, laid out like the ASE Leads filter sheet:
 *   - FilterToolbar: search box, Filters button with the active count, removable chips
 *   - AdvancedFilterSheet: side panel with Quick Select, dropdowns, Filter by Month, Custom Date Range
 *   - useFilterValues: one object of filter values per page; keys are the API param names
 * Used by the Agent Data pages and the Eswari Capital sections.
 */
import { useCallback, useState, type ReactNode } from 'react';
import { Filter as FilterIcon, Search, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { toLocalDateString } from '@/lib/utils';

export const FILTER_SELECT_CLASS = 'w-full h-9 rounded-md border border-input bg-background px-3 text-sm';

// ── Dates ────────────────────────────────────────────────────────────────────

export const DATE_PRESETS = ['This Month', 'Last Month', 'Last 3 Months', 'This Week', 'Today', 'All Time'] as const;
export type DatePreset = typeof DATE_PRESETS[number];

/** [from, to] as local yyyy-mm-dd for a quick-select button ('' means no limit). */
export function presetRange(preset: DatePreset): [string, string] {
  const now = new Date();
  const today = toLocalDateString(now);
  switch (preset) {
    case 'Today': return [today, today];
    case 'This Week': {
      const monday = new Date(now);
      monday.setDate(now.getDate() - ((now.getDay() + 6) % 7));
      return [toLocalDateString(monday), today];
    }
    case 'This Month': return [toLocalDateString(new Date(now.getFullYear(), now.getMonth(), 1)), today];
    case 'Last Month': return [
      toLocalDateString(new Date(now.getFullYear(), now.getMonth() - 1, 1)),
      toLocalDateString(new Date(now.getFullYear(), now.getMonth(), 0)),
    ];
    case 'Last 3 Months': return [toLocalDateString(new Date(now.getFullYear(), now.getMonth() - 2, 1)), today];
    default: return ['', ''];
  }
}

/** Last 24 months for the month picker. */
export const MONTH_OPTIONS = Array.from({ length: 24 }, (_, i) => {
  const now = new Date();
  const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
  return {
    value: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`,
    label: d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }),
  };
});

/** The month (yyyy-mm) the range covers exactly, or '' if it isn't one whole month. */
export function monthOfRange(dateFrom: string, dateTo: string): string {
  if (!dateFrom || !dateTo || !dateFrom.endsWith('-01')) return '';
  const v = dateFrom.slice(0, 7);
  const [y, m] = v.split('-').map(Number);
  return dateTo === toLocalDateString(new Date(y, m, 0)) && MONTH_OPTIONS.some((o) => o.value === v) ? v : '';
}

/** Short text for a date range chip: "Dec 2026", "2026-12-01 to 2026-12-28", "from 2026-12-01". */
export function dateRangeLabel(dateFrom: string, dateTo: string): string {
  const month = monthOfRange(dateFrom, dateTo);
  if (month) return MONTH_OPTIONS.find((o) => o.value === month)?.label ?? month;
  const preset = DATE_PRESETS.find((p) => p !== 'All Time' && presetRange(p)[0] === dateFrom && presetRange(p)[1] === dateTo);
  if (preset) return preset;
  if (dateFrom && dateTo) return `${dateFrom} to ${dateTo}`;
  return dateFrom ? `from ${dateFrom}` : `until ${dateTo}`;
}

interface DateProps {
  dateFrom: string;
  dateTo: string;
  setDateFrom: (v: string) => void;
  setDateTo: (v: string) => void;
}

/** Quick Select date buttons (top of the panel, as in ASE Leads). */
export function QuickDateSelect({ dateFrom, dateTo, setDateFrom, setDateTo }: DateProps) {
  const [lastClicked, setLastClicked] = useState<DatePreset | null>(null);
  const matches = DATE_PRESETS.filter((p) => {
    const [from, to] = presetRange(p);
    return dateFrom === from && dateTo === to;
  });
  const activePreset = lastClicked && matches.includes(lastClicked) ? lastClicked : matches[0];
  return (
    <div className="space-y-2">
      <label className="text-sm font-medium">Quick Select</label>
      <div className="grid grid-cols-3 gap-2">
        {DATE_PRESETS.map((preset) => {
          const [from, to] = presetRange(preset);
          // Some presets can give the same range (e.g. Today and This Week on a Monday); light up only one
          const active = preset === activePreset;
          return (
            <Button
              key={preset}
              type="button"
              variant={active ? 'default' : 'outline'}
              size="sm"
              className="text-xs"
              onClick={() => { setLastClicked(preset); setDateFrom(from); setDateTo(to); }}
            >
              {preset}
            </Button>
          );
        })}
      </div>
    </div>
  );
}

/** Filter by Month + Custom Date Range (bottom of the panel, as in ASE Leads). */
export function MonthAndRangeFilter({ dateFrom, dateTo, setDateFrom, setDateTo }: DateProps) {
  const reversed = !!(dateFrom && dateTo && dateFrom > dateTo);
  return (
    <>
      <div className="space-y-2">
        <label htmlFor="f-month" className="text-sm font-medium">Filter by Month</label>
        <select
          id="f-month"
          className={FILTER_SELECT_CLASS}
          value={monthOfRange(dateFrom, dateTo)}
          onChange={(e) => {
            const v = e.target.value;
            if (!v) { setDateFrom(''); setDateTo(''); return; }
            const [y, m] = v.split('-').map(Number);
            setDateFrom(`${v}-01`);
            setDateTo(toLocalDateString(new Date(y, m, 0)));
          }}
        >
          <option value="">All Months</option>
          {MONTH_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </div>

      <div className="space-y-2">
        <label className="text-sm font-medium">Custom Date Range</label>
        <DateRangeInputs idPrefix="f" from={dateFrom} to={dateTo} setFrom={setDateFrom} setTo={setDateTo} />
      </div>
      {reversed && (
        <p className="text-xs text-muted-foreground -mt-4">The dates are in reverse order, so {dateTo} to {dateFrom} is used.</p>
      )}
    </>
  );
}

/** Two date inputs (From / To). Also used for a page's second date range, e.g. call date. */
export function DateRangeInputs({ idPrefix, from, to, setFrom, setTo }: {
  idPrefix: string; from: string; to: string; setFrom: (v: string) => void; setTo: (v: string) => void;
}) {
  return (
    <div className="grid grid-cols-2 gap-3">
      <div>
        <label htmlFor={`${idPrefix}-from`} className="text-xs text-muted-foreground">From</label>
        <Input id={`${idPrefix}-from`} type="date" className="mt-1" value={from} onChange={(e) => setFrom(e.target.value)} />
      </div>
      <div>
        <label htmlFor={`${idPrefix}-to`} className="text-xs text-muted-foreground">To</label>
        <Input id={`${idPrefix}-to`} type="date" className="mt-1" value={to} onChange={(e) => setTo(e.target.value)} />
      </div>
    </div>
  );
}

// ── Values ───────────────────────────────────────────────────────────────────

/** Filter values keyed by API param name. '' means "not filtered". */
export type FilterValues = Record<string, string>;

export function useFilterValues<T extends FilterValues>(initial: T) {
  const [values, setValues] = useState<T>(initial);
  // Plain string keys so `set` can be handed to the shared components; unknown keys are simply added
  const set = useCallback((key: string, value: string) => setValues((v) => ({ ...v, [key]: value })), []);
  const setMany = useCallback((patch: Partial<T>) => setValues((v) => ({ ...v, ...patch })), []);
  const clear = useCallback(() => setValues(initial), [initial]);
  return { values, set, setMany, clear };
}

/** Only the filters that are set, ready to send as query params. */
export function activeParams(values: FilterValues): Record<string, string> {
  return Object.fromEntries(Object.entries(values).filter(([, v]) => v !== '' && v != null));
}

// ── Dropdowns ────────────────────────────────────────────────────────────────

export interface FilterOption { value: string; label: string }

export interface FilterField {
  /** API param name (also the key in the values object). */
  key: string;
  label: string;
  /** Text of the "no filter" option, e.g. "All Status". */
  allLabel: string;
  options: FilterOption[];
  /** Not shown at all (e.g. a filter only admins get). */
  hidden?: boolean;
}

export function FilterSelect({ field, value, onChange }: { field: FilterField; value: string; onChange: (v: string) => void }) {
  const id = `f-${field.key}`;
  // Keep a value that isn't in the list (e.g. loaded before its options) selectable, so it is never hidden
  const options = value && !field.options.some((o) => o.value === value)
    ? [...field.options, { value, label: value }]
    : field.options;
  return (
    <div className="space-y-2">
      <label htmlFor={id} className="text-sm font-medium">{field.label}</label>
      <select id={id} className={FILTER_SELECT_CLASS} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{field.allLabel}</option>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </div>
  );
}

// ── Chips and count ──────────────────────────────────────────────────────────

export interface ActiveChip { key: string; label: string; onClear: () => void }

export function FilterChip({ label, onClear }: { label: string; onClear: () => void }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 text-primary px-2.5 py-1">
      {label}
      <button type="button" aria-label={`Remove filter ${label}`} className="hover:text-destructive" onClick={onClear}>
        <X className="w-3 h-3" />
      </button>
    </span>
  );
}

/**
 * Chips for the dropdown fields and the main date range (date_from / date_to).
 * Pages add chips for their own extra inputs (amount range, second date range, ...).
 */
export function buildChips(
  fields: FilterField[],
  values: FilterValues,
  set: (key: string, value: string) => void,
  dateLabel = 'Added',
): ActiveChip[] {
  const chips: ActiveChip[] = fields
    .filter((f) => !f.hidden && values[f.key])
    .map((f) => ({
      key: f.key,
      label: `${f.label}: ${f.options.find((o) => o.value === values[f.key])?.label ?? values[f.key]}`,
      onClear: () => set(f.key, ''),
    }));
  if (values.date_from || values.date_to) {
    chips.push({
      key: 'date',
      label: `${dateLabel}: ${dateRangeLabel(values.date_from || '', values.date_to || '')}`,
      onClear: () => { set('date_from', ''); set('date_to', ''); },
    });
  }
  return chips;
}

// ── Toolbar ──────────────────────────────────────────────────────────────────

/** Search box + Filters button (with active count) + page actions, then the active chips. */
export function FilterToolbar({
  search, onSearch, placeholder = 'Search...', chips, onOpenFilters, onClearAll, actions,
}: {
  search: string;
  onSearch: (v: string) => void;
  placeholder?: string;
  chips: ActiveChip[];
  onOpenFilters: () => void;
  onClearAll: () => void;
  actions?: ReactNode;
}) {
  const count = chips.length;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[180px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input
            className="pl-9 h-9 rounded-full text-sm"
            placeholder={placeholder}
            aria-label="Search"
            value={search}
            onChange={(e) => onSearch(e.target.value)}
          />
        </div>
        <Button
          variant={count > 0 ? 'default' : 'outline'}
          size="sm"
          className="h-9 px-3 text-xs gap-1.5 shrink-0 rounded-full"
          onClick={onOpenFilters}
        >
          <FilterIcon className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Filters</span>
          {count > 0 && (
            <span className="bg-white/25 text-[10px] font-bold rounded-full w-4 h-4 flex items-center justify-center">{count}</span>
          )}
        </Button>
        {actions}
      </div>
      {count > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {chips.map((c) => <FilterChip key={c.key} label={c.label} onClear={c.onClear} />)}
          <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={onClearAll}>Clear all</Button>
        </div>
      )}
    </div>
  );
}

// ── Side panel ───────────────────────────────────────────────────────────────

/**
 * The Advanced Filters side panel. Filters apply as they change; "Apply & Close" just closes.
 * The main date range is values.date_from / values.date_to. `children` go between the dropdowns
 * and the month/range controls (for inputs that aren't dropdowns).
 */
export function AdvancedFilterSheet({
  open, onOpenChange, fields, values, onChange, onClear, dateHint, children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  fields: FilterField[];
  values: FilterValues;
  onChange: (key: string, value: string) => void;
  onClear: () => void;
  /** Says which date the date controls filter on, e.g. "Dates filter by the day a call was added." */
  dateHint?: string;
  children?: ReactNode;
}) {
  const dateProps = {
    dateFrom: values.date_from || '',
    dateTo: values.date_to || '',
    setDateFrom: (v: string) => onChange('date_from', v),
    setDateTo: (v: string) => onChange('date_to', v),
  };
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full sm:max-w-md overflow-y-auto">
        <SheetHeader>
          <SheetTitle className="flex items-center gap-2">
            <FilterIcon className="w-5 h-5" />
            Advanced Filters
          </SheetTitle>
          {dateHint && <SheetDescription className="text-xs">{dateHint}</SheetDescription>}
        </SheetHeader>
        <div className="mt-6 space-y-6">
          <QuickDateSelect {...dateProps} />
          {fields.filter((f) => !f.hidden).map((f) => (
            <FilterSelect key={f.key} field={f} value={values[f.key] || ''} onChange={(v) => onChange(f.key, v)} />
          ))}
          {children}
          <MonthAndRangeFilter {...dateProps} />
          <div className="flex gap-3 pt-4 border-t">
            <Button variant="outline" className="flex-1" onClick={onClear}>Clear All</Button>
            <Button className="flex-1" onClick={() => onOpenChange(false)}>Apply & Close</Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
