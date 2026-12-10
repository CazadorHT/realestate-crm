"use client";

import { useState, useMemo } from "react";
import Link from "next/link";
import { ArrowRight, Calculator, Percent, Wallet } from "lucide-react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { cn } from "@/lib/utils";

interface BlogMiniCalculatorProps {
  defaultPrice?: number;
  language?: string;
  onConsultAgent?: () => void;
}

function getCalculatorCopy(language: string) {
  switch (language) {
    case "en":
      return {
        badge: "Interactive Tool",
        title: "Quick Mortgage & Rental Yield Estimator",
        subtitle: "Test your budget or investment return before shortlisting properties.",
        tabMortgage: "Mortgage Payment",
        tabYield: "Rental Yield",
        propertyPrice: "Property Price (THB)",
        downPayment: "Down Payment (%)",
        interestRate: "Interest Rate (%/yr)",
        loanTerm: "Loan Term (yrs)",
        monthlyRent: "Expected Monthly Rent (THB)",
        estMonthly: "Est. Monthly Payment",
        recommendedIncome: "Suggested Min. Income",
        grossYield: "Est. Gross Rental Yield",
        annualRent: "Est. Annual Rental Income",
        perMonth: "/mo",
        perYear: "/yr",
        browseBudget: "Browse Properties in This Budget",
        askAgent: "Ask Agent for Loan & Unit Tips",
      };
    case "cn":
      return {
        badge: "互动测算工具",
        title: "快速房贷与租金回报率计算器",
        subtitle: "在看房前快速估算月供或年化租金收益率。",
        tabMortgage: "月供估算",
        tabYield: "租金回报率",
        propertyPrice: "房产总价 (泰铢)",
        downPayment: "首付比例 (%)",
        interestRate: "年利率 (%)",
        loanTerm: "贷款年限 (年)",
        monthlyRent: "预计月租金 (泰铢)",
        estMonthly: "预计每月还款",
        recommendedIncome: "建议最低月收入",
        grossYield: "预计毛租金回报率",
        annualRent: "预计年租金收入",
        perMonth: "/月",
        perYear: "/年",
        browseBudget: "查看此预算内的真实房源",
        askAgent: "咨询顾问贷款与选房建议",
      };
    case "ru":
      return {
        badge: "Калькулятор",
        title: "Расчет ипотеки и доходности от аренды",
        subtitle: "Оцените ежемесячный платеж или доходность до выбора объекта.",
        tabMortgage: "Ипотека",
        tabYield: "Доходность",
        propertyPrice: "Цена объекта (THB)",
        downPayment: "Первый взнос (%)",
        interestRate: "Ставка (% в год)",
        loanTerm: "Срок (лет)",
        monthlyRent: "Ожидаемая аренда/мес (THB)",
        estMonthly: "Платеж в месяц",
        recommendedIncome: "Рекомендуемый доход",
        grossYield: "Валовая доходность",
        annualRent: "Доход от аренды в год",
        perMonth: "/мес",
        perYear: "/год",
        browseBudget: "Смотреть объекты в этом бюджете",
        askAgent: "Консультация агента",
      };
    default:
      return {
        badge: "เครื่องมือคำนวณ",
        title: "คำนวณค่างวดผ่อน & ผลตอบแทนค่าเช่า (Rental Yield)",
        subtitle: "ลองปรับราคาห้องและเงื่อนไขเบื้องต้น เพื่อวางแผนงบก่อนเลือกดูทรัพย์จริง",
        tabMortgage: "คำนวณค่างวดผ่อน",
        tabYield: "คำนวณ Rental Yield",
        propertyPrice: "ราคาทรัพย์ (บาท)",
        downPayment: "เงินดาวน์ (%)",
        interestRate: "ดอกเบี้ยเฉลี่ย (%/ปี)",
        loanTerm: "ระยะเวลากู้ (ปี)",
        monthlyRent: "ค่าเช่าที่คาดว่าจะได้ (บาท/เดือน)",
        estMonthly: "ค่างวดผ่อนโดยประมาณ",
        recommendedIncome: "ฐานรายได้แนะนำขั้นต่ำ",
        grossYield: "Gross Rental Yield โดยประมาณ",
        annualRent: "รายได้ค่าเช่าต่อปี",
        perMonth: "/เดือน",
        perYear: "/ปี",
        browseBudget: "ดูทรัพย์จริงในงบนี้",
        askAgent: "ปรึกษาเอเจนต์เรื่องงบและสินเชื่อ",
      };
  }
}

export function BlogMiniCalculator({
  defaultPrice = 4_000_000,
  language: initialLanguage,
  onConsultAgent,
}: BlogMiniCalculatorProps) {
  const { language: clientLanguage, langPrefix } = useLanguage();
  const language = clientLanguage || initialLanguage || "th";
  const copy = getCalculatorCopy(language);

  const safeDefaultPrice =
    Number.isFinite(defaultPrice) && defaultPrice >= 1_000_000 && defaultPrice <= 100_000_000
      ? Math.round(defaultPrice / 100_000) * 100_000
      : 4_000_000;

  const [mode, setMode] = useState<"mortgage" | "yield">("mortgage");
  const [price, setPrice] = useState<number>(safeDefaultPrice);
  const [downPct, setDownPct] = useState<number>(10);
  const [interestRate, setInterestRate] = useState<number>(3.5);
  const [loanYears, setLoanYears] = useState<number>(30);
  const [monthlyRent, setMonthlyRent] = useState<number>(
    Math.round((safeDefaultPrice * 0.0045) / 1000) * 1000,
  );

  const mortgageResult = useMemo(() => {
    const principal = Math.max(0, price * (1 - downPct / 100));
    const monthlyRate = interestRate / 100 / 12;
    const totalMonths = Math.max(1, loanYears * 12);

    const payment =
      monthlyRate === 0
        ? principal / totalMonths
        : (principal * monthlyRate * Math.pow(1 + monthlyRate, totalMonths)) /
          (Math.pow(1 + monthlyRate, totalMonths) - 1);

    return {
      monthlyPayment: Math.round(payment),
      recommendedIncome: Math.round(payment * 2.5),
    };
  }, [price, downPct, interestRate, loanYears]);

  const yieldResult = useMemo(() => {
    const annualRent = monthlyRent * 12;
    const grossYield = price > 0 ? (annualRent / price) * 100 : 0;
    return {
      annualRent: Math.round(annualRent),
      grossYield: grossYield.toFixed(2),
    };
  }, [price, monthlyRent]);

  return (
    <section className="rounded-3xl border border-blue-200/80 bg-gradient-to-br from-white via-blue-50/35 to-sky-50/50 p-5 shadow-xs sm:p-7">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-blue-600 text-white shadow-xs">
            <Calculator className="h-5 w-5" />
          </span>
          <div>
            <span className="inline-block rounded-full bg-blue-100 px-2.5 py-0.5 text-[11px] font-bold text-blue-700">
              {copy.badge}
            </span>
            <h3 className="mt-1 text-base font-bold text-slate-900 sm:text-lg">
              {copy.title}
            </h3>
            <p className="text-xs text-slate-500 sm:text-sm">{copy.subtitle}</p>
          </div>
        </div>

        {/* Mode Switcher */}
        <div className="inline-flex shrink-0 self-start rounded-full border border-slate-200 bg-white p-1 shadow-2xs">
          <button
            type="button"
            onClick={() => setMode("mortgage")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors",
              mode === "mortgage"
                ? "bg-blue-600 text-white shadow-xs"
                : "text-slate-600 hover:text-blue-600",
            )}
          >
            <Wallet className="h-3.5 w-3.5" />
            {copy.tabMortgage}
          </button>
          <button
            type="button"
            onClick={() => setMode("yield")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors",
              mode === "yield"
                ? "bg-blue-600 text-white shadow-xs"
                : "text-slate-600 hover:text-blue-600",
            )}
          >
            <Percent className="h-3.5 w-3.5" />
            {copy.tabYield}
          </button>
        </div>
      </div>

      {/* Inputs + Live Results */}
      <div className="mt-5 grid gap-5 md:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
        {/* Controls */}
        <div className="space-y-4 rounded-2xl border border-slate-200/80 bg-white p-4">
          {/* Property Price Slider */}
          <div>
            <div className="flex items-center justify-between text-xs font-semibold text-slate-700">
              <label htmlFor="blog-calc-price">{copy.propertyPrice}</label>
              <span className="text-sm font-bold text-blue-700 tabular-nums">
                ฿{price.toLocaleString("en-US")}
              </span>
            </div>
            <input
              id="blog-calc-price"
              type="range"
              min={1_000_000}
              max={30_000_000}
              step={250_000}
              value={price}
              onChange={(e) => {
                const nextPrice = Number(e.target.value);
                setPrice(nextPrice);
                if (mode === "yield") {
                  setMonthlyRent(Math.round((nextPrice * 0.0045) / 1000) * 1000);
                }
              }}
              className="mt-2 h-2 w-full cursor-pointer accent-blue-600"
            />
          </div>

          {mode === "mortgage" ? (
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label
                  htmlFor="blog-calc-down"
                  className="block text-[11px] font-semibold text-slate-600"
                >
                  {copy.downPayment}
                </label>
                <input
                  id="blog-calc-down"
                  type="number"
                  min={0}
                  max={80}
                  step={5}
                  value={downPct}
                  onChange={(e) => setDownPct(Math.max(0, Math.min(80, Number(e.target.value) || 0)))}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-sm font-semibold text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="blog-calc-rate"
                  className="block text-[11px] font-semibold text-slate-600"
                >
                  {copy.interestRate}
                </label>
                <input
                  id="blog-calc-rate"
                  type="number"
                  min={0.5}
                  max={12}
                  step={0.25}
                  value={interestRate}
                  onChange={(e) =>
                    setInterestRate(Math.max(0.5, Math.min(12, Number(e.target.value) || 0.5)))
                  }
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-sm font-semibold text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="blog-calc-years"
                  className="block text-[11px] font-semibold text-slate-600"
                >
                  {copy.loanTerm}
                </label>
                <input
                  id="blog-calc-years"
                  type="number"
                  min={5}
                  max={40}
                  step={5}
                  value={loanYears}
                  onChange={(e) =>
                    setLoanYears(Math.max(5, Math.min(40, Number(e.target.value) || 5)))
                  }
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-sm font-semibold text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
                />
              </div>
            </div>
          ) : (
            <div>
              <div className="flex items-center justify-between text-xs font-semibold text-slate-700">
                <label htmlFor="blog-calc-rent">{copy.monthlyRent}</label>
                <span className="text-sm font-bold text-emerald-700 tabular-nums">
                  ฿{monthlyRent.toLocaleString("en-US")}
                </span>
              </div>
              <input
                id="blog-calc-rent"
                type="range"
                min={5_000}
                max={200_000}
                step={1_000}
                value={monthlyRent}
                onChange={(e) => setMonthlyRent(Number(e.target.value))}
                className="mt-2 h-2 w-full cursor-pointer accent-emerald-600"
              />
            </div>
          )}
        </div>

        {/* Live Output Summary */}
        <div className="flex flex-col justify-between rounded-2xl bg-slate-900 p-4 text-white">
          {mode === "mortgage" ? (
            <div className="space-y-3">
              <div>
                <p className="text-xs text-slate-300">{copy.estMonthly}</p>
                <p className="mt-0.5 text-2xl font-bold tracking-tight text-sky-300 tabular-nums">
                  ฿{mortgageResult.monthlyPayment.toLocaleString("en-US")}
                  <span className="ml-1 text-xs font-normal text-slate-300">
                    {copy.perMonth}
                  </span>
                </p>
              </div>
              <div className="border-t border-white/10 pt-2.5">
                <p className="text-xs text-slate-300">{copy.recommendedIncome}</p>
                <p className="mt-0.5 text-base font-semibold text-white tabular-nums">
                  ฿{mortgageResult.recommendedIncome.toLocaleString("en-US")}
                  <span className="ml-1 text-xs font-normal text-slate-400">
                    {copy.perMonth}
                  </span>
                </p>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div>
                <p className="text-xs text-slate-300">{copy.grossYield}</p>
                <p className="mt-0.5 text-2xl font-bold tracking-tight text-emerald-300 tabular-nums">
                  {yieldResult.grossYield}%
                  <span className="ml-1 text-xs font-normal text-slate-300">
                    {copy.perYear}
                  </span>
                </p>
              </div>
              <div className="border-t border-white/10 pt-2.5">
                <p className="text-xs text-slate-300">{copy.annualRent}</p>
                <p className="mt-0.5 text-base font-semibold text-white tabular-nums">
                  ฿{yieldResult.annualRent.toLocaleString("en-US")}
                  <span className="ml-1 text-xs font-normal text-slate-400">
                    {copy.perYear}
                  </span>
                </p>
              </div>
            </div>
          )}

          <div className="mt-4 flex flex-col gap-2">
            <Link
              prefetch={false}
              href={`${langPrefix}/properties?maxPrice=${price}`}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-bold text-white transition-colors hover:bg-blue-500"
            >
              {copy.browseBudget}
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
            {onConsultAgent && (
              <button
                type="button"
                onClick={onConsultAgent}
                className="text-center text-[11px] font-medium text-sky-300 transition-colors hover:text-white"
              >
                {copy.askAgent}
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
