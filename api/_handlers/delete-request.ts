import { getStore, onlyDigits } from '../_lib/store.js';
import { badRequest, json, notFound, readBody, str } from '../_lib/http.js';
import type { ApiRequest, ApiResponse } from '../_lib/http.js';

/**
 * POST /api/delete-request — cliente exclui um pedido SEM resposta da
 * PRÓPRIA lista ("Meus pedidos"). Corpo: { phone, requestId }.
 * O pedido é removido por completo: some da lista do cliente e dos
 * feeds dos fornecedores. Só é permitido quando o pedido ainda não
 * tem nenhum orçamento — pedidos com orçamento usam o "Excluir
 * orçamento" por orçamento (o pedido em si fica, para o cliente
 * acompanhar; o orçamento some só da vista dele).
 */
export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'POST') return json(res, 405, { ok: false, error: 'Use POST' });
  const body = await readBody(req);
  const phone = onlyDigits(str(body.phone));
  const requestId = str(body.requestId);
  if (phone.length < 10 || !requestId) return badRequest(res, 'Telefone e pedido são obrigatórios.');

  const store = getStore();
  const data = await store.load();
  const request = data.requests.find((r) => r.id === requestId);
  if (!request) return notFound(res);
  const client = data.clients.find((c) => c.phone === phone);
  const isOwner =
    request.clientWhatsapp === phone || (client && request.clientId === client.id);
  if (!isOwner) return notFound(res);
  const hasQuotes = data.quotes.some((q) => q.requestId === requestId);
  if (hasQuotes) {
    return badRequest(res, 'Este pedido já tem orçamentos — exclua os orçamentos que não quiser ver.');
  }
  await store.deleteRequest(requestId);
  return json(res, 200, { ok: true });
}
