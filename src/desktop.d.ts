import type { Action, Language, Timer } from './timer';

export type Projection = {
  timer: Pick<Timer, 'id' | 'mode' | 'status' | 'deadline' | 'remaining' | 'total'>;
  language: Language;
  focusMinutes: number;
};
export type Shortcut = 'timer' | 'window' | 'mini';
export type Preferences = {
  menuBar: boolean; keepRunning: boolean; mini: boolean; menuOnly: boolean; login: boolean; hotkeys: boolean;
  keys: Record<Shortcut, string>;
};
export type DesktopProblem = 'shortcutInvalid' | 'shortcutUnavailable' | 'loginUnavailable' | 'desktopSaveFailed';
export type PreferenceState = { prefs: Preferences; problem?: DesktopProblem };
export type CompactAction = Extract<Action, { type: 'primary' | 'mode' | 'end' | 'reset' | 'skip' }>;

declare global {
  interface Window {
    focusSpaceDesktop?: {
      platform: 'darwin' | 'win32';
      showNotification(title: string, body: string): void;
      setTaskComposition(active: boolean): void;
      publish(projection: Projection): void;
      dataFile(operation: 'csv' | 'backup' | 'restore' | 'folder', contents?: string): Promise<boolean>;
      getPreferences(): Promise<PreferenceState>;
      savePreferences(value: Preferences): Promise<{ error?: DesktopProblem }>;
      onPreferences(callback: (state: PreferenceState) => void): () => void;
      onWake(callback: () => void): () => void;
      onVisibility(callback: (visible: boolean) => void): () => void;
      onAction(callback: (action: CompactAction) => void): () => void;
      onSettings(callback: () => void): () => void;
      onTransfer(callback: (operation: 'import' | 'export' | 'validate', payload?: string) => string | boolean | Promise<boolean>): () => void;
    };
    focusSpaceCompact?: {
      onProjection(callback: (projection: Projection) => void): () => void;
      onPreferences(callback: (state: PreferenceState) => void): () => void;
      onShown(callback: () => void): () => void;
      intent(action: CompactAction): void;
      command(action: 'open' | 'settings' | 'quit' | 'dismiss' | 'mini'): void;
      resize(height: number): void;
    };
  }
}
