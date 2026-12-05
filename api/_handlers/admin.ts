import { getStore, hashCode } from '../_lib/store.js';
import { randomBytes } from 'node:crypto';
import {
  badRequest,
  json,
  readBody,
  str,
  verifyAdmin,
} from '../_lib/http.js';
import type { ApiRequest, ApiResponse } from '../_lib/http.js';

/**
 * POST /api/admin { action: 'status' } → { isSet }
 * POST /api/admin { action: 'set-code', code } → define o código do admin
 *   na PRIMEIRA vez (mín. 6 caracteres, guardado só como hash).
 *   Falha se já existir um código.
 * POST /api/admin { action: 'verify', code } → { ok, lockedUntil? }
 *   Verificação com throttle: 8 falhas em 15 min → bloqueio de 10 min.
 */
export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'POST') return json(res, 405, { ok: false, error: 'Use POST' });
  const body = await readBody(req);
  const action = str(body.action);
  const store = getStore();
  const data = await store.load();

  if (action === 'status') {
    return json(res, 200, { ok: true, isSet: Boolean(data.settings.adminCodeHash) });
  }

  if (action === 'set-code') {
    if (data.settings.adminCodeHash) {
      return badRequest(res, 'O código do administrador já foi definido.');
    }
    const code = str(body.code);
    if (code.length < 6) {
      return badRequest(res, 'O código precisa ter ao menos 6 caracteres.');
    }
    const salt = randomBytes(16).toString('hex');
    data.settings.adminCodeHash = hashCode(code, salt);
    data.settings.adminCodeSalt = salt;
    await store.save(data);
    return json(res, 200, { ok: true });
  }

  if (action === 'verify') {
    const code = str(body.code);
    const result = verifyAdmin(data.settings, code);
    await store.save(data);
    if (!result.ok && result.lockedUntil) {
      return json(res, 429, { ok: false, error: 'Muitas tentativas. Tente novamente em 10 minutos.' });
    }
    return json(res, 200, { ok: result.ok });
  }

  return badRequest(res, 'Ação inválida.');
}
