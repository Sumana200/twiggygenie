import path from 'node:path';
import dotenv from 'dotenv';

dotenv.config();

export const CITY_COORDS: Record<string, { lat: number; lng: number; defaultAddress: string }> = {
  Bengaluru: { lat: 12.9716, lng: 77.5946, defaultAddress: '100 Feet Road, Indiranagar, Bengaluru' },
  Mumbai: { lat: 19.076, lng: 72.8777, defaultAddress: 'Bandra West, Pali Hill, Mumbai' },
  Delhi: { lat: 28.6139, lng: 77.209, defaultAddress: 'Connaught Place, Block B, New Delhi' },
  Hyderabad: { lat: 17.385, lng: 78.4867, defaultAddress: 'Road No. 12, Banjara Hills, Hyderabad' },
  Chennai: { lat: 13.0827, lng: 80.2707, defaultAddress: 'Nungambakkam High Road, Chennai' },
  Pune: { lat: 18.5204, lng: 73.8567, defaultAddress: 'Koregaon Park, Lane 7, Pune' },
};

export const SUPPORTED_CITIES = Object.keys(CITY_COORDS);
export const ALLERGEN_LIST = ['peanut', 'tree_nut', 'dairy', 'egg', 'gluten', 'soy', 'shellfish'] as const;
export const DIET_LIST = ['veg', 'jain', 'eggetarian', 'nonveg'] as const;

export const config = {
  port: Number(process.env.PORT ?? 3000),
  dbPath: path.resolve(
    process.env.DB_PATH ?? (process.env.VERCEL ? '/tmp/twiggy.sqlite' : './data/twiggy.sqlite')
  ),
  datasetDir: path.resolve(process.env.DATASET_DIR ?? './data/twiggy_genie_v1'),
  tokenSecret: process.env.TOKEN_SECRET ?? 'twiggy-genie-dev-secret-change-in-prod',
  confirmationTtlSeconds: Number(process.env.CONFIRMATION_TTL_SECONDS ?? 300),
  simulatorStepMs: Number(process.env.SIMULATOR_STEP_MS ?? 8000),
  deliveryFee: Number(process.env.DELIVERY_FEE ?? 29),
  taxRate: Number(process.env.TAX_RATE ?? 0.05),
  highValueThreshold: Number(process.env.HIGH_VALUE_THRESHOLD ?? 2000),
  agentMode: (process.env.AGENT_MODE ?? 'auto').toLowerCase(),
  geminiApiKey: process.env.GEMINI_API_KEY ?? '',
  geminiModel: process.env.GEMINI_MODEL ?? 'gemini-2.0-flash',
  openaiApiKey: process.env.OPENAI_API_KEY ?? '',
  openaiModel: process.env.OPENAI_MODEL ?? 'gpt-4o-mini',
  groqApiKey: process.env.GROQ_API_KEY ?? '',
  groqModel: process.env.GROQ_MODEL ?? 'llama-3.3-70b-versatile',
  openrouterApiKey: process.env.OPENROUTER_API_KEY ?? '',
  openrouterModel: process.env.OPENROUTER_MODEL ?? 'google/gemini-2.0-flash-001',
};

export function normalizeCity(city?: string): string {
  if (!city) return 'Bengaluru';
  const cleaned = city.trim().toLowerCase();
  const aliases: Record<string, string> = {
    bangalore: 'Bengaluru',
    bengaluru: 'Bengaluru',
    blr: 'Bengaluru',
    mumbai: 'Mumbai',
    bombay: 'Mumbai',
    delhi: 'Delhi',
    'new delhi': 'Delhi',
    hyderabad: 'Hyderabad',
    hyd: 'Hyderabad',
    chennai: 'Chennai',
    madras: 'Chennai',
    pune: 'Pune',
  };
  return aliases[cleaned] ?? SUPPORTED_CITIES.find((c) => c.toLowerCase() === cleaned) ?? 'Bengaluru';
}
