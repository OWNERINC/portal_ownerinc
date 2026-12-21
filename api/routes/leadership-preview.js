const express = require('express');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { authMiddleware } = require('../middleware/auth');

const root = join(__dirname, '../leadership-preview');
const cssFiles = ['base', 'trilha', 'lider', 'dho', 'movimento'];
const images = new Set(['ajuda', 'curso', 'mapa', 'mobile', 'status-mobile', 'status']);
const data = (path, mime) => `data:${mime};base64,${readFileSync(join(root, path)).toString('base64')}`;
const markup = readFileSync(join(root, 'views.html'), 'utf8')
  .replaceAll('%%BRAND%%', data('conecta.svg', 'image/svg+xml'));
const styles = [
  "@font-face{font-family:Manrope;src:url('/assets/fonts/Manrope-Variable.ttf') format('truetype');font-weight:200 800;font-display:swap}",
  readFileSync(join(root, 'icons.css'), 'utf8'),
  ...cssFiles.map(name => readFileSync(join(root, `${name}.css`), 'utf8').replace(
    /url\("\.\.\/assets\/paisagem\/([a-z-]+)\.png"\)/g,
    (_, image) => {
      if (!images.has(image)) throw new Error('Unexpected leadership-preview artwork');
      return `url("${data(`art/${image}.png`, 'image/png')}")`;
    },
  )),
].join('\n');
const router = express.Router();
// Destinos públicos aprovados para esta prévia, não uma configuração por usuário.
const courseLinks = {
  L19: 'https://escoladepessoas.com.br/curso/primeira-lideranca/',
  L03: 'https://escoladepessoas.com.br/curso/lideranca-situacional/',
  L20: 'https://escoladepessoas.com.br/curso/feedback-construtivo/',
  L21: 'https://escoladepessoas.com.br/curso/pdi-na-pratica/',
};
const bundle = Buffer.from(JSON.stringify({ markup, styles, courseLinks }));

function requireAdmin(req, res, next) {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Acesso administrativo necessário.' });
  return next();
}

router.get('/', authMiddleware, requireAdmin, (req, res) => {
  // Write the immutable bundle without Express generating an ETag.
  res.type('json').set('Content-Length', String(bundle.length)).end(bundle);
});
router.get('/access', authMiddleware, requireAdmin, (req, res) => res.status(204).end());
router.use(authMiddleware, requireAdmin, (req, res) => res.status(404).json({ error: 'Recurso não encontrado.' }));

module.exports = router;
