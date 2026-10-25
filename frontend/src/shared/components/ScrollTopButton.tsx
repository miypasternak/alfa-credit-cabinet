import { useEffect, useState } from 'react';
import { ArrowUp } from 'lucide-react';
import { cn } from '@/shared/lib/utils';
import { scrollToTop } from '@/shared/lib/scroll';

/** Кнопка «Наверх»: появляется после прокрутки примерно на экран */
export function ScrollTopButton() {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const onScroll = () => setShown(window.scrollY > window.innerHeight * 0.8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  return (
    <button
      type="button"
      onClick={() => {
        scrollToTop();
        // фокус — в начало страницы, чтобы клавиатура и экранный диктор тоже вернулись наверх
        document.querySelector<HTMLElement>('header a, header button')?.focus({ preventScroll: true });
      }}
      aria-label="Наверх"
      title="Наверх"
      tabIndex={shown ? 0 : -1}
      aria-hidden={!shown}
      className={cn(
        'fixed right-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-40 grid size-12 cursor-pointer place-items-center rounded-full bg-alfa-dark text-white shadow-lg shadow-black/20 ring-1 ring-white/10 transition-all duration-200 sm:right-6 sm:bottom-6',
        'hover:bg-black focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-primary/60',
        shown ? 'translate-y-0 opacity-100' : 'pointer-events-none translate-y-3 opacity-0',
      )}
    >
      <ArrowUp className="size-5" />
    </button>
  );
}
