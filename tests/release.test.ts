import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('..', import.meta.url));

describe('公開のワークフロー（REL-01・TST-04、docs/architecture.md 5.15）', () => {
  const text = readFileSync(join(root, '.github/workflows/ci.yml'), 'utf8');
  const jobs = text.slice(text.indexOf('\njobs:'));
  const [check, deploy] = [jobs.slice(0, jobs.indexOf('\n  deploy:')), jobs.slice(jobs.indexOf('\n  deploy:'))];
  const ON_MAIN = "if: github.event_name == 'push' && github.ref == 'refs/heads/main'";
  /** 公開するものを渡すのは、2 台のうち 1 台だけ */
  const ONCE = ON_MAIN.replace('if: ', "if: matrix.cpu == 'x64' && ");

  it('x64 と arm64 の 2 台で走らせ、片方が失敗しても、もう片方は終わりまで見る', () => {
    expect([...check.matchAll(/- cpu: (\S+)\n {12}os: (\S+)\n/g)].map(([, cpu, os]) => [cpu, os])).toEqual([
      ['x64', 'ubuntu-24.04'],
      ['arm64', 'ubuntu-24.04-arm'],
    ]);
    expect(check).toMatch(/^ {4}runs-on: \$\{\{ matrix\.os \}\}$/m);
    expect(check).toMatch(/^ {6}fail-fast: false$/m);
    expect(text).not.toMatch(/exclude:/);
  });

  it('CPU・型検査・lint・テスト・ビルド・dist の確かめを、この順に行う。失敗を見逃す書き方は無い', () => {
    const runs = [...check.matchAll(/^ {8}run: (.+)$/gm)].map(([, command]) => command);
    expect(runs).toEqual(['test "$(node -p process.arch)" = "${{ matrix.cpu }}"', 'npm ci', 'npm run typecheck', 'npm run lint', 'npm run test', 'npm run build', 'node scripts/check-dist.mjs dist --base /engine-lens/']);
    expect(check).toContain('VITE_BASE_PATH: /engine-lens/');
    expect(text).not.toMatch(/continue-on-error|always\(\)|failure\(\)|\|\| true/);
    // 確かめる手順に、条件を付けて飛ばさない。条件があるのは、公開するものを渡す手順だけ
    expect(check.match(/\bif: .+/g)).toEqual([ONCE]);
    expect(check.indexOf(ONCE)).toBeGreaterThan(check.indexOf('check-dist.mjs'));
  });

  it('公開は、2 台の確かめがどちらも通った後、main への push のときだけ', () => {
    expect(deploy).toMatch(/^ {4}needs: check$/m);
    expect(deploy.match(/\bif: .+/g)).toEqual([ON_MAIN]);
    // 公開の権限は、公開の処理だけが持つ
    expect(text.match(/^.*: (?:read|write)$/gm)?.map((line) => line.trim())).toEqual(['contents: read', 'pages: write', 'id-token: write']);
    expect(check).not.toContain('permissions:');
    expect(deploy).toMatch(/environment:\n {6}name: github-pages\n/);
  });

  it('使う Actions と、渡すフォルダーが決めたとおり。同じブランチのものは、順に走らせる', () => {
    expect([...text.matchAll(/uses: (.+)$/gm)].map(([, name]) => name)).toEqual([
      'actions/checkout@v7',
      'actions/setup-node@v7',
      'actions/upload-pages-artifact@v5',
      'actions/deploy-pages@v5',
    ]);
    expect(check).toMatch(/upload-pages-artifact@v5\n {8}with:\n {10}path: dist\n/);
    // どのブランチの push と pull request でも走る。取り出した後に、書き込める鍵を残さない
    expect(text).toMatch(/^on:\n {2}push:\n {4}branches: \['\*\*'\]\n {2}pull_request:\n\n/m);
    expect(check).toMatch(/^ {10}persist-credentials: false$/m);
    expect(check).toMatch(/^ {10}node-version: 24$/m);
    expect(text).toMatch(/^concurrency:\n {2}group: ci-\$\{\{ github\.ref \}\}\n {2}cancel-in-progress: false$/m);
  });
});

describe('dist の確かめ（REL-01・REL-02、docs/architecture.md 5.15）', () => {
  const work = mkdtempSync(join(tmpdir(), 'engine-lens-dist-'));
  afterAll(() => rmSync(work, { recursive: true }));
  const good = join(work, 'good');
  const original = (name: string): string => readFileSync(join(root, 'node_modules', name, 'LICENSE'), 'utf8');
  const own = readFileSync(join(root, 'LICENSE'), 'utf8');
  const license = (name: string): string => `## ${name} - 1.0.0 (MIT)\n\n${original(name)}\n\n`;
  const PAGE = '<!doctype html><link rel="icon" href="/engine-lens/favicon.svg" /><script type="module" crossorigin src="/engine-lens/assets/index-a_B-1.js"></script><link rel="stylesheet" href="/engine-lens/assets/index-c.css">';
  mkdirSync(join(good, 'assets'), { recursive: true });
  const files = {
    'index.html': PAGE,
    'favicon.svg': '<svg/>',
    'license.txt': own,
    'third-party-licenses.md': `# Licenses\n\n${['react-dom', 'react', 'scheduler'].map(license).join('')}`,
    'tailwindcss-license.txt': original('tailwindcss'),
    'assets/index-a_B-1.js': 'x',
    'assets/index-c.css': 'x',
  };
  for (const [name, content] of Object.entries(files)) writeFileSync(join(good, name), content);
  const run = (dir: string, base = '/engine-lens/') => {
    const { status, stderr } = spawnSync(process.execPath, [join(root, 'scripts/check-dist.mjs'), dir, '--base', base], { encoding: 'utf8' });
    return { status, stderr };
  };
  let count = 0;
  /** そろったものを写し、1 か所だけ変える。content が null なら消す */
  const broken = (name: string, content: string | null) => {
    const dir = join(work, `broken-${(count += 1)}`);
    cpSync(good, dir, { recursive: true });
    mkdirSync(join(dir, name, '..'), { recursive: true });
    if (content === null) rmSync(join(dir, name));
    else writeFileSync(join(dir, name), content);
    return run(dir);
  };

  it('そろっていれば通る', () => {
    expect(run(good)).toEqual({ status: 0, stderr: '' });
  });

  it.each([
    ['index.html', null, 'index.html が無い'],
    ['index.html', PAGE.replaceAll('/engine-lens/', '/'), '/engine-lens/ の下でない'],
    ['index.html', PAGE.replace('/engine-lens/assets/index-c.css', 'https://example.com/a.css'), '/engine-lens/ の下でない'],
    ['index.html', PAGE.replace(' type="module"', ''), 'スクリプトを読んでいない'],
    ['index.html', PAGE.replace(/<link rel="stylesheet"[^>]*>/, ''), 'スタイルを読んでいない'],
    ['index.html', `${PAGE}<script>1</script>`, '読むファイルの分からないタグ'],
    ['index.html', PAGE.replace(/<script.*<\/script>/, '<!-- $& -->'), 'スクリプトを読んでいない'],
    ['index.html', PAGE.replace('rel="stylesheet"', 'rel="preload"'), 'スタイルを読んでいない'],
    ['index.html', PAGE.replace('/engine-lens/favicon.svg', '/engine-lens/../good/favicon.svg'), '/engine-lens/ の下でない'],
    ['index.html', PAGE.replace('/engine-lens/favicon.svg', '//example.com/engine-lens/favicon.svg'), '/engine-lens/ の下でない'],
    ['index.html', `${PAGE}<img src="https://example.com/a.png">`, '/engine-lens/ の下でない'],
    ['index.html', `${PAGE}<img src='https://example.com/a.png'>`, '読むファイルの分からないタグ'],
    ['index.html', `${PAGE}<img src="https://">`, '/engine-lens/ の下でない'],
    ['index.html', `${PAGE}<link rel="preload" href="/engine-lens/">`, '/engine-lens/ が無い'],
    ['index.html', `${PAGE}<img srcset="https://example.com/a.png 2x">`, '確かめていないタグ'],
    ['index.html', `${PAGE}<iframe srcdoc="x"></iframe>`, '確かめていないタグ'],
    ['assets/index-c.css', 'a{background:url(https://example.com/a.png)}', 'ほかのファイルを読んでいる'],
    ['assets/index-c.css', '@import "https://example.com/a.css";', 'ほかのファイルを読んでいる'],
    ['license.txt', null, 'Engine Lens の表示が無い'],
    ['license.txt', own.replace('rex0220', 'someone'), 'Engine Lens の表示が無い'],
    ['tailwindcss-license.txt', null, 'tailwindcss の表示が無い'],
    ['tailwindcss-license.txt', original('tailwindcss').slice(0, 400), 'tailwindcss の表示が無い'],
    ['assets/index-a_B-1.js', null, 'index-a_B-1.js が無い'],
    ['assets/index-c.css', '', 'index-c.css が無い'],
    ['third-party-licenses.md', null, 'react の表示が無い'],
    ['third-party-licenses.md', files['third-party-licenses.md'].replace(license('react'), ''), 'に、react の表示が無い'],
    ['third-party-licenses.md', files['third-party-licenses.md'].replace(license('react-dom'), ''), 'に、react-dom の表示が無い'],
    ['third-party-licenses.md', files['third-party-licenses.md'].replace(license('scheduler'), '## scheduler - 1.0.0 (MIT)\n'), 'scheduler の表示が無い'],
    ['prototypes/viewer.html', 'x', '公開しないはずのファイルがある: prototypes/viewer.html'],
    ['assets/index-a_B-1.js.map', 'x', '公開しないはずのファイルがある: assets/index-a_B-1.js.map'],
  ])('%s を壊すと、見つける（%#）', (name, content, message) => {
    const { status, stderr } = broken(name, content);
    expect(status).toBe(1);
    expect(stderr).toContain(message);
  });

  it('別の場所のために作ったものは通さない', () => {
    expect(run(good, '/other/').status).toBe(1);
  });

  it('置く場所を省くと、サイトの根に置くものとして見る', () => {
    writeFileSync(join(good, 'index.html'), PAGE.replaceAll('/engine-lens/', '/'));
    expect(spawnSync(process.execPath, [join(root, 'scripts/check-dist.mjs'), good]).status).toBe(0);
  });
});
