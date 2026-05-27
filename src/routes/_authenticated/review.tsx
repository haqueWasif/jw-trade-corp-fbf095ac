import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { useAccountData } from "@/hooks/useAccountData";
import { ClipboardCheck, Trash2, Plus, Pencil } from "lucide-react";

export const Route = createFileRoute("/_authenticated/review")({ component: ReviewPage });

const blank = () => ({
  id: undefined as string | undefined,
  date: new Date().toISOString().slice(0, 10),
  followed_plan: false,
  ny_only: true,
  respected_max_trades: true,
  respected_risk: true,
  followed_po3: true,
  biggest_mistake: "",
  best_decision: "",
  lesson_tomorrow: "",
  discipline_score: 7,
});

function ReviewPage() {
  const { data: acc } = useAccountData();
  const [r, setR] = useState<any>(blank());
  const [list, setList] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  async function loadList() {
    const { data } = await supabase
      .from("daily_reviews")
      .select("*")
      .order("date", { ascending: false })
      .limit(60);
    setList(data ?? []);
  }

  async function loadForDate(date: string) {
    const { data } = await supabase.from("daily_reviews").select("*").eq("date", date).maybeSingle();
    setR(data ?? { ...blank(), date });
  }

  useEffect(() => {
    (async () => {
      await Promise.all([loadList(), loadForDate(new Date().toISOString().slice(0, 10))]);
      setLoading(false);
    })();
  }, []);

  function f(k: string, v: any) { setR({ ...r, [k]: v }); }

  async function save() {
    if (!acc?.account) return;
    const payload: any = { ...r, user_id: acc.account.user_id };
    if (!payload.id) delete payload.id;
    const { data, error } = await supabase
      .from("daily_reviews")
      .upsert(payload, { onConflict: "user_id,date" })
      .select()
      .maybeSingle();
    if (error) return toast.error(error.message);
    if (data) setR(data);
    toast.success("Review saved");
    loadList();
  }

  async function del(id?: string) {
    if (!id) return toast.error("Nothing to delete");
    if (!confirm("Delete this review? This cannot be undone.")) return;
    const { error } = await supabase.from("daily_reviews").delete().eq("id", id);
    if (error) return toast.error(error.message);
    toast.success("Review deleted");
    setR(blank());
    loadList();
  }

  if (loading) return <div className="p-8 font-mono text-xs text-muted-foreground">Loading…</div>;

  return (
    <div className="p-4 md:p-6 lg:p-8 space-y-6 max-w-5xl">
      <header>
        <div className="font-mono text-xs text-primary uppercase tracking-widest">// End of Day</div>
        <h1 className="text-3xl font-bold mt-1">Daily Review</h1>
        <p className="text-sm text-muted-foreground mt-1">Close the loop. Be honest. The journal compounds.</p>
      </header>

      <div className="grid lg:grid-cols-[1fr_280px] gap-6">
        <Card className="p-6 space-y-5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              <Badge variant="outline" className="font-mono text-[10px]">
                {r.id ? "EDITING" : "NEW"}
              </Badge>
              {r.id && (
                <Button size="sm" variant="ghost" onClick={() => setR(blank())}>
                  <Plus className="size-3.5 mr-1" /> New
                </Button>
              )}
            </div>
            {r.id && (
              <Button size="sm" variant="ghost" className="text-destructive hover:text-destructive" onClick={() => del(r.id)}>
                <Trash2 className="size-3.5 mr-1" /> Delete
              </Button>
            )}
          </div>

          <div className="grid md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Date</Label>
              <Input type="date" value={r.date} onChange={(e) => { f("date", e.target.value); loadForDate(e.target.value); }} />
            </div>
            <div className="space-y-1.5">
              <Label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Discipline Score (1-10)</Label>
              <Input type="number" min={1} max={10} value={r.discipline_score ?? ""} onChange={(e)=>f("discipline_score", Number(e.target.value))} />
            </div>
          </div>

          <div className="grid md:grid-cols-2 gap-3">
            {[
              ["followed_plan","Followed my plan"],
              ["ny_only","Traded NY only"],
              ["respected_max_trades","Respected max trades"],
              ["respected_risk","Respected risk %"],
              ["followed_po3","Followed strategy model"],
            ].map(([k, l]) => (
              <label key={k} className="flex items-center gap-2 text-sm">
                <Checkbox checked={!!r[k]} onCheckedChange={(v)=>f(k, !!v)} /> {l}
              </label>
            ))}
          </div>

          <div className="space-y-1.5">
            <Label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Biggest mistake</Label>
            <Textarea rows={2} value={r.biggest_mistake ?? ""} onChange={(e)=>f("biggest_mistake", e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Best decision</Label>
            <Textarea rows={2} value={r.best_decision ?? ""} onChange={(e)=>f("best_decision", e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Lesson for tomorrow</Label>
            <Textarea rows={2} value={r.lesson_tomorrow ?? ""} onChange={(e)=>f("lesson_tomorrow", e.target.value)} />
          </div>

          <Button onClick={save} className="w-full"><ClipboardCheck className="size-4 mr-2" /> {r.id ? "Update Review" : "Save Review"}</Button>
        </Card>

        <Card className="p-3 h-fit lg:sticky lg:top-4">
          <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground px-2 py-2">Past reviews</div>
          <div className="space-y-1 max-h-[70vh] overflow-y-auto">
            {list.length === 0 && <div className="text-xs text-muted-foreground px-2 py-4">None yet.</div>}
            {list.map((row) => (
              <div
                key={row.id}
                className={`group flex items-center justify-between gap-2 rounded px-2 py-1.5 hover:bg-accent cursor-pointer ${r.id === row.id ? "bg-accent" : ""}`}
                onClick={() => setR(row)}
              >
                <div className="min-w-0 flex-1">
                  <div className="font-mono text-xs">{row.date}</div>
                  <div className="text-[10px] text-muted-foreground">Discipline {row.discipline_score ?? "—"}/10</div>
                </div>
                <Pencil className="size-3 text-muted-foreground opacity-0 group-hover:opacity-100" />
                <button
                  className="text-muted-foreground hover:text-destructive opacity-0 group-hover:opacity-100"
                  onClick={(e) => { e.stopPropagation(); del(row.id); }}
                  title="Delete"
                >
                  <Trash2 className="size-3.5" />
                </button>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}
