import { getStore, paidUntilForPlan, paymentDueStatus } from '../_lib/store.js';
import { json, readBody, str, unauthorized, verifyAdmin } from '../_lib/http.js';
import type { ApiRequest, ApiResponse } from '../_lib/http.js';
import type { SupplierPlan } from '../_lib/store.js';

/**
 * POST /api/admin-set-plan { code, supplierId, plan } — admin altera o
 * plano de um fornecedor ('free' | 'basic' | 'complete'). Vale para
 * fornecedores ativos (e também pendentes/recusados, sem mudar o status).
 * Gratuito: só vê pedidos da própria cidade e não vê o WhatsApp do
 * cliente. Básico: cidade + estado, com WhatsApp. Completo: cidade,
 * estado e Brasil inteiro, com WhatsApp.
 * Controle mensal: trocar para um plano pago sem validade (ou com a
 * validade vencida) inicia um período novo (hoje + período
 * configurado, padrão 1 mês); trocar de um plano pago para outro
 * mantém a validade; trocar para Gratuito limpa a validade (sem
 * mensalidade). Não há downgrade automático por atraso — o admin
 * muda o plano aqui quando quiser.
 */
export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'POST') return json(res, 405, { ok: false, error: 'Use POST' });
  const body = await readBody(req);
  const code = str(body.code);
  const supplierId = str(body.supplierId);
  const rawPlan = str(body.plan);
  if (rawPlan !== 'free' && rawPlan !== 'basic' && rawPlan !== 'complete') {
    return json(res, 400, { ok: false, error: 'Plano inválido. Use "free", "basic" ou "complete".' });
  }
  const plan: SupplierPlan = rawPlan;
  const store = getStore();
  const data = await store.load();
  const admin = verifyAdmin(data.settings, code);
  if (!admin.ok) {
    await store.save(data);
    return unauthorized(res, 'Código de administrador inválido.');
  }
  const supplier = data.suppliers.find((s) => s.id === supplierId);
  if (!supplier) return json(res, 404, { ok: false, error: 'Fornecedor não encontrado.' });
  const now = new Date();
  if (plan === 'free') {
    supplier.paidUntil = undefined;
    supplier.lastPaymentConfirmedAt = undefined;
  } else if (paymentDueStatus(supplier, now).status !== 'ok') {
    // Virou plano pago sem validade em dia: começa um período novo.
    supplier.paidUntil = paidUntilForPlan(plan, data.settings.planSettings, now);
    supplier.lastPaymentConfirmedAt = now.toISOString();
  }
  supplier.plan = plan;
  await store.save(data);
  return json(res, 200, {
    ok: true,
    supplier: { id: supplier.id, name: supplier.name, status: supplier.status, plan: supplier.plan, paidUntil: supplier.paidUntil },
  });
}
