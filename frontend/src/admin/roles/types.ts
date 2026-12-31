import type { ComponentType } from 'react';
import type { LucideIcon } from 'lucide-react';
import type { Order } from '../../types/admin';

export type PortalPageKey =
  | 'dashboard'
  | 'orders'
  | 'pos'
  | 'kitchen'
  | 'ready'
  | 'delivery'
  | 'customers'
  | 'loyalty'
  | 'feedback'
  | 'reviews'
  | 'campaigns'
  | 'menu'
  | 'outlets'
  | 'reports'
  | 'settings'
  | 'storefront'
  | 'content'
  | 'inventory'
  | 'recipes'
  | 'my-deliveries'
  | 'history'
  | 'earnings'
  | 'notifications'
  | 'profile'
  | 'payments'
  | 'support'
  | 'staff'
  | 'audit';

export type PortalNavigationItem = {
  label: string;
  path: string;
  page: PortalPageKey;
  icon: LucideIcon;
};

export type PortalConfig = {
  key: 'super-admin' | 'boss' | 'chef' | 'dispatch';
  name: string;
  description: string;
  overview: ComponentType<{
    flash: (message: string) => void;
    orders?: Order[];
    changeStatus?: (id: string, status: string, prepMinutes?: number) => void;
    updateOrderEta?: (id: string, body: { prep_minutes?: number; add_minutes?: number }) => Promise<void>;
    onOrderConfirmed?: (id: string, status: string) => void;
  }>;
  navigation: PortalNavigationItem[];
};
