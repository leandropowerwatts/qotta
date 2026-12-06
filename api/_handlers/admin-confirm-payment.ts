import { getStore, paidUntilForPlan, paymentDueStatus, supplierPlan } from '../_lib/store.js';
import { json, readBody, str, unauthorized, verifyAdmin } from '../_lib/http.js';
import type { ApiRequest, ApiResponse } from '../_lib/http.js';

/**
 * POST /api/admin-confirm-payment { code, supplierId } — admin confirma
 * o pagamento mensal de um fornecedor de plano pago. Renova pelo
 * período configurado (paidUntil = hoje + período, padrão 1 mês) e
 * registra a data da confirmação. E APAGA o comprovante: a foto do
 * comprovante (base64) é removida da linha do fornecedor no banco e o
 * status do pagamento vira 'pago' — o comprovante não fica armazenado
 * no Admin depois da confirmação. No próximo ciclo o fornecedor envia
 * um comprovante novo, que aparece no Admin até ser confirmado.
 * Só vale para fornecedor ATIVO de plano pago (Básico ou Completo);
 * plano gratuito não tem mensalidade.
 * Sem downgrade automático: quando atrasa, o admin muda o plano para
 * Gratuito pelo controle de plano (admin-set-plan), se quiser.
 */
export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'POST') return json(res, 405, { ok: false, error: 'Use POST' });
  const body = await readBody(req);
  const code = str(body.code);
  const supplierId = str(body.supplierId);
  const store = getStore();
  const data = await store.load();
  const admin = verifyAdmin(data.settings, code);
  if (!admin.ok) {
    await store.save(data);
    return unauthorized(res, 'Código de administrador inválido.');
  }
  const supplier = data.suppliers.find((s) => s.id === supplierId);
  if (!supplier) return json(res, 404, { ok: false, error: 'Fornecedor não encontrado.' });
  if (supplier.status !== 'ativo') {
    return json(res, 400, { ok: false, error: 'Só é possível confirmar o pagamento de um fornecedor ativo.' });
  }
  if (supplierPlan(supplier) === 'free') {
    return json(res, 400, { ok: false, error: 'Plano gratuito não tem mensalidade para confirmar.' });
  }
  const now = new Date();
  supplier.paidUntil = paidUntilForPlan(supplierPlan(supplier), data.settings.planSettings, now);
  supplier.lastPaymentConfirmedAt = now.toISOString();
  // O comprovante não fica armazenado: ao confirmar o pagamento, a
  // foto (base64) é removida da linha do fornecedor e o status vira
  // 'pago'. O upsert do Postgres grava receipt_photo = NULL, então o
  // dado some de fato do banco, não é só escondido no front. No
  // próximo ciclo o fornecedor envia um comprovante novo.
  supplier.receiptPhoto = undefined;
  supplier.paymentStatus = 'pago';
  await store.save(data);
  const status = paymentDueStatus(supplier, now);
  return json(res, 200, {
    ok: true,
    supplier: {
      id: supplier.id,
      name: supplier.name,
      status: supplier.status,
      plan: supplier.plan,
      paidUntil: supplier.paidUntil,
      lastPaymentConfirmedAt: supplier.lastPaymentConfirmedAt,
      paymentStatus: status.status,
    },
  });
}
