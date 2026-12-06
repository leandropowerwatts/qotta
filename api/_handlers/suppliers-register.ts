import { categoryVisible, getStore, newAccessCode, onlyDigits, uid } from '../_lib/store.js';
import { badRequest, json, readBody, str } from '../_lib/http.js';
import type { ApiRequest, ApiResponse } from '../_lib/http.js';
import type { PaymentStatus, Scope, SupplierPlan } from '../_lib/store.js';

/**
 * POST /api/suppliers/register { name, whatsapp, categoryId, city, state, plan? }
 *  → cadastro salvo como PENDENTE, com escopo restrito a cidade/estado
 *  (scope='cidade' quando há cidade, senão 'estado').
 *  O fornecedor ESCOLHE o plano no cadastro (padrão 'free'). Plano pago
 *  começa com pagamento 'aguardando' — o fornecedor paga via Pix e
 *  envia o comprovante; o plano gratuito não precisa de pagamento.
 *  Devolve id + accessCode provisório (só vale depois da aprovação).
 */
export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'POST') return json(res, 405, { ok: false, error: 'Use POST' });
  const body = await readBody(req);
  const name = str(body.name);
  const whatsapp = onlyDigits(str(body.whatsapp));
  const categoryId = str(body.categoryId);
  const city = str(body.city);
  const state = str(body.state).toUpperCase();
  const rawPlan = str(body.plan);
  const plan: SupplierPlan = rawPlan === 'basic' || rawPlan === 'complete' ? rawPlan : 'free';
  if (!name) return badRequest(res, 'Informe o nome da empresa.');
  if (whatsapp.length < 10) return badRequest(res, 'Informe um WhatsApp válido.');
  if (!categoryId) return badRequest(res, 'Escolha uma categoria.');
  if (!city) return badRequest(res, 'Informe a cidade.');
  if (!state) return badRequest(res, 'Informe o estado.');

  const store = getStore();
  const data = await store.load();
  const category = data.categories.find((c) => c.id === categoryId);
  if (!category) {
    return badRequest(res, 'Categoria não encontrada.');
  }
  if (!categoryVisible(category)) {
    return badRequest(res, 'Essa categoria não está disponível para novos cadastros no momento.');
  }
  if (data.suppliers.some((s) => onlyDigits(s.whatsapp) === whatsapp && whatsapp)) {
    return badRequest(res, 'Este WhatsApp já está cadastrado.');
  }
  const scope: Scope = city ? 'cidade' : 'estado';
  const paymentStatus: PaymentStatus = plan === 'free' ? 'nao-aplicavel' : 'aguardando';
  const supplier = {
    id: uid(),
    name,
    whatsapp,
    categoryId,
    city,
    state,
    scope,
    status: 'pendente' as const,
    plan,
    paymentStatus,
    accessCode: newAccessCode(),
    createdAt: new Date().toISOString(),
  };
  // Criação atômica: dois cadastros simultâneos do mesmo WhatsApp
  // criam um único fornecedor. Um telefone que já é cliente NÃO
  // impede o cadastro como fornecedor (a checagem é só entre
  // fornecedores). Se já existir, NÃO devolve o código de acesso
  // alheio — só a mensagem de duplicado.
  const { supplier: saved, created } = await store.createSupplierIfMissing(supplier);
  if (!created) return badRequest(res, 'Este WhatsApp já está cadastrado.');
  return json(res, 200, {
    ok: true,
    supplier: { id: saved.id, name: saved.name, status: saved.status, plan: saved.plan, paymentStatus: saved.paymentStatus },
    accessCode: saved.accessCode,
  });
}
