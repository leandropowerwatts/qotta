import { getStore } from '../_lib/store.js';
import { json, readBody, str, unauthorized, verifyAdmin } from '../_lib/http.js';
import type { ApiRequest, ApiResponse } from '../_lib/http.js';

/**
 * POST /api/admin/reject { code, supplierId } — admin recusa um cadastro.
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
  const supplier = data.suppliers.find((s) => s.id === supplierId);
  if (!supplier) return json(res, 404, { ok: false, error: 'Fornecedor não encontrado.' });
  supplier.status = 'recusado';
  await store.save(data);
  return json(res, 200, { ok: true, supplier: { id: supplier.id, name: supplier.name, status: supplier.status } });
}
