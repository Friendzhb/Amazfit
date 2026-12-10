import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const args = process.argv.slice(2);
const profileFile = path.join(root, '.ringpilot', 'phone.json');
let cwd = root;

if (fs.existsSync(profileFile)) {
  const { id, url, token } = JSON.parse(fs.readFileSync(profileFile, 'utf8'));
  if (!id || !/^https?:\/\//i.test(url) || typeof token !== 'string' || token.length < 16) {
    throw new Error('个人预览配置缺少中继地址或只读令牌');
  }
  process.umask(0o077);
  cwd = fs.mkdtempSync(path.join(root, '.ringpilot', 'preview-'));
  process.once('exit', () => fs.rmSync(cwd, { recursive: true, force: true }));
  for (const entry of ['app.js', 'app.json', 'package.json', 'icon.png', 'assets', 'app-side', 'app-service', 'page', 'setting', 'utils']) {
    fs.cpSync(path.join(root, entry), path.join(cwd, entry), { recursive: true });
  }
  fs.symlinkSync(path.join(root, 'node_modules'), path.join(cwd, 'node_modules'), 'junction');
  fs.writeFileSync(path.join(cwd, 'app-side', 'relay-profile.js'),
    'export var relayProfile = ' + JSON.stringify({ id, url, token }) + '\n', { mode: 0o600 });
  if (!args.includes('--local')) args.push('--local');
}

const cli = path.join(root, 'node_modules', '@zeppos', 'zeus-cli', 'bin', 'main.js');
const child = spawn(process.execPath, [cli, 'preview', ...args], { cwd, stdio: 'inherit' });
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
child.once('error', (err) => { console.error(err.message); process.exitCode = 1; });
child.once('exit', (code, signal) => { process.exitCode = code ?? (signal === 'SIGINT' ? 130 : 1); });
