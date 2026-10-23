import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router';
import { ArrowRight, Bot, Send, Sparkles } from 'lucide-react';
import { useAssistant } from '@/api/hooks';
import type { Recommendation } from '@/api/types';
import { useAuth } from '@/app/auth';
import { useStartApplication } from '@/app/useStartApplication';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/shared/ui/sheet';
import { cn } from '@/shared/lib/utils';
import { formatMoney, formatTerm } from '@/shared/lib/format';

interface Msg {
  id: string;
  from: 'user' | 'ai';
  text: string;
  recommendation?: Recommendation;
  mode?: 'llm' | 'rules';
}

interface OpenOpts {
  message?: string;
  applicationId?: string;
  suggestions?: string[];
}

const Ctx = createContext<{ open: (o?: OpenOpts) => void } | null>(null);

// eslint-disable-next-line react-refresh/only-export-components
export function useAssistantPanel() {
  const c = useContext(Ctx);
  if (!c) throw new Error('AssistantProvider отсутствует');
  return c;
}

const DEFAULT_SUGGESTIONS = ['Нужно 2 млн на оборудование, верну за 2 года', 'Клиенты платят с задержкой, не хватает на зарплату', 'Что такое кредитная линия?'];

export function AssistantProvider({ children }: { children: ReactNode }) {
  const [isOpen, setOpen] = useState(false);
  const [applicationId, setApplicationId] = useState<string | undefined>();
  const [messages, setMessages] = useState<Msg[]>([]);
  const messagesRef = useRef<Msg[]>([]);
  useEffect(() => { messagesRef.current = messages; }, [messages]);
  const [suggestions, setSuggestions] = useState<string[]>(DEFAULT_SUGGESTIONS);
  const [input, setInput] = useState('');
  const { company } = useAuth();
  const ask = useAssistant();
  const location = useLocation();
  const listRef = useRef<HTMLDivElement>(null);
  const { start, isPending } = useStartApplication();

  const send = useCallback(
    async (text: string, appId?: string) => {
      if (!text.trim() || !company) return;
      const history = messagesRef.current
        .slice(-6)
        .map((m) => ({ role: m.from === 'user' ? ('user' as const) : ('assistant' as const), content: m.text.slice(0, 2000) }));
      setMessages((m) => [...m, { id: crypto.randomUUID(), from: 'user', text }]);
      setInput('');
      try {
        const r = await ask.mutateAsync({ companyId: company.id, message: text, context: { page: location.pathname, applicationId: appId }, history });
        setMessages((m) => [...m, { id: crypto.randomUUID(), from: 'ai', text: r.message, recommendation: r.recommendation, mode: r.mode }]);
        if (r.suggestions.length) setSuggestions(r.suggestions);
      } catch (e) {
        setMessages((m) => [...m, { id: crypto.randomUUID(), from: 'ai', text: `Не получилось ответить: ${(e as Error).message}` }]);
      }
    },
    [ask, company, location.pathname],
  );

  const open = useCallback(
    (o?: OpenOpts) => {
      setOpen(true);
      setApplicationId(o?.applicationId);
      if (o?.suggestions) setSuggestions(o.suggestions);
      if (o?.message) void send(o.message, o.applicationId);
    },
    [send],
  );

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, ask.isPending]);

  return (
    <Ctx.Provider value={{ open }}>
      {children}
      <Sheet open={isOpen} onOpenChange={setOpen}>
        <SheetContent aria-describedby="assistant-desc">
          <SheetHeader>
            <SheetTitle className="flex items-center gap-2">
              <span className="grid size-8 place-items-center rounded-full bg-primary/10 text-primary"><Sparkles className="size-4" /></span>
              Финансовый помощник
            </SheetTitle>
            <SheetDescription id="assistant-desc">Подберёт продукт и объяснит условия простыми словами. Решения по кредиту не принимает.</SheetDescription>
          </SheetHeader>

          <div ref={listRef} className="flex-1 space-y-3 overflow-y-auto p-5">
            {messages.length === 0 && (
              <div className="rounded-2xl bg-muted p-4 text-sm leading-relaxed">
                Здравствуйте! Опишите задачу своими словами — например, <i>«нужно 2 млн на закупку к сезону, верну за год»</i>. Я подберу продукт и посчитаю платёж.
              </div>
            )}
            {messages.map((m) => (
              <div key={m.id} className={cn('flex animate-fade-up', m.from === 'user' ? 'justify-end' : 'justify-start')}>
                <div className={cn('max-w-[88%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed whitespace-pre-line', m.from === 'user' ? 'bg-foreground text-background rounded-br-md' : 'bg-muted rounded-bl-md')}>
                  {m.text}
                  {m.recommendation && (
                    <div className="mt-3 rounded-xl border bg-background p-3 text-foreground">
                      <p className="text-xs text-muted-foreground">Рекомендация</p>
                      <p className="font-semibold">{m.recommendation.productTitle}</p>
                      <p className="text-sm tnum">
                        {formatMoney(m.recommendation.amount)} · {formatTerm(m.recommendation.termMonths)} · от {m.recommendation.rate}%
                      </p>
                      <p className="text-sm text-muted-foreground tnum">≈ {formatMoney(m.recommendation.monthlyPayment)} в месяц</p>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <Button
                          size="sm"
                          disabled={isPending}
                          onClick={() => {
                            const r = m.recommendation!;
                            setOpen(false);
                            void start({ productCode: r.productCode, amount: r.amount, termMonths: r.termMonths });
                          }}
                        >
                          Оформить <ArrowRight />
                        </Button>
                        <Button size="sm" variant="outline" asChild onClick={() => setOpen(false)}>
                          <Link to={`/app/financing?product=${m.recommendation.productCode}&amount=${m.recommendation.amount}&term=${m.recommendation.termMonths}`}>В калькулятор</Link>
                        </Button>
                      </div>
                    </div>
                  )}
                  {m.mode === 'rules' && <Badge variant="outline" className="mt-2 bg-background/60 text-[10px]">базовый режим</Badge>}
                  {m.mode === 'llm' && (
                    <Badge variant="outline" className="mt-2 bg-background/60 text-[10px]" title="Текст сформулировала языковая модель по проверенным данным. Цифры и решение — из системы банка.">
                      ответ ИИ · цифры из системы банка
                    </Badge>
                  )}
                </div>
              </div>
            ))}
            {ask.isPending && (
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Bot className="size-4" />
                <span className="flex gap-1">
                  <span className="size-1.5 animate-bounce rounded-full bg-current" />
                  <span className="size-1.5 animate-bounce rounded-full bg-current [animation-delay:120ms]" />
                  <span className="size-1.5 animate-bounce rounded-full bg-current [animation-delay:240ms]" />
                </span>
              </div>
            )}
          </div>

          <div className="border-t p-4 space-y-3">
            <div className="flex flex-wrap gap-1.5">
              {suggestions.map((s) => (
                <button key={s} type="button" onClick={() => send(s, applicationId)} className="rounded-full border bg-background px-3 py-1.5 text-xs hover:bg-muted cursor-pointer text-left">
                  {s}
                </button>
              ))}
            </div>
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                void send(input, applicationId);
              }}
            >
              <input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Опишите задачу или задайте вопрос"
                aria-label="Сообщение помощнику"
                className="h-11 flex-1 rounded-full border border-input bg-background px-4 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/20"
              />
              <Button type="submit" size="icon" disabled={!input.trim() || ask.isPending} aria-label="Отправить">
                <Send />
              </Button>
            </form>
            <p className="text-[11px] text-muted-foreground">Помощник подсказывает, но не принимает кредитных решений. Персональные данные в модель не передаются.</p>
          </div>
        </SheetContent>
      </Sheet>
    </Ctx.Provider>
  );
}
