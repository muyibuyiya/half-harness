import type { HarnessConfig } from './types';

type Preferences = Pick<HarnessConfig, 'askBeforeBackground' | 'minimizeToTray'>;

// Closing the window and quitting the app are distinct, even with a tray icon.
export function closeAction(config: Preferences, busy: boolean, quitting: boolean) {
  if (quitting) return 'close';
  if (busy && config.askBeforeBackground !== false) return 'ask';
  if (config.minimizeToTray) return 'hide';
  return busy ? 'requestQuit' : 'close';
}
export function exitAction(committing: boolean, busy: boolean) {
  if (committing) return 'wait';
  return busy ? 'confirm' : 'exit';
}
