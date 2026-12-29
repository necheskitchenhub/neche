import { useEffect, useMemo, useState } from 'react';
import { Check, Edit3, Image, Plus, Trash2, X } from 'lucide-react';
import type { MenuItem } from '../../types/admin';
import { menuApi, mapMenuItemToAdmin, uploadsApi } from '../../lib/api';

type MenuProps = {
  setMenuItems?: (items: MenuItem[]) => void;
  category: string;
  setCategory: (v: string) => void;
  money: (n: number) => string;
  flash: (msg: string) => void;
};

const BASE_CATEGORIES = ['Rice meals', 'Proteins', 'Sides', 'Drinks', 'Swallow'];

export function MenuPage({ setMenuItems, category, setCategory, money, flash }: MenuProps) {
  const [items, setItems] = useState<MenuItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<MenuItem | null>(null);
  const [busyId, setBusyId] = useState('');
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState('');
  const [cat, setCat] = useState('Rice meals');
  const [price, setPrice] = useState('');
  const [description, setDescription] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);

  const categories = useMemo(
    () => ['All', ...Array.from(new Set([...BASE_CATEGORIES, ...items.map((item) => item.category).filter(Boolean)]))],
    [items],
  );
  const visibleItems = items.filter((item) => category === 'All' || item.category === category);

  useEffect(() => {
    let cancelled = false;
    menuApi.list()
      .then((rows) => {
        if (cancelled) return;
        const liveItems = rows.map(mapMenuItemToAdmin);
        setItems(liveItems);
        setMenuItems?.(liveItems);
        setLoadError('');
      })
      .catch((err) => {
        if (!cancelled) setLoadError(err instanceof Error ? err.message : 'Could not load the live menu.');
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [setMenuItems]);

  const replaceItem = (item: MenuItem) => {
    const updated = items.map((current) => current.id === item.id ? item : current);
    setItems(updated);
    setMenuItems?.(updated);
    if (category !== 'All' && !updated.some((current) => current.category === category)) setCategory('All');
  };

  const resetForm = () => {
    setName('');
    setCat('Rice meals');
    setPrice('');
    setDescription('');
    setImageUrl('');
    setImageFile(null);
    setAdding(false);
    setEditing(null);
  };

  useEffect(() => {
    if (!adding && !editing) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving && !uploading) resetForm();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adding, editing, saving, uploading]);

  const beginAdd = () => {
    setEditing(null);
    setName('');
    setCat('Rice meals');
    setPrice('');
    setDescription('');
    setImageUrl('');
    setImageFile(null);
    setAdding(true);
  };

  const beginEdit = (item: MenuItem) => {
    setEditing(item);
    setAdding(false);
    setName(item.name);
    setCat(item.category);
    setPrice(String(item.price));
    setDescription(item.description || '');
    setImageUrl(item.image_url || '');
    setImageFile(null);
  };

  const saveItem = async () => {
    const parsedPrice = Number(price);
    if (!name.trim() || !Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      flash('Enter a dish name and a valid price greater than zero.');
      return;
    }
    setSaving(true);
    try {
      let finalImageUrl = imageUrl;
      if (imageFile) {
        setUploading(true);
        const uploadResult = await uploadsApi.menuImage(imageFile);
        finalImageUrl = uploadResult.url;
        setUploading(false);
      }
      if (editing?.id) {
        const updated = await menuApi.update(editing.id, {
          name: name.trim(),
          category: cat,
          price: parsedPrice,
          description: description.trim(),
          image_url: finalImageUrl,
        });
        replaceItem(mapMenuItemToAdmin(updated));
        flash(`${name.trim()} updated on the live menu.`);
      } else {
        const created = await menuApi.create({
          name: name.trim(),
          category: cat,
          price: parsedPrice,
          description: description.trim(),
          image_url: finalImageUrl,
        });
        const next = [...items, mapMenuItemToAdmin(created)];
        setItems(next);
        setMenuItems?.(next);
        flash(`${name.trim()} added to the live menu.`);
      }
      resetForm();
    } catch (err) {
      flash(`Could not save menu item: ${err instanceof Error ? err.message : 'network error'}`);
    } finally {
      setSaving(false);
      setUploading(false);
    }
  };

  const toggleAvailability = async (item: MenuItem) => {
    if (!item.id) return;
    setBusyId(item.id);
    try {
      replaceItem(mapMenuItemToAdmin(await menuApi.setAvailability(item.id, item.available === false)));
      flash(`${item.name} marked ${item.available === false ? 'available' : 'unavailable'}.`);
    } catch (err) {
      flash(`Could not update availability: ${err instanceof Error ? err.message : 'network error'}`);
    } finally {
      setBusyId('');
    }
  };

  const removeItem = async (item: MenuItem) => {
    if (!item.id || !window.confirm(`Permanently remove "${item.name}" from the menu?`)) return;
    setBusyId(item.id);
    try {
      await menuApi.remove(item.id);
      const next = items.filter((current) => current.id !== item.id);
      setItems(next);
      setMenuItems?.(next);
      if (category !== 'All' && !next.some((current) => current.category === category)) setCategory('All');
      flash(`${item.name} removed from the live menu.`);
    } catch (err) {
      flash(`Could not remove menu item: ${err instanceof Error ? err.message : 'network error'}`);
    } finally {
      setBusyId('');
    }
  };

  return (
    <div className="page-content boss-menu-page">
      <div className="page-actions">
        <div>
          <span className="eyebrow">PRODUCT MANAGEMENT</span>
          <h2>Menu & products</h2>
          <p>Manage live prices, availability and the dishes customers can order.</p>
        </div>
        <button className="primary-btn" type="button" onClick={beginAdd} disabled={loading || Boolean(loadError)}>
          <Plus size={16} /> Add menu item
        </button>
      </div>

      <div className="category-pills boss-menu-categories">
        {categories.map((value) => (
          <button key={value} type="button" className={category === value ? 'chosen' : ''} onClick={() => setCategory(value)}>{value}</button>
        ))}
      </div>

      {(adding || editing) && (
        <div
          className="modal-backdrop"
          role="presentation"
          onClick={() => { if (!saving && !uploading) resetForm(); }}
        >
          <section
            className="panel boss-menu-editor"
            role="dialog"
            aria-modal="true"
            aria-labelledby="menu-editor-title"
            onClick={(e) => e.stopPropagation()}
            style={{ width: 'min(640px, 100%)', maxHeight: '90vh', overflowY: 'auto', margin: 0 }}
          >
            <div className="panel-heading">
              <div><h3 id="menu-editor-title">{editing ? 'Edit menu item' : 'Add a menu item'}</h3><p>Changes are published to the customer menu after saving.</p></div>
              <button type="button" className="outline-btn" onClick={resetForm} disabled={saving || uploading} aria-label="Close menu editor"><X size={15} /></button>
            </div>
            <div className="campaign-fields">
              <label><span>Dish name</span><input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Grilled fish" /></label>
              <label><span>Category</span><select value={cat} onChange={(e) => setCat(e.target.value)}>
                {Array.from(new Set([...BASE_CATEGORIES, ...items.map((item) => item.category).filter(Boolean)])).map((value) => <option key={value}>{value}</option>)}
              </select></label>
              <label><span>Price (₦)</span><input type="number" min="1" step="1" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="3500" /></label>
              <label><span>Description</span><input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Short description" /></label>
              <label>
                <span>Image</span>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) {
                        setImageFile(file);
                        setImageUrl(URL.createObjectURL(file));
                      }
                    }}
                    disabled={uploading || saving}
                    style={{ display: 'none' }}
                    id="menu-image-upload"
                  />
                  <button
                    type="button"
                    className="outline-btn"
                    onClick={() => document.getElementById('menu-image-upload')?.click()}
                    disabled={uploading || saving}
                  >
                    <Image size={14} /> {imageFile ? 'Change image' : 'Upload image'}
                  </button>
                  {imageUrl && (
                    <img src={imageUrl} alt="Preview" style={{ width: 60, height: 60, objectFit: 'cover', borderRadius: 6, border: '1px solid #dce5df' }} />
                  )}
                </div>
              </label>
            </div>
            <div className="boss-menu-editor-actions">
              <button className="primary-btn" type="button" onClick={() => void saveItem()} disabled={saving || uploading}><Check size={15} /> {saving ? 'Saving…' : uploading ? 'Uploading image…' : editing ? 'Save changes' : 'Add to menu'}</button>
              <button className="outline-btn" type="button" onClick={resetForm} disabled={saving || uploading}>Cancel</button>
            </div>
          </section>
        </div>
      )}

      {loading && <p className="boss-menu-message">Loading live menu…</p>}
      {loadError && <p className="form-notice boss-menu-message">Could not load the live menu: {loadError}. Refresh the page to try again.</p>}
      {!loading && !loadError && visibleItems.length === 0 && (
        <div className="panel boss-menu-empty"><strong>{items.length ? 'No items in this category' : 'Your menu is empty'}</strong><p>Add a dish to start building your customer menu.</p></div>
      )}

      {!loading && !loadError && visibleItems.length > 0 && (
        <div className="catalog-grid">
          {visibleItems.map((item) => (
            <article className={`catalog-card boss-menu-item ${item.available === false ? 'is-unavailable' : ''}`} key={item.id || item.name}>
              <div className="catalog-art" style={{ width: '100%', height: 160, borderRadius: '8px 8px 0 0', overflow: 'hidden' }}>
                {item.image_url ? (
                  <img src={item.image_url} alt={item.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                ) : (
                  <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 48 }}>🍽️</div>
                )}
              </div>
              <div className="catalog-info" style={{ padding: 12 }}>
                <small>{item.category}</small>
                <b>{item.name}</b>
                <p>{item.description || 'No description added.'}</p>
                <div><strong>{money(item.price)}</strong><span className="live-pill"><span>●</span> {item.available === false ? 'Unavailable' : 'Available'}</span></div>
                <div className="boss-menu-item-actions">
                  <button type="button" className="outline-btn" onClick={() => beginEdit(item)} disabled={!item.id || busyId === item.id}><Edit3 size={14} /> Edit</button>
                  <button type="button" className="outline-btn" onClick={() => void toggleAvailability(item)} disabled={!item.id || busyId === item.id}>{item.available === false ? 'Make available' : 'Mark unavailable'}</button>
                  <button type="button" className="outline-btn danger-action" onClick={() => void removeItem(item)} disabled={!item.id || busyId === item.id} aria-label={`Remove ${item.name}`}><Trash2 size={14} /></button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
