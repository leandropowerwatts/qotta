import { getStore } from '../_lib/store.js';
import { json, readBody, str, unauthorized, verifyAdmin } from '../_lib/http.js';
import type { ApiRequest, ApiResponse } from '../_lib/http.js';
import type { SupplierPlan } from '../_lib/store.js';

/**
 * POST /api/admin-set-plan { code, supplierId, plan } — admin altera o
 * plano de um fornecedor ('free' | 'basic' | 'complete'). Vale para
 * fornecedores ativos (e também pendentes/recusados, sem mudar o status).
 * Gratuito: só vê pedidos da própria cidade e não vê o WhatsApp do
 * cliente. Básico: cidade + estado, com WhatsApp. Completo: cidade,
 * estado e Brasil inteiro, com WhatsApp.
 */
export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'POST') return json(res, 405, { ok: false, error: 'Use POST' });
  const body = await readBody(req);
  const code = str(body.code);
  const supplierId = str(body.supplierId);
  const rawPlan = str(body.plan);
  if (rawPlan !== 'free' && rawPlan !== 'basic' && rawPlan !== 'complete') {
    return json(res, 400, { ok: false, error: 'Plano inválido. Use "free", "basic" ou "complete".' });
  }
  const plan: SupplierPlan = rawPlan;
  const store = getStore();
  const data = await store.load();
  const admin = verifyAdmin(data.settings, code);
  if (!admin.ok) {
    await store.save(data);
    return unauthorized(res, 'Código de administrador inválido.');
  }
  const supplier = data.suppliers.find((s) => s.id === supplierId);
  if (!supplier) return json(res, 404, { ok: false, error: 'Fornecedor não encontrado.' });
  supplier.plan = plan;
  await store.save(data);
  return json(res, 200, {
    ok: true,
    supplier: { id: supplier.id, name: supplier.name, status: supplier.status, plan: supplier.plan },
  });
}
