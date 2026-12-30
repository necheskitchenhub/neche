import { useState, useEffect } from 'react';
import { supportApi } from '../../lib/api';
import { Headphones } from 'lucide-react';

export function SupportAdminPage({ flash }: { flash: (m: string) => void }) {
  const [tickets, setTickets] = useState<any[]>([]);
  const [selected, setSelected] = useState<any>(null);
  const [messages, setMessages] = useState<any[]>([]);
  const [reply, setReply] = useState('');

  const load = () => supportApi.list().then((r: any) => setTickets(Array.isArray(r) ? r : r?.tickets || [])).catch(() => flash('Failed to load tickets'));
  useEffect(() => { load(); }, []);

  const open = async (t: any) => {
    setSelected(t);
    const d: any = await supportApi.get(String(t.id));
    setMessages(d.messages || []);
  };

  const send = async () => {
    if (!reply.trim() || !selected) return;
    await supportApi.reply(String(selected.id), reply.trim());
    const d: any = await supportApi.get(String(selected.id));
    setMessages(d.messages || []);
    setReply('');
  };

  return (
    <div className="admin-support-page support-system">
      <div className="admin-support-header">
        <div>
          <h1 className="admin-support-title">Customer Support</h1>
          <p className="admin-support-subtitle">Manage customer tickets and conversations</p>
        </div>
      </div>
      <div className="support-table-container">
        <table className="support-table">
          <thead><tr><th>Ticket</th><th>Customer</th><th>Subject</th><th>Category</th><th>Status</th><th>Priority</th><th>Action</th></tr></thead>
          <tbody>
            {tickets.map((t) => (
              <tr key={t.id}>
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
                <button className="support-chat-send" onClick={send}><Headphones size={16} /></button>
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