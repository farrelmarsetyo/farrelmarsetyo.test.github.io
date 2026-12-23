import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

const ROOT = resolve(import.meta.dirname, '../..');
const SCRIPT = resolve(ROOT, 'tools/build/publish-report.sh');
const hasBash = spawnSync('bash', ['--version']).status === 0;

interface Run {
  build?: string;
  install?: string;
  pages?: string;
  files?: string;
  node?: string;
  upload?: string;
  contentReport?: string;
  buildLog?: string;
}

/** Runs the report script the way the workflow does and returns what it wrote to the summary page. */
function report(run: Run): string {
  const dir = mkdtempSync(join(tmpdir(), 'publish-report-'));
  const summary = join(dir, 'summary.md');
  const contentReport = join(dir, 'content-report.md');
  const buildLog = join(dir, 'build.log');
  writeFileSync(summary, '');
  if (run.contentReport !== undefined) writeFileSync(contentReport, run.contentReport);
  if (run.buildLog !== undefined) writeFileSync(buildLog, run.buildLog);
  const result = spawnSync('bash', [SCRIPT], {
    env: {
      PATH: process.env.PATH,
      FILES: run.files ?? 'success',
      NODE: run.node ?? 'success',
      PAGES: run.pages ?? 'success',
      INSTALL: run.install ?? 'success',
      BUILD: run.build ?? 'success',
      ...(run.upload === undefined ? {} : { UPLOAD: run.upload }),
      CONTENT_REPORT: contentReport,
      BUILD_LOG: buildLog,
      GITHUB_STEP_SUMMARY: summary,
    },
    encoding: 'utf8',
  });
  expect(result.status).toBe(0);
  expect(result.stderr).toBe('');
  return readFileSync(summary, 'utf8');
}

const GOOD_REPORT = '## Content check\n\n0 mistakes to fix, 0 warnings, 2 things still to do. 3 items are ready to show. The site can be built.\n\n### Still to do\n\n- **settings.yml, line 50**: "photo" still says TODO, so no photo is shown.\n';
const BAD_REPORT =
  '## The site was not updated\n\n1 mistake to fix, 0 warnings, 2 things still to do. The site was NOT updated: fix the mistakes above and it will build again.\n\n### Mistakes to fix\n\n- **projects/igem-2025.md, line 4**: the date "Oct 25" isn\'t a date I can read. Write it like 2025-10-25.\n';

describe.skipIf(!hasBash)('the report of a publishing run (tools/build/publish-report.sh)', () => {
  it('a build that passed: says so first, then the content report with the TODO list', () => {
    const text = report({ build: 'success', contentReport: GOOD_REPORT });
    expect(text.startsWith('## The build passed\n')).toBe(true);
    expect(text).toContain('**Put it online**');
    expect(text).toContain('## Content check');
    expect(text).toContain('"photo" still says TODO');
    expect(text).not.toContain('NOT updated');
  });

  it('a mistake in my-site/: NOT updated, the last version stays, and the mistake with its file and line', () => {
    const text = report({ build: 'failure', contentReport: BAD_REPORT, buildLog: 'Content check of my-site/\n' });
    expect(text.startsWith('## The site was NOT updated\n')).toBe(true);
    expect(text).toContain('The last working version is still online.');
    expect(text).toContain('**What to fix:** the mistakes listed below.');
    expect(text).toContain('**projects/igem-2025.md, line 4**: the date "Oct 25"');
    // The verdict is said once, as a heading.
    expect(text.match(/^## /gm)).toHaveLength(1);
    // A content mistake never comes with the build log.
    expect(text).not.toContain('```');
  });

  it('a programming fault: NOT updated, says it is not a typing mistake, and shows the end of the log safely', () => {
    const log = ['first line', '\u001b[31msrc/App.tsx(3,1): error TS2304: Cannot find name "x".\u001b[0m', '::error file=a.ts::hidden command', '```', ''].join('\n');
    const text = report({ build: 'failure', contentReport: '', buildLog: log });
    expect(text.startsWith('## The site was NOT updated\n')).toBe(true);
    expect(text).toContain('not caused by a typing mistake in the my-site folder');
    expect(text).toContain('src/App.tsx(3,1): error TS2304');
    expect(text).not.toContain('\u001b');
    expect(text).not.toContain('::error');
    // Exactly one opening and one closing fence: the log cannot break out of its box.
    expect(text.match(/```/g)).toHaveLength(2);
  });

  it('a long log is cut to its last 40 lines', () => {
    const log = Array.from({ length: 200 }, (_, i) => `line ${i + 1}`).join('\n');
    const text = report({ build: 'failure', buildLog: log });
    expect(text).toContain('line 200');
    expect(text).toContain('line 161');
    expect(text).not.toContain('line 160\n');
  });

  it('GitHub Pages not switched on: says where to switch it on', () => {
    const text = report({ pages: 'failure', install: 'skipped', build: 'skipped' });
    expect(text.startsWith('## The site was NOT updated\n')).toBe(true);
    expect(text).toContain('**Settings**, then **Pages**');
    expect(text).toContain('**GitHub Actions**');
    expect(text).toContain('Re-run all jobs');
    // On the very first run nothing has ever been online: the report must not claim otherwise.
    expect(text).not.toContain('The last working version is still online');
    expect(text).toContain('If this is the first time, there is no site yet');
    // A private repository on a free account has no Source to choose.
    expect(text).toContain('the repository is private');
    expect(text).toContain('**Change to public**');
  });

  it('a re-run is explained to the last click, and on the newest run', () => {
    for (const text of [report({ pages: 'failure', install: 'skipped', build: 'skipped' }), report({ install: 'failure', build: 'skipped' }), report({ build: 'cancelled' })]) {
      expect(text).toContain('Do this on the newest run (the top line under the **Actions** tab)');
      expect(text).toContain('then press the green **Re-run jobs** button in the small window that opens');
    }
  });

  it('built, but GitHub could not take the finished site: NOT updated, with the content report', () => {
    const text = report({ build: 'success', upload: 'failure', contentReport: GOOD_REPORT });
    expect(text.startsWith('## The site was NOT updated\n')).toBe(true);
    expect(text).toContain('The last working version is still online.');
    expect(text).toContain('**What to fix:** nothing in your files.');
    expect(text).toContain('Re-run all jobs');
    expect(text).toContain('## Content check');
    expect(text).not.toContain('The build passed');
    expect(report({ build: 'success', upload: 'success', contentReport: GOOD_REPORT }).startsWith('## The build passed\n')).toBe(true);
  });

  it('the tools could not be installed, or the run was stopped: nothing to fix in the files', () => {
    expect(report({ install: 'failure', build: 'skipped' })).toContain('could not be downloaded');
    expect(report({ build: 'cancelled' })).toContain('This run was stopped before it finished');
    expect(report({ files: 'failure', node: 'skipped', pages: 'skipped', install: 'skipped', build: 'skipped' })).toContain('nothing in your files');
  });
});

interface Step {
  name?: string;
  id?: string;
  uses?: string;
  run?: string;
  if?: string;
  with?: Record<string, unknown>;
  env?: Record<string, string>;
}
interface Workflow {
  name: string;
  on: Record<string, unknown>;
  permissions: Record<string, string>;
  concurrency?: { group: string; 'cancel-in-progress': boolean };
  jobs: Record<string, { needs?: string; steps: Step[]; environment?: unknown; 'timeout-minutes'?: number }>;
}

function workflow(file: string): Workflow {
  return parse(readFileSync(resolve(ROOT, '.github/workflows', file), 'utf8')) as Workflow;
}

describe('the workflow that publishes the site (.github/workflows/publish.yml)', () => {
  const publish = workflow('publish.yml');
  const build = publish.jobs.build.steps;
  const deploy = publish.jobs.deploy.steps;
  const uses = (steps: Step[]) => steps.flatMap((step) => (step.uses ? [step.uses] : []));

  it('runs on every push to main and by hand, with the least permissions', () => {
    expect(publish.name).toBe('Publish the site');
    expect(publish.on).toEqual({ push: { branches: ['main'] }, workflow_dispatch: null });
    expect(publish.permissions).toEqual({ contents: 'read', pages: 'write', 'id-token': 'write' });
  });

  it('lets a second edit wait instead of cutting a running publish off', () => {
    expect(publish.concurrency).toEqual({ group: 'pages', 'cancel-in-progress': false });
  });

  it('builds with Node 22, "npm ci" and "npm run build", and hands dist/ to the official Pages actions', () => {
    expect(uses(build)).toEqual(['actions/checkout@v7', 'actions/setup-node@v7', 'actions/configure-pages@v6', 'actions/upload-pages-artifact@v5']);
    expect(uses(deploy)).toEqual(['actions/deploy-pages@v5']);
    expect(build.find((step) => step.id === 'node')?.with).toEqual({ 'node-version': 22, cache: 'npm' });
    expect(build.find((step) => step.id === 'install')?.run).toBe('npm ci');
    expect(build.find((step) => step.id === 'build')?.run).toContain('npm run build');
    expect(build.find((step) => step.uses?.startsWith('actions/upload-pages-artifact'))?.with?.path).toBe('dist');
    expect(publish.jobs.deploy.needs).toBe('build');
  });

  it('passes the base path and the address GitHub Pages reports to the build', () => {
    expect(build.find((step) => step.id === 'build')?.env).toEqual({
      SITE_BASE_PATH: '${{ steps.pages.outputs.base_path }}',
      SITE_ADDRESS: '${{ steps.pages.outputs.base_url }}',
    });
  });

  it('a failed build cannot deploy: the upload has no "always", and deploy needs build', () => {
    const order = build.map((step) => step.id ?? step.uses ?? step.name);
    expect(order.indexOf('build')).toBeLessThan(order.indexOf('upload'));
    expect(build.find((step) => step.id === 'upload')?.uses).toMatch(/^actions\/upload-pages-artifact@/);
    for (const step of build) {
      if (step.uses?.startsWith('actions/upload-pages-artifact')) expect(step.if).toBeUndefined();
    }
    // The pipe to "tee" must not hide a failed build.
    expect(build.find((step) => step.id === 'build')?.run).toContain('set -o pipefail');
    // The report is written after the upload, so that it can say when the upload failed.
    expect(order.findIndex((name) => name === 'upload')).toBeLessThan(build.findIndex((step) => step.name === 'Write the report'));
    expect(build.find((step) => step.name === 'Write the report')?.env?.UPLOAD).toBe('${{ steps.upload.outcome }}');
    // Only the two report steps run after a failure.
    expect(build.filter((step) => step.if !== undefined).map((step) => step.name)).toEqual(['Write the report']);
    expect(deploy.filter((step) => step.if !== undefined).map((step) => step.name)).toEqual(['Write the report']);
  });

  it.skipIf(!hasBash)('still writes a report when the files could not be fetched and the report script is not there', () => {
    const script = build.find((step) => step.name === 'Write the report')?.run ?? '';
    const dir = mkdtempSync(join(tmpdir(), 'no-files-report-'));
    const summary = join(dir, 'summary.md');
    writeFileSync(summary, '');
    // An empty folder stands in for a runner on which "Get the files" failed.
    const result = spawnSync('bash', ['-eo', 'pipefail', '-c', script], {
      cwd: dir,
      env: { PATH: process.env.PATH, FILES: 'failure', BUILD: 'skipped', GITHUB_STEP_SUMMARY: summary },
      encoding: 'utf8',
    });
    expect(result.status).toBe(0);
    const text = readFileSync(summary, 'utf8');
    expect(text.startsWith('## The site was NOT updated\n')).toBe(true);
    expect(text).toContain('**What to fix:** nothing in your files.');
    expect(text).toContain('Re-run all jobs');
    // With the files there, the same step runs the real script.
    expect(script).toContain('bash tools/build/publish-report.sh');
  });

  it.skipIf(!hasBash)('says in plain words whether the new version went online', () => {
    const script = deploy.find((step) => step.name === 'Write the report')?.run ?? '';
    const run = (outcome: string): string => {
      const dir = mkdtempSync(join(tmpdir(), 'deploy-report-'));
      const summary = join(dir, 'summary.md');
      writeFileSync(summary, '');
      const result = spawnSync('bash', ['-eo', 'pipefail', '-c', script], {
        env: { PATH: process.env.PATH, DEPLOY: outcome, SITE_URL: 'https://example.github.io/site/', GITHUB_STEP_SUMMARY: summary },
        encoding: 'utf8',
      });
      expect(result.status).toBe(0);
      return readFileSync(summary, 'utf8');
    };
    expect(run('success')).toContain('## The site was updated');
    expect(run('success')).toContain('https://example.github.io/site/');
    const failed = run('failure');
    expect(failed).toContain('## The site was NOT updated');
    expect(failed).toContain('The last working version is still online.');
    expect(failed).toContain('**What to fix:**');
  });
});

describe('the workflow that runs the tests (.github/workflows/checks.yml)', () => {
  const checks = workflow('checks.yml');

  it('never runs on a push, so slow tests cannot hold up publishing', () => {
    expect(checks.name).toBe('Run the tests');
    expect(Object.keys(checks.on).sort()).toEqual(['pull_request', 'workflow_dispatch']);
    expect(checks.permissions).toEqual({ contents: 'read' });
    expect(checks.jobs.test.steps.map((step) => step.run).filter(Boolean)).toEqual(['npm ci', 'npm test']);
  });
});
