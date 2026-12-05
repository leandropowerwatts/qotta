import { getStore } from '../_lib/store.js';
import { badRequest, json, notFound, readBody, str } from '../_lib/http.js';
import type { ApiRequest, ApiResponse } from '../_lib/http.js';

/**
 * POST /api/dismiss-request — fornecedor dispensa um pedido do PRÓPRIO
 * feed. Corpo: { supplierId, requestId }.
 * É uma dispensa, não um apagão: o pedido continua existindo — o
 * cliente continua vendo o pedido dele, os outros fornecedores
 * continuam vendo no feed deles e o fornecedor que dispensou pode
 * receber outros pedidos normalmente. Só some da lista de quem
 * dispensou (o id dele vai para `request.dismissedBy`).
 */
export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'POST') return json(res, 405, { ok: false, error: 'Use POST' });
  const body = await readBody(req);
  const supplierId = str(body.supplierId);
  const requestId = str(body.requestId);
  if (!supplierId || !requestId) return badRequest(res, 'Fornecedor e pedido são obrigatórios.');

  const store = getStore();
  const data = await store.load();
  const supplier = data.suppliers.find((s) => s.id === supplierId);
  if (!supplier) return notFound(res);
  const request = data.requests.find((r) => r.id === requestId);
  if (!request) return notFound(res);
  if (request.categoryId !== supplier.categoryId) {
    return badRequest(res, 'Este pedido é de outra categoria.');
  }
  const dismissedBy = request.dismissedBy ?? [];
  if (!dismissedBy.includes(supplier.id)) {
    dismissedBy.push(supplier.id);
    request.dismissedBy = dismissedBy;
    await store.save(data);
  }
  return json(res, 200, { ok: true });
}
