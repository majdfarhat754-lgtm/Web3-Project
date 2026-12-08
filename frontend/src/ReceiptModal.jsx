import { createPortal } from 'react-dom';

const currency = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
});

export default function ReceiptModal({ receipt, onClose }) {
  if (!receipt) return null;

  const isRental = receipt.transaction_type === 'Vehicle Rental';
  const issuedAt = new Date(receipt.issued_at);
  const issuedLabel = Number.isNaN(issuedAt.getTime())
    ? receipt.issued_at
    : issuedAt.toLocaleString();

  return createPortal(
    <div className="receipt-portal-root fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto bg-slate-950/60 p-4 print:static print:block print:overflow-visible print:bg-white print:p-0">
      <section
        id="receipt-print-area"
        aria-labelledby="receipt-title"
        className="my-auto w-full max-w-2xl rounded-2xl bg-white p-6 text-slate-900 shadow-2xl print:static print:my-0 print:w-full print:max-w-none print:rounded-none print:bg-white print:p-0 print:shadow-none"
      >
        <div className="mb-6 flex items-start justify-between border-b border-slate-200 pb-5">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-blue-700">
              AutoDrive Dealership
            </p>
            <h2 id="receipt-title" className="mt-1 text-2xl font-bold text-slate-950">
              Transaction receipt
            </h2>
            <span className="mt-3 inline-flex rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold uppercase tracking-wide text-emerald-800">
              {isRental ? 'Rental Confirmed' : 'Purchase Paid'}
            </span>
          </div>
          <div className="text-right text-sm text-slate-500">
            <p className="font-semibold text-slate-800">{receipt.receipt_number}</p>
            <p>{issuedLabel}</p>
          </div>
        </div>

        <div className="grid gap-5 border-b border-slate-200 pb-6 sm:grid-cols-2">
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">Customer</h3>
            <p className="mt-2 font-semibold">{receipt.customer_name}</p>
            <p className="break-all text-sm text-slate-600">{receipt.customer_email}</p>
          </div>
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">Vehicle</h3>
            <p className="mt-2 font-semibold">{receipt.vehicle_name}</p>
            <p className="text-sm text-slate-600">VIN / Plate: {receipt.vin_or_plate}</p>
          </div>
        </div>

        <div className="py-6">
          <div className="flex items-start justify-between gap-4 text-sm">
            <div>
              <p className="font-semibold text-slate-900">
                {isRental ? 'Vehicle rental' : 'Vehicle purchase'}
              </p>
              {isRental && (
                <p className="mt-1 text-slate-600">
                  {receipt.rental_days} days × {currency.format(Number(receipt.daily_rate))}
                  {' '}per day
                </p>
              )}
            </div>
            <p className="font-medium">{currency.format(Number(receipt.subtotal))}</p>
          </div>
          <div className="mt-4 flex justify-between border-t border-slate-100 pt-4 text-sm text-slate-600">
            <span>Subtotal</span>
            <span>{currency.format(Number(receipt.subtotal))}</span>
          </div>
          <div className="mt-2 flex justify-between text-sm text-slate-600">
            <span>Taxes</span>
            <span>{currency.format(Number(receipt.tax))}</span>
          </div>
          <div className="mt-4 flex justify-between rounded-xl bg-emerald-50 px-4 py-4 text-lg font-bold text-emerald-800">
            <span>Total paid</span>
            <span>{currency.format(Number(receipt.total_amount))}</span>
          </div>
        </div>

        <p className="border-t border-slate-200 pt-4 text-center text-xs text-slate-500">
          Thank you for choosing AutoDrive Dealership.
        </p>

        <div className="mt-6 flex justify-end gap-3 print:hidden">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
          >
            Close
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-700"
          >
            Print / Save PDF
          </button>
        </div>
      </section>
    </div>,
    document.body
  );
}
