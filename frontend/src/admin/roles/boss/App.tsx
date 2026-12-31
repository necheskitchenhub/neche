import {
  LayoutDashboard,
  Megaphone,
  Package,
  Store,
  TrendingUp,
  Users,
  Utensils,
  CreditCard,
  Box,
  ClipboardList,
  Star,
  Headphones,
  UserRound,
} from 'lucide-react';
import { BossPortal } from './pages/Overview';
import { InventoryPage } from '../../pages/Inventory';
import { RecipesPage } from '../../pages/Recipes';
import type { PortalConfig } from '../types';

export const bossPortal: PortalConfig = {
  key: 'boss',
  name: 'Boss',
  description: 'Business performance, staff oversight and outlet operations.',
  overview: BossPortal,
  navigation: [
    { label: 'Business overview', path: '', page: 'dashboard', icon: LayoutDashboard },
    { label: 'Orders', path: 'orders', page: 'orders', icon: Package },
    { label: 'Customers', path: 'customers', page: 'customers', icon: Users },
    { label: 'Staff records', path: 'staff', page: 'staff', icon: UserRound },
    { label: 'Campaigns', path: 'campaigns', page: 'campaigns', icon: Megaphone },
    { label: 'Menu & products', path: 'menu', page: 'menu', icon: Utensils },
    { label: 'Recipes', path: 'recipes', page: 'recipes', icon: ClipboardList },
    { label: 'Inventory', path: 'inventory', page: 'inventory', icon: Box },
    { label: 'Outlets', path: 'outlets', page: 'outlets', icon: Store },
    { label: 'Payments', path: 'payments', page: 'payments', icon: CreditCard },
    { label: 'Reviews', path: 'reviews', page: 'reviews', icon: Star },
    { label: 'Customer support', path: 'support', page: 'support', icon: Headphones },
    { label: 'Reports', path: 'reports', page: 'reports', icon: TrendingUp },
  ],
};