import { spawn } from 'node:child_process';

const isWin = process.platform === 'win32';
const npmCmd = isWin ? 'npm.cmd' : 'npm';

const api = spawn(process.execPath, ['server/index.mjs'], { stdio: 'inherit' });
const web = spawn(npmCmd, ['run', 'dev'], { stdio: 'inherit', shell: isWin });

function shutdown() {
  api.kill();
  web.kill();
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
api.on('exit', (code) => {
  if (code) console.error(`API exited with code ${code}`);
});
web.on('exit', (code) => {
  if (code) shutdown();
});
