import React, { useMemo, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  Clock,
  ExternalLink,
  GitBranch,
  Loader2,
  Pause,
  Play,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  X
} from 'lucide-react';
import type {
  ApprovalMode,
  AutomationScheduleKind,
  AutomationStatus,
  AutomationTask,
  HarnessConfig,
  ProjectRecord
} from '../types';
import { ModelBrandIcon } from './ModelBrandIcon';
import { PopoverMenu, type PopoverOption } from './PopoverMenu';

interface AutomationTemplate {
  name: string;
  description: string;
  scheduleLabel: string;
  scheduleKind: AutomationScheduleKind;
  timeOfDay?: string;
  dayOfWeek?: number;
  intervalHours?: number;
  prompt: string;
  icon: 'daily' | 'weekly' | 'health' | 'git';
}

const RECOMMENDED_TEMPLATES: AutomationTemplate[] = [
  {
    name: '每日项目简报',
    description: '汇总工作区最近的代码变化与待跟进事项，列出今天优先推进清单。',
    scheduleLabel: '工作日 09:00',
    scheduleKind: 'weekdays',
    timeOfDay: '09:00',
    prompt:
      '请检查当前项目最近的 git log、未提交改动与项目记忆，生成一份简洁的《每日工作区简报》，包含：1) 最近进展；2) 当前未完结事项；3) 今日建议优先项。',
    icon: 'daily'
  },
  {
    name: '每周开发回顾',
    description: '回顾本周在工作区完成的改动，列出尚未收尾的风险和下周计划。',
    scheduleLabel: '周五 16:00',
    scheduleKind: 'weekly',
    dayOfWeek: 5,
    timeOfDay: '16:00',
    prompt:
      '请梳理过去 7 天的 git 提交记录和项目文档，输出一份结构化的《本周开发复盘》：已完成功能、遗留技术债、以及下周建议重点。',
    icon: 'weekly'
  },
  {
    name: '类型与构建健康巡检',
    description: '定时只读检查依赖状态、潜在 TypeScript 报错或配置文件异常。',
    scheduleLabel: '每天 10:00',
    scheduleKind: 'daily',
    timeOfDay: '10:00',
    prompt:
      '请检查当前项目的 package.json、tsconfig 及近期改动文件，排查是否存在明显的类型隐患、过时依赖或配置不一致，并给出修复建议。',
    icon: 'health'
  },
  {
    name: '分支与 Worktree 清理建议',
    description: '扫描已合并的旧分支与闲置 Git Worktree，列出可安全清理项。',
    scheduleLabel: '每周一 10:00',
    scheduleKind: 'weekly',
    dayOfWeek: 1,
    timeOfDay: '10:00',
    prompt:
      '请只读检查当前仓库的本地分支与 git worktree 列表，整理出已合并或长时间未更新的分支/worktree 清单及对应清理命令（不要直接删除）。',
    icon: 'git'
  },
  {
    name: '依赖安全与漏洞巡检',
    description: '只读检查项目依赖清单与安全公告，标记高危版本并给出升级建议。',
    scheduleLabel: '每周三 10:00',
    scheduleKind: 'weekly',
    dayOfWeek: 3,
    timeOfDay: '10:00',
    prompt:
      '请只读分析当前项目的依赖声明（package.json / lockfile 等）或运行只读审计命令，汇总已知高危依赖与建议升级版本（不要直接修改文件）。',
    icon: 'health'
  },
  {
    name: '测试套件每日回归',
    description: '每日定时运行类型检查与单元测试，汇总失败用例与定位线索。',
    scheduleLabel: '工作日 08:30',
    scheduleKind: 'weekdays',
    timeOfDay: '08:30',
    prompt:
      '请运行当前项目的类型检查与自动化测试套件，汇总通过/失败结果；如有失败请定位根因并给出修复建议（不要自动提交）。',
    icon: 'daily'
  }
];

function formatScheduleBadge(task: AutomationTask): string {
  const days = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  if (task.scheduleKind === 'daily') return `每天 ${task.timeOfDay || '09:00'}`;
  if (task.scheduleKind === 'weekdays') return `工作日 ${task.timeOfDay || '09:00'}`;
  if (task.scheduleKind === 'weekly') {
    return `每${days[task.dayOfWeek ?? 5]} ${task.timeOfDay || '16:00'}`;
  }
  if (task.scheduleKind === 'interval') return `每 ${task.intervalHours || 6} 小时`;
  return `Cron: ${task.cronExpression || '0 9 * * *'}`;
}

export const AutomationsView: React.FC<{
  tasks: AutomationTask[];
  projects: ProjectRecord[];
  config: HarnessConfig;
  onSaveTask: (task: AutomationTask) => Promise<void>;
  onDeleteTask: (id: string) => Promise<void>;
  onToggleTask: (id: string, status: AutomationStatus) => Promise<void>;
  onRunNow: (id: string) => Promise<void>;
  onOpenConversation: (conversationId: string) => void;
}> = ({
  tasks,
  projects,
  config,
  onSaveTask,
  onDeleteTask,
  onToggleTask,
  onRunNow,
  onOpenConversation
}) => {
  const [statusFilter, setStatusFilter] = useState<'active' | 'paused' | 'completed' | 'all'>('active');
  const [query, setQuery] = useState('');
  const [runningId, setRunningId] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);

  // Editor state
  const [editId, setEditId] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [prompt, setPrompt] = useState('');
  const [projectId, setProjectId] = useState<string>(projects[0]?.id ?? '');
  const [modelValue, setModelValue] = useState<string>('');
  const [approvalMode, setApprovalMode] = useState<ApprovalMode>('read-only');
  const [scheduleKind, setScheduleKind] = useState<AutomationScheduleKind>('weekdays');
  const [timeOfDay, setTimeOfDay] = useState('09:00');
  const [dayOfWeek, setDayOfWeek] = useState(5);
  const [intervalHours, setIntervalHours] = useState(6);
  const [scheduleError, setScheduleError] = useState('');
  const [cronExpression, setCronExpression] = useState('0 9 * * 1-5');

  const modelOptions: PopoverOption[] = useMemo(() => {
    const out: PopoverOption[] = [];
    for (const ep of config.endpoints) {
      if (!ep.enabled) continue;
      for (const m of ep.models) {
        if (!m.enabled) continue;
        out.push({
          value: `${ep.id}::${m.id}`,
          label: m.id,
          group: ep.name,
          icon: <ModelBrandIcon modelId={m.id} providerName={ep.name} size={14} />
        });
      }
    }
    return out;
  }, [config.endpoints]);

  const openEditor = (prefill?: Partial<AutomationTask>) => {
    const defaultVal =
      config.defaultEndpointId && config.defaultModel
        ? `${config.defaultEndpointId}::${config.defaultModel}`
        : modelOptions[0]?.value ?? '';
    setScheduleError('');
    setEditId(prefill?.id ?? '');
    setName(prefill?.name ?? '');
    setDescription(prefill?.description ?? '');
    setPrompt(prefill?.prompt ?? '');
    setProjectId(prefill?.projectId ?? projects[0]?.id ?? '');
    setModelValue(
      prefill?.endpointId && prefill?.model
        ? `${prefill.endpointId}::${prefill.model}`
        : defaultVal
    );
    setApprovalMode(prefill?.approvalMode ?? 'read-only');
    setScheduleKind(prefill?.scheduleKind ?? 'weekdays');
    setTimeOfDay(prefill?.timeOfDay ?? '09:00');
    setDayOfWeek(prefill?.dayOfWeek ?? 5);
    setIntervalHours(prefill?.intervalHours ?? 6);
    setCronExpression(prefill?.cronExpression ?? '0 9 * * 1-5');
    setEditorOpen(true);
  };

  const handleConfirmSave = async () => {
    if (!name.trim() || !prompt.trim()) return;
    const [epId, ...rest] = modelValue.split('::');
    const modelId = rest.join('::');
    const existing = tasks.find((t) => t.id === editId);

    const next: AutomationTask = {
      id: editId || `auto-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: name.trim(),
      description: description.trim() || prompt.trim().slice(0, 80),
      prompt: prompt.trim(),
      projectId: projectId || null,
      endpointId: epId || config.defaultEndpointId,
      model: modelId || config.defaultModel,
      approvalMode,
      scheduleKind,
      timeOfDay,
      dayOfWeek,
      intervalHours,
      cronExpression,
      status: existing?.status ?? 'active',
      createdAt: existing?.createdAt ?? Date.now(),
      updatedAt: Date.now(),
      lastRunAt: existing?.lastRunAt,
      runHistory: existing?.runHistory ?? []
    };

    try {
      await onSaveTask(next);
      setEditorOpen(false);
    } catch (error) {
      setScheduleError(String(error).split('Error: ').pop() || '保存任务失败');
    }
  };

  const filteredTasks = useMemo(() => {
    const q = query.trim().toLowerCase();
    return tasks.filter((t) => {
      if (statusFilter !== 'all' && t.status !== statusFilter) return false;
      if (!q) return true;
      return (
        t.name.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q) ||
        t.prompt.toLowerCase().includes(q)
      );
    });
  }, [tasks, statusFilter, query]);

  const inputStyle: React.CSSProperties = {
    backgroundColor: 'var(--hh-card)',
    border: '1px solid var(--hh-border-strong)',
    color: 'var(--hh-fg)'
  };

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-5 px-8 py-6">
      {/* Header */}
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-[20px] font-semibold tracking-tight" style={{ color: 'var(--hh-fg)' }}>
            自动化任务
          </h1>
          <p className="mt-0.5 text-[12.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
            按计划在后台自动运行智能体巡检、简报或复盘，完成后推送桌面通知并生成可追溯对话。
          </p>
        </div>

        <button
          type="button"
          onClick={() => openEditor()}
          className="hh-btn-primary px-4 py-2 text-[12.5px]"
        >
          <Plus className="h-4 w-4" />
          新建自动化任务
        </button>
      </div>

      {/* Filter Tabs + Search */}
      <div className="space-y-3">
        <div className="hh-segmented text-[12px]">
          {(
            [
              ['active', '已开启'],
              ['paused', '已暂停'],
              ['completed', '已结束'],
              ['all', '全部']
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              data-active={statusFilter === id}
              onClick={() => setStatusFilter(id)}
              className="hh-segmented-item px-3 py-1"
            >
              {label}
            </button>
          ))}
        </div>

        <div
          className="flex items-center gap-2 rounded-2xl px-3.5 py-2"
          style={{ backgroundColor: 'var(--hh-well)', border: '1px solid var(--hh-border)' }}
        >
          <Search className="h-4 w-4 shrink-0" style={{ color: 'var(--hh-fg-subtle)' }} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索自动化任务…"
            className="w-full bg-transparent text-[13px] outline-none"
            style={{ color: 'var(--hh-fg)' }}
          />
        </div>
      </div>

      {/* Inline Editor Card */}
      {editorOpen && (
        <div
          className="space-y-3.5 rounded-2xl p-5 text-[12.5px]"
          style={{
            backgroundColor: 'var(--hh-card)',
            border: '1.5px solid var(--hh-accent)',
            boxShadow: 'var(--hh-composer-shadow)'
          }}
        >
          <div className="flex items-center justify-between">
            <span className="text-[14px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
              {editId ? '编辑自动化任务' : '新建自动化任务'}
            </span>
            <button type="button" onClick={() => setEditorOpen(false)} className="hh-btn-icon">
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1">
              <span style={{ color: 'var(--hh-fg-muted)' }}>任务名称</span>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="例如：每日项目简报"
                className="w-full rounded-xl px-3 py-1.5 outline-none"
                style={inputStyle}
              />
            </label>

            <label className="space-y-1">
              <span style={{ color: 'var(--hh-fg-muted)' }}>目标项目</span>
              <div className="pt-0.5">
                <PopoverMenu
                  value={projectId}
                  direction="down"
                  widthClass="w-56"
                  placeholder="不绑定特定项目"
                  options={[
                    { value: '', label: '当前活动工作区' },
                    ...projects.map((p) => ({ value: p.id, label: p.name }))
                  ]}
                  onChange={setProjectId}
                />
              </div>
            </label>

            <label className="space-y-1">
              <span style={{ color: 'var(--hh-fg-muted)' }}>执行模型</span>
              <div className="pt-0.5">
                <PopoverMenu
                  value={modelValue}
                  direction="down"
                  searchable
                  widthClass="w-64"
                  placeholder="使用默认模型"
                  options={modelOptions}
                  onChange={setModelValue}
                />
              </div>
            </label>

            <label className="space-y-1">
              <span style={{ color: 'var(--hh-fg-muted)' }}>后台权限策略</span>
              <div className="pt-0.5">
                <PopoverMenu
                  value={approvalMode}
                  direction="down"
                  widthClass="w-52"
                  options={[
                    { value: 'read-only', label: '仅只读（推荐，最安全）' },
                    { value: 'auto', label: '完全权限（允许自动改写/运行）' }
                  ]}
                  onChange={(v) => setApprovalMode(v as ApprovalMode)}
                />
              </div>
            </label>
          </div>

          {/* Schedule Builder */}
          <div
            className="flex flex-wrap items-center gap-2.5 rounded-xl p-3"
            style={{ backgroundColor: 'var(--hh-well)', border: '1px solid var(--hh-border)' }}
          >
            <Clock className="h-4 w-4 shrink-0" style={{ color: 'var(--hh-accent)' }} />
            <div className="hh-segmented text-[11.5px]">
              {(
                [
                  ['weekdays', '工作日'],
                  ['daily', '每天'],
                  ['weekly', '每周'],
                  ['interval', '间隔小时'],
                  ['cron', 'Cron']
                ] as Array<[AutomationScheduleKind, string]>
              ).map(([k, lbl]) => (
                <button
                  key={k}
                  type="button"
                  data-active={scheduleKind === k}
                  onClick={() => setScheduleKind(k)}
                  className="hh-segmented-item px-2.5 py-0.5"
                >
                  {lbl}
                </button>
              ))}
            </div>

            {(scheduleKind === 'daily' || scheduleKind === 'weekdays' || scheduleKind === 'weekly') && (
              <input
                type="time"
                value={timeOfDay}
                onChange={(e) => setTimeOfDay(e.target.value)}
                className="hh-code-font rounded-lg px-2 py-1 text-[12px] outline-none"
                style={inputStyle}
              />
            )}

            {scheduleKind === 'weekly' && (
              <PopoverMenu
                value={String(dayOfWeek)}
                direction="down"
                widthClass="w-28"
                options={[
                  { value: '1', label: '周一' },
                  { value: '2', label: '周二' },
                  { value: '3', label: '周三' },
                  { value: '4', label: '周四' },
                  { value: '5', label: '周五' },
                  { value: '6', label: '周六' },
                  { value: '0', label: '周日' }
                ]}
                onChange={(v) => setDayOfWeek(Number(v))}
              />
            )}

            {scheduleKind === 'interval' && (
              <div className="flex items-center gap-1.5">
                <span style={{ color: 'var(--hh-fg-muted)' }}>每</span>
                <input
                  type="number"
                  min={1}
                  max={168}
                  value={intervalHours}
                  onChange={(e) => setIntervalHours(Math.max(1, Number(e.target.value) || 6))}
                  className="hh-code-font w-16 rounded-lg px-2 py-1 text-[12px] outline-none"
                  style={inputStyle}
                />
                <span style={{ color: 'var(--hh-fg-muted)' }}>小时</span>
              </div>
            )}

            {scheduleKind === 'cron' && (
              <input
                value={cronExpression}
                onChange={(e) => setCronExpression(e.target.value)}
                placeholder="0 9 * * 1-5"
                className="hh-code-font w-36 rounded-lg px-2.5 py-1 text-[12px] outline-none"
                style={inputStyle}
              />
            )}
          </div>

          {scheduleError && <p role="alert" className="text-xs" style={{ color: 'var(--hh-red)' }}>{scheduleError}</p>}
          <label className="block space-y-1">
            <span style={{ color: 'var(--hh-fg-muted)' }}>执行提示词（Prompt）</span>
            <textarea
              rows={3}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="描述每次触发时让 Agent 自动完成的任务…"
              className="w-full rounded-xl p-3 text-[12.5px] leading-5 outline-none"
              style={inputStyle}
            />
          </label>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditorOpen(false)}
              className="hh-btn-secondary px-4 py-1.5 text-[12px]"
            >
              取消
            </button>
            <button
              type="button"
              disabled={!name.trim() || !prompt.trim()}
              onClick={() => void handleConfirmSave()}
              className="hh-btn-primary px-5 py-1.5 text-[12px]"
            >
              保存并启用
            </button>
          </div>
        </div>
      )}

      {/* Task List or Empty State */}
      {filteredTasks.length === 0 ? (
        <div
          className="flex flex-col items-center justify-center rounded-2xl py-10 text-center"
          style={{ backgroundColor: 'var(--hh-well)', border: '1px dashed var(--hh-border-strong)' }}
        >
          <Clock className="mb-2.5 h-8 w-8 opacity-35" style={{ color: 'var(--hh-fg-muted)' }} />
          <div className="text-[13.5px] font-medium" style={{ color: 'var(--hh-fg)' }}>
            暂无符合条件的自动化任务
          </div>
          <p className="mt-1 text-[12px]" style={{ color: 'var(--hh-fg-muted)' }}>
            点击上方「新建自动化任务」，或直接选用下方推荐模板一键开启。
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredTasks.map((task) => {
            const projName =
              projects.find((p) => p.id === task.projectId)?.name ?? '当前工作区';
            const isRunningThis =
              runningId === task.id || task.runHistory[0]?.status === 'running';
            return (
              <div
                key={task.id}
                className="space-y-2.5 rounded-2xl p-4"
                style={{
                  backgroundColor: 'var(--hh-card)',
                  border: '1px solid var(--hh-border)',
                  boxShadow: 'var(--hh-bevel)'
                }}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[14px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
                        {task.name}
                      </span>
                      <span
                        className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px]"
                        style={{ backgroundColor: 'var(--hh-well)', color: 'var(--hh-fg-secondary)' }}
                      >
                        <Clock className="h-3 w-3 opacity-70" />
                        {formatScheduleBadge(task)}
                      </span>
                      <span
                        className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px]"
                        style={{ backgroundColor: 'var(--hh-accent-soft)', color: 'var(--hh-accent)' }}
                      >
                        <ModelBrandIcon modelId={task.model} size={12} />
                        <span className="hh-code-font">{task.model || '默认模型'}</span>
                      </span>
                      <span
                        className="rounded-full px-2 py-0.5 text-[10.5px]"
                        style={{ backgroundColor: 'var(--hh-well)', color: 'var(--hh-fg-muted)' }}
                      >
                        {projName}
                      </span>
                    </div>
                    <p className="mt-1 line-clamp-2 text-[12px]" style={{ color: 'var(--hh-fg-muted)' }}>
                      {task.description}
                    </p>
                    {!task.nextRunAt && task.status === 'active' && (
                      <span style={{ color: 'var(--hh-red)' }}>计划无效，已停止调度，请编辑任务。</span>
                    )}
                    {task.nextRunAt && task.status === 'active' && (
                      <div className="tabular-nums mt-1 text-[11px]" style={{ color: 'var(--hh-fg-subtle)' }}>
                        下次计划执行：{new Date(task.nextRunAt).toLocaleString()}
                      </div>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      disabled={isRunningThis}
                      onClick={async () => {
                        setRunningId(task.id);
                        try {
                          await onRunNow(task.id);
                        } finally {
                          setRunningId(null);
                        }
                      }}
                      title="立即执行一次"
                      className="hh-btn-secondary px-2.5 py-1 text-[11.5px]"
                    >
                      {isRunningThis ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Play className="h-3.5 w-3.5" />
                      )}
                      {isRunningThis ? '运行中…' : '立即运行'}
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        void onToggleTask(task.id, task.status === 'active' ? 'paused' : 'active')
                      }
                      title={task.status === 'active' ? '暂停任务' : '恢复开启'}
                      className="hh-btn-icon"
                    >
                      {task.status === 'active' ? (
                        <Pause className="h-3.5 w-3.5" />
                      ) : (
                        <Play className="h-3.5 w-3.5" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => openEditor(task)}
                      className="hh-btn-secondary px-2.5 py-1 text-[11.5px]"
                    >
                      编辑
                    </button>

                    <button
                      type="button"
                      onClick={() => void onDeleteTask(task.id)}
                      title="删除任务"
                      className="hh-btn-icon"
                      style={{ color: 'var(--hh-red)' }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {/* Recent Run History */}
                {task.runHistory.length > 0 && (
                  <div
                    className="space-y-1 pt-2"
                    style={{ borderTop: '1px solid var(--hh-divider)' }}
                  >
                    {task.runHistory.slice(0, 3).map((run) => (
                      <div
                        key={run.id}
                        className="flex items-center justify-between gap-2 text-[11.5px]"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <CheckCircle2
                            className="h-3.5 w-3.5 shrink-0"
                            style={{
                              color:
                                run.status === 'done'
                                  ? 'var(--hh-green)'
                                  : run.status === 'error'
                                    ? 'var(--hh-red)'
                                    : 'var(--hh-accent)'
                            }}
                          />
                          <span className="tabular-nums shrink-0 text-[11px]" style={{ color: 'var(--hh-fg-subtle)' }}>
                            {new Date(run.startedAt).toLocaleString()}
                          </span>
                          <span className="truncate" style={{ color: 'var(--hh-fg-secondary)' }}>
                            {run.summary || run.error || '正在执行…'}
                          </span>
                        </div>
                        {run.conversationId && (
                          <button
                            type="button"
                            onClick={() => onOpenConversation(run.conversationId!)}
                            className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium hover:underline"
                            style={{ color: 'var(--hh-accent)' }}
                          >
                            查看对话
                            <ExternalLink className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Recommended One-Click Templates (DSH style) */}
      <div className="space-y-2.5 pt-2">
        <div className="text-[12.5px] font-medium" style={{ color: 'var(--hh-fg-muted)' }}>
          推荐模板（点击一键预填创建）
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {RECOMMENDED_TEMPLATES.map((tpl) => {
            const Icon =
              tpl.icon === 'daily'
                ? Sparkles
                : tpl.icon === 'weekly'
                  ? Calendar
                  : tpl.icon === 'health'
                    ? ShieldCheck
                    : GitBranch;
            return (
              <button
                key={tpl.name}
                type="button"
                onClick={() =>
                  openEditor({
                    name: tpl.name,
                    description: tpl.description,
                    prompt: tpl.prompt,
                    scheduleKind: tpl.scheduleKind,
                    timeOfDay: tpl.timeOfDay,
                    dayOfWeek: tpl.dayOfWeek,
                    intervalHours: tpl.intervalHours,
                    approvalMode: 'read-only'
                  })
                }
                className="flex items-start gap-3 rounded-2xl p-4 text-left transition"
                style={{
                  backgroundColor: 'var(--hh-well)',
                  border: '1px solid var(--hh-border)'
                }}
                onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--hh-muted)')}
                onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'var(--hh-well)')}
              >
                <div
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl"
                  style={{ backgroundColor: 'var(--hh-card)', border: '1px solid var(--hh-border)' }}
                >
                  <Icon className="h-4 w-4" style={{ color: 'var(--hh-accent)' }} />
                </div>
                <div className="min-w-0">
                  <div className="text-[13px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
                    {tpl.name}
                  </div>
                  <p className="mt-1 line-clamp-2 text-[11.5px] leading-4" style={{ color: 'var(--hh-fg-muted)' }}>
                    {tpl.description}
                  </p>
                  <div className="mt-2 inline-flex items-center gap-1 text-[11px]" style={{ color: 'var(--hh-fg-subtle)' }}>
                    <Clock className="h-3 w-3" />
                    {tpl.scheduleLabel}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
