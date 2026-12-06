import { categoryVisible, getStore, onlyDigits, uid } from '../_lib/store.js';
import { badRequest, json, readBody, str, validPhoto } from '../_lib/http.js';
import type { ApiRequest, ApiResponse } from '../_lib/http.js';
import type { Scope } from '../_lib/store.js';

/**
 * POST /api/requests — cliente cria um pedido de orçamento.
 * Corpo: { clientId?, clientName, clientWhatsapp, categoryId,
 *   scope: 'brasil'|'estado'|'cidade', state?, city?, description, photo? }
 * WhatsApp é obrigatório; categoria precisa existir; sem potência/tensão.
 * O pedido vai para os fornecedores da categoria (primeiro os da região).
 */
export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'POST') return json(res, 405, { ok: false, error: 'Use POST' });
  const body = await readBody(req);
  const clientName = str(body.clientName);
  const clientWhatsapp = onlyDigits(str(body.clientWhatsapp));
  const categoryId = str(body.categoryId);
  const scope = (['brasil', 'estado', 'cidade'].includes(str(body.scope)) ? str(body.scope) : 'brasil') as Scope;
  const state = str(body.state);
  const city = str(body.city);
  const description = str(body.description);
  const photo = validPhoto(body.photo);

  if (!clientName) return badRequest(res, 'Informe seu nome.');
  if (clientWhatsapp.length < 10) return badRequest(res, 'Informe um WhatsApp válido.');
  if (!categoryId) return badRequest(res, 'Escolha uma categoria.');
  if (!description) return badRequest(res, 'Descreva o que você precisa.');
  if (scope !== 'brasil' && !state) return badRequest(res, 'Informe seu estado.');
  if (scope === 'cidade' && !city) return badRequest(res, 'Informe sua cidade.');
  if (body.photo && !photo) return badRequest(res, 'Foto muito grande (máx. ~2 MB).');

  const store = getStore();
  const data = await store.load();
  if (!data.seeded) await store.seed();
  const fresh = await store.load();
  // Número bloqueado pelo admin: recusa sem recriar o cadastro —
  // sem isso, um cliente removido com a sessão ainda aberta no
  // celular voltaria a existir no primeiro pedido que fizesse.
  if ((fresh.settings.blockedClientPhones || []).includes(clientWhatsapp)) {
    return json(res, 403, { ok: false, error: 'Este número não pode acessar o aplicativo. Fale com o administrador.' });
  }
  const category = fresh.categories.find((c) => c.id === categoryId);
  if (!category) return badRequest(res, 'Categoria não encontrada.');
  if (!categoryVisible(category)) {
    return badRequest(res, 'Essa categoria não está disponível no momento.');
  }

  let clientId = str(body.clientId);
  let client = fresh.clients.find((c) => c.id === clientId)
    || fresh.clients.find((c) => c.phone === clientWhatsapp);
  if (!client) {
    client = { id: uid(), name: clientName, phone: clientWhatsapp, createdAt: new Date().toISOString() };
    fresh.clients.push(client);
  }
  clientId = client.id;

  const request = {
    id: uid(),
    clientId,
    clientName,
    clientWhatsapp,
    categoryId,
    scope,
    state: state || undefined,
    city: city || undefined,
    description,
    photo,
    createdAt: new Date().toISOString(),
  };
  fresh.requests.unshift(request);
  await store.save(fresh);
  // Quantos fornecedores ativos existem nessa categoria — o cliente
  // precisa saber quando não há ninguém para responder o pedido.
  const activeSuppliers = fresh.suppliers.filter(
    (s) => s.categoryId === categoryId && s.status === 'ativo',
  ).length;
  return json(res, 200, { ok: true, id: request.id, request, activeSuppliers });
}
