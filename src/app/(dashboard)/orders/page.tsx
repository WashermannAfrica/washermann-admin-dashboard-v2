'use client';

import { useCallback, useEffect, useState } from 'react';
import { ShoppingBag, Check, X, Plus, Clock, AlertTriangle, Copy } from 'lucide-react';
import { StatBlock } from '@/components/ui/PageKpi';
import { Section, Panel } from '@/components/ui/Section';
import { DataTable, Column } from '@/components/ui/DataTable';
import { Chip, statusTone } from '@/components/ui/Chip';
import { LineChart } from '@/components/ui/LineChart';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { api } from '@/lib/api';
import { apiErr } from '@/lib/apiError';
import { formatDate, formatDateTime } from '@/lib/utils';
import type { ApiResponse, Paginated } from '@/types';
import type { AdminAnalytics, Order, OrderTimelineEntry } from '@/types/ops';
import { Modal } from '@/components/ui/Modal';
import { Textarea } from '@/components/ui/Input';
import { EntitySearchSelect } from '@/components/ui/EntitySearchSelect';

const naira = (n: number | null) => `₦${Number(n ?? 0).toLocaleString()}`;

/** The order's frozen ₦-per-WP rate, derived from its own snapshot (internally
 *  consistent with how the rest of the order shows ₦). Null if not derivable. */
const wpToNgn = (
  wp: number | null | undefined,
  order: Pick<Order, 'nairaEquivalentSnapshot' | 'totalWP'>,
): number | null => {
  if (wp == null) return null;
  const r =
    order.nairaEquivalentSnapshot != null && order.totalWP > 0
      ? order.nairaEquivalentSnapshot / order.totalWP
      : null;
  return r == null ? null : Math.round(wp * r);
};

/** A WP figure with its ₦ equivalent beside it (pass `exactNgn` for the total). */
function WpNgn({
  wp,
  order,
  exactNgn,
}: {
  wp: number | null | undefined;
  order: Pick<Order, 'nairaEquivalentSnapshot' | 'totalWP'>;
  exactNgn?: number | null;
}) {
  if (wp == null) return null;
  const ngn = exactNgn ?? wpToNgn(wp, order);
  return (
    <>
      {wp.toLocaleString()} pts
      {ngn != null && <span className="ml-1 text-xs text-faint">· {naira(ngn)}</span>}
    </>
  );
}
const pretty = (s: string) => s.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
const prettyFlow = (f?: string) =>
  f === 'logistics_delivery' ? 'Logistics · Delivery'
  : f === 'logistics_collect' ? 'Logistics · Collect'
  : f ? pretty(f) : '—';
const TERMINAL = ['completed', 'cancelled', 'delivered'];

const PAY_LINK_LABEL: Record<'active' | 'paid' | 'expired' | 'cancelled', string> = {
  active: 'Active',
  paid: 'Paid',
  expired: 'Expired',
  cancelled: 'Cancelled',
};

export default function OrdersPage() {
  const [orders, setOrders] = useState<Order[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<Order | null>(null);
  const [timeline, setTimeline] = useState<OrderTimelineEntry[]>([]);
  const [busy, setBusy] = useState(false);
  const [copiedPay, setCopiedPay] = useState(false);
  const [payLink, setPayLink] = useState<NonNullable<Order['paymentLink']> | null>(null);

  const [analytics, setAnalytics] = useState<AdminAnalytics | null>(null);

  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<{ by: string; dir: 'ASC' | 'DESC' } | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [service, setService] = useState<string | null>(null);
  const [flow, setFlow] = useState<string | null>(null);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [adminActionsOpen, setAdminActionsOpen] = useState(false);


  type VendorLite = { id: string; businessName: string | null; user?: { fullName?: string; email?: string } };
type RepLite = {
  id: string;
  phone?: string | null;
  user?: { fullName?: string; email?: string };
};

type AdminActionType = 'status' | 'vendor' | 'rep';

const [actionType, setActionType] = useState<AdminActionType>('status');
const [newStatus, setNewStatus] = useState('');
const [vendorId, setVendorId] = useState('');
const [repId, setRepId] = useState('');

const vendorLabel = (v: VendorLite) =>
  v.businessName || v.user?.fullName || v.id;

const vendorSub = (v: VendorLite) =>
  v.businessName && v.user?.fullName
    ? v.user.fullName
    : v.user?.email;

const repLabel = (r: RepLite) =>
  r.user?.fullName || r.id;

const repSub = (r: RepLite) =>
  r.phone || r.user?.email || undefined;

  const load = useCallback(() => {
    setLoading(true);
    const params = new URLSearchParams({ page: String(page), limit: '20' });
    if (search) params.set('search', search);
    if (status) params.set('status', status);
    if (service) params.set('serviceType', service);
    if (flow) params.set('flow', flow);
    if (dateFrom) params.set('from', dateFrom);
    if (dateTo) params.set('to', dateTo);
    if (sort) { params.set('sortBy', sort.by); params.set('sortDir', sort.dir); }
    api
      .get<Paginated<Order>>(`/orders?${params.toString()}`)
      .then((res) => { setOrders(res.data.data); setTotal(res.data.meta.total); })
      .catch((err) => setError(apiErr(err)))
      .finally(() => setLoading(false));
  }, [search, page, status, service, flow, dateFrom, dateTo, sort]);

  useEffect(load, [load]);

  // Analytics (chart + overdue/pending KPIs) — loaded once, independent of filters.
  useEffect(() => {
    api
      .get<ApiResponse<AdminAnalytics>>('/admin/analytics')
      .then((res) => setAnalytics(res.data.data))
      .catch(() => setAnalytics(null));
  }, []);

  // Load the status-history timeline whenever a drawer opens.
  useEffect(() => {
    if (!selected) { setTimeline([]); return; }
    api
      .get<ApiResponse<OrderTimelineEntry[]>>(`/orders/${selected.id}/history`)
      .then((res) => setTimeline(Array.isArray(res.data.data) ? res.data.data : []))
      .catch(() => setTimeline([]));
  }, [selected]);

  // The shareable payment link is detail-only (not on the list row), so fetch it
  // when a drawer opens rather than carry an extra query on every list row.
  useEffect(() => {
    if (!selected) { setPayLink(null); return; }
    setPayLink(null);
    api
      .get<ApiResponse<Order>>(`/orders/${selected.id}`)
      .then((res) => setPayLink(res.data.data?.paymentLink ?? null))
      .catch(() => setPayLink(null));
  }, [selected]);

  async function submitAdminAction() {
  if (!selected) return;

  setBusy(true);
  setError('');

  try {
    switch (actionType) {
      case 'status':
        // Call the backend's admin status-update endpoint.
        // Send { status: newStatus } using its expected method.
         if (!newStatus) return;
        break;

      case 'vendor':
        // Call the backend's vendor-assignment endpoint.
        // Send { vendorId } using its expected method.
         if (!vendorId) return;

      await api.post(
        `/assignment/orders/${selected.id}/assign/vendor/${vendorId}`,
      );
        break;

      case 'rep':
        // Call the backend's rep-assignment endpoint.
        // Send { repId } using its expected method.
         if (!repId) return;

      await api.post(
        `/assignment/orders/${selected.id}/assign/rep/${repId}`,
      );
        break;
    }

    setAdminActionsOpen(false);
    setSelected(null);
    load();
  } catch (err) {
    setError(apiErr(err));
  } finally {
    setBusy(false);
  }
}
  async function complete(o: Order) {
    setBusy(true);
    try {
      await api.post(`/orders/${o.id}/admin/complete`);
      setSelected(null);
      load();
    } catch (err) {
      setError(apiErr(err));
    } finally {
      setBusy(false);
    }
  }

  const completedCount = orders.filter((o) => o.status === 'completed').length;
  const activeCount = orders.filter((o) => !TERMINAL.includes(o.status)).length;

  const columns: Column<Order>[] = [
    { key: 'reference', header: 'Tracking ID', sortable: true, value: (o) => o.reference, render: (o) => <span className="font-mono text-xs text-ink">{o.reference}</span> },
    {
      key: 'name', header: 'Name', value: (o) => o.customerName ?? '',
      render: (o) => (
        <span className="flex items-center gap-2.5 text-body">
          <Avatar name={o.customerName ?? o.customerId} size={26} />
          {o.customerName ?? `${o.customerId.slice(0, 8)}…`}
        </span>
      ),
    },
    { key: 'company', header: 'Company', value: (o) => o.companyName ?? '', render: (o) => <span className="text-body">{o.companyName ?? '—'}</span> },
    { key: 'amount', header: 'Amount', value: (o) => o.totalWP, render: (o) => <span className="text-ink">{o.totalWP} WP <span className="text-xs text-faint">({naira(o.nairaEquivalentSnapshot)})</span></span> },
    { key: 'type', header: 'Type', value: (o) => o.flow ?? '', render: (o) => <span className="text-body">{prettyFlow(o.flow)}</span> },
    { key: 'date', header: 'Date', sortable: true, value: (o) => o.createdAt, render: (o) => <span className="text-body">{formatDate(o.createdAt)}</span> },
    { key: 'status', header: 'Status', sortable: true, value: (o) => o.status, render: (o) => <Chip tone={statusTone(o.status)}>{pretty(o.status)}</Chip> },
    { key: 'view', header: '', render: (o) => <span onClick={() => setSelected(o)} className="cursor-pointer font-medium text-primary underline-offset-2 hover:underline">View Detail</span> },
  ];

  const items = selected?.pricingSnapshot?.lineItems ?? [];

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {/* Orders-per-month chart + overdue/pending KPIs */}
      <div className="grid gap-4 lg:grid-cols-3">
        <Section className="lg:col-span-2">
          <Panel>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-violet text-white"><ShoppingBag size={16} /></span>
                <div>
                  <p className="text-sm font-semibold text-ink">Orders Per Month</p>
                  <p className="text-xs text-faint">{total.toLocaleString()} total orders</p>
                </div>
              </div>
            </div>
            <div className="mt-4">
              <LineChart
                rangeLabel={String(new Date().getFullYear())}
                series={[{ name: 'Orders', color: '#9C74EC', fill: true, data: (analytics?.ordersPerMonth ?? []).map((m) => m.count) }]}
                labels={(analytics?.ordersPerMonth ?? []).map((m) => m.month)}
              />
            </div>
          </Panel>
        </Section>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1">
          <div className="rounded-2xl bg-section px-5 py-4">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-warn text-white"><AlertTriangle size={16} /></span>
            <p className="mt-3 text-[13px] text-body">Overdue Orders</p>
            <p className="mt-1 text-3xl font-bold tracking-tight text-ink">{analytics ? analytics.overdueOrders.toLocaleString() : '—'}</p>
            <p className="mt-1.5 text-xs text-faint">Past delivery deadline</p>
          </div>
          <div className="rounded-2xl bg-section px-5 py-4">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-info text-white"><Clock size={16} /></span>
            <p className="mt-3 text-[13px] text-body">Pending Orders</p>
            <p className="mt-1 text-3xl font-bold tracking-tight text-ink">{analytics ? analytics.pendingOrders.toLocaleString() : '—'}</p>
            <p className="mt-1.5 text-xs text-faint">Awaiting pickup</p>
          </div>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <StatBlock label="Active" value={String(activeCount)} hint="On this page" />
        <StatBlock label="Completed" value={String(completedCount)} hint="On this page" />
      </div>

      {error ? (
        <p className="py-12 text-center text-sm text-danger">{error}</p>
      ) : (
        <DataTable
          columns={columns}
          rows={orders}
          loading={loading}
          searchPlaceholder="Search by tracking ID"
          onSearch={(q) => { setSearch(q); setPage(1); }}
          serverPagination={{ page, pageSize: 20, total, onPageChange: setPage }}
          onSort={(by, dir) => { setSort({ by, dir: dir === 1 ? 'ASC' : 'DESC' }); setPage(1); }}
          onFilter={(label, v) => {
            if (label === 'Status') setStatus(v);
            if (label === 'Service') setService(v);
            if (label === 'Type') setFlow(v);
            setPage(1);
          }}
          dateRange={{ field: (o) => o.createdAt, label: 'Created' }}
          onDateRange={(from, to) => { setDateFrom(from ?? ''); setDateTo(to ?? ''); setPage(1); }}
          filters={[
            { label: 'Status', options: ['paid', 'broadcasting_rep', 'rep_assigned', 'broadcasting_vendor', 'vendor_assigned', 'scheduled', 'picked_up', 'with_vendor', 'in_progress', 'ready_for_delivery', 'out_for_delivery', 'delivered', 'completed', 'cancelled', 'disputed'] },
            { label: 'Service', options: ['wash_fold', 'wash_iron'] },
            { label: 'Type', options: ['wash_fold', 'wash_iron', 'bundle', 'logistics', 'logistics_delivery', 'logistics_collect'] },
          ]}
          pageSize={10}
          emptyText="No orders yet."
        />
      )}

      {/* Order Details drawer */}
      {selected && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/30" onClick={() => setSelected(null)}>
          <div
            className="flex h-full w-full max-w-md flex-col bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* header */}
            <div className="flex items-center justify-between px-6 pt-6">
              <h2 className="text-lg font-bold text-ink">Order Details</h2>
              <button onClick={() => setSelected(null)} className="flex h-9 w-9 items-center justify-center rounded-full border border-line text-faint hover:bg-section">
                <X size={16} />
              </button>
            </div>

            {/* scrollable body */}
            <div className="flex-1 overflow-y-auto px-6 py-4">
              <div className="rounded-3xl border border-line p-5">
                {/* tracking + actions */}
                <div className="flex items-start justify-between">
                  <div>
                    <p className="text-xs text-faint">Tracking ID</p>
                    <p className="text-2xl font-extrabold tracking-tight text-primary">{selected.reference}</p>
                    <p className="mt-1 text-xs text-faint">{formatDateTime(selected.createdAt)}</p>
                  </div>
                  {!TERMINAL.includes(selected.status) && (
                    <Button size="sm" loading={busy} onClick={() => setAdminActionsOpen(true)}>
                      <Plus size={14} /> Actions
                    </Button>
                  )}
                </div>

                {/* status / amount / wp */}
                <dl className="mt-4 space-y-2.5 text-sm">
                  <div className="flex items-center justify-between">
                    <dt className="text-faint">Status</dt>
                    <dd><Chip tone={statusTone(selected.status)}>{pretty(selected.status)}</Chip></dd>
                  </div>
                  <div className="flex items-center justify-between">
                    <dt className="text-faint">Amount</dt>
                    <dd className="font-bold text-ink">{naira(selected.nairaEquivalentSnapshot)}</dd>
                  </div>
                  <div className="flex items-center justify-between">
                    <dt className="text-faint">WP Used</dt>
                    <dd className="font-bold text-ink">{selected.totalWP} pts</dd>
                  </div>
                </dl>

                <div className="my-4 border-t border-dashed border-line" />

                {/* user / company / area */}
                <dl className="space-y-2.5 text-sm">
                  <div className="flex items-start justify-between gap-3">
                    <dt className="text-faint">User</dt>
                    <dd className="text-right font-medium text-ink">
                      {selected.customerName ?? '—'}
                      {selected.customerEmail && <span className="text-faint"> ({selected.customerEmail})</span>}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between">
                    <dt className="text-faint">Company</dt>
                    <dd className="font-medium text-ink">{selected.companyName ?? '—'}</dd>
                  </div>
                  <div className="flex items-center justify-between">
                    <dt className="text-faint">Area</dt>
                    <dd className="font-medium text-ink">{selected.areaName ?? '—'}</dd>
                  </div>
                  <div className="flex items-center justify-between">
                    <dt className="text-faint">Scheduled pickup</dt>
                    <dd className="font-medium text-ink">{selected.scheduledPickupAt ? formatDateTime(selected.scheduledPickupAt) : '—'}</dd>
                  </div>
                  {selected.deliveryDeadline && (
                    <div className="flex items-center justify-between">
                      <dt className="text-faint">Delivery deadline</dt>
                      <dd className="font-medium text-ink">{formatDateTime(selected.deliveryDeadline)}</dd>
                    </div>
                  )}
                  {payLink && (
                    <div className="flex items-start justify-between gap-3">
                      <dt className="text-faint">Payment link</dt>
                      <dd className="text-right">
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard?.writeText(payLink.shareUrl);
                            setCopiedPay(true);
                            setTimeout(() => setCopiedPay(false), 1500);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-line px-2 py-1 text-xs font-medium text-ink transition-colors hover:bg-section"
                        >
                          {copiedPay ? <><Check size={13} /> Copied</> : <><Copy size={13} /> Copy link</>}
                        </button>
                        <div className="mt-1 text-xs text-faint">
                          {PAY_LINK_LABEL[payLink.status]} · ₦{payLink.amountNaira.toLocaleString()}
                        </div>
                      </dd>
                    </div>
                  )}
                  <div className="flex items-start justify-between gap-3">
                    <dt className="text-faint">Washerman</dt>
                    <dd className="text-right font-medium text-ink">
                      {selected.vendorName ?? '—'}
                      {selected.vendorPhone && <span className="text-faint"> ({selected.vendorPhone})</span>}
                    </dd>
                  </div>
                  <div className="flex items-start justify-between gap-3">
                    <dt className="text-faint">Wash-rep</dt>
                    <dd className="text-right font-medium text-ink">
                      {selected.repName ?? '—'}
                      {selected.repPhone && <span className="text-faint"> ({selected.repPhone})</span>}
                    </dd>
                  </div>
                </dl>

                <div className="my-4 border-t border-dashed border-line" />

                {/* pickup / delivery */}
                <div className="space-y-2.5 text-sm">
                  <div className="flex items-start justify-between gap-3">
                    <span className="flex items-center gap-2 text-faint"><span className="h-2.5 w-2.5 rounded-full border-2 border-primary" /> Pickup</span>
                    <span className="text-right font-medium text-ink">{selected.pickupAddress ?? '—'}</span>
                  </div>
                  <div className="flex items-start justify-between gap-3">
                    <span className="flex items-center gap-2 text-faint"><span className="h-2.5 w-2.5 rounded-full border-2 border-primary bg-primary" /> Delivery</span>
                    <span className="text-right font-medium text-ink">{selected.pickupAddress ?? '—'}</span>
                  </div>
                </div>

                {/* order items */}
                {items.length > 0 && (
                  <div className="mt-4 rounded-2xl bg-section p-4">
                    <p className="text-sm font-bold text-ink">Order Items</p>
                    <div className="mt-2 space-y-2">
                      {items.map((it, i) => (
                        <div key={i} className="flex items-center justify-between text-sm">
                          <span className="text-body">{it.label}{it.qty ? ` × ${it.qty}` : ''}</span>
                          <span className="font-bold text-ink">{it.subtotalWP} pts</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* payment breakdown (quoted composition) */}
                {selected.pricingSnapshot && (
                  <div className="mt-4 rounded-2xl bg-section p-4">
                    <p className="text-sm font-bold text-ink">Payment Breakdown</p>
                    <p className="mt-0.5 text-xs text-faint">Charged in WashPoints · ₦ shown at this order’s frozen rate.</p>
                    <dl className="mt-2 space-y-1.5 text-sm">
                      {(selected.pricingSnapshot.subtotalWP ?? selected.pricingSnapshot.charges?.baseWP) != null && (
                        <div className="flex items-center justify-between"><dt className="text-faint">Items subtotal</dt><dd className="font-medium text-ink"><WpNgn wp={selected.pricingSnapshot.subtotalWP ?? selected.pricingSnapshot.charges?.baseWP} order={selected} /></dd></div>
                      )}
                      {selected.pricingSnapshot.charges?.commissionWP != null && (
                        <div className="flex items-center justify-between"><dt className="text-faint">Wash-rep commission</dt><dd className="font-medium text-ink"><WpNgn wp={selected.pricingSnapshot.charges.commissionWP} order={selected} /></dd></div>
                      )}
                      {(selected.pricingSnapshot.charges?.vatWP ?? selected.pricingSnapshot.vatWP) != null && (
                        <div className="flex items-center justify-between"><dt className="text-faint">VAT</dt><dd className="font-medium text-ink"><WpNgn wp={selected.pricingSnapshot.charges?.vatWP ?? selected.pricingSnapshot.vatWP} order={selected} /></dd></div>
                      )}
                      {(selected.pricingSnapshot.transportWP ?? selected.transportEstimateWp) != null && (
                        <div className="flex items-center justify-between"><dt className="text-faint">Transport / mobility</dt><dd className="font-medium text-ink"><WpNgn wp={selected.pricingSnapshot.transportWP ?? selected.transportEstimateWp} order={selected} /></dd></div>
                      )}
                      <div className="mt-1 flex items-center justify-between border-t border-dashed border-line pt-1.5">
                        <dt className="font-semibold text-ink">Total</dt>
                        <dd className="font-bold text-ink"><WpNgn wp={selected.totalWP} order={selected} exactNgn={selected.nairaEquivalentSnapshot} /></dd>
                      </div>
                    </dl>
                  </div>
                )}

                {/* settlement split (locked at garment-log / completion) */}
                {(selected.vendorShareWP || selected.repShareWP || selected.platformShareWP) ? (
                  <div className="mt-4 rounded-2xl bg-section p-4">
                    <p className="text-sm font-bold text-ink">Settlement Split</p>
                    <dl className="mt-2 space-y-1.5 text-sm">
                      <div className="flex items-center justify-between"><dt className="text-faint">Vendor earnings</dt><dd className="font-medium text-ink"><WpNgn wp={selected.vendorShareWP} order={selected} /></dd></div>
                      <div className="flex items-center justify-between"><dt className="text-faint">Rep commission</dt><dd className="font-medium text-ink"><WpNgn wp={selected.repShareWP} order={selected} /></dd></div>
                      <div className="flex items-center justify-between"><dt className="text-faint">Platform margin</dt><dd className="font-medium text-ink"><WpNgn wp={selected.platformShareWP} order={selected} /></dd></div>
                    </dl>
                  </div>
                ) : null}

                {/* timeline */}
                <div className="mt-5">
                  <p className="text-sm font-bold text-ink">Timeline</p>
                  <ol className="mt-3 space-y-4">
                    {timeline.length === 0 && <li className="text-xs text-faint">No history yet.</li>}
                    {timeline.map((t, i) => (
                      <li key={t.id} className="flex gap-3">
                        <span className="relative flex flex-col items-center">
                          <span className="flex h-5 w-5 items-center justify-center rounded-full bg-primary text-white"><Check size={12} strokeWidth={3} /></span>
                          {i < timeline.length - 1 && <span className="mt-1 w-px flex-1 bg-line" />}
                        </span>
                        <span>
                          <span className="block text-sm font-semibold text-ink">{pretty(t.toStatus)}</span>
                          <span className="text-xs text-faint">{formatDateTime(t.createdAt)}</span>
                        </span>
                      </li>
                    ))}
                  </ol>
                </div>
              </div>
            </div>

            {/* footer */}
            <div className="flex gap-3 border-t border-line px-6 py-4">
              <Button variant="outline" className="flex-1" onClick={() => setSelected(null)}>Close</Button>
              {!TERMINAL.includes(selected.status) && (
                <Button className="flex-1" loading={busy} onClick={() => complete(selected)}>
                  <Check size={16} /> Force-complete
                </Button>
              )}
            </div>
          </div>
        </div>
      )}
        {/* Admin actions modal */}
          
<Modal
  open={adminActionsOpen}
  onClose={() => setAdminActionsOpen(false)}
  title="Admin Actions"
>
  <div className="space-y-4">
    {/* Action type */}
    <div>
      <label className="mb-1.5 block text-sm font-medium text-ink">
        Action
      </label>
      <select
        value={actionType}
        onChange={(e) =>
          setActionType(e.target.value as AdminActionType)
        }
        className="w-full rounded-xl border border-line bg-white px-3 py-2.5 text-sm text-ink"
      >
        <option value="status">Update Status</option>
        <option value="vendor">Assign Vendor</option>
        <option value="rep">Assign Rep</option>
      </select>
    </div>

    {/* Update status */}
    {actionType === 'status' && (
      <div>
        <label className="mb-1.5 block text-sm font-medium text-ink">
          New Status
        </label>
        <select
          value={newStatus}
          onChange={(e) => setNewStatus(e.target.value)}
          className="w-full rounded-xl border border-line bg-white px-3 py-2.5 text-sm text-ink"
        >
          <option value="">Select status</option>
          {[
            'paid',
            'broadcasting_rep',
            'rep_assigned',
            'broadcasting_vendor',
            'vendor_assigned',
            'scheduled',
            'picked_up',
            'with_vendor',
            'in_progress',
            'ready_for_delivery',
            'out_for_delivery',
            'delivered',
            'completed',
            'cancelled',
            'disputed',
          ].map((s) => (
            <option key={s} value={s}>
              {pretty(s)}
            </option>
          ))}
        </select>
      </div>
    )}

    {/* Assign vendor: same autocomplete as Compliance */}
    {actionType === 'vendor' && (
      <EntitySearchSelect<VendorLite>
        label="Vendor"
        required
        endpoint="/vendors"
        value={vendorId}
        onChange={setVendorId}
        getId={(v) => v.id}
        getLabel={vendorLabel}
        getSub={vendorSub}
        placeholder="Search by business or owner name…"
      />
    )}

    {/* Assign rep: same autocomplete as Compliance */}
    {actionType === 'rep' && (
      <EntitySearchSelect<RepLite>
        label="Rep"
        required
        endpoint="/reps"
        value={repId}
        onChange={setRepId}
        getId={(r) => r.id}
        getLabel={repLabel}
        getSub={repSub}
        placeholder="Search by rep name…"
      />
    )}

    <div className="flex gap-3 pt-2">
      <Button
        variant="outline"
        className="flex-1"
        onClick={() => setAdminActionsOpen(false)}
      >
        Cancel
      </Button>

      <Button
        className="flex-1"
        loading={busy}
        disabled={
          (actionType === 'status' && !newStatus) ||
          (actionType === 'vendor' && !vendorId) ||
          (actionType === 'rep' && !repId)
        }
        onClick={submitAdminAction}
      >
        Apply Action
      </Button>
    </div>
  </div>
</Modal>

    </div>
  );
}
