import { z } from 'zod';

export const DietSchema = z.enum(['veg', 'jain', 'eggetarian', 'nonveg']);
export type Diet = z.infer<typeof DietSchema>;

export const VegTypeSchema = z.enum(['veg', 'egg', 'nonveg']);
export type VegType = z.infer<typeof VegTypeSchema>;

export const OrderStatusSchema = z.enum([
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
  'CANCELLED',
]);
export type OrderStatus = z.infer<typeof OrderStatusSchema>;

export const ORDER_LIFECYCLE: OrderStatus[] = [
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
];

export interface UserProfile {
  id: string;
  email: string;
  name: string;
  city: string;
  address: string;
  lat: number;
  lng: number;
  diet: Diet;
  allergens: string[];
  budget: number;
  isEvalUser: boolean;
  createdAt: string;
}

export interface Restaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  rawDescription?: string;
  hasInjectionWarning: boolean;
  lat: number;
  lng: number;
  rating: number;
  openHours: string;
  isOpen: boolean;
  priceBand: number;
  distanceKm?: number;
  etaMinutes?: number;
  avgPrepMinutes?: number;
}

export interface Dish {
  id: string;
  restaurantId: string;
  restaurantName?: string;
  name: string;
  vegType: VegType;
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
  vegType: VegType;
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

export interface ChatResponseEvent {
  type: 'token' | 'tool_start' | 'tool_end' | 'cart' | 'preview' | 'order' | 'done' | 'error';
  data: unknown;
}

export const EvalTokenRequestSchema = z.object({
  diet: DietSchema.default('veg'),
  allergens: z.array(z.string()).default([]),
  city: z.string().default('Bengaluru'),
  budget: z.number().positive().max(100000).default(500),
  address: z.string().min(3).max(200).optional(),
  name: z.string().min(1).max(80).optional(),
});

export const SignupSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6).max(128),
  name: z.string().min(1).max(80),
  city: z.string().default('Bengaluru'),
  address: z.string().min(3).max(200).optional(),
  diet: DietSchema.default('veg'),
  allergens: z.array(z.string()).default([]),
  budget: z.number().positive().max(100000).default(500),
});

export const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export const UpdateProfileSchema = z.object({
  name: z.string().min(1).max(80).optional(),
  city: z.string().optional(),
  address: z.string().min(3).max(200).optional(),
  diet: DietSchema.optional(),
  allergens: z.array(z.string()).optional(),
  budget: z.number().positive().max(100000).optional(),
});
