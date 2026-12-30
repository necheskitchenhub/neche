export type Order = {
  id: string;
  customer: string;
  items: string;
  total: number;
  status: string;
  channel: string;
  time: string;
  outlet: string;
  date?: string;
  tracking_code?: string;
  rider_id?: string | null;
  rider_name?: string;
  email?: string;
  payment_status?: string;
  payment_method?: string;
  phone?: string;
  address?: string;
  fulfilment?: string;
  notes?: string;
  item_count?: number;
  subtotal?: number;
  delivery_fee?: number;
  discount?: number;
  prep_minutes?: number | null;
  estimated_ready_at?: string | null;
  accepted_by?: string | null;
  accepted_at?: string | null;
};

export type MenuItem = {
  id?: string;
  name: string;
  category: string;
  price: number;
  description: string;
  tag?: string;
  image_url?: string;
  available?: boolean;
};

export type InventoryItem = {
  id: string;
  name: string;
  unit: string;
};

export type StockItem = {
  id: string;
  outlet_id: string;
  outlet_name: string;
  inventory_item_id: string;
  inventory_item_name: string;
  unit: string;
  qty: number;
  min_level?: number;
  updated_at?: string;
};

export type RecipeIngredient = {
  id?: string;
  menu_item_id: string;
  inventory_item_id: string;
  inventory_item_name: string;
  unit: string;
  qty: number;
};
