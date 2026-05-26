import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Sparkles, Brain, Calendar, AlertTriangle, BarChart3, Lightbulb, Loader2, Send, Paperclip, X, FileText, Image as ImageIcon, Target } from "lucide-react";
import { useServerFn } from "@tanstack/react-start";
import { askCoach } from "@/lib/coach.functions";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/coach")({ component: CoachPage });

const actions = [
  { Icon: Calendar, t: "Analyze today", action: "today" as const },
  { Icon: BarChart3, t: "Analyze this week", action: "week" as const },
  { Icon: AlertTriangle, t: "Find biggest mistake", action: "mistake" as const },
  { Icon: Brain, t: "Should I trade today?", action: "should_trade" as const },
  { Icon: Lightbulb, t: "Review last trade", action: "last_trade" as const },
  { Icon: Sparkles, t: "Plan for tomorrow", action: "tomorrow_plan" as const },
];

type Attach = { name: string; mimeType: string; dataBase64: string; size: number };

const MAX_FILES = 6;
const MAX_BYTES = 10 * 1024 * 1024; // 10 MB per file

async function fileToAttach(f: File): Promise<Attach> {
  const buf = await f.arrayBuffer();
  let binary = "";
  const bytes = new Uint8Array(buf);
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + chunk)) as any);
  }
  return { name: f.name, mimeType: f.type || "application/octet-stream", dataBase64: btoa(binary), size: f.size };
}

function CoachPage() {
  const ask = useServerFn(askCoach);
  const [busy, setBusy] = useState<string | null>(null);
  const [reply, setReply] = useState<string>("");
  const [prompt, setPrompt] = useState("");
  const [files, setFiles] = useState<Attach[]>([]);

  async function onPickFiles(list: FileList | null) {
    if (!list) return;
    const incoming = Array.from(list);
    const next: Attach[] = [...files];
    for (const f of incoming) {
      if (next.length >= MAX_FILES) { toast.error(`Max ${MAX_FILES} files`); break; }
      if (f.size > MAX_BYTES) { toast.error(`${f.name} > 10MB`); continue; }
      const ok = f.type.startsWith("image/") || f.type === "application/pdf";
      if (!ok) { toast.error(`${f.name}: only images or PDFs`); continue; }
      next.push(await fileToAttach(f));
    }
    setFiles(next);
  }

  async function run(action: any, freePrompt?: string) {
    setBusy(action);
    setReply("");
    try {
      const attachments = files.map(({ name, mimeType, dataBase64 }) => ({ name, mimeType, dataBase64 }));
      const r = await ask({ data: { action, prompt: freePrompt, attachments: attachments.length ? attachments : undefined } });
      setReply(r.reply);
    } catch (e: any) {
      toast.error(e?.message ?? "AI request failed");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="p-6 lg:p-8 space-y-6 max-w-5xl">
      <header>
        <div className="font-mono text-xs text-primary uppercase tracking-widest">// AI Coach</div>
        <h1 className="text-3xl font-bold mt-1">AI Trading Coach</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Reads your trades, checklists, and reviews. Attach chart screenshots or market-data PDFs for deeper analysis.
        </p>
      </header>

      <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
        {actions.map((a) => (
          <Card key={a.action} className="p-5 hover:border-primary/60 transition-colors">
            <a.Icon className="size-5 text-primary mb-2" />
            <div className="font-semibold mb-3">{a.t}</div>
            <Button
              variant="outline"
              size="sm"
              className="w-full"
              disabled={!!busy}
              onClick={() => run(a.action)}
            >
              {busy === a.action ? <Loader2 className="size-3.5 mr-2 animate-spin" /> : <Sparkles className="size-3.5 mr-2" />}
              {busy === a.action ? "Thinking…" : "Run"}
            </Button>
          </Card>
        ))}
      </div>

      <Card className="p-5 space-y-3 border-primary/50 bg-primary-soft/40">
        <div className="flex items-center gap-2">
          <Target className="size-4 text-primary" />
          <div className="font-mono text-[10px] uppercase tracking-widest text-primary">Pre-trade analysis</div>
        </div>
        <p className="text-xs text-muted-foreground">
          About to take a trade? Drop your charts, technical/fundamental PDFs, and (optionally) your own written bias below.
          The coach will validate your setup, score confluence, and give a TAKE / SKIP / WAIT verdict. If anything is missing, it will ask.
        </p>
        <Button
          className="w-full"
          disabled={!!busy}
          onClick={() => run("pre_trade", prompt)}
        >
          {busy === "pre_trade" ? <Loader2 className="size-4 mr-2 animate-spin" /> : <Target className="size-4 mr-2" />}
          Run pre-trade analysis (uses prompt + attachments below)
        </Button>
      </Card>

      <Card className="p-5 space-y-3">
        <div className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">Ask anything · attach charts / market data</div>
        <Textarea rows={3} placeholder="e.g. Here's my EURUSD 5m chart — did I take this entry correctly per PO3?" value={prompt} onChange={(e)=>setPrompt(e.target.value)} />

        <div className="space-y-2">
          <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer hover:text-primary w-fit">
            <Paperclip className="size-3.5" />
            <span>Attach images or PDFs (max {MAX_FILES}, 10MB each)</span>
            <Input type="file" multiple accept="image/*,application/pdf" className="hidden" onChange={(e)=>onPickFiles(e.target.files)} />
          </label>

          {files.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {files.map((f, i) => (
                <Badge key={i} variant="outline" className="gap-1.5 py-1 pr-1">
                  {f.mimeType.startsWith("image/") ? <ImageIcon className="size-3" /> : <FileText className="size-3" />}
                  <span className="text-[11px] max-w-[160px] truncate">{f.name}</span>
                  <button onClick={() => setFiles(files.filter((_, j) => j !== i))} className="ml-1 hover:text-destructive">
                    <X className="size-3" />
                  </button>
                </Badge>
              ))}
            </div>
          )}
        </div>

        <Button disabled={!!busy || (!prompt.trim() && files.length === 0)} onClick={() => run("freeform", prompt)}>
          {busy === "freeform" ? <Loader2 className="size-4 mr-2 animate-spin" /> : <Send className="size-4 mr-2" />}
          Ask coach
        </Button>
      </Card>

      {reply && (
        <Card className="p-6 border-primary/40 bg-primary-soft">
          <div className="flex items-center gap-2 mb-3">
            <Sparkles className="size-4 text-primary" />
            <div className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">Coach response</div>
          </div>
          <div className="prose prose-sm prose-invert max-w-none whitespace-pre-wrap text-sm leading-relaxed">{reply}</div>
        </Card>
      )}
    </div>
  );
}
