import { Bot, Loader2, PlugZap } from 'lucide-react';
import { useAssistantCheck, useAssistantStatus } from '@/api/hooks';
import type { AssistantCheck } from '@/api/types';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { formatAgo } from '@/shared/lib/format';
import { cn } from '@/shared/lib/utils';

const WHERE = { docker: 'Ollama в Docker', host: 'Ollama на этом компьютере', custom: 'свой сервер' } as const;
const REASON: Record<string, string> = {
  timeout: 'не успела ответить',
  unavailable: 'сервер модели недоступен',
  guard: 'ответ отклонён проверкой цифр',
  empty: 'пустой ответ',
};
const ago = (iso: string) => (Date.now() - new Date(iso).getTime() < 10_000 ? 'только что' : formatAgo(iso));
const sec = (ms: number) => `${(ms / 1000).toFixed(1).replace('.', ',')} с`;

/** «Демо» → «ИИ-помощник»: подключена ли модель, как прошёл последний ответ, кнопка проверки */
export function AssistantStatusCard({ open }: { open: boolean }) {
  const { data: st } = useAssistantStatus(open);
  const check = useAssistantCheck();
  const res: AssistantCheck | undefined = check.data;
  const last = st?.lastCall;

  return (
    <div data-testid="assistant-status">
      <p className="flex items-center gap-2 text-sm font-semibold"><Bot className="size-4" /> ИИ-помощник</p>
      {!st ? (
        <p className="mt-1 text-xs text-muted-foreground">Проверяем…</p>
      ) : !st.enabled ? (
        <>
          <p className="mt-1 text-sm"><Badge variant="neutral">не подключён</Badge> <span className="text-muted-foreground">— работает на правилах</span></p>
          <p className="mt-1 text-[11px] text-muted-foreground">Включить: запустите стенд через <code>start.cmd</code> (Windows) или <code>./start.sh</code> (Mac, Linux) и ответьте «да» на вопрос про ИИ.</p>
        </>
      ) : (
        <>
          <p className="mt-1 flex flex-wrap items-center gap-1.5 text-sm">
            <Badge variant={st.cooldownS ? 'action' : last && !last.ok ? 'negative' : 'success'}>{st.cooldownS ? `пауза ${st.cooldownS} с` : last && !last.ok ? 'есть сбои' : 'подключён'}</Badge>
            <span className="font-medium">{st.model}</span>
            {st.where && <span className="text-xs text-muted-foreground">· {WHERE[st.where]}</span>}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            {last
              ? last.ok
                ? `Последний ответ ИИ — ${sec(last.latencyMs)}, ${ago(last.at)}.`
                : `Последний вызов ${ago(last.at)}: ${REASON[last.reason ?? ''] ?? last.reason} (${sec(last.latencyMs)}).`
              : 'Модель ещё не вызывалась.'}
            {st.timeoutS ? ` Помощник ждёт модель до ${st.timeoutS} с.` : ''}
          </p>
        </>
      )}
      <Button variant="outline" size="sm" className="mt-2 w-full" disabled={check.isPending || !st} onClick={() => check.mutate()}>
        {check.isPending ? <Loader2 className="animate-spin" /> : <PlugZap />} {check.isPending ? 'Спрашиваем модель…' : 'Проверить'}
      </Button>
      {res && !check.isPending && (
        <p className={cn('mt-1.5 text-xs', res.ok ? 'text-st-success' : 'text-st-negative')} role="status">{res.message}</p>
      )}
      {check.error && <p className="mt-1.5 text-xs text-st-negative" role="alert">{check.error.message}</p>}
    </div>
  );
}
