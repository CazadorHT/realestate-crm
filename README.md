# 🏡 VC Connect Asset CRM & Portal - Enterprise v4.0 (Diamond Edition)

[![Next.js 16.2](<https://img.shields.io/badge/Next.js-16.2.5%20(Turbopack)-black?style=flat-square&logo=next.js>)](https://nextjs.org/)
[![React 19](https://img.shields.io/badge/React-19-149ECA?style=flat-square&logo=react)](https://react.dev/)
[![Tailwind CSS 4](https://img.shields.io/badge/Tailwind_CSS-4.0-38B2AC?style=flat-square&logo=tailwind-css)](https://tailwindcss.com/)
[![Supabase](https://img.shields.io/badge/Supabase-Diamond_Hardened-blue?style=flat-square&logo=supabase)](https://supabase.com/)
[![Static ISR](https://img.shields.io/badge/Edge_Architecture-100%25_Static_ISR_(4_Locales)-10B981?style=flat-square&logo=vercel)](https://vercel.com/)
[![Security](https://img.shields.io/badge/Security-Linter_Certified-success?style=flat-square&logo=auth0)](https://supabase.com/docs/guides/database/database-linter)

Production-grade **Multi-Tenant Real Estate CRM & 4-Language Public Property Portal (TH / EN / ZH / RU)** engineered for **Zero-Egress Edge Performance**, **Diamond-Grade Security Isolation**, and **Agentic AI Search & Matching**.

---

## ✨ Architecture & Core Highlights

- **⚡ 100% Static ISR Edge Architecture (4 Locales)**: Over 50 public routes—including `/`, 5 SEO Silos (`short-term-rent`, `office-for-rent`, `pet-friendly-condo`, `prime-cbd`, `luxury-villa`), Hubs (`/map`, `/projects`, `/areas`, `/near-station`, `/services`), and On-Demand ISR `[slug]` detail pages across `/`, `/en`, `/zh`, `/ru`—run with **zero `cookies()` / `headers()` opt-outs**, backed by Vercel Static Edge Cache + Cloudflare 1-Year CDN + automated 5-layer cache revalidation on every CRUD action.
- **📉 Zero-Egress Client Search & Map Engine**: Interactive filtering, sorting (`BEST_VALUE` market discount benchmark), walking distance to BTS/MRT (`≤300/500/800m`), high-floor (`10+/15+/20+`), short-term contracts (`1 / 3 / 6 / 12 mo`), and **Zero-Result Smart Relaxation** execute in-memory on the client (`skipRefetch`) with compact ID hydration (`compact=true`).
- **🤖 Agentic AI Search & Matching**: Natural language intent parser (`MagicAiSearch`) across 4 languages + Chrome Extension tenant-matching API (`/api/extension/match-tenant`) with strict short-term & pet-friendly negation handling and Redis caching.
- **🔔 Two-Way Instant Telegram Lead ↔ Property Alerts**: Post-response `after()` matching engine (`lib/services/property-lead-alert.ts`)—alerts Admin & assigned agents (strictly tenant-isolated & per-agent PII-scoped) when a new property matches active leads, or when a new lead / Saved Search Alert matches active inventory.
- **🛡️ Diamond-Grade Security Isolation**: 100% RLS + multi-tenant scoping, encrypted PII (`identities_v3`), Honeypot traps, DOMPurify sanitization, origin-locked URLs, and Upstash Redis IP rate limiting across all public endpoints.

---

## 🚀 Key Features

### 🌐 4-Language Public Portal & SEO Silos (TH / EN / ZH / RU)
- **Dedicated SEO Silo Landing Pages**:
  - `/properties/short-term-rent` (1, 3, 6-Month Flexible Leases + CollectionPage / ItemList / FAQPage JSON-LD)
  - `/properties/office-for-rent`, `/properties/pet-friendly-condo`, `/properties/prime-cbd`, `/properties/luxury-villa`
- **Smart Conversion UX**:
  - **Zero-Result Smart Relaxation**: Automatically computes and suggests 1-click relaxations (expand budget, nearby neighborhoods, relax contract/pet/floor filters) so users never hit a dead end.
  - **Market Discount Benchmark (`ถูกกว่าตลาด X%`)**: Client-side price/sqm comparison against same project or neighborhood average with clickable benchmark view.
  - **Move-in Cost, Mortgage & Gross Yield Calculator**: Auto-adjusts deposit terms for 1–3 month vs 6–12 month contracts + 1-click pre-filled LINE & WhatsApp inquiry buttons.
  - **Saved Search Alerts**: Captures high-intent leads directly into CRM (`crm_leads_v3`) with instant Telegram alerts.
  - **Curated Shortlist (`/shortlist?ids=...`)**: Shareable agent-to-client shortlist links with real-time Telegram "client opened link" notifications (bot-preview filtered & 30-min deduped).
- **Interactive Price Map (`/map`)**: MapLibre vector map with clustered price pins, BTS/MRT transit lines, and split-screen browsing.

### 🏢 Property Management & CRM (Protected)
- **Agentic Listing & Audit Timeline**: Visual diffing, version recovery, bilingual project mapping, and 1/3/6/12-month minimum contract controls.
- **Lead Pipeline & Requirements**: Full lead requirements tracking including `lease_months`, preferred locations, budgets, and AI summaries.
- **5-Layer Auto Cache Purge on CRUD**: Creating, updating, status-changing, trashing, or deleting any property automatically purges In-Memory caches, Upstash Redis (`vcc_active_props_lead_match_v2:${tenantId}`), Next.js ISR (`revalidatePath` + `revalidateTag`), and Cloudflare Edge CDN (30-URL batched purge) across all 4 locales.
- **AVM & Market Intel**: AI-powered valuation reports with PDF export.

### 🎨 Social Studio, Chrome Extension & Omni-channel
- **Interactive Social Studio**: Live previews for LINE, Facebook, Instagram, and TikTok with 1-year immutable CDN image proxy.
- **Chrome Extension APIs (`/api/extension/*`)**: Active property sync, AI post polishing, owner saving, and tenant-to-property matching (`vcc_ext_match_props_v2`).
- **One-Click Syndication & Realtime Inbox**: Unified messaging with Comment-to-DM automation.

### 💼 Finance & Document Mastery
- **Commission Splits & WHT 3%**: Multi-role splits (Listing / Closing / Agency) with audit-ready payouts.
- **Smart Contracts**: Dynamic `.docx` to PDF generation.

---

## 🛠 Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Framework** | [Next.js 16.2.5](https://nextjs.org/) (App Router, Turbopack, Static ISR, `after()`) |
| **UI & Maps** | React 19, [Tailwind CSS 4.0](https://tailwindcss.com/), MapLibre GL, Framer Motion |
| **Database & Auth** | [Supabase](https://supabase.com/) (PostgreSQL, RLS, Stateless Public Client + Auth Server Client) |
| **Cache & Rate Limit** | [Upstash Redis](https://upstash.com/), Next.js `unstable_cache`, Cloudflare 1Y Edge CDN |
| **AI & Workflows** | Google Gemini, [Inngest](https://www.inngest.com/), Telegram Bot Alerts |
| **Testing & Monitoring** | Vitest, Playwright, [Sentry](https://sentry.io/), Custom RSC Boundary Auditor |

---

## 📦 Key Scripts

```bash
# Development & Build
pnpm dev               # Start Next.js Turbopack dev server
pnpm build             # Run MapLibre sync + RSC boundary audit + production Next.js build
pnpm audit:rsc         # Verify zero client hooks leak into Server Components

# Testing & Type Checking
npx tsc --noEmit       # Full TypeScript check
pnpm test:run          # Run full Vitest suite

# Production Cache Warming (Cloudflare + Vercel Edge)
pnpm warm:core         # Warm core hubs, 5 SEO silos (4 locales), and public APIs
pnpm warm:extended     # Warm static pages + top property detail slugs
pnpm warm:top          # Warm top 36 popular areas & projects
pnpm warm:all          # Run all 3 cache warmers sequentially
```

---

## 📁 Project Structure

```text
├── app/
│   ├── (public)/          # 50+ Static ISR public routes (TH root + [lang] EN/ZH/RU)
│   ├── (protected)/       # Multi-tenant CRM dashboard, properties, leads, deals, finance
│   └── api/               # Public APIs, Extension APIs, Webhooks, Cron, Syndication
├── components/            # Public portal, search/map UI, CRM tables, Social Studio
├── features/              # Modular domain logic (properties, leads, finance, public, site-settings)
├── hooks/                 # Client search, filtering, map pins, and URL sync hooks
├── i18n/locales/          # Complete 4-language dictionaries (th, en, cn, ru)
├── lib/                   # Supabase clients, Cloudflare purge, Redis, Telegram alerts, SEO utils
├── scripts/               # Cache warmers, RSC audits, data & SEO maintenance scripts
└── tests/                 # Unit, security isolation, and regression test suites
```

---

## 📄 Documentation

| Document | Description |
| :--- | :--- |
| [Business Strategy](./docs_enterprise_v2/01_Business_Strategy_Valuation.md) | **Enterprise v4.0 Valuation & Strategy** |
| [Recent Updates](./docs_enterprise_v2/21_Recent_System_Updates.md) | **Social Studio, TikTok CDN, Public Security, Popular Areas** |
| [Forensic Audit](./docs_enterprise_v2/19_System_Hardening_Forensic_Audit.md) | **Diamond-Grade Security Certification** |
| [Technical Manual](./docs_enterprise_v2/02_Technical_Manual.md) | Architecture, RPC, and Agentic Setup |
| [Security Guide](./docs_enterprise_v2/07_Cron_Security_Setup.md) | Hardening protocols & RLS Audit |
| [Project Summary](./docs_enterprise_v2/สรุปโปรเจค_Enterprise.md) | Comprehensive project assessment v4.0 |

---

_Built with ❤️ for Real Estate Professionals._
