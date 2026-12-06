/** Cliente HTTP do app — todas as chamadas passam por aqui. */

export type Scope = 'brasil' | 'estado' | 'cidade';
export type CategoryIcon = 'zap' | 'car' | 'wrench' | 'shirt' | 'home' | 'box';

export interface Category {
  id: string;
  name: string;
  icon: CategoryIcon;
  /** Visível para cliente e cadastro de fornecedor. Ausente = visível.
   *  O Admin vê todas e pode mostrar/esconder cada uma. */
  visible?: boolean;
  createdAt: string;
  /** Quantos fornecedores ativos há nessa categoria (0 = ninguém para responder ainda). */
  activeSuppliers?: number;
}

export interface Client {
  id: string;
  name: string;
  phone: string;
  createdAt: string;
  /** Quantos pedidos o cliente já fez (só o Admin recebe). */
  requestsCount?: number;
}

export interface Supplier {
  id: string;
  name: string;
  whatsapp: string;
  categoryId: string;
  city: string;
  state: string;
  scope: Scope;
  status: 'pendente' | 'ativo' | 'recusado';
  /** Plano do fornecedor: 'free' (Gratuito), 'basic' (Básico) ou
   *  'complete' (Completo). Ausente = gratuito. Só Básico e Completo
   *  veem o WhatsApp do cliente. */
  plan?: 'free' | 'basic' | 'complete';
  /** Comprovante de pagamento do plano (foto) — só planos pagos. */
  receiptPhoto?: string;
  /** Status do pagamento do plano escolhido no cadastro. */
  paymentStatus?: 'nao-aplicavel' | 'aguardando' | 'comprovante-enviado' | 'pago';
  /** Controle mensal (só planos pagos): data ISO até quando o
   *  pagamento vale (aprovação + 30 dias; o admin renova confirmando
   *  o pagamento). Ausente em plano pago = sem validade registrada. */
  paidUntil?: string;
  /** Data ISO da última confirmação manual de pagamento no Admin. */
  lastPaymentConfirmedAt?: string;
  accessCode?: string;
  createdAt: string;
}

/** Configurações dos planos, definidas pelo administrador. */
export interface PlanSettings {
  basicPriceCents: number;
  completePriceCents: number;
  pixKey: string;
  adminWhatsapp: string;
  /** Período de cobrança em meses (1–12; padrão 1 = mensal). */
  basicPeriodMonths: number;
  completePeriodMonths: number;
}

export interface Quote {
  id: string;
  requestId: string;
  supplierId: string;
  supplierName: string;
  supplierWhatsapp: string;
  /** Cidade/estado do fornecedor (mostrados ao cliente junto ao orçamento). */
  supplierCity?: string;
  supplierState?: string;
  /** true quando o cliente excluiu o orçamento da própria lista. */
  hiddenFromClient?: boolean;
  priceCents: number;
  leadTimeDays: number;
  payment: string;
  message?: string;
  photo?: string;
  createdAt: string;
  inScope?: boolean;
}

export interface QuoteRequest {
  id: string;
  clientId: string;
  clientName: string;
  clientWhatsapp: string;
  categoryId: string;
  categoryName?: string;
  scope: Scope;
  state?: string;
  city?: string;
  description: string;
  photo?: string;
  createdAt: string;
  quotes?: Quote[];
  myQuote?: Quote;
  quotesCount?: number;
  inScope?: boolean;
  /** true quando o fornecedor pode ver o WhatsApp do cliente e chamar
   *  direto (plano pago). No plano gratuito o cliente aparece sem o
   *  número e sem o botão de WhatsApp. */
  canContactWhatsApp?: boolean;
}

export const CATEGORY_ICONS: Record<CategoryIcon, string> = {
  zap: '⚡',
  car: '🏍️',
  wrench: '🔧',
  shirt: '👕',
  home: '🏠',
  box: '📦',
};

async function call<T>(path: string, opts: RequestInit = {}): Promise<T> {
  const res = await fetch(path, {
    ...opts,
    headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
  });
  // Se o servidor devolver HTML (ex.: a página do app) em vez de JSON,
  // a API não respondeu — trate como erro em vez de entregar um objeto
  // vazio que derrubaria a tela depois.
  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    throw new Error(`O servidor não respondeu como esperado (HTTP ${res.status}). Verifique a conexão e tente de novo.`);
  }
  const data = (await res.json().catch(() => ({}))) as T & { ok?: boolean; error?: string };
  if (!res.ok || data.ok === false) {
    throw new Error(data.error || `Erro ${res.status}`);
  }
  return data;
}

export const api = {
  seed: () => call<{ ok: boolean; created: boolean }>('/api/seed', { method: 'POST', body: '{}' }),

  listCategories: () =>
    call<{ ok: boolean; categories: Category[] }>('/api/categories'),

  createCategory: (code: string, name: string, icon: CategoryIcon) =>
    call<{ ok: boolean; category: Category }>('/api/categories', {
      method: 'POST',
      body: JSON.stringify({ action: 'create', code, name, icon }),
    }),
  updateCategory: (code: string, id: string, name: string, icon: CategoryIcon) =>
    call<{ ok: boolean; category: Category }>('/api/categories', {
      method: 'POST',
      body: JSON.stringify({ action: 'update', code, id, name, icon }),
    }),
  deleteCategory: (code: string, id: string) =>
    call<{ ok: boolean }>('/api/categories', {
      method: 'POST',
      body: JSON.stringify({ action: 'delete', code, id }),
    }),
  setCategoryVisibility: (code: string, id: string, visible: boolean) =>
    call<{ ok: boolean; category: Category }>('/api/categories', {
      method: 'POST',
      body: JSON.stringify({ action: 'set-visibility', code, id, visible }),
    }),

  clientEnter: (phone: string, name?: string) =>
    call<{ ok: boolean; client?: Client; isNew?: boolean; needsName?: boolean }>(
      '/api/client-enter',
      { method: 'POST', body: JSON.stringify({ phone, name }) },
    ),

  myRequests: (phone: string) =>
    call<{ ok: boolean; requests: QuoteRequest[] }>(
      `/api/my-requests?phone=${encodeURIComponent(phone)}`,
    ),

  createRequest: (body: {
    clientId?: string;
    clientName: string;
    clientWhatsapp: string;
    categoryId: string;
    scope: Scope;
    state?: string;
    city?: string;
    description: string;
    photo?: string;
  }) =>
    call<{ ok: boolean; id: string; request: QuoteRequest; activeSuppliers?: number }>('/api/requests', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  registerSupplier: (body: {
    name: string;
    whatsapp: string;
    categoryId: string;
    city: string;
    state: string;
    plan?: 'free' | 'basic' | 'complete';
  }) =>
    call<{ ok: boolean; supplier: { id: string; name: string; status: string; plan?: 'free' | 'basic' | 'complete'; paymentStatus?: string }; accessCode: string }>(
      '/api/suppliers-register',
      { method: 'POST', body: JSON.stringify(body) },
    ),

  /** Configurações públicas dos planos (valores e Pix). */
  getPlanSettings: () =>
    call<{ ok: boolean; settings: PlanSettings }>('/api/plan-settings'),

  /** Fornecedor de plano pago anexa a foto do comprovante do Pix. */
  uploadReceipt: (supplierId: string, accessCode: string, photo: string) =>
    call<{ ok: boolean; paymentStatus?: string }>('/api/supplier-receipt', {
      method: 'POST',
      body: JSON.stringify({ supplierId, accessCode, photo }),
    }),

  supplierEnter: (code: string) =>
    call<{ ok: boolean; supplier: Supplier }>('/api/supplier-enter', {
      method: 'POST',
      body: JSON.stringify({ code }),
    }),

  supplierFeed: (supplierId: string) =>
    call<{ ok: boolean; supplier: { id: string; name: string; status: string; plan?: 'free' | 'basic' | 'complete'; canContactWhatsApp?: boolean; paidUntil?: string }; requests: QuoteRequest[] }>(
      `/api/supplier-feed?supplierId=${encodeURIComponent(supplierId)}`,
    ),

  sendQuote: (body: {
    supplierId: string;
    requestId: string;
    priceCents: number;
    leadTimeDays: number;
    payment: string;
    message?: string;
    photo?: string;
  }) =>
    call<{ ok: boolean }>('/api/quotes', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  /** Fornecedor dispensa um pedido do próprio feed (só some para ele). */
  dismissRequest: (supplierId: string, requestId: string) =>
    call<{ ok: boolean }>('/api/dismiss-request', {
      method: 'POST',
      body: JSON.stringify({ supplierId, requestId }),
    }),

  /** Cliente exclui um orçamento recebido da própria lista. */
  deleteQuote: (phone: string, quoteId: string) =>
    call<{ ok: boolean }>('/api/delete-quote', {
      method: 'POST',
      body: JSON.stringify({ phone, quoteId }),
    }),

  /** Cliente exclui um pedido sem resposta (remove por completo). */
  deleteRequest: (phone: string, requestId: string) =>
    call<{ ok: boolean }>('/api/delete-request', {
      method: 'POST',
      body: JSON.stringify({ phone, requestId }),
    }),

  adminStatus: () =>
    call<{ ok: boolean; isSet: boolean }>('/api/admin', {
      method: 'POST',
      body: JSON.stringify({ action: 'status' }),
    }),
  adminSetCode: (code: string) =>
    call<{ ok: boolean }>('/api/admin', {
      method: 'POST',
      body: JSON.stringify({ action: 'set-code', code }),
    }),
  adminVerify: (code: string) =>
    call<{ ok: boolean }>('/api/admin', {
      method: 'POST',
      body: JSON.stringify({ action: 'verify', code }),
    }),

  adminData: (code: string) =>
    call<{ ok: boolean; suppliers: Supplier[]; categories: Category[]; planSettings?: PlanSettings; clients?: (Client & { requestsCount: number })[]; blockedClientPhones?: string[] }>(
      `/api/admin-data?code=${encodeURIComponent(code)}`,
    ),
  /** Admin salva as configurações dos planos (valores, Pix, WhatsApp). */
  savePlanSettings: (code: string, settings: PlanSettings) =>
    call<{ ok: boolean; settings: PlanSettings }>('/api/plan-settings', {
      method: 'POST',
      body: JSON.stringify({ code, ...settings }),
    }),
  adminApprove: (code: string, supplierId: string, plan?: 'free' | 'basic' | 'complete') =>
    call<{ ok: boolean; accessCode: string; message: string }>('/api/admin-approve', {
      method: 'POST',
      body: JSON.stringify({ code, supplierId, plan: plan || 'free' }),
    }),
  /** Admin altera o plano de um fornecedor (gratuito, básico ou completo). */
  adminSetPlan: (code: string, supplierId: string, plan: 'free' | 'basic' | 'complete') =>
    call<{ ok: boolean; supplier: { id: string; name: string; status: string; plan: 'free' | 'basic' | 'complete' } }>('/api/admin-set-plan', {
      method: 'POST',
      body: JSON.stringify({ code, supplierId, plan }),
    }),
  /** Admin confirma o pagamento mensal de um fornecedor pago
   *  (renova por mais 30 dias a partir de hoje). */
  adminConfirmPayment: (code: string, supplierId: string) =>
    call<{ ok: boolean; supplier: { id: string; name: string; status: string; plan: 'free' | 'basic' | 'complete'; paidUntil?: string; lastPaymentConfirmedAt?: string; paymentStatus?: string } }>('/api/admin-confirm-payment', {
      method: 'POST',
      body: JSON.stringify({ code, supplierId }),
    }),
  adminReject: (code: string, supplierId: string) =>
    call<{ ok: boolean }>('/api/admin-reject', {
      method: 'POST',
      body: JSON.stringify({ code, supplierId }),
    }),
  adminRemove: (code: string, supplierId: string) =>
    call<{ ok: boolean }>('/api/admin-remove', {
      method: 'POST',
      body: JSON.stringify({ code, supplierId }),
    }),
  adminResend: (code: string, supplierId: string) =>
    call<{ ok: boolean; accessCode: string; message: string }>('/api/admin-resend', {
      method: 'POST',
      body: JSON.stringify({ code, supplierId }),
    }),
  /** Admin remove um cliente: apaga o cadastro e os pedidos dele.
   *  Com block: true, bloqueia o telefone (não pode mais entrar nem
   *  se cadastrar). Com block: false ("só excluir"), o número NÃO é
   *  bloqueado e pode se cadastrar de novo depois. */
  adminRemoveClient: (code: string, clientId: string, block: boolean) =>
    call<{ ok: boolean; phone?: string; blocked?: boolean }>('/api/admin-remove-client', {
      method: 'POST',
      body: JSON.stringify({ code, clientId, block }),
    }),
  /** Admin libera um número bloqueado (pode se cadastrar de novo). */
  adminUnblockClient: (code: string, phone: string) =>
    call<{ ok: boolean }>('/api/admin-unblock-client', {
      method: 'POST',
      body: JSON.stringify({ code, phone }),
    }),
};

export function brl(cents: number): string {
  return (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

export function waLink(whatsapp: string, message: string): string {
  const digits = (whatsapp || '').replace(/\D/g, '');
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

export function onlyDigits(v: string): string {
  return (v || '').replace(/\D/g, '');
}

export function fmtPhone(digits: string): string {
  const d = onlyDigits(digits);
  if (d.length <= 10) return d.replace(/(\d{2})(\d{4})(\d{0,4})/, '($1) $2-$3').trim();
  return d.replace(/(\d{2})(\d{5})(\d{0,4})/, '($1) $2-$3').trim();
}

export function fmtDate(iso: string): string {
  try {
    return new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  } catch {
    return iso;
  }
}
