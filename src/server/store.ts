/**
 * Camada de armazenamento — ÚNICO módulo que o backend conhece.
 *
 * Contrato: todo acesso a dados (categorias, clientes, fornecedores,
 * pedidos, orçamentos, código do administrador, tentativas de código)
 * passa por `getStore()`.
 *
 * Backends:
 *  1. PostgresStore — usado quando POSTGRES_URL ou DATABASE_URL está
 *     definida (Vercel Postgres provisionado). É o backend de produção.
 *  2. MemoryStore — fallback em memória. Na Vercel cada invocação
 *     serverless pode ter sua própria memória: os dados NÃO são
 *     compartilhados entre invocações e se perdem. Nunca use em
 *     produção sem o Postgres.
 *  3. FileStore — usado só em `vercel dev` / local quando a variável
 *     QOTTA_DATA_FILE está definida; grava um JSON no disco local.
 *
 * Fotos: na v1 a foto vai como base64 (data URL) dentro do pedido/
 * orçamento, com limite de ~2 MB. TODO: migrar para Vercel Blob
 * (guardar só a URL no banco) quando o volume de fotos crescer.
 */
import { createHash, randomBytes } from 'node:crypto';

export type Scope = 'brasil' | 'estado' | 'cidade';
export type SupplierStatus = 'pendente' | 'ativo' | 'recusado';
export type CategoryIcon = 'zap' | 'car' | 'wrench' | 'shirt' | 'home' | 'box';

export interface Category {
  id: string;
  name: string;
  icon: CategoryIcon;
  createdAt: string;
}

export interface Client {
  id: string;
  name: string;
  phone: string; // só dígitos
  createdAt: string;
}

export interface Supplier {
  id: string;
  name: string;
  whatsapp: string; // só dígitos (pode ser vazio no seed da Gislaine)
  categoryId: string;
  city: string;
  state: string;
  scope: Scope;
  status: SupplierStatus;
  /** Código de acesso XXXX-XXXX-XXXX. Guardado em texto para o admin
   *  poder reenviar pelo WhatsApp; nunca exponha em resposta pública
   *  (só admin e o próprio fornecedor logado). */
  accessCode: string;
  createdAt: string;
}

export interface QuoteRequest {
  id: string;
  clientId: string;
  clientName: string;
  clientWhatsapp: string; // só dígitos
  categoryId: string;
  scope: Scope;
  state?: string;
  city?: string;
  description: string;
  photo?: string; // base64 data URL — TODO: Vercel Blob
  createdAt: string;
}

export interface Quote {
  id: string;
  requestId: string;
  supplierId: string;
  supplierName: string;
  supplierWhatsapp: string;
  priceCents: number;
  leadTimeDays: number;
  payment: string;
  message?: string;
  photo?: string; // base64 data URL — TODO: Vercel Blob
  createdAt: string;
}

export interface AdminSettings {
  /** Hash SHA-256 (salt + código). O código em si nunca é guardado. */
  adminCodeHash?: string;
  adminCodeSalt?: string;
  /** Falhas de verificação por chave (admin / fornecedor:<id>).
   *  8 falhas em 15 min → bloqueio de 10 min. */
  failedAttempts: Record<string, { count: number; firstAt: number; lockedUntil?: number }>;
}

export interface StoreData {
  seeded: boolean;
  categories: Category[];
  clients: Client[];
  suppliers: Supplier[];
  requests: QuoteRequest[];
  quotes: Quote[];
  settings: AdminSettings;
}

export interface Store {
  load(): Promise<StoreData>;
  save(data: StoreData): Promise<void>;
  /** Roda o seed inicial uma única vez. Idempotente. */
  seed(): Promise<{ created: boolean }>;
}

/* ------------------------------------------------------------------ */
/* Utilidades                                                          */
/* ------------------------------------------------------------------ */

export const uid = () => randomBytes(8).toString('hex');

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const newAccessCode = () => {
  const bytes = randomBytes(12);
  const groups: string[] = [];
  for (let g = 0; g < 3; g++) {
    let part = '';
    for (let i = 0; i < 4; i++) part += CODE_CHARS[bytes[g * 4 + i] % CODE_CHARS.length];
    groups.push(part);
  }
  return groups.join('-'); // XXXX-XXXX-XXXX, 14 chars
};

export function hashCode(code: string, salt: string): string {
  return createHash('sha256').update(`${salt}:${code}`).digest('hex');
}

export function onlyDigits(v: string): string {
  return (v || '').replace(/\D/g, '');
}

export function waLink(whatsapp: string, message: string): string {
  return `https://wa.me/${onlyDigits(whatsapp)}?text=${encodeURIComponent(message)}`;
}

/** Regra de bloqueio: 8 falhas em 15 min → 10 min de lockout. */
export function checkThrottle(
  settings: AdminSettings,
  key: string,
): { allowed: boolean; lockedUntil?: number } {
  const now = Date.now();
  const rec = settings.failedAttempts[key];
  if (rec?.lockedUntil && now < rec.lockedUntil) return { allowed: false, lockedUntil: rec.lockedUntil };
  if (rec && now - rec.firstAt > 15 * 60 * 1000) delete settings.failedAttempts[key];
  return { allowed: true };
}

export function recordFailure(settings: AdminSettings, key: string): void {
  const now = Date.now();
  const rec = settings.failedAttempts[key] || { count: 0, firstAt: now };
  if (now - rec.firstAt > 15 * 60 * 1000) {
    rec.count = 1;
    rec.firstAt = now;
    delete rec.lockedUntil;
  } else {
    rec.count += 1;
    if (rec.count >= 8) rec.lockedUntil = now + 10 * 60 * 1000;
  }
  settings.failedAttempts[key] = rec;
}

export function recordSuccess(settings: AdminSettings, key: string): void {
  delete settings.failedAttempts[key];
}

export function emptyData(): StoreData {
  return {
    seeded: false,
    categories: [],
    clients: [],
    suppliers: [],
    requests: [],
    quotes: [],
    settings: { failedAttempts: {} },
  };
}

/**
 * Seed inicial (uma única vez). NÃO inclui código de admin — o admin
 * define o próprio código no primeiro uso.
 * Categorias (6, definidas por Leandro em 2026-12-05): "Resistência Elétrica"
 * (zap), "Loja de motos" (car), "Autopeças" (wrench), "Carros" (car),
 * "Construção Civil" (home) e "Roupas e Moda" (shirt).
 * Fornecedores ativos com escopo Brasil: Power Watts e Gislaine.
 */
export function seedInto(data: StoreData): boolean {
  if (data.seeded) return false;
  const now = new Date().toISOString();
  const catResistencia: Category = { id: uid(), name: 'Resistência Elétrica', icon: 'zap', createdAt: now };
  const catMotos: Category = { id: uid(), name: 'Loja de motos', icon: 'car', createdAt: now };
  const catAutopecas: Category = { id: uid(), name: 'Autopeças', icon: 'wrench', createdAt: now };
  const catCarros: Category = { id: uid(), name: 'Carros', icon: 'car', createdAt: now };
  const catConstrucao: Category = { id: uid(), name: 'Construção Civil', icon: 'home', createdAt: now };
  const catRoupas: Category = { id: uid(), name: 'Roupas e Moda', icon: 'shirt', createdAt: now };
  data.categories.push(catResistencia, catMotos, catAutopecas, catCarros, catConstrucao, catRoupas);
  data.suppliers.push(
    {
      id: uid(),
      name: 'Power Watts Resistências Elétricas',
      whatsapp: '15988079559',
      categoryId: catResistencia.id,
      city: 'Votorantim',
      state: 'SP',
      scope: 'brasil',
      status: 'ativo',
      accessCode: newAccessCode(),
      createdAt: now,
    },
    {
      id: uid(),
      name: 'Gislaine',
      whatsapp: '',
      categoryId: catResistencia.id,
      city: 'Votorantim',
      state: 'SP',
      scope: 'brasil',
      status: 'ativo',
      accessCode: newAccessCode(),
      createdAt: now,
    },
  );
  data.seeded = true;
  return true;
}

/**
 * O fornecedor está dentro do escopo do pedido?
 * - Pedido "brasil": qualquer fornecedor.
 * - Fornecedor "brasil": atende qualquer pedido.
 * - Pedido "estado": fornecedor do mesmo estado.
 * - Pedido "cidade": fornecedor da mesma cidade, ou do mesmo estado
 *   com escopo "estado".
 */
export function supplierInScope(supplier: Supplier, req: QuoteRequest): boolean {
  if (req.scope === 'brasil') return true;
  if (supplier.scope === 'brasil') return true;
  if (!req.state || supplier.state !== req.state) return false;
  if (req.scope === 'estado') return true;
  // pedido "cidade"
  return supplier.scope === 'estado' || supplier.city === (req.city || '');
}

/** Versão pública de um fornecedor: SEM o código de acesso. */
export function publicSupplier(s: Supplier): Omit<Supplier, 'accessCode'> {
  const { accessCode: _accessCode, ...rest } = s;
  return rest;
}

/** Versão pública de um pedido (o que o fornecedor vê). */
export function publicRequest(r: QuoteRequest): QuoteRequest {
  return { ...r };
}

/* ------------------------------------------------------------------ */
/* MemoryStore (DEV APENAS)                                            */
/* ------------------------------------------------------------------ */

class MemoryStore implements Store {
  private data = emptyData();
  async load(): Promise<StoreData> {
    return this.data;
  }
  async save(data: StoreData): Promise<void> {
    this.data = data;
  }
  async seed(): Promise<{ created: boolean }> {
    const created = seedInto(this.data);
    if (created) await this.save(this.data);
    return { created };
  }
}

/* ------------------------------------------------------------------ */
/* FileStore (dev local com QOTTA_DATA_FILE)                             */
/* ------------------------------------------------------------------ */

class FileStore implements Store {
  constructor(private file: string) {}
  async load(): Promise<StoreData> {
    try {
      const { readFile } = await import('node:fs/promises');
      const raw = await readFile(this.file, 'utf8');
      const parsed = JSON.parse(raw) as StoreData;
      parsed.settings.failedAttempts = parsed.settings.failedAttempts || {};
      parsed.categories = parsed.categories || [];
      parsed.clients = parsed.clients || [];
      parsed.quotes = parsed.quotes || [];
      return parsed;
    } catch {
      return emptyData();
    }
  }
  async save(data: StoreData): Promise<void> {
    const { writeFile } = await import('node:fs/promises');
    await writeFile(this.file, JSON.stringify(data), 'utf8');
  }
  async seed(): Promise<{ created: boolean }> {
    const data = await this.load();
    const created = seedInto(data);
    if (created) await this.save(data);
    return { created };
  }
}

/* ------------------------------------------------------------------ */
/* PostgresStore (produção, via @vercel/postgres)                       */
/* ------------------------------------------------------------------ */

const SCHEMA = `
CREATE TABLE IF NOT EXISTS qotta_categories (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, icon TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS qotta_clients (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, phone TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS qotta_suppliers (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, whatsapp TEXT NOT NULL DEFAULT '',
  category_id TEXT NOT NULL, city TEXT NOT NULL DEFAULT '', state TEXT NOT NULL DEFAULT '',
  scope TEXT NOT NULL DEFAULT 'cidade', status TEXT NOT NULL DEFAULT 'pendente',
  access_code TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS qotta_requests (
  id TEXT PRIMARY KEY, client_id TEXT NOT NULL, client_name TEXT NOT NULL,
  client_whatsapp TEXT NOT NULL, category_id TEXT NOT NULL, scope TEXT NOT NULL,
  state TEXT, city TEXT, description TEXT NOT NULL DEFAULT '', photo TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS qotta_quotes (
  id TEXT PRIMARY KEY, request_id TEXT NOT NULL REFERENCES qotta_requests(id),
  supplier_id TEXT NOT NULL, supplier_name TEXT NOT NULL,
  supplier_whatsapp TEXT NOT NULL, price_cents INTEGER NOT NULL,
  lead_time_days INTEGER NOT NULL, payment TEXT NOT NULL,
  message TEXT, photo TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS qotta_settings (
  key TEXT PRIMARY KEY, value JSONB NOT NULL
);
`;

class PostgresStore implements Store {
  private ready = false;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private async sql(): Promise<any> {
    // Import dinâmico e preguiçoso: o pacote só é carregado quando o
    // Postgres vai ser usado de fato, e nunca na carga inicial do
    // módulo — se ele faltar no bundle, o erro vira JSON 500
    // (tratado no dispatcher) em vez de derrubar a função inteira.
    const mod = await import('@vercel/postgres');
    return mod.sql;
  }
  private async ensure(): Promise<void> {
    if (this.ready) return;
    const sql = await this.sql();
    await sql.query(SCHEMA);
    this.ready = true;
  }
  async load(): Promise<StoreData> {
    await this.ensure();
    const sql = await this.sql();
    const [cat, cli, sup, req, quo, set] = await Promise.all([
      sql`SELECT * FROM qotta_categories ORDER BY created_at ASC`,
      sql`SELECT * FROM qotta_clients ORDER BY created_at ASC`,
      sql`SELECT * FROM qotta_suppliers ORDER BY created_at ASC`,
      sql`SELECT * FROM qotta_requests ORDER BY created_at DESC`,
      sql`SELECT * FROM qotta_quotes ORDER BY created_at ASC`,
      sql`SELECT * FROM qotta_settings`,
    ]);
    const settings: AdminSettings = { failedAttempts: {} };
    let seeded = false;
    for (const row of set.rows) {
      // row.value pode ser NULL (ex.: 'admin' salvo antes de existir
      // código, ou 'throttle' vazio) — nunca leia .hash sem checar.
      if (row.key === 'admin' && row.value) {
        settings.adminCodeHash = row.value.hash;
        settings.adminCodeSalt = row.value.salt;
      }
      if (row.key === 'throttle') settings.failedAttempts = row.value || {};
      if (row.key === 'seeded') seeded = Boolean(row.value?.done);
    }
    return {
      seeded,
      categories: cat.rows.map((c: Record<string, unknown>) => ({
        id: c.id as string, name: c.name as string, icon: c.icon as CategoryIcon,
        createdAt: new Date(c.created_at as string).toISOString(),
      })),
      clients: cli.rows.map((c: Record<string, unknown>) => ({
        id: c.id as string, name: c.name as string, phone: c.phone as string,
        createdAt: new Date(c.created_at as string).toISOString(),
      })),
      suppliers: sup.rows.map((s: Record<string, unknown>) => ({
        id: s.id as string, name: s.name as string, whatsapp: s.whatsapp as string,
        categoryId: s.category_id as string, city: (s.city as string) || '',
        state: (s.state as string) || '', scope: s.scope as Scope,
        status: s.status as SupplierStatus, accessCode: s.access_code as string,
        createdAt: new Date(s.created_at as string).toISOString(),
      })),
      requests: req.rows.map((r: Record<string, unknown>) => ({
        id: r.id as string, clientId: r.client_id as string,
        clientName: r.client_name as string, clientWhatsapp: r.client_whatsapp as string,
        categoryId: r.category_id as string, scope: r.scope as Scope,
        state: (r.state as string) || undefined, city: (r.city as string) || undefined,
        description: r.description as string, photo: (r.photo as string) || undefined,
        createdAt: new Date(r.created_at as string).toISOString(),
      })),
      quotes: quo.rows.map((q: Record<string, unknown>) => ({
        id: q.id as string, requestId: q.request_id as string,
        supplierId: q.supplier_id as string, supplierName: q.supplier_name as string,
        supplierWhatsapp: q.supplier_whatsapp as string,
        priceCents: q.price_cents as number, leadTimeDays: q.lead_time_days as number,
        payment: q.payment as string, message: (q.message as string) || undefined,
        photo: (q.photo as string) || undefined,
        createdAt: new Date(q.created_at as string).toISOString(),
      })),
      settings,
    };
  }
  async save(data: StoreData): Promise<void> {
    await this.ensure();
    const sql = await this.sql();
    // Upsert simples: apaga e regrava as tabelas de estado mutável.
    // Volume esperado é baixo (pedidos de orçamento); quando crescer,
    // trocar por updates incrementais por id.
    await sql.query('BEGIN');
    try {
      await sql.query('DELETE FROM qotta_categories');
      for (const c of data.categories) {
        await sql`INSERT INTO qotta_categories (id,name,icon,created_at)
          VALUES (${c.id},${c.name},${c.icon},${c.createdAt})`;
      }
      await sql.query('DELETE FROM qotta_clients');
      for (const c of data.clients) {
        await sql`INSERT INTO qotta_clients (id,name,phone,created_at)
          VALUES (${c.id},${c.name},${c.phone},${c.createdAt})`;
      }
      await sql.query('DELETE FROM qotta_suppliers');
      for (const s of data.suppliers) {
        await sql`INSERT INTO qotta_suppliers (id,name,whatsapp,category_id,city,state,scope,status,access_code,created_at)
          VALUES (${s.id},${s.name},${s.whatsapp},${s.categoryId},${s.city},${s.state},${s.scope},${s.status},${s.accessCode},${s.createdAt})`;
      }
      await sql.query('DELETE FROM qotta_requests');
      for (const r of data.requests) {
        await sql`INSERT INTO qotta_requests (id,client_id,client_name,client_whatsapp,category_id,scope,state,city,description,photo,created_at)
          VALUES (${r.id},${r.clientId},${r.clientName},${r.clientWhatsapp},${r.categoryId},${r.scope},${r.state ?? null},${r.city ?? null},${r.description},${r.photo ?? null},${r.createdAt})`;
      }
      await sql.query('DELETE FROM qotta_quotes');
      for (const q of data.quotes) {
        await sql`INSERT INTO qotta_quotes (id,request_id,supplier_id,supplier_name,supplier_whatsapp,price_cents,lead_time_days,payment,message,photo,created_at)
          VALUES (${q.id},${q.requestId},${q.supplierId},${q.supplierName},${q.supplierWhatsapp},${q.priceCents},${q.leadTimeDays},${q.payment},${q.message ?? null},${q.photo ?? null},${q.createdAt})`;
      }
      const adminValue = data.settings.adminCodeHash
        ? { hash: data.settings.adminCodeHash, salt: data.settings.adminCodeSalt }
        : null;
      await sql`INSERT INTO qotta_settings (key,value) VALUES ('admin', ${JSON.stringify(adminValue)}::jsonb)
        ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
      await sql`INSERT INTO qotta_settings (key,value) VALUES ('throttle', ${JSON.stringify(data.settings.failedAttempts)}::jsonb)
        ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
      await sql`INSERT INTO qotta_settings (key,value) VALUES ('seeded', ${JSON.stringify({ done: data.seeded })}::jsonb)
        ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
      await sql.query('COMMIT');
    } catch (e) {
      await sql.query('ROLLBACK');
      throw e;
    }
  }
  async seed(): Promise<{ created: boolean }> {
    const data = await this.load();
    const created = seedInto(data);
    if (created) await this.save(data);
    return { created };
  }
}

/* ------------------------------------------------------------------ */
/* Fábrica                                                             */
/* ------------------------------------------------------------------ */

let singleton: Store | null = null;

export function getStore(): Store {
  if (singleton) return singleton;
  if (process.env.POSTGRES_URL || process.env.DATABASE_URL) {
    singleton = new PostgresStore();
    return singleton;
  }
  if (process.env.QOTTA_DATA_FILE) {
    singleton = new FileStore(process.env.QOTTA_DATA_FILE);
    return singleton;
  }
  if (process.env.VERCEL) {
    console.warn(
      '[qotta] ATENÇÃO: sem POSTGRES_URL na Vercel — usando memória volátil (DEV APENAS). Provisione o Vercel Postgres.',
    );
  }
  singleton = new MemoryStore();
  return singleton;
}

/** Reseta o singleton (uso em testes/dev). */
export function __resetStore(): void {
  singleton = null;
}
