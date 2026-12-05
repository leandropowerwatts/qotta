import { getStore, supplierInScope } from '../_lib/store.js';
import { badRequest, json, queryStr } from '../_lib/http.js';
import type { ApiRequest, ApiResponse } from '../_lib/http.js';

/**
 * GET /api/supplier-feed?supplierId= — pedidos da categoria do fornecedor.
 * Ordem: primeiro os pedidos dentro do escopo dele, depois os fora do
 * escopo (marcados com `inScope: false`, que ele também pode responder);
 * entre os fora do escopo, os do mesmo estado primeiro (mais próximos),
 * depois os de outros estados; dentro de cada grupo, os mais recentes.
 * Cada pedido traz o próprio orçamento já enviado (`myQuote`), quando há.
 * O código de acesso do fornecedor NUNCA é exposto aqui.
 */
export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'GET') return json(res, 405, { ok: false, error: 'Use GET' });
  const supplierId = queryStr(req.query.supplierId);
  if (!supplierId) return badRequest(res, 'Informe o fornecedor.');

  const store = getStore();
  const data = await store.load();
  const supplier = data.suppliers.find((s) => s.id === supplierId);
  if (!supplier) return json(res, 404, { ok: false, error: 'Fornecedor não encontrado.' });
  if (supplier.status !== 'ativo') {
    return json(res, 200, { ok: true, supplier: { id: supplier.id, name: supplier.name, status: supplier.status }, requests: [] });
  }
  const category = data.categories.find((c) => c.id === supplier.categoryId);
  const requests = data.requests
    .filter((r) => r.categoryId === supplier.categoryId && !r.dismissedBy?.includes(supplier.id))
    .map((r) => ({
      ...r,
      categoryName: category?.name || '',
      inScope: supplierInScope(supplier, r),
      myQuote: data.quotes.find((q) => q.requestId === r.id && q.supplierId === supplier.id),
      quotesCount: data.quotes.filter((q) => q.requestId === r.id).length,
    }))
    .sort((a, b) => {
      if (a.inScope !== b.inScope) return a.inScope ? -1 : 1;
      // Fora da região: mesmo estado primeiro (o mais próximo),
      // depois outros estados; dentro de cada grupo, os mais recentes.
      const aSameState = a.state === supplier.state;
      const bSameState = b.state === supplier.state;
      if (aSameState !== bSameState) return aSameState ? -1 : 1;
      return b.createdAt.localeCompare(a.createdAt);
    });
  return json(res, 200, {
    ok: true,
    supplier: { id: supplier.id, name: supplier.name, status: supplier.status },
    requests,
  });
}
