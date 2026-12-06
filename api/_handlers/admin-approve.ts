import { getStore, newAccessCode, paidUntilForPlan } from '../_lib/store.js';
import { json, readBody, str, unauthorized, verifyAdmin } from '../_lib/http.js';
import type { ApiRequest, ApiResponse } from '../_lib/http.js';
import type { SupplierPlan } from '../_lib/store.js';

function approveMessage(supplierName: string, code: string, plan: SupplierPlan): string {
  const planLine =
    plan === 'complete'
      ? 'Seu plano é o COMPLETO: você vê e responde orçamentos da sua cidade, do seu estado e do Brasil inteiro, e vê o WhatsApp do cliente para enviar o orçamento direto no WhatsApp dele. 🎉'
      : plan === 'basic'
        ? 'Seu plano é o BÁSICO: você vê e responde orçamentos da sua cidade e do seu estado, e vê o WhatsApp do cliente para enviar o orçamento direto no WhatsApp dele. 🎉'
        : 'Seu plano é o GRATUITO: você vê e responde orçamentos só da sua cidade, dentro do app. O WhatsApp do cliente só aparece nos planos pagos.';
  return (
    `Olá! Aqui é da Qotta — Orçamento Digital. 🎉\n\n` +
    `Boa notícia: o cadastro da ${supplierName} foi APROVADO! ✅\n\n` +
    `${planLine}\n\n` +
    `Seu código de acesso é: ${code}\n\n` +
    `Para entrar na área do fornecedor, abra o app Qotta, toque em "Fornecedor" e digite esse código. ` +
    `Lá você recebe os pedidos de orçamento dos clientes e responde com preço, prazo e forma de pagamento.\n\n` +
    `Guarde esse código com cuidado — ele é a sua chave de acesso.`
  );
}

/**
 * POST /api/admin/approve { code, supplierId, plan? } — admin aprova um cadastro.
 * Ativa o fornecedor, define o plano ('free' | 'basic' | 'complete') e
 * GERA um novo código de acesso XXXX-XXXX-XXXX. Quando o admin não
 * escolhe outro plano, vale o plano que o fornecedor ESCOLHEU no
 * cadastro. Devolve o código e a mensagem de aprovação pronta para o
 * WhatsApp; o front abre o wa.me do fornecedor com a mensagem já escrita.
 */
export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'POST') return json(res, 405, { ok: false, error: 'Use POST' });
  const body = await readBody(req);
  const code = str(body.code);
  const supplierId = str(body.supplierId);
  const rawPlan = str(body.plan);
  const store = getStore();
  const data = await store.load();
  const admin = verifyAdmin(data.settings, code);
  if (!admin.ok) {
    await store.save(data);
    return unauthorized(res, 'Código de administrador inválido.');
  }
  const supplier = data.suppliers.find((s) => s.id === supplierId);
  if (!supplier) return json(res, 404, { ok: false, error: 'Fornecedor não encontrado.' });
  // Plano: o escolhido pelo admin na aprovação, ou o que o fornecedor
  // escolheu no cadastro (padrão 'free' quando não há nenhum).
  const plan: SupplierPlan =
    rawPlan === 'basic' || rawPlan === 'complete' || rawPlan === 'free'
      ? rawPlan
      : supplier.plan === 'basic' || supplier.plan === 'complete'
        ? supplier.plan
        : 'free';
  supplier.status = 'ativo';
  supplier.plan = plan;
  supplier.accessCode = newAccessCode();
  // Controle mensal: plano pago começa a valer na aprovação
  // (aprovação + período configurado, padrão 1 mês). Plano gratuito
  // não tem mensalidade.
  const now = new Date();
  if (plan === 'free') {
    supplier.paidUntil = undefined;
    supplier.lastPaymentConfirmedAt = undefined;
  } else {
    supplier.paidUntil = paidUntilForPlan(plan, data.settings.planSettings, now);
    supplier.lastPaymentConfirmedAt = now.toISOString();
  }
  await store.save(data);
  return json(res, 200, {
    ok: true,
    supplier: { id: supplier.id, name: supplier.name, status: supplier.status, plan: supplier.plan, paidUntil: supplier.paidUntil },
    accessCode: supplier.accessCode,
    message: approveMessage(supplier.name, supplier.accessCode, plan),
  });
}
