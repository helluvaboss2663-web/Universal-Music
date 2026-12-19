import { Component, type ErrorInfo, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { installTauriApiBridge } from './lib/tauriBridge';
import './index.css';

installTauriApiBridge();

interface BoundaryState {
  error: Error | null;
}

class AppErrorBoundary extends Component<{ children: ReactNode }, BoundaryState> {
  state: BoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): BoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Universal Music render error:', error, info);
  }

  private handleResetAndReload = () => {
    try {
      const keysToClear = [
        'um_appearance_v1',
        'um_audio_v1',
        'um_recently_played_v1',
        'um_favorites_v1',
        'um_playlists_v1',
        'um_history_v1',
        'um_saved_searches_v1',
        'um_enabled_platforms_v1',
      ];
      for (const k of keysToClear) {
        localStorage.removeItem(k);
      }
    } catch {
      // Ignore storage errors
    }
    window.location.reload();
  };

  render() {
    if (!this.state.error) {
      return this.props.children;
    }

    return (
      <div className="min-h-screen w-full bg-[#090b0f] text-zinc-100 flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-2xl border border-white/15 bg-white/[0.04] p-6 space-y-4 shadow-2xl">
          <h1 className="text-lg font-bold text-white">
            Universal Music konnte nicht geladen werden
          </h1>
          <p className="text-sm text-zinc-300 leading-relaxed">
            Ein unerwarteter Fehler im Browser ist aufgetreten. Du kannst die Seite neu laden oder gespeicherte lokale Daten zurücksetzen.
          </p>
          <div className="rounded-lg bg-black/40 border border-white/10 p-3 text-xs text-rose-300 font-mono break-words">
            {this.state.error.message || 'Unbekannter Fehler'}
          </div>
          <div className="flex flex-wrap gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 rounded-lg bg-[#1db954] text-[#090b0f] text-xs font-semibold hover:brightness-110"
            >
              Neu laden
            </button>
            <button
              type="button"
              onClick={this.handleResetAndReload}
              className="px-4 py-2 rounded-lg border border-white/20 text-xs font-medium text-zinc-200 hover:bg-white/10"
            >
              Cache zurücksetzen &amp; neu laden
            </button>
          </div>
        </div>
      </div>
    );
  }
}

createRoot(document.getElementById('root')!).render(
  <AppErrorBoundary>
    <App />
  </AppErrorBoundary>,
);
