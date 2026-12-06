import { useEffect, useRef, useState } from 'react';
import { LOGO_QOTTA } from '../assets/brandImages';

const DISMISSED_KEY = 'qotta_install_dismissed';
const INSTALLED_KEY = 'qotta_install_installed';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

function storageGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function storageSet(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* sem armazenamento no aparelho — o banner pode reaparecer */
  }
}

function isStandalone(): boolean {
  if (window.matchMedia('(display-mode: standalone)').matches) return true;
  return (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
}

function isIOS(): boolean {
  return /iphone|ipad|ipod/i.test(window.navigator.userAgent) && !isStandalone();
}

/**
 * Banner "Baixar aplicativo": aparece UMA ÚNICA VEZ por aparelho.
 * - Android/Chrome: usa o beforeinstallprompt do navegador; o botão
 *   dispara o prompt nativo de instalação.
 * - iPhone/Safari: não há prompt nativo; mostra a instrução de instalar
 *   por Compartilhar → Adicionar à Tela de Início.
 * Depois de fechar ou de instalar, nunca mais aparece (localStorage).
 * Não cobre a navegação: fica fixo acima da barra inferior, com X.
 */
export default function InstallBanner() {
  const [visible, setVisible] = useState(false);
  const deferredPrompt = useRef<BeforeInstallPromptEvent | null>(null);
  const timer = useRef<number | null>(null);
  const ios = isIOS();

  useEffect(() => {
    // Já instalado (ou aberto a partir do ícone) ou já dispensado: nada.
    if (isStandalone()) return;
    if (storageGet(DISMISSED_KEY) || storageGet(INSTALLED_KEY)) return;

    const showSoon = () => {
      if (timer.current !== null) return;
      timer.current = window.setTimeout(() => setVisible(true), 1500);
    };

    const onBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      deferredPrompt.current = e as BeforeInstallPromptEvent;
      showSoon();
    };

    const onAppInstalled = () => {
      storageSet(INSTALLED_KEY, '1');
      setVisible(false);
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt);
    window.addEventListener('appinstalled', onAppInstalled);

    // iPhone não dispara beforeinstallprompt: mostra a instrução.
    if (ios) showSoon();

    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt);
      window.removeEventListener('appinstalled', onAppInstalled);
      if (timer.current !== null) window.clearTimeout(timer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function dismiss() {
    storageSet(DISMISSED_KEY, '1');
    setVisible(false);
  }

  async function install() {
    const promptEvent = deferredPrompt.current;
    if (promptEvent) {
      try {
        await promptEvent.prompt();
        const choice = await promptEvent.userChoice;
        if (choice.outcome === 'accepted') {
          storageSet(INSTALLED_KEY, '1');
        } else {
          storageSet(DISMISSED_KEY, '1');
        }
      } catch {
        storageSet(DISMISSED_KEY, '1');
      }
      deferredPrompt.current = null;
      setVisible(false);
      return;
    }
    // Sem prompt nativo (ex.: iPhone): só fecha — a instrução já foi lida.
    dismiss();
  }

  if (!visible) return null;

  return (
    <div className="install-banner" role="dialog" aria-label="Baixar o aplicativo Qotta">
      <img src={LOGO_QOTTA} alt="Qotta" />
      <div className="install-banner-text">
        <b>Baixe o aplicativo Qotta</b>
        {ios ? (
          <span>
            Toque em <b>Compartilhar</b> e depois em <b>Adicionar à Tela de Início</b> para instalar.
          </span>
        ) : (
          <span>Instale no seu celular e peça orçamentos sem abrir o navegador.</span>
        )}
      </div>
      <button type="button" className="btn btn--gold btn--sm install-banner-install" onClick={install}>
        {ios ? 'Entendi' : 'Baixar aplicativo'}
      </button>
      <button type="button" className="install-banner-close" onClick={dismiss} aria-label="Fechar">
        ✕
      </button>
    </div>
  );
}
