// Локальный сервер программы: отдаёт страницу и сохраняет записи. Ничего не отправляет в интернет.
import { execFile } from 'node:child_process';
import http from 'node:http';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const PORT = Number(process.env.PORT ?? 5300);
const HOST = '127.0.0.1';
const MAX_UPLOAD = 600 * 1024 * 1024;

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const RECORDINGS = path.join(ROOT, 'записи');
/** Начало адреса → папка. Остальные адреса ищем в web. */
const FOLDERS = { '/tests/': path.join(ROOT, 'tests'), '/recordings/': RECORDINGS };

const RECORDING_NAME = /^\/recordings\/(\d+(?:-\d+)?\.(?:png|webm|json))$/;
const TYPES = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.ogg': 'audio/ogg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webm': 'video/webm',
  '.webp': 'image/webp',
};

/** Файл на диске для адреса или null, если адрес ведёт за пределы папки. */
function resolveFile(pathname) {
  const prefix = Object.keys(FOLDERS).find(start => pathname.startsWith(start));
  const folder = prefix ? FOLDERS[prefix] : path.join(ROOT, 'web');
  const name = prefix ? pathname.slice(prefix.length) : pathname;
  const file = path.join(folder, name.endsWith('/') || !name ? `${name}index.html` : name);
  return file.startsWith(folder + path.sep) ? file : null;
}

async function sendFile(response, pathname) {
  const file = resolveFile(pathname);
  if (!file) return response.writeHead(403).end();
  const body = await readFile(file);
  response.writeHead(200, {
    'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream',
    'cache-control': 'no-store',
  });
  response.end(body);
}

/** Номер версии, как при публикации на GitHub: число коммитов. «+» — есть правки без коммита. */
async function sendVersion(response) {
  const git = async (...args) => (await promisify(execFile)('git', args, { cwd: ROOT })).stdout.trim();
  const { version } = JSON.parse(await readFile(path.join(ROOT, 'package.json'), 'utf8'));
  const [count, date, changes] = await Promise.all([
    git('rev-list', '--count', 'HEAD'),
    git('log', '-1', '--format=%cs'),
    git('status', '--porcelain', '--', 'web'),
  ]);
  response.writeHead(200, { 'content-type': TYPES['.json'], 'cache-control': 'no-store' });
  response.end(JSON.stringify({ version: `${version.split('.')[0]}.${count}${changes ? '+' : ''}`, date }));
}

async function saveRecording(request, response, name) {
  const parts = [];
  let size = 0;
  for await (const part of request) {
    size += part.length;
    if (size > MAX_UPLOAD) return response.writeHead(413).end();
    parts.push(part);
  }
  await mkdir(RECORDINGS, { recursive: true });
  await writeFile(path.join(RECORDINGS, name), Buffer.concat(parts));
  response.writeHead(204).end();
}

async function handle(request, response) {
  const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
  if (request.method === 'GET' && pathname === '/version.json') return sendVersion(response);
  if (request.method === 'GET') return sendFile(response, pathname);
  // Записи принимаем только от своей страницы.
  const [, name] = RECORDING_NAME.exec(pathname) ?? [];
  const ownPage = request.headers.origin === `http://localhost:${PORT}`;
  if (request.method === 'POST' && name && ownPage) return saveRecording(request, response, name);
  response.writeHead(405).end();
}

http.createServer((request, response) => {
  handle(request, response).catch(error => {
    if (!response.headersSent) response.writeHead(['ENOENT', 'EISDIR'].includes(error.code) ? 404 : 500);
    response.end();
  });
}).listen(PORT, HOST, () => {
  console.log(`Готово: http://localhost:${PORT}/  Не закрывайте это окно, пока играете.`);
});
