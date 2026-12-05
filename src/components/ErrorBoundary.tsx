import { Component } from 'react';
import type { ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
}

/**
 * Error boundary: se qualquer parte da tela quebrar durante a
 * renderização, mostra uma mensagem amigável com botão de recarregar
 * em vez de deixar a tela toda em branco.
 */
export default class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: unknown): void {
    // eslint-disable-next-line no-console
    console.error('Qotta — erro na tela:', error);
  }

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div className="app">
          <header className="topbar">
            <div>
              <b>QOTTA</b>
              <span>Orçamento Digital</span>
            </div>
          </header>
          <main>
            <div className="page">
              <div className="card">
                <h2>Ops, alguma coisa deu errado 😕</h2>
                <p className="muted">
                  Não consegui carregar o app. Verifique a conexão com a internet e tente de novo.
                </p>
                <button
                  type="button"
                  className="btn-3d"
                  onClick={() => window.location.reload()}
                >
                  Recarregar o app
                </button>
              </div>
            </div>
          </main>
        </div>
      );
    }
    return this.props.children;
  }
}
