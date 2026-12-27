import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowLeftFromLine,
  ArrowRight,
  ArrowRightFromLine,
  Briefcase,
  Check,
  Code2,
  Cpu,
  FolderOpen,
  FolderPlus,
  GitBranch,
  Layers,
  Puzzle,
  Shield,
  Sparkles
} from 'lucide-react';
import type {
  ApprovalMode,
  DetectedCliInfo,
  HarnessConfig,
  LanguageMode,
  LayoutDensity,
  ThemeMode
} from '../types';
import { BrandLogo } from './BrandLogo';
import { HalfSkyIcon } from './HalfSkyIcon';

const THEMES: Array<{ id: ThemeMode; name: string; desc: string; bg: string }> = [
  { id: 'light', name: '浅色', desc: '简洁明亮，适合日间使用', bg: '#f5f6f8' },
  { id: 'dark', name: '深色', desc: '低饱和深灰，减轻夜间疲劳', bg: '#111114' },
  {
    id: 'frosted',
    name: '毛玻璃',
    desc: '柔和半透明磨砂质感',
    bg: 'linear-gradient(135deg, #dce8fc 0%, #ede6fc 100%)'
  },
  {
    id: 'liquid',
    name: '液态玻璃',
    desc: '通透轻盈的折射层次感',
    bg: 'linear-gradient(135deg, #b8d8ff 0%, #d9c4ff 50%, #b8efff 100%)'
  }
];

const LANGUAGES: Array<{ id: LanguageMode; label: string }> = [
  { id: 'system', label: '跟随系统' },
  { id: 'zh-CN', label: '简体中文' },
  { id: 'zh-TW', label: '繁體中文' },
  { id: 'en-US', label: 'English' },
  { id: 'ja-JP', label: '日本語' }
];

const FEATURES = [
  {
    icon: Cpu,
    color: '#2f75c3',
    title: '全协议模型与本地 CLI 桥接',
    desc: '原生兼容 OpenAI / Anthropic / DeepSeek 与 Codex、Claude、Gemini、OpenCode、dsh 等本机 CLI，自动记忆主力模型。'
  },
  {
    icon: Layers,
    color: '#7c3aed',
    title: '编排器与协奏多屏协作',
    desc: '支持单窗无头子代理并行派发与多屏协奏互审，共享黑板与隔离 Git Worktree 让长任务井然有序。'
  },
  {
    icon: HalfSkyIcon,
    color: '#0d9488',
    title: 'HalfSky 桌面操控与动态工作区',
    desc: '支持观察/指引/执行三模式控屏；右侧动态多标签工作区默认向右外扩窗口，内置多页签浏览器、终端与 Diff 批注。'
  },
  {
    icon: Puzzle,
    color: '#d97706',
    title: '持久化回滚与 IDE 伴侣联动',
    desc: '支持按轮次安全回滚文件改动，配套 VS Code / Cursor / Windsurf / Antigravity 轻桥接扩展与可编程插件生态。'
  }
];

const APPROVAL_OPTIONS: Array<{ id: ApprovalMode; title: string; desc: string }> = [
  { id: 'ask', title: '询问审批（推荐）', desc: '只读与安全命令自动执行，修改文件或运行其他命令前弹窗确认' },
  { id: 'auto', title: '自动执行', desc: '工作区内自动执行，仅在命中高危命令或工作区外写入时拦截' },
  { id: 'read-only', title: '仅只读', desc: '只允许查阅代码、文档与搜索，禁止任何文件修改或命令执行' }
];

export const OnboardingModal: React.FC<{
  config: HarnessConfig;
  projectCount: number;
  onUpdateConfig: (patch: Partial<HarnessConfig>) => Promise<void>;
  onAddProject: () => Promise<void>;
  onFinish: (openModelsSettings?: boolean) => void;
}> = ({ config, projectCount, onUpdateConfig, onAddProject, onFinish }) => {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [detectedClis, setDetectedClis] = useState<DetectedCliInfo[]>([]);

  useEffect(() => {
    void window.halfHarness
      .detectLocalClis()
      .then((list) => setDetectedClis(list.filter((c) => c.found)))
      .catch(() => undefined);
  }, []);

  const stepMeta: Record<1 | 2 | 3 | 4, { title: string; subtitle: string }> = {
    1: {
      title: '欢迎使用 Half Harness',
      subtitle: '为现代 AI 编程与知识工作打造的本地多模型工作台'
    },
    2: {
      title: '定制语言、外观与工作布局',
      subtitle: '点选即可实时预览整窗材质，之后可随时在设置中微调'
    },
    3: {
      title: '设置默认工作区与安全边界',
      subtitle: '决定新项目的存放位置与智能体执行工具时的审批策略'
    },
    4: {
      title: '接入你的第一个模型',
      subtitle: '配置 API 提供商或桥接本机已安装的 CLI 客户端，即可开始对话'
    }
  };

  return (
    <div className="hh-modal-backdrop fixed inset-0 z-[70] flex items-center justify-center bg-black/32 p-6 backdrop-blur-sm">
      <div className="hh-popover-surface hh-modal-panel flex h-[590px] max-h-[88vh] w-[620px] max-w-[94vw] flex-col overflow-hidden rounded-[26px] p-7">
        {/* Header */}
        <div className="flex shrink-0 flex-col items-center text-center">
          <BrandLogo variant="badge" size={50} />
          <h2 className="mt-3 text-[20px] font-semibold tracking-tight" style={{ color: 'var(--hh-fg)' }}>
            {stepMeta[step].title}
          </h2>
          <p className="mt-1 text-[12.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
            {stepMeta[step].subtitle}
          </p>
        </div>

        {/* 4-Step Progress Pills */}
        <div className="mt-4 flex shrink-0 justify-center gap-2">
          {([1, 2, 3, 4] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setStep(s)}
              aria-label={`Step ${s}`}
              className="h-1.5 rounded-full transition-all"
              style={{
                width: step === s ? 28 : 10,
                backgroundColor:
                  step === s
                    ? 'var(--hh-accent)'
                    : s < step
                      ? 'var(--hh-accent-soft)'
                      : 'var(--hh-border-strong)'
              }}
            />
          ))}
        </div>

        {/* Body (fixed flex region so modal never jumps in height across steps) */}
        <div className="mt-5 min-h-0 flex-1 overflow-y-auto pr-1">
          {step === 1 && (
            <div className="grid grid-cols-2 gap-3">
              {FEATURES.map((f) => {
                const Icon = f.icon;
                return (
                  <div
                    key={f.title}
                    className="rounded-2xl p-4"
                    style={{
                      backgroundColor: 'var(--hh-card)',
                      border: '1px solid var(--hh-border)'
                    }}
                  >
                    <div
                      className="mb-2.5 flex h-8 w-8 items-center justify-center rounded-xl"
                      style={{ backgroundColor: `${f.color}18`, color: f.color }}
                    >
                      <Icon className="h-4 w-4" />
                    </div>
                    <div className="text-[13px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
                      {f.title}
                    </div>
                    <p className="mt-1 text-[11.5px] leading-5" style={{ color: 'var(--hh-fg-muted)' }}>
                      {f.desc}
                    </p>
                  </div>
                );
              })}
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div>
                <div className="mb-2 text-[12px] font-medium" style={{ color: 'var(--hh-fg-muted)' }}>
                  界面语言
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {LANGUAGES.map((lang) => {
                    const active = config.language === lang.id;
                    return (
                      <button
                        key={lang.id}
                        type="button"
                        onClick={() => void onUpdateConfig({ language: lang.id })}
                        className="rounded-full px-3.5 py-1.5 text-[12px] font-medium transition"
                        style={{
                          backgroundColor: active ? 'var(--hh-accent-soft)' : 'var(--hh-well)',
                          color: active ? 'var(--hh-accent)' : 'var(--hh-fg-secondary)',
                          border: active
                            ? '1px solid var(--hh-accent)'
                            : '1px solid var(--hh-border)'
                        }}
                      >
                        {lang.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="mb-2 text-[12px] font-medium" style={{ color: 'var(--hh-fg-muted)' }}>
                  外观材质（实时预览）
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  {THEMES.map((th) => {
                    const active = config.theme === th.id;
                    return (
                      <button
                        key={th.id}
                        type="button"
                        onClick={() => void onUpdateConfig({ theme: th.id })}
                        className="flex items-center justify-between rounded-2xl p-3 text-left transition"
                        style={{
                          backgroundColor: active ? 'var(--hh-accent-soft)' : 'var(--hh-card)',
                          border: active
                            ? '1.5px solid var(--hh-accent)'
                            : '1px solid var(--hh-border)'
                        }}
                      >
                        <div className="flex items-center gap-2.5">
                          <span
                            className="h-7 w-7 shrink-0 rounded-xl"
                            style={{ background: th.bg, border: '1px solid var(--hh-border-strong)' }}
                          />
                          <div>
                            <div className="text-[12.5px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                              {th.name}
                            </div>
                            <div className="text-[10.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
                              {th.desc}
                            </div>
                          </div>
                        </div>
                        {active && <Check className="h-4 w-4 shrink-0" style={{ color: 'var(--hh-accent)' }} />}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="mb-2 text-[12px] font-medium" style={{ color: 'var(--hh-fg-muted)' }}>
                  默认工作布局与右侧栏展开方式
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  {(
                    [
                      ['engineering', Code2, '软件工程', '完整终端、Git 审查与多屏协作'],
                      ['knowledge', Briefcase, '知识工作', '专注阅读、PDF/文档分析与写作']
                    ] as Array<[LayoutDensity, typeof Code2, string, string]>
                  ).map(([id, Icon, label, desc]) => {
                    const active = config.layoutDensity === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => void onUpdateConfig({ layoutDensity: id })}
                        className="flex items-center gap-2.5 rounded-2xl p-3 text-left transition"
                        style={{
                          backgroundColor: active ? 'var(--hh-accent-soft)' : 'var(--hh-card)',
                          border: active
                            ? '1.5px solid var(--hh-accent)'
                            : '1px solid var(--hh-border)'
                        }}
                      >
                        <Icon
                          className="h-4 w-4 shrink-0"
                          style={{ color: active ? 'var(--hh-accent)' : 'var(--hh-fg-muted)' }}
                        />
                        <div>
                          <div className="text-[12.5px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                            {label}
                          </div>
                          <div className="text-[10.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
                            {desc}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
                <div className="mt-2 grid grid-cols-2 gap-2.5">
                  {(
                    [
                      ['outward', ArrowRightFromLine, '向右外扩窗口（推荐）', '打开右侧栏不挤占对话区'],
                      ['inward', ArrowLeftFromLine, '向左挤占对话', '保持应用窗口总宽不变']
                    ] as const
                  ).map(([mode, Icon, label, desc]) => {
                    const active = (config.rightDrawerExpandMode ?? 'outward') === mode;
                    return (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => void onUpdateConfig({ rightDrawerExpandMode: mode })}
                        className="flex items-center gap-2.5 rounded-2xl p-2.5 text-left transition"
                        style={{
                          backgroundColor: active ? 'var(--hh-accent-soft)' : 'var(--hh-card)',
                          border: active
                            ? '1.5px solid var(--hh-accent)'
                            : '1px solid var(--hh-border)'
                        }}
                      >
                        <Icon
                          className="h-4 w-4 shrink-0"
                          style={{ color: active ? 'var(--hh-accent)' : 'var(--hh-fg-muted)' }}
                        />
                        <div>
                          <div className="text-[12px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                            {label}
                          </div>
                          <div className="text-[10.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
                            {desc}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <div
                className="flex items-center justify-between gap-3 rounded-2xl px-4 py-3"
                style={{ backgroundColor: 'var(--hh-card)', border: '1px solid var(--hh-border)' }}
              >
                <div className="flex min-w-0 items-center gap-3">
                  <div
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl"
                    style={{ backgroundColor: 'var(--hh-accent-soft)', color: 'var(--hh-accent)' }}
                  >
                    <FolderOpen className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-[12.5px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
                      默认项目根目录
                    </div>
                    <div
                      className="hh-code-font mt-0.5 truncate text-[11px]"
                      style={{ color: 'var(--hh-fg-muted)' }}
                      title={config.defaultProjectsDir}
                    >
                      {config.defaultProjectsDir}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    const next = await window.halfHarness.pickProjectsDir();
                    if (next) void onUpdateConfig({ defaultProjectsDir: next.defaultProjectsDir });
                  }}
                  className="hh-btn-secondary shrink-0 px-3 py-1 text-[11.5px]"
                >
                  更改…
                </button>
              </div>

              <div>
                <div className="mb-2 flex items-center gap-1.5 text-[12px] font-medium" style={{ color: 'var(--hh-fg-muted)' }}>
                  <Shield className="h-3.5 w-3.5" />
                  默认工具审批策略
                </div>
                <div className="space-y-2">
                  {APPROVAL_OPTIONS.map((opt) => {
                    const active = config.approvalMode === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => void onUpdateConfig({ approvalMode: opt.id })}
                        className="flex w-full items-center justify-between rounded-2xl px-3.5 py-2.5 text-left transition"
                        style={{
                          backgroundColor: active ? 'var(--hh-accent-soft)' : 'var(--hh-card)',
                          border: active
                            ? '1.5px solid var(--hh-accent)'
                            : '1px solid var(--hh-border)'
                        }}
                      >
                        <div>
                          <div className="text-[12.5px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                            {opt.title}
                          </div>
                          <div className="text-[11px]" style={{ color: 'var(--hh-fg-muted)' }}>
                            {opt.desc}
                          </div>
                        </div>
                        {active && <Check className="h-4 w-4 shrink-0" style={{ color: 'var(--hh-accent)' }} />}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div
                className="rounded-2xl px-4 py-3"
                style={{ backgroundColor: 'var(--hh-card)', border: '1px solid var(--hh-border)' }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-[12.5px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                      单轮最大执行步数
                    </div>
                    <div className="mt-0.5 text-[11px]" style={{ color: 'var(--hh-fg-muted)' }}>
                      达到上限后柔和暂停并可一键继续（重复死循环仍受安全拦截保护）
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        [60, '60 步'],
                        [200, '200 步（推荐）'],
                        [500, '500 步'],
                        [0, '无限制']
                      ] as const
                    ).map(([val, label]) => {
                      const active = (config.maxStepsPerTurn ?? 200) === val;
                      return (
                        <button
                          key={val}
                          type="button"
                          onClick={() => void onUpdateConfig({ maxStepsPerTurn: val })}
                          className="rounded-full px-2.5 py-1 text-[11.5px] font-medium transition"
                          style={{
                            backgroundColor: active ? 'var(--hh-accent-soft)' : 'var(--hh-well)',
                            color: active ? 'var(--hh-accent)' : 'var(--hh-fg-secondary)',
                            border: active
                              ? '1px solid var(--hh-accent)'
                              : '1px solid var(--hh-border)'
                          }}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-3">
              <button
                type="button"
                onClick={() => onFinish(true)}
                className="flex w-full items-center justify-between gap-3 rounded-2xl p-4 text-left transition"
                style={{
                  backgroundColor: 'var(--hh-accent-soft)',
                  border: '1.5px solid var(--hh-accent)'
                }}
              >
                <div className="flex items-center gap-3">
                  <div
                    className="flex h-10 w-10 items-center justify-center rounded-xl"
                    style={{ backgroundColor: 'var(--hh-accent)', color: 'var(--hh-accent-fg)' }}
                  >
                    <Sparkles className="h-5 w-5" />
                  </div>
                  <div>
                    <div className="text-[13.5px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
                      立即添加模型提供商
                    </div>
                    <div className="mt-0.5 text-[11.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
                      {config.endpoints.length > 0
                        ? `已配置 ${config.endpoints.length} 个提供商，点击管理或继续添加`
                        : '支持 OpenAI / Anthropic / DeepSeek 与 Codex / Claude / Gemini / OpenCode / dsh 本机 CLI'}
                    </div>
                  </div>
                </div>
                <ArrowRight className="h-4 w-4 shrink-0" style={{ color: 'var(--hh-accent)' }} />
              </button>

              {detectedClis.length > 0 && (
                <div
                  className="flex items-center gap-2.5 rounded-2xl px-4 py-3 text-[12px]"
                  style={{ backgroundColor: 'var(--hh-green-bg)', color: 'var(--hh-green)' }}
                >
                  <GitBranch className="h-4 w-4 shrink-0" />
                  <span>
                    已在本机检测到 {detectedClis.map((c) => c.name).join('、')}，可在「模型与 API」中一键桥接。
                  </span>
                </div>
              )}

              <button
                type="button"
                onClick={() => void onAddProject()}
                className="flex w-full items-center justify-between gap-3 rounded-2xl p-4 text-left transition"
                style={{
                  backgroundColor: 'var(--hh-card)',
                  border: '1px solid var(--hh-border-strong)'
                }}
              >
                <div className="flex items-center gap-3">
                  <div
                    className="flex h-9 w-9 items-center justify-center rounded-xl"
                    style={{ backgroundColor: 'var(--hh-well)', color: 'var(--hh-fg-secondary)' }}
                  >
                    <FolderPlus className="h-4 w-4" />
                  </div>
                  <div>
                    <div className="text-[13px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
                      {projectCount > 0 ? `已挂载 ${projectCount} 个本地项目` : '挂载第一个本地项目文件夹（可选）'}
                    </div>
                    <div className="mt-0.5 text-[11.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
                      不选择也可直接自由对话，仅在需要写文件时按会话独立保存，不会自动生成杂乱项目
                    </div>
                  </div>
                </div>
                {projectCount > 0 && <Check className="h-4 w-4" style={{ color: 'var(--hh-green)' }} />}
              </button>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="mt-4 flex shrink-0 items-center justify-between pt-3" style={{ borderTop: '1px solid var(--hh-divider)' }}>
          <div className="flex items-center gap-3">
            {step > 1 ? (
              <button
                type="button"
                onClick={() => setStep((s) => (s > 1 ? ((s - 1) as 1 | 2 | 3 | 4) : s))}
                className="inline-flex items-center gap-1 text-[12px] font-medium transition hover:underline"
                style={{ color: 'var(--hh-fg-muted)' }}
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                上一步
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onFinish(false)}
                className="text-[12px] font-medium transition hover:underline"
                style={{ color: 'var(--hh-fg-muted)' }}
              >
                跳过引导
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {step < 4 ? (
              <button
                type="button"
                onClick={() => setStep((s) => ((s + 1) as 1 | 2 | 3 | 4))}
                className="hh-btn-primary px-5 py-2 text-[12.5px]"
              >
                下一步
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onFinish(false)}
                className="hh-btn-primary px-5 py-2 text-[12.5px]"
              >
                进入工作台
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
