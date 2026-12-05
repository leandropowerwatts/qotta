import { getStore, onlyDigits, supplierInScope } from '../_lib/store.js';
import { badRequest, json, queryStr } from '../_lib/http.js';
import type { ApiRequest, ApiResponse } from '../_lib/http.js';

/**
 * GET /api/my-requests?phone= — pedidos do cliente com os orçamentos
 * recebidos, ordenados por preço. Cada orçamento traz `inScope`:
 * true quando o fornecedor está dentro do escopo do pedido
 * (cidade/estado/Brasil); false quando é de outra região — nesse caso
 * o app mostra o aviso de que não havia fornecedor na cidade/estado
 * e o cliente decide se compra (envio pela internet).
 * O código de acesso do fornecedor NUNCA é exposto aqui.
 */
export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'GET') return json(res, 405, { ok: false, error: 'Use GET' });
  const phone = onlyDigits(queryStr(req.query.phone));
  if (phone.length < 10) return badRequest(res, 'Informe um WhatsApp válido.');

  const store = getStore();
  const data = await store.load();
  const client = data.clients.find((c) => c.phone === phone);
  const myRequests = data.requests.filter(
    (r) => r.clientWhatsapp === phone || (client && r.clientId === client.id),
  );
  const requests = myRequests.map((r) => {
    const quotes = data.quotes
      .filter((q) => q.requestId === r.id && !q.hiddenFromClient)
      .map((q) => {
        const supplier = data.suppliers.find((s) => s.id === q.supplierId);
        return {
          ...q,
          inScope: supplier ? supplierInScope(supplier, r) : true,
          // Cidade do fornecedor (cobre também orçamentos antigos,
          // criados antes de a cidade ser carimbada no orçamento).
          supplierCity: q.supplierCity || supplier?.city,
          supplierState: q.supplierState || supplier?.state,
        };
      })
      .sort((a, b) => a.priceCents - b.priceCents);
    const category = data.categories.find((c) => c.id === r.categoryId);
    return { ...r, categoryName: category?.name || '', quotes };
  });
  return json(res, 200, { ok: true, requests });
}
