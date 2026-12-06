import { useEffect, useState } from 'react';
import { api, CATEGORY_ICONS } from './lib/api';
import type { Category } from './lib/api';
import { clickSound } from './lib/local';
import { LOGO_QOTTA, HERO_QOTTA } from './assets/brandImages';
import ClientApp from './components/ClientApp';
import SupplierApp from './components/SupplierApp';
import AdminApp from './components/AdminApp';
import InstallBanner from './components/InstallBanner';

type Tab = 'inicio' | 'cliente' | 'fornecedor' | 'admin';

const TABS: Tab[] = ['inicio', 'cliente', 'fornecedor', 'admin'];
const TAB_KEY = 'qotta_tab';

/** Aba lida da URL (#/cliente, #/fornecedor, #/admin). */
function tabFromHash(): Tab | null {
  const h = window.location.hash.replace(/^#\/?/, '').split('/')[0];
  return (TABS as string[]).includes(h) ? (h as Tab) : null;
}

/** Aba lembrada no aparelho (reserva, caso a URL venha sem hash). */
function tabFromStorage(): Tab | null {
  try {
    const t = localStorage.getItem(TAB_KEY);
    return (TABS as string[]).includes(t || '') ? (t as Tab) : null;
  } catch {
    return null;
  }
}

function hashFor(t: Tab): string {
  return t === 'inicio' ? '' : `#/${t}`;
}

interface Banner {
  message: string;
  sub: string;
  target: Tab;
}

export default function App() {
  // A aba ativa sobrevive ao refresh: ela é restaurada da URL
  // (#/cliente, #/fornecedor, #/admin) ou, como reserva, do aparelho.
  // Antes ela vivia só no estado do React, então atualizar a página
  // sempre voltava para a home — mesmo com a sessão ainda válida.
  const [tab, setTab] = useState<Tab>(() => tabFromHash() ?? tabFromStorage() ?? 'inicio');
  const [categories, setCategories] = useState<Category[]>([]);
  const [categoriesError, setCategoriesError] = useState<string | null>(null);
  const [banner, setBanner] = useState<Banner | null>(null);
  const [clientBadge, setClientBadge] = useState(0);
  const [supplierBadge, setSupplierBadge] = useState(0);

  function loadCategories() {
    setCategoriesError(null);
    void api
      .listCategories()
      .then((r) => setCategories(Array.isArray(r.categories) ? r.categories : []))
      .catch((err) => {
        setCategoriesError(err instanceof Error ? err.message : 'Não consegui carregar as categorias.');
      });
  }

  // Mantém a aba sincronizada com a URL: voltar/avançar do navegador
  // e edição manual do hash também trocam de aba. Na abertura, se a
  // URL veio sem hash mas o aparelho lembra uma aba, restaura ela.
  useEffect(() => {
    if (!tabFromHash()) {
      const remembered = tabFromStorage();
      if (remembered && remembered !== 'inicio') {
        window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#/${remembered}`);
      }
    }
    const sync = () => {
      const t = tabFromHash();
      if (t) setTab(t);
    };
    window.addEventListener('hashchange', sync);
    window.addEventListener('popstate', sync);
    return () => {
      window.removeEventListener('hashchange', sync);
      window.removeEventListener('popstate', sync);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Seed inicial + categorias (uma única vez por abertura).
  useEffect(() => {
    void api.seed().catch(() => {});
    loadCategories();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Recarrega as categorias quando volta para o início (o admin pode
  // ter criado uma categoria nova — ela aparece na hora).
  useEffect(() => {
    if (tab === 'inicio') {
      loadCategories();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  // Som de clique: listener global de pointerdown que toca um clique
  // curto e suave via WebAudio em elementos de botão, ignorando
  // desabilitados.
  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      const el = (e.target as HTMLElement).closest('button, a, input[type="submit"], select, .chip');
      if (!el) return;
      if ((el as HTMLButtonElement).disabled) return;
      clickSound();
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, []);

  function onAlert(message: string, sub: string, target: Tab) {
    setBanner({ message, sub, target });
    window.setTimeout(() => setBanner(null), 12_000);
  }

  function goTo(t: Tab) {
    setTab(t);
    try {
      localStorage.setItem(TAB_KEY, t);
    } catch {
      /* sem armazenamento no aparelho — a URL continua valendo */
    }
    const h = hashFor(t);
    if (window.location.hash !== h) {
      window.history.pushState(null, '', `${window.location.pathname}${window.location.search}${h}`);
    }
    if (t === 'cliente') setClientBadge(0);
    if (t === 'fornecedor') setSupplierBadge(0);
    setBanner(null);
    window.scrollTo({ top: 0 });
  }

  return (
    <div className="app">
      {banner && (
        <div className="alert-banner" role="alert">
          <span style={{ fontSize: 28 }}>🔔</span>
          <div>
            <b>{banner.message}</b>
            <span>{banner.sub}</span>
          </div>
          <button type="button" onClick={() => goTo(banner.target)}>Ver agora</button>
        </div>
      )}

      <header className="topbar">
        <img src={LOGO_QOTTA} alt="Qotta" />
        <div>
          <b>QOTTA</b>
          <span>Orçamento Digital</span>
        </div>
      </header>

      {tab === 'inicio' && (
        <main>
          <section className="hero">
            <img className="logo" src={LOGO_QOTTA} alt="Logo Qotta" />
            <h1>QOTTA</h1>
            <p className="slogan">Orçamento Digital</p>
            <img className="art" src={HERO_QOTTA} alt="Qotta — mande a foto e receba vários orçamentos" />
            <h2>Mande a foto e receba vários orçamentos</h2>
            <p>Um pedido, várias empresas orçando pra você. Sem ligar pra ninguém.</p>
          </section>

          <div className="page">
            <div className="steps">
              <div className="step"><b>📷</b>1. Tire a foto</div>
              <div className="step"><b>✍️</b>2. Descreva o que precisa</div>
              <div className="step"><b>💰</b>3. Compare e escolha</div>
            </div>

            <div className="card">
              <h2>O que você está procurando?</h2>
              {categoriesError ? (
                <div>
                  <p className="muted">{categoriesError}</p>
                  <button type="button" className="btn-3d-sm" onClick={loadCategories}>
                    Tentar novamente
                  </button>
                </div>
              ) : (
                <>
                  {categories.length === 0 && <p className="muted">Carregando categorias…</p>}
                  <div className="cat-list">
                    {categories.map((c) => (
                      <button key={c.id} type="button" className="cat-item" onClick={() => goTo('cliente')}>
                        <b>{CATEGORY_ICONS[c.icon]}</b>
                        {c.name}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>

            <div className="chooser" style={{ padding: 0 }}>
              <button className="choice choice--client" type="button" onClick={() => goTo('cliente')}>
                <h2>🙋 Sou cliente</h2>
                <p>Pedir um orçamento com foto e descrição.</p>
              </button>
              <button className="choice choice--supplier" type="button" onClick={() => goTo('fornecedor')}>
                <h2>🏪 Sou fornecedor</h2>
                <p>Receber pedidos de orçamento e responder com preço.</p>
              </button>
            </div>
          </div>
        </main>
      )}

      {tab === 'cliente' && (
        <ClientApp
          categories={categories}
          onAlert={(m, s) => onAlert(m, s, 'cliente')}
          setBadge={setClientBadge}
        />
      )}
      {tab === 'fornecedor' && (
        <SupplierApp
          categories={categories}
          onAlert={(m, s) => onAlert(m, s, 'fornecedor')}
          setBadge={setSupplierBadge}
        />
      )}
      {tab === 'admin' && <AdminApp />}

      <InstallBanner />

      <nav className="tabbar" aria-label="Navegação principal">
        <button type="button" className={tab === 'inicio' ? 'active' : ''} onClick={() => goTo('inicio')}>
          🏠<br />Início
        </button>
        <button type="button" className={tab === 'cliente' ? 'active' : ''} onClick={() => goTo('cliente')}>
          📋<br />Pedir orçamento
          {clientBadge > 0 && <span className="dot">{clientBadge}</span>}
        </button>
        <button type="button" className={tab === 'fornecedor' ? 'active' : ''} onClick={() => goTo('fornecedor')}>
          🏪<br />Fornecedor
          {supplierBadge > 0 && <span className="dot">{supplierBadge}</span>}
        </button>
        <button type="button" className={tab === 'admin' ? 'active' : ''} onClick={() => goTo('admin')}>
          🔐<br />Admin
        </button>
      </nav>
    </div>
  );
}
