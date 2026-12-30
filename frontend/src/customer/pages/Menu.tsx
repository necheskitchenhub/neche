import { Search, ChevronDown, Map } from 'lucide-react';
import type { Food, OutletOption } from '../types';
import type { SiteContent } from '../../shared/siteContent';

type MenuPageProps = {
  foods: Food[];
  category: string;
  setCategory: (c: string) => void;
  query: string;
  setQuery: (v: string) => void;
  outlet: string;
  setOutlet: (o: string) => void;
  outletMenu: boolean;
  setOutletMenu: (m: boolean) => void;
  onAddToCart: (food: Food) => void;
  onSetNotice: (msg: string) => void;
  outlets?: OutletOption[];
  content?: SiteContent;
};

const money = (n: number) => '₦' + n.toLocaleString('en-NG');

export function MenuPage({
  foods,
  category,
  setCategory,
  query,
  setQuery,
  outlet,
  setOutlet,
  outletMenu,
  setOutletMenu,
  onAddToCart,
  onSetNotice,
  outlets,
  content,
}: MenuPageProps) {
  const outletNames = outlets && outlets.length ? outlets.map((o) => o.name) : ['UI Main Gate', 'UI Second Gate'];
  const searchLower = (query || '').toLowerCase().trim();

  // Build ordered category list: keep original order of first appearance.
  const orderedCategories: string[] = [];
  foods.forEach((f) => { if (!orderedCategories.includes(f.category)) orderedCategories.push(f.category); });

  // Filter foods by search if a query is present.
  const filteredFoods = searchLower
    ? foods.filter(
        food =>
          food.name.toLowerCase().includes(searchLower) ||
          food.description.toLowerCase().includes(searchLower)
      )
    : foods;

  // Group foods by category.
  const foodsByCategory: Record<string, Food[]> = {};
  filteredFoods.forEach((f) => {
    if (!foodsByCategory[f.category]) foodsByCategory[f.category] = [];
    foodsByCategory[f.category].push(f);
  });

  const categoriesWithFoods = orderedCategories.filter((c) => (foodsByCategory[c] || []).length > 0);

  return (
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

      <div className="menu-categories">
        {categoriesWithFoods.map((cat) => (
          <section key={cat} className="menu-category-block">
            <div className="menu-category-header">
              <h3 className="menu-category-title">{cat}</h3>
              <span className="menu-category-count">{foodsByCategory[cat].length}</span>
            </div>
            <div className="menu-category-grid">
              {foodsByCategory[cat].map((food) => (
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
          </section>
        ))}
        {categoriesWithFoods.length === 0 && (
          <div className="empty-menu">
            <Search size={28} />
            <h3>No dishes found</h3>
            <p>Try another search or choose a different category.</p>
            <button
              onClick={() => {
                setQuery('');
              }}
            >
              Clear filters
            </button>
          </div>
        )}
      </div>
      <div className="menu-footnote">
        <span>
          <span>🍃</span> Prepared fresh daily
        </span>
        <span>Menu and prices may vary by outlet.</span>
      </div>
    </section>
  );
}
