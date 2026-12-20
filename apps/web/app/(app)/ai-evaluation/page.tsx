"use client";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../../lib/api";
import { Card, Spinner, ErrorBox, Badge } from "../../../components/ui";

const pct = (x: number) => (x * 100).toFixed(1) + "%";

function Summary({ title, r }: { title: string; r: any }) {
  if (!r) return null;
  return <Card>
    <h3 className="font-semibold mb-2">{title} <span className="text-sm font-normal text-slate-500">n={r.n}</span></h3>
    <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
      <dt>Category accuracy</dt><dd>{pct(r.category.accuracy)}</dd>
      <dt>Macro F1</dt><dd>{pct(r.category.macroF1)}</dd>
      <dt>Priority exact</dt><dd>{pct(r.priority.accuracy)}</dd>
      <dt>Within one level</dt><dd>{pct(r.priorityWithinOneLevel)}</dd>
      <dt>Severe recall</dt><dd>{pct(r.severeRecall)}</dd>
      <dt>Avg latency</dt><dd>{r.avgLatencyMs.toFixed(3)} ms</dd>
    </dl>
  </Card>;
}

/**
 * AI evaluation dashboard: renders the same pure evaluation engine used by
 * `ai:eval` and `ai-eval.spec.ts`, including the held-out half, so quality is
 * shown with its own uncertainty instead of a single optimistic number.
 */
export default function Page() {
  const q = useQuery({ queryKey: ["ai-evaluation"], queryFn: () => api("/ai/evaluation") });
  if (q.isLoading) return <Spinner />;
  if (q.error) return <ErrorBox msg={(q.error as any).message} />;
  const d: any = q.data;
  const labels = Object.keys(d.overall.category.perClass);
  return <div className="space-y-4">
    <h1 className="text-2xl font-bold">AI Evaluation</h1>
    <p className="text-sm text-slate-600 dark:text-slate-400">{d.method} · {d.dataset.cases} labeled cases · {d.dataset.split}</p>
    <div className="grid md:grid-cols-3 gap-3">
      <Summary title="Overall" r={d.overall} />
      <Summary title="Dev half (tuning)" r={d.dev} />
      <Summary title="Held-out test half" r={d.test} />
    </div>
    <Card>
      <h3 className="font-semibold mb-2">Category per class (overall)</h3>
      <div className="overflow-x-auto"><table className="w-full text-sm">
        <caption className="sr-only">Per-class category precision, recall, F1 and support</caption>
        <thead><tr className="text-left text-slate-500"><th scope="col">Category</th><th scope="col">Precision</th><th scope="col">Recall</th><th scope="col">F1</th><th scope="col">Support</th></tr></thead>
        <tbody>{labels.map((l: string) => <tr key={l} className="border-t dark:border-slate-800">
          <th scope="row" className="text-left font-medium">{l}</th>
          <td>{pct(d.overall.category.perClass[l].precision)}</td>
          <td>{pct(d.overall.category.perClass[l].recall)}</td>
          <td>{pct(d.overall.category.perClass[l].f1)}</td>
          <td>{d.overall.category.perClass[l].support}</td>
        </tr>)}</tbody>
      </table></div>
    </Card>
    <Card>
      <h3 className="font-semibold mb-2">Confusion matrix (expected → predicted)</h3>
      <div className="overflow-x-auto"><table className="text-sm">
        <caption className="sr-only">Category confusion matrix</caption>
        <thead><tr><th scope="col" className="text-left">expected \ predicted</th>{labels.map((l: string) => <th key={l} scope="col">{l}</th>)}</tr></thead>
        <tbody>{labels.map((e: string) => <tr key={e}>
          <th scope="row" className="text-left font-medium pr-2">{e}</th>
          {labels.map((p: string) => {
            const v = d.overall.category.confusion[e]?.[p] ?? 0;
            return <td key={p} className={`text-center ${e === p ? "font-semibold" : v ? "text-red-600" : "text-slate-400"}`}>{v}</td>;
          })}
        </tr>)}</tbody>
      </table></div>
    </Card>
    <Card>
      <h3 className="font-semibold mb-2">Misclassified examples (overall)</h3>
      <ul className="text-sm space-y-1">{d.overall.misses.slice(0, 10).map((m: any, i: number) => <li key={i} className="flex flex-wrap items-center gap-1">
        <Badge value={m.expected} /> <span aria-hidden>→</span><span className="sr-only">predicted</span> <Badge value={m.predicted} />
        <span className="text-slate-600 dark:text-slate-400">{m.text}</span>
      </li>)}</ul>
    </Card>
  </div>;
}
