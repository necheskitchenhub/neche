import { useState, useEffect } from 'react';
import { Gift, ChevronRight, Settings } from 'lucide-react';
import { customersApi } from '../../lib/api';

type LoyaltyProps = {
  flash: (msg: string) => void;
};

export function LoyaltyPage({ flash }: LoyaltyProps) {
  const [live, setLive] = useState<{ members: number; outstanding: number; redemptions: number } | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let cancelled = false;
    customersApi.loyalty().then((res) => {
      if (cancelled) return;
      const s = res.stats as { members?: number; points_outstanding?: number; redemptions?: number };
      setLive({ members: Number(s.members) || 0, outstanding: Number(s.points_outstanding) || 0, redemptions: Number(s.redemptions) || 0 });
      setLoading(false);
    }).catch(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);
  return (
    <div className="page-content">
      <div className="loyalty-hero">
        <div>
          <span className="eyebrow">NECHE’S REWARDS</span>
          <h2>Good food deserves good rewards.</h2>
          <p>Give customers a reason to make Neche’s their favourite stop.</p>
          <button className="light-btn" onClick={() => flash('Loyalty programme settings opened.')}>
            <Settings size={15} /> Configure programme
          </button>
        </div>
        <div className="loyalty-stamp">
          <Gift size={48} />
          <b>NECHE POINTS</b>
          <small>Every order brings you closer.</small>
        </div>
      </div>
      <div className="stat-grid compact-stats">
        <div className="stat-card"><span>Members enrolled</span><strong>{live ? live.members.toLocaleString('en-NG') : '—'}</strong><small>{live ? 'Live from customer book' : 'Loading…'}</small></div>
        <div className="stat-card"><span>Points outstanding</span><strong>{live ? live.outstanding.toLocaleString('en-NG') : '—'}</strong><small>{live ? 'Across all members' : 'Loading…'}</small></div>
        <div className="stat-card"><span>Referrals made</span><strong>{live ? '0' : '—'}</strong><small>{live ? 'Point deductions recorded' : 'Loading…'}</small></div>
        <div className="stat-card"><span>Rewards redeemed</span><strong>{live ? live.redemptions.toLocaleString('en-NG') : '—'}</strong><small>{live ? 'Point deductions recorded' : 'Loading…'}</small></div>
      </div>
      <div className="bottom-grid">
        <section className="panel">
          <div className="panel-heading">
            <div>
              <h3>Reward tiers</h3>
              <p>Recognise your regulars</p>
            </div>
          </div>
          {[['🥉', 'Foodie', '0 – 499 points'], ['🥈', 'Regular', '500 – 1,499 points'], ['🥇', 'VIP foodie', '1,500+ points']].map(r => (
            <div className="tier-row" key={r[1]}>
              <span>{r[0]}</span>
              <div><b>{r[1]}</b><small>{r[2]}</small></div>
              <ChevronRight size={17} />
            </div>
          ))}
        </section>
        <section className="panel">
          <div className="panel-heading">
            <div>
              <h3>Referral programme</h3>
              <p>Reward customers who spread the word</p>
            </div>
          </div>
          <div className="referral-box">
            <Gift size={25} />
            <h3>Give ₦500, get ₦500</h3>
            <p>New customers receive a welcome reward. Referrers earn ₦500 after a successful first order.</p>
            <button className="outline-btn" onClick={() => flash('Referral link copied to clipboard in the live version.')}>
              <span>necheskitchen.com.ng/refer</span>
              <span>📋</span>
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
