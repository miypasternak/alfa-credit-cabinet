import { useNavigate } from 'react-router';
import { ArrowRight, BadgeCheck, Banknote, Building2, Clock, Coins, FileSignature, Landmark, Percent, ScanSearch, ShieldCheck, Sparkles, UserRound, Users } from 'lucide-react';
import { useProducts } from '@/api/hooks';
import { useAuth } from '@/app/auth';
import { intentStorage } from '@/app/intent';
import { useStartApplication } from '@/app/useStartApplication';
import { Calculator, type CalcValue } from '@/features/calculator/Calculator';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/shared/ui/accordion';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Skeleton } from '@/shared/ui/skeleton';
import { formatMoneyShort } from '@/shared/lib/format';

const HIGHLIGHTS = [
  { icon: Clock, value: '2 минуты', title: 'Решение по заявке', text: 'Данные компании, обороты и кредитная история проверяются автоматически.', accent: true },
  { icon: Coins, value: 'до 100 млн ₽', title: 'Лимит финансирования', text: 'До 10 млн ₽ — без залога и поручителей.' },
  { icon: Percent, value: 'от 17,5%', title: 'Фиксированная ставка', text: 'Итоговая ставка — в решении, фиксируется в договоре на весь срок.' },
  { icon: ShieldCheck, value: '0 визитов', title: 'Всё онлайн', text: 'Подача, документы и подпись договора — в кабинете.' },
];

const STEPS = [
  { icon: Building2, title: 'Заявка', text: 'Выберите продукт или опишите задачу помощнику. Данные компании подставятся из ЕГРЮЛ по ИНН — ничего не нужно перепечатывать.' },
  { icon: ScanSearch, title: 'Проверка', text: 'Сверяем реестр, обороты по счёту и кредитную историю. Статус меняется на глазах — видно, что происходит.' },
  { icon: BadgeCheck, title: 'Решение', text: 'Одобрение, предложение на других условиях или запрос документов — всегда с объяснением простыми словами.' },
  { icon: FileSignature, title: 'Подписание', text: 'Договор открывается прямо в кабинете и подписывается простой электронной подписью.' },
  { icon: Banknote, title: 'Деньги', text: 'Средства поступают на расчётный счёт, график платежей — в разделе «Кредиты».' },
];

const AUDIENCE = [
  'Собственник бизнеса', 'Генеральный директор', 'Финансовый директор или бухгалтер',
  'Сотрудник, отвечающий за финансирование', 'Другой уполномоченный сотрудник',
];

const FAQ = [
  ['Какие документы нужны для подачи заявки?', 'Для большинства заявок — никаких. Сведения о компании мы получаем из ЕГРЮЛ, обороты — по вашему расчётному счёту, кредитную историю — из бюро с вашего согласия. Если данных не хватит (например, бизнесу меньше года), мы попросим загрузить документы прямо в кабинете.'],
  ['Нужен ли залог или поручительство?', 'Оборотный кредит до 10 млн ₽, овердрафт и кредитная линия — без залога. Для инвестиционного кредита обеспечением выступает приобретаемое оборудование или недвижимость.'],
  ['Как подписывается договор?', 'Простой электронной подписью прямо в кабинете: вы знакомитесь с договором и подтверждаете подписание паролем. Визит в банк, СМС и курьер не нужны.'],
  ['Что если банк одобрит меньше, чем я просил?', 'Вы увидите предложение на других условиях и объяснение, почему так. Срок можно выбрать самостоятельно — чем он длиннее, тем больше доступная сумма при том же платеже.'],
  ['Как работает финансовый помощник?', 'Помощник понимает задачу, описанную своими словами («нужно 2 млн на оборудование, верну за 2 года»), подбирает продукт и объясняет условия. Кредитных решений он не принимает — их принимает скоринг и кредитная политика банка.'],
];

export function LandingPage() {
  const { data: products } = useProducts();
  const { session } = useAuth();
  const navigate = useNavigate();
  const { start, isPending } = useStartApplication();

  const apply = (v: CalcValue) => {
    if (session?.user.role === 'client') return start(v);
    intentStorage.set(v);
    navigate('/login');
  };

  return (
    <div className="w-full">
      <section className="relative overflow-hidden bg-black pt-12 pb-28 text-white sm:pt-20 lg:pb-64">
        <div className="pointer-events-none absolute -top-40 -right-40 size-[520px] rounded-full bg-alfa-red/25 blur-[120px]" aria-hidden />
        <div className="relative z-10 mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="max-w-3xl space-y-6">
            <span className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/10 px-3.5 py-1.5 text-xs font-semibold text-neutral-200 backdrop-blur-md">
              <Sparkles className="size-4 text-alfa-red" /> Цифровой кредитный кабинет для малого и микробизнеса
            </span>
            <h1 className="text-[34px] leading-[1.05] font-black min-[400px]:text-4xl sm:text-6xl">
              Деньги для бизнеса — <span className="text-alfa-red">понятно</span> на каждом шаге
            </h1>
            <p className="max-w-2xl text-base leading-relaxed text-neutral-300 sm:text-lg">
              Подберите финансирование под задачу, подайте заявку за пару минут и следите за ней в реальном времени: что происходит, сколько ждать и что делать дальше.
            </p>
            <div className="flex flex-wrap gap-3">
              <Button size="lg" asChild><a href="#calculator">Рассчитать платёж <ArrowRight /></a></Button>
              <Button size="lg" variant="outline" className="border-white/20 bg-transparent text-white hover:bg-white/10" onClick={() => navigate(session ? '/app/financing' : '/login')}>
                Помогите выбрать
              </Button>
            </div>
          </div>
        </div>
      </section>

      <div className="relative z-20 -mt-20 w-full rounded-t-[40px] bg-background shadow-[0_-16px_48px_rgba(0,0,0,0.2)] sm:-mt-28 sm:rounded-t-[60px]">
        <div className="relative z-30 mx-auto max-w-7xl px-4 pt-6 sm:px-6 lg:-translate-y-1/2 lg:px-8 lg:pt-0">
          <div className="grid grid-cols-1 gap-3 min-[360px]:grid-cols-2 sm:gap-4 lg:grid-cols-4">
            {HIGHLIGHTS.map((h) => (
              <div key={h.title} className={`flex min-w-0 flex-col rounded-3xl bg-card p-4 shadow-xl sm:p-6 ${h.accent ? 'border-2 border-primary' : 'border'}`}>
                <span className="grid size-11 place-items-center rounded-2xl bg-primary/10 text-primary"><h.icon className="size-5" /></span>
                <p className="mt-3 text-xl font-black tracking-tight font-[family-name:var(--font-heading)] sm:mt-4 sm:text-3xl">{h.value}</p>
                <p className="mt-1 text-sm font-bold">{h.title}</p>
                <p className="mt-3 text-xs leading-relaxed text-muted-foreground">{h.text}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-16 space-y-24 pb-20 lg:-mt-10">
          <section id="calculator" className="mx-auto max-w-7xl scroll-mt-6 px-4 sm:px-6 lg:px-8">
            <div className="mb-8 max-w-2xl">
              <p className="text-xs font-bold uppercase tracking-wider text-primary">Калькулятор</p>
              <h2 className="mt-2 text-3xl font-black sm:text-4xl">Сколько будет платёж</h2>
            </div>
            {products ? <Calculator products={products} onApply={apply} pending={isPending} dark /> : <Skeleton className="h-[440px] rounded-3xl" />}
          </section>

          <section id="products" className="mx-auto max-w-7xl scroll-mt-6 px-4 sm:px-6 lg:px-8">
            <div className="mb-8 max-w-2xl">
              <p className="text-xs font-bold uppercase tracking-wider text-primary">Кредитные программы</p>
              <h2 className="mt-2 text-3xl font-black sm:text-4xl">Под разные задачи бизнеса</h2>
            </div>
            <div className="grid gap-5 md:grid-cols-2">
              {(products ?? []).map((p) => (
                <article key={p.code} className="flex min-w-0 flex-col rounded-3xl border bg-card p-5 transition-shadow hover:shadow-lg sm:p-7">
                  <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
                    <div>
                      {p.badge && <Badge className="mb-2">{p.badge}</Badge>}
                      <h3 className="text-2xl font-bold">{p.title}</h3>
                    </div>
                    <div className="sm:text-right">
                      <p className="text-xs text-muted-foreground">ставка</p>
                      <p className="text-2xl font-black text-primary tnum">от {p.rateFrom}%</p>
                    </div>
                  </div>
                  <p className="mt-3 text-sm text-muted-foreground">{p.tagline}</p>
                  <div className="mt-5 grid grid-cols-2 gap-3 rounded-2xl bg-surface p-4 text-sm">
                    <div><p className="text-xs text-muted-foreground">Сумма</p><p className="font-semibold tnum">до {formatMoneyShort(p.maxAmount)}</p></div>
                    <div><p className="text-xs text-muted-foreground">Срок</p><p className="font-semibold">до {p.maxTermMonths} мес.</p></div>
                  </div>
                  <ul className="mt-5 space-y-2 text-sm">
                    {p.features.map((f) => <li key={f} className="flex gap-2"><BadgeCheck className="mt-0.5 size-4 shrink-0 text-st-success" />{f}</li>)}
                  </ul>
                  <p className="mt-5 text-xs text-muted-foreground"><b className="text-foreground">Подходит для:</b> {p.recommendedFor}</p>
                  <Button variant="dark" className="mt-6 self-start" onClick={() => apply({ productCode: p.code, amount: Math.max(p.minAmount, 3_000_000), termMonths: Math.min(12, p.maxTermMonths) })}>
                    Оформить <ArrowRight />
                  </Button>
                </article>
              ))}
            </div>
          </section>

          <section id="how" className="scroll-mt-6 border-y bg-surface px-4 py-20 sm:px-6 lg:px-8">
            <div className="mx-auto max-w-7xl">
              <div className="mx-auto mb-12 max-w-2xl text-center">
                <p className="text-xs font-bold uppercase tracking-wider text-primary">Простой процесс</p>
                <h2 className="mt-2 text-3xl font-black sm:text-4xl">Пять понятных этапов</h2>
                <p className="mt-3 text-sm text-muted-foreground">Внутри банка у заявки больше статусов, но вам видны только этапы, которые имеют значение, — и что нужно на каждом из них.</p>
              </div>
              <ol className="grid gap-4 md:grid-cols-5">
                {STEPS.map((s, i) => (
                  <li key={s.title} className="relative rounded-3xl border bg-card p-6">
                    <span className="absolute top-5 right-5 text-3xl font-black text-primary/15">0{i + 1}</span>
                    <span className="grid size-11 place-items-center rounded-2xl bg-foreground text-background"><s.icon className="size-5" /></span>
                    <h3 className="mt-4 text-lg font-bold">{s.title}</h3>
                    <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{s.text}</p>
                  </li>
                ))}
              </ol>
            </div>
          </section>

          <section className="mx-auto grid max-w-7xl gap-10 px-4 sm:px-6 lg:grid-cols-2 lg:px-8">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-primary">Для кого</p>
              <h2 className="mt-2 text-3xl font-black sm:text-4xl">Не нужно быть финансистом</h2>
              <p className="mt-3 text-muted-foreground">Заявку от имени компании может подать любой уполномоченный сотрудник. Интерфейс объясняет термины, показывает, откуда взялись данные, и подсказывает следующий шаг.</p>
              <div className="mt-6 flex flex-wrap gap-2">
                {AUDIENCE.map((a) => <span key={a} className="inline-flex items-center gap-1.5 rounded-full border bg-card px-3.5 py-2 text-sm"><UserRound className="size-4 text-muted-foreground" />{a}</span>)}
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              {[
                { icon: Landmark, t: 'Данные из реестров', d: 'ЕГРЮЛ, ЕГРИП и «Прозрачный бизнес» подставляются автоматически' },
                { icon: Users, t: 'Несколько компаний', d: 'Переключайтесь между компаниями в одном кабинете' },
                { icon: Sparkles, t: 'Помощник', d: 'Подбор продукта по описанию задачи своими словами' },
                { icon: ShieldCheck, t: 'Прозрачное решение', d: 'Объясняем, что повлияло, и что можно сделать' },
              ].map((x) => (
                <div key={x.t} className="rounded-3xl border bg-card p-5">
                  <x.icon className="size-5 text-primary" />
                  <p className="mt-3 font-semibold">{x.t}</p>
                  <p className="mt-1 text-sm text-muted-foreground">{x.d}</p>
                </div>
              ))}
            </div>
          </section>

          <section id="faq" className="mx-auto max-w-4xl scroll-mt-6 px-4 sm:px-6 lg:px-8">
            <div className="mb-8 text-center">
              <p className="text-xs font-bold uppercase tracking-wider text-primary">Вопросы и ответы</p>
              <h2 className="mt-2 text-3xl font-black sm:text-4xl">Частые вопросы</h2>
            </div>
            <Accordion type="single" collapsible defaultValue="0" className="space-y-3">
              {FAQ.map(([q, a], i) => (
                <AccordionItem key={q} value={String(i)}>
                  <AccordionTrigger>{q}</AccordionTrigger>
                  <AccordionContent>{a}</AccordionContent>
                </AccordionItem>
              ))}
            </Accordion>
          </section>
        </div>
      </div>
    </div>
  );
}
