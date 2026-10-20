<<<<<<< Updated upstream
import { useState, useId } from 'react';
import {
  TrendingUp,
=======
import { useEffect, useId, useState } from 'react';
import {
>>>>>>> Stashed changes
  ShieldCheck,
  Zap,
  Sparkles,
  ArrowRight,
  CheckCircle2,
  FileText,
  Building2,
  X,
  Loader2,
  LogOut,
  Smartphone,
  LogIn,
  ChevronDown,
  ChevronUp,
  Percent,
  Clock,
  Coins,
} from 'lucide-react';
import {
  creditProducts,
  type CompanyInfo,
  type CreditProduct,
  type ProductType,
  type LoanApplication,
} from './data/mockData';
<<<<<<< Updated upstream
=======
import { calculateFinancials, clamp, fitToProduct, MIN_TERM_MONTHS } from './lib/finance';
>>>>>>> Stashed changes

export default function App() {
  // --- AUTHENTICATION STATE ---
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
  const [currentCompany, setCurrentCompany] = useState<CompanyInfo | null>(null);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState<boolean>(false);
  const [authStep, setAuthStep] = useState<'login' | 'otp'>('login');

  // Login form inputs
  const [loginPhone, setLoginPhone] = useState<string>('+7 (999) 123-45-67');
  const [loginPassword, setLoginPassword] = useState<string>('••••••••');
  const [companyNameInput, setCompanyNameInput] = useState<string>('ООО «ТехноПром Трейд»');
  const [companyInnInput, setCompanyInnInput] = useState<string>('7701984210');
  const [authOtp, setAuthOtp] = useState<string>('');

  // Pending intent for guest applications
  const [pendingLoanAction, setPendingLoanAction] = useState<{
    productId: ProductType;
    amount: number;
    term: number;
  } | null>(null);

  // --- DASHBOARD & CALCULATOR STATE ---
  const [activeTab, setActiveTab] = useState<'overview' | 'products' | 'how-it-works' | 'faq' | 'applications'>('overview');
  const [selectedProductId, setSelectedProductId] = useState<ProductType>('working_capital');
  const [loanAmount, setLoanAmount] = useState<number>(3500000);
  const [loanTerm, setLoanTerm] = useState<number>(12);

  // --- LOAN APPLICATION MODAL STATE ---
  const [isLoanModalOpen, setIsLoanModalOpen] = useState(false);
  const [modalStep, setModalStep] = useState<number>(1);
  const [underwritingProgress, setUnderwritingProgress] = useState<number>(0);
<<<<<<< Updated upstream
  const [isUnderwritingDone, setIsUnderwritingDone] = useState(false);
=======
>>>>>>> Stashed changes
  const [smsCode, setSmsCode] = useState('');
  const [isSigned, setIsSigned] = useState(false);

  // Applications list
  const [applications, setApplications] = useState<LoanApplication[]>([]);

  // FAQ Accordion State
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(0);

  const selectedProduct = creditProducts.find((p) => p.id === selectedProductId) || creditProducts[0];

<<<<<<< Updated upstream
  // Financial calculations
  const calculateFinancials = (amount: number, termMonths: number, rateYearly: number) => {
    const monthlyRate = rateYearly / 12 / 100;
    const monthly = Math.round((amount * monthlyRate) / (1 - Math.pow(1 + monthlyRate, -termMonths)));
    const total = monthly * termMonths;
    const overpayment = Math.max(0, total - amount);
    return { monthly, total, overpayment };
  };

=======
>>>>>>> Stashed changes
  const { monthly: monthlyPayment, total: totalPayment, overpayment } = calculateFinancials(
    loanAmount,
    loanTerm,
    selectedProduct.rateFrom
  );

<<<<<<< Updated upstream
  const executeWithAuth = (productId: ProductType, amount: number, term: number) => {
    if (isAuthenticated) {
      setSelectedProductId(productId);
      setLoanAmount(amount);
      setLoanTerm(term);
=======
  const isUnderwritingDone = underwritingProgress >= 100;

  // Выбор программы с приведением суммы и срока к её лимитам
  const selectProduct = (
    productId: ProductType,
    amount: number = loanAmount,
    term: number = loanTerm
  ) => {
    const product = creditProducts.find((p) => p.id === productId) ?? creditProducts[0];
    const fitted = fitToProduct(product, amount, term);
    setSelectedProductId(product.id);
    setLoanAmount(fitted.amount);
    setLoanTerm(fitted.term);
  };

  // Имитация ИИ-скоринга: таймер живёт, пока открыт шаг 3, и всегда очищается
  useEffect(() => {
    if (!isLoanModalOpen || modalStep !== 3 || isUnderwritingDone) return;
    const id = setInterval(() => {
      setUnderwritingProgress((prev) => Math.min(100, prev + 22));
    }, 320);
    return () => clearInterval(id);
  }, [isLoanModalOpen, modalStep, isUnderwritingDone]);

  // После подписания договора закрываем визард и показываем заявки
  useEffect(() => {
    if (!isSigned) return;
    const id = setTimeout(() => {
      setIsLoanModalOpen(false);
      setActiveTab('applications');
    }, 1800);
    return () => clearTimeout(id);
  }, [isSigned]);

  const executeWithAuth = (productId: ProductType, amount: number, term: number) => {
    if (isAuthenticated) {
      selectProduct(productId, amount, term);
>>>>>>> Stashed changes
      openLoanModal();
    } else {
      setPendingLoanAction({ productId, amount, term });
      setAuthStep('login');
      setIsAuthModalOpen(true);
    }
  };

  const openLoanModal = () => {
    setModalStep(1);
    setUnderwritingProgress(0);
<<<<<<< Updated upstream
    setIsUnderwritingDone(false);
=======
>>>>>>> Stashed changes
    setIsSigned(false);
    setSmsCode('');
    setIsLoanModalOpen(true);
  };

  const handleLoginSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!loginPhone.trim()) return;

    const compName = companyNameInput.trim() || 'ООО «Бизнес-Партнер»';
    const compInn = companyInnInput.trim() || '7701234567';

    const company: CompanyInfo = {
      name: compName,
      inn: compInn,
      ogrn: '12277' + Math.floor(10000000 + Math.random() * 90000000),
      accountNumber: '40702810' + Math.floor(100000000000 + Math.random() * 900000000000),
      balance: 4200000,
      monthlyTurnover: 14500000,
      creditPotential: 18500000,
      riskScore: 850,
      directorName: 'Руководитель организации',
    };

    setCurrentCompany(company);
    setAuthStep('otp');
  };

  const handleFinishLogin = () => {
    if (!currentCompany) return;
    setIsAuthenticated(true);
    setIsAuthModalOpen(false);
    setAuthStep('login');
    setAuthOtp('');

    if (pendingLoanAction) {
<<<<<<< Updated upstream
      setSelectedProductId(pendingLoanAction.productId);
      setLoanAmount(pendingLoanAction.amount);
      setLoanTerm(pendingLoanAction.term);
=======
      selectProduct(pendingLoanAction.productId, pendingLoanAction.amount, pendingLoanAction.term);
>>>>>>> Stashed changes
      setPendingLoanAction(null);
      setTimeout(() => openLoanModal(), 200);
    }
  };

  const handleLogout = () => {
    setIsAuthenticated(false);
    setCurrentCompany(null);
    setApplications([]);
    setActiveTab('overview');
  };

  const handleStartUnderwriting = () => {
<<<<<<< Updated upstream
    setModalStep(3);
    setUnderwritingProgress(15);

    const interval = setInterval(() => {
      setUnderwritingProgress((prev) => {
        if (prev >= 100) {
          clearInterval(interval);
          setIsUnderwritingDone(true);
          return 100;
        }
        return prev + 22;
      });
    }, 320);
=======
    setUnderwritingProgress(15);
    setModalStep(3);
>>>>>>> Stashed changes
  };

  const handleConfirmSignature = () => {
    if (smsCode.length < 4) return;
    setIsSigned(true);

    const newApp: LoanApplication = {
      id: `APP-${Math.floor(10000 + Math.random() * 90000)}`,
      productTitle: selectedProduct.title,
      amount: loanAmount,
      termMonths: loanTerm,
      rate: selectedProduct.rateFrom,
      status: 'approved',
      date: new Date().toLocaleDateString('ru-RU'),
      monthlyPayment: monthlyPayment,
    };

    setApplications((prev) => [newApp, ...prev]);
<<<<<<< Updated upstream

    setTimeout(() => {
      setIsLoanModalOpen(false);
      setActiveTab('applications');
    }, 1800);
  };

  return (
    <div className="min-h-screen bg-[#FFFFFF] text-[#0B0E14] font-sans antialiased flex flex-col selection:bg-[#EF3124] selection:text-white">
      {/* ========================================================= */}
      {/* 1. ХЕДЕР (ЧИСТЫЙ ЧЕРНЫЙ RGB(0, 0, 0))                     */}
      {/* ========================================================= */}
      {/* ========================================================= */}
      {/* 1. ХЕДЕР (ПРОКРУЧИВАЕТСЯ И ВСЕ КНОПКИ В ОДИН РЯД)        */}
      {/* ========================================================= */}
      <header className="bg-[rgb(0,0,0)] text-white border-none">
=======
  };

  return (
    <div className="min-h-screen bg-white text-alfa-dark font-sans antialiased flex flex-col selection:bg-alfa-red selection:text-white">
      {/* ========================================================= */}
      {/* 1. ХЕДЕР (ПРОКРУЧИВАЕТСЯ И ВСЕ КНОПКИ В ОДИН РЯД)        */}
      {/* ========================================================= */}
      <header className="bg-black text-white border-none">
>>>>>>> Stashed changes
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between h-20 py-3 gap-4">
            {/* Логотип */}
            <div className="flex items-center gap-3 shrink-0">
<<<<<<< Updated upstream
              <div className="w-10 h-10 bg-[#EF3124] rounded-xl flex items-center justify-center text-white font-black text-2xl tracking-tighter shadow-md shadow-red-900/50">
=======
              <div className="w-10 h-10 bg-alfa-red rounded-xl flex items-center justify-center text-white font-black text-2xl tracking-tighter shadow-md shadow-red-900/50">
>>>>>>> Stashed changes
                А
              </div>
              <div>
                <div className="text-lg font-bold tracking-tight text-white leading-tight">
                  Альфа-Банк
                </div>
                <div className="text-[11px] text-neutral-400 font-medium tracking-wide uppercase">
                  Малый и микробизнес
                </div>
              </div>
            </div>

            {/* Кнопки навигации — теперь в одном ряду */}
            <nav className="hidden md:flex items-center space-x-1 lg:space-x-2 text-sm font-medium">
              <button
                onClick={() => setActiveTab('overview')}
                className={`min-h-[40px] px-4 py-2 rounded-full text-xs sm:text-sm transition-all cursor-pointer whitespace-nowrap ${activeTab === 'overview'
                    ? 'bg-white text-black font-bold shadow-md'
<<<<<<< Updated upstream
                    : 'text-neutral-300 hover:text-white hover:bg-[#1C1E22]'
=======
                    : 'text-neutral-300 hover:text-white hover:bg-alfa-surface'
>>>>>>> Stashed changes
                  }`}
              >
                Обзор и расчёт
              </button>

              <button
                onClick={() => setActiveTab('products')}
                className={`min-h-[40px] px-4 py-2 rounded-full text-xs sm:text-sm transition-all cursor-pointer whitespace-nowrap ${activeTab === 'products'
                    ? 'bg-white text-black font-bold shadow-md'
<<<<<<< Updated upstream
                    : 'text-neutral-300 hover:text-white hover:bg-[#1C1E22]'
=======
                    : 'text-neutral-300 hover:text-white hover:bg-alfa-surface'
>>>>>>> Stashed changes
                  }`}
              >
                Кредитные программы
              </button>

              <button
                onClick={() => setActiveTab('how-it-works')}
                className={`min-h-[40px] px-4 py-2 rounded-full text-xs sm:text-sm transition-all cursor-pointer whitespace-nowrap ${activeTab === 'how-it-works'
                    ? 'bg-white text-black font-bold shadow-md'
<<<<<<< Updated upstream
                    : 'text-neutral-300 hover:text-white hover:bg-[#1C1E22]'
=======
                    : 'text-neutral-300 hover:text-white hover:bg-alfa-surface'
>>>>>>> Stashed changes
                  }`}
              >
                Как это работает
              </button>

              <button
                onClick={() => setActiveTab('faq')}
                className={`min-h-[40px] px-4 py-2 rounded-full text-xs sm:text-sm transition-all cursor-pointer whitespace-nowrap ${activeTab === 'faq'
                    ? 'bg-white text-black font-bold shadow-md'
<<<<<<< Updated upstream
                    : 'text-neutral-300 hover:text-white hover:bg-[#1C1E22]'
=======
                    : 'text-neutral-300 hover:text-white hover:bg-alfa-surface'
>>>>>>> Stashed changes
                  }`}
              >
                Частые вопросы
              </button>

              {isAuthenticated && (
                <button
                  onClick={() => setActiveTab('applications')}
                  className={`min-h-[40px] px-4 py-2 rounded-full text-xs sm:text-sm transition-all cursor-pointer whitespace-nowrap flex items-center gap-2 ${activeTab === 'applications'
                      ? 'bg-white text-black font-bold shadow-md'
<<<<<<< Updated upstream
                      : 'text-neutral-300 hover:text-white hover:bg-[#1C1E22]'
                    }`}
                >
                  <span>Мои заявки</span>
                  <span className="w-5 h-5 bg-[#EF3124] text-white text-[11px] rounded-full flex items-center justify-center font-bold">
=======
                      : 'text-neutral-300 hover:text-white hover:bg-alfa-surface'
                    }`}
                >
                  <span>Мои заявки</span>
                  <span className="w-5 h-5 bg-alfa-red text-white text-[11px] rounded-full flex items-center justify-center font-bold">
>>>>>>> Stashed changes
                    {applications.length}
                  </span>
                </button>
              )}
            </nav>

            {/* Правая часть: Действия / Войти */}
            <div className="flex items-center gap-3 shrink-0">
              {isAuthenticated && currentCompany ? (
                <>
<<<<<<< Updated upstream
                  <div className="hidden xl:flex items-center gap-2 px-3.5 py-1.5 bg-[#1C1E22] rounded-full border border-white/10 text-white text-xs">
=======
                  <div className="hidden xl:flex items-center gap-2 px-3.5 py-1.5 bg-alfa-surface rounded-full border border-white/10 text-white text-xs">
>>>>>>> Stashed changes
                    <Building2 className="w-3.5 h-3.5 text-neutral-400" />
                    <span className="font-semibold">{currentCompany.name}</span>
                  </div>

                  <button
                    onClick={() => executeWithAuth('working_capital', loanAmount, loanTerm)}
<<<<<<< Updated upstream
                    className="min-h-[44px] bg-[#EF3124] hover:bg-[#D3261A] text-white text-xs sm:text-sm font-semibold px-5 py-2.5 rounded-full transition-all shadow-md shadow-red-600/30 flex items-center gap-2 cursor-pointer active:scale-95"
=======
                    className="min-h-[44px] bg-alfa-red hover:bg-alfa-red-dark text-white text-xs sm:text-sm font-semibold px-5 py-2.5 rounded-full transition-all shadow-md shadow-red-600/30 flex items-center gap-2 cursor-pointer active:scale-95"
>>>>>>> Stashed changes
                  >
                    <Zap className="w-4 h-4" />
                    <span>Оформить онлайн</span>
                  </button>

                  <button
                    onClick={handleLogout}
                    title="Выйти из кабинета"
<<<<<<< Updated upstream
                    className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full text-neutral-400 hover:text-white hover:bg-[#1C1E22] transition-colors cursor-pointer"
=======
                    className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full text-neutral-400 hover:text-white hover:bg-alfa-surface transition-colors cursor-pointer"
>>>>>>> Stashed changes
                  >
                    <LogOut className="w-4 h-4" />
                  </button>
                </>
              ) : (
                <button
                  onClick={() => {
                    setAuthStep('login');
                    setIsAuthModalOpen(true);
                  }}
<<<<<<< Updated upstream
                  className="min-h-[44px] bg-white hover:bg-neutral-100 text-[#0B0E14] text-xs sm:text-sm font-bold px-6 py-2.5 rounded-full transition-all flex items-center gap-2 cursor-pointer shadow-sm active:scale-95"
                >
                  <LogIn className="w-4 h-4 text-[#EF3124]" />
=======
                  className="min-h-[44px] bg-white hover:bg-neutral-100 text-alfa-dark text-xs sm:text-sm font-bold px-6 py-2.5 rounded-full transition-all flex items-center gap-2 cursor-pointer shadow-sm active:scale-95"
                >
                  <LogIn className="w-4 h-4 text-alfa-red" />
>>>>>>> Stashed changes
                  <span>Войти в кабинет</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 w-full">
        {/* ========================================================= */}
        {/* TAB 1: OVERVIEW & LANDING HERO                            */}
        {/* ========================================================= */}
        {activeTab === 'overview' && (
          <div className="w-full">
            {/* 1. HERO-БЛОК (ЧИСТЫЙ ЧЕРНЫЙ RGB(0, 0, 0)) */}
<<<<<<< Updated upstream
            <section className="w-full bg-[rgb(0,0,0)] text-white pt-12 sm:pt-20 pb-64 sm:pb-80 lg:pb-96 px-4 sm:px-6 lg:px-8 relative overflow-hidden">
              <div className="max-w-7xl mx-auto relative z-10">
                <div className="max-w-3xl space-y-6 text-left">
                  <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/10 backdrop-blur-md text-xs font-semibold text-neutral-200 border border-white/10">
                    <Sparkles className="w-4 h-4 text-[#EF3124]" />
=======
            <section className="w-full bg-black text-white pt-12 sm:pt-20 pb-64 sm:pb-80 lg:pb-96 px-4 sm:px-6 lg:px-8 relative overflow-hidden">
              <div className="max-w-7xl mx-auto relative z-10">
                <div className="max-w-3xl space-y-6 text-left">
                  <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/10 backdrop-blur-md text-xs font-semibold text-neutral-200 border border-white/10">
                    <Sparkles className="w-4 h-4 text-alfa-red" />
>>>>>>> Stashed changes
                    <span>Экспресс-финансирование малого бизнеса до 50 000 000 ₽</span>
                  </div>

                  <h1 className="text-4xl sm:text-6xl font-black tracking-tight leading-[1.08] text-white">
                    Кредиты для бизнеса <br />
<<<<<<< Updated upstream
                    <span className="text-[#EF3124]">от 12.8%</span> годовых
=======
                    <span className="text-alfa-red">от 12.8%</span> годовых
>>>>>>> Stashed changes
                  </h1>

                  <p className="text-neutral-300 text-base sm:text-lg font-normal leading-relaxed max-w-2xl">
                    Деньги на любые цели: пополнение оборота, оптовая закупка товара или закрытие кассового разрыва. Решение ИИ за 3 минуты без залога и визита в банк.
                  </p>
                </div>
              </div>
            </section>

            {/* 2. НАКЛАДЫВАЮЩИЙСЯ ЗАКРУГЛЕННЫЙ БЕЛЫЙ ЭЛЕМЕНТ ВО ВСЮ ШИРИНУ */}
<<<<<<< Updated upstream
            <div className="relative -mt-20 sm:-mt-28 z-20 w-full bg-[#FFFFFF] rounded-t-[40px] sm:rounded-t-[60px] shadow-[0_-16px_48px_rgba(0,0,0,0.2)]">
=======
            <div className="relative -mt-20 sm:-mt-28 z-20 w-full bg-white rounded-t-[40px] sm:rounded-t-[60px] shadow-[0_-16px_48px_rgba(0,0,0,0.2)]">
>>>>>>> Stashed changes
              {/* КАРТОЧКИ НА СОЕДИНЕНИИ ЧЕРНОГО И БЕЛОГО */}
              <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 -translate-y-1/2 relative z-30">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  {/* 3 minutes */}
<<<<<<< Updated upstream
                  <div className="bg-white rounded-3xl p-6 sm:p-7 shadow-xl border-2 border-[#EF3124] relative overflow-hidden flex flex-col justify-between">
                    <div className="absolute top-4 right-4 bg-red-100 text-[#EF3124] text-[10px] font-extrabold px-2.5 py-1 rounded-full uppercase tracking-wider">
                      Рекорд скорости
                    </div>
                    <div className="space-y-3">
                      <div className="w-12 h-12 rounded-2xl bg-red-50 text-[#EF3124] flex items-center justify-center">
                        <Clock className="w-6 h-6" />
                      </div>
                      <div>
                        <div className="text-3xl sm:text-4xl font-black text-[#0B0E14] tracking-tight">
=======
                  <div className="bg-white rounded-3xl p-6 sm:p-7 shadow-xl border-2 border-alfa-red relative overflow-hidden flex flex-col justify-between">
                    <div className="absolute top-4 right-4 bg-red-100 text-alfa-red text-[10px] font-extrabold px-2.5 py-1 rounded-full uppercase tracking-wider">
                      Рекорд скорости
                    </div>
                    <div className="space-y-3">
                      <div className="w-12 h-12 rounded-2xl bg-red-50 text-alfa-red flex items-center justify-center">
                        <Clock className="w-6 h-6" />
                      </div>
                      <div>
                        <div className="text-3xl sm:text-4xl font-black text-alfa-dark tracking-tight">
>>>>>>> Stashed changes
                          3 минуты
                        </div>
                        <div className="text-sm font-bold text-neutral-800 mt-1">Решение ИИ-скоринга</div>
                      </div>
                    </div>
                    <p className="text-xs text-neutral-600 leading-relaxed mt-4">
                      Автоматическая оценка оборотов без предоставления бизнес-планов и кипы справок.
                    </p>
                  </div>

                  {/* up to 50M */}
                  <div className="bg-white rounded-3xl p-6 sm:p-7 shadow-xl border border-neutral-200/80 flex flex-col justify-between">
                    <div className="space-y-3">
                      <div className="w-12 h-12 rounded-2xl bg-neutral-100 text-neutral-800 flex items-center justify-center">
<<<<<<< Updated upstream
                        <Coins className="w-6 h-6 text-[#EF3124]" />
                      </div>
                      <div>
                        <div className="text-3xl sm:text-4xl font-black text-[#0B0E14] tracking-tight">
=======
                        <Coins className="w-6 h-6 text-alfa-red" />
                      </div>
                      <div>
                        <div className="text-3xl sm:text-4xl font-black text-alfa-dark tracking-tight">
>>>>>>> Stashed changes
                          до 50 млн ₽
                        </div>
                        <div className="text-sm font-bold text-neutral-800 mt-1">Кредитный лимит</div>
                      </div>
                    </div>
                    <p className="text-xs text-neutral-600 leading-relaxed mt-4">
                      До 10 млн ₽ полностью без залога и поручителей. До 50 млн ₽ под оборот бизнеса.
                    </p>
                  </div>

                  {/* 12.8% */}
                  <div className="bg-white rounded-3xl p-6 sm:p-7 shadow-xl border border-neutral-200/80 flex flex-col justify-between">
                    <div className="space-y-3">
                      <div className="w-12 h-12 rounded-2xl bg-neutral-100 text-neutral-800 flex items-center justify-center">
                        <Percent className="w-6 h-6 text-emerald-600" />
                      </div>
                      <div>
<<<<<<< Updated upstream
                        <div className="text-3xl sm:text-4xl font-black text-[#0B0E14] tracking-tight">
=======
                        <div className="text-3xl sm:text-4xl font-black text-alfa-dark tracking-tight">
>>>>>>> Stashed changes
                          от 12.8%
                        </div>
                        <div className="text-sm font-bold text-neutral-800 mt-1">Фиксированная ставка</div>
                      </div>
                    </div>
                    <p className="text-xs text-neutral-600 leading-relaxed mt-4">
                      Ставка прозрачно фиксируется в договоре на весь срок кредитования без скрытых надбавок.
                    </p>
                  </div>

                  {/* 0 ₽ fees */}
                  <div className="bg-white rounded-3xl p-6 sm:p-7 shadow-xl border border-neutral-200/80 flex flex-col justify-between">
                    <div className="space-y-3">
                      <div className="w-12 h-12 rounded-2xl bg-neutral-100 text-neutral-800 flex items-center justify-center">
                        <ShieldCheck className="w-6 h-6 text-neutral-800" />
                      </div>
                      <div>
<<<<<<< Updated upstream
                        <div className="text-3xl sm:text-4xl font-black text-[#0B0E14] tracking-tight">
=======
                        <div className="text-3xl sm:text-4xl font-black text-alfa-dark tracking-tight">
>>>>>>> Stashed changes
                          0 ₽
                        </div>
                        <div className="text-sm font-bold text-neutral-800 mt-1">За выдачу и открытие</div>
                      </div>
                    </div>
                    <p className="text-xs text-neutral-600 leading-relaxed mt-4">
                      Без комиссий за открытие лимита и досрочное погашение в любой день.
                    </p>
                  </div>
                </div>
              </div>

              {/* 3. КОНТЕНТ ВНУТРИ БЕЛОГО ЭЛЕМЕНТА */}
              <div className="-mt-8 sm:-mt-12 pb-16">
                {/* КАЛЬКУЛЯТОР */}
                <section id="calculator-section" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
                  <CalculatorCard
                    selectedProductId={selectedProductId}
<<<<<<< Updated upstream
                    setSelectedProductId={setSelectedProductId}
=======
                    setSelectedProductId={selectProduct}
>>>>>>> Stashed changes
                    loanAmount={loanAmount}
                    setLoanAmount={setLoanAmount}
                    loanTerm={loanTerm}
                    setLoanTerm={setLoanTerm}
                    selectedProduct={selectedProduct}
                    monthlyPayment={monthlyPayment}
                    totalPayment={totalPayment}
                    overpayment={overpayment}
                    onApply={() => executeWithAuth(selectedProductId, loanAmount, loanTerm)}
                  />
                </section>

                {/* 4. БЛОК «КАК ЭТО РАБОТАЕТ» */}
                <section className="border-t border-neutral-100 py-20 px-4 sm:px-6 lg:px-8 mt-12">
                  <div className="max-w-7xl mx-auto space-y-12">
                    <div className="text-center max-w-2xl mx-auto space-y-3">
<<<<<<< Updated upstream
                      <span className="text-xs font-bold text-[#EF3124] uppercase tracking-wider">
                        Простой процесс
                      </span>
                      <h2 className="text-3xl sm:text-4xl font-black text-[#0B0E14]">
=======
                      <span className="text-xs font-bold text-alfa-red uppercase tracking-wider">
                        Простой процесс
                      </span>
                      <h2 className="text-3xl sm:text-4xl font-black text-alfa-dark">
>>>>>>> Stashed changes
                        От заявки до зачисления — 3 шага
                      </h2>
                      <p className="text-sm text-neutral-600">
                        Мы исключили бумажную волокиту и очереди в отделениях. Весь путь проходит в цифровом кабинете.
                      </p>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
                      <div className="p-8 rounded-3xl bg-neutral-50 border border-neutral-200/90 relative space-y-4">
<<<<<<< Updated upstream
                        <span className="text-4xl font-black text-[#EF3124]/20 absolute top-6 right-6">
=======
                        <span className="text-4xl font-black text-alfa-red/20 absolute top-6 right-6">
>>>>>>> Stashed changes
                          01
                        </span>
                        <div className="w-12 h-12 rounded-2xl bg-white text-neutral-900 border border-neutral-200 flex items-center justify-center font-bold text-lg">
                          1
                        </div>
                        <h3 className="text-xl font-bold text-neutral-900">Введите ИНН организации</h3>
                        <p className="text-xs sm:text-sm text-neutral-600 leading-relaxed">
                          Укажите желаемую сумму и реквизиты. Система автоматически подгрузит открытые данные из ФНС и бухгалтерской отчётности.
                        </p>
                      </div>

                      <div className="p-8 rounded-3xl bg-neutral-50 border border-neutral-200/90 relative space-y-4">
<<<<<<< Updated upstream
                        <span className="text-4xl font-black text-[#EF3124]/20 absolute top-6 right-6">
=======
                        <span className="text-4xl font-black text-alfa-red/20 absolute top-6 right-6">
>>>>>>> Stashed changes
                          02
                        </span>
                        <div className="w-12 h-12 rounded-2xl bg-white text-neutral-900 border border-neutral-200 flex items-center justify-center font-bold text-lg">
                          2
                        </div>
                        <h3 className="text-xl font-bold text-neutral-900">ИИ анализирует за 180 секунд</h3>
                        <p className="text-xs sm:text-sm text-neutral-600 leading-relaxed">
                          Алгоритм рассчитывает кредитный потенциал на основе реальных денежных потоков и формирует индивидуальную ставку от 12.8%.
                        </p>
                      </div>

                      <div className="p-8 rounded-3xl bg-neutral-50 border border-neutral-200/90 relative space-y-4">
<<<<<<< Updated upstream
                        <span className="text-4xl font-black text-[#EF3124]/20 absolute top-6 right-6">
=======
                        <span className="text-4xl font-black text-alfa-red/20 absolute top-6 right-6">
>>>>>>> Stashed changes
                          03
                        </span>
                        <div className="w-12 h-12 rounded-2xl bg-white text-neutral-900 border border-neutral-200 flex items-center justify-center font-bold text-lg">
                          3
                        </div>
                        <h3 className="text-xl font-bold text-neutral-900">Подписание СМС и выдача</h3>
                        <p className="text-xs sm:text-sm text-neutral-600 leading-relaxed">
                          Подпишите договор простой электронной подписью (КЭП через СМС). Деньги сразу зачисляются на ваш расчётный счёт.
                        </p>
                      </div>
                    </div>
                  </div>
                </section>

                {/* 5. FAQ АККОРДЕОН */}
                <section className="border-t border-neutral-100 py-20 px-4 sm:px-6 lg:px-8">
                  <div className="max-w-4xl mx-auto space-y-8">
                    <div className="text-center space-y-2">
<<<<<<< Updated upstream
                      <span className="text-xs font-bold text-[#EF3124] uppercase tracking-wider">
                        Вопросы и ответы
                      </span>
                      <h2 className="text-3xl sm:text-4xl font-black text-[#0B0E14]">
=======
                      <span className="text-xs font-bold text-alfa-red uppercase tracking-wider">
                        Вопросы и ответы
                      </span>
                      <h2 className="text-3xl sm:text-4xl font-black text-alfa-dark">
>>>>>>> Stashed changes
                        Часто задаваемые вопросы
                      </h2>
                    </div>

                    <div className="space-y-3">
                      {[
                        {
                          q: 'Какие документы нужны для подачи заявки?',
                          a: 'Для сумм до 10 000 000 ₽ не требуется бумажных документов. Достаточно указать ИНН компании и предоставить доступ к выписке по расчётному счёту за последние 6 месяцев (или выгрузке из 1С). Подписание договора происходит кодом из СМС.',
                        },
                        {
                          q: 'Обязателен ли залог или поручительство?',
                          a: 'Нет. Большинство наших кредитных программ для микробизнеса (Овердрафт и Оборотный кредит) являются беззалоговыми (бланковыми). Залог может потребоваться только при инвестиционном кредитовании на сумму свыше 30–50 млн ₽.',
                        },
                        {
                          q: 'Как быстро деньги поступят на счёт после одобрения?',
                          a: 'После СМС-подписания электронного договора деньги зачисляются на ваш расчётный счёт в Альфа-Банке в течение 3–5 минут в режиме 24/7.',
                        },
                        {
                          q: 'Можно ли погасить кредит досрочно без штрафов?',
                          a: 'Да. Полное или частичное досрочное погашение доступно в любой день через интернет-банк без комиссий, штрафов и предварительных письменных заявлений. Проценты пересчитываются за фактический срок пользования.',
                        },
                        {
                          q: 'Как работает ИИ-ассистент кредитования?',
                          a: 'ИИ-ассистент анализирует сезонность вашей выручки, кассовые разрывы и регулярность поступлений от контрагентов, рекомендуя оптимальный продукт (чтобы не переплачивать за проценты при простое средств).',
                        },
                      ].map((item, index) => (
                        <div
                          key={index}
                          className="border border-neutral-200 rounded-2xl overflow-hidden transition-colors"
                        >
                          <button
                            onClick={() => setOpenFaqIndex(openFaqIndex === index ? null : index)}
                            className="w-full p-5 text-left font-bold text-sm sm:text-base text-neutral-900 flex items-center justify-between gap-4 hover:bg-neutral-50 cursor-pointer"
                          >
                            <span>{item.q}</span>
                            {openFaqIndex === index ? (
<<<<<<< Updated upstream
                              <ChevronUp className="w-5 h-5 text-[#EF3124] flex-shrink-0" />
=======
                              <ChevronUp className="w-5 h-5 text-alfa-red flex-shrink-0" />
>>>>>>> Stashed changes
                            ) : (
                              <ChevronDown className="w-5 h-5 text-neutral-400 flex-shrink-0" />
                            )}
                          </button>
                          {openFaqIndex === index && (
                            <div className="px-5 pb-5 text-xs sm:text-sm text-neutral-600 leading-relaxed border-t border-neutral-100 pt-3">
                              {item.a}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                </section>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: CREDIT PRODUCTS CATALOG */}
        {activeTab === 'products' && (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 space-y-8">
            <div>
<<<<<<< Updated upstream
              <h2 className="text-3xl font-black text-[#0B0E14]">Кредитные программы Альфа-Банка</h2>
=======
              <h2 className="text-3xl font-black text-alfa-dark">Кредитные программы Альфа-Банка</h2>
>>>>>>> Stashed changes
              <p className="text-sm text-neutral-500 mt-1">
                Выберите подходящее целевое финансирование с фиксированной ставкой от 12.8% годовых
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {creditProducts.map((product) => (
                <div
                  key={product.id}
                  className="bg-white rounded-3xl p-7 border border-neutral-200/90 shadow-sm hover:shadow-md transition-shadow flex flex-col justify-between"
                >
                  <div className="space-y-5">
                    <div className="flex items-start justify-between gap-4">
                      <div>
                        {product.badge && (
<<<<<<< Updated upstream
                          <span className="inline-block bg-red-50 text-[#EF3124] text-[11px] font-bold px-2.5 py-1 rounded-full mb-2">
                            {product.badge}
                          </span>
                        )}
                        <h3 className="text-2xl font-bold text-[#0B0E14]">{product.title}</h3>
                      </div>
                      <div className="text-right">
                        <span className="text-xs text-neutral-400">Ставка от</span>
                        <div className="text-2xl font-black text-[#EF3124]">{product.rateFrom}%</div>
=======
                          <span className="inline-block bg-red-50 text-alfa-red text-[11px] font-bold px-2.5 py-1 rounded-full mb-2">
                            {product.badge}
                          </span>
                        )}
                        <h3 className="text-2xl font-bold text-alfa-dark">{product.title}</h3>
                      </div>
                      <div className="text-right">
                        <span className="text-xs text-neutral-400">Ставка от</span>
                        <div className="text-2xl font-black text-alfa-red">{product.rateFrom}%</div>
>>>>>>> Stashed changes
                      </div>
                    </div>

                    <p className="text-xs sm:text-sm text-neutral-600 leading-relaxed">{product.tagline}</p>

                    <div className="py-4 border-y border-neutral-100 grid grid-cols-2 gap-4">
                      <div>
                        <div className="text-xs text-neutral-400">Максимальная сумма</div>
                        <div className="text-lg font-black text-neutral-900">
                          до {(product.maxAmount / 1000000).toFixed(0)} млн ₽
                        </div>
                      </div>
                      <div>
                        <div className="text-xs text-neutral-400">Срок кредитования</div>
                        <div className="text-lg font-black text-neutral-900">до {product.maxTermMonths} мес.</div>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <div className="text-xs font-semibold text-neutral-800 uppercase tracking-wider">
                        Преимущества продукта:
                      </div>
                      <ul className="space-y-2">
                        {product.features.map((feat: string, i: number) => (
                          <li key={i} className="text-xs text-neutral-700 flex items-center gap-2">
                            <CheckCircle2 className="w-4 h-4 text-emerald-500 flex-shrink-0" />
                            <span>{feat}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div className="p-3.5 bg-neutral-50 rounded-2xl text-xs text-neutral-700 border border-neutral-100">
                      <strong className="text-neutral-900">Оптимально для: </strong>
                      {product.recommendedFor}
                    </div>
                  </div>

                  <div className="pt-6 mt-4 flex items-center gap-3">
                    <button
                      onClick={() => executeWithAuth(product.id, loanAmount, loanTerm)}
<<<<<<< Updated upstream
                      className="min-h-[44px] flex-1 bg-[#EF3124] hover:bg-[#D3261A] text-white text-xs sm:text-sm font-semibold py-3 px-4 rounded-xl transition-all text-center cursor-pointer shadow-sm shadow-red-200"
=======
                      className="min-h-[44px] flex-1 bg-alfa-red hover:bg-alfa-red-dark text-white text-xs sm:text-sm font-semibold py-3 px-4 rounded-xl transition-all text-center cursor-pointer shadow-sm shadow-red-200"
>>>>>>> Stashed changes
                    >
                      Оформить онлайн
                    </button>
                    <button
                      onClick={() => {
<<<<<<< Updated upstream
                        setSelectedProductId(product.id);
=======
                        selectProduct(product.id);
>>>>>>> Stashed changes
                        setActiveTab('overview');
                        setTimeout(() => {
                          const el = document.getElementById('calculator-section');
                          if (el) el.scrollIntoView({ behavior: 'smooth' });
                        }, 100);
                      }}
                      className="min-h-[44px] bg-neutral-100 hover:bg-neutral-200 text-neutral-800 text-xs sm:text-sm font-semibold py-3 px-5 rounded-xl transition-all cursor-pointer"
                    >
                      Рассчитать
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* TAB 3: HOW IT WORKS */}
        {activeTab === 'how-it-works' && (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 space-y-10">
            <div className="max-w-2xl space-y-2">
<<<<<<< Updated upstream
              <span className="text-xs font-bold text-[#EF3124] uppercase tracking-wider">Регламент</span>
              <h2 className="text-3xl font-black text-[#0B0E14]">Как получить кредит для бизнеса</h2>
=======
              <span className="text-xs font-bold text-alfa-red uppercase tracking-wider">Регламент</span>
              <h2 className="text-3xl font-black text-alfa-dark">Как получить кредит для бизнеса</h2>
>>>>>>> Stashed changes
              <p className="text-sm text-neutral-600">
                Пошаговый процесс от первого клика до перечисления средств на расчётный счёт компании.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
              <div className="bg-white p-8 rounded-3xl border border-neutral-200 space-y-4">
<<<<<<< Updated upstream
                <div className="w-12 h-12 rounded-2xl bg-red-50 text-[#EF3124] flex items-center justify-center font-bold text-xl">
=======
                <div className="w-12 h-12 rounded-2xl bg-red-50 text-alfa-red flex items-center justify-center font-bold text-xl">
>>>>>>> Stashed changes
                  1
                </div>
                <h3 className="text-xl font-bold text-neutral-900">Выбор параметров и ИНН</h3>
                <p className="text-xs sm:text-sm text-neutral-600 leading-relaxed">
                  В калькуляторе укажите необходимую сумму и срок. Авторизуйтесь по номеру телефона или введите ИНН — наши шлюзы автоматически соберут информацию из баз ФНС.
                </p>
              </div>

              <div className="bg-white p-8 rounded-3xl border border-neutral-200 space-y-4">
<<<<<<< Updated upstream
                <div className="w-12 h-12 rounded-2xl bg-red-50 text-[#EF3124] flex items-center justify-center font-bold text-xl">
=======
                <div className="w-12 h-12 rounded-2xl bg-red-50 text-alfa-red flex items-center justify-center font-bold text-xl">
>>>>>>> Stashed changes
                  2
                </div>
                <h3 className="text-xl font-bold text-neutral-900">ИИ-Андеррайтинг за 3 минуты</h3>
                <p className="text-xs sm:text-sm text-neutral-600 leading-relaxed">
                  Нейросетевая скоринг-модель анализирует выписку, кредитную историю и надёжность ваших контрагентов. Одобрение формируется автоматически без звонков кредитных инспекторов.
                </p>
              </div>

              <div className="bg-white p-8 rounded-3xl border border-neutral-200 space-y-4">
<<<<<<< Updated upstream
                <div className="w-12 h-12 rounded-2xl bg-red-50 text-[#EF3124] flex items-center justify-center font-bold text-xl">
=======
                <div className="w-12 h-12 rounded-2xl bg-red-50 text-alfa-red flex items-center justify-center font-bold text-xl">
>>>>>>> Stashed changes
                  3
                </div>
                <h3 className="text-xl font-bold text-neutral-900">Зачисление транша на счёт</h3>
                <p className="text-xs sm:text-sm text-neutral-600 leading-relaxed">
                  Подтвердите договор 4-значным СМС-кодом (электронная цифровая подпись). Деньги зачисляются на счёт в Альфа-Банке сразу после подписания.
                </p>
              </div>
            </div>
          </div>
        )}

        {/* TAB 4: FAQ PAGE */}
        {activeTab === 'faq' && (
          <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-12 space-y-6">
            <div>
<<<<<<< Updated upstream
              <h2 className="text-3xl font-black text-[#0B0E14]">Вопросы и ответы</h2>
=======
              <h2 className="text-3xl font-black text-alfa-dark">Вопросы и ответы</h2>
>>>>>>> Stashed changes
              <p className="text-sm text-neutral-500 mt-1">
                Подробная информация о требованиях, ставках, графике платежей и досрочном закрытии
              </p>
            </div>

            <div className="space-y-3">
              {[
                {
                  q: 'Кто может получить кредит для бизнеса в Альфа-Банке?',
                  a: 'Индивидуальные предприниматели и юридические лица (ООО), зарегистрированные не менее 6 месяцев назад, с регулярным оборотом по счетам от 300 000 ₽ в месяц.',
                },
                {
                  q: 'Нужно ли открывать расчётный счёт в Альфа-Банке?',
                  a: 'Да, кредитные средства зачисляются на расчётный счёт в Альфа-Банке. Если у вас ещё нет счёта, он открывается бесплатно онлайн за 1 минуту в процессе подачи заявки.',
                },
                {
                  q: 'Из чего складывается процентная ставка?',
                  a: 'Ставка от 12.8% годовых фиксируется индивидуально скоринг-моделью в зависимости от чистоты кредитной истории, устойчивости финансовых потоков и выбранной программы финансирования.',
                },
                {
                  q: 'Есть ли скрытые страховки или комиссии за обслуживание?',
                  a: 'Нет. Альфа-Банк не навязывает дополнительные платные страховки. Вы платите только фиксированную ставку по договору за фактически использованные дни.',
                },
              ].map((item, idx) => (
                <div key={idx} className="bg-white border border-neutral-200 rounded-2xl p-5 space-y-2">
                  <h3 className="font-bold text-neutral-900 text-sm sm:text-base">{item.q}</h3>
                  <p className="text-xs sm:text-sm text-neutral-600 leading-relaxed">{item.a}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* TAB 5: APPLICATIONS TRACKER (AUTHENTICATED ONLY) */}
        {activeTab === 'applications' && (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 space-y-6">
            <div className="flex items-center justify-between">
              <div>
<<<<<<< Updated upstream
                <h2 className="text-3xl font-black text-[#0B0E14]">Ваши кредитные заявки</h2>
=======
                <h2 className="text-3xl font-black text-alfa-dark">Ваши кредитные заявки</h2>
>>>>>>> Stashed changes
                <p className="text-sm text-neutral-500 mt-1">
                  Мониторинг действующих договоров, графики платежей и КЭП-документы
                </p>
              </div>
              <button
                onClick={() => executeWithAuth('working_capital', loanAmount, loanTerm)}
<<<<<<< Updated upstream
                className="min-h-[44px] bg-[#EF3124] hover:bg-[#D3261A] text-white text-xs sm:text-sm font-semibold px-5 py-2.5 rounded-xl transition-all flex items-center gap-2 cursor-pointer shadow-sm shadow-red-200"
=======
                className="min-h-[44px] bg-alfa-red hover:bg-alfa-red-dark text-white text-xs sm:text-sm font-semibold px-5 py-2.5 rounded-xl transition-all flex items-center gap-2 cursor-pointer shadow-sm shadow-red-200"
>>>>>>> Stashed changes
              >
                <Zap className="w-4 h-4" />
                Новая заявка
              </button>
            </div>

            {applications.length === 0 ? (
              <div className="bg-white rounded-3xl p-12 text-center border border-neutral-200 space-y-4">
                <div className="w-16 h-16 bg-neutral-100 rounded-full flex items-center justify-center mx-auto text-neutral-400">
                  <FileText className="w-8 h-8" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-neutral-800">Пока нет поданных заявок</h3>
                  <p className="text-xs text-neutral-500 max-w-sm mx-auto mt-1">
                    Воспользуйтесь калькулятором на главной странице, чтобы оформить заявку за 3 минуты.
                  </p>
                </div>
                <button
                  onClick={() => setActiveTab('overview')}
<<<<<<< Updated upstream
                  className="bg-[#EF3124] hover:bg-[#D3261A] text-white text-xs font-semibold px-6 py-3 rounded-xl transition-all cursor-pointer shadow-sm shadow-red-200"
=======
                  className="bg-alfa-red hover:bg-alfa-red-dark text-white text-xs font-semibold px-6 py-3 rounded-xl transition-all cursor-pointer shadow-sm shadow-red-200"
>>>>>>> Stashed changes
                >
                  Перейти к калькулятору
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                {applications.map((app) => (
                  <div
                    key={app.id}
                    className="bg-white rounded-2xl p-6 border border-neutral-200 shadow-sm flex flex-col md:flex-row items-start md:items-center justify-between gap-6"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-3">
                        <span className="text-xs font-mono text-neutral-400 font-semibold">{app.id}</span>
                        <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                          Одобрено • Деньги на счёте
                        </span>
                        <span className="text-xs text-neutral-400">{app.date}</span>
                      </div>
<<<<<<< Updated upstream
                      <h3 className="text-lg font-bold text-[#0B0E14]">{app.productTitle}</h3>
=======
                      <h3 className="text-lg font-bold text-alfa-dark">{app.productTitle}</h3>
>>>>>>> Stashed changes
                      <div className="text-xs text-neutral-500">
                        Срок: {app.termMonths} мес. • Ставка: {app.rate}% годовых
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-6 md:gap-10">
                      <div>
                        <div className="text-xs text-neutral-400">Сумма кредита</div>
<<<<<<< Updated upstream
                        <div className="text-xl font-extrabold text-[#0B0E14]">
=======
                        <div className="text-xl font-extrabold text-alfa-dark">
>>>>>>> Stashed changes
                          {app.amount.toLocaleString('ru-RU')} ₽
                        </div>
                      </div>

                      <div>
                        <div className="text-xs text-neutral-400">Платёж в месяц</div>
                        <div className="text-lg font-bold text-neutral-700">
                          ~{app.monthlyPayment.toLocaleString('ru-RU')} ₽
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </main>

      {/* ========================================================= */}
      {/* 2. СКРУГЛЕННЫЙ ФУТЕР БЕЗ ХЛЕБНЫХ КРОШЕК                   */}
      {/* ========================================================= */}
<<<<<<< Updated upstream
      <footer className="relative z-20 w-full bg-[rgb(18,18,19)] rounded-t-[40px] sm:rounded-t-[60px] text-white pt-12 sm:pt-16 pb-12">
=======
      <footer className="relative z-20 w-full bg-alfa-panel rounded-t-[40px] sm:rounded-t-[60px] text-white pt-12 sm:pt-16 pb-12">
>>>>>>> Stashed changes
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
          {/* 4 Колонки футера */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8 sm:gap-10">
            <div className="space-y-4">
              <div className="text-[11px] font-bold text-neutral-400 uppercase tracking-wider">
                СВЯЗЬ С БАНКОМ
              </div>
              <div className="text-xl sm:text-2xl font-black text-white tracking-tight">
                8 800 100 77 33
              </div>
              <p className="text-xs text-neutral-400 leading-relaxed">
                Бесплатные звонки для бизнеса по всей России. Круглосуточная линия поддержки клиентов.
              </p>
              <div className="pt-1">
<<<<<<< Updated upstream
                <span className="text-xs text-[#EF3124] hover:underline cursor-pointer font-semibold">
=======
                <span className="text-xs text-alfa-red hover:underline cursor-pointer font-semibold">
>>>>>>> Stashed changes
                  Написать в онлайн-чат
                </span>
              </div>
            </div>

            <div className="space-y-3">
              <div className="text-[11px] font-bold text-neutral-400 uppercase tracking-wider">
                СЕРВИСЫ
              </div>
              <ul className="space-y-2.5 text-xs sm:text-sm text-neutral-300">
                <li className="hover:text-white transition-colors cursor-pointer">Расчётный счёт для бизнеса</li>
                <li className="hover:text-white transition-colors cursor-pointer">Овердрафт «Экспресс»</li>
                <li className="hover:text-white transition-colors cursor-pointer">Оборотный кредит онлайн</li>
                <li className="hover:text-white transition-colors cursor-pointer">Кредитная линия</li>
                <li className="hover:text-white transition-colors cursor-pointer">Торговый эквайринг</li>
              </ul>
            </div>

            <div className="space-y-3">
              <div className="text-[11px] font-bold text-neutral-400 uppercase tracking-wider">
                БАНК
              </div>
              <ul className="space-y-2.5 text-xs sm:text-sm text-neutral-300">
                <li className="hover:text-white transition-colors cursor-pointer">О банке</li>
                <li className="hover:text-white transition-colors cursor-pointer">Отделения и банкоматы</li>
                <li className="hover:text-white transition-colors cursor-pointer">Реквизиты АО «АЛЬФА-БАНК»</li>
                <li className="hover:text-white transition-colors cursor-pointer">Пресс-центр</li>
                <li className="hover:text-white transition-colors cursor-pointer">Устойчивое развитие</li>
              </ul>
            </div>

            <div className="space-y-3">
              <div className="text-[11px] font-bold text-neutral-400 uppercase tracking-wider">
                ПОДДЕРЖКА
              </div>
              <ul className="space-y-2.5 text-xs sm:text-sm text-neutral-300">
                <li className="hover:text-white transition-colors cursor-pointer">Тарифы и условия</li>
                <li className="hover:text-white transition-colors cursor-pointer">Безопасность платежей</li>
                <li className="hover:text-white transition-colors cursor-pointer">Электронный документооборот</li>
                <li className="hover:text-white transition-colors cursor-pointer">Раскрытие информации</li>
                <li className="hover:text-white transition-colors cursor-pointer">Политика конфиденциальности</li>
              </ul>
            </div>
          </div>

          {/* Копирайт и лицензия */}
          <div className="border-t border-white/10 pt-8 flex flex-col md:flex-row items-center justify-between gap-4 text-[11px] text-neutral-400">
            <div>
              © 2001–2026 АО «АЛЬФА-БАНК». Генеральная лицензия Банка России № 1326 от 16 января 2015 г.
            </div>
            <div className="flex gap-4">
              <span>Участник государственной системы страхования вкладов</span>
            </div>
          </div>
        </div>
      </footer>

      {/* ========================================================= */}
      {/* МОДАЛЬНОЕ ОКНО АВТОРИЗАЦИИ (LOGIN MODAL)                  */}
      {/* ========================================================= */}
      {isAuthModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fade-in">
          <div className="bg-white w-full max-w-md rounded-3xl shadow-2xl overflow-hidden border border-neutral-200 relative">
<<<<<<< Updated upstream
            <div className="p-6 bg-[rgb(18,18,19)] text-white flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 bg-[#EF3124] rounded-lg flex items-center justify-center font-bold text-base">
=======
            <div className="p-6 bg-alfa-panel text-white flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 bg-alfa-red rounded-lg flex items-center justify-center font-bold text-base">
>>>>>>> Stashed changes
                  А
                </div>
                <div>
                  <h3 className="text-base font-bold">Вход в Альфа-Бизнес</h3>
                  <p className="text-[11px] text-neutral-400">
                    {pendingLoanAction
                      ? 'Для продолжения заявки подтвердите организацию'
                      : 'Личный кабинет для бизнеса'}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setIsAuthModalOpen(false)}
                className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-neutral-300 hover:text-white transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              {authStep === 'login' ? (
                <form onSubmit={handleLoginSubmit} className="space-y-4">
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-neutral-700">Телефон или логин</label>
                    <input
                      type="text"
                      required
                      value={loginPhone}
                      onChange={(e) => setLoginPhone(e.target.value)}
                      placeholder="+7 (999) 000-00-00"
<<<<<<< Updated upstream
                      className="w-full bg-neutral-50 border border-neutral-300 focus:border-[#EF3124] focus:bg-white rounded-xl px-4 py-2.5 text-sm outline-none transition-all"
=======
                      className="w-full bg-neutral-50 border border-neutral-300 focus:border-alfa-red focus:bg-white rounded-xl px-4 py-2.5 text-sm outline-none transition-all"
>>>>>>> Stashed changes
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-neutral-700">Пароль</label>
                    <input
                      type="password"
                      required
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      placeholder="••••••••"
<<<<<<< Updated upstream
                      className="w-full bg-neutral-50 border border-neutral-300 focus:border-[#EF3124] focus:bg-white rounded-xl px-4 py-2.5 text-sm outline-none transition-all"
=======
                      className="w-full bg-neutral-50 border border-neutral-300 focus:border-alfa-red focus:bg-white rounded-xl px-4 py-2.5 text-sm outline-none transition-all"
>>>>>>> Stashed changes
                    />
                  </div>

                  <div className="pt-2 border-t border-neutral-100 space-y-3">
                    <div className="text-[11px] font-semibold text-neutral-500 uppercase tracking-wider">
                      Организация
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs text-neutral-600">Название компании или ИП</label>
                      <input
                        type="text"
                        value={companyNameInput}
                        onChange={(e) => setCompanyNameInput(e.target.value)}
                        placeholder="Например, ООО «ТехноПром»"
<<<<<<< Updated upstream
                        className="w-full bg-neutral-50 border border-neutral-300 focus:border-[#EF3124] focus:bg-white rounded-xl px-4 py-2 text-xs outline-none transition-all"
=======
                        className="w-full bg-neutral-50 border border-neutral-300 focus:border-alfa-red focus:bg-white rounded-xl px-4 py-2 text-xs outline-none transition-all"
>>>>>>> Stashed changes
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs text-neutral-600">ИНН</label>
                      <input
                        type="text"
                        value={companyInnInput}
                        maxLength={12}
                        onChange={(e) => setCompanyInnInput(e.target.value)}
                        placeholder="7701234567"
<<<<<<< Updated upstream
                        className="w-full bg-neutral-50 border border-neutral-300 focus:border-[#EF3124] focus:bg-white rounded-xl px-4 py-2 text-xs outline-none transition-all font-mono"
=======
                        className="w-full bg-neutral-50 border border-neutral-300 focus:border-alfa-red focus:bg-white rounded-xl px-4 py-2 text-xs outline-none transition-all font-mono"
>>>>>>> Stashed changes
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
<<<<<<< Updated upstream
                    className="w-full min-h-[46px] bg-[#EF3124] hover:bg-[#D3261A] text-white font-semibold py-3 rounded-xl text-sm transition-all cursor-pointer shadow-sm shadow-red-200 mt-2 flex items-center justify-center gap-2"
=======
                    className="w-full min-h-[46px] bg-alfa-red hover:bg-alfa-red-dark text-white font-semibold py-3 rounded-xl text-sm transition-all cursor-pointer shadow-sm shadow-red-200 mt-2 flex items-center justify-center gap-2"
>>>>>>> Stashed changes
                  >
                    <span>Войти</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </form>
              ) : (
                <div className="space-y-5">
                  <div className="p-4 bg-red-50 rounded-2xl border border-red-100 flex items-start gap-3">
<<<<<<< Updated upstream
                    <Smartphone className="w-5 h-5 text-[#EF3124] flex-shrink-0 mt-0.5" />
=======
                    <Smartphone className="w-5 h-5 text-alfa-red flex-shrink-0 mt-0.5" />
>>>>>>> Stashed changes
                    <div className="text-xs text-neutral-700">
                      Вход для <strong>{currentCompany?.name}</strong>. СМС-код отправлен на номер руководителя.
                    </div>
                  </div>

                  <div className="space-y-2">
                    <label className="text-xs font-semibold text-neutral-700 block text-center">
                      Введите СМС-код (для теста введите 1234):
                    </label>
                    <input
                      type="text"
                      maxLength={4}
                      value={authOtp}
                      onChange={(e) => setAuthOtp(e.target.value)}
                      placeholder="1234"
                      autoFocus
<<<<<<< Updated upstream
                      className="w-full text-center font-mono text-2xl tracking-widest bg-neutral-50 border border-neutral-300 focus:border-[#EF3124] focus:bg-white rounded-xl py-3 outline-none"
=======
                      className="w-full text-center font-mono text-2xl tracking-widest bg-neutral-50 border border-neutral-300 focus:border-alfa-red focus:bg-white rounded-xl py-3 outline-none"
>>>>>>> Stashed changes
                    />
                  </div>

                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setAuthStep('login')}
                      className="w-1/3 min-h-[44px] bg-neutral-100 hover:bg-neutral-200 text-neutral-700 text-xs font-semibold py-3 rounded-xl transition-all cursor-pointer"
                    >
                      Назад
                    </button>
                    <button
                      type="button"
                      onClick={handleFinishLogin}
                      disabled={authOtp.length < 4}
<<<<<<< Updated upstream
                      className="w-2/3 min-h-[44px] bg-[#EF3124] hover:bg-[#D3261A] disabled:opacity-40 text-white text-xs sm:text-sm font-semibold py-3 rounded-xl transition-all cursor-pointer shadow-sm shadow-red-200"
=======
                      className="w-2/3 min-h-[44px] bg-alfa-red hover:bg-alfa-red-dark disabled:opacity-40 text-white text-xs sm:text-sm font-semibold py-3 rounded-xl transition-all cursor-pointer shadow-sm shadow-red-200"
>>>>>>> Stashed changes
                    >
                      Подтвердить
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* 4-ШАГОВЫЙ ВИЗАРД ОФОРМЛЕНИЯ КРЕДИТА                      */}
      {/* ========================================================= */}
      {isLoanModalOpen && currentCompany && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="bg-white w-full max-w-2xl rounded-3xl shadow-2xl overflow-hidden border border-neutral-100 relative">
<<<<<<< Updated upstream
            <div className="p-6 bg-[rgb(18,18,19)] text-white flex items-center justify-between">
              <div>
                <div className="text-xs text-[#EF3124] font-bold uppercase tracking-wider">
=======
            <div className="p-6 bg-alfa-panel text-white flex items-center justify-between">
              <div>
                <div className="text-xs text-alfa-red font-bold uppercase tracking-wider">
>>>>>>> Stashed changes
                  Экспресс-оформление онлайн
                </div>
                <h3 className="text-lg font-bold mt-0.5">{selectedProduct.title}</h3>
              </div>
              <button
                onClick={() => setIsLoanModalOpen(false)}
                className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-neutral-300 hover:text-white transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-4 border-b border-neutral-200 bg-neutral-50 text-[11px] font-semibold text-neutral-500">
<<<<<<< Updated upstream
              <div className={`p-3 text-center border-r border-neutral-200 ${modalStep === 1 ? 'bg-red-50 text-[#EF3124] font-bold' : ''}`}>
                1. Параметры
              </div>
              <div className={`p-3 text-center border-r border-neutral-200 ${modalStep === 2 ? 'bg-red-50 text-[#EF3124] font-bold' : ''}`}>
                2. Данные компании
              </div>
              <div className={`p-3 text-center border-r border-neutral-200 ${modalStep === 3 ? 'bg-red-50 text-[#EF3124] font-bold' : ''}`}>
=======
              <div className={`p-3 text-center border-r border-neutral-200 ${modalStep === 1 ? 'bg-red-50 text-alfa-red font-bold' : ''}`}>
                1. Параметры
              </div>
              <div className={`p-3 text-center border-r border-neutral-200 ${modalStep === 2 ? 'bg-red-50 text-alfa-red font-bold' : ''}`}>
                2. Данные компании
              </div>
              <div className={`p-3 text-center border-r border-neutral-200 ${modalStep === 3 ? 'bg-red-50 text-alfa-red font-bold' : ''}`}>
>>>>>>> Stashed changes
                3. ИИ-Андеррайтинг
              </div>
              <div className={`p-3 text-center ${modalStep === 4 ? 'bg-emerald-50 text-emerald-700 font-bold' : ''}`}>
                4. Выдача
              </div>
            </div>

            <div className="p-6 sm:p-8 space-y-6">
              {modalStep === 1 && (
                <div className="space-y-6">
                  <div>
                    <div className="flex justify-between items-center mb-1">
                      <span className="text-xs font-semibold text-neutral-600">Сумма финансирования</span>
<<<<<<< Updated upstream
                      <span className="text-lg font-bold text-[#EF3124]">{loanAmount.toLocaleString('ru-RU')} ₽</span>
=======
                      <span className="text-lg font-bold text-alfa-red">{loanAmount.toLocaleString('ru-RU')} ₽</span>
>>>>>>> Stashed changes
                    </div>
                    <input
                      type="range"
                      min={selectedProduct.minAmount}
                      max={selectedProduct.maxAmount}
                      step={100000}
                      value={loanAmount}
                      onChange={(e) => setLoanAmount(Number(e.target.value))}
<<<<<<< Updated upstream
                      className="w-full accent-[#EF3124] cursor-pointer"
=======
                      className="w-full accent-alfa-red cursor-pointer"
>>>>>>> Stashed changes
                    />
                  </div>

                  <div>
                    <div className="flex justify-between items-center mb-1">
                      <span className="text-xs font-semibold text-neutral-600">Срок кредитования</span>
<<<<<<< Updated upstream
                      <span className="text-lg font-bold text-[#0B0E14]">{loanTerm} мес.</span>
                    </div>
                    <input
                      type="range"
                      min={3}
=======
                      <span className="text-lg font-bold text-alfa-dark">{loanTerm} мес.</span>
                    </div>
                    <input
                      type="range"
                      min={MIN_TERM_MONTHS}
>>>>>>> Stashed changes
                      max={selectedProduct.maxTermMonths}
                      step={1}
                      value={loanTerm}
                      onChange={(e) => setLoanTerm(Number(e.target.value))}
<<<<<<< Updated upstream
                      className="w-full accent-[#EF3124] cursor-pointer"
=======
                      className="w-full accent-alfa-red cursor-pointer"
>>>>>>> Stashed changes
                    />
                  </div>

                  <div className="p-4 bg-neutral-50 rounded-2xl border border-neutral-200 space-y-2 text-xs">
                    <div className="flex justify-between text-neutral-600">
                      <span>Ставка по договору:</span>
                      <span className="font-bold text-neutral-900">{selectedProduct.rateFrom}%</span>
                    </div>
                    <div className="flex justify-between text-neutral-600">
                      <span>Ориентировочный платёж:</span>
                      <span className="font-bold text-neutral-900">{monthlyPayment.toLocaleString('ru-RU')} ₽/мес</span>
                    </div>
                    <div className="flex justify-between text-neutral-600">
                      <span>Переплата за весь срок:</span>
                      <span className="font-bold text-neutral-900">{overpayment.toLocaleString('ru-RU')} ₽</span>
                    </div>
                  </div>

                  <button
                    onClick={() => setModalStep(2)}
<<<<<<< Updated upstream
                    className="w-full min-h-[46px] bg-[#EF3124] hover:bg-[#D3261A] text-white font-semibold py-3.5 rounded-xl transition-all cursor-pointer shadow-sm shadow-red-200"
=======
                    className="w-full min-h-[46px] bg-alfa-red hover:bg-alfa-red-dark text-white font-semibold py-3.5 rounded-xl transition-all cursor-pointer shadow-sm shadow-red-200"
>>>>>>> Stashed changes
                  >
                    Продолжить с данными компании
                  </button>
                </div>
              )}

              {modalStep === 2 && (
                <div className="space-y-4">
                  <div className="text-xs text-neutral-500">
                    Данные автоматически проверены по государственным реестрам:
                  </div>

                  <div className="grid grid-cols-2 gap-3 text-xs bg-neutral-50 p-4 rounded-2xl border border-neutral-200">
                    <div>
                      <span className="text-neutral-400">Организация:</span>
                      <div className="font-bold text-neutral-900">{currentCompany.name}</div>
                    </div>
                    <div>
                      <span className="text-neutral-400">ИНН:</span>
                      <div className="font-bold text-neutral-900">{currentCompany.inn}</div>
                    </div>
                    <div>
                      <span className="text-neutral-400">Оборот в месяц:</span>
                      <div className="font-bold text-emerald-700">
                        {currentCompany.monthlyTurnover.toLocaleString('ru-RU')} ₽
                      </div>
                    </div>
                    <div>
                      <span className="text-neutral-400">Счёт зачисления:</span>
                      <div className="font-mono text-neutral-800">{currentCompany.accountNumber}</div>
                    </div>
                  </div>

                  <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-2xl text-xs text-emerald-800 flex items-center gap-3">
                    <CheckCircle2 className="w-5 h-5 text-emerald-600 flex-shrink-0" />
                    <span>Финансовая устойчивость подтверждена. Бумажные справки не требуются.</span>
                  </div>

                  <div className="flex gap-3 pt-2">
                    <button
                      onClick={() => setModalStep(1)}
                      className="w-1/3 min-h-[44px] bg-neutral-100 hover:bg-neutral-200 text-neutral-700 font-semibold py-3 rounded-xl transition-all cursor-pointer text-xs"
                    >
                      Назад
                    </button>
                    <button
                      onClick={handleStartUnderwriting}
<<<<<<< Updated upstream
                      className="w-2/3 min-h-[44px] bg-[#EF3124] hover:bg-[#D3261A] text-white font-semibold py-3 rounded-xl transition-all cursor-pointer text-xs shadow-sm shadow-red-200 flex items-center justify-center gap-2"
=======
                      className="w-2/3 min-h-[44px] bg-alfa-red hover:bg-alfa-red-dark text-white font-semibold py-3 rounded-xl transition-all cursor-pointer text-xs shadow-sm shadow-red-200 flex items-center justify-center gap-2"
>>>>>>> Stashed changes
                    >
                      <Sparkles className="w-4 h-4" />
                      <span>Запустить ИИ-скоринг</span>
                    </button>
                  </div>
                </div>
              )}

              {modalStep === 3 && (
                <div className="py-6 space-y-6 text-center">
                  {!isUnderwritingDone ? (
                    <>
<<<<<<< Updated upstream
                      <div className="w-16 h-16 bg-red-50 text-[#EF3124] rounded-full mx-auto flex items-center justify-center animate-pulse">
=======
                      <div className="w-16 h-16 bg-red-50 text-alfa-red rounded-full mx-auto flex items-center justify-center animate-pulse">
>>>>>>> Stashed changes
                        <Loader2 className="w-8 h-8 animate-spin" />
                      </div>
                      <div className="space-y-1">
                        <h4 className="text-lg font-bold text-neutral-900">ИИ анализирует параметры сделки</h4>
                        <p className="text-xs text-neutral-500">
                          Запросы в БКИ, проверка реестров и расчёт одобренного лимита...
                        </p>
                      </div>

                      <div className="max-w-md mx-auto space-y-2">
                        <div className="w-full bg-neutral-100 h-2.5 rounded-full overflow-hidden">
                          <div
<<<<<<< Updated upstream
                            className="bg-[#EF3124] h-full transition-all duration-300"
=======
                            className="bg-alfa-red h-full transition-all duration-300"
>>>>>>> Stashed changes
                            style={{ width: `${underwritingProgress}%` }}
                          />
                        </div>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="w-16 h-16 bg-emerald-100 text-emerald-600 rounded-full mx-auto flex items-center justify-center">
                        <CheckCircle2 className="w-10 h-10" />
                      </div>
                      <div className="space-y-1">
                        <h4 className="text-xl font-bold text-neutral-900">Кредит одобрен!</h4>
                        <p className="text-xs text-neutral-500">
                          Ставка: {selectedProduct.rateFrom}% годовых • Средства готовы к перечислению
                        </p>
                      </div>
                      <button
                        onClick={() => setModalStep(4)}
<<<<<<< Updated upstream
                        className="bg-[#EF3124] hover:bg-[#D3261A] text-white font-semibold py-3 px-8 rounded-xl transition-all cursor-pointer text-sm shadow-sm shadow-red-200"
=======
                        className="bg-alfa-red hover:bg-alfa-red-dark text-white font-semibold py-3 px-8 rounded-xl transition-all cursor-pointer text-sm shadow-sm shadow-red-200"
>>>>>>> Stashed changes
                      >
                        Перейти к СМС-подписанию
                      </button>
                    </>
                  )}
                </div>
              )}

              {modalStep === 4 && (
                <div className="space-y-6">
                  {!isSigned ? (
                    <>
                      <div className="bg-neutral-50 p-4 rounded-2xl border border-neutral-200 space-y-2 text-xs">
                        <div className="flex justify-between">
                          <span className="text-neutral-500">Сумма кредита:</span>
<<<<<<< Updated upstream
                          <span className="font-bold text-[#0B0E14] text-sm">
=======
                          <span className="font-bold text-alfa-dark text-sm">
>>>>>>> Stashed changes
                            {loanAmount.toLocaleString('ru-RU')} ₽
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-neutral-500">Зачисление:</span>
                          <span className="font-bold text-emerald-700">На р/с {currentCompany.accountNumber}</span>
                        </div>
                      </div>

                      <div className="space-y-3">
                        <label className="block text-xs font-semibold text-neutral-700">
                          Код из СМС для подписания договора (КЭП):
                        </label>
                        <div className="flex gap-3">
                          <input
                            type="text"
                            maxLength={4}
                            value={smsCode}
                            onChange={(e) => setSmsCode(e.target.value)}
                            placeholder="1234"
<<<<<<< Updated upstream
                            className="w-40 text-center font-mono text-lg tracking-widest bg-neutral-100 border border-neutral-300 focus:border-[#EF3124] focus:bg-white rounded-xl py-2.5 outline-none"
=======
                            className="w-40 text-center font-mono text-lg tracking-widest bg-neutral-100 border border-neutral-300 focus:border-alfa-red focus:bg-white rounded-xl py-2.5 outline-none"
>>>>>>> Stashed changes
                          />
                          <button
                            onClick={handleConfirmSignature}
                            disabled={smsCode.length < 4}
<<<<<<< Updated upstream
                            className="flex-1 bg-[#EF3124] hover:bg-[#D3261A] disabled:opacity-40 text-white font-semibold rounded-xl text-xs sm:text-sm transition-all cursor-pointer shadow-sm shadow-red-200"
=======
                            className="flex-1 bg-alfa-red hover:bg-alfa-red-dark disabled:opacity-40 text-white font-semibold rounded-xl text-xs sm:text-sm transition-all cursor-pointer shadow-sm shadow-red-200"
>>>>>>> Stashed changes
                          >
                            Подписать и получить деньги
                          </button>
                        </div>
                      </div>
                    </>
                  ) : (
                    <div className="py-6 text-center space-y-3">
                      <div className="w-14 h-14 bg-emerald-100 text-emerald-600 rounded-full mx-auto flex items-center justify-center">
                        <CheckCircle2 className="w-8 h-8" />
                      </div>
                      <h4 className="text-xl font-extrabold text-neutral-900">Договор подписан!</h4>
                      <p className="text-xs text-neutral-500 max-w-sm mx-auto">
                        Деньги в размере {loanAmount.toLocaleString('ru-RU')} ₽ зачислены на ваш расчётный счёт.
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// =========================================================================
// КАЛЬКУЛЯТОР КРЕДИТА
// =========================================================================
interface CalculatorCardProps {
  selectedProductId: ProductType;
  setSelectedProductId: (id: ProductType) => void;
  loanAmount: number;
  setLoanAmount: (amount: number) => void;
  loanTerm: number;
  setLoanTerm: (term: number) => void;
  selectedProduct: CreditProduct;
  monthlyPayment: number;
  totalPayment: number;
  overpayment: number;
  onApply: () => void;
}

function CalculatorCard({
  selectedProductId,
  setSelectedProductId,
  loanAmount,
  setLoanAmount,
  loanTerm,
  setLoanTerm,
  selectedProduct,
  monthlyPayment,
  totalPayment,
  overpayment,
  onApply,
}: CalculatorCardProps) {
  const amountInputId = useId();
  const termInputId = useId();

  return (
    <div className="bg-white rounded-3xl p-6 sm:p-10 border border-neutral-200/90 shadow-md space-y-8">
      <div>
<<<<<<< Updated upstream
        <h2 className="text-2xl sm:text-3xl font-black text-[#0B0E14] tracking-tight">
=======
        <h2 className="text-2xl sm:text-3xl font-black text-alfa-dark tracking-tight">
>>>>>>> Stashed changes
          Рассчитайте кредит под вашу задачу
        </h2>
        <p className="text-xs sm:text-sm text-neutral-500 mt-1">
          Выберите целевую программу и настройте комфортный платёж
        </p>
      </div>

      {/* Сегментированный переключатель программ */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 bg-neutral-100 p-2 rounded-2xl">
        {creditProducts.map((p) => {
          const isActive = selectedProductId === p.id;
          return (
            <button
              key={p.id}
              onClick={() => {
                setSelectedProductId(p.id);
<<<<<<< Updated upstream
                if (loanAmount > p.maxAmount) setLoanAmount(p.maxAmount);
                if (loanAmount < p.minAmount) setLoanAmount(p.minAmount);
=======
>>>>>>> Stashed changes
              }}
              className={`p-3.5 rounded-xl text-left transition-all cursor-pointer ${isActive
                  ? 'bg-white shadow-sm border border-neutral-200/80 text-neutral-900'
                  : 'hover:bg-white/60 text-neutral-600'
                }`}
            >
              <div className="font-bold text-xs sm:text-sm">{p.title}</div>
              <div className="text-[11px] text-neutral-400 mt-0.5 line-clamp-1">{p.recommendedFor}</div>
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 items-start">
        {/* Controls Column */}
        <div className="lg:col-span-2 space-y-8">
          {/* Amount input & slider */}
          <div className="space-y-3">
            <div className="flex justify-between items-center">
              <label htmlFor={amountInputId} className="text-xs font-semibold text-neutral-700">
                Сумма кредита (до {(selectedProduct.maxAmount / 1000000).toFixed(0)} млн ₽)
              </label>
              <div className="flex items-center gap-1 bg-neutral-50 px-3 py-1.5 rounded-xl border border-neutral-200">
                <input
                  type="number"
                  min={selectedProduct.minAmount}
                  max={selectedProduct.maxAmount}
                  step={50000}
                  value={loanAmount}
<<<<<<< Updated upstream
=======
                  aria-label="Сумма кредита, ₽"
>>>>>>> Stashed changes
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    if (val >= 0) setLoanAmount(val);
                  }}
<<<<<<< Updated upstream
                  className="font-black text-right text-base sm:text-lg text-[#0B0E14] outline-none bg-transparent w-32"
=======
                  onBlur={() =>
                    setLoanAmount(
                      clamp(Math.round(loanAmount), selectedProduct.minAmount, selectedProduct.maxAmount)
                    )
                  }
                  className="font-black text-right text-base sm:text-lg text-alfa-dark outline-none bg-transparent w-32"
>>>>>>> Stashed changes
                />
                <span className="font-bold text-sm text-neutral-500">₽</span>
              </div>
            </div>

            <input
              id={amountInputId}
              type="range"
              min={selectedProduct.minAmount}
              max={selectedProduct.maxAmount}
              step={100000}
              value={loanAmount}
              onChange={(e) => setLoanAmount(Number(e.target.value))}
<<<<<<< Updated upstream
              className="w-full accent-[#EF3124] cursor-pointer"
=======
              className="w-full accent-alfa-red cursor-pointer"
>>>>>>> Stashed changes
            />

            <div className="flex justify-between text-[11px] text-neutral-400 font-medium">
              <span>{(selectedProduct.minAmount / 1000).toFixed(0)} тыс. ₽</span>
              <span>{(selectedProduct.maxAmount / 1000000).toFixed(0)} млн ₽</span>
            </div>
          </div>

          {/* Term input & slider */}
          <div className="space-y-3">
            <div className="flex justify-between items-center">
              <label htmlFor={termInputId} className="text-xs font-semibold text-neutral-700">
                Срок финансирования (до {selectedProduct.maxTermMonths} месяцев)
              </label>
              <div className="flex items-center gap-1 bg-neutral-50 px-3 py-1.5 rounded-xl border border-neutral-200">
                <input
                  type="number"
<<<<<<< Updated upstream
                  min={3}
                  max={selectedProduct.maxTermMonths}
                  value={loanTerm}
=======
                  min={MIN_TERM_MONTHS}
                  max={selectedProduct.maxTermMonths}
                  value={loanTerm}
                  aria-label="Срок финансирования, мес."
>>>>>>> Stashed changes
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    if (val > 0) setLoanTerm(val);
                  }}
<<<<<<< Updated upstream
                  className="font-black text-right text-base sm:text-lg text-[#0B0E14] outline-none bg-transparent w-16"
=======
                  onBlur={() =>
                    setLoanTerm(clamp(Math.round(loanTerm), MIN_TERM_MONTHS, selectedProduct.maxTermMonths))
                  }
                  className="font-black text-right text-base sm:text-lg text-alfa-dark outline-none bg-transparent w-16"
>>>>>>> Stashed changes
                />
                <span className="font-bold text-sm text-neutral-500">мес.</span>
              </div>
            </div>

            <input
              id={termInputId}
              type="range"
<<<<<<< Updated upstream
              min={3}
=======
              min={MIN_TERM_MONTHS}
>>>>>>> Stashed changes
              max={selectedProduct.maxTermMonths}
              step={1}
              value={loanTerm}
              onChange={(e) => setLoanTerm(Number(e.target.value))}
<<<<<<< Updated upstream
              className="w-full accent-[#EF3124] cursor-pointer"
            />

            <div className="flex justify-between text-[11px] text-neutral-400 font-medium">
              <span>3 мес.</span>
=======
              className="w-full accent-alfa-red cursor-pointer"
            />

            <div className="flex justify-between text-[11px] text-neutral-400 font-medium">
              <span>{MIN_TERM_MONTHS} мес.</span>
>>>>>>> Stashed changes
              <span>{selectedProduct.maxTermMonths} мес.</span>
            </div>
          </div>
        </div>

        {/* Calculation Results Card */}
        <div className="bg-neutral-50 rounded-3xl p-6 sm:p-7 border border-neutral-200/90 space-y-5">
          <div>
            <div className="text-xs text-neutral-500 font-medium">Ежемесячный платёж</div>
<<<<<<< Updated upstream
            <div className="text-3xl sm:text-4xl font-black text-[#EF3124] mt-1 tracking-tight">
=======
            <div className="text-3xl sm:text-4xl font-black text-alfa-red mt-1 tracking-tight">
>>>>>>> Stashed changes
              {monthlyPayment.toLocaleString('ru-RU')} ₽
            </div>
            <div className="text-xs text-neutral-500 mt-1">
              Фиксированная ставка от <strong className="text-neutral-900">{selectedProduct.rateFrom}%</strong>
            </div>
          </div>

          <div className="border-t border-neutral-200 pt-4 space-y-2.5 text-xs">
            <div className="flex justify-between text-neutral-600">
              <span>Начисленные проценты:</span>
              <span className="font-bold text-neutral-900">~{overpayment.toLocaleString('ru-RU')} ₽</span>
            </div>
            <div className="flex justify-between text-neutral-600">
              <span>Общая сумма выплат:</span>
              <span className="font-bold text-neutral-900">~{totalPayment.toLocaleString('ru-RU')} ₽</span>
            </div>
            <div className="flex justify-between text-neutral-600">
              <span>Обеспечение:</span>
              <span className="font-bold text-emerald-700">
                {selectedProduct.noPledge ? 'Не требуется (Без залога)' : 'Залог приобретаемого имущества'}
              </span>
            </div>
          </div>

          <button
            onClick={onApply}
<<<<<<< Updated upstream
            className="w-full min-h-[48px] bg-[#EF3124] hover:bg-[#D3261A] text-white font-bold py-3.5 px-4 rounded-xl transition-all cursor-pointer shadow-md shadow-red-200 flex items-center justify-center gap-2 text-sm active:scale-95"
=======
            className="w-full min-h-[48px] bg-alfa-red hover:bg-alfa-red-dark text-white font-bold py-3.5 px-4 rounded-xl transition-all cursor-pointer shadow-md shadow-red-200 flex items-center justify-center gap-2 text-sm active:scale-95"
>>>>>>> Stashed changes
          >
            <span>Оформить за 3 минуты</span>
            <ArrowRight className="w-4 h-4" />
          </button>

          <p className="text-[11px] text-neutral-400 leading-normal border-t border-neutral-200/60 pt-3">
            * Расчёт является предварительным. Итоговые условия и график платежей определяются индивидуально по результатам экспресс-скоринга.
          </p>
        </div>
      </div>
    </div>
  );
}