import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link, useLocation } from 'react-router';
import { ArrowRight, Bot, Loader2, MessageSquarePlus, Send, Sparkles } from 'lucide-react';
import { useAssistant, useAssistantHistory, useClearAssistantHistory } from '@/api/hooks';
import type { AssistantFallbackReason, AssistantHistory, AssistantHistoryMessage, Recommendation } from '@/api/types';
import { useAuth } from '@/app/auth';
import { useStartApplication } from '@/app/useStartApplication';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/shared/ui/dialog';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/shared/ui/sheet';
import { cn } from '@/shared/lib/utils';
import { formatMoney, formatTerm } from '@/shared/lib/format';

interface Msg {
  id: string;
  from: 'user' | 'ai';
  text: string;
  recommendation?: Recommendation;
  mode?: 'llm' | 'rules';
  fallbackReason?: AssistantFallbackReason | null;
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

const fromHistory = (m: AssistantHistoryMessage): Msg => ({
  id: m.id,
  from: m.role === 'user' ? 'user' : 'ai',
  text: m.text,
  recommendation: m.recommendation ?? undefined,
  mode: m.mode ?? undefined,
  fallbackReason: m.fallbackReason,
});

const DEFAULT_SUGGESTIONS = ['Нужно 2 млн на оборудование, верну за 2 года', 'Какие у вас есть кредиты?', 'Что такое кредитная линия?'];

// Почему ответ в базовом режиме, хотя ИИ подключён — чтобы на проверке было видно причину без логов
const FALLBACK_LABEL: Record<AssistantFallbackReason, string> = {
  timeout: 'ИИ не успел ответить',
  unavailable: 'ИИ недоступен',
  guard: 'ответ ИИ отклонён проверкой',
  cooldown: 'ИИ на паузе после сбоя',
  empty: 'ИИ не ответил',
};
const FALLBACK_HINT: Record<AssistantFallbackReason, string> = {
  timeout: 'Модель отвечает медленнее, чем помощник ждёт. Подробности и проверка — «Демо» → «ИИ-помощник».',
  unavailable: 'Сервер модели не отвечает. Проверьте, что Ollama запущен: «Демо» → «ИИ-помощник».',
  guard: 'Ответ модели не прошёл проверку (число не из данных банка, обещание одобрения, не по-русски или ссылка), поэтому показан проверенный ответ правил.',
  cooldown: 'После сбоя помощник 30 секунд не обращается к модели, чтобы не тормозить.',
  empty: 'Модель вернула пустой ответ.',
};

export function AssistantProvider({ children }: { children: ReactNode }) {
  const [isOpen, setOpen] = useState(false);
  const [applicationId, setApplicationId] = useState<string | undefined>();
  const [messages, setMessages] = useState<Msg[]>([]);
  const [suggestions, setSuggestions] = useState<string[]>(DEFAULT_SUGGESTIONS);
  const [input, setInput] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);
  const { company, session } = useAuth();
  const ask = useAssistant();
  const clear = useClearAssistantHistory();
  // Переписка принадлежит паре «пользователь + компания» и хранится на сервере: после перезагрузки, выхода и входа
  // она подгружается заново; при смене пользователя или компании показываем переписку нового владельца.
  const owner = `${session?.user.id ?? ''}:${company?.id ?? ''}`;
  const ownerRef = useRef(owner);
  const history = useAssistantHistory(session?.user.id, company?.id);
  const qc = useQueryClient();
  const userId = session?.user.id;
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const [prevOwner, setPrevOwner] = useState(owner);
  if (prevOwner !== owner) {
    setPrevOwner(owner);
    setMessages([]);
    setSuggestions(DEFAULT_SUGGESTIONS);
    setInput('');
    setApplicationId(undefined);
    setLoadedFor(null);
  }
  // Переписку с сервера берём заново, когда она перезагружена: вход, смена компании, «Демо» → «Сброс»
  // (сброс перезапрашивает все данные — чат показывает пустую переписку, а не старую из памяти вкладки)
  const loadedKey = `${owner}@${history.dataUpdatedAt}`;
  if (history.data && loadedFor !== loadedKey && !history.isFetching) {
    setLoadedFor(loadedKey);
    setMessages(history.data.messages.map(fromHistory));
    setSuggestions(history.data.suggestions.length ? history.data.suggestions : DEFAULT_SUGGESTIONS);
  }
  // пока переписка не загрузилась, новые вопросы не отправляем — иначе они перемешаются с загруженными
  const historyReady = !company || history.isError || (loadedFor === loadedKey && !history.isFetching);
  useEffect(() => { ownerRef.current = owner; }, [owner]);
  const location = useLocation();
  const listRef = useRef<HTMLDivElement>(null);
  const { start, isPending } = useStartApplication();
  // вопрос из кнопки «Спросить помощника», пришедший до загрузки переписки, отправляем сразу после неё
  const pendingRef = useRef<{ message: string; appId?: string } | null>(null);

  const send = useCallback(
    async (text: string, appId?: string) => {
      if (!text.trim() || !company) return;
      const localId = crypto.randomUUID();
      setMessages((m) => [...m, { id: localId, from: 'user', text }]);
      setInput('');
      const sentBy = ownerRef.current;
      try {
        // историю диалога сервер берёт из сохранённой переписки — отправляем только вопрос
        const r = await ask.mutateAsync({ companyId: company.id, message: text, context: { page: location.pathname, applicationId: appId } });
        if (ownerRef.current !== sentBy) return; // пока ждали ответ, сменился пользователь или компания
        // сервер уже сохранил вопрос и ответ — дописываем их и в загруженную копию переписки, чтобы она совпадала
        // с сервером (иначе обновление данных во время ожидания на миг «потеряло» бы последний вопрос)
        const at = r.createdAt ?? new Date().toISOString();
        const saved = r.question ?? text; // номера карт и документов сервер скрыл — показываем так же
        if (saved !== text) setMessages((m) => m.map((x) => (x.id === localId ? { ...x, text: saved } : x)));
        const pair: AssistantHistoryMessage[] = [
          { id: crypto.randomUUID(), role: 'user', text: saved, mode: null, fallbackReason: null, recommendation: null, createdAt: at },
          { id: crypto.randomUUID(), role: 'assistant', text: r.message, mode: r.mode, fallbackReason: r.fallbackReason ?? null, recommendation: r.recommendation ?? null, createdAt: at },
        ];
        const key = ['assistant', 'history', userId ?? '', company.id];
        if (qc.getQueryData<AssistantHistory>(key)) {
          qc.setQueryData<AssistantHistory>(key, (old) => old && { messages: [...old.messages, ...pair].slice(-50), suggestions: r.suggestions.length ? r.suggestions : old.suggestions });
        } else {
          setMessages((m) => [...m, fromHistory(pair[1])]);
          if (r.suggestions.length) setSuggestions(r.suggestions);
        }
      } catch (e) {
        if (ownerRef.current !== sentBy) return;
        setMessages((m) => [...m, { id: crypto.randomUUID(), from: 'ai', text: `Не получилось ответить: ${(e as Error).message}` }]);
      }
    },
    [ask, company, location.pathname, qc, userId],
  );

  useEffect(() => {
    const p = pendingRef.current;
    if (historyReady && p) {
      pendingRef.current = null;
      void send(p.message, p.appId);
    }
  }, [historyReady, send]);

  const startNewDialog = async () => {
    if (!company) return;
    await clear.mutateAsync(company.id);
    setMessages([]);
    setSuggestions(DEFAULT_SUGGESTIONS);
    setConfirmClear(false);
  };

  const open = useCallback(
    (o?: OpenOpts) => {
      setOpen(true);
      setApplicationId(o?.applicationId);
      if (o?.suggestions) setSuggestions(o.suggestions);
      if (o?.message) {
        if (historyReady) void send(o.message, o.applicationId);
        else pendingRef.current = { message: o.message, appId: o.applicationId };
      }
    },
    [send, historyReady],
  );

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, ask.isPending]);
  // при открытии — сразу к последнему сообщению (после перезагрузки переписка длинная)
  useEffect(() => {
    if (!isOpen) return;
    const t = setTimeout(() => listRef.current?.scrollTo({ top: listRef.current.scrollHeight }), 50);
    return () => clearTimeout(t);
  }, [isOpen, historyReady]);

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
            {messages.length > 0 && (
              <Button variant="outline" size="sm" className="mt-2 self-start" onClick={() => setConfirmClear(true)} disabled={ask.isPending}>
                <MessageSquarePlus /> Новый диалог
              </Button>
            )}
          </SheetHeader>

          <div ref={listRef} className="flex-1 space-y-3 overflow-y-auto p-5">
            {!historyReady && (
              <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Загружаем переписку…</p>
            )}
            {historyReady && messages.length === 0 && (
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
                  {m.mode === 'rules' && (
                    <Badge variant="outline" className="mt-2 bg-background/60 text-[10px]" title={m.fallbackReason ? FALLBACK_HINT[m.fallbackReason] : undefined}>
                      базовый режим{m.fallbackReason && FALLBACK_LABEL[m.fallbackReason] ? ` · ${FALLBACK_LABEL[m.fallbackReason]}` : ''}
                    </Badge>
                  )}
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
                <button key={s} type="button" disabled={!historyReady} onClick={() => send(s, applicationId)} className="rounded-full border bg-background px-3 py-1.5 text-xs hover:bg-muted cursor-pointer text-left">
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
                maxLength={1000}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Опишите задачу или задайте вопрос"
                aria-label="Сообщение помощнику"
                className="h-11 flex-1 rounded-full border border-input bg-background px-4 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/20"
              />
              <Button type="submit" size="icon" disabled={!input.trim() || ask.isPending || !historyReady} aria-label="Отправить">
                <Send />
              </Button>
            </form>
            {input.length > 800 && <p className="mt-1 px-4 text-right text-xs text-muted-foreground tnum" role="status">{input.length} / 1000</p>}
            <p className="text-[11px] text-muted-foreground">Помощник подсказывает, но не принимает кредитных решений. Персональные данные в модель не передаются.</p>
          </div>
        </SheetContent>
      </Sheet>
      <Dialog open={confirmClear} onOpenChange={setConfirmClear}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Начать новый диалог?</DialogTitle>
            <DialogDescription>Переписка с помощником по этой компании будет удалена. Заявки и рекомендации в кабинете останутся.</DialogDescription>
          </DialogHeader>
          {clear.error && <p className="text-sm text-st-negative" role="alert">{clear.error.message}</p>}
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmClear(false)}>Отмена</Button>
            <Button variant="dark" onClick={() => void startNewDialog()} disabled={clear.isPending}>
              {clear.isPending && <Loader2 className="animate-spin" />} Начать заново
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Ctx.Provider>
  );
}
