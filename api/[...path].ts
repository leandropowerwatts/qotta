import { json, notFound } from './_lib/http.js';
import type { ApiRequest, ApiResponse } from './_lib/http.js';

type Handler = (req: ApiRequest, res: ApiResponse) => Promise<void>;

/**
 * Único handler da API (catch-all): a Vercel conta cada arquivo em api/
 * como uma Serverless Function, e o plano gratuito (Hobby) permite no
 * máximo 12 por deploy. Antes eram 16 arquivos; agora é só este, que
 * roteia internamente para os mesmos handlers de antes, sem mudar
 * nenhum caminho, método ou resposta.
 *
 * Os handlers são carregados com import() preguiçoso, dentro do
 * try/catch: se algum módulo falhar ao carregar (ex.: dependência
 * ausente no bundle), o erro vira JSON 500 com a mensagem — e não
 * FUNCTION_INVOCATION_FAILED na carga inicial da função.
 *
 * Rotas atendidas (as mesmas de antes). TODAS com UM único segmento
 * após /api/: a Vercel não roteia caminhos de 2 segmentos
 * (/api/admin/approve, /api/suppliers/register) para o catch-all —
 * eles caem em 404 na borda. Por isso os antigos /admin/* e
 * /suppliers/register viraram /admin-* e /suppliers-register.
 *  /api/health, /api/seed, /api/categories, /api/client-enter,
 *  /api/my-requests, /api/requests, /api/quotes, /api/supplier-enter,
 *  /api/supplier-feed, /api/suppliers-register, /api/admin,
 *  /api/admin-data, /api/admin-approve, /api/admin-reject,
 *  /api/admin-remove, /api/admin-resend, /api/admin-set-plan,
 *  /api/admin-confirm-payment, /api/admin-remove-client,
 *  /api/admin-unblock-client, /api/plan-settings, /api/supplier-receipt,
 *  /api/dismiss-request, /api/delete-quote, /api/delete-request
 */
const loaders: Record<string, () => Promise<{ default: Handler }>> = {
  health: () => import('./_handlers/health.js'),
  seed: () => import('./_handlers/seed.js'),
  categories: () => import('./_handlers/categories.js'),
  'client-enter': () => import('./_handlers/client-enter.js'),
  'my-requests': () => import('./_handlers/my-requests.js'),
  requests: () => import('./_handlers/requests.js'),
  quotes: () => import('./_handlers/quotes.js'),
  'supplier-enter': () => import('./_handlers/supplier-enter.js'),
  'supplier-feed': () => import('./_handlers/supplier-feed.js'),
  'suppliers-register': () => import('./_handlers/suppliers-register.js'),
  'dismiss-request': () => import('./_handlers/dismiss-request.js'),
  'delete-quote': () => import('./_handlers/delete-quote.js'),
  'delete-request': () => import('./_handlers/delete-request.js'),
  admin: () => import('./_handlers/admin.js'),
  'admin-data': () => import('./_handlers/admin-data.js'),
  'admin-approve': () => import('./_handlers/admin-approve.js'),
  'admin-reject': () => import('./_handlers/admin-reject.js'),
  'admin-remove': () => import('./_handlers/admin-remove.js'),
  'admin-resend': () => import('./_handlers/admin-resend.js'),
  'admin-set-plan': () => import('./_handlers/admin-set-plan.js'),
  'admin-confirm-payment': () => import('./_handlers/admin-confirm-payment.js'),
  'admin-remove-client': () => import('./_handlers/admin-remove-client.js'),
  'admin-unblock-client': () => import('./_handlers/admin-unblock-client.js'),
  'plan-settings': () => import('./_handlers/plan-settings.js'),
  'supplier-receipt': () => import('./_handlers/supplier-receipt.js'),
};

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  try {
    // A Vercel nem sempre preenche req.query.path no catch-all; a
    // fonte confiável da rota é req.url (ex.: "/api/health?x=1").
    let route = '';
    const raw = req.query?.path;
    if (raw) {
      const segments = Array.isArray(raw) ? raw : [raw];
      if (segments.length > 0) route = segments.join('/');
    }
    if (!route) {
      const pathname = (req.url || '').split('?')[0];
      route = pathname.replace(/^\/api\/?/, '');
    }
    const load = loaders[route];
    if (!load) return notFound(res);
    const fn = (await load()).default;
    return await fn(req, res);
  } catch (err) {
    // Nunca deixe a função explodir sem resposta JSON: o Vercel
    // devolveria FUNCTION_INVOCATION_FAILED (tela em branco no app)
    // sem nenhuma pista do motivo. O detalhe fica no log do servidor;
    // o usuário vê só uma mensagem genérica — texto cru de erro de
    // banco (ex.: "duplicate key ...") nunca pode vazar para a tela.
    // eslint-disable-next-line no-console
    console.error('Qotta API error:', err);
    return json(res, 500, { ok: false, error: 'Não foi possível concluir agora. Tente novamente.' });
  }
}
