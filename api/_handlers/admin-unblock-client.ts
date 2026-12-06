import { getStore, onlyDigits } from '../_lib/store.js';
import { badRequest, json, readBody, str, unauthorized, verifyAdmin } from '../_lib/http.js';
import type { ApiRequest, ApiResponse } from '../_lib/http.js';

/**
 * POST /api/admin-unblock-client { code, phone } — admin libera um
 * número bloqueado: ele pode se cadastrar e entrar no aplicativo de
 * novo.
 */
export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'POST') return json(res, 405, { ok: false, error: 'Use POST' });
  const body = await readBody(req);
  const code = str(body.code);
  const phone = onlyDigits(str(body.phone));
  const store = getStore();
  const data = await store.load();
  const admin = verifyAdmin(data.settings, code);
  if (!admin.ok) {
    await store.save(data);
    return unauthorized(res, 'Código de administrador inválido.');
  }
  if (phone.length < 10) return badRequest(res, 'Informe um WhatsApp válido.');
  await store.unblockClientPhone(phone);
  return json(res, 200, { ok: true });
}
