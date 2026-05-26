import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Sparkles, Brain, Calendar, AlertTriangle, BarChart3, Lightbulb, Loader2, Send } from "lucide-react";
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

function CoachPage() {
  const ask = useServerFn(askCoach);
  const [busy, setBusy] = useState<string | null>(null);
  const [reply, setReply] = useState<string>("");
  const [prompt, setPrompt] = useState("");

  async function run(action: any, freePrompt?: string) {
    setBusy(action);
    setReply("");
    try {
      const r = await ask({ data: { action, prompt: freePrompt } });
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
          Powered by Gemini via Lovable AI. Reads your trades, checklists, and reviews.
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

      <Card className="p-5 space-y-3">
        <div className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">Ask anything</div>
        <Textarea rows={3} placeholder="e.g. Should I increase my risk per trade to 1%?" value={prompt} onChange={(e)=>setPrompt(e.target.value)} />
        <Button disabled={!!busy || !prompt.trim()} onClick={() => run("freeform", prompt)}>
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
