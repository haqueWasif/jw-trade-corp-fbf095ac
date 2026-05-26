import { createFileRoute } from "@tanstack/react-router";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Sparkles, Brain, Calendar, AlertTriangle, BarChart3, Lightbulb } from "lucide-react";

export const Route = createFileRoute("/_authenticated/coach")({ component: CoachPage });

const actions = [
  { Icon: Calendar, t: "Analyze today", d: "Summarize all trades and emotions from today's session." },
  { Icon: BarChart3, t: "Analyze this week", d: "Weekly performance, pattern recognition, focus area." },
  { Icon: AlertTriangle, t: "Find my biggest mistake", d: "Identify the most costly recurring error." },
  { Icon: Brain, t: "Should I trade today?", d: "Combine checklist, equity, emotion, and news state." },
  { Icon: Lightbulb, t: "Review last trade", d: "Grade the most recent trade against the PO3 playbook." },
  { Icon: Sparkles, t: "Generate tomorrow's plan", d: "Build a kill-zone plan based on last 5 sessions." },
];

function CoachPage() {
  return (
    <div className="p-6 lg:p-8 space-y-6 max-w-5xl">
      <header>
        <div className="font-mono text-xs text-primary uppercase tracking-widest">// AI Coach (preview)</div>
        <h1 className="text-3xl font-bold mt-1">AI Trading Coach</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Connect Lovable AI to unlock automated journal analysis, mistake pattern detection, and tomorrow's plan generation.
        </p>
      </header>

      <Card className="p-6 border-primary/40 bg-primary-soft">
        <div className="flex items-start gap-3">
          <Sparkles className="size-6 text-primary mt-0.5" />
          <div className="flex-1">
            <div className="font-semibold">Coming online soon</div>
            <p className="text-sm text-muted-foreground mt-1">
              All data ingested by the coach is already being captured in your journal, checklist, and daily reviews. When you're ready to enable AI analysis, just say "turn on the AI coach" and I'll wire Lovable AI in.
            </p>
          </div>
        </div>
      </Card>

      <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
        {actions.map((a) => (
          <Card key={a.t} className="p-5 hover:border-primary/60 transition-colors">
            <a.Icon className="size-5 text-primary mb-2" />
            <div className="font-semibold">{a.t}</div>
            <p className="text-xs text-muted-foreground mt-1 mb-4">{a.d}</p>
            <Button variant="outline" size="sm" disabled className="w-full">Enable AI coach to use</Button>
          </Card>
        ))}
      </div>
    </div>
  );
}
