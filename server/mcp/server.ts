import type { Request, Response } from 'express';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { getUserByToken } from '../commerce.js';
import { registerTwiggyTools } from './tools.js';

export function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (!authHeader) return null;
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  return match ? match[1].trim() : null;
}

/**
 * Remote MCP endpoint (Streamable HTTP) mounted at /mcp.
 * Authenticated strictly per-user via Authorization: Bearer <token>.
 * Uses stateless StreamableHTTPServerTransport so every MCP client (Claude Desktop,
 * Cursor, MCP Inspector, automated eval suites) works seamlessly across serverless & containers.
 */
export async function handleMcpRequest(req: Request, res: Response): Promise<void> {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({
      jsonrpc: '2.0',
      error: {
        code: -32001,
        message: 'Unauthorized: missing Authorization: Bearer <token> header. Create a token via POST /api/eval/token or sign in via the Genie web app.',
      },
      id: null,
    });
    return;
  }

  const user = await getUserByToken(token);
  if (!user) {
    res.status(401).json({
      jsonrpc: '2.0',
      error: {
        code: -32001,
        message: 'Unauthorized: invalid or expired bearer token.',
      },
      id: null,
    });
    return;
  }

  // Only POST carries JSON-RPC messages in stateless mode; GET/DELETE return clean 405
  if (req.method !== 'POST') {
    res.status(405).json({
      jsonrpc: '2.0',
      error: { code: -32000, message: 'Method not allowed in stateless Streamable HTTP mode. Use POST /mcp.' },
      id: null,
    });
    return;
  }

  const mcpServer = new McpServer({
    name: 'twiggy-genie-mcp',
    version: '1.0.0',
  });
  registerTwiggyTools(mcpServer, user);

  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined, // stateless per-request
    enableJsonResponse: true,
  });

  res.on('close', () => {
    void transport.close();
    void mcpServer.close();
  });

  try {
    await mcpServer.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (err) {
    console.error('MCP request error:', err);
    if (!res.headersSent) {
      res.status(500).json({
        jsonrpc: '2.0',
        error: { code: -32603, message: 'Internal MCP server error' },
        id: null,
      });
    }
  }
}
