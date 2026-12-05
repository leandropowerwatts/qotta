import {
  checkThrottle,
  hashCode,
  recordFailure,
  recordSuccess,
} from '../../src/server/store.js';
import type { AdminSettings, Supplier } from '../../src/server/store.js';

/** Tipos mínimos compatíveis com as funções serverless da Vercel,
 *  sem depender do pacote @vercel/node. */
export interface ApiRequest {
  method?: string;
  url?: string;
  query: Record<string, string | string[] | undefined>;
  body?: unknown;
  [Symbol.asyncIterator]?: () => AsyncIterator<Buffer>;
}
export interface ApiResponse {
  status(code: number): ApiResponse;
  json(body: unknown): void;
}

export function json(res: ApiResponse, status: number, body: unknown): void {
  res.status(status).json(body);
}

export function badRequest(res: ApiResponse, message: string): void {
  json(res, 400, { ok: false, error: message });
}

export function unauthorized(res: ApiResponse, message = 'Código inválido'): void {
  json(res, 401, { ok: false, error: message });
}

export function notFound(res: ApiResponse): void {
  json(res, 404, { ok: false, error: 'Não encontrado' });
}

export async function readBody(req: ApiRequest): Promise<Record<string, unknown>> {
  if (req.body && typeof req.body === 'object') return req.body as Record<string, unknown>;
  return {};
}

export function str(v: unknown): string {
  return typeof v === 'string' ? v.trim() : '';
}

export function queryStr(v: string | string[] | undefined): string {
  return Array.isArray(v) ? v[0] || '' : v || '';
}

/** Foto como base64 data URL, limite ~2 MB (TODO: Vercel Blob). */
export function validPhoto(v: unknown): string | undefined {
  if (typeof v !== 'string' || !v.startsWith('data:image/')) return undefined;
  if (v.length > 2_800_000) return undefined; // ~2 MB
  return v;
}

/** Verifica o código do admin (hash + throttle). */
export function verifyAdmin(
  settings: AdminSettings,
  code: string,
): { ok: boolean; lockedUntil?: number } {
  const t = checkThrottle(settings, 'admin');
  if (!t.allowed) return { ok: false, lockedUntil: t.lockedUntil };
  if (!settings.adminCodeHash || !settings.adminCodeSalt) return { ok: false };
  const ok = hashCode(code, settings.adminCodeSalt) === settings.adminCodeHash;
  if (ok) recordSuccess(settings, 'admin');
  else recordFailure(settings, 'admin');
  return { ok };
}

/**
 * Verifica o código de acesso de um fornecedor.
 * O código só vale para ler pedidos / orçar quando o fornecedor
 * estiver ATIVO. Para consultar o próprio cadastro (pendente etc.),
 * use `verifySupplierCodeAnyStatus`.
 */
export function verifySupplierCode(
  suppliers: Supplier[],
  settings: AdminSettings,
  code: string,
): { supplier?: Supplier; lockedUntil?: number } {
  const key = `supplier:${code.slice(0, 4)}`;
  const t = checkThrottle(settings, key);
  if (!t.allowed) return { lockedUntil: t.lockedUntil };
  const supplier = suppliers.find(
    (s) => s.accessCode === code && s.status === 'ativo',
  );
  if (supplier) recordSuccess(settings, key);
  else recordFailure(settings, key);
  return { supplier };
}

export function verifySupplierCodeAnyStatus(
  suppliers: Supplier[],
  code: string,
): Supplier | undefined {
  return suppliers.find((s) => s.accessCode === code);
}
