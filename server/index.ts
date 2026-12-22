import fs from 'node:fs';
import path from 'node:path';
import cors from 'cors';
import express from 'express';
import { config } from './config.js';
import { getActiveLlmProvider } from './agent/llm.js';
import { handleMcpRequest } from './mcp/server.js';
import { authRouter } from './routes/auth.js';
import { chatRouter } from './routes/chat.js';
import { commerceRouter } from './routes/commerce.js';
import { groupsRouter } from './routes/groups.js';
import { seedDatabase } from './seed.js';

export async function createApp() {
  await seedDatabase(false);

  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '1mb' }));

  app.get('/health', (_req, res) => {
    const llm = getActiveLlmProvider();
    res.json({
      ok: true,
      service: 'twiggy-genie',
      mcpEndpoint: '/mcp',
      evalTokenEndpoint: '/api/eval/token',
      agent: llm ? { provider: llm.name, model: llm.model } : { provider: 'deterministic-mcp', model: 'twiggy-genie-rules-v2' },
    });
  });

  // Remote MCP server (Streamable HTTP) with per-user Bearer token authentication
  app.all('/mcp', handleMcpRequest);

  // REST API routes
  app.use('/api', authRouter);
  app.use('/api', commerceRouter);
  app.use('/api', chatRouter);
  app.use('/api', groupsRouter);

  // Serve built frontend SPA in production
  const clientDist = path.resolve('dist/client');
  if (fs.existsSync(clientDist)) {
    app.use(express.static(clientDist));
    app.get(/^(?!\/api|\/mcp|\/health).*/, (_req, res) => {
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  }

  return app;
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);
if (isDirectRun) {
  createApp()
    .then((app) => {
      app.listen(config.port, () => {
        console.log(`\n🍛 Twiggy Genie is live on http://localhost:${config.port}`);
        console.log(`   • Remote MCP endpoint : http://localhost:${config.port}/mcp`);
        console.log(`   • Eval token endpoint : POST http://localhost:${config.port}/api/eval/token`);
        const llm = getActiveLlmProvider();
        console.log(`   • Genie agent mode    : ${llm ? `${llm.name} (${llm.model})` : 'deterministic-mcp (zero-key)'}\n`);
      });
    })
    .catch((err) => {
      console.error('Failed to start Twiggy Genie:', err);
      process.exit(1);
    });
}
