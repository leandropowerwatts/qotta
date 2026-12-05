import { getStore, onlyDigits } from '../_lib/store.js';
import { badRequest, json, notFound, readBody, str } from '../_lib/http.js';
import type { ApiRequest, ApiResponse } from '../_lib/http.js';

/**
 * POST /api/delete-quote — cliente exclui um orçamento recebido da
 * PRÓPRIA lista ("Meus pedidos"). Corpo: { phone, quoteId }.
 * O orçamento some só da vista do cliente (vira
 * `quote.hiddenFromClient = true`): o registro continua existindo e
 * o fornecedor continua vendo que já orçou aquele pedido no feed
 * dele — ele só não reaparece para o cliente.
 */
export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'POST') return json(res, 405, { ok: false, error: 'Use POST' });
  const body = await readBody(req);
  const phone = onlyDigits(str(body.phone));
  const quoteId = str(body.quoteId);
  if (phone.length < 10 || !quoteId) return badRequest(res, 'Telefone e orçamento são obrigatórios.');

  const store = getStore();
  const data = await store.load();
  const quote = data.quotes.find((q) => q.id === quoteId);
  if (!quote) return notFound(res);
  const request = data.requests.find((r) => r.id === quote.requestId);
  if (!request) return notFound(res);
  const client = data.clients.find((c) => c.phone === phone);
  const isOwner =
    request.clientWhatsapp === phone || (client && request.clientId === client.id);
  if (!isOwner) return notFound(res);
  if (!quote.hiddenFromClient) {
    quote.hiddenFromClient = true;
    await store.save(data);
  }
  return json(res, 200, { ok: true });
}
