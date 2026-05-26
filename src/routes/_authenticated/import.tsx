import { createFileRoute } from "@tanstack/react-router";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Upload, FileSpreadsheet, AlertCircle } from "lucide-react";

export const Route = createFileRoute("/_authenticated/import")({ component: ImportPage });

function ImportPage() {
  return (
    <div className="p-6 lg:p-8 space-y-6 max-w-3xl">
      <header>
        <div className="font-mono text-xs text-primary uppercase tracking-widest">// Migration</div>
        <h1 className="text-3xl font-bold mt-1">Import Spreadsheet</h1>
        <p className="text-sm text-muted-foreground mt-1">Bring your existing FundingPips workbook into the platform.</p>
      </header>

      <Card className="p-8 border-dashed border-2 text-center">
        <FileSpreadsheet className="size-12 text-primary mx-auto mb-3" />
        <div className="font-semibold mb-1">Upload .xlsx workbook</div>
        <p className="text-sm text-muted-foreground mb-4 max-w-md mx-auto">
          The database is structured to receive: trade log rows, daily checklist rows, prop-firm rules, and review notes.
        </p>
        <Button disabled><Upload className="size-4 mr-2" /> Select workbook (enable importer to use)</Button>
      </Card>

      <Card className="p-5 border-warning bg-warning-soft">
        <div className="flex items-start gap-3">
          <AlertCircle className="size-5 text-warning mt-0.5" />
          <div className="text-sm">
            <div className="font-semibold mb-1">UI ready — parser pending</div>
            <p className="text-muted-foreground">
              The database tables, trade fields, and rule structures are all wired to mirror your workbook. When you're ready, ask "enable the Excel importer" and I'll add the .xlsx parsing logic to fill trades, checklists, and rules directly from your workbook tabs.
            </p>
          </div>
        </div>
      </Card>
    </div>
  );
}
