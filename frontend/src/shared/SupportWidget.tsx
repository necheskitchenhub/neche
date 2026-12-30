import { useState, useEffect } from 'react';
import { MessageCircle, X, Send, Plus } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { supportApi } from '../lib/api';
import { useAuth } from '../lib/AuthContext';

const CATEGORIES = ['Order issue', 'Delivery', 'Payment', 'Menu', 'Other'];

export function SupportWidget() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<'home' | 'form' | 'chat'>('home');
  const [subject, setSubject] = useState('');
  const [category, setCategory] = useState(CATEGORIES[0]);
  const [description, setDescription] = useState('');
  const [orderNumber, setOrderNumber] = useState('');
  const [ticket, setTicket] = useState<any>(null);
  const [messages, setMessages] = useState<any[]>([]);
  const [reply, setReply] = useState('');
  const [sending, setSending] = useState(false);
  const [tickets, setTickets] = useState<any[]>([]);

  useEffect(() => {
    if (!user) return;
    const pending = localStorage.getItem('neche-pending-support');
    if (!pending) return;
    try {
      const payload = JSON.parse(pending);
      supportApi.create(payload).then((t: any) => {
        localStorage.removeItem('neche-pending-support');
        setTicket(t);
        supportApi.get(String(t.id)).then((d: any) => setMessages(d.messages || []));
        setView('chat');
        setOpen(true);
      }).catch(() => {});
    } catch { localStorage.removeItem('neche-pending-support'); }
  }, [user]);

  useEffect(() => {
    if (open && user) {
      supportApi.list().then((r: any) => setTickets(Array.isArray(r) ? r : r?.tickets || [])).catch(() => {});
    }
  }, [open, user]);

  const submit = async () => {
    const payload = { subject, category, description, order_number: orderNumber };
    if (!user) {
      localStorage.setItem('neche-pending-support', JSON.stringify(payload));
      navigate('/register');
      return;
    }
    const t = await supportApi.create(payload);
    setTicket(t);
    const d = await supportApi.get(String((t as any).id));
    setMessages((d as any).messages || []);
    setView('chat');
  };

  const openTicket = async (t: any) => {
    setTicket(t);
    const d = await supportApi.get(String(t.id));
    setMessages((d as any).messages || []);
    setView('chat');
  };

  const sendReply = async () => {
    if (!reply.trim() || !ticket || sending) return;
    setSending(true);
    try {
      await supportApi.reply(String(ticket.id), reply.trim());
      const d = await supportApi.get(String(ticket.id));
      setMessages((d as any).messages || []);
      setReply('');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="support-system">
      <button className="support-floating-button" onClick={() => setOpen(!open)} aria-label="Support">
        <MessageCircle />
        <span className="support-tooltip">Customer Support</span>
      </button>
      {open && (
        <div className="support-panel">
          <div className="support-panel-header">
            <div>
              <div className="support-panel-title">Customer Support</div>
              <div className="support-panel-subtitle">We're here to help</div>
            </div>
            <button className="support-modal-close" onClick={() => setOpen(false)}><X size={16} /></button>
          </div>
          <div className="support-panel-body">
            {view === 'home' && (
              <>
                <div className="support-online-indicator" style={{ marginBottom: 16 }}>Online</div>
                <button className="support-primary-action" onClick={() => setView('form')}><Plus size={16} /> New conversation</button>
                <h3 style={{ marginTop: 20, marginBottom: 10 }}>Previous conversations</h3>
                {tickets.length === 0 ? <p style={{ color: 'var(--support-muted)', fontSize: 13 }}>No previous conversations.</p> : tickets.map((t) => (
                  <div key={t.id} className="customer-ticket-card" style={{ marginBottom: 8 }} onClick={() => openTicket(t)}>
                    <div>
                      <strong>{t.subject}</strong>
                      <div style={{ fontSize: 11, color: 'var(--support-muted)' }}>{t.ticket_ref} · {t.status}</div>
                    </div>
                  </div>
                ))}
              </>
            )}
            {view === 'form' && (
              <form className="support-form" onSubmit={(e) => { e.preventDefault(); submit(); }}>
                <div className="support-form-group">
                  <label className="support-form-label">Subject</label>
                  <input className="support-form-control" value={subject} onChange={(e) => setSubject(e.target.value)} required />
                </div>
                <div className="support-form-group">
                  <label className="support-form-label">Category</label>
                  <select className="support-form-control" value={category} onChange={(e) => setCategory(e.target.value)}>
                    {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
                  </select>
                </div>
                <div className="support-form-group">
                  <label className="support-form-label">Description</label>
                  <textarea className="support-form-control" value={description} onChange={(e) => setDescription(e.target.value)} required />
                </div>
                <div className="support-form-group">
                  <label className="support-form-label">Order number (optional)</label>
                  <input className="support-form-control" value={orderNumber} onChange={(e) => setOrderNumber(e.target.value)} />
                </div>
                <button className="support-primary-action" type="submit">Submit ticket</button>
                <button type="button" className="support-secondary-action" onClick={() => setView('home')}>Back</button>
              </form>
            )}
            {view === 'chat' && ticket && (
              <div className="support-chat">
                <div className="support-chat-header">
                  <strong>{ticket.subject}</strong>
                  <div style={{ fontSize: 11, color: 'var(--support-muted)' }}>{ticket.ticket_ref} · {ticket.status}</div>
                </div>
                <div className="support-chat-messages">
                  {messages.map((m) => (
                    <div key={m.id} className={`support-message ${m.sender_type === 'customer' ? 'customer' : 'admin'}`}>
                      <div className="support-message-bubble">{m.body}</div>
                      <div className="support-message-time">{new Date(m.created_at).toLocaleString()}</div>
                    </div>
                  ))}
                </div>
                <div className="support-chat-composer">
                  <textarea value={reply} onChange={(e) => setReply(e.target.value)} placeholder="Type a message..." />
                  <button className="support-chat-send" onClick={sendReply}><Send size={16} /></button>
                </div>
                <button className="support-secondary-action" style={{ marginTop: 8 }} onClick={() => setView('home')}>Back</button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}