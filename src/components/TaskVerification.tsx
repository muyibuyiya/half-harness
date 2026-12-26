import { useState } from 'react';
import { useI18n } from '../i18n';
import type {
  AgentTask,
  CheckName,
  TaskAction,
  VerificationPlan,
  VerificationReport,
  VerifyRequest
} from '../types';

const strings = {
  'zh-CN': {
    title: '验收策略',
    manual: '手动',
    advisory: '建议',
    strict: '严格',
    verify: '运行检查',
    stop: '停止检查',
    accept: '验收通过',
    passed: '通过',
    failed: '失败',
    running: '检查中',
    cancelled: '已停止',
    skipped: '跳过',
    timeout: '超时',
    stale: '工作区已变化，请重新检查',
    override: '我已审阅未通过的检查，仍要放行',
    overridden: '已人工放行',
    choose: '添加验收检查',
    hint: '交付后自动检查，重试沿用此策略。npm 脚本可修改文件，请仅在可信项目启用。需审批时请手动运行检查。',
    diff: 'Git 差异与空白检查',
    review: '对照上方验收条件检查交付物。通过后可能启动下游任务。'
  },
  'zh-TW': {
    title: '驗收策略',
    manual: '手動',
    advisory: '建議',
    strict: '嚴格',
    verify: '執行檢查',
    stop: '停止檢查',
    accept: '驗收通過',
    passed: '通過',
    failed: '失敗',
    running: '檢查中',
    cancelled: '已停止',
    skipped: '略過',
    timeout: '逾時',
    stale: '工作區已變更，請重新檢查',
    override: '已檢閱未通過的檢查，仍要放行',
    overridden: '已手動放行',
    choose: '新增驗收檢查',
    hint: '交付後自動檢查，重試沿用此策略。npm 指令碼可修改檔案，請僅在可信專案啟用。需要核准時請手動執行。',
    diff: 'Git 差異與空白檢查',
    review: '請依驗收條件檢查成果。通過後可能啟動後續任務。'
  },
  'en-US': {
    title: 'Verification',
    manual: 'Manual',
    advisory: 'Advisory',
    strict: 'Strict',
    verify: 'Run checks',
    stop: 'Stop checks',
    accept: 'Accept',
    passed: 'Passed',
    failed: 'Failed',
    running: 'Checking',
    cancelled: 'Stopped',
    skipped: 'Skipped',
    timeout: 'Timeout',
    stale: 'Workspace changed. Run checks again.',
    override: 'I reviewed the unsuccessful checks and want to proceed',
    overridden: 'Accepted with override',
    choose: 'Add checks',
    hint: 'Checks run after delivery and retries. npm scripts can change files. Enable only in trusted projects. Run manually if approval is needed.',
    diff: 'Git diff and whitespace',
    review: 'Compare the delivery with the criteria. Accepting can start dependent tasks.'
  },
  'ja-JP': {
    title: '検証方法',
    manual: '手動',
    advisory: '推奨',
    strict: '厳格',
    verify: '検証を実行',
    stop: '検証を停止',
    accept: '承認',
    passed: '成功',
    failed: '失敗',
    running: '検証中',
    cancelled: '停止',
    skipped: 'スキップ',
    timeout: 'タイムアウト',
    stale: '変更があります。再検証してください。',
    override: '失敗した項目を確認し、続行します',
    overridden: '手動で承認済み',
    choose: '検証を追加',
    hint: '作業後と再実行後に自動検証します。npm スクリプトはファイルを変更できるため、信頼できるプロジェクトのみで有効にしてください。承認が必要な場合は手動で実行します。',
    diff: 'Git 差分と空白の検査',
    review: '成果物と受け入れ条件を確認してください。承認後に後続タスクが始まる場合があります。'
  }
};
const commands = {
  diff: 'Git diff',
  typecheck: 'npm run typecheck',
  test: 'npm test',
  build: 'npm run build'
};
const button = 'hh-btn-secondary px-3 py-1';

export function readPlan(data: FormData): VerificationPlan | undefined {
  const mode = data.get('verification');
  if (mode !== 'strict' && mode !== 'advisory') return undefined;
  return { mode, checks: data.getAll('checks') as CheckName[] };
}

export function VerificationFields({ manual = true }: { manual?: boolean }) {
  const t = strings[useI18n().locale];
  const [mode, setMode] = useState(manual ? 'manual' : 'advisory');
  return (
    <fieldset className="space-y-2 min-w-0">
      <label>
        {t.title}　
        <select
          className="bg-[var(--hh-well)] rounded-lg py-1 px-2"
          name="verification"
          value={mode}
          onChange={(e) => setMode(e.target.value)}
        >
          {manual && <option value="manual">{t.manual}</option>}
          <option value="advisory">{t.advisory}</option>
          <option value="strict">{t.strict}</option>
        </select>
      </label>
      {mode !== 'manual' && (
        <>
          <div className="flex flex-wrap gap-3">
            {Object.entries(commands).map(([key, value]) => (
              <label key={key} className="flex gap-1 items-center">
                <input type="checkbox" name="checks" value={key} defaultChecked={key === 'diff'} />
                {key === 'diff' ? t.diff : value}
              </label>
            ))}
          </div>
          <p className="text-[var(--hh-fg-secondary)]">{t.hint}</p>
        </>
      )}
    </fieldset>
  );
}

export function CheckReport({ report }: { report: VerificationReport }) {
  const t = strings[useI18n().locale];
  return (
    <div className="mt-2 space-y-1">
      <b className={report.status === 'passed' ? 'text-[var(--hh-green)]' : 'text-[var(--hh-accent)]'}>
        {t[report.status]} · {new Date(report.startedAt).toLocaleString()}{' '}
        {report.overridden && t.overridden}
      </b>
      {report.error && <p>{report.error}</p>}
      {report.checks.map((check) => (
        <details key={check.name}>
          <summary className="cursor-pointer">
            {commands[check.name]} · {t[check.status]} · {check.durationMs} ms{' '}
            {check.exitCode != null && ' · exit ' + check.exitCode}
          </summary>
          <pre className="max-h-56 overflow-auto whitespace-pre-wrap break-all rounded-md p-2 bg-[var(--hh-card)]">
            {check.output}
          </pre>
        </details>
      ))}
    </div>
  );
}

export function ReviewActions({
  task,
  act,
  verify,
  busy
}: {
  task: AgentTask;
  act: (a: TaskAction) => void;
  verify: (r: VerifyRequest) => void;
  busy: boolean;
}) {
  const t = strings[useI18n().locale];
  const [override, set] = useState(false);
  const report = task.attempts.at(-1)?.report;
  const plan = task.verification;
  const advisory = plan?.mode === 'advisory' && report?.status === 'failed' && !!report.revision;
  const running = report?.status === 'running';
  return (
    <div className="w-full grid gap-2">
      <p>
        {t[plan?.mode ?? 'manual']} · {t.review}
      </p>
      {!plan && (
        <details>
          <summary className="cursor-pointer">{t.choose}</summary>
          <form
            className="grid gap-2 my-2"
            onSubmit={(e) => {
              e.preventDefault();
              verify({ id: task.id, plan: readPlan(new FormData(e.currentTarget)) });
            }}
          >
            <VerificationFields manual={false} />
            <button className={button}>{t.verify}</button>
          </form>
        </details>
      )}
      {advisory && (
        <label>
          <input type="checkbox" checked={override} onChange={(e) => set(e.target.checked)} />{' '}
          {t.override}
        </label>
      )}
      <div className="flex gap-2">
        {plan && (
          <button className={button} onClick={() => verify({ id: task.id, stop: running })}>
            {running ? t.stop : t.verify}
          </button>
        )}
        <button
          className="hh-btn-primary px-3 py-1"
          disabled={busy || (!!plan && report?.status !== 'passed' && !(advisory && override))}
          onClick={() =>
            act({ type: 'accept', id: task.id, reportId: report?.id, override: advisory && override })
          }
        >
          {t.accept}
        </button>
      </div>
    </div>
  );
}
