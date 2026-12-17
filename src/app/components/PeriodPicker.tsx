import type { Period } from '../../core/domain.ts';

export type PeriodMode = 'all' | 'month' | 'week' | 'custom';

const MONTHS = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];

function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function monthBounds(iso: string): Period {
  const [y, m] = iso.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const mm = String(m).padStart(2, '0');
  return { from: `${y}-${mm}-01`, to: `${y}-${mm}-${String(last).padStart(2, '0')}` };
}

/**
 * Период по режиму; «месяц» и «неделя» отсчитываются от последней операции в данных.
 * Если вторая дата раньше первой, пикер сдвигает другую границу (а не меняет их местами).
 */
export function resolvePeriod(mode: PeriodMode, custom: Period, dataRange: Period): Period {
  if (mode === 'all') return dataRange;
  if (mode === 'month') return monthBounds(dataRange.to);
  if (mode === 'week') return { from: addDays(dataRange.to, -6), to: dataRange.to };
  return custom.from <= custom.to ? custom : { from: custom.to, to: custom.from };
}

export function PeriodPicker(props: {
  mode: PeriodMode;
  period: Period;
  dataRange: Period;
  onChange: (mode: PeriodMode, custom?: Period) => void;
}) {
  const { mode, period, dataRange, onChange } = props;
  const [y, m] = dataRange.to.split('-').map(Number);
  const presets: { mode: PeriodMode; label: string; title: string }[] = [
    { mode: 'all', label: 'Весь период', title: 'С первой по последнюю операцию' },
    { mode: 'month', label: `${MONTHS[m - 1]} ${y}`, title: 'Календарный месяц последней операции' },
    { mode: 'week', label: '7 дней', title: '7 дней по последнюю операцию включительно' },
  ];
  return (
    <div className="period" role="group" aria-label="Период отчёта">
      <div className="seg">
        {presets.map((p) => (
          <button key={p.mode} type="button" className={mode === p.mode ? 'seg__btn seg__btn--on' : 'seg__btn'} title={p.title} onClick={() => onChange(p.mode)}>
            {p.label}
          </button>
        ))}
      </div>
      <label className="period__date">
        <span className="sr-only">С</span>
        <input
          type="date"
          value={period.from}
          onChange={(e) => {
            const from = e.target.value;
            if (from) onChange('custom', { from, to: from > period.to ? from : period.to });
          }}
        />
      </label>
      <span className="period__dash">–</span>
      <label className="period__date">
        <span className="sr-only">По</span>
        <input
          type="date"
          value={period.to}
          onChange={(e) => {
            const to = e.target.value;
            if (to) onChange('custom', { from: to < period.from ? to : period.from, to });
          }}
        />
      </label>
    </div>
  );
}
