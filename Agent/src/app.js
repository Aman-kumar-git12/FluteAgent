const express = require('express');
const helmet = require('helmet');
const env = require('./config/env');
const logger = require('./logger');
const { requireAgentKey } = require('./middleware/auth');
const { notFound, errorHandler } = require('./middleware/errors');
const { createProvider } = require('./compare/providers');
const { createCompareService } = require('./compare/compareService');

// Builds the Express app. Tests pass their own `provider` so no real AI call is made.
function createApp({ provider = createProvider(env), config = env } = {}) {
  const service = createCompareService({ provider, maxInputChars: config.MAX_INPUT_CHARS });
  const app = express();

  app.disable('x-powered-by');
  app.use(helmet());
  // JSON escaping can grow text a little; leave headroom above MAX_INPUT_CHARS.
  app.use(express.json({ limit: `${Math.ceil((config.MAX_INPUT_CHARS * 6) / 1024) + 64}kb` }));

  // Public liveness check (no secrets, no document data).
  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', provider: provider.name, model: provider.model });
  });

  app.post('/v1/compare', requireAgentKey(config.AGENT_SECRET), async (req, res, next) => {
    const started = Date.now();
    const requestId = String(req.get('x-request-id') || '').slice(0, 64);
    logger.info('compare.start', {
      requestId,
      provider: provider.name,
      model: provider.model,
      oldChars: req.body?.oldVersion?.text?.length || 0,
      newChars: req.body?.newVersion?.text?.length || 0,
    });
    try {
      const out = await service.compare(req.body, { requestId });
      logger.info('compare.done', {
        requestId,
        provider: out.meta.provider,
        model: out.model,
        changes: out.changes.length,
        dropped: out.meta.droppedItems,
        inputTokens: out.usage.inputTokens,
        outputTokens: out.usage.outputTokens,
        ms: Date.now() - started,
      });
      res.json(out);
    } catch (err) {
      logger.error('compare.failed', {
        requestId,
        provider: provider.name,
        code: err.code,
        status: err.status,
        message: err.message,
        ms: Date.now() - started,
      });
      next(err);
    }
  });

  app.use(notFound);
  app.use(errorHandler);
  return app;
}

module.exports = { createApp };
