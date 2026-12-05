import { getStore } from '../_lib/store.js';
import {
  json, readBody, str, unauthorized, verifySupplierCodeAnyStatus,
} from '../_lib/http.js';
import type { ApiRequest, ApiResponse } from '../_lib/http.js';

/**
 * POST /api/supplier-enter { code } — login do fornecedor pelo código.
 * Devolve o fornecedor (com o próprio código) e o status do cadastro:
 *  - 'ativo' → entra no feed de pedidos.
 *  - 'pendente' → o app mostra "aguardando aprovação".
 *  - 'recusado' → o app mostra que o cadastro foi recusado.
 */
export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'POST') return json(res, 405, { ok: false, error: 'Use POST' });
  const body = await readBody(req);
  const code = str(body.code).toUpperCase();
  const store = getStore();
  const data = await store.load();
  const supplier = verifySupplierCodeAnyStatus(data.suppliers, code);
  if (!supplier) return unauthorized(res, 'Código não encontrado.');
  return json(res, 200, { ok: true, supplier });
}
