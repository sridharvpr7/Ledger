import { Bell, ChevronRight } from 'lucide-react';
import { useLedger } from '../../store/LedgerContext';
import { Modal } from '../ui/Modal';

export function NotificationsModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { data, markNotificationRead, markAllNotificationsRead, setRoute } = useLedger();

  return (
    <Modal open={open} onClose={onClose} title="Notifications">
      {data.notifications.length === 0 ? (
        <div className="py-10 text-center text-[13px]" style={{ color: 'var(--muted)' }}>
          No notifications right now.
        </div>
      ) : (
        <div className="space-y-3">
          {data.notifications.map((n) => (
            <button
              key={n.id}
              type="button"
              onClick={() => {
                markNotificationRead(n.id);
                if (n.actionRoute) {
                  setRoute(n.actionRoute);
                  onClose();
                }
              }}
              className="w-full text-left p-3.5 rounded-2xl flex items-center justify-between gap-3 transition-colors"
              style={{
                background: n.isRead ? 'transparent' : 'var(--field)',
                border: '1px solid var(--edge)',
              }}
            >
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
                  style={{
                    background: n.kind === 'budget' ? 'var(--warn-soft)' : 'var(--accent-soft)',
                    color: n.kind === 'budget' ? 'var(--warn)' : 'var(--accent)',
                  }}
                >
                  <Bell size={16} />
                </div>
                <div className="min-w-0">
                  <div className="text-[14px] font-medium truncate">{n.title}</div>
                  <div className="text-[12px] truncate" style={{ color: 'var(--muted)' }}>
                    {n.body}
                  </div>
                </div>
              </div>
              <ChevronRight size={16} style={{ color: 'var(--muted)' }} />
            </button>
          ))}

          <button
            type="button"
            onClick={markAllNotificationsRead}
            className="w-full text-[13px] font-medium pt-2"
            style={{ color: 'var(--text)' }}
          >
            Mark all as read
          </button>
        </div>
      )}
    </Modal>
  );
}
