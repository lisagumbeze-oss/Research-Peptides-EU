# Seasonal Promotion Plan — 2026-12-17 (Winter / Year-End Q4)

- **Store:** Research Peptides EU (`Research Peptides EU B.V.`, Boxtel, North Brabant, Netherlands)
- **Date & Timezone:** `2026-12-17` (`Europe/Amsterdam`, CET `UTC+1`), currency **EUR**
- **Season & Context:** Northern Hemisphere Winter & European/UK Q4 Year-End Laboratory Budget Window (`2026-12-17` – `2026-12-31`). Cold European winter ambient temperatures naturally protect lyophilized peptide shipments, while university and independent research facilities finalize Q4 grant spending before year-end close.
- **Compliance & Margin Guardrails (conservative mode — per-SKU cost data absent):**
  - Maximum single-item seasonal discount capped at **15%** (below 20% conservative ceiling).
  - **Exclude already-discounted items** (`compare_at_price > price`) and **exclude wholesale bulk lines** (`qty >= 10` bulk tiers remain best-of, never stacked).
  - **No discount code stacking:** Best-of between automatic seasonal spend-and-save (`WINTER26`) and legacy `PEPTIDE10`.
  - Free EU/UK shipping threshold reduced carefully from `€500` to `€250` (`€18.14` PostNL/DPD shipping cost = `~7.25%` of `€250` order, preserving gross margin well above shipping break-even).
  - Maximum campaign promo budget cap: `€25,000` cumulative discount allowance tracked via `pricingBreakdown.seasonal_promo` snapshots.

---

## Ranked Promo Ideas (10 Distinct Concepts)

| Rank | Idea Name | Mechanic & Rules | Margin & AOV Impact (Assumptions) | Status |
|---:|---|---|---|---|
| **1 (Hero)** | **Year-End Winter Spend & Save (`WINTER26`)** | Auto-apply + code `WINTER26`: Spend `€150+` save **10%**, spend `€300+` save **15%** on eligible retail items (auto-excluded for `compare_at_price` sale & bulk lines) | Pulls single-vial `€60–€120` baskets above `€150`/`€300` (+35–60% AOV); max discount 15% < 20% guardrail | **SELECTED (Hero)** |
| **2 (Supporting)** | **Winter Cold-Chain Free EU/UK Shipping (`€250+`)** | Automatically unlock complimentary PostNL/DPD EU Standard (`€18.14`) or Royal Mail UK (`€5.27–€8.78`) at `€250` net subtotal (down from `€500`) through `2026-12-31` | Shipping cost <= `7.3%` at `€250`; boosts checkout completion rate & lifts sub-€250 carts | **SELECTED (Supporting 1)** |
| **3 (Supporting)** | **Year-End Early Grant Allocation Waitlist + Blog Pairing** | Capture Q1 2027 lab emails on `/deals` + link Winter Cold-Chain / COA guides from `/blog` | Zero margin erosion during acquisition; pre-warms Q1 launch cohort | **SELECTED (Supporting 2)** |
| 4 | New Year Lyophilized + Bacteriostatic Diluent Pairing | Pair GLP / repair peptides + bacteriostatic water with 12% bundle savings | Increases units/order by +1.4; reserved for Q1 2027 campaign | **Next Up (Jan 2027)** |
| 5 | Q1 Fast-Start Solvent Bonus (`€220+` Free Bacteriostatic Vial) | Gift-with-purchase of sterile solvent above €220 | Protects headline price integrity; requires inventory allocation SKU | Next Up |
| 6 | Slow-Mover Capsule Clearance Tier | Targeted 20% off slow-moving oral peptide capsules | Moves slow inventory cleanly; postponed to mid-Q1 | Next Up |
| 7 | Prepaid Bulk 3 Tier Amplifier (100+ units cold-cabinet lock) | Guaranteed lot allocation on `>= 100` unit wholesale carts | Drives B2B institutional retention | Next Up |
| 8 | 72-Hour Flash Spotlight on GLP-3 & COA Reference Batch | Short flash discount (12%) on flagship research vial | High urgency without prolonged margin bleed | Later Q1 |
| 9 | Late-January Payday Free Express Shipping Upgrade | Upgrade Standard → Express at €300 for 5 days | Low cost delta (`€10.36`) | Later Q1 |
| 10 | Repeat Researcher Referral Credit | €20 store credit after verified second order | Requires referral code table | Backlog |

---

## Selected Recommended Package (`winter-lab-2026`)
- **Dates:** `2026-12-17 00:00:00` to `2026-12-31 23:59:59` (`Europe/Amsterdam`)
- **Hero Offer:** Automatic Spend & Save (`WINTER26`) — **10% off `€150+`**, **15% off `€300+`** on regular-priced retail items.
- **Supporting Offer 1:** **Free EU & UK Shipping** unlocked automatically at **`€250+`** (`€750+` international), temporarily reduced from `€500` (`€1,000` international).
- **Supporting Offer 2:** Q1 2027 Lab Alert signup on `/deals` + seasonal cold-chain/COA blog tie-ins.
- **KPIs:** Revenue vs prior 14 days, AOV shift above `€150`/`€250`/`€300`, `/deals` conversion rate, `free_shipping_threshold_reached` events, and net margin after discount & shipping.
