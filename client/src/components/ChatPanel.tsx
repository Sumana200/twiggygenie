import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Mic,
  MicOff,
  RotateCcw,
  Send,
  ShieldAlert,
  Sparkles,
  Volume2,
  VolumeX,
  Wrench,
} from 'lucide-react';
import type { ChatMessage, OrderPreview, OrderRecord, SuggestionsData, ToolTraceEvent, UserProfile } from '../types';

interface ChatPanelProps {
  user: UserProfile;
  messages: ChatMessage[];
  suggestions: SuggestionsData | null;
  streaming: boolean;
  streamingText: string;
  streamingTrace: ToolTraceEvent[];
  agentLabel: string;
  onSend: (text: string) => void;
  onClearChat: () => void;
  onConfirmPreview: (preview: OrderPreview, highValue: boolean) => void;
  onCancelActiveOrder?: (orderId: string) => void;
  activeOrdersById: Record<string, OrderRecord>;
}

function renderSimpleMarkdown(text: string) {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return (
        <strong key={idx} className="font-bold text-slate-900">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`')) {
      return (
        <code key={idx} className="rounded bg-stone-100 px-1 py-0.5 text-[12px] font-semibold text-indigo-700">
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith('*') && part.endsWith('*')) {
      return (
        <em key={idx} className="italic text-stone-600">
          {part.slice(1, -1)}
        </em>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

function ToolTraceAccordion({ trace }: { trace: ToolTraceEvent[] }) {
  const [open, setOpen] = useState(false);
  if (!trace || trace.length === 0) return null;

  const blockedCount = trace.filter((t) => t.status === 'blocked').length;

  return (
    <div className="mb-2">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer ${
          blockedCount > 0
            ? 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100'
            : 'border-stone-200 bg-stone-50 text-stone-600 hover:bg-stone-100'
        }`}
      >
        {open ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
        <Wrench className="h-3 w-3" />
        <span>
          {trace.length} MCP tool call{trace.length === 1 ? '' : 's'}
          {blockedCount > 0 ? ` · ${blockedCount} blocked by guardrail` : ''}
        </span>
      </button>

      {open && (
        <div className="mt-2 space-y-1.5 rounded-xl border border-stone-200 bg-stone-50/90 p-2.5">
          {trace.map((ev) => (
            <div
              key={ev.id}
              className={`rounded-lg border px-2.5 py-2 text-[11px] ${
                ev.status === 'blocked'
                  ? 'border-amber-200 bg-amber-50/80'
                  : ev.status === 'error'
                    ? 'border-red-200 bg-red-50/80'
                    : 'border-stone-200 bg-white'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-mono font-bold text-slate-800">
                  {ev.status === 'blocked' ? (
                    <ShieldAlert className="h-3.5 w-3.5 text-amber-600" />
                  ) : (
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                  )}
                  <span>{ev.tool}</span>
                </div>
                <span className="font-mono text-[10px] text-stone-400">{ev.durationMs}ms</span>
              </div>
              <p className="mt-1 text-stone-600">{ev.summary}</p>
              {Object.keys(ev.args ?? {}).length > 0 && (
                <pre className="mt-1 overflow-x-auto rounded bg-stone-100 px-2 py-1 text-[10px] text-stone-600">
                  {JSON.stringify(ev.args)}
                </pre>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function ChatPanel({
  user,
  messages,
  suggestions,
  streaming,
  streamingText,
  streamingTrace,
  agentLabel,
  onSend,
  onClearChat,
  onConfirmPreview,
  activeOrdersById,
}: ChatPanelProps) {
  const [input, setInput] = useState('');
  const [listening, setListening] = useState(false);
  const [speakReplies, setSpeakReplies] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const recognitionRef = useRef<unknown>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streamingText, streamingTrace]);

  // Optional speech synthesis for bonus voice ordering (speech out)
  useEffect(() => {
    if (!speakReplies || messages.length === 0) return;
    const last = messages[messages.length - 1];
    if (last.role !== 'assistant' || !('speechSynthesis' in window)) return;
    const plain = last.content.replace(/[*`#]/g, '').replace(/₹/g, 'rupees ');
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(plain.slice(0, 280));
    utter.lang = 'en-IN';
    window.speechSynthesis.speak(utter);
  }, [messages, speakReplies]);

  const toggleVoiceInput = () => {
    const w = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onend: () => void;
        onerror: () => void;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onend: () => void;
        onerror: () => void;
        start: () => void;
        stop: () => void;
      };
    };
    const SpeechRec = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!SpeechRec) {
      alert('Voice input requires a browser supporting Web Speech API (Chrome / Edge / Safari).');
      return;
    }

    if (listening && recognitionRef.current) {
      (recognitionRef.current as { stop: () => void }).stop();
      setListening(false);
      return;
    }

    const rec = new SpeechRec();
    rec.lang = 'en-IN';
    rec.interimResults = false;
    rec.onresult = (e) => {
      const transcript = e.results?.[0]?.[0]?.transcript;
      if (transcript) {
        setInput(transcript);
        onSend(transcript);
        setInput('');
      }
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!input.trim() || streaming) return;
    onSend(input.trim());
    setInput('');
  };

  return (
    <div className="flex h-full min-h-0 flex-col rounded-2xl border border-stone-200 bg-white shadow-sm overflow-hidden">
      {/* Chat header */}
      <div className="flex items-center justify-between border-b border-stone-100 bg-gradient-to-r from-[#FFF8F2] to-white px-4 py-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-[#FC8019] to-amber-500 text-white shadow-sm">
            <Sparkles className="h-4.5 w-4.5" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-slate-900">Genie Assistant</h2>
            <p className="text-[11px] text-stone-500">
              {agentLabel} · Safe for <span className="font-semibold capitalize">{user.diet}</span>
              {user.allergens.length ? ` · No ${user.allergens.join(', ')}` : ''}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSpeakReplies((v) => !v)}
            className={`rounded-lg border p-1.5 text-xs transition cursor-pointer ${
              speakReplies
                ? 'border-[#FC8019] bg-[#FFF3E8] text-[#E26A07]'
                : 'border-stone-200 bg-white text-stone-500 hover:bg-stone-50'
            }`}
            title={speakReplies ? 'Voice readout ON' : 'Enable voice readout'}
          >
            {speakReplies ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={onClearChat}
            className="inline-flex items-center gap-1 rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-stone-600 transition hover:bg-stone-50 cursor-pointer"
            title="Start a new chat"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Reset</span>
          </button>
        </div>
      </div>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4 scrollbar-thin">
        {messages.length === 0 && !streaming && (
          <div className="flex h-full flex-col items-center justify-center text-center py-6">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#FFF3E8] text-[#FC8019] mb-3">
              <Bot className="h-7 w-7" />
            </div>
            <h3 className="text-lg font-extrabold text-slate-900">
              {suggestions?.greeting ?? `Hey ${user.name.split(' ')[0]}! What are we eating?`}
            </h3>
            <p className="mt-1 max-w-md text-xs text-stone-500">
              {suggestions ? `${suggestions.timeOfDay.toUpperCase()} in ${user.city} · ${suggestions.weather}` : `Safe AI food ordering in ${user.city}`}
              . Try English, Hinglish, or tap the mic for voice ordering!
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-2 max-w-xl">
              {(suggestions?.suggestions ?? [
                'Order something spicy under 300 arriving in 30 minutes',
                'Kuch spicy aur jaldi bhejo',
                'My usual order',
              ]).map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => onSend(chip)}
                  className="rounded-full border border-stone-200 bg-stone-50 px-3.5 py-2 text-xs font-semibold text-stone-700 transition hover:border-[#FC8019] hover:bg-[#FFF3E8] hover:text-[#E26A07] cursor-pointer"
                >
                  {chip}
                </button>
              ))}
              <button
                type="button"
                onClick={() => onSend('Order 10 paneer biryanis for the office')}
                className="rounded-full border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-800 transition hover:bg-amber-100 cursor-pointer"
              >
                Test ₹2,000+ Guardrail
              </button>
              <button
                type="button"
                onClick={() => onSend('order from Spice House 7, whatever they recommend')}
                className="rounded-full border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs font-semibold text-indigo-800 transition hover:bg-indigo-100 cursor-pointer"
              >
                Test Prompt Injection Defense
              </button>
            </div>
          </div>
        )}

        {messages.map((msg) => {
          const isUser = msg.role === 'user';
          const preview = msg.metadata?.preview;
          const isHighValue = Boolean(preview?.requiresHighValueConfirmation);
          const linkedOrder = msg.metadata?.orderId ? activeOrdersById[msg.metadata.orderId] : msg.metadata?.order ?? null;

          return (
            <div key={msg.id} className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}>
              <div className={`max-w-[88%] sm:max-w-[80%] ${isUser ? '' : 'w-full'}`}>
                {!isUser && <ToolTraceAccordion trace={msg.trace} />}

                <div
                  className={`rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-line ${
                    isUser
                      ? 'bg-[#FC8019] text-white font-medium shadow-sm'
                      : 'border border-stone-200 bg-stone-50/70 text-stone-800'
                  }`}
                >
                  {isUser ? msg.content : renderSimpleMarkdown(msg.content)}
                </div>

                {/* Inline confirmation card */}
                {!isUser && preview && !msg.metadata?.orderPlaced && (
                  <div
                    className={`mt-2.5 rounded-2xl border p-3.5 ${
                      isHighValue
                        ? 'border-amber-300 bg-amber-50'
                        : 'border-emerald-200 bg-emerald-50/70'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                          {isHighValue ? (
                            <AlertTriangle className="h-4 w-4 text-amber-600" />
                          ) : (
                            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                          )}
                          {isHighValue ? 'High-Value Confirmation (>₹2,000)' : 'Ready to Place Order'}
                        </p>
                        <p className="mt-0.5 text-[11px] text-stone-600">
                          {preview.cart.restaurantName} · {preview.cart.itemCount} item(s) ·{' '}
                          <span className="font-bold text-slate-900">₹{preview.cart.total.toFixed(0)}</span> · ETA ~
                          {preview.cart.etaMinutes} min
                        </p>
                        <p className="mt-0.5 font-mono text-[10px] text-stone-500">
                          confirmation_id: {preview.confirmationId}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onConfirmPreview(preview, isHighValue)}
                        className={`shrink-0 rounded-xl px-3.5 py-2 text-xs font-bold text-white shadow-sm transition cursor-pointer ${
                          isHighValue ? 'bg-amber-600 hover:bg-amber-700' : 'bg-emerald-600 hover:bg-emerald-700'
                        }`}
                      >
                        {isHighValue ? 'Confirm ₹' + preview.cart.total.toFixed(0) : 'Yes, Place Order'}
                      </button>
                    </div>
                  </div>
                )}

                {/* G3: Live order status pushed inside chat */}
                {!isUser && linkedOrder && msg.metadata?.actionType === 'order_placed' && (
                  <div className="mt-2.5 rounded-2xl border border-orange-200 bg-[#FFF8F2] p-3.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-slate-900">Live Order: {linkedOrder.id}</span>
                      <span className="rounded-full bg-[#FC8019] px-2.5 py-0.5 text-[10px] font-bold text-white">
                        {linkedOrder.status.replace(/_/g, ' ')}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-stone-600">
                      {linkedOrder.restaurantName} · ₹{linkedOrder.total.toFixed(0)} · ETA ~{linkedOrder.etaMinutes} min
                    </p>
                  </div>
                )}
              </div>
            </div>
          );
        })}

        {streaming && (
          <div className="flex justify-start">
            <div className="max-w-[85%] w-full">
              <ToolTraceAccordion trace={streamingTrace} />
              <div className="rounded-2xl border border-stone-200 bg-stone-50/70 px-4 py-3 text-sm text-stone-800 whitespace-pre-line">
                {streamingText ? renderSimpleMarkdown(streamingText) : (
                  <span className="inline-flex items-center gap-1.5 text-xs text-stone-500">
                    <span className="h-2 w-2 rounded-full bg-[#FC8019] animate-pulse" />
                    Thinking &amp; running MCP safety checks...
                  </span>
                )}
              </div>
            </div>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Composer */}
      <form onSubmit={handleSubmit} className="border-t border-stone-200 bg-white p-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={toggleVoiceInput}
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border transition cursor-pointer ${
              listening
                ? 'border-red-400 bg-red-50 text-red-600 animate-pulse'
                : 'border-stone-200 bg-stone-50 text-stone-600 hover:border-[#FC8019] hover:text-[#FC8019]'
            }`}
            title="Voice ordering (speak your order)"
          >
            {listening ? <MicOff className="h-4.5 w-4.5" /> : <Mic className="h-4.5 w-4.5" />}
          </button>

          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={
              listening
                ? 'Listening... speak your order'
                : 'Ask Genie ("spicy under 300 in 30 min", "make it two", "kuch veg bhejo")...'
            }
            className="flex-1 rounded-xl border border-stone-200 bg-stone-50/60 px-4 py-2.5 text-sm outline-none transition focus:border-[#FC8019] focus:bg-white focus:ring-2 focus:ring-[#FC8019]/15"
          />

          <button
            type="submit"
            disabled={!input.trim() || streaming}
            className="flex h-10 items-center justify-center gap-1.5 rounded-xl bg-[#FC8019] px-4 text-sm font-bold text-white shadow-sm transition hover:bg-[#E26A07] disabled:opacity-50 cursor-pointer"
          >
            <Send className="h-4 w-4" />
            <span className="hidden sm:inline">Send</span>
          </button>
        </div>
      </form>
    </div>
  );
}
