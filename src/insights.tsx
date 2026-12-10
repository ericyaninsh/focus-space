import { memo, useMemo, useRef, useState } from 'react';
import { isDefault, type Category } from './categories';
import { Modal } from './components';
import { exportHistory } from './data-panel';
import { CategorySelect, ComposedField, categoryName } from './insight-fields';
import { insightCopy } from './insight-copy';
import { copy } from './locale';
import { annual, calendarDays, cumulative, dateKey, dayStart, navigate, periodFor, recordedTotals, sessionBetween, sessionDuration, sessionStart,
  statistics, type Range } from './statistics';
import { dispatch } from './store';
import type { Data, Language, Session } from './timer';
import './insights.css';

const ranges = ['day', 'week', 'month', 'all'] as const;
const pageSize = 24;
type View = 'overview' | 'history';
type Filters = { search: string; category: string; from: string; to: string; status: string };
const clear: Filters = { search: '', category: '', from: '', to: '', status: '' };
const tag = (lang: Language) => lang === 'en' ? 'en-GB' : lang;
function dateLabel(time: number, lang: Language, options: Intl.DateTimeFormatOptions = { dateStyle: 'medium' }) {
  return new Intl.DateTimeFormat(tag(lang), options).format(time);
}

export function duration(ms: number | undefined, lang: Language, exact = false) {
  if (ms === undefined) return insightCopy[lang].unavailable;
  const seconds = Math.floor(ms / 1000);
  const h = Math.floor(seconds / 3600);
  const m = Math.floor(seconds / 60) % 60;
  const s = seconds % 60;
  return lang === 'zh-CN' ? [h && `${h} 小时`, m && `${m} 分钟`, ((!h && !m) || (exact && s)) && `${s} 秒`].filter(Boolean).join(' ')
    : [h && `${h}h`, m && `${m}m`, ((!h && !m) || (exact && s)) && `${s}s`].filter(Boolean).join(' ');
}

function categoryColour(id: string | undefined, categories: Category[]) {
  return categories.find(item => item.id === id)?.colour ?? '#9A9D96';
}

function Swatch({ colour }: { colour: string }) {
  return <span aria-hidden="true" className="category-dot" style={{ backgroundColor: colour }} />;
}

function CategoryManager({ data, close }: { data: Data; close(): void }) {
  const t = insightCopy[data.language];
  const base = copy[data.language];
  const [edit, setEdit] = useState<Category>();
  return <Modal kind="settings" onClose={close}>
    <header className="dialog-header"><h2 id="dialog-title">{t.manage}</h2>
      <button type="button" className="quiet-button" onClick={close}>{t.close}</button>
    </header>
    <div className="category-manager">
      <ul className="categories-list">
        {data.categories.map(item => <li key={item.id}>
          <span><Swatch colour={item.colour} />{categoryName(item.id, data.categories, t)}
            {item.archived && <small> · {t.archived}</small>}</span>
          <div>
            <button type="button" className="quiet-button" onClick={() => setEdit(item)}>{t.editCategory}</button>
            <button type="button" className="quiet-button" onClick={() => {
              void dispatch({ type: 'save-category', category: { ...item, archived: !item.archived } });
              if (edit?.id === item.id) setEdit(undefined);
            }}>{item.archived ? t.unarchive : t.archive}</button>
          </div>
        </li>)}
      </ul>
      {edit ? <div className="category-form" key={edit.id}>
        <label>{t.name}{isDefault(edit.id)
          ? <input aria-label={t.name} value={categoryName(edit.id, data.categories, t)} readOnly />
          : <ComposedField label={t.name} value={edit.name} change={name => setEdit(previous => previous && ({ ...previous, name }))} />}</label>
        <label>{t.colour}<input type="color" value={edit.colour} onChange={event => {
          const colour = event.currentTarget.value;
          setEdit(previous => previous && ({ ...previous, colour }));
        }} /></label>
        <div className="dialog-actions">
          <button type="button" onClick={() => setEdit(undefined)}>{base.cancel}</button>
          <button type="button" className="primary" disabled={!isDefault(edit.id) && !edit.name.trim()} onClick={() => {
            void dispatch({ type: 'save-category', category: edit });
            setEdit(undefined);
          }}>{base.save}</button>
        </div>
      </div> : <button type="button" className="quiet-button" onClick={() => setEdit({
        id: crypto.randomUUID(), name: '', colour: '#687B61', archived: false,
      })}>{t.newCategory}</button>}
    </div>
  </Modal>;
}

function SessionDetails({ item, data, close }: { item: Session; data: Data; close(): void }) {
  const t = insightCopy[data.language];
  const base = copy[data.language];
  const [task, setTask] = useState(item.task);
  const [category, setCategory] = useState(item.categoryId ?? '');
  const [deleting, setDeleting] = useState(false);
  const details = [
    [t.start, sessionStart(item) === undefined ? t.unavailable : dateLabel(sessionStart(item)!, data.language, { dateStyle: 'short', timeStyle: 'short' })],
    [t.end, dateLabel(item.finished, data.language, { dateStyle: 'short', timeStyle: 'short' })],
    [t.planned, duration(item.plannedMs, data.language)], [t.actual, duration(sessionDuration(item), data.language)],
    [t.paused, duration(item.pausedMs, data.language)],
  ];
  if (deleting) return <Modal kind="confirm" description="delete-description" onClose={() => setDeleting(false)}>
    <h2 id="dialog-title">{t.deleteTitle}</h2><p id="delete-description">{t.deleteDetail}</p>
    <footer className="dialog-actions">
      <button type="button" autoFocus onClick={() => setDeleting(false)}>{base.cancel}</button>
      <button type="button" className="primary" onClick={() => { void dispatch({ type: 'delete-session', id: item.id }); close(); }}>{t.delete}</button>
    </footer>
  </Modal>;
  return <Modal kind="settings" onClose={close}>
    <header className="dialog-header"><h2 id="dialog-title">{t.edit}</h2></header>
    <div className="category-manager">
      <div className="category-form">
        <label>{t.taskName}<ComposedField value={task} change={setTask} label={t.taskName} /></label>
        <label>{t.category}<CategorySelect categories={data.categories} value={category} change={setCategory}
          includeArchived language={data.language} /></label>
      </div>
      <dl className="session-details">{details.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      <footer className="dialog-actions">
        <button type="button" className="delete-button" onClick={() => setDeleting(true)}>{t.delete}</button>
        <button type="button" onClick={close}>{base.cancel}</button>
        <button type="button" className="primary" onClick={() => {
          void dispatch({ type: 'edit-session', id: item.id, task, categoryId: category || undefined });
          close();
        }}>{base.save}</button>
      </footer>
    </div>
  </Modal>;
}

function SessionRows({ records, data, edit, compact = false }: {
  records: Session[]; data: Data; edit(record: Session): void; compact?: boolean;
}) {
  const { language, categories } = data;
  const t = insightCopy[language];
  const time = (n: number) => dateLabel(n, language, { timeStyle: 'short' });
  return <ul className="session-rows">{records.map(item => <li key={item.id}>
    <button type="button" className="session-row" onClick={() => edit(item)}>
      <span className="session-name"><strong>{item.task || t.untitled}</strong>
        <small><Swatch colour={categoryColour(item.categoryId, categories)} />{categoryName(item.categoryId, categories, t)}</small>
      </span>
      <span className="session-time">{compact ? dateLabel(item.finished, language, { dateStyle: 'medium', timeStyle: 'short' })
        : `${sessionStart(item) === undefined ? '—' : time(sessionStart(item)!)} – ${time(item.finished)}`}</span>
      <span className="session-duration"><strong>{duration(sessionDuration(item), language)}</strong>
        <small>{item.completed ? t.complete : t.early}</small></span>
    </button>
  </li>)}</ul>;
}

const localInput = (value: string) => value ? +new Date(value + 'T00:00:00') : undefined;

const heatThresholds = [0, 1, 2, 4].map(hours => hours * 3_600_000);
function activityLevel(ms: number) {
  if (!ms) return 0;
  return heatThresholds.filter(threshold => ms >= threshold).length;
}

function AnnualCalendar({ history, language, today, openDay }: {
  history: Session[]; language: Language; today: number; openDay(value: string): void;
}) {
  const t = insightCopy[language];
  const currentYear = new Date(today).getFullYear();
  const firstYear = history.reduce((first, item) => Math.min(first, new Date(sessionStart(item) ?? item.finished).getFullYear()), currentYear);
  const [year, setYear] = useState(currentYear);
  const selected = Math.min(year, currentYear);
  const [focused, setFocused] = useState(0);
  const cells = useRef<(HTMLButtonElement | null)[]>([]);
  const days = useMemo(() => annual(history, selected), [history, selected]);
  const totals = useMemo(() => cumulative(history, today), [history, today]);
  const startDay = (new Date(selected, 0, 1).getDay() + 6) % 7;
  const columns = Math.ceil((startDay + days.length) / 7);
  const years = Array.from({ length: currentYear - Math.min(firstYear, currentYear - 3) + 1 }, (_, i) => currentYear - i);
  const legend = [t.none, t.belowOne, t.oneToTwo, t.twoToFour, t.fourPlus];
  const available = days.filter(day => day.start <= today).length;
  return <section className="insight-section annual">
    <div className="insight-section-heading">
      <h2>{t.annual}</h2>
      <label className="annual-year">{t.year}
        <select aria-label={t.year} value={selected} onChange={event => { setYear(Number(event.currentTarget.value)); setFocused(0); }}>
          {years.map(value => <option key={value}>{value}</option>)}
        </select>
      </label>
    </div>
    <div className="annual-scroll">
      <div className="annual-months" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }} aria-hidden="true">
        {days.flatMap((day, index) => new Date(day.start).getDate() === 1
          ? [<span key={day.start} style={{ gridColumn: Math.floor((startDay + index) / 7) + 1 }}>{dateLabel(day.start, language, { month: 'short' })}</span>] : [])}
      </div>
      <div className="annual-grid" role="group" aria-label={`${t.annual} · ${selected}`}
        style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
        {Array.from({ length: startDay }, (_, i) => <span key={i} aria-hidden="true" />)}
        {days.map((day, index) => {
          const future = day.start > today;
          const description = dateLabel(day.start, language, { dateStyle: 'full' }) + ' · ' + (future ? t.future
            : `${duration(day.ms, language, true)} · ${t.completed} ${day.count}`);
          return <button type="button" key={day.start} className="annual-cell" data-level={future ? 'future' : activityLevel(day.ms)}
            data-date={dateKey(day.start)} title={description} aria-label={description} disabled={future}
            tabIndex={index === focused && !future ? 0 : -1} ref={element => { cells.current[index] = element; }}
            onFocus={() => setFocused(index)} onClick={() => openDay(dateKey(day.start))}
            onKeyDown={event => {
              const delta = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -7, ArrowRight: 7 }[event.key];
              if (delta === undefined) return;
              event.preventDefault();
              const target = Math.max(0, Math.min(available - 1, index + delta));
              setFocused(target);
              cells.current[target]?.focus();
            }} />;
        })}
      </div>
    </div>
    <ul className="annual-legend">{legend.map((label, index) =>
      <li key={label}><span className="annual-cell" data-level={index} aria-hidden="true" />{label}</li>)}
    </ul>
    <h3>{t.cumulative}</h3>
    <dl className="insight-metrics">
      <div><dt>{t.total}</dt><dd>{duration(totals.ms, language)}</dd></div>
      <div><dt>{t.completed}</dt><dd>{totals.count}</dd></div>
      <div><dt>{t.daysActive}</dt><dd>{totals.days}</dd></div>
    </dl>
  </section>;
}

export const Insights = memo(function Insights({ data, view, navigateTo, today }: {
  data: Data; view: View; navigateTo(view: View): void; today: number;
}) {
  const { language, history, categories } = data;
  const t = insightCopy[language];
  const [range, setRange] = useState<Range>('week');
  const [anchor, setAnchor] = useState(today);
  const [filters, setFilters] = useState(clear);
  const [page, setPage] = useState(0);
  const [manage, setManage] = useState(false);
  const [editing, setEditing] = useState<Session>();
  const [error, setError] = useState(false);
  const ordered = useMemo(() => [...history].sort((a, b) => b.finished - a.finished), [history]);
  const period = useMemo(() => periodFor(range, anchor, today, history), [range, anchor, today, history]);
  const result = useMemo(() => statistics(history, period, range, new Set(categories.map(item => item.id))), [history, period, range, categories]);
  const selected = useMemo(() => ordered.filter(item => {
    const from = localInput(filters.from) ?? -Infinity;
    const to = filters.to ? calendarDays(localInput(filters.to)!, 1) : Infinity;
    const category = categories.some(candidate => candidate.id === item.categoryId) ? item.categoryId : undefined;
    return item.task.normalize('NFKC').toLocaleLowerCase().includes(filters.search.trim().normalize('NFKC').toLocaleLowerCase())
      && (!filters.category || (category ?? '__uncategorized__') === filters.category)
      && (!filters.status || item.completed === (filters.status === 'completed'))
      && ((item.finished >= from && item.finished < to) || sessionBetween(item, from, to) > 0);
  }), [ordered, filters, categories]);
  const latestPage = Math.max(0, Math.ceil(selected.length / pageSize) - 1);
  const shownPage = Math.min(page, latestPage);
  const groups = useMemo(() => {
    const grouped = new Map<number, Session[]>();
    for (const item of selected.slice(shownPage * pageSize, (shownPage + 1) * pageSize)) {
      const day = dayStart(item.finished);
      const list = grouped.get(day) ?? [];
      list.push(item);
      grouped.set(day, list);
    }
    return [...grouped].map(([day, records]) => ({
      day, records, ms: recordedTotals(selected, day, calendarDays(day, 1)).ms,
    }));
  }, [shownPage, selected]);
  const chartMax = Math.max(1, Math.ceil(Math.max(0, ...result.activity.map(bucket => bucket.ms)) / 60_000)) * 60_000;
  const filtered = (records: Session[]) => { setError(false); void exportHistory(records, categories, language).catch(() => setError(true)); };
  function update<K extends keyof Filters>(key: K, value: Filters[K]) {
    setFilters(previous => ({ ...previous, [key]: value }));
    setPage(0);
  }
  const dateRange = range === 'all' && history.length === 0 ? t.all : range === 'day'
    ? dateLabel(period.start, language, { dateStyle: 'full' })
    : range === 'month' ? dateLabel(period.start, language, { year: 'numeric', month: 'long' })
      : `${dateLabel(period.start, language)} – ${dateLabel(calendarDays(period.end, -1), language)}`;

  return <main className="insights" aria-label={t.insights}>
    <header className="insights-intro"><h1>{t.title}</h1><p>{t.intro}</p></header>
    <div className="insights-nav">
      <div className="insight-tabs" role="group" aria-label={t.insights}>
        <button type="button" aria-pressed={view === 'overview'} onClick={() => navigateTo('overview')}>{t.overview}</button>
        <button type="button" aria-pressed={view === 'history'} onClick={() => navigateTo('history')}>{t.history}</button>
      </div>
      <button type="button" className="quiet-button" onClick={() => setManage(true)}>{t.manage}</button>
    </div>
    {view === 'overview' ? <>
      <section className="insight-range" aria-label={t.range}>
        <div className="insight-tabs" role="group" aria-label={t.range}>
          {ranges.map(item => <button type="button" key={item} aria-pressed={range === item}
            onClick={() => { setRange(item); setAnchor(today); }}>{t[item]}</button>)}
        </div>
        <div className="period-controls">
          {range !== 'all' && <button type="button" className="quiet-button" aria-label={t.previous}
            onClick={() => setAnchor(navigate(range, anchor, -1))}>‹</button>}
          <span>{dateRange}</span>
          {range !== 'all' && <button type="button" className="quiet-button" aria-label={t.next}
            disabled={navigate(range, anchor, 1) > today} onClick={() => setAnchor(navigate(range, anchor, 1))}>›</button>}
          {range !== 'all' && <button type="button" className="quiet-button current-period" onClick={() => setAnchor(today)}>{t.current}</button>}
        </div>
      </section>
      <dl className="insight-metrics">
        <div><dt>{t.total}</dt><dd>{duration(result.ms, language)}</dd></div>
        <div><dt>{t.completed}</dt><dd>{result.count}</dd></div>
        <div><dt title={t.averageHelp}>{t.average}</dt><dd aria-description={t.averageHelp}>{duration(result.average, language)}</dd></div>
      </dl>
      <div className="insight-charts">
        <section className="insight-panel">
          <h2>{t.activity}</h2>
          <p className="chart-caption">{t.units}</p>
          <div className="bar-chart" role="group" aria-label={`${t.activity} · ${dateRange} · ${duration(result.ms, language)}`}>
            <div className="bar-axis" aria-hidden="true"><span>{Math.ceil(chartMax / 60_000)}</span><span>0</span></div>
            <div className="bar-series">
              {result.activity.map((bucket, index) => {
                const options: Intl.DateTimeFormatOptions = result.group === 'hour' ? { hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }
                  : result.group === 'year' ? { year: 'numeric' } : result.group === 'month' ? { month: 'short', year: 'numeric' } : { dateStyle: 'medium' };
                const short: Intl.DateTimeFormatOptions = result.group === 'hour' ? { hour: 'numeric', hourCycle: 'h23' }
                  : result.group === 'year' ? { year: 'numeric' } : result.group === 'month' ? { month: 'short' }
                    : range === 'week' ? { weekday: 'short' } : { day: 'numeric' };
                const description = dateLabel(bucket.start, language, options) + ' · ' + duration(bucket.ms, language, true);
                return <div className="bar-slot" key={bucket.start}>
                  <button type="button" tabIndex={bucket.ms ? 0 : -1} className="bar-hit" title={description} aria-label={description}
                    onClick={() => { const key = dateKey(bucket.start); setFilters({ ...clear, from: key, to: dateKey(calendarDays(bucket.end, -1)) < key ? key : dateKey(calendarDays(bucket.end, -1)) }); setPage(0); navigateTo('history'); }}>
                    <span className="bar-fill" style={{ height: `${100 * bucket.ms / chartMax}%` }} />
                  </button>
                  <small aria-hidden="true">{index % Math.max(1, Math.ceil(result.activity.length / 10)) === 0 ? dateLabel(bucket.start, language, short) : ''}</small>
                </div>;
              })}
            </div>
          </div>
          {result.ms === 0 && <p className="muted">{t.emptyPeriod}</p>}
          {range === 'day' && result.activity.reduce((sum, bucket) => sum + bucket.ms, 0) < result.ms && <p className="muted">{t.hourMissing}</p>}
        </section>
        <section className="insight-panel">
          <h2>{t.byCategory}</h2>
          {result.categories.length === 0 ? <p className="muted">{t.emptyPeriod}</p> : <ul className="distribution">
            {result.categories.map(({ id, ms }) => {
              const name = categoryName(id, categories, t);
              const percent = ms / result.ms;
              return <li key={id}>
                <div><span><Swatch colour={categoryColour(id, categories)} />{name}</span>
                  <span>{duration(ms, language)} · {new Intl.NumberFormat(tag(language), { style: 'percent', maximumFractionDigits: 1 }).format(percent)}</span></div>
                <div className="distribution-track" aria-hidden="true"><span style={{ width: `${percent * 100}%`, backgroundColor: categoryColour(id, categories) }} /></div>
              </li>;
            })}
          </ul>}
        </section>
      </div>
      <section className="insight-section">
        <div className="insight-section-heading"><h2>{t.recent}</h2>
          <div><button type="button" className="quiet-button" disabled={!result.ms && !result.count}
            onClick={() => filtered(ordered.filter(item => sessionBetween(item, period.start, period.end) > 0
              || (item.finished >= period.start && item.finished < period.end)))}>{t.exportFiltered}</button>
          <button type="button" className="quiet-button" onClick={() => { setFilters(clear); setPage(0); navigateTo('history'); }}>{t.viewAll}</button></div>
        </div>
        {ordered.length ? <SessionRows records={ordered.slice(0, 5)} data={data} edit={setEditing} compact /> : <p className="muted">{t.empty}</p>}
      </section>
      <AnnualCalendar history={history} language={language} today={today} openDay={date => {
        setFilters({ ...clear, from: date, to: date });
        setPage(0);
        navigateTo('history');
      }} />
    </> : <section className="insight-section history">
      <div className="insight-section-heading"><h2>{t.history}</h2><div>
        <button type="button" className="quiet-button" disabled={!ordered.length} onClick={() => filtered(ordered)}>{t.exportAll}</button>
        <button type="button" className="quiet-button" disabled={!selected.length} onClick={() => filtered(selected)}>{t.exportFiltered}</button>
      </div></div>
      <div className="history-filters">
        <ComposedField value={filters.search} change={value => update('search', value)} label={t.search} placeholder={t.search} search />
        <CategorySelect categories={categories} value={filters.category} change={value => update('category', value)} language={language} includeArchived all />
        <select aria-label={t.status} value={filters.status} onChange={event => update('status', event.currentTarget.value)}>
          <option value="">{t.allStatuses}</option><option value="completed">{t.complete}</option><option value="early">{t.early}</option>
        </select>
        <label>{t.from}<input type="date" value={filters.from} onChange={event => update('from', event.currentTarget.value)} /></label>
        <label>{t.to}<input type="date" min={filters.from || undefined} value={filters.to} onChange={event => update('to', event.currentTarget.value)} /></label>
        <button type="button" className="quiet-button" onClick={() => { setFilters(clear); setPage(0); }}>{t.clear}</button>
      </div>
      {!groups.length && <p className="muted">{history.length ? t.noResults : t.empty}</p>}
      {groups.map(({ day, records, ms }) => <section className="history-group" key={day}>
        <div className="history-date"><h3>{dateLabel(day, language, { dateStyle: 'full' })}</h3><span>{duration(ms, language)}</span></div>
        <SessionRows records={records} data={data} edit={setEditing} />
      </section>)}
      {latestPage > 0 && <div className="history-pagination">
        <button type="button" className="quiet-button" disabled={shownPage === 0} onClick={() => setPage(shownPage - 1)}>{t.previousPage}</button>
        <span>{shownPage + 1} / {latestPage + 1}</span>
        <button type="button" className="quiet-button" disabled={shownPage === latestPage} onClick={() => setPage(shownPage + 1)}>{t.nextPage}</button>
      </div>}
    </section>}
    {error && <p role="alert">{t.failed}</p>}
    {manage && <CategoryManager data={data} close={() => setManage(false)} />}
    {editing && <SessionDetails item={editing} data={data} close={() => setEditing(undefined)} />}
  </main>;
});
