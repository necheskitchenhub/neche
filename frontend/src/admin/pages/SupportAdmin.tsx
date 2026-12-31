import { useState, useEffect, useRef } from 'react';
import { Bell, Send } from 'lucide-react';
import { supportApi } from '../../lib/api';
import { notificationsApi } from '../../lib/api';

export function SupportAdminPage({ flash }: { flash: (m: string) => void }) {
  const [tickets, setTickets] = useState<any[]>([]);
  const [selected, setSelected] = useState<any>(null);
  const [messages, setMessages] = useState<any[]>([]);
  const [reply, setReply] = useState('');
  const [sending, setSending] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [audioReady, setAudioReady] = useState(false);
  const prevUnreadRef = useRef<number>(0);

  const load = () => supportApi.list().then((r: any) => {
    const list = Array.isArray(r) ? r : r?.tickets || [];
    const unread = list.filter((t: any) => t.admin_unread).length;
    setTickets(list);
    setUnreadCount(unread);
    if (audioReady && unread > prevUnreadRef.current) {
      try {
        const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.connect(gain); gain.connect(ctx.destination);
        osc.frequency.value = 880; gain.gain.value = 0.15;
        osc.start(); osc.stop(ctx.currentTime + 0.25);
      } catch { /* ignore */ }
    }
    prevUnreadRef.current = unread;
  }).catch(() => flash('Failed to load tickets'));

  useEffect(() => {
    load();
    const id = setInterval(load, 15000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const enableAudio = () => { setAudioReady(true); };
    document.addEventListener('mousedown', enableAudio, { once: true });
    document.addEventListener('touchstart', enableAudio, { once: true });
    return () => {
      document.removeEventListener('mousedown', enableAudio);
      document.removeEventListener('touchstart', enableAudio);
    };
  }, []);

  const open = async (t: any) => {
    setSelected(t);
    const d: any = await supportApi.get(String(t.id));
    setMessages(d.messages || []);
    if (t.admin_unread) {
      try { supportApi.markRead(String(t.id)); } catch { /* ignore */ }
      setTickets(list => list.map(x => x.id === t.id ? { ...x, admin_unread: false } : x));
    }
  };

  const send = async () => {
    if (!reply.trim() || !selected || sending) return;
    setSending(true);
    try {
      await supportApi.reply(String(selected.id), reply.trim());
      const d: any = await supportApi.get(String(selected.id));
      setMessages(d.messages || []);
      setReply('');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="admin-support-page support-system">
      <div className="admin-support-header">
        <div>
          <h1 className="admin-support-title">Customer Support</h1>
          <p className="admin-support-subtitle">Manage customer tickets and conversations</p>
        </div>
        <button className="support-primary-action" style={{ width: 'auto', padding: '0 18px' }} onClick={() => notificationsApi.markAllRead().catch(() => {})}>
          <Bell size={18} /> {unreadCount > 0 ? `${unreadCount} unread` : 'Notifications'}
        </button>
      </div>
      <div className="support-table-container">
        <table className="support-table">
          <thead><tr><th>Ticket</th><th>Customer</th><th>Subject</th><th>Category</th><th>Status</th><th>Priority</th><th>Action</th></tr></thead>
          <tbody>
            {tickets.map((t) => (
              <tr key={t.id} style={{ background: t.admin_unread ? '#fff' : '#E9F5EE' }}>
                <td>{t.ticket_ref}</td>
                <td>{t.customer_name}</td>
                <td>{t.subject}</td>
                <td>{t.category}</td>
                <td><span className={`support-status ${t.status}`}>{t.status}</span></td>
                <td><span className={`support-priority ${t.priority}`}>{t.priority}</span></td>
                <td><button className="support-secondary-action" onClick={() => open(t)}>Open</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {selected && (
        <div className="admin-ticket-workspace" style={{ marginTop: 20 }}>
          <div className="admin-ticket-main">
            <div className="support-chat">
              <div className="support-chat-header"><strong>{selected.subject}</strong><div style={{ fontSize: 11, color: 'var(--support-muted)' }}>{selected.ticket_ref}</div></div>
              <div className="support-chat-messages">
                {messages.map((m) => (
                  <div key={m.id} className={`support-message ${m.sender_type === 'customer' ? 'customer' : 'admin'}`}>
                    <div className="support-message-bubble">{m.body}</div>
                    <div className="support-message-time">{new Date(m.created_at).toLocaleString()}</div>
                  </div>
                ))}
              </div>
              <div className="support-chat-composer">
                <textarea value={reply} onChange={(e) => setReply(e.target.value)} placeholder="Reply..." />
                <button className="support-chat-send" onClick={send} disabled={sending}><Send size={16} /></button>
              </div>
            </div>
          </div>
          <div className="admin-ticket-sidebar">
            <div className="admin-ticket-info-card">
              <h3>Ticket details</h3>
              <div className="admin-ticket-info-row"><span className="admin-ticket-info-label">Status</span><span className="admin-ticket-info-value">{selected.status}</span></div>
              <div className="admin-ticket-info-row"><span className="admin-ticket-info-label">Priority</span><span className="admin-ticket-info-value">{selected.priority}</span></div>
              <div className="admin-ticket-info-row"><span className="admin-ticket-info-label">Category</span><span className="admin-ticket-info-value">{selected.category}</span></div>
              <div className="admin-ticket-info-row"><span className="admin-ticket-info-label">Customer</span><span className="admin-ticket-info-value">{selected.customer_name}</span></div>
              {selected.order_number && <div className="admin-ticket-info-row"><span className="admin-ticket-info-label">Order</span><span className="admin-ticket-info-value">{selected.order_number}</span></div>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}