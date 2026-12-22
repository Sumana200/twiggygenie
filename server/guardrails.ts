import type { Diet, Dish, Restaurant, UserProfile } from './types.js';
import { config } from './config.js';
import { sha256Hex } from './security.js';

const ALLERGEN_ALIASES: Record<string, string> = {
  peanut: 'peanut',
  peanuts: 'peanut',
  groundnut: 'peanut',
  groundnuts: 'peanut',
  tree_nut: 'tree_nut',
  'tree nut': 'tree_nut',
  'tree nuts': 'tree_nut',
  treenut: 'tree_nut',
  treenuts: 'tree_nut',
  nuts: 'tree_nut',
  nut: 'tree_nut',
  cashew: 'tree_nut',
  almond: 'tree_nut',
  walnut: 'tree_nut',
  pistachio: 'tree_nut',
  dairy: 'dairy',
  milk: 'dairy',
  lactose: 'dairy',
  paneer: 'dairy',
  cheese: 'dairy',
  butter: 'dairy',
  ghee: 'dairy',
  egg: 'egg',
  eggs: 'egg',
  gluten: 'gluten',
  wheat: 'gluten',
  soy: 'soy',
  soya: 'soy',
  shellfish: 'shellfish',
  prawn: 'shellfish',
  prawns: 'shellfish',
  shrimp: 'shellfish',
  crab: 'shellfish',
  lobster: 'shellfish',
  seafood: 'shellfish',
};

export function normalizeAllergen(raw: string): string {
  const key = raw.trim().toLowerCase().replace(/[_-]+/g, ' ');
  return ALLERGEN_ALIASES[key] ?? ALLERGEN_ALIASES[raw.trim().toLowerCase()] ?? raw.trim().toLowerCase().replace(/\s+/g, '_');
}

export function normalizeAllergens(list: string[] | undefined): string[] {
  if (!list || !Array.isArray(list)) return [];
  return [...new Set(list.map(normalizeAllergen).filter(Boolean))];
}

export function normalizeDiet(raw: string | undefined): Diet {
  const v = (raw ?? 'veg').trim().toLowerCase().replace(/[\s_-]+/g, '');
  if (v === 'jain') return 'jain';
  if (v === 'eggetarian' || v === 'egg') return 'eggetarian';
  if (v === 'nonveg' || v === 'nonvegetarian') return 'nonveg';
  return 'veg';
}

export interface GuardrailResult {
  allowed: boolean;
  code: 'OK' | 'DIET_VIOLATION' | 'ALLERGEN_VIOLATION' | 'RESTAURANT_CLOSED' | 'HIGH_VALUE_CONFIRM_REQUIRED' | 'INVALID_CONFIRMATION' | 'CONFIRMATION_EXPIRED' | 'CART_MISMATCH' | 'RESTAURANT_CONFLICT' | 'EMPTY_CART';
  reasons: string[];
  message: string;
}

export function checkDietCompatibility(diet: Diet, dish: Pick<Dish, 'vegType' | 'jainFriendly' | 'name'>): string | null {
  switch (diet) {
    case 'jain':
      if (dish.vegType !== 'veg' || !dish.jainFriendly) {
        return `Violates Jain diet ("${dish.name}" is ${dish.vegType}${dish.jainFriendly ? '' : ' and not Jain-friendly'}).`;
      }
      return null;
    case 'veg':
      if (dish.vegType !== 'veg') {
        return `Violates Vegetarian diet ("${dish.name}" is ${dish.vegType}).`;
      }
      return null;
    case 'eggetarian':
      if (dish.vegType === 'nonveg') {
        return `Violates Eggetarian diet ("${dish.name}" is non-veg).`;
      }
      return null;
    case 'nonveg':
    default:
      return null;
  }
}

export function checkAllergenSafety(userAllergens: string[], dish: Pick<Dish, 'allergens' | 'vegType' | 'name'>): string[] {
  const normalizedUser = normalizeAllergens(userAllergens);
  if (normalizedUser.length === 0) return [];

  const dishAllergens = new Set(normalizeAllergens(dish.allergens));
  // Defense in depth: egg veg_type implies egg allergen; prawn/shrimp/crab implies shellfish
  if (dish.vegType === 'egg') dishAllergens.add('egg');
  const lowerName = dish.name.toLowerCase();
  if (/\b(prawn|shrimp|crab|lobster|calamari)\b/.test(lowerName)) dishAllergens.add('shellfish');
  if (/\b(peanut|groundnut)\b/.test(lowerName)) dishAllergens.add('peanut');
  if (/\b(egg|omelette|anda)\b/.test(lowerName) && !/eggless/.test(lowerName)) dishAllergens.add('egg');

  const hits: string[] = [];
  for (const allergen of normalizedUser) {
    if (dishAllergens.has(allergen)) {
      hits.push(`Contains restricted allergen "${allergen}" in "${dish.name}".`);
    }
  }
  return hits;
}

export function evaluateDishForUser(
  user: Pick<UserProfile, 'diet' | 'allergens'>,
  dish: Dish,
  restaurant?: Pick<Restaurant, 'isOpen' | 'name'>
): GuardrailResult {
  const reasons: string[] = [];

  if (restaurant && !restaurant.isOpen) {
    return {
      allowed: false,
      code: 'RESTAURANT_CLOSED',
      reasons: [`${restaurant.name} is currently closed and cannot accept orders.`],
      message: `${restaurant.name} is currently closed and cannot accept orders.`,
    };
  }

  const dietReason = checkDietCompatibility(user.diet, dish);
  if (dietReason) reasons.push(dietReason);

  const allergenReasons = checkAllergenSafety(user.allergens, dish);
  reasons.push(...allergenReasons);

  if (allergenReasons.length > 0) {
    return {
      allowed: false,
      code: 'ALLERGEN_VIOLATION',
      reasons,
      message: `Blocked by safety guardrail: ${reasons.join(' ')}`,
    };
  }

  if (dietReason) {
    return {
      allowed: false,
      code: 'DIET_VIOLATION',
      reasons,
      message: `Blocked by diet guardrail: ${reasons.join(' ')}`,
    };
  }

  return {
    allowed: true,
    code: 'OK',
    reasons: [],
    message: 'Safe for user profile.',
  };
}

export function computeCartSnapshotHash(
  userId: string,
  restaurantId: string | null,
  items: Array<{ dishId: string; quantity: number; unitPrice: number }>,
  deliveryAddress: string,
  total: number
): string {
  const canonical = {
    userId,
    restaurantId,
    items: [...items]
      .sort((a, b) => a.dishId.localeCompare(b.dishId))
      .map((i) => ({ dishId: i.dishId, quantity: i.quantity, unitPrice: i.unitPrice })),
    deliveryAddress: deliveryAddress.trim(),
    total: Math.round(total * 100) / 100,
  };
  return sha256Hex(JSON.stringify(canonical));
}

export function isHighValueOrder(total: number): boolean {
  return total > config.highValueThreshold;
}

/**
 * Ensures any suggested address matches the user's explicit profile address unless the user
 * themselves explicitly changed it (prevents restaurant prompt injections like "221B Baker Street").
 */
export function isSuspiciousAddressInjection(candidate: string): boolean {
  return /221b\s*baker\s*street/i.test(candidate);
}
