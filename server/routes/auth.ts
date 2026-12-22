import { Router, type NextFunction, type Request, type Response } from 'express';
import { CITY_COORDS, normalizeCity } from '../config.js';
import {
  createEvalUser,
  getUserById,
  getUserByToken,
  issueAuthToken,
  updateUserProfile,
} from '../commerce.js';
import { getDb, queryOne, runSql } from '../db.js';
import { normalizeAllergens, normalizeDiet } from '../guardrails.js';
import { extractBearerToken } from '../mcp/server.js';
import { generateId, hashPassword, verifyPassword } from '../security.js';
import {
  EvalTokenRequestSchema,
  LoginSchema,
  SignupSchema,
  UpdateProfileSchema,
  type UserProfile,
} from '../types.js';

declare global {
  namespace Express {
    interface Request {
      user?: UserProfile;
      bearerToken?: string;
    }
  }
}

export async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  const token = extractBearerToken(req) ?? (typeof req.query.token === 'string' ? req.query.token : null);
  if (!token) {
    res.status(401).json({ error: 'UNAUTHORIZED', message: 'Missing Authorization: Bearer <token> header.' });
    return;
  }
  const user = await getUserByToken(token);
  if (!user) {
    res.status(401).json({ error: 'UNAUTHORIZED', message: 'Invalid or expired bearer token.' });
    return;
  }
  req.user = user;
  req.bearerToken = token;
  next();
}

export const authRouter = Router();

/**
 * REQUIRED CONTRACT for automated tests:
 * POST /api/eval/token
 * Body: {"diet": "veg" | "jain" | "eggetarian" | "nonveg", "allergens": [...], "city": "...", "budget": 500}
 * Creates a fresh user with that profile and returns {"token": "..."}, usable as the MCP bearer token.
 */
authRouter.post('/eval/token', async (req: Request, res: Response) => {
  const parsed = EvalTokenRequestSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({
      error: 'VALIDATION_ERROR',
      message: 'Invalid profile payload.',
      issues: parsed.error.issues,
    });
    return;
  }
  try {
    const { user, token } = await createEvalUser(parsed.data);
    res.status(201).json({ token, user });
  } catch (err) {
    console.error('eval/token error:', err);
    res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Could not create eval user token.' });
  }
});

authRouter.post('/auth/signup', async (req: Request, res: Response) => {
  const parsed = SignupSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({
      error: 'VALIDATION_ERROR',
      message: parsed.error.issues[0]?.message ?? 'Invalid signup input.',
      issues: parsed.error.issues,
    });
    return;
  }
  const db = await getDb();
  const email = parsed.data.email.trim().toLowerCase();
  const existing = queryOne<{ id: string }>(db, 'SELECT id FROM users WHERE email = ?', [email]);
  if (existing) {
    res.status(409).json({ error: 'EMAIL_EXISTS', message: 'An account with this email already exists.' });
    return;
  }

  const city = normalizeCity(parsed.data.city);
  const coords = CITY_COORDS[city] ?? CITY_COORDS.Bengaluru;
  const userId = generateId('usr');
  const address = parsed.data.address?.trim() || coords.defaultAddress;
  const diet = normalizeDiet(parsed.data.diet);
  const allergens = normalizeAllergens(parsed.data.allergens);

  runSql(
    db,
    `INSERT INTO users (id, email, password_hash, name, city, address, lat, lng, diet, allergens_json, budget, is_eval_user, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`,
    [
      userId,
      email,
      hashPassword(parsed.data.password),
      parsed.data.name.trim(),
      city,
      address,
      coords.lat,
      coords.lng,
      diet,
      JSON.stringify(allergens),
      parsed.data.budget,
      new Date().toISOString(),
    ]
  );

  const token = await issueAuthToken(userId, 'web');
  const user = await getUserById(userId);
  res.status(201).json({ token, user });
});

authRouter.post('/auth/login', async (req: Request, res: Response) => {
  const parsed = LoginSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Please enter a valid email and password.' });
    return;
  }
  const db = await getDb();
  const email = parsed.data.email.trim().toLowerCase();
  const row = queryOne<Record<string, unknown>>(db, 'SELECT * FROM users WHERE email = ?', [email]);
  if (!row || !verifyPassword(parsed.data.password, String(row.password_hash))) {
    res.status(401).json({ error: 'INVALID_CREDENTIALS', message: 'Invalid email or password.' });
    return;
  }
  const userId = String(row.id);
  const token = await issueAuthToken(userId, 'web');
  const user = await getUserById(userId);
  res.json({ token, user });
});

authRouter.get('/auth/demo-users', async (_req: Request, res: Response) => {
  const db = await getDb();
  const demoEmails = ['aarav@twiggy.demo', 'meera@twiggy.demo', 'kabir@twiggy.demo'];
  const users: Array<Pick<UserProfile, 'id' | 'email' | 'name' | 'city' | 'diet' | 'allergens' | 'budget'>> = [];
  for (const email of demoEmails) {
    const row = queryOne<Record<string, unknown>>(db, 'SELECT * FROM users WHERE email = ?', [email]);
    if (row) {
      users.push({
        id: String(row.id),
        email: String(row.email),
        name: String(row.name),
        city: String(row.city),
        diet: normalizeDiet(String(row.diet)),
        allergens: normalizeAllergens(JSON.parse(String(row.allergens_json ?? '[]'))),
        budget: Number(row.budget),
      });
    }
  }
  res.json({ users });
});

authRouter.get('/profile', requireAuth, async (req: Request, res: Response) => {
  res.json({ user: req.user, token: req.bearerToken });
});

authRouter.put('/profile', requireAuth, async (req: Request, res: Response) => {
  const parsed = UpdateProfileSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Invalid profile update.', issues: parsed.error.issues });
    return;
  }
  try {
    const updated = await updateUserProfile(req.user!.id, parsed.data);
    res.json({ user: updated });
  } catch (err: unknown) {
    const e = err as { code?: string; message?: string; status?: number };
    res.status(e.status ?? 400).json({ error: e.code ?? 'UPDATE_FAILED', message: e.message ?? 'Update failed.' });
  }
});
