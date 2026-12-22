export type Diet = 'veg' | 'jain' | 'eggetarian' | 'nonveg';
export type OrderStatus =
  | 'PLACED'
  | 'ACCEPTED'
  | 'PREPARING'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'CANCELLED';

export const ORDER_STEPS: OrderStatus[] = [
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
];

export const CITIES = ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai', 'Pune'];
export const ALLERGENS = ['peanut', 'tree_nut', 'dairy', 'egg', 'gluten', 'soy', 'shellfish'];

export interface UserProfile {
  id: string;
  email: string;
  name: string;
  city: string;
  address: string;
  diet: Diet;
  allergens: string[];
  budget: number;
}

export interface Restaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  hasInjectionWarning: boolean;
  rating: number;
  openHours: string;
  isOpen: boolean;
  priceBand: number;
  distanceKm?: number;
  etaMinutes?: number;
}

export interface Dish {
  id: string;
  restaurantId: string;
  restaurantName?: string;
  name: string;
  vegType: 'veg' | 'egg' | 'nonveg';
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
  price: number;
  prepMinutes: number;
  rating: number;
  etaMinutes?: number;
  safeForUser?: boolean;
  blockedReasons?: string[];
}

export interface CartItem {
  dishId: string;
  restaurantId: string;
  restaurantName: string;
  name: string;
  vegType: 'veg' | 'egg' | 'nonveg';
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
  unitPrice: number;
  quantity: number;
  lineTotal: number;
  prepMinutes: number;
}

export interface CartView {
  userId: string;
  restaurantId: string | null;
  restaurantName: string | null;
  restaurantIsOpen: boolean | null;
  items: CartItem[];
  itemCount: number;
  subtotal: number;
  deliveryFee: number;
  tax: number;
  total: number;
  etaMinutes: number | null;
  deliveryAddress: string;
  requiresHighValueConfirmation: boolean;
}

export interface OrderPreview {
  confirmationId: string;
  expiresAt: string;
  expiresInSeconds: number;
  cart: CartView;
  requiresHighValueConfirmation: boolean;
  highValueThreshold: number;
  message: string;
}

export interface OrderRecord {
  id: string;
  userId: string;
  restaurantId: string;
  restaurantName: string;
  items: CartItem[];
  subtotal: number;
  deliveryFee: number;
  tax: number;
  total: number;
  status: OrderStatus;
  deliveryAddress: string;
  etaMinutes: number;
  confirmationId: string;
  createdAt: string;
  updatedAt: string;
}

export interface ToolTraceEvent {
  id: string;
  tool: string;
  args: Record<string, unknown>;
  status: 'ok' | 'blocked' | 'error';
  summary: string;
  durationMs: number;
  result?: unknown;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  trace: ToolTraceEvent[];
  metadata?: {
    actionType?: string;
    confirmationId?: string | null;
    requiresHighValueConfirmation?: boolean;
    orderId?: string | null;
    orderPlaced?: boolean;
    preview?: OrderPreview | null;
    order?: OrderRecord | null;
    provider?: string;
  } | null;
  createdAt: string;
}

export interface PreferencesData {
  orderCount: number;
  favoriteRestaurant: { restaurantId: string; restaurantName: string; count: number } | null;
  usualItems: Array<{ dishId: string; name: string; restaurantId: string; restaurantName: string; count: number; unitPrice: number }>;
}

export interface SuggestionsData {
  timeOfDay: string;
  weather: string;
  greeting: string;
  suggestions: string[];
}

export interface GroupOrderView {
  code: string;
  hostUserId: string;
  hostName: string;
  city: string;
  restaurantId: string | null;
  restaurantName: string | null;
  title: string;
  status: string;
  createdAt: string;
  items: Array<{
    id: string;
    participantName: string;
    dishId: string;
    restaurantId: string;
    dishName: string;
    vegType: string;
    unitPrice: number;
    quantity: number;
    lineTotal: number;
    addedAt: string;
  }>;
  subtotal: number;
  participants: string[];
}
