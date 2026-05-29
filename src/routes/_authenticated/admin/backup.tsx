import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import JSZip from "jszip";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Download, ShieldCheck, AlertTriangle, Database, FileArchive, HardDrive, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { checkAdmin, exportFullBackup, type BackupPayload } from "@/lib/backup.functions";
import {
  SCHEMA_SQL, RLS_SQL, README_MD, ENV_EXAMPLE, RECOVERY_GUIDE, DEPLOYMENT_GUIDE, PROMPTS_MD,
} from "@/lib/backup-assets";

export const Route = createFileRoute("/_authenticated/admin/backup")({
  component: AdminBackupPage,
});

function fmtBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}

function pad(n: number) { return n.toString().padStart(2, "0"); }

function timestampForFilename(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}-${pad(d.getMinutes())}`;
}

function AdminBackupPage() {
  const navigate = useNavigate();
  const isAdminFn = useServerFn(checkAdmin);
  const exportFn = useServerFn(exportFullBackup);

  const [authState, setAuthState] = useState<"checking" | "admin" | "denied">("checking");
  const [progress, setProgress] = useState(0);
  const [stage, setStage] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [lastResult, setLastResult] = useState<{
    fileName: string; size: number; rowCounts: Record<string, number>; warnings: string[];
  } | null>(null);

  useEffect(() => {
    isAdminFn()
      .then((r) => setAuthState(r.isAdmin ? "admin" : "denied"))
      .catch(() => setAuthState("denied"));
  }, [isAdminFn]);

  const estimatedSize = useMemo(() => "≈ 100 KB – 5 MB (ডেটা পরিমাণ অনুযায়ী)", []);
  const estimatedTime = useMemo(() => "≈ 5 – 30 সেকেন্ড", []);

  async function runBackup() {
    if (busy) return;
    setBusy(true);
    setProgress(2);
    setStage("সার্ভার থেকে ডাটাবেস এক্সপোর্ট করা হচ্ছে…");
    try {
      const payload: BackupPayload = await exportFn();
      setProgress(40);
      setStage("ZIP তৈরি করা হচ্ছে…");

      const zip = new JSZip();

      // 1. Docs
      zip.file("README.md", README_MD);
      zip.file("RECOVERY_GUIDE.txt", RECOVERY_GUIDE);
      zip.file("DEPLOYMENT_GUIDE.txt", DEPLOYMENT_GUIDE);
      zip.file("docs/PROMPTS.md", PROMPTS_MD);
      zip.file(".env.example", ENV_EXAMPLE);

      setProgress(55);

      // 2. Database
      zip.file("database/schemas.sql", SCHEMA_SQL);
      zip.file("database/rls-policies.sql", RLS_SQL);
      zip.file(
        "database/data-inserts.sql",
        `-- Data inserts generated ${payload.generatedAt}\n\n` +
          Object.entries(payload.inserts)
            .map(([t, sql]) => `-- ==== ${t} ====\n${sql}`)
            .join("\n"),
      );
      zip.file("database/data.json", JSON.stringify(payload.tables, null, 2));
      zip.file("database/storage-buckets.json", JSON.stringify(payload.storageBuckets, null, 2));
      zip.file(
        "database/row-counts.json",
        JSON.stringify(payload.rowCounts, null, 2),
      );

      setProgress(75);

      // 3. Source-code fallback notice
      const sourceNote =
        `# Source code\n\nThe Lovable runtime cannot read its own bundled source files at\n` +
        `request time, so this ZIP does NOT contain the React/Vite source tree.\n\n` +
        `See RECOVERY_GUIDE.txt → Step 1 for how to recover the source code\n` +
        `from the Lovable project (Download source / GitHub export).\n`;
      zip.file("source/README-SOURCE.txt", sourceNote);

      // 4. Manifest
      const files: { path: string; bytes: number }[] = [];
      zip.forEach((p, f) => {
        if (!f.dir) {
          // @ts-expect-error _data exists in jszip internals
          const size = f._data?.uncompressedSize ?? 0;
          files.push({ path: p, bytes: size });
        }
      });
      const manifest = {
        project: "JW Trade Corp",
        generatedAt: payload.generatedAt,
        rowCounts: payload.rowCounts,
        warnings: payload.warnings,
        files,
      };
      zip.file("BACKUP_MANIFEST.json", JSON.stringify(manifest, null, 2));

      setProgress(85);
      setStage("ZIP কম্প্রেস করা হচ্ছে…");
      const blob = await zip.generateAsync(
        { type: "blob", compression: "DEFLATE", compressionOptions: { level: 6 } },
        (meta) => {
          setProgress(85 + Math.floor(meta.percent * 0.14));
        },
      );

      const fileName = `full-project-backup-${timestampForFilename()}.zip`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);

      setProgress(100);
      setStage("সম্পন্ন ✓");
      setLastResult({
        fileName,
        size: blob.size,
        rowCounts: payload.rowCounts,
        warnings: payload.warnings,
      });
      toast.success("ব্যাকআপ ZIP ডাউনলোড হয়েছে");
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      toast.error(`ব্যাকআপ ব্যর্থ: ${msg}`);
      setStage(`ত্রুটি: ${msg}`);
    } finally {
      setBusy(false);
    }
  }

  if (authState === "checking") {
    return (
      <div className="p-6 text-sm text-muted-foreground font-mono">পারমিশন যাচাই করা হচ্ছে…</div>
    );
  }

  if (authState === "denied") {
    return (
      <div className="max-w-xl mx-auto p-6">
        <Card className="border-destructive/40">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ShieldCheck className="size-5 text-destructive" />
              অ্যাক্সেস নিষিদ্ধ
            </CardTitle>
            <CardDescription>
              এই পেজ শুধুমাত্র অ্যাডমিন ব্যবহারকারীদের জন্য। আপনার অ্যাকাউন্টে অ্যাডমিন রোল নেই।
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button variant="outline" onClick={() => navigate({ to: "/dashboard" })}>
              ড্যাশবোর্ডে ফিরে যান
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto p-4 sm:p-6 space-y-6">
      <header className="space-y-1">
        <div className="flex items-center gap-2">
          <Database className="size-5 text-primary" />
          <h1 className="text-2xl font-display font-bold tracking-tight">
            ডাটাবেস ব্যাকআপ ও রিকভারি
          </h1>
        </div>
        <p className="text-sm text-muted-foreground">
          সম্পূর্ণ প্রজেক্ট ব্যাকআপ — সরাসরি ZIP ডাউনলোড। কোনো তৃতীয় পক্ষের সার্ভিস নেই।
        </p>
      </header>

      <Tabs defaultValue="full-zip" className="w-full">
        <TabsList className="grid grid-cols-5 w-full">
          <TabsTrigger value="full-zip">Full ZIP</TabsTrigger>
          <TabsTrigger value="recovery">Recovery</TabsTrigger>
          <TabsTrigger value="backup">Backup</TabsTrigger>
          <TabsTrigger value="drive">Drive</TabsTrigger>
          <TabsTrigger value="restore">Restore</TabsTrigger>
        </TabsList>

        <TabsContent value="full-zip" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <FileArchive className="size-5" /> সম্পূর্ণ প্রজেক্ট ব্যাকআপ
              </CardTitle>
              <CardDescription>
                ডাটাবেস স্কিমা + সব টেবিলের ডেটা (SQL ও JSON) + রিকভারি গাইড + .env.example একসাথে একটি ZIP-এ।
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                <div className="rounded-md border border-border bg-card/40 p-3">
                  <div className="text-xs uppercase tracking-wider text-muted-foreground">আনুমানিক সাইজ</div>
                  <div className="font-mono mt-1">{estimatedSize}</div>
                </div>
                <div className="rounded-md border border-border bg-card/40 p-3">
                  <div className="text-xs uppercase tracking-wider text-muted-foreground">আনুমানিক সময়</div>
                  <div className="font-mono mt-1">{estimatedTime}</div>
                </div>
              </div>

              <Button onClick={runBackup} disabled={busy} size="lg" className="w-full">
                <Download className="mr-2 size-4" />
                {busy ? "প্রস্তুত হচ্ছে…" : "সম্পূর্ণ ZIP ডাউনলোড করুন"}
              </Button>

              {busy || progress > 0 ? (
                <div className="space-y-2">
                  <Progress value={progress} />
                  <div className="text-xs font-mono text-muted-foreground">
                    {progress}% — {stage}
                  </div>
                </div>
              ) : null}

              {lastResult && (
                <div className="rounded-md border border-primary/30 bg-primary/5 p-3 text-sm space-y-2">
                  <div className="font-mono text-xs">
                    ফাইল: {lastResult.fileName} ({fmtBytes(lastResult.size)})
                  </div>
                  <div className="text-xs text-muted-foreground">
                    মোট রো:{" "}
                    {Object.values(lastResult.rowCounts).reduce((a, b) => a + b, 0)} —{" "}
                    {Object.entries(lastResult.rowCounts)
                      .map(([t, n]) => `${t}:${n}`)
                      .join(", ")}
                  </div>
                  {lastResult.warnings.length > 0 && (
                    <div className="text-xs text-amber-500 flex items-start gap-1">
                      <AlertTriangle className="size-3.5 mt-0.5 shrink-0" />
                      <div>{lastResult.warnings.join(" • ")}</div>
                    </div>
                  )}
                </div>
              )}

              <div className="rounded-md border border-amber-500/30 bg-amber-500/5 p-3 text-xs text-amber-200/80 flex gap-2">
                <AlertTriangle className="size-4 shrink-0 mt-0.5" />
                <div>
                  Lovable রানটাইম তার নিজের সোর্স ফাইল পড়তে পারে না। এই ZIP-এ ডাটাবেস + ডকুমেন্টেশন
                  সম্পূর্ণ আছে, কিন্তু React/Vite সোর্স কোড Lovable Editor → Download Source থেকে আলাদাভাবে নিতে হবে।
                  বিস্তারিত: RECOVERY_GUIDE.txt → Step 1।
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="recovery">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><RotateCcw className="size-5" /> রিকভারি গাইড</CardTitle>
              <CardDescription>প্রজেক্ট নতুন করে চালু করার পূর্ণ ধাপ</CardDescription>
            </CardHeader>
            <CardContent>
              <pre className="text-xs whitespace-pre-wrap font-mono bg-muted/30 rounded p-3 max-h-[60vh] overflow-auto">
                {RECOVERY_GUIDE}
              </pre>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="backup">
          <Card>
            <CardHeader>
              <CardTitle>ব্যাকআপে কী কী থাকে</CardTitle>
            </CardHeader>
            <CardContent className="text-sm space-y-1 font-mono">
              <div>• database/schemas.sql</div>
              <div>• database/rls-policies.sql</div>
              <div>• database/data-inserts.sql</div>
              <div>• database/data.json</div>
              <div>• database/storage-buckets.json</div>
              <div>• database/row-counts.json</div>
              <div>• docs/PROMPTS.md</div>
              <div>• README.md</div>
              <div>• RECOVERY_GUIDE.txt</div>
              <div>• DEPLOYMENT_GUIDE.txt</div>
              <div>• .env.example (placeholder only)</div>
              <div>• BACKUP_MANIFEST.json</div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="drive">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><HardDrive className="size-5" /> Drive ইন্টিগ্রেশন</CardTitle>
              <CardDescription>আপনি Google Drive ব্যবহার করতে চান না।</CardDescription>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground">
              কোনো তৃতীয় পক্ষের স্টোরেজ যুক্ত করা হয়নি — সব ব্যাকআপ ZIP সরাসরি আপনার ডিভাইসে ডাউনলোড হয়।
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="restore">
          <Card>
            <CardHeader>
              <CardTitle>রিস্টোর সংক্ষেপ</CardTitle>
              <CardDescription>ZIP থেকে প্রজেক্ট ফিরিয়ে আনার দ্রুত ধাপ</CardDescription>
            </CardHeader>
            <CardContent className="text-sm space-y-2">
              <ol className="list-decimal pl-5 space-y-1">
                <li>নতুন Supabase প্রজেক্ট তৈরি করুন।</li>
                <li>SQL Editor-এ <code>database/schemas.sql</code> চালান।</li>
                <li>তারপর <code>database/rls-policies.sql</code>।</li>
                <li>তারপর <code>database/data-inserts.sql</code> (বা <code>data.json</code> ইমপোর্ট)।</li>
                <li>সোর্স কোড Lovable Editor থেকে ডাউনলোড করুন (Step 1)।</li>
                <li><code>.env</code> তৈরি করুন <code>.env.example</code> অনুযায়ী।</li>
                <li><code>bun install && bun dev</code></li>
              </ol>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
