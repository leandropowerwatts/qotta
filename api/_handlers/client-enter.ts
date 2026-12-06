import { getStore, onlyDigits, uid } from '../_lib/store.js';
import { badRequest, json, readBody, str } from '../_lib/http.js';
import type { ApiRequest, ApiResponse } from '../_lib/http.js';

/**
 * POST /api/client-enter { phone, name? } — login do cliente por telefone.
 *  - Cliente já cadastrado → devolve { client, isNew: false }.
 *  - Telefone novo com nome → cria o cliente e devolve { client, isNew: true }.
 *  - Telefone novo sem nome → devolve { needsName: true } (o app pede o nome).
 */
export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'POST') return json(res, 405, { ok: false, error: 'Use POST' });
  const body = await readBody(req);
  const phone = onlyDigits(str(body.phone));
  const name = str(body.name);
  if (phone.length < 10) return badRequest(res, 'Informe um WhatsApp válido.');

  const store = getStore();
  const data = await store.load();
  // Número bloqueado pelo admin (cliente removido): recusa a entrada
  // sem criar cadastro novo — a mensagem é amigável e não diz o motivo.
  if ((data.settings.blockedClientPhones || []).includes(phone)) {
    return json(res, 403, { ok: false, error: 'Este número não pode acessar o aplicativo. Fale com o administrador.' });
  }
  const existing = data.clients.find((c) => c.phone === phone);
  if (existing) {
    return json(res, 200, { ok: true, client: existing, isNew: false });
  }
  if (!name) return json(res, 200, { ok: true, needsName: true });
  const client = { id: uid(), name, phone, createdAt: new Date().toISOString() };
  // Criação atômica (SELECT + INSERT sob lock): dois cadastros
  // simultâneos do mesmo telefone criam uma única linha — e o
  // telefone de um fornecedor NÃO impede o cadastro como cliente.
  const { client: saved, created } = await store.createClientIfMissing(client);
  return json(res, 200, { ok: true, client: saved, isNew: created });
}
