import { ArrowRight, Map, Clock3, Utensils, ArrowUpRight, Search, ChevronDown, Leaf, Star, Plus } from 'lucide-react';
import { NavLink } from 'react-router-dom';
import type { Food, OutletOption } from '../types';
import type { SiteContent } from '../../shared/siteContent';
import { useState, useEffect } from 'react';
import { ReviewPopup } from '../../shared/ReviewPopup';
import { reviewsApi } from '../../lib/api';

type HomePageProps = {
  foods: Food[];
  outlet: string;
  setOutlet: (o: string) => void;
  category: string;
  setCategory: (c: string) => void;
  query: string;
  setQuery: (v: string) => void;
  outletMenu: boolean;
  setOutletMenu: (m: boolean) => void;
  onAddToCart: (food: Food) => void;
  onSetNotice: (msg: string) => void;
  outlets?: OutletOption[];
  content?: SiteContent;
};

const money = (n: number) => '₦' + n.toLocaleString('en-NG');

export function HomePage({
  foods,
  outlet,
  setOutlet,
  category,
  setCategory,
  query,
  setQuery,
  outletMenu,
  setOutletMenu,
  onAddToCart,
  onSetNotice,
  outlets,
  content,
}: HomePageProps) {
  const categories = ['All', ...Array.from(new Set(foods.map((f) => f.category)))];
  const outletNames = outlets && outlets.length ? outlets.map((o) => o.name) : ['UI Main Gate', 'UI Second Gate'];
  const popular = foods.filter(f => f.popular);
  const filtered = foods.filter(
    food =>
      (category === 'All' || food.category === category) &&
      (food.name.toLowerCase().includes(query.toLowerCase()) ||
        food.description.toLowerCase().includes(query.toLowerCase()))
  );
  const [guestReviewOpen, setGuestReviewOpen] = useState(false);
  const [homeReviews, setHomeReviews] = useState<any[]>([]);

  useEffect(() => {
    let cancelled = false;
    reviewsApi.list({ limit: 20 })
      .then((res) => {
        if (!cancelled) setHomeReviews(res.reviews || []);
      })
      .catch(() => { /* keep empty */ });
    return () => { cancelled = true; };
  }, []);

  return (
    <>
      <section className="hero" id="home">
        <div className="hero-copy">
          <div className="eyebrow">
            <span></span> THE TASTE YOU'VE BEEN WAITING FOR
          </div>
          <h1>
            {content?.heroTitle || 'Good food.'}
            <br />
            <em>{content?.heroAccent || 'Great days.'}</em>
          </h1>
          <p>
            {content?.heroDescription ||
              'Your cravings called. We answered with freshly made Nigerian favourites, generous portions and the kind of flavour that brings people together.'}
          </p>
          <div className="hero-actions">
            <NavLink className="primary-btn" to="/menu">
              {content?.heroCta || 'Explore the menu'} <span>→</span>
            </NavLink>
            <NavLink className="text-link" to="/locations">
              Find an outlet <Map size={16} />
            </NavLink>
          </div>
          <div className="hero-proof">
            <div className="proof-avatars">
              <span>N</span>
              <span>K</span>
              <span>+</span>
            </div>
            <div>
              <strong>Made fresh, made with care</strong>
              <small>Your neighbourhood kitchen at UI</small>
            </div>
          </div>
        </div>
        <div className="hero-art">
          <div className="hero-photo">
            <img
              src="https://images.unsplash.com/photo-1604329760661-e71dc83f8f26?auto=format&fit=crop&w=1200&q=90"
              alt="A delicious Nigerian rice meal"
            />
          </div>
          <div className="photo-stamp">
            <span>NECHE'S</span>
            <strong>
              Made with
              <br />
              love & flavour.
            </strong>
            <small>EST. WITH PASSION</small>
          </div>
          <div className="floating-note">
            <span>✳</span>
            <div>
              <b>Freshly made</b>
              <small>Just for you</small>
            </div>
          </div>
        </div>
        <div className="hero-bottom">
          <span>01 — 03</span>
          <span className="hero-line"></span>
          <span>GOOD FOOD IS ALWAYS A GOOD IDEA</span>
        </div>
      </section>

      <section className="order-ribbon">
        <div>
          <span className="ribbon-icon">
            <span>🍴</span>
          </span>
          <span>
            <b>Order your favourites</b>
            <small>Skip the queue. Order ahead.</small>
          </span>
        </div>
        <div>
          <span className="ribbon-icon">
            <span>⏱</span>
          </span>
          <span>
            <b>Made when you order</b>
            <small>Freshness is our standard.</small>
          </span>
        </div>
        <div>
          <span className="ribbon-icon">
            <Map size={20} />
          </span>
          <span>
            <b>Two convenient outlets</b>
            <small>Pick the location closest to you.</small>
          </span>
        </div>
      </section>

      <section className="story-section" id="story">
        <div className="story-image">
          <img
            src="https://images.unsplash.com/photo-1555939594-58d7cb561ad1?auto=format&fit=crop&w=1100&q=85"
            alt="Freshly prepared food being served"
          />
          <div className="story-badge">
            A LITTLE
            <br />
            <b>MORE LOVE</b>
            <br />
            IN EVERY BITE
          </div>
        </div>
        <div className="story-copy">
          <div className="eyebrow">
            <span></span> A KITCHEN WITH HEART
          </div>
          <h2>
            {content?.storyTitle || (
              <>
                Not just a meal.
                <br />
                <em>A little moment of happiness.</em>
              </>
            )}
          </h2>
          <p>
            {content?.storyDescription ||
              "At Neche's Kitchen, we believe everyday meals deserve to feel special. That's why we bring together familiar Nigerian flavours, fresh ingredients and thoughtful preparation in every order."}
          </p>
          <NavLink to="/menu" className="text-link">
            Find your next favourite <span>→</span>
          </NavLink>
          <div className="story-stats">
            <div>
              <strong>02</strong>
              <small>UI outlets</small>
            </div>
            <div>
              <strong>100%</strong>
              <small>Made with care</small>
            </div>
            <div>
              <strong>∞</strong>
              <small>Good food moments</small>
            </div>
          </div>
        </div>
      </section>

      <section className="menu-section section-wrap" id="menu">
        <div className="section-heading">
          <div>
            <div className="eyebrow">
              <span></span> THE GOOD STUFF
            </div>
            <h2>
              {content?.menuTitle || "What's cooking"}<span>?</span>
            </h2>
            <p>{content?.menuDescription || 'Made fresh, packed with flavour, and ready for your table.'}</p>
          </div>
          <div className="menu-search">
            <Search size={18} />
            <input
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder="Search dishes..."
              aria-label="Search menu"
            />
          </div>
        </div>
        <div className="menu-toolbar">
          <div className="category-tabs">
            {categories.map(item => (
              <button
                key={item}
                className={category === item ? 'category active' : 'category'}
                onClick={() => setCategory(item)}
              >
                {item}
              </button>
            ))}
          </div>
          <div className="outlet-picker-wrap">
            <button
              className="outlet-picker"
              onClick={() => setOutletMenu(!outletMenu)}
            >
              <Map size={16} />
              <span>{outlet || 'Select your outlet'}</span>
              <ChevronDown size={15} />
            </button>
            {outletMenu && (
              <div className="outlet-dropdown">
                {outletNames.map((name) => (
                  <button key={name} onClick={() => { setOutlet(name); setOutletMenu(false); }}>
                    {name} <small>University of Ibadan</small>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
        <div className="food-grid">
          {filtered.map(food => (
            <article className="food-card" key={food.id}>
              <div className="food-image">
                <img src={food.image} alt={food.name} />
                {food.tag && <span className="food-tag">{food.tag}</span>}
                <button
                  className="quick-add"
                  onClick={() => {
                    onAddToCart(food);
                    onSetNotice(food.name + ' added to your order.');
                  }}
                  aria-label={'Add ' + food.name}
                >
                  <span>+</span>
                </button>
              </div>
              <div className="food-info">
                <div>
                  <h3>{food.name}</h3>
                  <p>{food.description}</p>
                </div>
                <div className="food-bottom">
                  <strong>{money(food.price)}</strong>
                  <button
                    onClick={() => {
                      onAddToCart(food);
                      onSetNotice(food.name + ' added to your order.');
                    }}
                  >
                    Add to order <span>+</span>
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
        {filtered.length === 0 && (
          <div className="empty-menu">
            <Search size={28} />
            <h3>No dishes found</h3>
            <p>Try another search or choose a different category.</p>
            <button
              onClick={() => {
                setQuery('');
                setCategory('All');
              }}
            >
              Clear filters
            </button>
          </div>
        )}
        <div className="menu-footnote">
          <span>
            <span>🍃</span> Prepared fresh daily
          </span>
          <span>Menu and prices may vary by outlet.</span>
        </div>
      </section>

      <section className="reviews-section">
        <div className="reviews-header">
          <div>
            <span>CUSTOMER REVIEWS</span>
            <h2>What our customers say</h2>
          </div>
          <button className="text-link" onClick={() => setGuestReviewOpen(true)}>
            <Plus size={14} /> Drop a review
          </button>
        </div>
        <div className="reviews-grid">
          {homeReviews.length === 0 ? (
            <div className="reviews-empty">
              <Star size={24} />
              <p>No reviews yet. Be the first to share your experience.</p>
            </div>
          ) : (
            [...homeReviews.slice(0, 6), ...homeReviews.slice(0, 6)].map((r: any, i: number) => (
              <article key={`${r.id}-${i}`} className="customer-review-card">
                <div><span>{r.customer_name || 'A customer'}</span><span className="review-stars">{'★'.repeat(r.rating)}${'☆'.repeat(5 - r.rating)}</span></div>
                <p>{r.comment}</p>
                <small>{r.created_at ? new Date(r.created_at).toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' }) : ''}</small>
              </article>
            ))
          )}
        </div>
      </section>

      <section className="closing-cta">
        <div className="cta-spark">✳</div>
        <div className="eyebrow">
          YOUR NEXT GREAT MEAL IS A FEW CLICKS AWAY
        </div>
        <h2>Hungry yet?</h2>
        <p>Let's get something delicious on your table.</p>
        <NavLink className="primary-btn" to="/menu">
          Order something good <span>→</span>
        </NavLink>
      </section>

      {guestReviewOpen && (
        <ReviewPopup
          mode="guest"
          onClose={() => setGuestReviewOpen(false)}
          onSubmitted={() => setGuestReviewOpen(false)}
        />
      )}
    </>
  );
}
