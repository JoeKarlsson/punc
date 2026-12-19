// Serves site-dist on localhost:4597 for the browser tests, the way GitHub Pages
// does: a folder serves its index.html and a folder without its trailing slash
// redirects to it. Node instead of `python3 -m http.server`, since the Playwright
// image the CI jobs run in has no Python from 1.66 on.
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';

const port = 4597;
const root = resolve('site-dist');

const contentTypes = {
  '.css': 'text/css; charset=utf-8',
  // marks/*.json.gz are gunzipped by the page itself, so no Content-Encoding.
  '.gz': 'application/gzip',
  '.html': 'text/html; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.xml': 'application/xml',
};

async function fileStat(path) {
  try {
    return await stat(path);
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null;
    throw error;
  }
}

function sendFile(res, path, size) {
  const type = contentTypes[extname(path)];
  if (!type) throw new Error(`No content type for ${path}: add its extension to site/scripts/serve.mjs`);
  res.writeHead(200, { 'Content-Type': type, 'Content-Length': size });
  createReadStream(path).pipe(res);
}

createServer(async (req, res) => {
  try {
    const { pathname } = new URL(req.url, 'http://localhost');
    const path = join(root, decodeURIComponent(pathname));
    if (path !== root && !path.startsWith(root + sep)) {
      res.writeHead(403).end();
      return;
    }
    const found = await fileStat(path);
    if (found?.isFile()) {
      sendFile(res, path, found.size);
      return;
    }
    if (found?.isDirectory()) {
      if (!pathname.endsWith('/')) {
        res.writeHead(301, { Location: `${pathname}/` }).end();
        return;
      }
      const index = join(path, 'index.html');
      const indexFound = await fileStat(index);
      if (indexFound?.isFile()) {
        sendFile(res, index, indexFound.size);
        return;
      }
    }
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Not found');
  } catch (error) {
    console.error(error);
    res.writeHead(500).end();
  }
}).listen(port, () => console.log(`Serving site-dist on http://localhost:${port}/`));
