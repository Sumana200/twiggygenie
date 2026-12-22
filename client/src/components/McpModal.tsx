import { useState } from 'react';
import { Check, Copy, Plug, Shield, X } from 'lucide-react';
import { getStoredToken } from '../api';

interface McpModalProps {
  onClose: () => void;
}

export function McpModal({ onClose }: McpModalProps) {
  const token = getStoredToken() ?? '<YOUR_BEARER_TOKEN>';
  const mcpUrl = `${window.location.origin}/mcp`;
  const [copied, setCopied] = useState<string | null>(null);

  const claudeConfig = JSON.stringify(
    {
      mcpServers: {
        'twiggy-genie': {
          url: mcpUrl,
          headers: {
            Authorization: `Bearer ${token}`,
          },
        },
      },
    },
    null,
    2
  );

  const evalCurl = `curl -X POST ${window.location.origin}/api/eval/token \\
  -H "Content-Type: application/json" \\
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'`;

  const copy = (id: string, text: string) => {
    void navigator.clipboard.writeText(text);
    setCopied(id);
    setTimeout(() => setCopied(null), 1800);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-[2px]">
      <div className="w-full max-w-2xl overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-stone-200 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
              <Plug className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">Connect Any AI Assistant over MCP</h2>
              <p className="text-xs text-stone-500">Remote Streamable HTTP · Per-user Bearer auth</p>
            </div>
          </div>
          <button onClick={onClose} className="rounded-lg p-1.5 text-stone-500 hover:bg-stone-100 cursor-pointer">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="max-h-[80vh] overflow-y-auto p-6 space-y-5 text-sm">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-stone-200 bg-stone-50 p-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase text-stone-500">MCP Endpoint</span>
                <button
                  onClick={() => copy('url', mcpUrl)}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 hover:underline cursor-pointer"
                >
                  {copied === 'url' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                  {copied === 'url' ? 'Copied' : 'Copy'}
                </button>
              </div>
              <code className="mt-1 block break-all text-xs font-semibold text-slate-800">{mcpUrl}</code>
            </div>

            <div className="rounded-xl border border-stone-200 bg-stone-50 p-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase text-stone-500">Your Bearer Token</span>
                <button
                  onClick={() => copy('tok', token)}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 hover:underline cursor-pointer"
                >
                  {copied === 'tok' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                  {copied === 'tok' ? 'Copied' : 'Copy'}
                </button>
              </div>
              <code className="mt-1 block truncate text-xs font-semibold text-slate-800">{token}</code>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-xs font-bold text-stone-700">Claude Desktop / Cursor / MCP Inspector config</span>
              <button
                onClick={() => copy('cfg', claudeConfig)}
                className="inline-flex items-center gap-1 rounded-md border border-stone-200 px-2 py-1 text-[11px] font-semibold text-stone-700 hover:bg-stone-50 cursor-pointer"
              >
                {copied === 'cfg' ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                {copied === 'cfg' ? 'Copied JSON' : 'Copy JSON'}
              </button>
            </div>
            <pre className="overflow-x-auto rounded-xl bg-slate-900 p-3.5 text-xs text-emerald-300 leading-relaxed">
              {claudeConfig}
            </pre>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-xs font-bold text-stone-700">Generate a fresh eval user token</span>
              <button
                onClick={() => copy('curl', evalCurl)}
                className="inline-flex items-center gap-1 rounded-md border border-stone-200 px-2 py-1 text-[11px] font-semibold text-stone-700 hover:bg-stone-50 cursor-pointer"
              >
                {copied === 'curl' ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                {copied === 'curl' ? 'Copied' : 'Copy curl'}
              </button>
            </div>
            <pre className="overflow-x-auto rounded-xl bg-slate-900 p-3.5 text-xs text-amber-200 leading-relaxed">
              {evalCurl}
            </pre>
          </div>

          <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 text-xs text-emerald-900">
            <div className="flex items-center gap-1.5 font-bold mb-1">
              <Shield className="h-4 w-4 text-emerald-600" />
              Exposed MCP Tools (8)
            </div>
            <div className="flex flex-wrap gap-1.5 mt-1.5">
              {[
                'search_restaurants',
                'get_menu',
                'add_to_cart',
                'view_cart',
                'preview_order',
                'place_order',
                'track_order',
                'cancel_order',
              ].map((t) => (
                <code
                  key={t}
                  className="rounded-md border border-emerald-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-emerald-800"
                >
                  {t}
                </code>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
