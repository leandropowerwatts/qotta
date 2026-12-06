import { getStore } from '../_lib/store.js';
import { json, readBody, str, unauthorized, verifyAdmin } from '../_lib/http.js';
import type { ApiRequest, ApiResponse } from '../_lib/http.js';

/**
 * POST /api/admin-remove-client { code, clientId, block } — admin
 * remove um cliente: apaga o cadastro e os pedidos dele (e os
 * orçamentos desses pedidos). Com block: true (padrão), o telefone
 * vai para a lista de bloqueados e não pode entrar de novo. Com
 * block: false ("só excluir"), o número NÃO é bloqueado e pode se
 * cadastrar novamente depois (ex.: cadastro de teste).
 */
export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'POST') return json(res, 405, { ok: false, error: 'Use POST' });
  const body = await readBody(req);
  const code = str(body.code);
  const clientId = str(body.clientId);
  // Sem o campo, mantém o comportamento antigo (bloquear).
  const block = body.block === undefined ? true : body.block === true;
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
  // bloqueio do telefone só quando block: true): save() nunca apaga
  // linhas.
  const removed = await store.removeClient(clientId, block);
  return json(res, 200, { ok: true, phone: removed?.phone, blocked: block });
}
