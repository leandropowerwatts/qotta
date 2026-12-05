import { getStore } from '../_lib/store.js';
import { json, readBody, str, unauthorized, verifyAdmin } from '../_lib/http.js';
import type { ApiRequest, ApiResponse } from '../_lib/http.js';

/**
 * POST /api/admin/remove { code, supplierId } — admin remove um fornecedor
 * (e os orçamentos que ele já enviou).
 */
export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'POST') return json(res, 405, { ok: false, error: 'Use POST' });
  const body = await readBody(req);
  const code = str(body.code);
  const supplierId = str(body.supplierId);
  const store = getStore();
  const data = await store.load();
  const admin = verifyAdmin(data.settings, code);
  if (!admin.ok) {
    await store.save(data);
    return unauthorized(res, 'Código de administrador inválido.');
  }
  if (!data.suppliers.some((s) => s.id === supplierId)) {
    return json(res, 404, { ok: false, error: 'Fornecedor não encontrado.' });
  }
  data.suppliers = data.suppliers.filter((s) => s.id !== supplierId);
  data.quotes = data.quotes.filter((q) => q.supplierId !== supplierId);
  await store.save(data);
  return json(res, 200, { ok: true });
}
