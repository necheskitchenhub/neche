import { Map, Clock3 } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import type { OutletOption } from '../types';

type LocationsPageProps = {
  outlet: string;
  setOutlet: (o: string) => void;
  outlets?: OutletOption[];
  title?: string;
};

const FALLBACK: OutletOption[] = [];

export function LocationsPage({ outlet, setOutlet, outlets, title }: LocationsPageProps) {
  const navigate = useNavigate();
  const locations = outlets && outlets.length ? outlets : FALLBACK;
  return (
    <div className="locations-page">
      <section className="locations-hero">
        <div className="locations-copy">
          <span className="eyebrow">COME SAY HELLO</span>
          <h2>{title || <>Find your <em>Neche's.</em></>}</h2>
          <p>Choose the outlet that works best for you.</p>
        </div>
      </section>
      <div className="location-grid">
        {locations.map((loc, i) => (
          <article
            key={loc.id + loc.name}
            className={`location-card${loc.name === outlet ? ' selected' : ''}`}
            onClick={() => { setOutlet(loc.name); navigate('/menu'); }}
          >
            <div className="location-photo">
              <Map size={30} />
              <span className="location-number">{String(i + 1).padStart(2, '0')}</span>
            </div>
            <div className="location-card-copy">
              <span className="live-pill"><span>●</span> {loc.status || 'Operating'}</span>
              <h3>{loc.name}</h3>
              <p><Map size={14} /> {loc.address}</p>
              <div className="location-meta">
                <span><Clock3 size={14} /> {loc.hours || 'Mon–Sat: 8:00 AM – 10:00 PM'}</span>
                {loc.phone ? <span>{loc.phone}</span> : null}
              </div>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
