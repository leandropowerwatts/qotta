import { getStore } from '../_lib/store.js';
import { json, queryStr, unauthorized, verifyAdmin } from '../_lib/http.js';
import type { ApiRequest, ApiResponse } from '../_lib/http.js';
import { publicPlanSettings } from './plan-settings.js';

/**
 * GET /api/admin-data?code= — painel do administrador.
 * Devolve TODOS os fornecedores (pendentes, ativos, recusados) COM os
 * códigos de acesso, todas as categorias e as configurações dos planos.
 * Só com o código do admin.
 */
export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'GET') return json(res, 405, { ok: false, error: 'Use GET' });
  const code = queryStr(req.query.code);
  const store = getStore();
  const data = await store.load();
  const admin = verifyAdmin(data.settings, code);
  await store.save(data);
  if (!admin.ok) {
    if (admin.lockedUntil) return json(res, 429, { ok: false, error: 'Muitas tentativas. Tente novamente em 10 minutos.' });
    return unauthorized(res, 'Somente o administrador.');
  }
  return json(res, 200, { ok: true, suppliers: data.suppliers, categories: data.categories, planSettings: publicPlanSettings(data.settings.planSettings) });
}
