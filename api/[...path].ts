import { json, notFound } from './_lib/http';
import type { ApiRequest, ApiResponse } from './_lib/http';
import health from './_handlers/health';
import seed from './_handlers/seed';
import categories from './_handlers/categories';
import clientEnter from './_handlers/client-enter';
import myRequests from './_handlers/my-requests';
import requests from './_handlers/requests';
import quotes from './_handlers/quotes';
import supplierEnter from './_handlers/supplier-enter';
import supplierFeed from './_handlers/supplier-feed';
import suppliersRegister from './_handlers/suppliers-register';
import admin from './_handlers/admin';
import adminData from './_handlers/admin-data';
import adminApprove from './_handlers/admin-approve';
import adminReject from './_handlers/admin-reject';
import adminRemove from './_handlers/admin-remove';
import adminResend from './_handlers/admin-resend';

type Handler = (req: ApiRequest, res: ApiResponse) => Promise<void>;

/**
 * Único handler da API (catch-all): a Vercel conta cada arquivo em api/
 * como uma Serverless Function, e o plano gratuito (Hobby) permite no
 * máximo 12 por deploy. Antes eram 16 arquivos; agora é só este, que
 * roteia internamente para os mesmos handlers de antes, sem mudar
 * nenhum caminho, método ou resposta.
 *
 * Rotas atendidas (as mesmas de antes):
 *  /api/health, /api/seed, /api/categories, /api/client-enter,
 *  /api/my-requests, /api/requests, /api/quotes, /api/supplier-enter,
 *  /api/supplier-feed, /api/suppliers/register, /api/admin,
 *  /api/admin-data, /api/admin/approve, /api/admin/reject,
 *  /api/admin/remove, /api/admin/resend
 */
const routes: Record<string, Handler> = {
  health,
  seed,
  categories,
  'client-enter': clientEnter,
  'my-requests': myRequests,
  requests,
  quotes,
  'supplier-enter': supplierEnter,
  'supplier-feed': supplierFeed,
  'suppliers/register': suppliersRegister,
  admin,
  'admin-data': adminData,
  'admin/approve': adminApprove,
  'admin/reject': adminReject,
  'admin/remove': adminRemove,
  'admin/resend': adminResend,
};

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  try {
    const raw = req.query.path;
    const segments = Array.isArray(raw) ? raw : raw ? [raw] : [];
    const route = segments.join('/');
    const fn = routes[route];
    if (!fn) return notFound(res);
    return await fn(req, res);
  } catch (err) {
    // Nunca deixe a função explodir sem resposta JSON: o Vercel
    // devolveria FUNCTION_INVOCATION_FAILED (tela em branco no app)
    // sem nenhuma pista do motivo. Devolve JSON 500 com a mensagem
    // sanitizada (sem credenciais, caso o erro venha do banco).
    // eslint-disable-next-line no-console
    console.error('Qotta API error:', err);
    const msg = err instanceof Error ? err.message : 'Erro interno';
    const safe = msg.replace(/:\/\/[^/\s]*@/g, '://***@').slice(0, 300);
    return json(res, 500, { ok: false, error: `Erro interno: ${safe}` });
  }
}
