import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
const root = fileURLToPath(new URL('../', import.meta.url));
const win = process.platform === 'win32';
const python = join(root, 'generator', '.venv', ...(win ? ['Scripts','python.exe'] : ['bin','python']));
if (!existsSync(python)) { console.error('Python virtual environment missing: '+python); process.exit(1); }
const child = spawn(python, ['studio/server.py'], {cwd:root, stdio:'inherit'});
child.on('error', e => {console.error(e); process.exitCode=1;});
child.on('exit', code => {process.exitCode=code ?? 1;});
for (const signal of ['SIGINT','SIGTERM']) process.on(signal, () => child.kill(signal));
console.log('PUZZLE STUDIO: http://127.0.0.1:8765');
