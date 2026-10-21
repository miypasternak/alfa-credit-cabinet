import { CheckCircle2, Lightbulb, MessageSquareQuote, MinusCircle, XCircle } from 'lucide-react';
import type { Decision } from '@/api/types';
import { Card, CardContent, CardHeader, CardTitle } from '@/shared/ui/card';

const icon = {
  positive: <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-st-success" />,
  negative: <XCircle className="mt-0.5 size-4 shrink-0 text-st-negative" />,
  neutral: <MinusCircle className="mt-0.5 size-4 shrink-0 text-muted-foreground" />,
};

/** «Почему такое решение» — прозрачность для клиента, без внутренних баллов */
export function DecisionReasons({ decision }: { decision: Decision }) {
  return (
    <Card>
      <CardHeader><CardTitle>Почему такое решение</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm leading-relaxed">{decision.explanation}</p>
        {decision.analystComment && (
          <div className="flex gap-3 rounded-xl bg-surface p-3 text-sm">
            <MessageSquareQuote className="size-4 shrink-0 text-muted-foreground" />
            <span><span className="block text-xs text-muted-foreground">Комментарий специалиста</span>{decision.analystComment}</span>
          </div>
        )}
        {decision.reasons.length > 0 && (
          <ul className="space-y-2">
            {decision.reasons.map((r) => <li key={r.text} className="flex gap-2 text-sm">{icon[r.kind]}{r.text}</li>)}
          </ul>
        )}
        {decision.advice.length > 0 && (
          <div className="rounded-xl border border-primary/15 bg-primary/5 p-4">
            <p className="mb-2 flex items-center gap-2 text-sm font-semibold"><Lightbulb className="size-4 text-primary" /> Что можно сделать</p>
            <ul className="space-y-1.5 text-sm">
              {decision.advice.map((a) => <li key={a} className="flex gap-2"><span className="text-primary">•</span>{a}</li>)}
            </ul>
          </div>
        )}
        <p className="text-[11px] text-muted-foreground">Решение принято {decision.decidedBy === 'auto' ? 'автоматически по кредитной политике банка' : 'кредитным специалистом'}. Помощник не участвует в принятии решений.</p>
      </CardContent>
    </Card>
  );
}
