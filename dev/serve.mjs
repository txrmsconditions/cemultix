// Sert le dossier frontend/ sur http://localhost:3000
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const root = new URL('../frontend/', import.meta.url);
const files = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/favicon.png': ['favicon.png', 'image/png'],
  '/icon-192.png': ['icon-192.png', 'image/png'],
  '/og.png': ['og.png', 'image/png'],
  '/robots.txt': ['robots.txt', 'text/plain; charset=utf-8'],
  '/sitemap.xml': ['sitemap.xml', 'application/xml'],
};

createServer(async (req, res) => {
  const [name, type] = files[req.url.split('?')[0]] || files['/'];
  res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(await readFile(new URL(name, root)));
}).listen(3000, () => console.log('Site : http://localhost:3000'));
