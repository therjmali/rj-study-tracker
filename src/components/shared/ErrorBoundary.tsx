import { Component, type ReactNode } from 'react';
import { AlertTriangle, Download, History, RefreshCw } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { downloadCrashBackup, getYesterdaySnapshot, restoreYesterdaySnapshot } from '../../lib/crashRecovery';
import type { SnapshotMeta } from '../../platform/snapshots';

interface Props {
  children: ReactNode;
  fallbackTitle?: string;
  /** Small inline fallback for one section of a screen (the rest of the screen keeps working). */
  compact?: boolean;
}

interface State {
  hasError: boolean;
  error: Error | null;
  snapshot: SnapshotMeta | null | undefined;
  restoring: boolean;
  statusMsg: string | null;
}

export default class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, error: null, snapshot: undefined, restoring: false, statusMsg: null };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { hasError: true, error, statusMsg: null };
  }

  componentDidUpdate(_prevProps: Props, prevState: State) {
    if (this.state.hasError && !prevState.hasError && this.state.snapshot === undefined) {
      void getYesterdaySnapshot().then(snap => {
        this.setState({ snapshot: snap });
      });
    }
  }

  handleRetry = () => {
    this.setState({ hasError: false, error: null, statusMsg: null });
  };

  handleExport = () => {
    try {
      const count = downloadCrashBackup();
      this.setState({ statusMsg: `Exported ${count} local storage entries.` });
    } catch {
      this.setState({ statusMsg: 'Could not export backup.' });
    }
  };

  handleRestore = async () => {
    this.setState({ restoring: true, statusMsg: null });
    const res = await restoreYesterdaySnapshot();
    if (res.ok) {
      window.location.reload();
      return;
    }
    this.setState({ restoring: false, statusMsg: res.error || 'Could not restore snapshot.' });
  };

  render() {
    if (this.state.hasError && this.props.compact) {
      return (
        <div role="alert" className="rounded-2xl border border-destructive/15 bg-destructive/5 px-4 py-3 flex items-center gap-3">
          <AlertTriangle className="w-4 h-4 text-destructive/80 shrink-0" />
          <div className="flex-1 min-w-0">
            <p className="text-xs font-bold text-foreground">{this.props.fallbackTitle || 'This section could not load'}</p>
            {this.state.error && <p className="text-xs text-muted-foreground font-mono truncate">{this.state.error.message}</p>}
          </div>
          <Button variant="outline" size="sm" onClick={this.handleRetry} className="min-h-[40px] px-3 text-xs rounded-xl gap-1"><RefreshCw className="w-3.5 h-3.5" /> Retry</Button>
        </div>
      );
    }
    if (this.state.hasError) {
      const snapLabel = this.state.snapshot ? `Restore ${this.state.snapshot.date} copy` : "Restore yesterday's copy";
      return (
        <div className="flex flex-col items-center justify-center py-16 px-6 text-center gap-5">
          <div className="w-16 h-16 rounded-2xl bg-destructive/10 border border-destructive/20 flex items-center justify-center">
            <AlertTriangle className="w-7 h-7 text-destructive" />
          </div>
          <div className="space-y-1.5">
            <h3 className="text-base font-bold text-foreground tracking-tight">
              {this.props.fallbackTitle || 'Something went wrong'}
            </h3>
            <p className="text-xs text-muted-foreground max-w-xs mx-auto leading-relaxed">
              Your data is preserved on this device. You can retry, export a backup, or restore a daily snapshot.
            </p>
            {this.state.error && (
              <p className="text-xs text-muted-foreground font-mono mt-2 max-w-xs mx-auto break-words">
                {this.state.error.message}
              </p>
            )}
            {this.state.statusMsg && (
              <p className="text-xs font-semibold text-primary mt-1">{this.state.statusMsg}</p>
            )}
          </div>
          <div className="flex flex-wrap justify-center gap-2">
            <Button variant="outline" size="sm" onClick={this.handleRetry}
              className="gap-1.5 text-xs rounded-xl min-h-[44px] px-4">
              <RefreshCw className="w-3.5 h-3.5" /> Try Again
            </Button>
            <Button variant="outline" size="sm" onClick={this.handleExport}
              className="gap-1.5 text-xs rounded-xl min-h-[44px] px-4">
              <Download className="w-3.5 h-3.5" /> Export my data
            </Button>
            <Button variant="outline" size="sm" onClick={this.handleRestore} disabled={this.state.restoring}
              className="gap-1.5 text-xs rounded-xl min-h-[44px] px-4">
              <History className="w-3.5 h-3.5" /> {this.state.restoring ? 'Restoring…' : snapLabel}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => window.location.reload()}
              className="text-xs rounded-xl min-h-[44px] px-4 text-muted-foreground">
              Reload Page
            </Button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
