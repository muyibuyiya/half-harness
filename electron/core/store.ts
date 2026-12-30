import crypto from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync
} from 'node:fs';
import path from 'node:path';
import type {
  ConversationRecord,
  ImageAttachment,
  ProjectRecord,
  WorkspaceStoreData
} from './types';

interface StoredImageAttachment extends Omit<ImageAttachment, 'dataUrl'> {
  dataUrl?: string;
  attachmentRef?: string;
}

interface SessionsIndexFile {
  schemaVersion: 2;
  projects: ProjectRecord[];
  conversationOrder: string[];
  activeProjectId: string | null;
  activeConversationId: string | null;
}

function mimeToExt(mime: string): string {
  const m = (mime || '').toLowerCase();
  if (m.includes('jpeg') || m.includes('jpg')) return 'jpg';
  if (m.includes('webp')) return 'webp';
  if (m.includes('gif')) return 'gif';
  if (m.includes('bmp')) return 'bmp';
  if (m === 'video/mp4') return 'mp4';
  if (m === 'video/webm') return 'webm';
  if (m === 'video/quicktime') return 'mov';
  if (m === 'video/x-m4v') return 'm4v';
  if (m === 'video/mpeg') return 'mpeg';
  if (m === 'video/3gpp') return '3gp';
  return 'png';
}

function extToMime(ext: string): string {
  const e = ext.toLowerCase().replace(/^\./, '');
  if (e === 'jpg' || e === 'jpeg') return 'image/jpeg';
  if (e === 'webp') return 'image/webp';
  if (e === 'gif') return 'image/gif';
  if (e === 'bmp') return 'image/bmp';
  if (e === 'mp4') return 'video/mp4';
  if (e === 'webm') return 'video/webm';
  if (e === 'mov') return 'video/quicktime';
  if (e === 'm4v') return 'video/x-m4v';
  if (e === 'mpeg' || e === 'mpg') return 'video/mpeg';
  if (e === '3gp') return 'video/3gpp';
  return 'image/png';
}

function safeFileId(id: string): string {
  return id.replace(/[^a-zA-Z0-9._-]+/g, '_');
}

function writeJsonAtomic(filePath: string, payload: unknown, compact = false): void {
  mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  try {
    writeFileSync(tmp, compact ? JSON.stringify(payload) : JSON.stringify(payload, null, 2), 'utf8');
    renameSync(tmp, filePath);
  } catch (error) {
    try { rmSync(tmp, { force: true }); } catch { /* Preserve the original write error. */ }
    throw error;
  }
}

/**
 * Production split-file persistence for projects, conversations, and externalized binary image attachments:
 * - `<userData>/sessions-index.json` holds lightweight project list & conversation ordering
 * - `<userData>/conversations/<convId>.json` stores each conversation independently (O(1) write per save)
 * - `<userData>/attachments/<sha1>.<ext>` deduplicates and stores pasted image binaries outside JSON
 * Seamlessly migrates legacy single-file `sessions-v2.json` on first startup without data loss.
 */
export class WorkspaceStore {
  private data: WorkspaceStoreData;
  private baseDir: string;
  private indexPath: string;
  private conversationsDir: string;
  private attachmentsDir: string;

  constructor(private legacyFilePath: string) {
    this.baseDir = path.dirname(legacyFilePath);
    this.indexPath = path.join(this.baseDir, 'sessions-index.json');
    this.conversationsDir = path.join(this.baseDir, 'conversations');
    this.attachmentsDir = path.join(this.baseDir, 'attachments');
    this.data = this.load();
  }

  private externalizeImage(img: ImageAttachment): StoredImageAttachment {
    const dataUrl = img.dataUrl || '';
    const m = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
    if (!m) {
      return { id: img.id, name: img.name, mimeType: img.mimeType, dataUrl };
    }
    try {
      const mime = m[1] || img.mimeType || 'image/png';
      const buf = Buffer.from(m[2], 'base64');
      const hash = crypto.createHash('sha1').update(buf).digest('hex');
      const ext = mimeToExt(mime);
      const fileName = `${hash}.${ext}`;
      const fullPath = path.join(this.attachmentsDir, fileName);
      if (!existsSync(fullPath)) {
        mkdirSync(this.attachmentsDir, { recursive: true });
        writeFileSync(fullPath, buf);
      }
      return {
        id: img.id,
        name: img.name,
        mimeType: mime,
        attachmentRef: fileName,
        ...(img.filePath ? { filePath: img.filePath } : {})
      };
    } catch {
      return { id: img.id, name: img.name, mimeType: img.mimeType, dataUrl, ...(img.filePath ? { filePath: img.filePath } : {}) };
    }
  }

  private hydrateImage(raw: StoredImageAttachment): ImageAttachment {
    if (raw.dataUrl) {
      return {
        id: raw.id,
        name: raw.name,
        mimeType: raw.mimeType || 'image/png',
        dataUrl: raw.dataUrl,
        ...(raw.filePath ? { filePath: raw.filePath } : {})
      };
    }
    if (raw.attachmentRef) {
      const fullPath = path.join(this.attachmentsDir, path.basename(raw.attachmentRef));
      if (existsSync(fullPath)) {
        try {
          const buf = readFileSync(fullPath);
          const mime = raw.mimeType || extToMime(path.extname(fullPath));
          return {
            id: raw.id,
            name: raw.name,
            mimeType: mime,
            dataUrl: `data:${mime};base64,${buf.toString('base64')}`,
            ...(raw.filePath ? { filePath: raw.filePath } : {})
          };
        } catch {
          // fall through to empty placeholder
        }
      }
    }
    return {
      id: raw.id,
      name: raw.name,
      mimeType: raw.mimeType || 'image/png',
      dataUrl: ''
    };
  }

  private dehydrateConversation(conv: ConversationRecord): unknown {
    return {
      ...conv,
      panes: conv.panes.map((p) => ({
        ...p,
        messages: p.messages.map((m) =>
          m.images && m.images.length > 0
            ? { ...m, images: m.images.map((img) => this.externalizeImage(img)) }
            : m
        )
      }))
    };
  }

  private hydrateConversation(raw: ConversationRecord): ConversationRecord {
    return {
      ...raw,
      panes: (raw.panes ?? []).map((p) => ({
        ...p,
        messages: (p.messages ?? []).map((m) =>
          m.images && m.images.length > 0
            ? {
                ...m,
                images: (m.images as unknown as StoredImageAttachment[])
                  .map((img) => this.hydrateImage(img))
                  .filter((img) => Boolean(img.dataUrl))
              }
            : m
        )
      }))
    };
  }

  private convFilePath(convId: string): string {
    return path.join(this.conversationsDir, `${safeFileId(convId)}.json`);
  }

  private persistIndex(): void {
    const idx: SessionsIndexFile = {
      schemaVersion: 2,
      projects: this.data.projects,
      conversationOrder: this.data.conversations.map((c) => c.id),
      activeProjectId: this.data.activeProjectId,
      activeConversationId: this.data.activeConversationId
    };
    writeJsonAtomic(this.indexPath, idx);
  }

  private persistConversationFile(conv: ConversationRecord): void {
    writeJsonAtomic(this.convFilePath(conv.id), this.dehydrateConversation(conv), true);
  }

  private load(): WorkspaceStoreData {
    // 1. Primary path: load split-file index + individual conversation files
    if (existsSync(this.indexPath)) {
      try {
        const idx = JSON.parse(readFileSync(this.indexPath, 'utf8')) as Partial<SessionsIndexFile>;
        const projects = Array.isArray(idx.projects) ? idx.projects : [];
        const order = Array.isArray(idx.conversationOrder) ? idx.conversationOrder : [];
        const conversations: ConversationRecord[] = [];
        for (const cid of order) {
          const fp = this.convFilePath(cid);
          if (!existsSync(fp)) continue;
          try {
            const rawConv = JSON.parse(readFileSync(fp, 'utf8')) as ConversationRecord;
            if (rawConv && rawConv.id) {
              conversations.push(this.hydrateConversation(rawConv));
            }
          } catch {
            // skip corrupted single conversation without losing all others
          }
        }
        return {
          projects,
          conversations,
          activeProjectId: idx.activeProjectId ?? null,
          activeConversationId: idx.activeConversationId ?? conversations[0]?.id ?? null
        };
      } catch {
        // fall through to migration/empty
      }
    }

    // 2. Seamless migration from legacy single-file sessions-v2.json
    if (existsSync(this.legacyFilePath)) {
      try {
        const parsed = JSON.parse(readFileSync(this.legacyFilePath, 'utf8')) as Partial<WorkspaceStoreData>;
        if (Array.isArray(parsed.projects) && Array.isArray(parsed.conversations)) {
          const migrated: WorkspaceStoreData = {
            projects: parsed.projects,
            conversations: parsed.conversations,
            activeProjectId: parsed.activeProjectId ?? null,
            activeConversationId: parsed.activeConversationId ?? parsed.conversations[0]?.id ?? null
          };
          this.data = migrated;
          for (const conv of migrated.conversations) {
            this.persistConversationFile(conv);
          }
          this.persistIndex();
          try {
            const bakPath = `${this.legacyFilePath}.migrated.bak`;
            if (!existsSync(bakPath)) copyFileSync(this.legacyFilePath, bakPath);
          } catch {
            // ignore backup error
          }
          return migrated;
        }
      } catch {
        // fall through to clean empty state
      }
    }

    // 3. Clean fresh start
    const empty: WorkspaceStoreData = {
      projects: [],
      conversations: [],
      activeProjectId: null,
      activeConversationId: null
    };
    this.data = empty;
    this.persistIndex();
    return empty;
  }

  getData(): WorkspaceStoreData {
    return this.data;
  }

  upsertProject(folderPath: string): ProjectRecord {
    const normalized = path.resolve(folderPath);
    const existing = this.data.projects.find(
      (p) => path.resolve(p.path).toLowerCase() === normalized.toLowerCase()
    );
    const now = Date.now();
    if (existing) {
      existing.updatedAt = now;
      this.data.activeProjectId = existing.id;
      this.persistIndex();
      return existing;
    }

    const proj: ProjectRecord = {
      id: `proj-${now}-${Math.random().toString(36).slice(2, 6)}`,
      name: path.basename(normalized) || normalized,
      path: normalized,
      createdAt: now,
      updatedAt: now
    };
    this.data.projects = [proj, ...this.data.projects];
    this.data.activeProjectId = proj.id;
    this.persistIndex();
    return proj;
  }

  updateProject(
    projectId: string,
    patch: Partial<Pick<ProjectRecord, 'name' | 'approvalModeOverride' | 'extraDirectories'>>
  ): WorkspaceStoreData {
    const proj = this.data.projects.find((p) => p.id === projectId);
    if (!proj) return this.data;
    if (typeof patch.name === 'string' && patch.name.trim()) {
      proj.name = patch.name.trim();
    }
    if (patch.approvalModeOverride !== undefined) {
      proj.approvalModeOverride = patch.approvalModeOverride;
    }
    if (patch.extraDirectories !== undefined) {
      proj.extraDirectories = Array.from(
        new Set(patch.extraDirectories.map((d) => path.resolve(d)).filter(Boolean))
      );
    }
    proj.updatedAt = Date.now();
    this.persistIndex();
    return this.data;
  }

  deleteProject(projectId: string): WorkspaceStoreData {
    this.data.projects = this.data.projects.filter((p) => p.id !== projectId);
    const nextConvs: ConversationRecord[] = [];
    for (const c of this.data.conversations) {
      if (c.projectId !== projectId) {
        nextConvs.push(c);
        continue;
      }
      const hasMsgs = c.panes.some((p) => p.messages.length > 0);
      if (hasMsgs) {
        const updated = { ...c, projectId: null };
        nextConvs.push(updated);
        this.persistConversationFile(updated);
      } else {
        rmSync(this.convFilePath(c.id), { force: true });
      }
    }
    this.data.conversations = nextConvs;
    if (this.data.activeProjectId === projectId) {
      this.data.activeProjectId = this.data.projects[0]?.id ?? null;
    }
    if (
      this.data.activeConversationId &&
      !this.data.conversations.some((c) => c.id === this.data.activeConversationId)
    ) {
      this.data.activeConversationId = this.data.conversations[0]?.id ?? null;
    }
    this.persistIndex();
    return this.data;
  }

  saveConversation(
    conv: ConversationRecord,
    opts?: { keepActive?: boolean }
  ): WorkspaceStoreData {
    const idx = this.data.conversations.findIndex((c) => c.id === conv.id);
    const previous = this.data.conversations[idx];
    const merged: ConversationRecord = previous
      ? { ...previous, ...conv, scratchDir: conv.scratchDir ?? previous.scratchDir }
      : conv;
    const { activeConversationId, activeProjectId, conversations } = this.data;
    const project = this.data.projects.find(p => p.id === merged.projectId);
    const updatedAt = project?.updatedAt;
    if (!opts?.keepActive) {
      this.data.activeConversationId = merged.id;
      this.data.activeProjectId = merged.projectId;
    }
    if (project) project.updatedAt = merged.updatedAt;
    let indexWritten = false;
    try {
      if (previous) {
        // The index only references IDs. Commit an existing conversation last so a
        // failed index write can never consume an invitation on disk.
        this.persistIndex();
        indexWritten = true;
        this.persistConversationFile(merged);
        conversations[idx] = merged;
      } else {
        this.persistConversationFile(merged);
        this.data.conversations = [merged, ...conversations];
        this.persistIndex();
      }
    } catch (error) {
      this.data.conversations = conversations;
      this.data.activeConversationId = activeConversationId;
      this.data.activeProjectId = activeProjectId;
      if (project) project.updatedAt = updatedAt!;
      if (indexWritten) this.persistIndex();
      throw error;
    }
    return this.data;
  }

  renameConversation(
    conversationId: string,
    title: string,
    preserveUpdatedAt = false
  ): WorkspaceStoreData {
    const conv = this.data.conversations.find((c) => c.id === conversationId);
    if (conv && title.trim()) {
      conv.title = title.trim();
      if (!preserveUpdatedAt) {
        conv.updatedAt = Date.now();
      }
      this.persistConversationFile(conv);
      this.persistIndex();
    }
    return this.data;
  }

  togglePinConversation(conversationId: string): WorkspaceStoreData {
    const conv = this.data.conversations.find((c) => c.id === conversationId);
    if (conv) {
      conv.pinned = !conv.pinned;
      this.persistConversationFile(conv);
      this.persistIndex();
    }
    return this.data;
  }

  toggleArchiveConversation(conversationId: string): WorkspaceStoreData {
    const conv = this.data.conversations.find((c) => c.id === conversationId);
    if (conv) {
      conv.archived = !conv.archived;
      this.persistConversationFile(conv);
      this.persistIndex();
    }
    return this.data;
  }

  bindConversationToProject(
    conversationId: string,
    folderPath: string
  ): { project: ProjectRecord; store: WorkspaceStoreData } {
    const project = this.upsertProject(folderPath);
    const conv = this.data.conversations.find((c) => c.id === conversationId);
    if (conv) {
      conv.projectId = project.id;
      conv.updatedAt = Date.now();
      this.persistConversationFile(conv);
    }
    this.data.activeProjectId = project.id;
    this.data.activeConversationId = conversationId;
    this.persistIndex();
    return { project, store: this.data };
  }

  assignConversationProjectId(
    conversationId: string,
    projectId: string | null
  ): WorkspaceStoreData {
    const conv = this.data.conversations.find((c) => c.id === conversationId);
    if (conv) {
      conv.projectId = projectId;
      conv.updatedAt = Date.now();
      this.persistConversationFile(conv);
    }
    this.data.activeProjectId = projectId;
    this.persistIndex();
    return this.data;
  }

  deleteConversation(conversationId: string): WorkspaceStoreData {
    this.data.conversations = this.data.conversations.filter((c) => c.id !== conversationId);
    rmSync(this.convFilePath(conversationId), { force: true });
    if (this.data.activeConversationId === conversationId) {
      this.data.activeConversationId = this.data.conversations[0]?.id ?? null;
    }
    this.persistIndex();
    return this.data;
  }

  setConversationScratchDir(conversationId: string, scratchDir: string): WorkspaceStoreData {
    const conv = this.data.conversations.find((c) => c.id === conversationId);
    if (conv) {
      conv.scratchDir = scratchDir;
      conv.updatedAt = Date.now();
      this.persistConversationFile(conv);
    }
    return this.data;
  }

  setActive(projectId: string | null, conversationId: string | null): WorkspaceStoreData {
    this.data.activeProjectId = projectId;
    this.data.activeConversationId = conversationId;
    this.persistIndex();
    return this.data;
  }
}
