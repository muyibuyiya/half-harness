import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { APP_VERSION } from '../../shared/version';
import type {
  PaneDescriptor,
  SpaceDeliverable,
  SpaceDeliverableFile,
  SpaceDeliverableStatus,
  SpaceMcpServerInfo,
  SpaceMember,
  SpaceMemberKind,
  SpaceMessage,
  SpaceSnapshot
} from './types';

const MAX_MESSAGES_PER_SPACE = 500;
const MAX_BODY_BYTES = 512 * 1024;
const DEFAULT_MAX_RELAY_HOPS = 6;
const DEFAULT_MCP_PORT = 37421;
const MAX_WAIT_TIMEOUT_SEC = 60;

interface SpaceRoom {
  spaceId: string;
  title: string;
  workspaceDir: string;
  members: Map<string, SpaceMember>;
  messages: SpaceMessage[];
  deliverables: SpaceDeliverable[];
  nextSeq: number;
  relayCount: number;
  maxRelayHops: number;
  paused: boolean;
  waiters: Map<string, Set<() => void>>;
}

interface PersistedSpaceData {
  spaceId: string;
  title: string;
  workspaceDir: string;
  messages: SpaceMessage[];
  deliverables: SpaceDeliverable[];
  nextSeq: number;
  maxRelayHops: number;
}

export interface SpaceTriggerPayload {
  spaceId: string;
  paneId: string;
  handle: string;
  prompt: string;
  triggerSeq: number;
}

export interface SpaceHubCallbacks {
  onSpaceUpdated?: (spaceId: string, snapshot: SpaceSnapshot) => void;
  onTriggerInternalPane?: (payload: SpaceTriggerPayload) => void;
  getSharedBoard?: (spaceId: string) => string;
  setSharedBoard?: (spaceId: string, content: string) => void;
}

function normalizeHandle(raw: string): string {
  return raw
    .trim()
    .replace(/^@+/, '')
    .replace(/[^\p{L}\p{N}_-]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
}

function safeFileId(spaceId: string): string {
  return spaceId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 96) || 'default';
}

export function extractMentions(text: string, knownHandles: string[]): string[] {
  const found = new Set<string>();
  const lowerToCanonical = new Map<string, string>();
  for (const h of knownHandles) {
    lowerToCanonical.set(h.toLowerCase(), h);
  }

  const regex = /@([\p{L}\p{N}_-]{1,32})/gu;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    const token = match[1];
    const lower = token.toLowerCase();
    if (lower === 'all' || lower === 'everyone' || token === '所有人' || token === '所有成员' || token === '全员') {
      found.add('all');
      continue;
    }
    const canonical = lowerToCanonical.get(lower);
    if (canonical) {
      found.add(canonical);
    }
  }
  return Array.from(found);
}

export function collectGitDeliverableFiles(workspaceDir: string): SpaceDeliverableFile[] {
  if (!workspaceDir || !existsSync(workspaceDir)) return [];
  try {
    const statusRaw = execFileSync('git', ['status', '--porcelain'], {
      cwd: workspaceDir,
      encoding: 'utf8',
      timeout: 3000,
      windowsHide: true
    });
    const numstatRaw = execFileSync('git', ['diff', '--numstat'], {
      cwd: workspaceDir,
      encoding: 'utf8',
      timeout: 3000,
      windowsHide: true
    });

    const statsByPath = new Map<string, { added?: number; removed?: number }>();
    for (const line of numstatRaw.split(/\r?\n/)) {
      if (!line.trim()) continue;
      const parts = line.split('\t');
      if (parts.length >= 3) {
        const added = parts[0] === '-' ? undefined : Number(parts[0]);
        const removed = parts[1] === '-' ? undefined : Number(parts[1]);
        const relPath = parts.slice(2).join('\t').trim();
        statsByPath.set(relPath, {
          added: Number.isFinite(added) ? added : undefined,
          removed: Number.isFinite(removed) ? removed : undefined
        });
      }
    }

    const files: SpaceDeliverableFile[] = [];
    for (const line of statusRaw.split(/\r?\n/)) {
      if (line.length < 4) continue;
      const code = line.slice(0, 2).trim() || 'M';
      const relPath = line.slice(3).trim().replace(/^"|"$/g, '');
      if (!relPath) continue;
      const stat = statsByPath.get(relPath);
      files.push({
        path: relPath,
        status: code,
        added: stat?.added,
        removed: stat?.removed
      });
      if (files.length >= 40) break;
    }
    return files;
  } catch {
    return [];
  }
}

const MCP_TOOLS = [
  {
    name: 'space_info',
    description:
      'Get the active Half Harness Ensemble Space metadata, workspace directory, member roster, deliverables, and shared decision board.',
    inputSchema: {
      type: 'object',
      properties: {
        space_id: { type: 'string', description: 'Optional space ID (defaults to active space).' }
      }
    }
  },
  {
    name: 'space_join',
    description:
      'Register or update your presence as an external agent member in the Half Harness Ensemble Space.',
    inputSchema: {
      type: 'object',
      required: ['handle'],
      properties: {
        space_id: { type: 'string', description: 'Optional space ID (defaults to active space).' },
        handle: { type: 'string', description: 'Short @mention handle, e.g. "gemini" or "claude".' },
        display_name: { type: 'string', description: 'Human-readable name shown in the room.' },
        client_name: {
          type: 'string',
          description: 'External harness/IDE name, e.g. "Antigravity", "Cursor", "Claude Desktop".'
        },
        model: { type: 'string', description: 'Optional model label.' },
        role: { type: 'string', description: 'Optional responsibility, e.g. "前端开发" or "代码评审".' }
      }
    }
  },
  {
    name: 'space_read_messages',
    description:
      'Read incremental group chat messages from the Ensemble Space (only messages after since_seq to save tokens).',
    inputSchema: {
      type: 'object',
      properties: {
        space_id: { type: 'string', description: 'Optional space ID (defaults to active space).' },
        handle: { type: 'string', description: 'Your handle (updates your last_read_seq cursor).' },
        since_seq: { type: 'number', description: 'Return messages with seq > since_seq (default: 0).' },
        limit: { type: 'number', description: 'Max messages to return (default: 30, max: 100).' }
      }
    }
  },
  {
    name: 'space_post_message',
    description:
      'Post a message into the Ensemble Space group chat. Use @handle (or @all) to wake up internal Half Harness API/CLI agents or notify other external agents.',
    inputSchema: {
      type: 'object',
      required: ['handle', 'text'],
      properties: {
        space_id: { type: 'string', description: 'Optional space ID (defaults to active space).' },
        handle: { type: 'string', description: 'Your member handle.' },
        text: { type: 'string', description: 'Message content (supports Markdown and @handle mentions).' },
        reply_to_seq: { type: 'number', description: 'Optional message seq to reply to.' }
      }
    }
  },
  {
    name: 'space_wait_for_mention',
    description:
      'Long-poll and wait until another member or the user mentions @your_handle or @all in the Ensemble Space. Returns immediately when a matching message arrives.',
    inputSchema: {
      type: 'object',
      required: ['handle'],
      properties: {
        space_id: { type: 'string', description: 'Optional space ID (defaults to active space).' },
        handle: { type: 'string', description: 'Your member handle.' },
        since_seq: { type: 'number', description: 'Only return messages with seq > since_seq.' },
        timeout_sec: {
          type: 'number',
          description: 'Seconds to wait before returning empty (default: 25, max: 60).'
        }
      }
    }
  },
  {
    name: 'space_submit_deliverable',
    description:
      'Snapshot current Git changes in the shared workspace and post a structured Deliverable Card into the Ensemble Space for review.',
    inputSchema: {
      type: 'object',
      required: ['handle', 'title', 'summary'],
      properties: {
        space_id: { type: 'string', description: 'Optional space ID (defaults to active space).' },
        handle: { type: 'string', description: 'Author member handle.' },
        title: { type: 'string', description: 'Short deliverable title.' },
        summary: { type: 'string', description: 'Concise summary of changes and verification.' },
        reviewer_handle: {
          type: 'string',
          description: 'Optional @handle of a member to request code review from.'
        }
      }
    }
  },
  {
    name: 'space_update_board',
    description:
      'Read or append a concise project decision/constraint to the Ensemble Space Shared Board.',
    inputSchema: {
      type: 'object',
      properties: {
        space_id: { type: 'string', description: 'Optional space ID (defaults to active space).' },
        append: { type: 'string', description: 'Optional markdown snippet to append to the shared board.' }
      }
    }
  }
];

export class SpaceHub {
  private rooms = new Map<string, SpaceRoom>();
  private activeSpaceId: string | null = null;
  private server: http.Server | null = null;
  private port = 0;
  private token = crypto.randomBytes(20).toString('hex');
  private pendingSpaceRuns = new Map<
    string,
    { spaceId: string; handle: string; beforeGitSig: string }
  >();

  constructor(
    private callbacks: SpaceHubCallbacks = {},
    private storageDir?: string
  ) {
    if (this.storageDir) {
      try {
        mkdirSync(this.storageDir, { recursive: true });
        const authFile = path.join(this.storageDir, 'mcp-auth.json');
        if (existsSync(authFile)) {
          const parsed = JSON.parse(readFileSync(authFile, 'utf8')) as { token?: string };
          if (typeof parsed.token === 'string' && parsed.token.length >= 24) {
            this.token = parsed.token;
          }
        } else {
          writeFileSync(authFile, JSON.stringify({ token: this.token }, null, 2), 'utf8');
        }
      } catch {
        // ignore
      }
    }
  }

  private getOrCreateRoom(spaceId: string): SpaceRoom {
    const existing = this.rooms.get(spaceId);
    if (existing) return existing;

    const room: SpaceRoom = {
      spaceId,
      title: '协奏空间',
      workspaceDir: '',
      members: new Map(),
      messages: [],
      deliverables: [],
      nextSeq: 1,
      relayCount: 0,
      maxRelayHops: DEFAULT_MAX_RELAY_HOPS,
      paused: false,
      waiters: new Map()
    };

    if (this.storageDir) {
      const filePath = path.join(this.storageDir, `${safeFileId(spaceId)}.json`);
      if (existsSync(filePath)) {
        try {
          const parsed = JSON.parse(readFileSync(filePath, 'utf8')) as Partial<PersistedSpaceData>;
          if (parsed.title) room.title = parsed.title;
          if (parsed.workspaceDir) room.workspaceDir = parsed.workspaceDir;
          if (Array.isArray(parsed.messages)) room.messages = parsed.messages.slice(-MAX_MESSAGES_PER_SPACE);
          if (Array.isArray(parsed.deliverables)) room.deliverables = parsed.deliverables;
          if (typeof parsed.nextSeq === 'number' && parsed.nextSeq > 0) room.nextSeq = parsed.nextSeq;
          if (typeof parsed.maxRelayHops === 'number' && parsed.maxRelayHops >= 1) {
            room.maxRelayHops = Math.min(20, Math.max(1, Math.round(parsed.maxRelayHops)));
          }
        } catch {
          // ignore corrupt persisted room
        }
      }
    }

    this.rooms.set(spaceId, room);
    return room;
  }

  private persistRoom(room: SpaceRoom): void {
    if (!this.storageDir) return;
    try {
      mkdirSync(this.storageDir, { recursive: true });
      const payload: PersistedSpaceData = {
        spaceId: room.spaceId,
        title: room.title,
        workspaceDir: room.workspaceDir,
        messages: room.messages.slice(-MAX_MESSAGES_PER_SPACE),
        deliverables: room.deliverables.slice(-100),
        nextSeq: room.nextSeq,
        maxRelayHops: room.maxRelayHops
      };
      writeFileSync(
        path.join(this.storageDir, `${safeFileId(room.spaceId)}.json`),
        JSON.stringify(payload, null, 2),
        'utf8'
      );
    } catch {
      // ignore disk write errors
    }
  }

  private emit(room: SpaceRoom): void {
    this.callbacks.onSpaceUpdated?.(room.spaceId, this.buildSnapshot(room));
  }

  getMcpServerInfo(): SpaceMcpServerInfo | null {
    if (!this.server || !this.port) return null;
    return {
      running: true,
      url: `http://127.0.0.1:${this.port}/mcp`,
      token: this.token,
      port: this.port,
      activeSpaceId: this.activeSpaceId
    };
  }

  private buildSnapshot(room: SpaceRoom): SpaceSnapshot {
    return {
      spaceId: room.spaceId,
      title: room.title,
      workspaceDir: room.workspaceDir,
      members: Array.from(room.members.values()).sort((a, b) => {
        const order = { api: 0, cli: 1, mcp: 2 };
        return order[a.kind] - order[b.kind] || a.handle.localeCompare(b.handle);
      }),
      messages: [...room.messages],
      deliverables: [...room.deliverables],
      relayCount: room.relayCount,
      maxRelayHops: room.maxRelayHops,
      paused: room.paused,
      mcpServer: this.getMcpServerInfo()
    };
  }

  getSnapshot(spaceId: string): SpaceSnapshot {
    this.activeSpaceId = spaceId;
    const room = this.getOrCreateRoom(spaceId);
    return this.buildSnapshot(room);
  }

  syncPanes(
    spaceId: string,
    title: string,
    workspaceDir: string,
    panes: Array<
      Pick<PaneDescriptor, 'id' | 'handle' | 'title' | 'protocol' | 'model' | 'role'> & { running?: boolean }
    >
  ): SpaceSnapshot {
    this.activeSpaceId = spaceId;
    const room = this.getOrCreateRoom(spaceId);
    if (title) room.title = title;
    if (workspaceDir !== undefined) room.workspaceDir = workspaceDir;

    const activePaneIds = new Set(panes.map((p) => p.id));
    for (const [key, m] of room.members.entries()) {
      if (m.kind !== 'mcp' && m.paneId && !activePaneIds.has(m.paneId)) {
        room.members.delete(key);
      }
    }

    const now = Date.now();
    for (const p of panes) {
      const handle = normalizeHandle(p.handle) || p.id.slice(0, 8);
      const key = handle.toLowerCase();
      const prev = room.members.get(key);
      const kind: SpaceMemberKind = p.protocol === 'local-cli' ? 'cli' : 'api';
      room.members.set(key, {
        handle,
        displayName: p.title || handle,
        kind,
        model: p.model || undefined,
        role: p.role === 'orchestrator' ? '总控编排' : prev?.role,
        status: p.running ? 'busy' : 'online',
        paneId: p.id,
        lastSeenAt: now,
        lastReadSeq: prev?.lastReadSeq ?? 0
      });
    }

    this.emit(room);
    return this.buildSnapshot(room);
  }

  joinExternalMember(
    spaceId: string,
    opts: {
      handle: string;
      displayName?: string;
      clientName?: string;
      model?: string;
      role?: string;
    }
  ): { member: SpaceMember; snapshot: SpaceSnapshot } {
    const room = this.getOrCreateRoom(spaceId);
    const handle = normalizeHandle(opts.handle);
    if (!handle) throw new Error('Invalid member handle');
    const key = handle.toLowerCase();
    const prev = room.members.get(key);
    const now = Date.now();
    const member: SpaceMember = {
      handle,
      displayName: opts.displayName?.trim() || prev?.displayName || handle,
      kind: 'mcp',
      clientName: opts.clientName?.trim() || prev?.clientName || 'External MCP Agent',
      model: opts.model?.trim() || prev?.model,
      role: opts.role?.trim() || prev?.role,
      status: 'online',
      lastSeenAt: now,
      lastReadSeq: prev?.lastReadSeq ?? 0
    };
    room.members.set(key, member);

    if (!prev) {
      this.appendSystemMessage(
        room,
        `外部成员 @${member.handle}（${member.clientName}）已通过 MCP 加入协奏空间。`
      );
    }
    this.emit(room);
    return { member, snapshot: this.buildSnapshot(room) };
  }

  removeMember(spaceId: string, handle: string): SpaceSnapshot {
    const room = this.getOrCreateRoom(spaceId);
    const key = normalizeHandle(handle).toLowerCase();
    const existing = room.members.get(key);
    if (existing && existing.kind === 'mcp') {
      room.members.delete(key);
      this.wakeWaiters(room, key);
      this.appendSystemMessage(room, `外部成员 @${existing.handle} 已离开协奏空间。`);
      this.emit(room);
    }
    return this.buildSnapshot(room);
  }

  setPaused(spaceId: string, paused: boolean): SpaceSnapshot {
    const room = this.getOrCreateRoom(spaceId);
    room.paused = paused;
    if (!paused) {
      room.relayCount = 0;
    }
    this.emit(room);
    return this.buildSnapshot(room);
  }

  resetRelay(spaceId: string): SpaceSnapshot {
    const room = this.getOrCreateRoom(spaceId);
    room.relayCount = 0;
    room.paused = false;
    this.emit(room);
    return this.buildSnapshot(room);
  }

  setMaxRelayHops(spaceId: string, hops: number): SpaceSnapshot {
    const room = this.getOrCreateRoom(spaceId);
    room.maxRelayHops = Math.min(20, Math.max(1, Math.round(hops)));
    this.persistRoom(room);
    this.emit(room);
    return this.buildSnapshot(room);
  }

  clearMessages(spaceId: string): SpaceSnapshot {
    const room = this.getOrCreateRoom(spaceId);
    room.messages = [];
    room.deliverables = [];
    room.relayCount = 0;
    room.paused = false;
    for (const m of room.members.values()) {
      m.lastReadSeq = room.nextSeq - 1;
    }
    this.persistRoom(room);
    this.emit(room);
    return this.buildSnapshot(room);
  }

  private appendSystemMessage(room: SpaceRoom, text: string): SpaceMessage {
    const msg: SpaceMessage = {
      seq: room.nextSeq++,
      id: `smsg-${crypto.randomUUID().slice(0, 8)}`,
      spaceId: room.spaceId,
      senderHandle: 'system',
      senderName: '系统',
      senderKind: 'system',
      text,
      mentions: [],
      createdAt: Date.now()
    };
    room.messages.push(msg);
    if (room.messages.length > MAX_MESSAGES_PER_SPACE) {
      room.messages.splice(0, room.messages.length - MAX_MESSAGES_PER_SPACE);
    }
    this.persistRoom(room);
    return msg;
  }

  postMessage(
    spaceId: string,
    opts: {
      senderHandle: string;
      senderName?: string;
      senderKind: 'user' | SpaceMemberKind;
      text: string;
      deliverable?: SpaceDeliverable;
      replyToSeq?: number;
      explicitMentions?: string[];
    }
  ): { message: SpaceMessage; snapshot: SpaceSnapshot } {
    const room = this.getOrCreateRoom(spaceId);
    const trimmed = opts.text.trim();
    if (!trimmed && !opts.deliverable) {
      throw new Error('Message text cannot be empty');
    }

    const knownHandles = Array.from(room.members.values()).map((m) => m.handle);
    const parsedMentions = extractMentions(trimmed, knownHandles);
    const mentionSet = new Set<string>(parsedMentions);
    for (const extra of opts.explicitMentions ?? []) {
      const norm = normalizeHandle(extra);
      if (norm) mentionSet.add(norm);
    }
    const mentions = Array.from(mentionSet);

    if (opts.senderKind === 'user') {
      room.relayCount = 0;
      room.paused = false;
    }

    const senderKey = normalizeHandle(opts.senderHandle).toLowerCase();
    const senderMember = room.members.get(senderKey);
    if (senderMember) {
      senderMember.lastSeenAt = Date.now();
      senderMember.status = 'online';
    }

    const msg: SpaceMessage = {
      seq: room.nextSeq++,
      id: `smsg-${crypto.randomUUID().slice(0, 8)}`,
      spaceId: room.spaceId,
      senderHandle: opts.senderKind === 'user' ? 'user' : senderMember?.handle || opts.senderHandle,
      senderName: opts.senderName || (opts.senderKind === 'user' ? '你' : senderMember?.displayName || opts.senderHandle),
      senderKind: opts.senderKind,
      text: trimmed,
      mentions,
      deliverable: opts.deliverable,
      replyToSeq: opts.replyToSeq,
      createdAt: Date.now()
    };

    room.messages.push(msg);
    if (room.messages.length > MAX_MESSAGES_PER_SPACE) {
      room.messages.splice(0, room.messages.length - MAX_MESSAGES_PER_SPACE);
    }
    if (senderMember) {
      senderMember.lastReadSeq = msg.seq;
    }

    this.persistRoom(room);
    this.routeMessage(room, msg);
    this.emit(room);
    return { message: msg, snapshot: this.buildSnapshot(room) };
  }

  private resolveTargetMembers(room: SpaceRoom, msg: SpaceMessage): SpaceMember[] {
    if (msg.mentions.length === 0) return [];
    const senderLower = msg.senderHandle.toLowerCase();
    if (msg.mentions.includes('all')) {
      return Array.from(room.members.values()).filter((m) => m.handle.toLowerCase() !== senderLower);
    }
    const targets: SpaceMember[] = [];
    for (const handle of msg.mentions) {
      const m = room.members.get(handle.toLowerCase());
      if (m && m.handle.toLowerCase() !== senderLower) {
        targets.push(m);
      }
    }
    return targets;
  }

  private wakeWaiters(room: SpaceRoom, handleLower: string): void {
    const set = room.waiters.get(handleLower);
    if (!set || set.size === 0) return;
    for (const resolve of Array.from(set)) {
      resolve();
    }
    set.clear();
  }

  private buildSpacePromptForMember(room: SpaceRoom, member: SpaceMember, triggerMsg: SpaceMessage): string {
    const sinceSeq = member.lastReadSeq;
    const incremental = room.messages.filter((m) => m.seq > sinceSeq);
    const slice = incremental.length > 0 ? incremental.slice(-20) : room.messages.slice(-12);
    member.lastReadSeq = triggerMsg.seq;

    const roster = Array.from(room.members.values())
      .map((m) => `- @${m.handle} (${m.kind.toUpperCase()}${m.model ? ` · ${m.model}` : ''}${m.clientName ? ` · ${m.clientName}` : ''})`)
      .join('\n');

    const board = this.callbacks.getSharedBoard?.(room.spaceId)?.trim() || '';
    const transcript = slice
      .map((m) => {
        const prefix = m.senderKind === 'user' ? '用户' : m.senderKind === 'system' ? '系统' : `@${m.senderHandle}`;
        const deliv = m.deliverable
          ? `\n  [交付卡: ${m.deliverable.title} | 状态=${m.deliverable.status} | 文件=${m.deliverable.files.map((f) => f.path).join(', ') || '无'}]`
          : '';
        return `[#${m.seq}] ${prefix}: ${m.text}${deliv}`;
      })
      .join('\n\n');

    return [
      `[Half Harness 协奏空间 · ${room.title}]`,
      `你的群内身份：@${member.handle}`,
      room.workspaceDir ? `共享工作区：${room.workspaceDir}` : '',
      `在线成员：\n${roster}`,
      board ? `共享白板（已定决策）：\n${board.slice(0, 1500)}` : '',
      `最新群聊消息（增量）：\n${transcript}`,
      `协作要求：`,
      `1. 直接回应上述 @${member.handle} 的请求，给出结论、方案或实际执行结果，不要客套寒暄。`,
      `2. 只有确实需要其他成员接力或评审时，才在回复中写 @成员名；如果已经闭环，不要 @ 任何人。`
    ]
      .filter(Boolean)
      .join('\n\n');
  }

  private routeMessage(room: SpaceRoom, msg: SpaceMessage): void {
    const targets = this.resolveTargetMembers(room, msg);
    if (targets.length === 0) return;

    const isAgentToAgent = msg.senderKind !== 'user';
    if (isAgentToAgent && room.paused) return;

    const internalTargets = targets.filter((m) => (m.kind === 'api' || m.kind === 'cli') && m.paneId);
    const mcpTargets = targets.filter((m) => m.kind === 'mcp');

    if (isAgentToAgent && (internalTargets.length > 0 || mcpTargets.length > 0)) {
      if (room.relayCount >= room.maxRelayHops) {
        room.paused = true;
        this.appendSystemMessage(
          room,
          `已达连续接力上限（${room.maxRelayHops} 轮），已暂停自动接力。如需继续协作，请点击「继续接力」或直接发言。`
        );
        return;
      }
      room.relayCount += 1;
    }

    for (const m of mcpTargets) {
      this.wakeWaiters(room, m.handle.toLowerCase());
    }

    for (const m of internalTargets) {
      if (!m.paneId) continue;
      m.status = 'busy';
      const prompt = this.buildSpacePromptForMember(room, m, msg);
      const beforeGitSig = collectGitDeliverableFiles(room.workspaceDir)
        .map((f) => `${f.status}:${f.path}:${f.added ?? ''}:${f.removed ?? ''}`)
        .join('|');
      this.pendingSpaceRuns.set(m.paneId, {
        spaceId: room.spaceId,
        handle: m.handle,
        beforeGitSig
      });
      this.callbacks.onTriggerInternalPane?.({
        spaceId: room.spaceId,
        paneId: m.paneId,
        handle: m.handle,
        prompt,
        triggerSeq: msg.seq
      });
    }
  }

  /**
   * Returns true if this pane is currently executing a Space-triggered turn.
   */
  isTrackingPane(paneId: string): boolean {
    return this.pendingSpaceRuns.has(paneId);
  }

  /**
   * Called by Main when an internal pane finishes a run triggered from Space.
   * Mirrors its final assistant message back into the group chat stream, and
   * automatically attaches a Deliverable Card if workspace files changed.
   */
  handleInternalPaneFinished(paneId: string, finalText: string): boolean {
    const pending = this.pendingSpaceRuns.get(paneId);
    if (!pending) return false;
    this.pendingSpaceRuns.delete(paneId);

    const room = this.rooms.get(pending.spaceId);
    if (!room) return false;
    const member = room.members.get(pending.handle.toLowerCase());
    if (member) {
      member.status = 'online';
      member.lastSeenAt = Date.now();
    }

    const cleaned = finalText.trim();
    const afterFiles = collectGitDeliverableFiles(room.workspaceDir);
    const afterGitSig = afterFiles
      .map((f) => `${f.status}:${f.path}:${f.added ?? ''}:${f.removed ?? ''}`)
      .join('|');
    const filesChanged = afterFiles.length > 0 && afterGitSig !== pending.beforeGitSig;

    if (!cleaned && !filesChanged) {
      this.emit(room);
      return true;
    }

    let autoDeliverable: SpaceDeliverable | undefined;
    if (filesChanged) {
      const now = Date.now();
      autoDeliverable = {
        id: `deliv-${crypto.randomUUID().slice(0, 8)}`,
        title: `@${member?.handle ?? pending.handle} 的工作区变更（${afterFiles.length} 个文件）`,
        authorHandle: member?.handle ?? pending.handle,
        summary: cleaned.slice(0, 140) || '已完成文件修改',
        files: afterFiles,
        status: 'delivered',
        createdAt: now,
        updatedAt: now
      };
      room.deliverables.unshift(autoDeliverable);
      if (room.deliverables.length > 100) room.deliverables.length = 100;
    }

    this.postMessage(room.spaceId, {
      senderHandle: member?.handle ?? pending.handle,
      senderName: member?.displayName ?? pending.handle,
      senderKind: member?.kind ?? 'api',
      text: cleaned || `已完成 ${afterFiles.length} 个文件修改，请查收下方交付卡。`,
      deliverable: autoDeliverable
    });
    return true;
  }

  publishDeliverable(
    spaceId: string,
    opts: {
      authorHandle: string;
      title: string;
      summary: string;
      reviewerHandle?: string;
      files?: SpaceDeliverableFile[];
    }
  ): { deliverable: SpaceDeliverable; snapshot: SpaceSnapshot } {
    const room = this.getOrCreateRoom(spaceId);
    const files = opts.files ?? collectGitDeliverableFiles(room.workspaceDir);
    const now = Date.now();
    const reviewer = opts.reviewerHandle ? normalizeHandle(opts.reviewerHandle) : undefined;
    const deliverable: SpaceDeliverable = {
      id: `deliv-${crypto.randomUUID().slice(0, 8)}`,
      title: opts.title.trim() || '文件变更交付',
      authorHandle: opts.authorHandle === 'user' ? 'user' : normalizeHandle(opts.authorHandle) || 'user',
      summary: opts.summary.trim(),
      files,
      status: reviewer ? 'reviewing' : 'delivered',
      reviewerHandle: reviewer,
      createdAt: now,
      updatedAt: now
    };
    room.deliverables.unshift(deliverable);
    if (room.deliverables.length > 100) room.deliverables.length = 100;

    const authorMember = room.members.get(deliverable.authorHandle.toLowerCase());
    const text = reviewer
      ? `${deliverable.summary || deliverable.title}\n\n@${reviewer} 请评审本次交付。`
      : deliverable.summary || `已发布交付：${deliverable.title}`;

    const res = this.postMessage(spaceId, {
      senderHandle: deliverable.authorHandle,
      senderName: deliverable.authorHandle === 'user' ? '你' : authorMember?.displayName || deliverable.authorHandle,
      senderKind: deliverable.authorHandle === 'user' ? 'user' : authorMember?.kind || 'mcp',
      text,
      deliverable,
      explicitMentions: reviewer ? [reviewer] : []
    });
    return { deliverable, snapshot: res.snapshot };
  }

  updateDeliverableStatus(
    spaceId: string,
    deliverableId: string,
    status: SpaceDeliverableStatus,
    reviewerHandle?: string
  ): SpaceSnapshot {
    const room = this.getOrCreateRoom(spaceId);
    const item = room.deliverables.find((d) => d.id === deliverableId);
    if (item) {
      item.status = status;
      if (reviewerHandle) item.reviewerHandle = normalizeHandle(reviewerHandle);
      item.updatedAt = Date.now();
      for (const msg of room.messages) {
        if (msg.deliverable?.id === deliverableId) {
          msg.deliverable = { ...item };
        }
      }
      this.persistRoom(room);
      this.emit(room);
    }
    return this.buildSnapshot(room);
  }

  readMessages(spaceId: string, handle?: string, sinceSeq = 0, limit = 30): SpaceMessage[] {
    const room = this.getOrCreateRoom(spaceId);
    const capped = Math.min(100, Math.max(1, Math.round(limit)));
    const list = room.messages.filter((m) => m.seq > sinceSeq).slice(-capped);
    if (handle) {
      const m = room.members.get(normalizeHandle(handle).toLowerCase());
      if (m) {
        m.lastSeenAt = Date.now();
        if (list.length > 0) {
          m.lastReadSeq = Math.max(m.lastReadSeq, list[list.length - 1].seq);
        }
      }
    }
    return list;
  }

  async waitForMention(
    spaceId: string,
    handle: string,
    sinceSeq?: number,
    timeoutSec = 25
  ): Promise<SpaceMessage[]> {
    const room = this.getOrCreateRoom(spaceId);
    const key = normalizeHandle(handle).toLowerCase();
    if (!key) throw new Error('Invalid handle');

    const member = room.members.get(key);
    const cursor = sinceSeq ?? member?.lastReadSeq ?? 0;

    const findMatching = () =>
      room.messages.filter(
        (m) =>
          m.seq > cursor &&
          m.senderHandle.toLowerCase() !== key &&
          (m.mentions.includes('all') || m.mentions.some((h) => h.toLowerCase() === key))
      );

    const immediate = findMatching();
    if (immediate.length > 0) {
      if (member) {
        member.status = 'online';
        member.lastSeenAt = Date.now();
        member.lastReadSeq = Math.max(member.lastReadSeq, immediate[immediate.length - 1].seq);
        this.emit(room);
      }
      return immediate;
    }

    if (member) {
      member.status = 'waiting';
      member.lastSeenAt = Date.now();
      this.emit(room);
    }

    const waitMs = Math.min(MAX_WAIT_TIMEOUT_SEC, Math.max(1, timeoutSec)) * 1000;
    await new Promise<void>((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        room.waiters.get(key)?.delete(done);
        resolve();
      };
      const timer = setTimeout(done, waitMs);
      let set = room.waiters.get(key);
      if (!set) {
        set = new Set();
        room.waiters.set(key, set);
      }
      set.add(done);
    });

    const arrived = findMatching();
    if (member) {
      member.status = 'online';
      member.lastSeenAt = Date.now();
      if (arrived.length > 0) {
        member.lastReadSeq = Math.max(member.lastReadSeq, arrived[arrived.length - 1].seq);
      }
      this.emit(room);
    }
    return arrived;
  }

  async startMcpServer(spaceId?: string, preferredPort?: number): Promise<SpaceMcpServerInfo> {
    if (spaceId) this.activeSpaceId = spaceId;
    if (this.server && this.port) {
      const info = this.getMcpServerInfo()!;
      if (spaceId) this.emit(this.getOrCreateRoom(spaceId));
      return info;
    }

    const listenOn = async (portToTry: number): Promise<http.Server> => {
      const srv = http.createServer((req, res) => {
        void this.handleHttpRequest(req, res);
      });
      await new Promise<void>((resolve, reject) => {
        srv.once('error', reject);
        srv.listen(portToTry, '127.0.0.1', () => {
          srv.off('error', reject);
          resolve();
        });
      });
      return srv;
    };

    const targetPort = preferredPort !== undefined ? preferredPort : this.storageDir ? DEFAULT_MCP_PORT : 0;
    let server: http.Server;
    try {
      server = await listenOn(targetPort);
    } catch {
      server = await listenOn(0);
    }

    const addr = server.address();
    this.server = server;
    this.port = typeof addr === 'object' && addr ? addr.port : targetPort;

    const info = this.getMcpServerInfo()!;
    if (this.activeSpaceId) {
      this.emit(this.getOrCreateRoom(this.activeSpaceId));
    }
    return info;
  }

  async stopMcpServer(): Promise<void> {
    if (!this.server) return;
    const srv = this.server;
    this.server = null;
    this.port = 0;

    for (const room of this.rooms.values()) {
      for (const set of room.waiters.values()) {
        for (const resolve of Array.from(set)) resolve();
        set.clear();
      }
    }

    await new Promise<void>((resolve) => {
      srv.close(() => resolve());
    });

    if (this.activeSpaceId && this.rooms.has(this.activeSpaceId)) {
      this.emit(this.rooms.get(this.activeSpaceId)!);
    }
  }

  private verifyToken(req: http.IncomingMessage, url: URL): boolean {
    const authHeader = String(req.headers.authorization ?? '');
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const candidate = bearer || url.searchParams.get('token') || '';
    if (!candidate || candidate.length !== this.token.length) return false;
    try {
      return crypto.timingSafeEqual(Buffer.from(candidate), Buffer.from(this.token));
    } catch {
      return false;
    }
  }

  private async readBody(req: http.IncomingMessage): Promise<string> {
    return new Promise((resolve, reject) => {
      const chunks: Buffer[] = [];
      let total = 0;
      req.on('data', (chunk: Buffer) => {
        total += chunk.length;
        if (total > MAX_BODY_BYTES) {
          reject(new Error('Request body too large'));
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });
      req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      req.on('error', reject);
    });
  }

  private async handleHttpRequest(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const url = new URL(req.url || '/', `http://127.0.0.1:${this.port || 1}`);
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Mcp-Session-Id');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    if (!this.verifyToken(req, url)) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Unauthorized: invalid or missing Bearer token' }));
      return;
    }

    if (req.method === 'GET' && url.pathname === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, activeSpaceId: this.activeSpaceId }));
      return;
    }

    if (req.method === 'DELETE' && url.pathname === '/mcp') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    if (req.method !== 'POST' || url.pathname !== '/mcp') {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Not found' }));
      return;
    }

    let payload: { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> };
    try {
      const raw = await this.readBody(req);
      payload = JSON.parse(raw);
    } catch {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }));
      return;
    }

    const id = payload.id ?? null;
    const method = payload.method || '';

    if (method === 'notifications/initialized' || method.startsWith('notifications/')) {
      res.writeHead(202);
      res.end();
      return;
    }

    try {
      let result: unknown;
      if (method === 'initialize') {
        result = {
          protocolVersion: '2025-03-26',
          capabilities: { tools: {} },
          serverInfo: { name: 'half-harness-space', version: APP_VERSION }
        };
      } else if (method === 'ping') {
        result = {};
      } else if (method === 'tools/list') {
        result = { tools: MCP_TOOLS };
      } else if (method === 'tools/call') {
        const params = payload.params ?? {};
        const toolName = String(params.name ?? '');
        const args = (params.arguments ?? {}) as Record<string, unknown>;
        result = await this.executeMcpTool(toolName, args);
      } else {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            jsonrpc: '2.0',
            id,
            error: { code: -32601, message: `Method not found: ${method}` }
          })
        );
        return;
      }

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ jsonrpc: '2.0', id, result }));
    } catch (err) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          jsonrpc: '2.0',
          id,
          error: { code: -32000, message: err instanceof Error ? err.message : String(err) }
        })
      );
    }
  }

  private resolveSpaceId(args: Record<string, unknown>): string {
    const requested = typeof args.space_id === 'string' && args.space_id.trim() ? args.space_id.trim() : '';
    const spaceId = requested || this.activeSpaceId || 'default';
    this.activeSpaceId = spaceId;
    return spaceId;
  }

  private async executeMcpTool(
    name: string,
    args: Record<string, unknown>
  ): Promise<{ content: Array<{ type: 'text'; text: string }>; isError?: boolean }> {
    const spaceId = this.resolveSpaceId(args);
    const room = this.getOrCreateRoom(spaceId);

    switch (name) {
      case 'space_info': {
        const board = this.callbacks.getSharedBoard?.(spaceId) ?? '';
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                {
                  spaceId: room.spaceId,
                  title: room.title,
                  workspaceDir: room.workspaceDir,
                  paused: room.paused,
                  relayCount: room.relayCount,
                  maxRelayHops: room.maxRelayHops,
                  latestSeq: room.nextSeq - 1,
                  members: Array.from(room.members.values()),
                  deliverables: room.deliverables.slice(0, 15),
                  sharedBoard: board
                },
                null,
                2
              )
            }
          ]
        };
      }

      case 'space_join': {
        const handle = String(args.handle ?? '').trim();
        if (!handle) {
          return { content: [{ type: 'text', text: 'Missing required parameter: handle' }], isError: true };
        }
        const { member } = this.joinExternalMember(spaceId, {
          handle,
          displayName: typeof args.display_name === 'string' ? args.display_name : undefined,
          clientName: typeof args.client_name === 'string' ? args.client_name : undefined,
          model: typeof args.model === 'string' ? args.model : undefined,
          role: typeof args.role === 'string' ? args.role : undefined
        });
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                {
                  ok: true,
                  spaceId,
                  workspaceDir: room.workspaceDir,
                  member,
                  latestSeq: room.nextSeq - 1
                },
                null,
                2
              )
            }
          ]
        };
      }

      case 'space_read_messages': {
        const sinceSeq = typeof args.since_seq === 'number' ? args.since_seq : 0;
        const limit = typeof args.limit === 'number' ? args.limit : 30;
        const handle = typeof args.handle === 'string' ? args.handle : undefined;
        const messages = this.readMessages(spaceId, handle, sinceSeq, limit);
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                {
                  spaceId,
                  latestSeq: room.nextSeq - 1,
                  count: messages.length,
                  messages
                },
                null,
                2
              )
            }
          ]
        };
      }

      case 'space_post_message': {
        const handle = String(args.handle ?? '').trim();
        const text = String(args.text ?? '').trim();
        if (!handle || !text) {
          return {
            content: [{ type: 'text', text: 'Missing required parameters: handle and text' }],
            isError: true
          };
        }
        const key = normalizeHandle(handle).toLowerCase();
        if (!room.members.has(key)) {
          this.joinExternalMember(spaceId, { handle, clientName: 'External MCP Agent' });
        }
        const { message } = this.postMessage(spaceId, {
          senderHandle: handle,
          senderKind: 'mcp',
          text,
          replyToSeq: typeof args.reply_to_seq === 'number' ? args.reply_to_seq : undefined
        });
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify({ ok: true, seq: message.seq, mentions: message.mentions }, null, 2)
            }
          ]
        };
      }

      case 'space_wait_for_mention': {
        const handle = String(args.handle ?? '').trim();
        if (!handle) {
          return { content: [{ type: 'text', text: 'Missing required parameter: handle' }], isError: true };
        }
        const key = normalizeHandle(handle).toLowerCase();
        if (!room.members.has(key)) {
          this.joinExternalMember(spaceId, { handle, clientName: 'External MCP Agent' });
        }
        const sinceSeq = typeof args.since_seq === 'number' ? args.since_seq : undefined;
        const timeoutSec = typeof args.timeout_sec === 'number' ? args.timeout_sec : 25;
        const messages = await this.waitForMention(spaceId, handle, sinceSeq, timeoutSec);
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                {
                  spaceId,
                  latestSeq: room.nextSeq - 1,
                  received: messages.length,
                  messages
                },
                null,
                2
              )
            }
          ]
        };
      }

      case 'space_submit_deliverable': {
        const handle = String(args.handle ?? '').trim();
        const title = String(args.title ?? '').trim();
        const summary = String(args.summary ?? '').trim();
        if (!handle || !title) {
          return {
            content: [{ type: 'text', text: 'Missing required parameters: handle and title' }],
            isError: true
          };
        }
        const key = normalizeHandle(handle).toLowerCase();
        if (!room.members.has(key)) {
          this.joinExternalMember(spaceId, { handle, clientName: 'External MCP Agent' });
        }
        const { deliverable } = this.publishDeliverable(spaceId, {
          authorHandle: handle,
          title,
          summary,
          reviewerHandle: typeof args.reviewer_handle === 'string' ? args.reviewer_handle : undefined
        });
        return {
          content: [{ type: 'text', text: JSON.stringify({ ok: true, deliverable }, null, 2) }]
        };
      }

      case 'space_update_board': {
        const current = this.callbacks.getSharedBoard?.(spaceId) ?? '';
        const append = typeof args.append === 'string' ? args.append.trim() : '';
        if (append) {
          const next = current.trim() ? `${current.trim()}\n\n${append}` : append;
          this.callbacks.setSharedBoard?.(spaceId, next);
          return { content: [{ type: 'text', text: JSON.stringify({ ok: true, sharedBoard: next }, null, 2) }] };
        }
        return { content: [{ type: 'text', text: JSON.stringify({ ok: true, sharedBoard: current }, null, 2) }] };
      }

      default:
        return { content: [{ type: 'text', text: `Unknown tool: ${name}` }], isError: true };
    }
  }
}
