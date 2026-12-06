import { useEffect, useState } from 'react';
import { api, brl, fmtPhone, waLink, CATEGORY_ICONS } from '../lib/api';
import type { Category, CategoryIcon, Client, PlanSettings, Supplier } from '../lib/api';
import { clearAdminCode, getAdminCode, setAdminCode } from '../lib/local';

interface ApprovedCard {
  supplierName: string;
  whatsapp: string;
  code: string;
  message: string;
}

/** Rótulos dos planos (o Leandro ainda pode trocar por nomes por
 *  alcance, ex.: Local / Estadual / Nacional — só mudar aqui). */
type Plan = 'free' | 'basic' | 'complete';
const PLAN_LABELS: Record<Plan, string> = { free: 'Gratuito', basic: 'Básico', complete: 'Completo' };
const PLANS: Plan[] = ['free', 'basic', 'complete'];
const PAYMENT_LABELS: Record<string, string> = {
  'nao-aplicavel': 'Não se aplica (plano gratuito)',
  aguardando: '⏳ Aguardando comprovante',
  'comprovante-enviado': '📎 Comprovante enviado',
  // Pagamento confirmado pelo admin: o comprovante foi apagado e o
  // fornecedor está em dia — não fica nada acumulado no Admin.
  pago: '✅ Pago — em dia',
};

function centsToBrl(cents: number): string {
  return (cents / 100).toFixed(2).replace('.', ',');
}
function brlToCents(v: string): number {
  const n = parseFloat(v.replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(n) ? Math.max(0, Math.round(n * 100)) : 0;
}

/** Data ISO → "05/01/2026". */
function fmtPaidDate(iso?: string): string {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
  } catch {
    return '';
  }
}

/** Data + N meses (meses do calendário, com trava no fim do mês). */
function addMonths(d: Date, months: number): Date {
  const out = new Date(d);
  const day = out.getDate();
  out.setMonth(out.getMonth() + months);
  if (out.getDate() < day) out.setDate(0);
  return out;
}
/** Período de cobrança do plano (em meses), das configurações do
 *  admin; padrão 1 mês (mensal). */
function periodMonthsOf(plan: Plan, settings: PlanSettings | null): number {
  const n = plan === 'basic' ? settings?.basicPeriodMonths : settings?.completePeriodMonths;
  return n && n >= 1 && n <= 12 ? n : 1;
}
function periodLabel(months: number): string {
  return months === 1 ? '1 mês' : `${months} meses`;
}
type PaymentState =
  | { kind: 'free' }
  | { kind: 'ok'; paidUntil: string }
  | { kind: 'overdue'; daysOverdue?: number; paidUntil?: string };
function paymentState(s: Supplier): PaymentState {
  if ((s.plan || 'free') === 'free') return { kind: 'free' };
  if (!s.paidUntil) return { kind: 'overdue' };
  const until = new Date(s.paidUntil);
  if (Number.isNaN(until.getTime())) return { kind: 'overdue' };
  if (new Date() <= until) return { kind: 'ok', paidUntil: s.paidUntil };
  const daysOverdue = Math.max(0, Math.floor((Date.now() - until.getTime()) / (24 * 60 * 60 * 1000)));
  return { kind: 'overdue', daysOverdue, paidUntil: s.paidUntil };
}

export default function AdminApp() {
  const [isSet, setIsSet] = useState<boolean | null>(null);
  const [code, setCode] = useState(getAdminCode() || '');
  const [logged, setLogged] = useState(false);
  // Sessão sendo validada (só começa true quando há um código salvo
  // no aparelho). Enquanto restaura, mostra "carregando" em vez da
  // tela de login — antes a tela de login aparecia por alguns
  // segundos mesmo com a sessão ainda válida.
  const [restoring, setRestoring] = useState(() => !!getAdminCode());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [ok, setOk] = useState('');

  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [approved, setApproved] = useState<ApprovedCard | null>(null);

  // Abas do painel: Fornecedores | Clientes | Categorias | Planos.
  type AdminTab = 'fornecedores' | 'clientes' | 'categorias' | 'planos';
  const [tab, setTab] = useState<AdminTab>('fornecedores');
  // Clientes cadastrados (com nº de pedidos) e números bloqueados.
  const [clients, setClients] = useState<(Client & { requestsCount: number })[]>([]);
  const [blockedPhones, setBlockedPhones] = useState<string[]>([]);
  const [removingClient, setRemovingClient] = useState<string | null>(null);
  // Cliente com a escolha de remoção aberta: "só excluir" ou
  // "excluir e bloquear".
  const [removingClientChoice, setRemovingClientChoice] = useState<(Client & { requestsCount: number }) | null>(null);
  const [unblockingPhone, setUnblockingPhone] = useState<string | null>(null);

  // Configurações dos planos (valores, chave Pix, WhatsApp do admin).
  const [planSettings, setPlanSettings] = useState<PlanSettings | null>(null);
  const [planForm, setPlanForm] = useState({ basic: '', complete: '', pixKey: '', adminWhatsapp: '', basicPeriod: '1', completePeriod: '1' });
  const [savingPlans, setSavingPlans] = useState(false);

  // Plano escolhido na aprovação de cada fornecedor pendente
  // (padrão: gratuito) e rascunho de troca de plano dos ativos.
  const [approvePlan, setApprovePlan] = useState<Record<string, Plan>>({});
  const [planDraft, setPlanDraft] = useState<Record<string, Plan>>({});
  const [savingPlan, setSavingPlan] = useState<string | null>(null);
  // Confirmação manual do pagamento mensal de um fornecedor pago.
  const [confirmingPayment, setConfirmingPayment] = useState<string | null>(null);

  // Nova categoria
  const [catName, setCatName] = useState('');
  const [catIcon, setCatIcon] = useState<CategoryIcon>('box');
  const [editingCat, setEditingCat] = useState<Category | null>(null);

  useEffect(() => {
    void api.adminStatus().then((r) => setIsSet(r.isSet)).catch(() => setIsSet(false));
  }, []);

  async function loadData(adminCode: string) {
    const data = await api.adminData(adminCode);
    setSuppliers(Array.isArray(data.suppliers) ? data.suppliers : []);
    setCategories(Array.isArray(data.categories) ? data.categories : []);
    // Clientes mais recentes primeiro; números bloqueados na ordem em
    // que foram bloqueados.
    setClients(
      (Array.isArray(data.clients) ? data.clients : []).sort((a, b) =>
        (b.createdAt || '').localeCompare(a.createdAt || ''),
      ),
    );
    setBlockedPhones(Array.isArray(data.blockedClientPhones) ? data.blockedClientPhones : []);
    if (data.planSettings) {
      setPlanSettings(data.planSettings);
      setPlanForm({
        basic: centsToBrl(data.planSettings.basicPriceCents),
        complete: centsToBrl(data.planSettings.completePriceCents),
        pixKey: data.planSettings.pixKey || '',
        adminWhatsapp: data.planSettings.adminWhatsapp || '',
        basicPeriod: String(data.planSettings.basicPeriodMonths || 1),
        completePeriod: String(data.planSettings.completePeriodMonths || 1),
      });
    }
  }

  async function savePlanSettings(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setOk('');
    setSavingPlans(true);
    try {
      const res = await api.savePlanSettings(code, {
        basicPriceCents: brlToCents(planForm.basic),
        completePriceCents: brlToCents(planForm.complete),
        pixKey: planForm.pixKey.trim(),
        adminWhatsapp: planForm.adminWhatsapp.replace(/\D/g, ''),
        basicPeriodMonths: Math.min(12, Math.max(1, parseInt(planForm.basicPeriod, 10) || 1)),
        completePeriodMonths: Math.min(12, Math.max(1, parseInt(planForm.completePeriod, 10) || 1)),
      });
      setPlanSettings(res.settings);
      setOk('Configurações dos planos salvas — já valem para os próximos cadastros.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não consegui salvar as configurações.');
    } finally {
      setSavingPlans(false);
    }
  }

  // Se já havia código salvo, tenta entrar direto.
  useEffect(() => {
    const saved = getAdminCode();
    if (saved && isSet) {
      const timeout = window.setTimeout(() => setRestoring(false), 8000);
      void api.adminVerify(saved).then((r) => {
        if (r.ok) {
          setLogged(true);
          void loadData(saved).catch(() => {});
        }
      }).catch(() => {}).finally(() => {
        window.clearTimeout(timeout);
        setRestoring(false);
      });
    } else if (isSet !== null) {
      // Sem código salvo (ou sem código definido): nada para restaurar.
      setRestoring(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSet]);

  async function setFirstCode(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await api.adminSetCode(code);
      setAdminCode(code);
      setIsSet(true);
      setLogged(true);
      await loadData(code);
      setOk('Código do administrador criado. Guarde-o com cuidado — sem ele não dá para entrar no painel.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não consegui criar o código.');
    } finally {
      setBusy(false);
    }
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const res = await api.adminVerify(code);
      if (!res.ok) throw new Error('Código incorreto.');
      setAdminCode(code);
      setLogged(true);
      await loadData(code);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Código incorreto.');
    } finally {
      setBusy(false);
    }
  }

  async function approve(s: Supplier, plan: Plan) {
    setError('');
    setBusy(true);
    try {
      const res = await api.adminApprove(code, s.id, plan);
      setApproved({
        supplierName: s.name,
        whatsapp: s.whatsapp,
        code: res.accessCode,
        message: res.message,
      });
      await loadData(code);
      // Abre o WhatsApp do fornecedor com a mensagem de aprovação já escrita.
      if (s.whatsapp) window.open(waLink(s.whatsapp, res.message), '_blank');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não consegui aprovar.');
    } finally {
      setBusy(false);
    }
  }

  async function setPlan(s: Supplier, plan: Plan) {
    if ((s.plan || 'free') === plan) return;
    setError('');
    setOk('');
    setSavingPlan(s.id);
    try {
      await api.adminSetPlan(code, s.id, plan);
      setOk(`Plano de ${s.name} alterado para ${PLAN_LABELS[plan]}.`);
      await loadData(code);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não consegui alterar o plano.');
    } finally {
      setSavingPlan(null);
    }
  }

  /** Confirma o pagamento mensal de um fornecedor pago: renova pelo
   *  período configurado para o plano dele. Sem downgrade automático
   *  — se atrasar, o admin muda o plano para Gratuito no controle
   *  acima. */
  async function confirmPayment(s: Supplier) {
    const months = periodMonthsOf(s.plan || 'free', planSettings);
    const until = fmtPaidDate(addMonths(new Date(), months).toISOString());
    if (!window.confirm(`Confirmar o pagamento de ${s.name}?\nO plano vale por mais ${periodLabel(months)}, até ${until}.\nO comprovante enviado será apagado (não fica armazenado).`)) return;
    setError('');
    setOk('');
    setConfirmingPayment(s.id);
    try {
      const res = await api.adminConfirmPayment(code, s.id);
      setOk(`Pagamento de ${s.name} confirmado — pago até ${fmtPaidDate(res.supplier.paidUntil)}.`);
      await loadData(code);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não consegui confirmar o pagamento.');
    } finally {
      setConfirmingPayment(null);
    }
  }

  async function reject(s: Supplier) {
    if (!window.confirm(`Recusar o cadastro de ${s.name}?`)) return;
    try {
      await api.adminReject(code, s.id);
      await loadData(code);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não consegui recusar.');
    }
  }

  async function remove(s: Supplier) {
    if (!window.confirm(`Remover ${s.name}? Essa ação não pode ser desfeita.`)) return;
    try {
      await api.adminRemove(code, s.id);
      await loadData(code);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não consegui remover.');
    }
  }

  async function resend(s: Supplier) {
    setError('');
    try {
      const res = await api.adminResend(code, s.id);
      setApproved({
        supplierName: s.name,
        whatsapp: s.whatsapp,
        code: res.accessCode,
        message: res.message,
      });
      if (s.whatsapp) window.open(waLink(s.whatsapp, res.message), '_blank');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não consegui reenviar o código.');
    }
  }

  /** Abre a escolha de remoção de um cliente: "só excluir" (o número
   *  pode se cadastrar de novo depois) ou "excluir e bloquear" (o
   *  número não entra mais até ser desbloqueado). */
  function removeClient(c: Client & { requestsCount: number }) {
    setError('');
    setOk('');
    setRemovingClientChoice(c);
  }

  /** Executa a remoção escolhida: apaga o cadastro e os pedidos do
   *  cliente; com block: true, bloqueia o telefone também. */
  async function confirmRemoveClient(block: boolean) {
    const c = removingClientChoice;
    if (!c) return;
    setError('');
    setOk('');
    setRemovingClient(c.id);
    try {
      await api.adminRemoveClient(code, c.id, block);
      setOk(
        block
          ? `Cliente ${c.name} removido — o número ${fmtPhone(c.phone)} foi bloqueado e não poderá mais entrar no aplicativo.`
          : `Cliente ${c.name} removido — o número ${fmtPhone(c.phone)} NÃO foi bloqueado e pode se cadastrar novamente.`,
      );
      setRemovingClientChoice(null);
      await loadData(code);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não consegui remover o cliente.');
    } finally {
      setRemovingClient(null);
    }
  }

  /** Libera um número bloqueado: ele pode se cadastrar e entrar de novo. */
  async function unblockClient(phone: string) {
    if (!window.confirm(`Liberar o número ${fmtPhone(phone)}? Ele poderá se cadastrar e entrar no aplicativo novamente.`)) return;
    setError('');
    setOk('');
    setUnblockingPhone(phone);
    try {
      await api.adminUnblockClient(code, phone);
      setOk(`Número ${fmtPhone(phone)} liberado — ele pode se cadastrar e entrar no aplicativo novamente.`);
      await loadData(code);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não consegui liberar o número.');
    } finally {
      setUnblockingPhone(null);
    }
  }

  async function createCategory(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    try {
      await api.createCategory(code, catName, catIcon);
      setCatName('');
      setOk('Categoria criada — já aparece na hora para clientes e fornecedores.');
      await loadData(code);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não consegui criar a categoria.');
    }
  }

  async function saveEditCategory(e: React.FormEvent) {
    e.preventDefault();
    if (!editingCat) return;
    setError('');
    try {
      await api.updateCategory(code, editingCat.id, editingCat.name, editingCat.icon);
      setEditingCat(null);
      await loadData(code);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não consegui salvar a categoria.');
    }
  }

  async function deleteCategory(c: Category) {
    if (!window.confirm(`Excluir a categoria "${c.name}"? Só é possível se não houver fornecedores nem pedidos nela.`)) return;
    try {
      await api.deleteCategory(code, c.id);
      await loadData(code);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não consegui excluir a categoria.');
    }
  }

  async function toggleCategoryVisibility(c: Category) {
    const next = c.visible === false;
    try {
      await api.setCategoryVisibility(code, c.id, next);
      setOk(next ? `Categoria "${c.name}" visível para clientes e fornecedores.` : `Categoria "${c.name}" oculta — continua no banco e volta quando você reativar.`);
      await loadData(code);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não consegui mudar a visibilidade da categoria.');
    }
  }

  function logout() {
    clearAdminCode();
    setLogged(false);
    setCode('');
  }

  if (isSet === null || (restoring && !logged)) {
    return <div className="page"><div className="card"><p className="muted">Carregando painel do administrador…</p></div></div>;
  }

  /* ---------------- Primeiro uso: definir o código ---------------- */
  if (!isSet) {
    return (
      <div className="page">
        <form className="card" onSubmit={setFirstCode}>
          <h2>🔐 Primeiro uso do administrador</h2>
          <p className="muted">Crie o código do administrador. Ele é guardado só como hash — anote e guarde com cuidado, pois sem ele não dá para entrar no painel.</p>
          {error && <div className="alert alert--err">{error}</div>}
          <label className="field">
            <span>Código do administrador (mín. 6 caracteres)</span>
            <input type="password" value={code} onChange={(e) => setCode(e.target.value)} required minLength={6} />
          </label>
          <button className="btn" type="submit" disabled={busy}>{busy ? 'Criando…' : 'Criar código e entrar'}</button>
        </form>
      </div>
    );
  }

  /* ---------------- Login do admin ---------------- */
  if (!logged) {
    return (
      <div className="page">
        <form className="card" onSubmit={verify}>
          <h2>🔐 Área do administrador</h2>
          <p className="muted">Digite o código do administrador para aprovar fornecedores e gerenciar categorias.</p>
          {error && <div className="alert alert--err">{error}</div>}
          <label className="field">
            <span>Código do administrador</span>
            <input type="password" value={code} onChange={(e) => setCode(e.target.value)} required />
          </label>
          <button className="btn" type="submit" disabled={busy}>{busy ? 'Verificando…' : 'Entrar'}</button>
        </form>
      </div>
    );
  }

  const pending = suppliers.filter((s) => s.status === 'pendente');
  const active = suppliers.filter((s) => s.status === 'ativo');
  const refused = suppliers.filter((s) => s.status === 'recusado');
  // Resumo dos pagamentos mensais (só planos pagos ativos): o Leandro
  // vê de relance quantos estão em dia e quantos estão atrasados.
  const paidSuppliers = active.filter((s) => (s.plan || 'free') !== 'free');
  const paidOkCount = paidSuppliers.filter((s) => paymentState(s).kind === 'ok').length;
  const paidOverdueCount = paidSuppliers.length - paidOkCount;

  /* ---------------- Painel ---------------- */
  return (
    <div className="page">
      <div className="card">
        <h2>Painel do administrador</h2>
        <p className="muted">{pending.length} pendente(s) • {active.length} ativo(s) • {refused.length} recusado(s) • {clients.length} cliente(s)</p>
        {paidSuppliers.length > 0 && (
          <p className="small" style={{ marginTop: 6 }}>
            💳 Pagamentos mensais: <b style={{ color: '#065f46' }}>✅ {paidOkCount} em dia</b>
            {paidOverdueCount > 0 && (
              <> • <b style={{ color: '#991b1b' }}>🔴 {paidOverdueCount} atrasado(s)</b></>
            )}
          </p>
        )}
        <button className="linklike" type="button" onClick={logout}>Sair</button>
      </div>

      <div className="tabs" role="tablist" aria-label="Seções do painel">
        {([
          ['fornecedores', `🏪 Fornecedores (${pending.length + active.length})`],
          ['clientes', `👥 Clientes (${clients.length})`],
          ['categorias', `🗂️ Categorias (${categories.length})`],
          ['planos', '💳 Planos e pagamento'],
        ] as [AdminTab, string][]).map(([t, label]) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={tab === t}
            className={tab === t ? 'active' : ''}
            onClick={() => setTab(t)}
          >
            {label}
          </button>
        ))}
      </div>

      {error && <div className="alert alert--err">{error}</div>}
      {ok && <div className="alert alert--ok">{ok}</div>}

      {approved && (
        <div className="card">
          <h3>✅ Código de acesso — {approved.supplierName}</h3>
          <p className="muted">Se o WhatsApp não abriu, copie o código abaixo e envie você mesmo:</p>
          <div className="code-box">{approved.code}</div>
          <div style={{ marginTop: 10 }}>
            <a
              className="btn btn--gold"
              href={waLink(approved.whatsapp, approved.message)}
              target="_blank"
              rel="noreferrer"
              style={{ textDecoration: 'none', textAlign: 'center' }}
            >
              📲 Enviar código pelo WhatsApp
            </a>
          </div>
          <button className="linklike" type="button" onClick={() => setApproved(null)}>Fechar</button>
        </div>
      )}

      {tab === 'planos' && (
      <div className="card">
        <h2>💳 Planos e pagamento (Pix)</h2>
        <p className="muted">Defina os valores dos planos pagos, a chave Pix para recebimento e o WhatsApp que recebe os comprovantes. O plano Gratuito não tem valor. O período de cobrança define por quanto tempo vale cada pagamento (1 mês = mensal).</p>
        <form onSubmit={savePlanSettings}>
          <div className="row">
            <label className="field">
              <span>Plano Básico — valor (R$)</span>
              <input type="text" inputMode="decimal" placeholder="0,00" value={planForm.basic} onChange={(e) => setPlanForm({ ...planForm, basic: e.target.value })} />
            </label>
            <label className="field">
              <span>Plano Completo — valor (R$)</span>
              <input type="text" inputMode="decimal" placeholder="0,00" value={planForm.complete} onChange={(e) => setPlanForm({ ...planForm, complete: e.target.value })} />
            </label>
          </div>
          <div className="row">
            <label className="field">
              <span>Período de cobrança — Básico (meses)</span>
              <input type="number" min={1} max={12} placeholder="1" value={planForm.basicPeriod} onChange={(e) => setPlanForm({ ...planForm, basicPeriod: e.target.value })} />
            </label>
            <label className="field">
              <span>Período de cobrança — Completo (meses)</span>
              <input type="number" min={1} max={12} placeholder="1" value={planForm.completePeriod} onChange={(e) => setPlanForm({ ...planForm, completePeriod: e.target.value })} />
            </label>
          </div>
          <label className="field">
            <span>Chave Pix para recebimento</span>
            <input type="text" placeholder="CPF, CNPJ, e-mail, telefone ou chave aleatória" value={planForm.pixKey} onChange={(e) => setPlanForm({ ...planForm, pixKey: e.target.value })} />
          </label>
          <label className="field">
            <span>WhatsApp do administrador (recebe os comprovantes)</span>
            <input type="tel" placeholder="(00) 00000-0000" value={planForm.adminWhatsapp} onChange={(e) => setPlanForm({ ...planForm, adminWhatsapp: e.target.value })} />
          </label>
          <button className="btn btn--gold" type="submit" disabled={savingPlans}>{savingPlans ? 'Salvando…' : '💾 Salvar configurações'}</button>
        </form>
      </div>
      )}

      {tab === 'fornecedores' && (
      <>
      <div className="card">
        <h2>⏳ Cadastros pendentes</h2>
        {pending.length === 0 && <p className="muted">Nenhum cadastro aguardando aprovação.</p>}
        {pending.map((s) => {
          // Plano na aprovação: o que o admin escolher, ou o que o
          // fornecedor ESCOLHEU no cadastro quando o admin não mudar.
          const chosen = approvePlan[s.id] ?? (s.plan || 'free');
          const value = s.plan === 'basic'
            ? (planSettings?.basicPriceCents || 0)
            : s.plan === 'complete'
              ? (planSettings?.completePriceCents || 0)
              : 0;
          return (
          <div key={s.id} style={{ borderTop: '1px solid var(--line)', paddingTop: 10, marginTop: 10 }}>
            <b>{s.name}</b>
            <p className="small muted">
              {s.whatsapp || 'sem WhatsApp'} • {s.city}/{s.state} • Escopo: {s.scope === 'cidade' ? 'cidade' : 'estado'}
              <br />Plano escolhido: <b>{PLAN_LABELS[s.plan || 'free']}</b>
              {value > 0 && ` • Valor: ${brl(value)}`}
              <br />Pagamento: <b>{PAYMENT_LABELS[s.paymentStatus || 'nao-aplicavel']}</b>
            </p>
            {s.receiptPhoto && (
              <div style={{ marginTop: 8 }}>
                <p className="small">Comprovante enviado:</p>
                <img className="photo-preview" src={s.receiptPhoto} alt="Comprovante de pagamento" />
              </div>
            )}
            <p className="small" style={{ margin: '4px 0 2px' }}>Plano ao aprovar:</p>
            <div className="chip-row">
              {PLANS.map((p) => (
                <button
                  key={p}
                  type="button"
                  className={`chip chip--scope${chosen === p ? ' active' : ''}`}
                  onClick={() => setApprovePlan((prev) => ({ ...prev, [s.id]: p }))}
                >
                  {PLAN_LABELS[p]}
                </button>
              ))}
            </div>
            <p className="small muted">
              {chosen === 'free'
                ? 'Gratuito: só vê pedidos da própria cidade e não vê o WhatsApp do cliente.'
                : chosen === 'basic'
                  ? 'Básico: vê pedidos da cidade e do estado, com o WhatsApp do cliente.'
                  : 'Completo: vê pedidos da cidade, do estado e do Brasil inteiro, com o WhatsApp do cliente.'}
            </p>
            <div style={{ display: 'flex', gap: 8 }}>
              <button className="btn btn--sm" type="button" onClick={() => void approve(s, chosen)} disabled={busy} style={{ flex: 1 }}>
                ✅ Aprovar
              </button>
              <button className="btn btn--danger btn--sm" type="button" onClick={() => void reject(s)}>Recusar</button>
            </div>
          </div>
          );
        })}
      </div>

      <div className="card">
        <h2>✅ Fornecedores ativos</h2>
        {active.length === 0 && <p className="muted">Nenhum fornecedor ativo.</p>}
        {active.map((s) => (
          <div key={s.id} style={{ borderTop: '1px solid var(--line)', paddingTop: 10, marginTop: 10 }}>
            <b>{s.name}</b>
            <p className="small muted">
              {s.whatsapp || 'sem WhatsApp'} • {s.city}/{s.state} • Escopo: {s.scope}
              <br />Código: <code>{s.accessCode}</code>
              <br />Plano: <b>{PLAN_LABELS[s.plan || 'free']}</b>
              {(s.plan === 'basic' || s.plan === 'complete') && (
                <> • Pagamento: <b>{PAYMENT_LABELS[s.paymentStatus || 'aguardando']}</b></>
              )}
            </p>
            {(() => {
              const ps = paymentState(s);
              if (ps.kind === 'free') {
                return (
                  <p style={{ margin: '6px 0' }}>
                    <span className="badge badge--gray">Gratuito — sem mensalidade</span>
                  </p>
                );
              }
              const overdueText =
                ps.kind !== 'overdue'
                  ? ''
                  : ps.daysOverdue === undefined
                    ? 'sem validade registrada'
                    : ps.daysOverdue === 0
                      ? 'venceu hoje'
                      : `vencido há ${ps.daysOverdue} dia(s)`;
              return (
                <p style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', margin: '6px 0' }}>
                  {ps.kind === 'ok' ? (
                    <span className="badge badge--green">✅ Em dia — Pago até {fmtPaidDate(ps.paidUntil)}</span>
                  ) : (
                    <span className="badge badge--red">🔴 Atrasado — {overdueText}</span>
                  )}
                  <button
                    className="btn btn--gold btn--sm"
                    type="button"
                    onClick={() => void confirmPayment(s)}
                    disabled={confirmingPayment === s.id}
                  >
                    {confirmingPayment === s.id ? 'Confirmando…' : '💳 Confirmar pagamento'}
                  </button>
                </p>
              );
            })()}
            {s.receiptPhoto && (
              <div style={{ marginTop: 4, marginBottom: 8 }}>
                <p className="small">Comprovante:</p>
                <img className="photo-preview" src={s.receiptPhoto} alt="Comprovante de pagamento" />
              </div>
            )}
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8 }}>
              <select
                value={planDraft[s.id] ?? (s.plan || 'free')}
                onChange={(e) => setPlanDraft((prev) => ({ ...prev, [s.id]: e.target.value as Plan }))}
                style={{ flex: 1 }}
                aria-label="Plano do fornecedor"
              >
                {PLANS.map((p) => (
                  <option key={p} value={p}>{PLAN_LABELS[p]}</option>
                ))}
              </select>
              <button
                className="btn btn--ghost btn--sm"
                type="button"
                onClick={() => void setPlan(s, planDraft[s.id] ?? (s.plan || 'free'))}
                disabled={savingPlan === s.id || (planDraft[s.id] ?? (s.plan || 'free')) === (s.plan || 'free')}
              >
                {savingPlan === s.id ? 'Salvando…' : 'Salvar plano'}
              </button>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button className="btn btn--ghost btn--sm" type="button" onClick={() => void resend(s)} style={{ flex: 1 }}>
                📲 Reenviar código
              </button>
              <button className="btn btn--danger btn--sm" type="button" onClick={() => void remove(s)}>Remover</button>
            </div>
          </div>
        ))}
      </div>

      {refused.length > 0 && (
        <div className="card">
          <h2>❌ Recusados</h2>
          {refused.map((s) => (
            <div key={s.id} style={{ borderTop: '1px solid var(--line)', paddingTop: 10, marginTop: 10 }}>
              <b>{s.name}</b>
              <p className="small muted">{s.whatsapp || 'sem WhatsApp'} • {s.city}/{s.state}</p>
              <button className="btn btn--danger btn--sm" type="button" onClick={() => void remove(s)}>Remover</button>
            </div>
          ))}
        </div>
      )}
      </>
      )}

      {tab === 'clientes' && (
      <>
      <div className="card">
        <h2>👥 Clientes ({clients.length})</h2>
        <p className="muted">Todos os clientes cadastrados, com o WhatsApp de cada um — toque para chamar quando precisar tirar uma dúvida ou resolver um problema.</p>
        {removingClientChoice && (
          <div className="card" style={{ border: '2px solid var(--danger, #b91c1c)', marginTop: 10 }}>
            <b>Remover {removingClientChoice.name} ({fmtPhone(removingClientChoice.phone)})?</b>
            <p className="small muted">O cadastro e os pedidos do cliente serão apagados. Escolha o que acontece com o número:</p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <button
                className="btn btn--ghost"
                type="button"
                onClick={() => void confirmRemoveClient(false)}
                disabled={removingClient !== null}
              >
                {removingClient === removingClientChoice.id ? 'Removendo…' : '🗑️ Só excluir'}
              </button>
              <p className="small muted" style={{ margin: 0 }}>Só apaga o cadastro — o número NÃO é bloqueado e pode se cadastrar novamente depois.</p>
              <button
                className="btn btn--danger"
                type="button"
                onClick={() => void confirmRemoveClient(true)}
                disabled={removingClient !== null}
              >
                {removingClient === removingClientChoice.id ? 'Removendo…' : '🚫 Excluir e bloquear'}
              </button>
              <p className="small muted" style={{ margin: 0 }}>Apaga o cadastro E bloqueia o número — ele não consegue mais entrar nem se cadastrar até ser desbloqueado.</p>
              <button
                className="btn btn--ghost btn--sm"
                type="button"
                onClick={() => setRemovingClientChoice(null)}
                disabled={removingClient !== null}
              >
                Cancelar
              </button>
            </div>
          </div>
        )}
        {clients.length === 0 && <p className="muted">Nenhum cliente cadastrado ainda.</p>}
        {clients.map((c) => (
          <div key={c.id} style={{ borderTop: '1px solid var(--line)', paddingTop: 10, marginTop: 10 }}>
            <b>{c.name}</b>
            <p className="small muted">
              📱 {fmtPhone(c.phone)} • cadastrado em {fmtPaidDate(c.createdAt)}
              <br />{c.requestsCount ?? 0} pedido(s) de orçamento
            </p>
            <div style={{ display: 'flex', gap: 8 }}>
              <a
                className="btn btn--ghost btn--sm"
                href={waLink(c.phone, 'Olá! Aqui é do Qotta — Orçamento Digital.')}
                target="_blank"
                rel="noreferrer"
                style={{ flex: 1, textDecoration: 'none', textAlign: 'center' }}
              >
                💬 Chamar no WhatsApp
              </a>
              <button
                className="btn btn--danger btn--sm"
                type="button"
                onClick={() => void removeClient(c)}
                disabled={removingClient === c.id}
              >
                {removingClient === c.id ? 'Removendo…' : '🚫 Remover'}
              </button>
            </div>
          </div>
        ))}
      </div>

      <div className="card">
        <h2>🚫 Números bloqueados ({blockedPhones.length})</h2>
        <p className="muted">Clientes removidos: esses números não conseguem entrar nem se cadastrar no aplicativo. Desbloqueie para liberar o número de novo.</p>
        {blockedPhones.length === 0 && <p className="muted">Nenhum número bloqueado.</p>}
        {blockedPhones.map((phone) => (
          <div key={phone} style={{ borderTop: '1px solid var(--line)', paddingTop: 10, marginTop: 10 }}>
            <b>{fmtPhone(phone)}</b>
            <div style={{ marginTop: 6 }}>
              <button
                className="btn btn--ghost btn--sm"
                type="button"
                onClick={() => void unblockClient(phone)}
                disabled={unblockingPhone === phone}
              >
                {unblockingPhone === phone ? 'Liberando…' : '✅ Desbloquear'}
              </button>
            </div>
          </div>
        ))}
      </div>
      </>
      )}

      {tab === 'categorias' && (
      <div className="card">
        <h2>🗂️ Categorias</h2>
        {categories.map((c) => (
          <div key={c.id} style={{ borderTop: '1px solid var(--line)', paddingTop: 10, marginTop: 10 }}>
            {editingCat?.id === c.id ? (
              <form onSubmit={saveEditCategory}>
                <div className="row">
                  <label className="field">
                    <span>Nome</span>
                    <input value={editingCat.name} onChange={(e) => setEditingCat({ ...editingCat, name: e.target.value })} required />
                  </label>
                  <label className="field">
                    <span>Ícone</span>
                    <select value={editingCat.icon} onChange={(e) => setEditingCat({ ...editingCat, icon: e.target.value as CategoryIcon })}>
                      {(Object.keys(CATEGORY_ICONS) as CategoryIcon[]).map((k) => (
                        <option key={k} value={k}>{CATEGORY_ICONS[k]} {k}</option>
                      ))}
                    </select>
                  </label>
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button className="btn btn--sm" type="submit">Salvar</button>
                  <button className="btn btn--ghost btn--sm" type="button" onClick={() => setEditingCat(null)}>Cancelar</button>
                </div>
              </form>
            ) : (
              <>
                <b>{CATEGORY_ICONS[c.icon]} {c.name}</b>{' '}
                {c.visible === false ? (
                  <span className="small" style={{ color: 'var(--amber, #b45309)' }}>🙈 Oculta (só o admin vê)</span>
                ) : (
                  <span className="small" style={{ color: 'var(--green, #15803d)' }}>✅ Visível</span>
                )}
                <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
                  <button className="btn btn--ghost btn--sm" type="button" onClick={() => void toggleCategoryVisibility(c)}>
                    {c.visible === false ? '👁️ Mostrar' : '🙈 Ocultar'}
                  </button>
                  <button className="btn btn--ghost btn--sm" type="button" onClick={() => setEditingCat(c)}>Editar</button>
                  <button className="btn btn--danger btn--sm" type="button" onClick={() => void deleteCategory(c)}>Excluir</button>
                </div>
              </>
            )}
          </div>
        ))}
        <form onSubmit={createCategory} style={{ borderTop: '1px solid var(--line)', paddingTop: 12, marginTop: 12 }}>
          <h3>Nova categoria</h3>
          <div className="row">
            <label className="field">
              <span>Nome</span>
              <input value={catName} onChange={(e) => setCatName(e.target.value)} placeholder="Ex.: Autopeças" required />
            </label>
            <label className="field">
              <span>Ícone</span>
              <select value={catIcon} onChange={(e) => setCatIcon(e.target.value as CategoryIcon)}>
                {(Object.keys(CATEGORY_ICONS) as CategoryIcon[]).map((k) => (
                  <option key={k} value={k}>{CATEGORY_ICONS[k]} {k}</option>
                ))}
              </select>
            </label>
          </div>
          <button className="btn btn--gold" type="submit">➕ Criar categoria</button>
        </form>
      </div>
      )}
    </div>
  );
}
