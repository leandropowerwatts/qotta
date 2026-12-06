/**
 * Camada de armazenamento — ÚNICO módulo que o backend conhece.
 *
 * Contrato: todo acesso a dados (categorias, clientes, fornecedores,
 * pedidos, orçamentos, código do administrador, tentativas de código)
 * passa por `getStore()`.
 *
 * Backends:
 *  1. PostgresStore — usado quando POSTGRES_URL ou DATABASE_URL está
 *     definida (Vercel Postgres provisionado). É o backend de produção.
 *  2. MemoryStore — fallback em memória. Na Vercel cada invocação
 *     serverless pode ter sua própria memória: os dados NÃO são
 *     compartilhados entre invocações e se perdem. Nunca use em
 *     produção sem o Postgres.
 *  3. FileStore — usado só em `vercel dev` / local quando a variável
 *     QOTTA_DATA_FILE está definida; grava um JSON no disco local.
 *
 * Fotos: na v1 a foto vai como base64 (data URL) dentro do pedido/
 * orçamento, com limite de ~2 MB. TODO: migrar para Vercel Blob
 * (guardar só a URL no banco) quando o volume de fotos crescer.
 */
import { createHash, randomBytes } from 'node:crypto';

export type Scope = 'brasil' | 'estado' | 'cidade';
export type SupplierStatus = 'pendente' | 'ativo' | 'recusado';
/** Status do pagamento do plano escolhido no cadastro.
 *  - 'nao-aplicavel': plano Gratuito (não há o que pagar).
 *  - 'aguardando': plano pago escolhido, aguardando o comprovante.
 *  - 'comprovante-enviado': o fornecedor anexou o comprovante.
 *  - 'pago': pagamento confirmado pelo admin — comprovante APAGADO
 *    (não fica armazenado) e fornecedor em dia até paidUntil. No
 *    próximo ciclo o fornecedor envia um comprovante novo. */
export type PaymentStatus = 'nao-aplicavel' | 'aguardando' | 'comprovante-enviado' | 'pago';
/** Plano do fornecedor: 'free' (gratuito), 'basic' (básico, pago 1)
 *  ou 'complete' (completo, pago 2).
 *  Visibilidade no feed (por categoria do fornecedor):
 *  - Gratuito: vê e responde orçamentos SÓ da própria cidade.
 *  - Básico: vê e responde orçamentos da própria cidade E do estado.
 *  - Completo: vê e responde orçamentos da cidade, do estado E do
 *    Brasil inteiro.
 *  WhatsApp do cliente: só Básico e Completo veem o número e podem
 *  enviar o orçamento direto no WhatsApp. No Gratuito o orçamento é
 *  só dentro do app.
 *  O admin define o plano na aprovação e pode alterar depois. */
export type SupplierPlan = 'free' | 'basic' | 'complete';
export type CategoryIcon = 'zap' | 'car' | 'wrench' | 'shirt' | 'home' | 'box';

export interface Category {
  id: string;
  name: string;
  icon: CategoryIcon;
  /** Visível para cliente e cadastro de fornecedor. Ausente = visível
   *  (categorias criadas antes desse campo existirem). O Admin vê
   *  todas e pode mostrar/esconder cada uma — a categoria escondida
   *  continua no banco (com pedidos e fornecedores) e volta quando o
   *  admin reativar. Lançamento do Qotta (2026-12-05): só "Motos"
   *  visível; as outras 5 ficam guardadas para a expansão. */
  visible?: boolean;
  createdAt: string;
}

export interface Client {
  id: string;
  name: string;
  phone: string; // só dígitos
  createdAt: string;
}

export interface Supplier {
  id: string;
  name: string;
  whatsapp: string; // só dígitos (pode ser vazio no seed da Gislaine)
  categoryId: string;
  city: string;
  state: string;
  scope: Scope;
  status: SupplierStatus;
  /** Plano do fornecedor ('free' | 'basic' | 'complete'). Ausente = 'free'
   *  (fornecedores criados antes dos planos existirem). */
  plan?: SupplierPlan;
  /** Código de acesso XXXX-XXXX-XXXX. Guardado em texto para o admin
   *  poder reenviar pelo WhatsApp; nunca exponha em resposta pública
   *  (só admin e o próprio fornecedor logado). */
  accessCode: string;
  /** Comprovante de pagamento do plano (foto base64) — só planos pagos.
   *  Fica salvo junto ao pedido de cadastro e aparece no Admin ATÉ o
   *  admin confirmar o pagamento: na confirmação o comprovante é
   *  APAGADO do banco (não fica armazenado) e o status vira 'pago'.
   *  No próximo ciclo o fornecedor envia um comprovante novo. */
  receiptPhoto?: string;
  /** Status do pagamento do plano escolhido no cadastro. */
  paymentStatus?: PaymentStatus;
  /** Controle mensal (só planos pagos): data ISO até quando o
   *  pagamento vale. Começa na aprovação (aprovação + período
   *  configurado, padrão 1 mês) e o admin renova confirmando o
   *  pagamento (hoje + período). Quando vence, o Admin mostra o
   *  fornecedor como "Atrasado" — sem downgrade automático: o admin
   *  muda o plano para Gratuito se quiser. Ausente em planos pagos
   *  antigos = sem validade registrada (tratado como atrasado). */
  paidUntil?: string;
  /** Data ISO da última confirmação manual de pagamento no Admin. */
  lastPaymentConfirmedAt?: string;
  createdAt: string;
}

/** Configurações dos planos, definidas pelo administrador
 *  (valores, chave Pix e WhatsApp para envio do comprovante).
 *  O plano Gratuito não tem valor. O período de cobrança é em meses
 *  (1 = mensal, padrão); pode ser diferente por plano. */
export interface PlanSettings {
  /** Valores em centavos (0 = ainda não definido). */
  basicPriceCents: number;
  completePriceCents: number;
  /** Chave Pix do administrador para recebimento. */
  pixKey: string;
  /** WhatsApp do administrador (só dígitos) para envio do comprovante. */
  adminWhatsapp: string;
  /** Período de cobrança em meses (1–12; padrão 1 = mensal). */
  basicPeriodMonths: number;
  completePeriodMonths: number;
}

export interface QuoteRequest {
  id: string;
  clientId: string;
  clientName: string;
  clientWhatsapp: string; // só dígitos
  categoryId: string;
  scope: Scope;
  state?: string;
  city?: string;
  description: string;
  photo?: string; // base64 data URL — TODO: Vercel Blob
  createdAt: string;
  /** Ids dos fornecedores que dispensaram este pedido do próprio feed. */
  dismissedBy?: string[];
}

export interface Quote {
  id: string;
  requestId: string;
  supplierId: string;
  supplierName: string;
  supplierWhatsapp: string;
  /** Cidade/estado do fornecedor na hora do orçamento (mostrado ao cliente). */
  supplierCity?: string;
  supplierState?: string;
  /** true quando o cliente excluiu o orçamento da própria lista. */
  hiddenFromClient?: boolean;
  priceCents: number;
  leadTimeDays: number;
  payment: string;
  message?: string;
  photo?: string; // base64 data URL — TODO: Vercel Blob
  createdAt: string;
}

export interface AdminSettings {
  /** Hash SHA-256 (salt + código). O código em si nunca é guardado. */
  adminCodeHash?: string;
  adminCodeSalt?: string;
  /** Falhas de verificação por chave (admin / fornecedor:<id>).
   *  8 falhas em 15 min → bloqueio de 10 min. */
  failedAttempts: Record<string, { count: number; firstAt: number; lockedUntil?: number }>;
  /** Configurações dos planos (valores, chave Pix, WhatsApp do admin). */
  planSettings?: PlanSettings;
  /** Telefones de clientes REMOVIDOS pelo admin (só dígitos): o
   *  `client-enter` recusa esses números — sem a lista, só apagar o
   *  cadastro não adiantaria, porque o `client-enter` criaria o
   *  cadastro de novo com o mesmo número. */
  blockedClientPhones?: string[];
  /** Migrações de dados já executadas (chave → true). Uma migração com
   *  a flag marcada nunca roda de novo — sem isso, um re-seed poderia
   *  desfazer escolhas feitas depois pelo admin. */
  migrations?: Record<string, boolean>;
}

export interface StoreData {
  seeded: boolean;
  categories: Category[];
  clients: Client[];
  suppliers: Supplier[];
  requests: QuoteRequest[];
  quotes: Quote[];
  settings: AdminSettings;
}

export interface Store {
  load(): Promise<StoreData>;
  /**
   * Grava o estado. Implementação Postgres: upsert por id
   * (INSERT ... ON CONFLICT DO UPDATE), NUNCA apaga a tabela inteira.
   * O padrão antigo (DELETE FROM + INSERT de tudo) corria em paralelo
   * entre invocações serverless e explodia com "duplicate key" na PK:
   * o DELETE de uma transação não enxerga os INSERTs ainda não
   * commitados da outra, e o INSERT do mesmo id depois do COMMIT
   * alheio viola a PK. Remoções de linhas são explícitas
   * (deleteCategory/deleteSupplier), nunca efeito colateral de save().
   * As escritas rodam serializadas por advisory lock no Postgres.
   */
  save(data: StoreData): Promise<void>;
  /**
   * Roda o seed inicial uma única vez + o reparo de fornecedores seed
   * órfãos. Idempotente. `created` é true quando fez alguma alteração
   * (criou os dados iniciais ou reparou um fornecedor) — nesse caso
   * quem chama grava o estado.
   */
  seed(): Promise<{ created: boolean }>;
  /** Remove uma categoria por id (e só ela). */
  deleteCategory(id: string): Promise<void>;
  /** Remove um fornecedor por id (e os orçamentos dele). */
  deleteSupplier(id: string): Promise<void>;
  /** Remove um pedido por id (e os orçamentos dele, se houver). */
  deleteRequest(id: string): Promise<void>;
  /**
   * Remove um cliente por id: apaga o cadastro, os pedidos dele (e os
   * orçamentos desses pedidos). Com `block: true`, coloca o telefone
   * numa lista de bloqueados — sem o bloqueio, o `client-enter`
   * recriaria o cadastro com o mesmo número. Com `block: false`, o
   * número NÃO é bloqueado e pode se cadastrar de novo depois.
   * Devolve o telefone removido, ou null se o cliente não existir.
   */
  removeClient(id: string, block: boolean): Promise<{ phone: string } | null>;
  /** Tira um telefone da lista de bloqueados (o número pode se
   *  cadastrar e entrar de novo). */
  unblockClientPhone(phone: string): Promise<void>;
  /**
   * Cria o cliente se o telefone ainda não existir; se existir,
   * devolve o cliente existente (created: false). Atômico no Postgres
   * (SELECT + INSERT sob advisory lock), então dois cadastros
   * simultâneos do mesmo telefone criam uma única linha.
   * O telefone NÃO é único entre papéis: o mesmo número pode ser
   * cliente e fornecedor ao mesmo tempo (tabelas separadas).
   */
  createClientIfMissing(client: Client): Promise<{ client: Client; created: boolean }>;
  /**
   * Cria o fornecedor se o WhatsApp ainda não existir ENTRE
   * fornecedores; se existir, devolve o existente (created: false).
   * Um telefone que já é cliente NÃO impede o cadastro de fornecedor.
   */
  createSupplierIfMissing(supplier: Supplier): Promise<{ supplier: Supplier; created: boolean }>;
}

/* ------------------------------------------------------------------ */
/* Utilidades                                                          */
/* ------------------------------------------------------------------ */

export const uid = () => randomBytes(8).toString('hex');

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const newAccessCode = () => {
  const bytes = randomBytes(12);
  const groups: string[] = [];
  for (let g = 0; g < 3; g++) {
    let part = '';
    for (let i = 0; i < 4; i++) part += CODE_CHARS[bytes[g * 4 + i] % CODE_CHARS.length];
    groups.push(part);
  }
  return groups.join('-'); // XXXX-XXXX-XXXX, 14 chars
};

export function hashCode(code: string, salt: string): string {
  return createHash('sha256').update(`${salt}:${code}`).digest('hex');
}

export function onlyDigits(v: string): string {
  return (v || '').replace(/\D/g, '');
}

export function waLink(whatsapp: string, message: string): string {
  return `https://wa.me/${onlyDigits(whatsapp)}?text=${encodeURIComponent(message)}`;
}

/** Regra de bloqueio: 8 falhas em 15 min → 10 min de lockout. */
export function checkThrottle(
  settings: AdminSettings,
  key: string,
): { allowed: boolean; lockedUntil?: number } {
  const now = Date.now();
  const rec = settings.failedAttempts[key];
  if (rec?.lockedUntil && now < rec.lockedUntil) return { allowed: false, lockedUntil: rec.lockedUntil };
  if (rec && now - rec.firstAt > 15 * 60 * 1000) delete settings.failedAttempts[key];
  return { allowed: true };
}

export function recordFailure(settings: AdminSettings, key: string): void {
  const now = Date.now();
  const rec = settings.failedAttempts[key] || { count: 0, firstAt: now };
  if (now - rec.firstAt > 15 * 60 * 1000) {
    rec.count = 1;
    rec.firstAt = now;
    delete rec.lockedUntil;
  } else {
    rec.count += 1;
    if (rec.count >= 8) rec.lockedUntil = now + 10 * 60 * 1000;
  }
  settings.failedAttempts[key] = rec;
}

export function recordSuccess(settings: AdminSettings, key: string): void {
  delete settings.failedAttempts[key];
}

export function emptyData(): StoreData {
  return {
    seeded: false,
    categories: [],
    clients: [],
    suppliers: [],
    requests: [],
    quotes: [],
    settings: { failedAttempts: {} },
  };
}

/**
 * Seed inicial (uma única vez) + reparo de fornecedores seed órfãos.
 * NÃO inclui código de admin — o admin define o próprio código no
 * primeiro uso.
 * Categorias (6, definidas por Leandro em 2026-12-05): "Resistência Elétrica"
 * (zap), "Motos" (car), "Autopeças" (wrench), "Carros" (car),
 * "Construção Civil" (home) e "Roupas e Moda" (shirt).
 * Lançamento (2026-12-05): só "Motos" é visível para cliente e cadastro
 * de fornecedor; as outras 5 nascem ocultas e o Admin reativa cada uma
 * quando chegar a expansão do nicho. O nome antigo da categoria de
 * motos era "Loja de motos" — renomeado para "Motos" no lançamento.
 * Fornecedores ativos com escopo Brasil: Power Watts e Gislaine.
 *
 * IDs FIXOS: se dois seeds rodarem em paralelo (o app chama /api/seed
 * a cada abertura), os dois geram as MESMAS linhas e o upsert converge
 * para 6 categorias e 2 fornecedores — com ids aleatórios, cada seed
 * criaria um conjunto diferente e o banco terminaria com 12 categorias.
 *
 * Retorna true quando fez ALGUMA alteração (criou o seed inicial ou
 * reparou um fornecedor órfão) — quem chama salva o estado nesse caso.
 */
export function seedInto(data: StoreData): boolean {
  let changed = false;
  if (!data.seeded) {
    const now = new Date().toISOString();
    // Guarda extra por nome: mesmo que a flag `seeded` se perca, um
    // re-seed nunca duplica uma categoria ou fornecedor que já existe.
    const hasCat = (name: string) =>
      data.categories.some((c) => c.name.toLowerCase() === name.toLowerCase());
    const hasSup = (name: string) =>
      data.suppliers.some((s) => s.name.toLowerCase() === name.toLowerCase());
    const catResistencia: Category = { id: 'cat-resistencia', name: 'Resistência Elétrica', icon: 'zap', visible: false, createdAt: now };
    const catMotos: Category = { id: 'cat-motos', name: 'Motos', icon: 'car', visible: true, createdAt: now };
    const catAutopecas: Category = { id: 'cat-autopecas', name: 'Autopeças', icon: 'wrench', visible: false, createdAt: now };
    const catCarros: Category = { id: 'cat-carros', name: 'Carros', icon: 'car', visible: false, createdAt: now };
    const catConstrucao: Category = { id: 'cat-construcao', name: 'Construção Civil', icon: 'home', visible: false, createdAt: now };
    const catRoupas: Category = { id: 'cat-roupas', name: 'Roupas e Moda', icon: 'shirt', visible: false, createdAt: now };
    for (const c of [catResistencia, catMotos, catAutopecas, catCarros, catConstrucao, catRoupas]) {
      if (!hasCat(c.name)) data.categories.push(c);
    }
    if (!hasSup('Power Watts Resistências Elétricas')) {
      data.suppliers.push({
        id: 'sup-power-watts',
        name: 'Power Watts Resistências Elétricas',
        whatsapp: '15988079559',
        categoryId: catResistencia.id,
        city: 'Votorantim',
        state: 'SP',
        scope: 'brasil',
        status: 'ativo',
        plan: 'free',
        accessCode: newAccessCode(),
        createdAt: now,
      });
    }
    if (!hasSup('Gislaine')) {
      data.suppliers.push({
        id: 'sup-gislaine',
        name: 'Gislaine',
        whatsapp: '',
        categoryId: catResistencia.id,
        city: 'Votorantim',
        state: 'SP',
        scope: 'brasil',
        status: 'ativo',
        plan: 'free',
        accessCode: newAccessCode(),
        createdAt: now,
      });
    }
    data.seeded = true;
    changed = true;
  }
  // Migração do lançamento (2026-12-05, roda UMA vez, guardada pela
  // flag `motosLaunchVisibility` em settings.migrations):
  // 1) renomeia a categoria de motos de "Loja de motos" para "Motos";
  // 2) deixa só "Motos" visível; as outras 5 ficam ocultas (o admin
  // reativa cada uma depois, na expansão).
  // A flag é necessária porque NÃO dá para usar `visible === undefined`
  // como sinal de "ainda não migrado": no Postgres a coluna nova nasce
  // com DEFAULT true, então as linhas antigas já chegam com
  // visible=true — sem a flag, a migração nunca esconderia ninguém.
  // Com a flag marcada, a migração nunca roda de novo e nunca desfaz
  // uma escolha de visibilidade feita pelo admin depois.
  const migrations = data.settings.migrations ?? {};
  if (!migrations.motosLaunchVisibility) {
    for (const c of data.categories) {
      if (c.name.toLowerCase() === 'loja de motos') c.name = 'Motos';
      c.visible = c.id === 'cat-motos' || c.name === 'Motos';
    }
    data.settings.migrations = { ...migrations, motosLaunchVisibility: true };
    changed = true;
  }
  // Reparo (roda mesmo quando o seed já foi feito): se um fornecedor
  // seed ficou com um categoryId que não existe mais — ex.: as
  // categorias foram recriadas com outros ids depois do seed — ele
  // continua ativo mas não vê NENHUM pedido, porque o feed filtra por
  // categoria. Aponta de volta para a categoria atual de mesmo nome
  // ("Resistência Elétrica"). Só toca os dois fornecedores seed, e só
  // quando o categoryId atual está órfão.
  const resistencia = data.categories.find(
    (c) => c.name.toLowerCase() === 'resistência elétrica',
  );
  if (resistencia) {
    for (const s of data.suppliers) {
      const isSeedSupplier =
        s.name === 'Power Watts Resistências Elétricas' || s.name === 'Gislaine';
      const dangling =
        isSeedSupplier && !data.categories.some((c) => c.id === s.categoryId);
      if (dangling) {
        s.categoryId = resistencia.id;
        changed = true;
      }
    }
  }
  return changed;
}

/**
 * O fornecedor está dentro do escopo do pedido?
 * - Pedido "brasil": qualquer fornecedor.
 * - Fornecedor "brasil": atende qualquer pedido.
 * - Pedido "estado": fornecedor do mesmo estado.
 * - Pedido "cidade": fornecedor da mesma cidade, ou do mesmo estado
 *   com escopo "estado".
 */
export function supplierInScope(supplier: Supplier, req: QuoteRequest): boolean {
  if (req.scope === 'brasil') return true;
  if (supplier.scope === 'brasil') return true;
  if (!req.state || supplier.state !== req.state) return false;
  if (req.scope === 'estado') return true;
  // pedido "cidade"
  return supplier.scope === 'estado' || supplier.city === (req.city || '');
}

/** A categoria aparece para o cliente e no cadastro de fornecedor?
 *  Ausente (dados antigos) = visível. */
export function categoryVisible(c: Category): boolean {
  return c.visible !== false;
}

/** Versão pública de um fornecedor: SEM o código de acesso. */
export function publicSupplier(s: Supplier): Omit<Supplier, 'accessCode'> {
  const { accessCode: _accessCode, ...rest } = s;
  return rest;
}

/** Plano efetivo do fornecedor: ausente ou desconhecido (dados
 *  antigos, ex.: 'paid' do modelo de dois planos) = 'free'. */
export function supplierPlan(s: Supplier): SupplierPlan {
  return s.plan === 'basic' || s.plan === 'complete' ? s.plan : 'free';
}

/** O fornecedor pode ver o WhatsApp do cliente e chamar direto?
 *  Só os planos pagos (Básico e Completo). */
export function supplierCanContactWhatsApp(s: Supplier): boolean {
  return supplierPlan(s) !== 'free';
}

/** ISO de "hoje + N meses" (meses do calendário, com trava no fim do
 *  mês: 31/01 + 1 mês = 28/02, não 03/03). */
export function addMonthsISO(from: Date, months: number): string {
  const d = new Date(from);
  const day = d.getDate();
  d.setMonth(d.getMonth() + months);
  if (d.getDate() < day) d.setDate(0); // estourou o mês → último dia dele
  return d.toISOString();
}

/** Período de cobrança em meses (1–12) de um plano pago, das
 *  configurações do admin; padrão 1 mês (mensal). */
export function clampPeriodMonths(n: unknown): number {
  const v = Math.round(Number(n) || 0);
  if (!Number.isFinite(v) || v < 1) return 1;
  return Math.min(12, v);
}
export function periodMonthsForPlan(plan: SupplierPlan, settings?: PlanSettings): number {
  if (plan === 'basic') return clampPeriodMonths(settings?.basicPeriodMonths ?? 1);
  if (plan === 'complete') return clampPeriodMonths(settings?.completePeriodMonths ?? 1);
  return 1;
}

/** Validade de um período de plano pago a partir de `from`
 *  (paidUntil = hoje + período configurado). */
export function paidUntilForPlan(
  plan: SupplierPlan,
  settings: PlanSettings | undefined,
  from: Date = new Date(),
): string {
  return addMonthsISO(from, periodMonthsForPlan(plan, settings));
}

/** Status do pagamento mensal de um fornecedor (o Admin usa para o
 *  selo verde/vermelho):
 *  - 'free': plano gratuito — não há controle de pagamento.
 *  - 'ok': plano pago e dentro do prazo (devolve a validade).
 *  - 'overdue': plano pago e vencido — devolve há quantos dias
 *    (0 = venceu hoje) e a validade. Sem `paidUntil` registrada
 *    (plano pago aprovado antes desse controle existir) também é
 *    'overdue', com daysOverdue undefined. */
export function paymentDueStatus(
  s: Supplier,
  now: Date = new Date(),
): { status: 'free' | 'ok' | 'overdue'; daysOverdue?: number; paidUntil?: string } {
  if (supplierPlan(s) === 'free') return { status: 'free' };
  if (!s.paidUntil) return { status: 'overdue' };
  const until = new Date(s.paidUntil);
  if (Number.isNaN(until.getTime())) return { status: 'overdue' };
  if (now <= until) return { status: 'ok', paidUntil: s.paidUntil };
  const daysOverdue = Math.max(0, Math.floor((now.getTime() - until.getTime()) / (24 * 60 * 60 * 1000)));
  return { status: 'overdue', daysOverdue, paidUntil: s.paidUntil };
}

/** Versão pública de um pedido (o que o fornecedor vê). */
export function publicRequest(r: QuoteRequest): QuoteRequest {
  return { ...r };
}

/* ------------------------------------------------------------------ */
/* MemoryStore (DEV APENAS)                                            */
/* ------------------------------------------------------------------ */

class MemoryStore implements Store {
  private data = emptyData();
  async load(): Promise<StoreData> {
    return this.data;
  }
  async save(data: StoreData): Promise<void> {
    this.data = data;
  }
  async seed(): Promise<{ created: boolean }> {
    const created = seedInto(this.data);
    if (created) await this.save(this.data);
    return { created };
  }
  async deleteCategory(id: string): Promise<void> {
    this.data.categories = this.data.categories.filter((c) => c.id !== id);
  }
  async deleteSupplier(id: string): Promise<void> {
    this.data.suppliers = this.data.suppliers.filter((s) => s.id !== id);
    this.data.quotes = this.data.quotes.filter((q) => q.supplierId !== id);
  }
  async deleteRequest(id: string): Promise<void> {
    this.data.requests = this.data.requests.filter((r) => r.id !== id);
    this.data.quotes = this.data.quotes.filter((q) => q.requestId !== id);
  }
  async removeClient(id: string, block: boolean): Promise<{ phone: string } | null> {
    const client = this.data.clients.find((c) => c.id === id);
    if (!client) return null;
    const requestIds = new Set(
      this.data.requests.filter((r) => r.clientId === id).map((r) => r.id),
    );
    this.data.clients = this.data.clients.filter((c) => c.id !== id);
    this.data.requests = this.data.requests.filter((r) => r.clientId !== id);
    this.data.quotes = this.data.quotes.filter((q) => !requestIds.has(q.requestId));
    if (block) {
      const blocked = this.data.settings.blockedClientPhones ?? [];
      if (!blocked.includes(client.phone)) blocked.push(client.phone);
      this.data.settings.blockedClientPhones = blocked;
    }
    return { phone: client.phone };
  }
  async unblockClientPhone(phone: string): Promise<void> {
    this.data.settings.blockedClientPhones = (this.data.settings.blockedClientPhones ?? []).filter(
      (p) => p !== phone,
    );
  }
  async createClientIfMissing(client: Client): Promise<{ client: Client; created: boolean }> {
    const existing = this.data.clients.find((c) => c.phone === client.phone);
    if (existing) return { client: existing, created: false };
    this.data.clients.push(client);
    return { client, created: true };
  }
  async createSupplierIfMissing(supplier: Supplier): Promise<{ supplier: Supplier; created: boolean }> {
    const existing = this.data.suppliers.find((s) => onlyDigits(s.whatsapp) === onlyDigits(supplier.whatsapp) && supplier.whatsapp);
    if (existing) return { supplier: existing, created: false };
    this.data.suppliers.push(supplier);
    return { supplier, created: true };
  }
}

/* ------------------------------------------------------------------ */
/* FileStore (dev local com QOTTA_DATA_FILE)                             */
/* ------------------------------------------------------------------ */

class FileStore implements Store {
  constructor(private file: string) {}
  /** Fila que serializa as escritas: sem ela, dois save() em paralelo
   *  (ex.: seed + cadastro) interleavam load/write e o último a
   *  escrever apagava as linhas do outro — o mesmo bug do Postgres. */
  private mutex: Promise<void> = Promise.resolve();
  private async locked<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.mutex.then(fn);
    this.mutex = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }
  async load(): Promise<StoreData> {
    try {
      const { readFile } = await import('node:fs/promises');
      const raw = await readFile(this.file, 'utf8');
      const parsed = JSON.parse(raw) as StoreData;
      parsed.settings.failedAttempts = parsed.settings.failedAttempts || {};
      parsed.categories = parsed.categories || [];
      parsed.clients = parsed.clients || [];
      parsed.quotes = parsed.quotes || [];
      return parsed;
    } catch {
      return emptyData();
    }
  }
  private async writeRaw(data: StoreData): Promise<void> {
    const { writeFile } = await import('node:fs/promises');
    await writeFile(this.file, JSON.stringify(data), 'utf8');
  }
  /** Mescla por id (o novo vence no conflito): um snapshot
   *  desatualizado nunca apaga linhas criadas depois do load —
   *  mesma semântica do upsert do PostgresStore. */
  private merge(current: StoreData, next: StoreData): StoreData {
    const mergeRows = <T extends { id: string }>(cur: T[], nxt: T[]): T[] => {
      const map = new Map(cur.map((r) => [r.id, r]));
      for (const r of nxt) map.set(r.id, r);
      return [...map.values()];
    };
    return {
      seeded: next.seeded || current.seeded,
      categories: mergeRows(current.categories, next.categories),
      clients: mergeRows(current.clients, next.clients),
      suppliers: mergeRows(current.suppliers, next.suppliers),
      requests: mergeRows(current.requests, next.requests),
      quotes: mergeRows(current.quotes, next.quotes),
      settings: next.settings,
    };
  }
  async save(data: StoreData): Promise<void> {
    return this.locked(async () => {
      const current = await this.load();
      await this.writeRaw(this.merge(current, data));
    });
  }
  async seed(): Promise<{ created: boolean }> {
    const data = await this.load();
    const created = seedInto(data);
    if (created) await this.save(data);
    return { created };
  }
  async deleteCategory(id: string): Promise<void> {
    return this.locked(async () => {
      const data = await this.load();
      data.categories = data.categories.filter((c) => c.id !== id);
      // Escrita direta: aqui a remoção é intencional, não pode ser
      // "mesclada de volta" pelo merge do save().
      await this.writeRaw(data);
    });
  }
  async deleteSupplier(id: string): Promise<void> {
    return this.locked(async () => {
      const data = await this.load();
      data.suppliers = data.suppliers.filter((s) => s.id !== id);
      data.quotes = data.quotes.filter((q) => q.supplierId !== id);
      await this.writeRaw(data);
    });
  }
  async deleteRequest(id: string): Promise<void> {
    return this.locked(async () => {
      const data = await this.load();
      data.requests = data.requests.filter((r) => r.id !== id);
      data.quotes = data.quotes.filter((q) => q.requestId !== id);
      await this.writeRaw(data);
    });
  }
  async removeClient(id: string, block: boolean): Promise<{ phone: string } | null> {
    return this.locked(async () => {
      const data = await this.load();
      const client = data.clients.find((c) => c.id === id);
      if (!client) return null;
      const requestIds = new Set(
        data.requests.filter((r) => r.clientId === id).map((r) => r.id),
      );
      data.clients = data.clients.filter((c) => c.id !== id);
      data.requests = data.requests.filter((r) => r.clientId !== id);
      data.quotes = data.quotes.filter((q) => !requestIds.has(q.requestId));
      if (block) {
        const blocked = data.settings.blockedClientPhones ?? [];
        if (!blocked.includes(client.phone)) blocked.push(client.phone);
        data.settings.blockedClientPhones = blocked;
      }
      await this.writeRaw(data);
      return { phone: client.phone };
    });
  }
  async unblockClientPhone(phone: string): Promise<void> {
    return this.locked(async () => {
      const data = await this.load();
      data.settings.blockedClientPhones = (data.settings.blockedClientPhones ?? []).filter(
        (p) => p !== phone,
      );
      await this.writeRaw(data);
    });
  }
  async createClientIfMissing(client: Client): Promise<{ client: Client; created: boolean }> {
    return this.locked(async () => {
      const data = await this.load();
      const existing = data.clients.find((c) => c.phone === client.phone);
      if (existing) return { client: existing, created: false };
      data.clients.push(client);
      await this.writeRaw(data);
      return { client, created: true };
    });
  }
  async createSupplierIfMissing(supplier: Supplier): Promise<{ supplier: Supplier; created: boolean }> {
    return this.locked(async () => {
      const data = await this.load();
      const existing = data.suppliers.find((s) => onlyDigits(s.whatsapp) === onlyDigits(supplier.whatsapp) && supplier.whatsapp);
      if (existing) return { supplier: existing, created: false };
      data.suppliers.push(supplier);
      await this.writeRaw(data);
      return { supplier, created: true };
    });
  }
}

/* ------------------------------------------------------------------ */
/* PostgresStore (produção, via @vercel/postgres)                       */
/* ------------------------------------------------------------------ */

const SCHEMA = `
CREATE TABLE IF NOT EXISTS qotta_categories (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, icon TEXT NOT NULL,
  visible BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS qotta_clients (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, phone TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS qotta_suppliers (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, whatsapp TEXT NOT NULL DEFAULT '',
  category_id TEXT NOT NULL, city TEXT NOT NULL DEFAULT '', state TEXT NOT NULL DEFAULT '',
  scope TEXT NOT NULL DEFAULT 'cidade', status TEXT NOT NULL DEFAULT 'pendente',
  plan TEXT NOT NULL DEFAULT 'free',
  receipt_photo TEXT, payment_status TEXT,
  paid_until TIMESTAMPTZ, last_payment_confirmed_at TIMESTAMPTZ,
  access_code TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS qotta_requests (
  id TEXT PRIMARY KEY, client_id TEXT NOT NULL, client_name TEXT NOT NULL,
  client_whatsapp TEXT NOT NULL, category_id TEXT NOT NULL, scope TEXT NOT NULL,
  state TEXT, city TEXT, description TEXT NOT NULL DEFAULT '', photo TEXT,
  dismissed_by JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS qotta_quotes (
  id TEXT PRIMARY KEY, request_id TEXT NOT NULL REFERENCES qotta_requests(id),
  supplier_id TEXT NOT NULL, supplier_name TEXT NOT NULL,
  supplier_whatsapp TEXT NOT NULL, price_cents INTEGER NOT NULL,
  lead_time_days INTEGER NOT NULL, payment TEXT NOT NULL,
  message TEXT, photo TEXT, supplier_city TEXT, supplier_state TEXT,
  hidden_from_client BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Migração para bancos já criados antes dessas colunas existirem
-- (CREATE TABLE IF NOT EXISTS não altera tabelas existentes).
ALTER TABLE qotta_categories ADD COLUMN IF NOT EXISTS visible BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE qotta_suppliers ADD COLUMN IF NOT EXISTS plan TEXT NOT NULL DEFAULT 'free';
ALTER TABLE qotta_suppliers ADD COLUMN IF NOT EXISTS receipt_photo TEXT;
ALTER TABLE qotta_suppliers ADD COLUMN IF NOT EXISTS payment_status TEXT;
ALTER TABLE qotta_suppliers ADD COLUMN IF NOT EXISTS paid_until TIMESTAMPTZ;
ALTER TABLE qotta_suppliers ADD COLUMN IF NOT EXISTS last_payment_confirmed_at TIMESTAMPTZ;
ALTER TABLE qotta_requests ADD COLUMN IF NOT EXISTS dismissed_by JSONB;
ALTER TABLE qotta_quotes ADD COLUMN IF NOT EXISTS supplier_city TEXT;
ALTER TABLE qotta_quotes ADD COLUMN IF NOT EXISTS supplier_state TEXT;
ALTER TABLE qotta_quotes ADD COLUMN IF NOT EXISTS hidden_from_client BOOLEAN NOT NULL DEFAULT false;
CREATE TABLE IF NOT EXISTS qotta_settings (
  key TEXT PRIMARY KEY, value JSONB NOT NULL
);
`;

class PostgresStore implements Store {
  private ready = false;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private async sql(): Promise<any> {
    // Import dinâmico e preguiçoso: o pacote só é carregado quando o
    // Postgres vai ser usado de fato, e nunca na carga inicial do
    // módulo — se ele faltar no bundle, o erro vira JSON 500
    // (tratado no dispatcher) em vez de derrubar a função inteira.
    const mod = await import('@vercel/postgres');
    return mod.sql;
  }
  private async ensure(): Promise<void> {
    if (this.ready) return;
    const sql = await this.sql();
    await sql.query(SCHEMA);
    this.ready = true;
  }
  /**
   * Roda `fn` dentro de UMA transação, num cliente dedicado do pool,
   * com advisory lock exclusivo. Sem isso, duas invocações serverless
   * em paralelo (ex.: seed da abertura do app + cadastro de cliente)
   * interleavam DELETE+INSERT e explodiam com "duplicate key" na PK.
   * O lock serializa todas as escritas; o upsert garante que, mesmo
   * que o lock falhe por algum motivo, um INSERT repetido do mesmo id
   * nunca vira erro.
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private async withTx<T>(fn: (client: any) => Promise<T>): Promise<T> {
    const mod = await import('@vercel/postgres');
    const client = await mod.db.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(20261205)');
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (e) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw e;
    } finally {
      client.release();
    }
  }
  private mapClient(c: Record<string, unknown>): Client {
    return {
      id: c.id as string, name: c.name as string, phone: c.phone as string,
      createdAt: new Date(c.created_at as string).toISOString(),
    };
  }
  private mapSupplier(s: Record<string, unknown>): Supplier {
    return {
      id: s.id as string, name: s.name as string, whatsapp: s.whatsapp as string,
      categoryId: s.category_id as string, city: (s.city as string) || '',
      state: (s.state as string) || '', scope: s.scope as Scope,
      status: s.status as SupplierStatus,
      plan: s.plan === 'basic' || s.plan === 'complete' ? (s.plan as SupplierPlan) : 'free',
      accessCode: s.access_code as string,
      receiptPhoto: (s.receipt_photo as string) || undefined,
      paymentStatus: (s.payment_status as PaymentStatus) || undefined,
      paidUntil: s.paid_until ? new Date(s.paid_until as string).toISOString() : undefined,
      lastPaymentConfirmedAt: s.last_payment_confirmed_at
        ? new Date(s.last_payment_confirmed_at as string).toISOString()
        : undefined,
      createdAt: new Date(s.created_at as string).toISOString(),
    };
  }
  async load(): Promise<StoreData> {
    await this.ensure();
    const sql = await this.sql();
    const [cat, cli, sup, req, quo, set] = await Promise.all([
      sql`SELECT * FROM qotta_categories ORDER BY created_at ASC`,
      sql`SELECT * FROM qotta_clients ORDER BY created_at ASC`,
      sql`SELECT * FROM qotta_suppliers ORDER BY created_at ASC`,
      sql`SELECT * FROM qotta_requests ORDER BY created_at DESC`,
      sql`SELECT * FROM qotta_quotes ORDER BY created_at ASC`,
      sql`SELECT * FROM qotta_settings`,
    ]);
    const settings: AdminSettings = { failedAttempts: {} };
    let seeded = false;
    for (const row of set.rows) {
      // row.value pode ser NULL (ex.: 'admin' salvo antes de existir
      // código, ou 'throttle' vazio) — nunca leia .hash sem checar.
      if (row.key === 'admin' && row.value) {
        settings.adminCodeHash = row.value.hash;
        settings.adminCodeSalt = row.value.salt;
      }
      if (row.key === 'throttle') settings.failedAttempts = row.value || {};
      if (row.key === 'seeded') seeded = Boolean(row.value?.done);
      if (row.key === 'plan-settings' && row.value) {
        settings.planSettings = {
          basicPriceCents: Number(row.value.basicPriceCents) || 0,
          completePriceCents: Number(row.value.completePriceCents) || 0,
          pixKey: String(row.value.pixKey || ''),
          adminWhatsapp: String(row.value.adminWhatsapp || ''),
          basicPeriodMonths: clampPeriodMonths(row.value.basicPeriodMonths ?? 1),
          completePeriodMonths: clampPeriodMonths(row.value.completePeriodMonths ?? 1),
        };
      }
      if (row.key === 'migrations' && row.value) {
        settings.migrations = row.value as Record<string, boolean>;
      }
      if (row.key === 'blocked-clients' && Array.isArray(row.value)) {
        settings.blockedClientPhones = row.value as string[];
      }
    }
    return {
      seeded,
      categories: cat.rows.map((c: Record<string, unknown>) => ({
        id: c.id as string, name: c.name as string, icon: c.icon as CategoryIcon,
        visible: c.visible === false ? false : true,
        createdAt: new Date(c.created_at as string).toISOString(),
      })),
      clients: cli.rows.map((c: Record<string, unknown>) => ({
        id: c.id as string, name: c.name as string, phone: c.phone as string,
        createdAt: new Date(c.created_at as string).toISOString(),
      })),
      suppliers: sup.rows.map((s: Record<string, unknown>) => ({
        id: s.id as string, name: s.name as string, whatsapp: s.whatsapp as string,
        categoryId: s.category_id as string, city: (s.city as string) || '',
        state: (s.state as string) || '', scope: s.scope as Scope,
        status: s.status as SupplierStatus,
        plan: s.plan === 'basic' || s.plan === 'complete' ? (s.plan as SupplierPlan) : 'free',
        accessCode: s.access_code as string,
        receiptPhoto: (s.receipt_photo as string) || undefined,
        paymentStatus: (s.payment_status as PaymentStatus) || undefined,
        paidUntil: s.paid_until ? new Date(s.paid_until as string).toISOString() : undefined,
        lastPaymentConfirmedAt: s.last_payment_confirmed_at
          ? new Date(s.last_payment_confirmed_at as string).toISOString()
          : undefined,
        createdAt: new Date(s.created_at as string).toISOString(),
      })),
      requests: req.rows.map((r: Record<string, unknown>) => ({
        id: r.id as string, clientId: r.client_id as string,
        clientName: r.client_name as string, clientWhatsapp: r.client_whatsapp as string,
        categoryId: r.category_id as string, scope: r.scope as Scope,
        state: (r.state as string) || undefined, city: (r.city as string) || undefined,
        description: r.description as string, photo: (r.photo as string) || undefined,
        dismissedBy: Array.isArray(r.dismissed_by) ? (r.dismissed_by as string[]) : undefined,
        createdAt: new Date(r.created_at as string).toISOString(),
      })),
      quotes: quo.rows.map((q: Record<string, unknown>) => ({
        id: q.id as string, requestId: q.request_id as string,
        supplierId: q.supplier_id as string, supplierName: q.supplier_name as string,
        supplierWhatsapp: q.supplier_whatsapp as string,
        supplierCity: (q.supplier_city as string) || undefined,
        supplierState: (q.supplier_state as string) || undefined,
        hiddenFromClient: q.hidden_from_client === true ? true : undefined,
        priceCents: q.price_cents as number, leadTimeDays: q.lead_time_days as number,
        payment: q.payment as string, message: (q.message as string) || undefined,
        photo: (q.photo as string) || undefined,
        createdAt: new Date(q.created_at as string).toISOString(),
      })),
      settings,
    };
  }
  async save(data: StoreData): Promise<void> {
    await this.ensure();
    // Upsert por id, NUNCA DELETE+INSERT da tabela inteira (ver
    // comentário na interface Store). Serializado pelo advisory lock.
    await this.withTx(async (client) => {
      for (const c of data.categories) {
        await client.sql`INSERT INTO qotta_categories (id,name,icon,visible,created_at)
          VALUES (${c.id},${c.name},${c.icon},${categoryVisible(c)},${c.createdAt})
          ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, icon = EXCLUDED.icon, visible = EXCLUDED.visible`;
      }
      for (const c of data.clients) {
        await client.sql`INSERT INTO qotta_clients (id,name,phone,created_at)
          VALUES (${c.id},${c.name},${c.phone},${c.createdAt})
          ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, phone = EXCLUDED.phone`;
      }
      for (const s of data.suppliers) {
        await client.sql`INSERT INTO qotta_suppliers (id,name,whatsapp,category_id,city,state,scope,status,plan,receipt_photo,payment_status,paid_until,last_payment_confirmed_at,access_code,created_at)
          VALUES (${s.id},${s.name},${s.whatsapp},${s.categoryId},${s.city},${s.state},${s.scope},${s.status},${supplierPlan(s)},${s.receiptPhoto ?? null},${s.paymentStatus ?? null},${s.paidUntil ?? null},${s.lastPaymentConfirmedAt ?? null},${s.accessCode},${s.createdAt})
          ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, whatsapp = EXCLUDED.whatsapp,
            category_id = EXCLUDED.category_id, city = EXCLUDED.city, state = EXCLUDED.state,
            scope = EXCLUDED.scope, status = EXCLUDED.status, plan = EXCLUDED.plan,
            receipt_photo = EXCLUDED.receipt_photo, payment_status = EXCLUDED.payment_status,
            paid_until = EXCLUDED.paid_until,
            last_payment_confirmed_at = EXCLUDED.last_payment_confirmed_at,
            access_code = EXCLUDED.access_code`;
      }
      for (const r of data.requests) {
        await client.sql`INSERT INTO qotta_requests (id,client_id,client_name,client_whatsapp,category_id,scope,state,city,description,photo,dismissed_by,created_at)
          VALUES (${r.id},${r.clientId},${r.clientName},${r.clientWhatsapp},${r.categoryId},${r.scope},${r.state ?? null},${r.city ?? null},${r.description},${r.photo ?? null},${r.dismissedBy ? JSON.stringify(r.dismissedBy) : null}::jsonb,${r.createdAt})
          ON CONFLICT (id) DO UPDATE SET client_name = EXCLUDED.client_name,
            client_whatsapp = EXCLUDED.client_whatsapp, category_id = EXCLUDED.category_id,
            scope = EXCLUDED.scope, state = EXCLUDED.state, city = EXCLUDED.city,
            description = EXCLUDED.description, photo = EXCLUDED.photo,
            dismissed_by = EXCLUDED.dismissed_by`;
      }
      for (const q of data.quotes) {
        await client.sql`INSERT INTO qotta_quotes (id,request_id,supplier_id,supplier_name,supplier_whatsapp,price_cents,lead_time_days,payment,message,photo,supplier_city,supplier_state,hidden_from_client,created_at)
          VALUES (${q.id},${q.requestId},${q.supplierId},${q.supplierName},${q.supplierWhatsapp},${q.priceCents},${q.leadTimeDays},${q.payment},${q.message ?? null},${q.photo ?? null},${q.supplierCity ?? null},${q.supplierState ?? null},${q.hiddenFromClient ?? false},${q.createdAt})
          ON CONFLICT (id) DO UPDATE SET supplier_name = EXCLUDED.supplier_name,
            supplier_whatsapp = EXCLUDED.supplier_whatsapp, price_cents = EXCLUDED.price_cents,
            lead_time_days = EXCLUDED.lead_time_days, payment = EXCLUDED.payment,
            message = EXCLUDED.message, photo = EXCLUDED.photo,
            supplier_city = EXCLUDED.supplier_city, supplier_state = EXCLUDED.supplier_state,
            hidden_from_client = EXCLUDED.hidden_from_client`;
      }
      const adminValue = data.settings.adminCodeHash
        ? { hash: data.settings.adminCodeHash, salt: data.settings.adminCodeSalt }
        : null;
      await client.sql`INSERT INTO qotta_settings (key,value) VALUES ('admin', ${JSON.stringify(adminValue)}::jsonb)
        ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
      await client.sql`INSERT INTO qotta_settings (key,value) VALUES ('throttle', ${JSON.stringify(data.settings.failedAttempts)}::jsonb)
        ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
      await client.sql`INSERT INTO qotta_settings (key,value) VALUES ('plan-settings', ${JSON.stringify(data.settings.planSettings ?? null)}::jsonb)
        ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
      await client.sql`INSERT INTO qotta_settings (key,value) VALUES ('migrations', ${JSON.stringify(data.settings.migrations ?? null)}::jsonb)
        ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
      await client.sql`INSERT INTO qotta_settings (key,value) VALUES ('blocked-clients', ${JSON.stringify(data.settings.blockedClientPhones ?? null)}::jsonb)
        ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
      await client.sql`INSERT INTO qotta_settings (key,value) VALUES ('seeded', ${JSON.stringify({ done: data.seeded })}::jsonb)
        ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
    });
  }
  async deleteCategory(id: string): Promise<void> {
    await this.ensure();
    const sql = await this.sql();
    await sql`DELETE FROM qotta_categories WHERE id = ${id}`;
  }
  async deleteSupplier(id: string): Promise<void> {
    await this.ensure();
    await this.withTx(async (client) => {
      await client.sql`DELETE FROM qotta_quotes WHERE supplier_id = ${id}`;
      await client.sql`DELETE FROM qotta_suppliers WHERE id = ${id}`;
    });
  }
  async deleteRequest(id: string): Promise<void> {
    await this.ensure();
    await this.withTx(async (client) => {
      await client.sql`DELETE FROM qotta_quotes WHERE request_id = ${id}`;
      await client.sql`DELETE FROM qotta_requests WHERE id = ${id}`;
    });
  }
  async removeClient(id: string, block: boolean): Promise<{ phone: string } | null> {
    await this.ensure();
    // Remoção explícita por id (save() é só upsert e nunca apaga
    // linhas): cliente + pedidos dele + orçamentos desses pedidos.
    // Com block: true, o telefone vai para a lista de bloqueados —
    // tudo na mesma transação, para nunca ficar meio removido.
    // Com block: false, o número NÃO é bloqueado e pode se cadastrar
    // de novo depois (ex.: cadastro de teste).
    return this.withTx(async (client) => {
      const found = await client.sql`SELECT phone FROM qotta_clients WHERE id = ${id} LIMIT 1`;
      if (found.rows.length === 0) return null;
      const phone = found.rows[0].phone as string;
      await client.sql`DELETE FROM qotta_quotes WHERE request_id IN (SELECT id FROM qotta_requests WHERE client_id = ${id})`;
      await client.sql`DELETE FROM qotta_requests WHERE client_id = ${id}`;
      await client.sql`DELETE FROM qotta_clients WHERE id = ${id}`;
      if (block) {
        const cur = await client.sql`SELECT value FROM qotta_settings WHERE key = 'blocked-clients' LIMIT 1`;
        const list: string[] = Array.isArray(cur.rows[0]?.value) ? (cur.rows[0].value as string[]) : [];
        if (!list.includes(phone)) list.push(phone);
        await client.sql`INSERT INTO qotta_settings (key,value) VALUES ('blocked-clients', ${JSON.stringify(list)}::jsonb)
          ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
      }
      return { phone };
    });
  }
  async unblockClientPhone(phone: string): Promise<void> {
    await this.ensure();
    await this.withTx(async (client) => {
      const cur = await client.sql`SELECT value FROM qotta_settings WHERE key = 'blocked-clients' LIMIT 1`;
      const list: string[] = Array.isArray(cur.rows[0]?.value) ? (cur.rows[0].value as string[]) : [];
      const next = list.filter((p) => p !== phone);
      await client.sql`INSERT INTO qotta_settings (key,value) VALUES ('blocked-clients', ${JSON.stringify(next)}::jsonb)
        ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
    });
  }
  async createClientIfMissing(client: Client): Promise<{ client: Client; created: boolean }> {
    await this.ensure();
    return this.withTx(async (tx) => {
      const found = await tx.sql`SELECT * FROM qotta_clients WHERE phone = ${client.phone} LIMIT 1`;
      if (found.rows.length > 0) return { client: this.mapClient(found.rows[0]), created: false };
      await tx.sql`INSERT INTO qotta_clients (id,name,phone,created_at)
        VALUES (${client.id},${client.name},${client.phone},${client.createdAt})`;
      return { client, created: true };
    });
  }
  async createSupplierIfMissing(supplier: Supplier): Promise<{ supplier: Supplier; created: boolean }> {
    await this.ensure();
    return this.withTx(async (tx) => {
      const found = await tx.sql`SELECT * FROM qotta_suppliers WHERE whatsapp = ${supplier.whatsapp} LIMIT 1`;
      if (found.rows.length > 0) return { supplier: this.mapSupplier(found.rows[0]), created: false };
      await tx.sql`INSERT INTO qotta_suppliers (id,name,whatsapp,category_id,city,state,scope,status,plan,receipt_photo,payment_status,paid_until,last_payment_confirmed_at,access_code,created_at)
        VALUES (${supplier.id},${supplier.name},${supplier.whatsapp},${supplier.categoryId},${supplier.city},${supplier.state},${supplier.scope},${supplier.status},${supplierPlan(supplier)},${supplier.receiptPhoto ?? null},${supplier.paymentStatus ?? null},${supplier.paidUntil ?? null},${supplier.lastPaymentConfirmedAt ?? null},${supplier.accessCode},${supplier.createdAt})`;
      return { supplier, created: true };
    });
  }
  async seed(): Promise<{ created: boolean }> {
    const data = await this.load();
    const created = seedInto(data);
    if (created) await this.save(data);
    return { created };
  }
}

/* ------------------------------------------------------------------ */
/* Fábrica                                                             */
/* ------------------------------------------------------------------ */

let singleton: Store | null = null;

export function getStore(): Store {
  if (singleton) return singleton;
  if (process.env.POSTGRES_URL || process.env.DATABASE_URL) {
    singleton = new PostgresStore();
    return singleton;
  }
  if (process.env.QOTTA_DATA_FILE) {
    singleton = new FileStore(process.env.QOTTA_DATA_FILE);
    return singleton;
  }
  if (process.env.VERCEL) {
    console.warn(
      '[qotta] ATENÇÃO: sem POSTGRES_URL na Vercel — usando memória volátil (DEV APENAS). Provisione o Vercel Postgres.',
    );
  }
  singleton = new MemoryStore();
  return singleton;
}

/** Reseta o singleton (uso em testes/dev). */
export function __resetStore(): void {
  singleton = null;
}
