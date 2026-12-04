"use client";

import { useLanguage } from "@/components/providers/LanguageProvider";
import { CalendarClock, Sparkles, MapPin, ShieldCheck } from "lucide-react";

interface ShortTermRentFeatureCardsProps {
  initialLanguage?: string;
}

export function ShortTermRentFeatureCards({
  initialLanguage,
}: ShortTermRentFeatureCardsProps) {
  const { language: clientLanguage } = useLanguage();
  const language = clientLanguage || initialLanguage || "th";

  return (
    <section className="max-w-screen-2xl mx-auto px-5 md:px-6 lg:px-8 mb-16 mt-12">
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 md:gap-8">
        {/* Card 1: Flexible Leases */}
        <div className="group bg-white rounded-3xl border border-slate-200/60 p-6 flex flex-col shadow-xs hover:shadow-md hover:-translate-y-1 transition-all duration-300">
          <div className="w-10 h-10 rounded-2xl bg-teal-600/10 flex items-center justify-center mb-4 shrink-0">
            <CalendarClock className="h-5 w-5 text-teal-700" />
          </div>
          <h3 className="text-md font-bold text-slate-800 mb-2">
            {language === "en"
              ? "Flexible 1 / 3 / 6-Month Leases"
              : language === "cn"
                ? "灵活 1 / 3 / 6 个月短租"
                : language === "ru"
                  ? "Гибкая аренда 1 / 3 / 6 мес."
                  : "สัญญายืดหยุ่น 1 / 3 / 6 เดือน"}
          </h3>
          <p className="text-xs font-semibold text-slate-500 leading-relaxed flex-1">
            {language === "en"
              ? "No need to commit to a 1-year contract. Ideal for business trips, medical stays, home renovations, or trying a neighborhood first."
              : language === "cn"
                ? "无需绑定一年长约，非常适合商务差旅、陪读就医、房屋装修过渡或先体验社区再决定长住的租客。"
                : language === "ru"
                  ? "Без обязательного годового контракта. Идеально для командировок, зимовки, ремонта или знакомства с районом."
                  : "ไม่ต้องผูกมัดสัญญา 1 ปีเต็ม เหมาะสำหรับคนทำงานระยะสั้น ชาวต่างชาติ ผู้ที่มาทำธุระ หรือรอรีโนเวทบ้านใหม่"}
          </p>
        </div>

        {/* Card 2: Move-in Ready */}
        <div className="group bg-white rounded-3xl border border-slate-200/60 p-6 flex flex-col shadow-xs hover:shadow-md hover:-translate-y-1 transition-all duration-300">
          <div className="w-10 h-10 rounded-2xl bg-emerald-600/10 flex items-center justify-center mb-4 shrink-0">
            <Sparkles className="h-5 w-5 text-emerald-700" />
          </div>
          <h3 className="text-md font-bold text-slate-800 mb-2">
            {language === "en"
              ? "Fully Furnished & Move-in Ready"
              : language === "cn"
                ? "精装全配 拎包入住"
                : language === "ru"
                  ? "Полная меблировка"
                  : "เฟอร์นิเจอร์ครบ พร้อมเข้าอยู่ทันที"}
          </h3>
          <p className="text-xs font-semibold text-slate-500 leading-relaxed flex-1">
            {language === "en"
              ? "Complete with furniture, appliances, air conditioning, washing machine, and kitchen essentials—just bring your suitcase."
              : language === "cn"
                ? "配备齐全家具、空调、冰箱、洗衣机及基础厨电，省去购置烦恼，真正实现轻松拎包入住。"
                : language === "ru"
                  ? "Вся необходимая мебель, техника, кондиционеры, стиральная машина и кухня — заезжайте с одним чемоданом."
                  : "คัดเฉพาะห้องตกแต่งครบพร้อมเครื่องใช้ไฟฟ้า แอร์ ทีวี ตู้เย็น และเครื่องซักผ้า หิ้วกระเป๋าเข้าอยู่ได้ทันที"}
          </p>
        </div>

        {/* Card 3: Prime BTS/MRT Locations */}
        <div className="group bg-white rounded-3xl border border-slate-200/60 p-6 flex flex-col shadow-xs hover:shadow-md hover:-translate-y-1 transition-all duration-300">
          <div className="w-10 h-10 rounded-2xl bg-blue-600/10 flex items-center justify-center mb-4 shrink-0">
            <MapPin className="h-5 w-5 text-blue-700" />
          </div>
          <h3 className="text-md font-bold text-slate-800 mb-2">
            {language === "en"
              ? "Prime Locations Near BTS/MRT"
              : language === "cn"
                ? "邻近 BTS/MRT 黄金地段"
                : language === "ru"
                  ? "Топ-локации у BTS и MRT"
                  : "ทำเลศักยภาพ ใกล้ BTS/MRT"}
          </h3>
          <p className="text-xs font-semibold text-slate-500 leading-relaxed flex-1">
            {language === "en"
              ? "Stay connected in Bangkok's top hubs including Sukhumvit, Asoke, Thonglor, Phrom Phong, Rama 9, and Silom-Sathorn."
              : language === "cn"
                ? "覆盖素坤逸、阿索克、通罗、蓬蓬、拉玛九及沙吞是隆等热门商圈，步行可达轨交与商场。"
                : language === "ru"
                  ? "Удобный доступ к транспорту и ТЦ в районах Сукхумвит, Асок, Тонглор, Пром Понг, Рама 9 и Саторн."
                  : "รวมคอนโดและบ้านเช่าในย่านยอดนิยมอย่าง สุขุมวิท อโศก ทองหล่อ พร้อมพงษ์ พระราม 9 และสาทร เดินทางสะดวกสบาย"}
          </p>
        </div>

        {/* Card 4: Verified & Expat TM.30 Support */}
        <div className="group bg-white rounded-3xl border border-slate-200/60 p-6 flex flex-col shadow-xs hover:shadow-md hover:-translate-y-1 transition-all duration-300">
          <div className="w-10 h-10 rounded-2xl bg-amber-600/10 flex items-center justify-center mb-4 shrink-0">
            <ShieldCheck className="h-5 w-5 text-amber-700" />
          </div>
          <h3 className="text-md font-bold text-slate-800 mb-2">
            {language === "en"
              ? "Verified Listings & TM.30 Ready"
              : language === "cn"
                ? "真实房源核验 · 支持 TM.30"
                : language === "ru"
                  ? "Проверенные объекты и TM.30"
                  : "คัดห้องจริง & รองรับต่างชาติ TM.30"}
          </h3>
          <p className="text-xs font-semibold text-slate-500 leading-relaxed flex-1">
            {language === "en"
              ? "Owner-confirmed short-term availability with transparent lease agreements and full TM.30 immigration registration assistance."
              : language === "cn"
                ? "每套房源均经房东确认可短租，提供正规双语租约，并协助外籍租客顺利完成泰国移民局 TM.30 报备。"
                : language === "ru"
                  ? "Подтверждённая доступность от собственников, прозрачный договор и помощь с регистрацией TM.30."
                  : "ยืนยันเงื่อนไขสัญญาระยะสั้นกับเจ้าของจริงทุกห้อง สัญญาโปร่งใส พร้อมดูแลเอกสารแจ้งที่พัก TM.30 สำหรับผู้เช่าต่างชาติ"}
          </p>
        </div>
      </div>
    </section>
  );
}
