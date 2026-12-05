import { getStore, onlyDigits, uid } from '../_lib/store.js';
import {
  badRequest, json, notFound, readBody, str, validPhoto,
} from '../_lib/http.js';
import type { ApiRequest, ApiResponse } from '../_lib/http.js';

/**
 * POST /api/quotes — fornecedor ATIVO envia (ou atualiza) um orçamento.
 * Corpo: { supplierId, requestId, priceCents, leadTimeDays, payment,
 *   message?, photo? }
 * O orçamento é carimbado com o nome/WhatsApp do fornecedor.
 * Enviar de novo para o mesmo pedido ATUALIZA o orçamento anterior.
 */
export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'POST') return json(res, 405, { ok: false, error: 'Use POST' });
  const body = await readBody(req);
  const supplierId = str(body.supplierId);
  const requestId = str(body.requestId);
  const priceCents = Number(body.priceCents);
  const leadTimeDays = Number(body.leadTimeDays);
  const payment = str(body.payment);
  const message = str(body.message);
  const photo = validPhoto(body.photo);

  if (!supplierId || !requestId) return badRequest(res, 'Fornecedor e pedido são obrigatórios.');
  if (!Number.isFinite(priceCents) || priceCents <= 0) {
    return badRequest(res, 'Informe um preço válido.');
  }
  if (!Number.isFinite(leadTimeDays) || leadTimeDays < 0) {
    return badRequest(res, 'Informe o prazo em dias.');
  }
  if (!payment) return badRequest(res, 'Informe a forma de pagamento.');
  if (body.photo && !photo) return badRequest(res, 'Foto muito grande (máx. ~2 MB).');

  const store = getStore();
  const data = await store.load();
  const supplier = data.suppliers.find((s) => s.id === supplierId);
  if (!supplier) return notFound(res);
  if (supplier.status !== 'ativo') {
    return json(res, 403, { ok: false, error: 'Fornecedor ainda não aprovado.' });
  }
  const request = data.requests.find((r) => r.id === requestId);
  if (!request) return notFound(res);
  if (request.categoryId !== supplier.categoryId) {
    return badRequest(res, 'Este pedido é de outra categoria.');
  }

  const existing = data.quotes.find(
    (q) => q.requestId === requestId && q.supplierId === supplier.id,
  );
  if (existing) {
    existing.priceCents = Math.round(priceCents);
    existing.leadTimeDays = Math.round(leadTimeDays);
    existing.payment = payment;
    existing.message = message || undefined;
    existing.photo = photo;
    existing.supplierCity = supplier.city;
    existing.supplierState = supplier.state;
    existing.createdAt = new Date().toISOString();
  } else {
    data.quotes.push({
      id: uid(),
      requestId,
      supplierId: supplier.id,
      supplierName: supplier.name,
      supplierWhatsapp: onlyDigits(supplier.whatsapp),
      supplierCity: supplier.city,
      supplierState: supplier.state,
      priceCents: Math.round(priceCents),
      leadTimeDays: Math.round(leadTimeDays),
      payment,
      message: message || undefined,
      photo,
      createdAt: new Date().toISOString(),
    });
  }
  await store.save(data);
  return json(res, 200, { ok: true });
}
