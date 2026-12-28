import { ipcMain } from 'electron';
import type { HarnessConfig, VoiceLocalModelId } from '../core/types';
import type { VoiceService } from '../core/voiceService';

export interface VoiceIpcDeps {
  getVoiceService: () => VoiceService;
  getConfig: () => HarnessConfig;
}

export function registerVoiceIpc(deps: VoiceIpcDeps): void {
  const { getVoiceService, getConfig } = deps;

  ipcMain.handle('voice:getStatus', (_event, modelId?: VoiceLocalModelId) => {
    const id = modelId ?? getConfig().voice?.localModel ?? 'base';
    return getVoiceService().getLocalStatus(id);
  });

  ipcMain.handle('voice:downloadLocal', (_event, modelId?: VoiceLocalModelId) => {
    const id = modelId ?? getConfig().voice?.localModel ?? 'base';
    return getVoiceService().downloadLocalAssets(id);
  });

  ipcMain.handle('voice:cancelDownload', () => {
    getVoiceService().cancelDownload();
    return { ok: true };
  });

  ipcMain.handle('voice:deleteLocalModel', (_event, modelId?: VoiceLocalModelId) => {
    const id = modelId ?? getConfig().voice?.localModel ?? 'base';
    return getVoiceService().deleteLocalModel(id);
  });

  ipcMain.handle(
    'voice:transcribe',
    async (
      _event,
      opts: { wavBase64: string; language?: 'auto' | 'zh' | 'en' | 'ja' }
    ) => {
      const buf = Buffer.from(opts.wavBase64, 'base64');
      return getVoiceService().transcribe(buf, getConfig(), { language: opts.language });
    }
  );
}
