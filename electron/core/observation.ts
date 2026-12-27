import { ForegroundSession } from './foregroundSession';
import { resolveInstantAction } from './computerAppNotes';
import { runLocalWindowsOcr } from './computerCoordinates';
import { ScopedFrameRingCache } from './computerFrameCache';
import { ComputerOverlayController } from './computerOverlay';
import { ComputerPolicyManager } from './computerPolicy';
import { isSensitivePrivacyWindow } from './computerRedact';
import type { ActionResult, OcrBox } from '../../shared/computer';
import type { ControlSession, inspectWindow } from './windowsControls';
import { randomUUID } from 'node:crypto';
import type { DesktopCapturerSource } from 'electron';
import { assistantRoute } from '../../shared/assistantModels';
import type { LocalPreview, ObservationTarget, SourceKind } from '../../shared/computer';
import type { AssistantService } from './assistantModels';
import type { HarnessConfig, WorkspaceStoreData } from './types';

interface Dependencies {
  sources: (kind: SourceKind, size: number) => Promise<DesktopCapturerSource[]>;
  config: () => HarnessConfig;
  store: () => WorkspaceStoreData;
  assistant: Pick<AssistantService, 'run' | 'cancel'>;
  stopped: (id: string) => void;
  inspect?: typeof inspectWindow;
  armStop?: (takeover: () => void, handingOff: () => boolean, movingCursor: () => boolean) => (() => void) | undefined;
  foreground?: () => boolean;
}

interface Session {
  id: string;
  kind: SourceKind;
  target: ObservationTarget;
  binding: string;
  timer: NodeJS.Timeout;
  choices: Map<string, { id: string; name: string; display: string }>;
  image?: string;
  window?: { id: string; name: string; display: string };
  controller?: AbortController;
  controls?: ControlSession;
  round: number;
  canContinue?: boolean;
  lease?: ForegroundSession;
  cost?: number;
  executing?: boolean;
  disarm?: () => void;
  request?: string;
}

// The picker, local preview and one model request are separate user actions.
// No native window identifiers leave this process. No recurring capture.
export class Observation {
  private active?: Session;
  readonly frameCache = new ScopedFrameRingCache(8);
  readonly overlay = new ComputerOverlayController();
  readonly policy = new ComputerPolicyManager();
  constructor(private deps: Dependencies) {}

  private resolve(target: ObservationTarget) {
    const route = assistantRoute(this.deps.config(), 'vision');
    if (
      !route ||
      route.model !== target?.vision?.model ||
      route.endpoint.id !== target.vision.endpointId ||
      !target.paneId
    )
      return;
    const store = this.deps.store();
    const conv = store.conversations.find((c) => c.id === target.cid && !c.archived);
    const pane = conv?.panes.find((p) => p.id === target.paneId);
    if (target.cid !== null && (target.cid !== store.activeConversationId || !pane || pane.temporary)) return;
    const { endpoint, model } = route;
    const host = new URL(endpoint.baseUrl).host;
    return {
      receiver: [endpoint.name, model, host].join(' · '),
      binding: JSON.stringify([
        endpoint.name,
        endpoint.baseUrl,
        endpoint.protocol,
        endpoint.apiKey,
        conv?.projectId,
        pane?.endpointId,
        pane?.model
      ])
    };
  }

  private valid(session: Session) {
    return this.active === session && this.resolve(session.target)?.binding === session.binding;
  }

  stop(id = this.active?.id) {
    const session = this.active;
    if (!session || session.id !== id) return;
    this.active = undefined;
    clearTimeout(session.timer);
    session.choices.clear();
    session.lease?.stop();
    session.controller?.abort();
    session.disarm?.();
    session.disarm = undefined;
    session.image = undefined;
    this.frameCache.clear();
    this.overlay.reset();
    this.policy.revokeAll();
    if (session.request) this.deps.assistant.cancel(session.request);
    this.deps.stopped(session.id);
  }

  instantSuggest(id: string, goal: string): number | null {
    const session = this.active;
    if (!session || session.id !== id || !session.controls || !this.valid(session)) return null;
    return resolveInstantAction(goal, session.controls.menu);
  }

  activeWindowBounds(id: string) {
    const session = this.active;
    if (!session || session.id !== id || !session.controls || !this.valid(session)) return null;
    return session.controls.menu.bounds ?? null;
  }

  async ocr(id: string, locale: string): Promise<OcrBox[]> {
    const session = this.active;
    if (!session || session.id !== id || !session.image || !this.valid(session)) return [];
    const base64 = session.image.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '');
    const lang = locale === 'ja-JP' ? 'ja' : locale === 'en-US' ? 'en-US' : locale === 'zh-TW' ? 'zh-Hant-TW' : 'zh-Hans-CN';
    return runLocalWindowsOcr(base64, lang);
  }

  async list(id: string, kind: SourceKind, target: ObservationTarget) {
    if (!id || typeof id !== 'string' || id.length > 80 || (kind !== 'window' && kind !== 'screen'))
      return null;
    if (target?.permission !== undefined && !['observe','step','scroll','foreground','pointer'].includes(target.permission)) return null;
    const route = this.resolve(target);
    if (!route) return null;
    this.stop();
    const session: Session = {
      id,
      kind,
      target,
      binding: route.binding,
      round: 1,
      choices: new Map(),
      timer: setTimeout(() => this.stop(id), 120_000)
    };
    this.active = session;
    const sources = await this.deps.sources(kind, 0);
    if (!this.valid(session)) return null;
    return sources
      .filter((s) => s.id.startsWith(kind + ':') && s.name && !isSensitivePrivacyWindow(s.name))
      .map((source) => {
        const token = randomUUID();
        session.choices.set(token, { id: source.id, name: source.name, display: source.display_id });
        return { token, label: source.name.slice(0, 200) };
      });
  }

  async preview(id: string, token: string): Promise<LocalPreview | null> {
    const session = this.active;
    const choice = session?.choices.get(token);
    if (!session || id !== session.id || !choice || !this.valid(session)) return null;
    session.choices.clear();
    if (session.kind === 'screen') {
      // Give the user time to switch away from the picker. Never minimize or hide HH.
      await new Promise((resolve) => setTimeout(resolve, 3000));
      if (!this.valid(session)) return null;
    }
    // Electron enumerates thumbnails by type. Encode only the exact selected source.
    const sources = await this.deps.sources(session.kind, 1536);
    if (!this.valid(session)) return null;
    const match = sources.find(
      (s) => s.id === choice.id && s.name === choice.name && s.display_id === choice.display
    );
    if (!match || match.thumbnail.isEmpty()) return null;
    const bytes = match.thumbnail.toJPEG(90);
    if (!bytes.length || bytes.length > 8_000_000) return null;
    if (session.kind === 'window') session.window = choice;
    session.image = 'data:image/jpeg;base64,' + bytes.toString('base64');
    return { image: session.image, receiver: this.resolve(session.target)!.receiver };
  }

  private releaseControls(session: Session) {
    session.controller?.abort();
    session.controls = undefined;
    session.controller = undefined;
  }

  async controls(id: string) {
    const session = this.active;
    if (
      !this.deps.inspect ||
      !session ||
      session.id !== id ||
      !session.image ||
      !session.window ||
      session.target.permission === 'observe' ||
      session.controller ||
      !this.valid(session)
    )
      return null;
    session.controller = new AbortController();
    const controls = await this.deps.inspect(session.window, session.controller.signal, session.target.permission);
    if (!controls || !this.valid(session)) {
      session.controller.abort();
      return null;
    }
    session.controls = controls;
    if (session.target.permission === 'scroll') {
      const indices = controls.menu.controls.flatMap((c, i) =>
        ForegroundSession.allowed('scroll', c.action, 1, session.round) ? [i] : []);
      if (!indices.length) {
        this.releaseControls(session);
        return null;
      }
      session.controls = {
        identity: controls.identity,
        menu: { ...controls.menu, controls: indices.map(i => controls.menu.controls[i]) },
        execute: (i, text, count, permit) => controls.execute(indices[i], text, count, permit)
      };
    }
    return session.controls.menu;
  }

  async suggest(id: string, goal: string) {
    const session = this.active;
    if (
      !session ||
      session.id !== id ||
      !session.controls ||
      session.target.permission === 'foreground' || session.target.permission === 'pointer' ||
      !session.image ||
      session.executing ||
      !this.valid(session) ||
      typeof goal !== 'string' ||
      !goal.trim() ||
      goal.length > 300
    )
      return null;
    const dataUrl = session.image;
    session.image = undefined;
    const { cid, paneId, vision } = session.target;
    const { controls } = session.controls.menu;
    session.request = randomUUID();
    try {
      const response = await this.deps.assistant.run(
        {
          id: session.request,
          kind: 'vision',
          cid,
          paneId,
          target: vision,
          locale: 'en-US',
          images: [{ id: 'frame', name: 'frame.jpg', mimeType: 'image/jpeg', dataUrl }]
        },
        { goal, controls: controls.map(({ action, x, y }) => ({ action, x, y })) }
      );
      if (!this.valid(session)) return null;
      const result = JSON.parse(response);
      return result &&
        Object.keys(result).length === 1 &&
        Number.isInteger(result.index) &&
        controls[result.index]
        ? (result.index as number)
        : null;
    } catch {
      return null;
    } finally {
      session.request = undefined;
    }
  }

  // Only an issued action unlocks a new local preview. Never resend the previous image.
  async next(id: string, round: number) {
    const s = this.active;
    if (!s || s.id !== id || !s.canContinue || s.round !== round || round + (s.cost ?? 1) > 8 ||
        !s.window || !s.controls?.identity || !this.valid(s) || !this.deps.foreground?.()) return null;
    s.canContinue = false;
    const identity = s.controls.identity;
    const source = s.window;
    const token = randomUUID();
    s.choices.set(token, source);
    const preview = await this.preview(id, token);
    if (!preview || !this.valid(s) || !this.deps.foreground?.()) return null;
    this.releaseControls(s);
    const menu = await this.controls(id);
    const refreshed = s.controls;
    if (!menu || !this.valid(s) || !this.deps.foreground?.() || refreshed?.identity !== identity) {
      this.releaseControls(s);
      s.image = undefined;
      return null;
    }
    s.round += s.cost ?? 1;
    s.cost = undefined;
    s.executing = false;
    return { preview, menu };
  }

  async execute(id: string, index: number, text: string, round = 1, count = 1): Promise<ActionResult> {
    const session = this.active;
    if (
      !session ||
      session.id !== id ||
      !session.controls ||
      !session.controller ||
      session.executing ||
      session.round !== round ||
      session.request ||
      !this.valid(session) ||
      !Number.isInteger(index)
    )
      return 'blocked';
    const choice = session.controls.menu.controls[index];
    if (
      !choice ||
      !ForegroundSession.allowed(session.target.permission ?? 'step', choice.action, count, round) ||
      typeof text !== 'string' ||
      (choice.action === 'type'
        ? !text.trim() || text.length > 240 || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(text)
        : text !== '')
    )
      return 'blocked';
    // Never queue a second operation, even if the first one fails or times out.
    session.executing = true;
    session.image = undefined;
    const lease = session.lease = new ForegroundSession(count,
      () => this.valid(session) && !!this.deps.foreground?.(), session.controller);
    let issued = false;
    try {
      session.disarm = this.deps.armStop?.(
        () => lease.takeover(), () => lease.handingOff,
        () => lease.handingOff && choice.action === 'hover'
      );
      if (!session.disarm) return 'shortcut';
      const { signal } = session.controller;
      if (signal.aborted) return 'blocked';
      await new Promise<void>((done) => {
        const handle = setTimeout(done, 3000);
        signal.addEventListener(
          'abort',
          () => {
            clearTimeout(handle);
            done();
          },
          { once: true }
        );
      });
      if (lease.paused && this.valid(session)) {
        session.canContinue = true;
        return 'paused';
      }
      if (!lease.dispatch(session.target.permission === 'foreground' || session.target.permission === 'pointer')) return 'blocked';
      issued = true;
      session.cost = count;
      const result = count === 1 ? await session.controls.execute(index, text)
        : await session.controls.execute(index, text, count, () => lease.dispatch());
      session.canContinue = result === 'issued' && this.valid(session);
      return result;
    } catch {
      return issued ? 'uncertain' : 'blocked';
    } finally {
      session.disarm?.();
      session.disarm = undefined;
      lease.stop();
    }
  }

  async describe(id: string, locale: string) {
    const session = this.active;
    if (!session || session.id !== id || session.controller || !session.image || !this.valid(session))
      return '';
    // Approval consumes the preview. Inference has its own timeout. The user may
    // spend as long as needed reviewing text without losing edits.
    clearTimeout(session.timer);
    const dataUrl = session.image;
    session.image = undefined;
    const { cid, paneId, vision } = session.target;
    session.request = randomUUID();
    const text = await this.deps.assistant.run({
      id: session.request,
      kind: 'vision',
      cid,
      paneId,
      target: vision,
      locale,
      images: [{ id: 'frame', name: 'frame.jpg', mimeType: 'image/jpeg', dataUrl }]
    });
    session.request = undefined;
    return this.valid(session) ? text : '';
  }
}
