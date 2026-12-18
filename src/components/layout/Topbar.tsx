'use client';

import { useState, useEffect, useCallback } from 'react';
import { Search, Bell, Plus, ChevronDown, RefreshCw, LogOut, UserRound, Settings as SettingsIcon, ShoppingBag, Building2, WashingMachine, ShieldCheck, Ticket } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useAuthStore } from '@/store/auth.store';
import { Avatar } from '@/components/ui/Avatar';
import { ConfirmModal } from '@/components/ui/Modal';
import api from '@/lib/api';

type AdminNotification = {
  id: string;
  title: string;
  body: string;
  type: string;
  metadata: { orderId?: string; orderRef?: string; kind?: string } | null;
  isRead: boolean;
  createdAt: string;
};

/** Compact "time ago" label from an ISO timestamp. */
function timeAgo(iso: string): string {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return '';
  const secs = Math.max(0, Math.round((Date.now() - then) / 1000));
  if (secs < 60) return 'just now';
  const mins = Math.round(secs / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.round(hrs / 24);
  return `${days}d ago`;
}

const QUICK_ACTIONS = [
  { label: 'New Order', icon: <ShoppingBag size={15} />, href: '/orders' },
  { label: 'Add Company', icon: <Building2 size={15} />, href: '/companies' },
  { label: 'Add Washerman', icon: <WashingMachine size={15} />, href: '/washerman' },
  { label: 'Create Coupon', icon: <Ticket size={15} />, href: '/washer-points' },
  { label: 'Invite Admin', icon: <ShieldCheck size={15} />, href: '/staff' },
];

export function Topbar() {
  const router = useRouter();
  const { user, logout } = useAuthStore();
  const [menuOpen, setMenuOpen] = useState(false);
  const [logoutOpen, setLogoutOpen] = useState(false);
  const [quickOpen, setQuickOpen] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  const [spinning, setSpinning] = useState(false);
  const [notifications, setNotifications] = useState<AdminNotification[]>([]);
  const [unread, setUnread] = useState(0);

  const loadUnread = useCallback(async () => {
    try {
      const { data } = await api.get('/notifications/me/unread-count');
      setUnread(data?.count ?? data?.data?.count ?? 0);
    } catch {
      /* non-fatal — leave the badge as-is */
    }
  }, []);

  const loadNotifications = useCallback(async () => {
    try {
      const { data } = await api.get('/notifications/me', { params: { limit: 8 } });
      setNotifications((data?.data ?? []) as AdminNotification[]);
    } catch {
      /* non-fatal */
    }
  }, []);

  // Poll the unread count so the badge stays current without a manual refresh.
  useEffect(() => {
    loadUnread();
    const id = setInterval(loadUnread, 60_000);
    return () => clearInterval(id);
  }, [loadUnread]);

  // Pull the latest list whenever the panel is opened.
  useEffect(() => {
    if (bellOpen) loadNotifications();
  }, [bellOpen, loadNotifications]);

  async function markAllRead() {
    setUnread(0);
    setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
    try {
      await api.post('/notifications/me/read-all');
    } catch {
      loadUnread();
    }
  }

  function openNotification(n: AdminNotification) {
    setBellOpen(false);
    if (!n.isRead) {
      setUnread((u) => Math.max(0, u - 1));
      api.post(`/notifications/me/${n.id}/read`).catch(() => {});
    }
    if (n.metadata?.orderId || n.type === 'order') router.push('/orders');
  }

  function handleLogout() {
    logout();
    document.cookie = 'wm-admin-token=; path=/; max-age=0';
    window.location.href = '/login';
  }

  function handleRefresh() {
    setSpinning(true);
    router.refresh();
    setTimeout(() => setSpinning(false), 700);
  }

  return (
    <header className="flex h-16 shrink-0 items-center justify-between gap-4 border-b border-line bg-white px-6">
      {/* Search */}
      <div className="relative w-72 max-w-full">
        <Search size={15} className="absolute left-4 top-1/2 -translate-y-1/2 text-faint" />
        <input
          placeholder="Search for anything"
          className="h-10 w-full rounded-full bg-section pl-10 pr-4 text-[13px] placeholder:text-faint focus:outline-none focus:ring-2 focus:ring-primary/30"
        />
      </div>

      <div className="flex items-center gap-3">
        {/* Quick actions */}
        <div className="relative">
          <button
            onClick={() => setQuickOpen((o) => !o)}
            className="flex h-10 items-center gap-2 rounded-full bg-primary px-4 text-[13px] font-semibold text-white transition-colors hover:bg-primary-dark"
          >
            <Plus size={15} /> Quick Actions <ChevronDown size={14} />
          </button>
          {quickOpen && (
            <>
              <div className="fixed inset-0 z-30" onClick={() => setQuickOpen(false)} />
              <div className="absolute right-0 z-40 mt-2 w-52 overflow-hidden rounded-2xl border border-line bg-white py-1.5 shadow-xl">
                {QUICK_ACTIONS.map((a) => (
                  <button
                    key={a.label}
                    onClick={() => { setQuickOpen(false); router.push(a.href); }}
                    className="flex w-full items-center gap-2.5 px-4 py-2.5 text-[13px] text-body hover:bg-section"
                  >
                    <span className="text-faint">{a.icon}</span> {a.label}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>

        <button
          onClick={handleRefresh}
          className="flex h-9 w-9 items-center justify-center rounded-full text-body transition-colors hover:bg-section"
          title="Refresh"
        >
          <RefreshCw size={15} className={spinning ? 'animate-spin' : ''} />
        </button>

        {/* Bell */}
        <div className="relative">
          <button
            onClick={() => setBellOpen((o) => !o)}
            className="relative flex h-9 w-9 items-center justify-center rounded-full text-body transition-colors hover:bg-section"
          >
            <Bell size={16} />
            {unread > 0 && (
              <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full border-2 border-white bg-danger px-1 text-[9px] font-bold leading-none text-white">
                {unread > 9 ? '9+' : unread}
              </span>
            )}
          </button>
          {bellOpen && (
            <>
              <div className="fixed inset-0 z-30" onClick={() => setBellOpen(false)} />
              <div className="absolute right-0 z-40 mt-2 w-80 overflow-hidden rounded-2xl border border-line bg-white shadow-xl">
                <div className="flex items-center justify-between border-b border-line px-4 py-3">
                  <p className="text-[13px] font-bold text-ink">Notifications</p>
                  {unread > 0 ? (
                    <button
                      onClick={markAllRead}
                      className="text-xs font-semibold text-primary hover:underline"
                    >
                      Mark all read
                    </button>
                  ) : (
                    <span className="text-xs text-faint">Up to date</span>
                  )}
                </div>
                <div className="max-h-96 overflow-y-auto">
                  {notifications.length === 0 ? (
                    <div className="px-4 py-8 text-center">
                      <p className="text-[13px] font-semibold text-ink">You&apos;re all caught up</p>
                      <p className="mt-1 text-xs text-faint">New orders and alerts will show up here.</p>
                    </div>
                  ) : (
                    notifications.map((n) => (
                      <button
                        key={n.id}
                        onClick={() => openNotification(n)}
                        className={`flex w-full flex-col items-start border-b border-line px-4 py-3 text-left last:border-0 hover:bg-section ${n.isRead ? '' : 'bg-primary/5'}`}
                      >
                        <div className="flex w-full items-start gap-2">
                          {!n.isRead && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-primary" />}
                          <div className={n.isRead ? 'pl-4' : ''}>
                            <p className="text-[13px] font-semibold text-ink">{n.title}</p>
                            <p className="mt-0.5 text-xs text-faint">{n.body}</p>
                            <p className="mt-1 text-[11px] text-faint">{timeAgo(n.createdAt)}</p>
                          </div>
                        </div>
                      </button>
                    ))
                  )}
                </div>
              </div>
            </>
          )}
        </div>

        {/* Avatar + menu */}
        <div className="relative">
          <button onClick={() => setMenuOpen((o) => !o)} className="flex items-center">
            <Avatar name={user?.fullName ?? 'Admin User'} size={36} dot />
          </button>
          {menuOpen && (
            <>
              <div className="fixed inset-0 z-30" onClick={() => setMenuOpen(false)} />
              <div className="absolute right-0 z-40 mt-2 w-52 overflow-hidden rounded-2xl border border-line bg-white py-1.5 shadow-xl">
                <div className="border-b border-line px-4 py-2.5">
                  <p className="truncate text-[13px] font-semibold text-ink">{user?.fullName ?? 'Admin User'}</p>
                  <p className="truncate text-xs text-faint">{user?.email ?? 'admin@washermann.com'}</p>
                </div>
                <button onClick={() => { setMenuOpen(false); router.push('/settings'); }} className="flex w-full items-center gap-2.5 px-4 py-2.5 text-[13px] text-body hover:bg-section">
                  <UserRound size={15} /> Profile
                </button>
                <button onClick={() => { setMenuOpen(false); router.push('/settings'); }} className="flex w-full items-center gap-2.5 px-4 py-2.5 text-[13px] text-body hover:bg-section">
                  <SettingsIcon size={15} /> Settings
                </button>
                <button onClick={() => { setMenuOpen(false); setLogoutOpen(true); }} className="flex w-full items-center gap-2.5 px-4 py-2.5 text-[13px] text-danger hover:bg-danger-bg">
                  <LogOut size={15} /> Logout
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Logout confirm — matches Logout_.png */}
      <ConfirmModal
        open={logoutOpen}
        onClose={() => setLogoutOpen(false)}
        onConfirm={handleLogout}
        icon={<LogOut size={20} />}
        title="Logout?"
        body="You are about to log out of the Washermann Admin. Any unsaved changes will be lost."
        confirmLabel="Logout"
      />
    </header>
  );
}
