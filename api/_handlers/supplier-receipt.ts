import { getStore } from '../_lib/store.js';
import { badRequest, json, readBody, str, validPhoto } from '../_lib/http.js';
import type { ApiRequest, ApiResponse } from '../_lib/http.js';

/**
 * POST /api/supplier-receipt { supplierId, accessCode, photo } —
 * fornecedor de plano pago anexa a foto do comprovante do Pix.
 * O fornecedor se autentica com o próprio código de acesso (vale para
 * cadastro pendente e para fornecedor ativo que queira reenviar).
 * O comprovante fica salvo junto ao cadastro e aparece no Admin;
 * o status do pagamento vira 'comprovante-enviado'.
 */
export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'POST') return json(res, 405, { ok: false, error: 'Use POST' });
  const body = await readBody(req);
  const supplierId = str(body.supplierId);
  const accessCode = str(body.accessCode).toUpperCase();
  const photo = validPhoto(body.photo);
  if (!supplierId) return badRequest(res, 'Informe o fornecedor.');
  if (!photo) return badRequest(res, 'Envie a foto do comprovante.');
  const store = getStore();
  const data = await store.load();
  const supplier = data.suppliers.find((s) => s.id === supplierId);
  if (!supplier || supplier.accessCode !== accessCode) {
    return json(res, 401, { ok: false, error: 'Código de acesso inválido.' });
  }
  if ((supplier.plan || 'free') === 'free') {
    return badRequest(res, 'O plano gratuito não precisa de comprovante.');
  }
  supplier.receiptPhoto = photo;
  supplier.paymentStatus = 'comprovante-enviado';
  await store.save(data);
  return json(res, 200, { ok: true, paymentStatus: supplier.paymentStatus });
}
