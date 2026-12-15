require('dotenv').config();
const express = require('express');
const pool = require('./db');
const {
  allowedOrigins, configureTrustProxy, cors, errorHandler, rateLimit, requestContext, safeResponses, validateEnvironment,
} = require('./middleware/security');

validateEnvironment(process.env);

const app = express();

configureTrustProxy(app);
app.disable('x-powered-by');
// The private preview is never conditionally cacheable (including auth errors).
app.use('/api/leadership-preview', (req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  res.vary('Authorization');
  next();
});
app.use(requestContext);
app.use(safeResponses);
app.use(cors(allowedOrigins(process.env)));
app.use(rateLimit({ windowMs: 15 * 60 * 1000, max: 30000 }));
app.use('/api/users/bulk', express.json({ limit: '1mb' }));
app.use('/api/pages', express.json({ limit: '1mb' }));
app.use(express.json({ limit: '100kb' }));

// Only profile-photo filenames are public; generated card media stays behind
// its authenticated API route.
app.use('/uploads/cms-private', (req, res) => res.sendStatus(404));
app.use('/uploads/pages-private', (req, res) => res.sendStatus(404));
app.use('/uploads', (req, res, next) => {
  if (/^\/pos-card-[0-9a-f-]+\.webp$/i.test(req.path)) return res.sendStatus(404);
  if (/^\/autocard-[0-9a-f-]+\.webp$/i.test(req.path)) return res.sendStatus(404);
  if (!/^\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$/i.test(req.path)) return res.sendStatus(404);
  return next();
});
app.use('/uploads', express.static('/app/uploads'));

// Rotas
app.use('/api/auth',      require('./routes/auth'));
app.use('/api/ethics',    require('./routes/ethics'));
app.use('/api/users',     require('./routes/users'));
app.use('/api/registrations', require('./routes/registrations'));
const userImports = require('./routes/user-imports');
app.use('/api/users/bulk', userImports.router);
app.use('/api/internal/user-imports', userImports.internalRouter);
app.use('/api/job-titles', require('./routes/job-titles'));
app.use('/api/knowledge', require('./routes/knowledge'));
app.use('/api/reminders', require('./routes/reminders'));
app.use('/api/academy',   require('./routes/academy'));
app.use('/api/pages',     require('./routes/pages'));
app.use('/api/leadership-preview', require('./routes/leadership-preview'));
app.use('/api/benefits',  require('./routes/benefits'));
app.use('/api/upload',    require('./routes/upload'));
app.use('/api/solides',   require('./routes/solides'));
const posCardsRoutes = require('./routes/pos-cards');
app.use('/api/pos-cards', posCardsRoutes);
// AutoCard is mounted at its namespaced path and at its legacy asset paths so
// the migrated browser bundle can keep its existing /api/cards and /api/media URLs.
const autocardRoutes = require('./routes/autocard');
app.use('/api/autocard', autocardRoutes);
app.use('/api', (req, res, next) => {
  if (req.path === '/cards' || req.path.startsWith('/cards/') || req.path === '/media' || req.path.startsWith('/media/')) {
    return autocardRoutes(req, res, next);
  }
  return next();
});

// Health check
app.get('/api/health', (req, res) => res.json({ status: 'ok' }));
app.get('/api/ready', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ready' });
  } catch (error) {
    console.error(JSON.stringify({ service: 'api', event: 'readiness_failed', error: error.message }));
    res.status(503).json({ status: 'unavailable' });
  }
});

app.use(errorHandler);

const PORT = process.env.PORT || 3000;
if (require.main === module) {
  app.listen(PORT, () => console.log(JSON.stringify({ service: 'api', event: 'started', port: Number(PORT) })));
}

module.exports = app;
