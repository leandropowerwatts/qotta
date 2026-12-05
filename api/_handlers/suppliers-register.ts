import { getStore, newAccessCode, onlyDigits, uid } from '../_lib/store.js';
import { badRequest, json, readBody, str } from '../_lib/http.js';
import type { ApiRequest, ApiResponse } from '../_lib/http.js';
import type { Scope } from '../_lib/store.js';

/**
 * POST /api/suppliers/register { name, whatsapp, categoryId, city, state }
 *  → cadastro salvo como PENDENTE, com escopo restrito a cidade/estado
 *  (scope='cidade' quando há cidade, senão 'estado').
 *  Devolve id + accessCode provisório (só vale depois da aprovação).
 */
export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'POST') return json(res, 405, { ok: false, error: 'Use POST' });
  const body = await readBody(req);
  const name = str(body.name);
  const whatsapp = onlyDigits(str(body.whatsapp));
  const categoryId = str(body.categoryId);
  const city = str(body.city);
  const state = str(body.state).toUpperCase();
  if (!name) return badRequest(res, 'Informe o nome da empresa.');
  if (whatsapp.length < 10) return badRequest(res, 'Informe um WhatsApp válido.');
  if (!categoryId) return badRequest(res, 'Escolha uma categoria.');
  if (!city) return badRequest(res, 'Informe a cidade.');
  if (!state) return badRequest(res, 'Informe o estado.');

  const store = getStore();
  const data = await store.load();
  if (!data.categories.some((c) => c.id === categoryId)) {
    return badRequest(res, 'Categoria não encontrada.');
  }
  if (data.suppliers.some((s) => onlyDigits(s.whatsapp) === whatsapp && whatsapp)) {
    return badRequest(res, 'Este WhatsApp já está cadastrado.');
  }
  const scope: Scope = city ? 'cidade' : 'estado';
  const supplier = {
    id: uid(),
    name,
    whatsapp,
    categoryId,
    city,
    state,
    scope,
    status: 'pendente' as const,
    accessCode: newAccessCode(),
    createdAt: new Date().toISOString(),
  };
  const fresh = await store.load();
  fresh.suppliers.push(supplier);
  await store.save(fresh);
  return json(res, 200, {
    ok: true,
    supplier: { id: supplier.id, name: supplier.name, status: supplier.status },
    accessCode: supplier.accessCode,
  });
}
