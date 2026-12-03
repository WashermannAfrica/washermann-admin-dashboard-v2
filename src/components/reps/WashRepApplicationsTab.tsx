'use client';

import { useCallback, useEffect, useState } from 'react';
import { Check, X, Eye } from 'lucide-react';
import { api } from '@/lib/api';
import { apiErr } from '@/lib/apiError';
import { DataTable, Column } from '@/components/ui/DataTable';
import { Chip } from '@/components/ui/Chip';
import { Spinner } from '@/components/ui/Spinner';
import { Button } from '@/components/ui/Button';
import type { Paginated } from '@/types';
import type { WashRepApplication, WashRepApplicationStatus } from '@/types/ops';

/**
 * Wash Rep applications submitted from the mobile app and marketing site.
 * The admin reviews each one and sets its status; an accepted applicant is
 * then provisioned as a rep via the normal "create rep" flow.
 */
export function WashRepApplicationsTab() {
  const [rows, setRows] = useState<WashRepApplication[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    api
      .get<Paginated<WashRepApplication>>('/washrep-applications?limit=100')
      .then((res) => setRows(res.data.data))
      .catch((err) => setError(apiErr(err)))
      .finally(() => setLoading(false));
  }, []);

  useEffect(load, [load]);

  async function setStatus(app: WashRepApplication, status: WashRepApplicationStatus) {
    setBusyId(app.id);
    setError('');
    try {
      await api.patch(`/washrep-applications/${app.id}/status`, { status });
      load();
    } catch (err) {
      setError(apiErr(err));
    } finally {
      setBusyId(null);
    }
  }

  const columns: Column<WashRepApplication>[] = [
    {
      key: 'name',
      header: 'Name',
      sortable: true,
      value: (r) => r.fullName,
      render: (r) => <span className="font-medium text-ink">{r.fullName}</span>,
    },
    { key: 'email', header: 'Email', render: (r) => <span className="text-body">{r.email}</span> },
    { key: 'phone', header: 'Phone', render: (r) => <span className="text-body">{r.phone}</span> },
    { key: 'area', header: 'Area', render: (r) => <span className="text-body">{r.areaOfLagos}</span> },
    {
      key: 'experience',
      header: 'Experience',
      render: (r) => (
        <div className="flex flex-wrap gap-1">
          {r.workedLogistics && <Chip>Logistics</Chip>}
          {r.workedLaundromat && <Chip>Laundromat</Chip>}
          {!r.workedLogistics && !r.workedLaundromat && <span className="text-xs text-faint">—</span>}
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      sortable: true,
      value: (r) => r.status,
      render: (r) => <Chip>{r.status}</Chip>,
    },
    {
      key: 'actions',
      header: '',
      render: (r) =>
        r.status === 'new' || r.status === 'reviewing' ? (
          <div className="flex justify-end gap-2">
            {r.status === 'new' && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => setStatus(r, 'reviewing')}
                disabled={busyId === r.id}
              >
                <Eye size={14} /> Reviewing
              </Button>
            )}
            <Button
              size="sm"
              variant="soft"
              onClick={() => setStatus(r, 'accepted')}
              disabled={busyId === r.id}
            >
              <Check size={14} /> Accept
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => setStatus(r, 'rejected')}
              disabled={busyId === r.id}
            >
              <X size={14} /> Reject
            </Button>
          </div>
        ) : (
          <span className="text-xs text-faint">—</span>
        ),
    },
  ];

  if (loading) {
    return (
      <div className="flex justify-center py-16 text-primary">
        <Spinner size="lg" />
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {error && <p className="rounded-xl bg-danger-bg px-4 py-2 text-sm text-danger">{error}</p>}
      <DataTable
        columns={columns}
        rows={rows}
        searchPlaceholder="Search applications"
        filters={[{ label: 'Status', options: [] }]}
        pageSize={10}
        emptyText="No wash rep applications yet."
      />
    </div>
  );
}
