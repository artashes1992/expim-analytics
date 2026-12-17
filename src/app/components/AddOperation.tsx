import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { MARKETPLACES, type Marketplace } from '../../core/domain.ts';
import type { Ledger, LedgerEvent } from '../../core/ledger.ts';
import { formatDate, formatRub } from '../../core/money.ts';
import { buildReceiptEvents, buildSaleEvent, type FormErrors, type ReceiptForm, type SaleForm } from '../../core/operations.ts';

type Kind = 'sale' | 'receipt';

function Field(props: { label: string; error?: string; hint?: ReactNode; children: ReactNode; wide?: boolean }) {
  return (
    <label className={`field${props.wide ? ' field--wide' : ''}${props.error ? ' field--error' : ''}`}>
      <span className="field__label">{props.label}</span>
      {props.children}
      {props.error ? <span className="field__error">{props.error}</span> : props.hint ? <span className="field__hint">{props.hint}</span> : null}
    </label>
  );
}

function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function AddOperation(props: { ledger: Ledger; onSubmit: (events: LedgerEvent[], summary: string) => boolean; onClose: () => void }) {
  const { ledger, onSubmit, onClose } = props;
  const products = ledger.products();
  const nextDay = addDays(ledger.dateRange().to, 1);
  const [kind, setKind] = useState<Kind>('sale');
  const [errors, setErrors] = useState<FormErrors>({});
  const [sale, setSale] = useState<SaleForm>({
    date: nextDay,
    marketplace: 'wb',
    productId: products[0]?.id ?? 0,
    qty: '1',
    unitPrice: '1600',
    commission: '160',
    logistics: '50',
    ads: '',
  });
  const [receipt, setReceipt] = useState<ReceiptForm>({ date: nextDay, productId: products[0]?.id ?? 'new', newProductName: '', qty: '2', unitCost: '700' });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const available = useMemo(() => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(sale.date) || !sale.productId) return null;
    return ledger.availableToSell(sale.productId, sale.date);
  }, [ledger, sale.date, sale.productId]);

  const setS = (patch: Partial<SaleForm>) => {
    setSale((s) => ({ ...s, ...patch }));
    setErrors({});
  };
  const setR = (patch: Partial<ReceiptForm>) => {
    setReceipt((r) => ({ ...r, ...patch }));
    setErrors({});
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (kind === 'sale') {
      const res = buildSaleEvent(ledger, sale);
      setErrors(res.errors);
      if (res.events.length) {
        const p = products.find((x) => x.id === sale.productId)?.name ?? '';
        const mp = MARKETPLACES.find((m) => m.code === sale.marketplace)?.name ?? '';
        if (!onSubmit(res.events, `Продажа ${formatDate(sale.date)}, ${mp}: ${p} × ${sale.qty}`)) setErrors({ form: 'Не удалось пересчитать отчёт с этой операцией' });
      }
    } else {
      const res = buildReceiptEvents(ledger, receipt);
      setErrors(res.errors);
      if (res.events.length) {
        const p = receipt.productId === 'new' ? receipt.newProductName?.trim() : products.find((x) => x.id === receipt.productId)?.name;
        if (!onSubmit(res.events, `Поступление ${formatDate(receipt.date)}: ${p} × ${receipt.qty}`)) setErrors({ form: 'Не удалось пересчитать отчёт с этой операцией' });
      }
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="add-title" onClick={(e) => e.stopPropagation()}>
        <header className="modal__head">
          <h2 id="add-title">Добавить операцию</h2>
          <button type="button" className="icon-btn icon-btn--lg" onClick={onClose} aria-label="Закрыть">
            ✕
          </button>
        </header>
        <div className="seg seg--full" role="tablist">
          <button type="button" role="tab" aria-selected={kind === 'sale'} className={kind === 'sale' ? 'seg__btn seg__btn--on' : 'seg__btn'} onClick={() => (setKind('sale'), setErrors({}))}>
            Продажа
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={kind === 'receipt'}
            className={kind === 'receipt' ? 'seg__btn seg__btn--on' : 'seg__btn'}
            onClick={() => (setKind('receipt'), setErrors({}))}
          >
            Поступление товара
          </button>
        </div>

        <form onSubmit={submit} noValidate>
          {kind === 'sale' ? (
            <div className="form-grid">
              <Field label="Дата продажи" error={errors.date}>
                <input type="date" value={sale.date} onChange={(e) => setS({ date: e.target.value })} required />
              </Field>
              <Field label="Площадка" error={errors.marketplace}>
                <select value={sale.marketplace} onChange={(e) => setS({ marketplace: e.target.value as Marketplace })}>
                  {MARKETPLACES.map((m) => (
                    <option key={m.code} value={m.code}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Товар" error={errors.productId} wide>
                <select value={sale.productId} onChange={(e) => setS({ productId: Number(e.target.value) })}>
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field
                label="Количество, шт."
                error={errors.qty}
                hint={available !== null ? `Можно продать на ${formatDate(sale.date)}: ${available} шт.` : undefined}
              >
                <input inputMode="numeric" value={sale.qty} onChange={(e) => setS({ qty: e.target.value })} />
              </Field>
              <Field label="Цена продажи за шт., ₽" error={errors.unitPrice}>
                <input inputMode="decimal" value={sale.unitPrice} onChange={(e) => setS({ unitPrice: e.target.value })} />
              </Field>
              <p className="form-sub field--wide">Расходы маркетплейса по этой продаже, ₽ (можно оставить пустыми, если ещё неизвестны)</p>
              <Field label="Комиссия" error={errors.commission}>
                <input inputMode="decimal" value={sale.commission} onChange={(e) => setS({ commission: e.target.value })} placeholder="0" />
              </Field>
              <Field label="Логистика" error={errors.logistics}>
                <input inputMode="decimal" value={sale.logistics} onChange={(e) => setS({ logistics: e.target.value })} placeholder="0" />
              </Field>
              <Field label="Реклама" error={errors.ads}>
                <input inputMode="decimal" value={sale.ads} onChange={(e) => setS({ ads: e.target.value })} placeholder="0" />
              </Field>
              <p className="form-sub field--wide muted">Себестоимость не вводится: её посчитает FIFO из партий, которые остались на дату продажи.</p>
            </div>
          ) : (
            <div className="form-grid">
              <Field label="Дата поступления" error={errors.date} hint="Можно задним числом: FIFO пересчитается">
                <input type="date" value={receipt.date} onChange={(e) => setR({ date: e.target.value })} />
              </Field>
              <Field label="Товар" error={errors.productId}>
                <select value={receipt.productId} onChange={(e) => setR({ productId: e.target.value === 'new' ? 'new' : Number(e.target.value) })}>
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                  <option value="new">+ Новый товар…</option>
                </select>
              </Field>
              {receipt.productId === 'new' && (
                <Field label="Название нового товара" error={errors.newProductName} wide>
                  <input value={receipt.newProductName} onChange={(e) => setR({ newProductName: e.target.value })} placeholder="Например, Товар В" autoFocus />
                </Field>
              )}
              <Field label="Количество, шт." error={errors.qty}>
                <input inputMode="numeric" value={receipt.qty} onChange={(e) => setR({ qty: e.target.value })} />
              </Field>
              <Field label="Цена закупки за шт., ₽" error={errors.unitCost}>
                <input inputMode="decimal" value={receipt.unitCost} onChange={(e) => setR({ unitCost: e.target.value })} />
              </Field>
              {receipt.qty && receipt.unitCost && Number(receipt.qty) > 0 && Number(receipt.unitCost.replace(',', '.')) > 0 && (
                <p className="form-sub field--wide muted">
                  Сумма партии: {formatRub(Math.round(Number(receipt.qty) * Number(receipt.unitCost.replace(',', '.')) * 100))}
                </p>
              )}
            </div>
          )}
          {errors.form && <p className="check check--bad">{errors.form}</p>}
          <footer className="modal__foot">
            <button type="button" className="btn btn--ghost" onClick={onClose}>
              Отмена
            </button>
            <button type="submit" className="btn btn--primary">
              Добавить и пересчитать
            </button>
          </footer>
        </form>
      </div>
    </div>
  );
}
