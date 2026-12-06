import { getStore } from '../_lib/store.js';
import { json, readBody, str, unauthorized, verifyAdmin } from '../_lib/http.js';
import type { ApiRequest, ApiResponse } from '../_lib/http.js';

/**
 * POST /api/admin-remove-client { code, clientId } — admin remove um
 * cliente: apaga o cadastro, os pedidos dele (e os orçamentos desses
 * pedidos) e bloqueia o telefone — sem o bloqueio, o `client-enter`
 * criaria o cadastro de novo com o mesmo número.
 */
export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'POST') return json(res, 405, { ok: false, error: 'Use POST' });
  const body = await readBody(req);
  const code = str(body.code);
  const clientId = str(body.clientId);
  const store = getStore();
  const data = await store.load();
  const admin = verifyAdmin(data.settings, code);
  if (!admin.ok) {
    await store.save(data);
    return unauthorized(res, 'Código de administrador inválido.');
  }
  if (!data.clients.some((c) => c.id === clientId)) {
    return json(res, 404, { ok: false, error: 'Cliente não encontrado.' });
  }
  // Remoção explícita por id (cadastro + pedidos + orçamentos +
  // bloqueio do telefone): save() nunca apaga linhas.
  const removed = await store.removeClient(clientId);
  return json(res, 200, { ok: true, phone: removed?.phone });
}
