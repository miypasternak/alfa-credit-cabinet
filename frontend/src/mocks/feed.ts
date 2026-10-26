/**
 * Персональная лента. Ранжирование — прозрачная формула по профилю клиента:
 *   score = 3·ОКВЭД + 2·сегмент + 2·продукт (заявки/кредиты) + 1·регион + свежесть
 * События по заявкам и персональные подсказки всегда наверху.
 * У каждой карточки — объяснение «Почему вы это видите».
 */
import { forecastCash } from '@/shared/lib/cashflow';
import type { FeedItem, ProductCode } from '@/api/types';
import { STATUS_META } from '@/entities/application/statusMeta';
import { companyById, type Db } from './db';
import { NEWS } from './data/news';
import { findProduct } from './data/products';
import { avgInflow, trendPct } from './engine/scoring';

const SEGMENT_LABEL = { micro: 'микробизнеса', small: 'малого бизнеса', medium: 'среднего бизнеса' };
const daysAgoIso = (d: number) => new Date(Date.now() - d * 864e5 - 3 * 3600e3).toISOString();
const fmt = (n: number) => `${Math.round(n).toLocaleString('ru-RU')} ₽`;

const isHideable = (id: string) => !(id.startsWith('ev-') || id.startsWith('tip-pay-'));

export function buildFeed(db: Db, userId: string, companyId: string, hiddenOnly = false): FeedItem[] {
  const c = companyById(db, companyId);
  if (!c) return [];
  const hidden = new Set(db.feedHidden[userId] ?? []);
  const apps = db.applications.filter((a) => a.companyId === companyId);
  const loans = db.loans.filter((l) => l.companyId === companyId);
  const items: FeedItem[] = [];

  // 1. События по заявкам
  for (const a of apps) {
    const meta = STATUS_META[a.status];
    const recent = Date.now() - new Date(a.updatedAt).getTime() < 3 * 864e5;
    if (meta.needsClientAction && a.status !== 'DRAFT') {
      items.push({
        id: `ev-${a.id}-${a.status}`, kind: 'event', category: 'Заявка', score: 100, publishedAt: a.updatedAt,
        title: `Заявка №${a.number}: ${meta.label.toLowerCase()}`, body: meta.hint,
        reason: 'Ваша заявка ждёт действия', link: { label: meta.actionLabel ?? 'Открыть', to: `/app/applications/${a.id}` },
      });
    } else if (meta.isProcessing) {
      items.push({
        id: `ev-${a.id}-${a.status}`, kind: 'event', category: 'Заявка', score: 90, publishedAt: a.updatedAt,
        title: `Заявка №${a.number}: ${meta.label.toLowerCase()}`, body: meta.hint,
        reason: 'Статус вашей заявки', link: { label: 'Открыть заявку', to: `/app/applications/${a.id}` },
      });
    } else if (a.status === 'ISSUED' && recent) {
      items.push({
        id: `ev-${a.id}-issued`, kind: 'event', category: 'Заявка', score: 85, publishedAt: a.updatedAt,
        title: `Кредит по заявке №${a.number} выдан`, body: 'Деньги на расчётном счёте. График платежей — в разделе «Кредиты».',
        reason: 'Событие по вашему кредиту', link: { label: 'График платежей', to: `/app/loans/${a.loanId}` },
      });
    }
  }

  // 2. Персональные подсказки
  for (const l of loans) {
    if (l.outstanding <= 0) continue;
    items.push({
      id: `tip-pay-${l.id}`, kind: 'tip', category: 'Для вас', score: 80, publishedAt: new Date().toISOString(),
      title: `Ближайший платёж — ${new Date(l.nextPaymentDate).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })}`,
      body: `${fmt(l.nextPaymentAmount)} по договору ${l.contractNumber}. Спишем автоматически с расчётного счёта.`,
      reason: 'У вас действующий кредит', link: { label: 'Открыть кредит', to: `/app/loans/${l.id}` },
    });
  }
  const tr = trendPct(c.turnover);
  const hasLine = apps.some((a) => a.productCode === 'credit_line' && !STATUS_META[a.status].isFinal);
  if (tr > 5 && !hasLine && c.turnover.length >= 6) {
    items.push({
      id: `tip-line-${c.id}`, kind: 'tip', category: 'Для вас', score: 75, publishedAt: daysAgoIso(0),
      title: `Обороты выросли на ${tr.toFixed(0)}% — вам может подойти кредитная линия`,
      body: `Средние поступления — ${fmt(avgInflow(c.turnover))} в месяц. Линия даёт резерв на рост: берёте транши, когда нужно, проценты — только на использованное.`,
      reason: 'По оборотам вашего расчётного счёта', link: { label: 'Рассчитать', to: '/app/financing?product=credit_line' },
    });
  }
  const cash = c.turnover.length ? forecastCash(c.turnover, c.accountBalance) : null;
  if (cash && (cash.status === 'thin' || cash.status === 'gap')) {
    const gap = cash.status === 'gap';
    items.push({
      id: `tip-cash-${c.id}`, kind: 'tip', category: 'Для вас', score: gap ? 82 : 72, publishedAt: daysAgoIso(0),
      title: gap ? 'Возможен кассовый разрыв в ближайшие 3 месяца' : 'Запас денег на счёте меньше двух недель расходов',
      body: `По оборотам счёта остаток может опуститься до ${fmt(cash.worstBalance ?? 0)} при резерве ${fmt(cash.reserve)}. Овердрафт на ${fmt(cash.recommendedOverdraft)} закроет нехватку: деньги берутся автоматически, проценты — только за дни пользования.`,
      reason: 'Прогноз по оборотам вашего расчётного счёта',
      link: { label: 'Подобрать овердрафт', to: `/app/financing?product=overdraft&amount=${cash.recommendedOverdraft}` },
    });
  }
  if (c.transparent.taxArrears > 0) {
    items.push({
      id: `tip-tax-${c.id}`, kind: 'tip', category: 'Для вас', score: 78, publishedAt: daysAgoIso(1),
      title: 'По данным ФНС у компании есть задолженность по налогам',
      body: `${fmt(c.transparent.taxArrears)}. Её погашение улучшит оценку при следующей заявке на финансирование.`,
      reason: 'Данные сервиса «Прозрачный бизнес»',
    });
  }

  // 3. Новости по профилю
  const interestProducts = new Set<ProductCode>([...apps.filter((a) => !STATUS_META[a.status].isFinal || a.status === 'ISSUED').map((a) => a.productCode), ...loans.map((l) => l.productCode)]);
  const purposes = new Set(apps.map((a) => a.purpose).filter(Boolean));
  for (const n of NEWS) {
    const reasons: string[] = [];
    let s = 0;
    const okvedHit = n.okved?.some((p) => c.registry.okved.startsWith(p));
    if (n.okved && !okvedHit) continue; // отраслевые новости — только своей отрасли
    if (n.regions && !n.regions.includes(c.region)) continue;
    if (n.segments && !n.segments.includes(c.segment)) continue;
    if (okvedHit) { s += 3; reasons.push(`ваш ОКВЭД ${c.registry.okved} — ${n.okvedLabel}`); }
    if (n.segments) { s += 2; reasons.push(`для ${SEGMENT_LABEL[c.segment]}`); }
    if (n.regions) { s += 1; reasons.push(`регион: ${c.region}`); }
    const prod = n.products?.find((p) => interestProducts.has(p));
    if (prod) { s += 2.5; reasons.push(`вы интересовались продуктом «${findProduct(prod).title}»`); }
    else if (n.purposes?.some((p) => purposes.has(p))) { s += 1.5; reasons.push('связано с целью вашей заявки'); }
    if (!reasons.length) { s += 0.5; reasons.push('важно для всех предпринимателей'); }
    s += Math.max(0, 1 - n.daysAgo / 14);
    items.push({
      id: n.id, kind: 'news', category: n.category, title: n.title, body: n.body, publishedAt: daysAgoIso(n.daysAgo),
      score: +s.toFixed(2), reason: reasons.join(' · '), link: n.link,
    });
  }

  return items
    .map((i) => ({ ...i, hideable: isHideable(i.id) }))
    .filter((i) => hidden.has(i.id) === hiddenOnly)
    .sort((a, b) => b.score - a.score || +new Date(b.publishedAt) - +new Date(a.publishedAt));
}
