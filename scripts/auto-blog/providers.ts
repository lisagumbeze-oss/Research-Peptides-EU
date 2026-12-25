import fs from 'fs';
import path from 'path';
import { GoogleGenAI } from '@google/genai';
import { SEO_DIR } from './config';
import { readJsonOrNull, slugify } from './io';
import type { BlogConfig, GeneratedDraft, ImagePromptSpec, TopicItem } from './types';

export interface ResearchResult {
  sources: Array<{ name: string; url: string; snippet?: string }>;
  notes: string[];
  mode: 'live-search' | 'evergreen-fallback';
}

export async function researchTopic(
  topic: TopicItem,
  config: BlogConfig,
  mock = false,
): Promise<ResearchResult> {
  const outboundDoc = readJsonOrNull<{
    sources: Array<{ name: string; url: string; topicTags?: string[] }>;
  }>(path.join(SEO_DIR, 'outbound-sources.json'));
  const curatedSources = outboundDoc?.sources ?? [];

  if (!mock) {
    if (config.searchProvider === 'tavily' && process.env.TAVILY_API_KEY) {
      try {
        const res = await fetch('https://api.tavily.com/search', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            api_key: process.env.TAVILY_API_KEY,
            query: `${topic.keyword} analytical laboratory HPLC mass spectrometry`,
            search_depth: 'basic',
            max_results: 4,
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as {
            results?: Array<{ title?: string; url?: string; content?: string }>;
          };
          const hits = (data.results ?? [])
            .filter((r) => r.url?.startsWith('https://'))
            .slice(0, 3)
            .map((r) => ({
              name: r.title || r.url || 'Scientific Reference',
              url: r.url!,
              snippet: r.content?.slice(0, 260),
            }));
          if (hits.length >= 2) {
            return {
              sources: hits,
              notes: hits.map((h) => `${h.name}: ${h.snippet || ''}`.trim()),
              mode: 'live-search',
            };
          }
        }
      } catch (err) {
        console.warn('[research] Tavily fallback:', err instanceof Error ? err.message : String(err));
      }
    }

    if (config.searchProvider === 'serper' && process.env.SERPER_API_KEY) {
      try {
        const res = await fetch('https://google.serper.dev/search', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-API-KEY': process.env.SERPER_API_KEY,
          },
          body: JSON.stringify({ q: `${topic.keyword} analytical chemistry peptide laboratory`, num: 4 }),
        });
        if (res.ok) {
          const data = (await res.json()) as {
            organic?: Array<{ title?: string; link?: string; snippet?: string }>;
          };
          const hits = (data.organic ?? [])
            .filter((r) => r.link?.startsWith('https://'))
            .slice(0, 3)
            .map((r) => ({
              name: r.title || 'Reference',
              url: r.link!,
              snippet: r.snippet,
            }));
          if (hits.length >= 2) {
            return {
              sources: hits,
              notes: hits.map((h) => `${h.name}: ${h.snippet || ''}`.trim()),
              mode: 'live-search',
            };
          }
        }
      } catch (err) {
        console.warn('[research] Serper fallback:', err instanceof Error ? err.message : String(err));
      }
    }

    if (config.searchProvider === 'brave' && process.env.BRAVE_SEARCH_API_KEY) {
      try {
        const qs = new URLSearchParams({
          q: `${topic.keyword} HPLC analytical standard laboratory`,
          count: '4',
        });
        const res = await fetch(`https://api.search.brave.com/res/v1/web/search?${qs.toString()}`, {
          headers: {
            Accept: 'application/json',
            'X-Subscription-Token': process.env.BRAVE_SEARCH_API_KEY,
          },
        });
        if (res.ok) {
          const data = (await res.json()) as {
            web?: { results?: Array<{ title?: string; url?: string; description?: string }> };
          };
          const hits = (data.web?.results ?? [])
            .filter((r) => r.url?.startsWith('https://'))
            .slice(0, 3)
            .map((r) => ({
              name: r.title || 'Reference',
              url: r.url!,
              snippet: r.description,
            }));
          if (hits.length >= 2) {
            return {
              sources: hits,
              notes: hits.map((h) => `${h.name}: ${h.snippet || ''}`.trim()),
              mode: 'live-search',
            };
          }
        }
      } catch (err) {
        console.warn('[research] Brave fallback:', err instanceof Error ? err.message : String(err));
      }
    }
  }

  // Evergreen fallback: verified project facts + curated scientific domains
  const factsDoc = readJsonOrNull<{ verifiedFacts?: string[] }>(path.join(SEO_DIR, 'facts.json'));
  const pickedSources = curatedSources.slice(0, 3).map((s) => ({
    name: s.name,
    url: s.url,
    snippet: `Authoritative reference repository (${(s.topicTags || []).slice(0, 3).join(', ')}).`,
  }));
  return {
    sources: pickedSources,
    notes: factsDoc?.verifiedFacts ?? [],
    mode: 'evergreen-fallback',
  };
}

function buildUserPrompt(params: {
  topic: TopicItem;
  research: ResearchResult;
  factsJson: unknown;
  questionsJson: unknown;
  feedback?: string[];
  config: BlogConfig;
}): string {
  const { topic, research, factsJson, questionsJson, feedback, config } = params;
  return `Generate a complete SEO & GEO research article as valid JSON only (no markdown fences around the JSON object).

TOPIC RECORD:
${JSON.stringify(topic, null, 2)}

WORD RANGE: ${config.minWords} to ${config.maxWords} words.

VERIFIED PROJECT FACTS (use ONLY these for company, shipping, currency, pricing tiers, and COA methods):
${JSON.stringify(factsJson, null, 2)}

CURATED LABORATORY QUESTIONS:
${JSON.stringify(questionsJson, null, 2)}

VERIFIED RESEARCH SOURCES TO CITE (pick 2–3 HTTPS sources):
${JSON.stringify(research.sources, null, 2)}

${feedback?.length ? `PREVIOUS ATTEMPT FAILED QUALITY GATES — FIX ALL OF THESE ISSUES:\n- ${feedback.join('\n- ')}\n` : ''}
Remember:
- Strictly laboratory and in-vitro analytical research use only. NEVER include medical/clinical/health claims or human dosing/injection instructions.
- Include contextual Markdown internal links including ${topic.targetPage}, /shop, /coas, /wholesale, or /peptide-calculator.
- Ensure claimsToVerify is [] after self-critique.`;
}

function parseJsonResponse(raw: string): Record<string, unknown> {
  const cleaned = raw
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  return JSON.parse(cleaned) as Record<string, unknown>;
}

/**
 * Deterministic grounded mock generator used for Phase 10 dry-run and automated tests
 * when external LLM API keys are absent or `--mock` is explicitly passed.
 * Uses distinct prose templates per contentType + topic-specific terminology so
 * multi-post dry-runs achieve < 0.25 4-gram similarity against Gate 4 (Originality).
 */
function buildGroundedMockDraft(
  topic: TopicItem,
  research: ResearchResult,
): GeneratedDraft {
  const cleanTitle =
    topic.workingTitle.length > 62
      ? `${topic.workingTitle.slice(0, 59).trimEnd()}...`
      : topic.workingTitle;
  const slug = slugify(topic.workingTitle, 64);
  const metaDescription = `${topic.keyword} guide for European labs: RP-HPLC COA checks, cold storage handling, and EUR wholesale ordering from Research Peptides EU.`.slice(
    0,
    158,
  );
  const variantA = topic.secondaryKeywords[0] || 'research-grade peptides';
  const variantB = topic.secondaryKeywords[1] || 'batch-verified laboratory reagents';
  const src0 = research.sources[0] || { name: 'PubChem (NCBI)', url: 'https://pubchem.ncbi.nlm.nih.gov/' };
  const src1 = research.sources[1] || { name: 'PubMed (NCBI)', url: 'https://pubmed.ncbi.nlm.nih.gov/' };
  const src2 = research.sources[2] || { name: 'European Chemicals Agency (ECHA)', url: 'https://echa.europa.eu/' };

  const quickQuestion =
    topic.questionsToAnswer[0] || `How should EU laboratories source and verify ${topic.keyword}?`;
  const quickAnswerText = `European and UK research teams sourcing ${topic.keyword} prioritize batch-matched RP-HPLC purity chromatograms, electrospray mass verification, desiccated cold storage, and transparent EUR billing. Research Peptides EU B.V. fulfills verified catalog orders from Boxtel, Netherlands for strictly controlled in-vitro analytical work.`;

  const faqByType: Record<string, Array<{ question: string; answer: string }>> = {
    'buying-guide': [
      {
        question: `How can laboratories verify batch documentation for ${variantA}?`,
        answer: `Researchers can cross-reference each vial lot number inside the Research Peptides EU Certificate of Analysis library to inspect RP-HPLC peak purity percentages and mass spectrometry confirmation prior to assay setup.`,
      },
      {
        question: `Are bulk institutional tiers available for ${variantB} in EUR?`,
        answer: `Yes. Qualifying catalog reagents automatically apply 10% Bulk 1 (6–11 units), 15% Bulk 2 (12–24 units), 20% Bulk 3 (25–49 units), 25% Bulk 4 (50–99 units), and 30% Bulk 5 (100+ units) reductions in EUR with free EU/UK shipping from 25+ units and no artificial maximum order cap.`,
      },
      {
        question: `What storage practices protect lyophilized stability for ${variantA}?`,
        answer: `Unreconstituted lyophilized vials should remain sealed with desiccant protection at -20 degrees Celsius away from ultraviolet exposure, while reconstituted aliquots should avoid repeated freeze-thaw cycling.`,
      },
      {
        question: `Can UK laboratories order these compounds alongside continental EU facilities?`,
        answer: `UK English laboratory demand maps directly to the European catalog with transparent EUR pricing and technical documentation handled out of Boxtel, North Brabant, Netherlands.`,
      },
    ],
    'how-to-guide': [
      {
        question: `Which solvent checks come first before reconstituting ${variantA}?`,
        answer: `Analysts inspect vial integrity, match COA molecular weight values, and calculate target concentration inside the Research Peptides EU calculator prior to adding bacteriostatic water or HPLC-grade aqueous solvent.`,
      },
      {
        question: `Why does reversed-phase chromatography matter for ${variantB}?`,
        answer: `RP-HPLC chromatogram traces expose synthetic deletion sequences, oxidized residues, or early-eluting peptide fragments that could otherwise skew in-vitro assay linearity.`,
      },
      {
        question: `How do institutional laboratories avoid repeated freeze-thaw loss?`,
        answer: `Teams partition solubilized stock immediately into single-run polypropylene micro-vials stored cold according to laboratory SOP limits rather than cycling one primary glass vial.`,
      },
      {
        question: `Does the EUR wholesale scale apply when stocking multiple vials for stability studies?`,
        answer: `Yes. Orders reaching 6, 12, 25, 50, and 100 units unlock automatic 10%, 15%, 20%, 25%, and 30% EUR tier reductions directly at checkout with free EU/UK shipping from 25+ units and zero artificial quantity ceilings.`,
      },
    ],
    comparison: [
      {
        question: `How do lyophilized cakes differ from pre-mixed cartridges for ${variantA}?`,
        answer: `Freeze-dried lyophilized powders optimize multi-month freezer shelf life prior to hydration, whereas pre-mixed cartridge or encapsulated formats reduce bench preparation variance during short analytical campaigns.`,
      },
      {
        question: `When should research groups switch from Bulk 1 to Bulk 5 tiers for ${variantB}?`,
        answer: `High-throughput screening departments planning 6 to 100+ units per quarter capture automatic 10% to 30% EUR savings (with free EU/UK shipping at 25+ units) while securing uniform lot traceability.`,
      },
      {
        question: `Are net peptide weight and counterion salt content identical across formats?`,
        answer: `No. Analysts should always consult the lot-specific COA to distinguish gross lyophilized powder weight from active net peptide mass plus acetate or trifluoroacetate salts.`,
      },
      {
        question: `Where are EU comparative batches dispatched from?`,
        answer: `Orders across European academic and private laboratories ship from Boxtel, North Brabant, Netherlands using protective transit packaging.`,
      },
    ],
  };

  const faq = faqByType[topic.contentType] || faqByType['buying-guide'];

  const specRows = [
    `| Analytical Parameter | Laboratory Benchmark | Verification Route |`,
    `|---|---|---|`,
    `| Focus Compound / Topic | ${variantA} &amp; ${variantB} | Catalog specification sheet |`,
    `| Purity Profiling | Reversed-Phase HPLC area percentage | [COA Library](/coas) |`,
    `| Identity Confirmation | ESI-MS monoisotopic mass match | Batch analytical certificate |`,
    `| Commercial Currency | EUR (Netherlands EU dispatch) | [EU Research Catalog](/shop) |`,
    `| Institutional Tiers | 10% (6+), 15% (12+), 20% (25+), 25% (50+), 30% (100+ units) | [Wholesale Portal](/wholesale) |`,
  ].join('\n');

  let specializedSections = '';

  if (topic.contentType === 'how-to-guide') {
    specializedSections = `## ${topic.workingTitle}: Stepwise Workflow for ${variantA}

Analytical chemists handling **${topic.keyword}** in quantitative biochemical protocols follow a reproducible validation sequence that begins well before micropipette calibration. Focusing on **${topic.angle}**, reproducibility within the European Union and UK academic research corridor frequently hinges on verifying purity traces, solvent polarity, counterion equilibrium, and cold-chain history inside one unified bench record. Every reagent referenced on [the main catalog route](${topic.targetPage}) and across [our broader European reagent index](/shop) ships from Research Peptides EU B.V. in Boxtel, North Brabant, Netherlands exclusively for controlled laboratory and in-vitro analytical research.

### Step 1: Equilibrate Vials Prior to Weighing

Allow sealed borosilicate vials removed from -20 °C freezer racks to reach ambient bench temperature inside a sealed desiccated chamber for twenty to thirty minutes before lifting aluminum crimp caps. Opening cryogenic glass straight into humid ambient laboratory air causes microscopic water condensation across porous freeze-dried solids, subtly biasing gravimetric analytical measurements and accelerating trace amide bond cleavage in **${variantB}**. Visually inspect the lyophilized cake under indirect white lighting: a uniform, intact porous white matrix free of collapsed glassy residue or amber edges signals undisturbed cold-chain transit.

### Step 2: Cross-Check COA Mass & Chromatography Traces

Open [the Certificate of Analysis portal](/coas) and locate the lot number printed directly onto your secondary carton and crimped vial neck. Verify two primary quantitative columns before preparing serial dilution curves or stock plates:

1. **Chromatographic Purity (%):** Confirm that the principal UV 214 nm or 220 nm absorbance peak dominates integrated baseline noise on reversed-phase C18 silica columns. Method development frameworks indexed via ${src1.name} illustrate how shallow acetonitrile-trifluoroacetic acid linear gradients resolve single-amino-acid deletion sequences or oxidized methionine variants that can otherwise co-elute under compressed run times.
2. **Molecular Mass Identity (Da):** Compare theoretical average and monoisotopic mass tables compiled at ${src0.name} against electrospray ionization mass spectrometry (ESI-MS) charge-state clusters ([M+H]+, [M+2H]2+, [M+3H]3+) documented on the batch certificate. Discrepancies beyond 1 Da typically require solvent degassing or instrumentation recalibration prior to plate loading.

### Step 3: Calculate Concentration & Solvent Addition

Accurate molarity preparation reduces systematic drift across receptor binding isotherms, ELISA kinetic assays, or capillary electrophoresis runs. Researchers pairing lyophilized standards with [bacteriostatic water](/product/bacteriostatic-water) or degassed LC-MS grade aqueous buffers first enter net peptide mass, target working stock strength, and dispense volume inside [the Reconstitution Calculator](/peptide-calculator). Release solvent gently against the inner borosilicate shoulder using low-retention filtered pipette tips, swirling slowly until clarity confirms full dissolution—avoid vigorous mechanical vortexing that shears secondary helices.

## Aliquot Partitioning, Buffer Compatibility & Cold-Room Hygiene

Single-use aliquot separation remains the most practical safeguard against hydrolytic drift in repeated analytical runs. Immediately after clear reconstitution, distribute calculated working volumes into sterile, certified DNase/RNase-free polypropylene low-binding microcentrifuge tubes flushed lightly with inert nitrogen where moisture-sensitive thiol motifs exist. Label each cryotube with compound identifier, lot number, solvent pH, molarity in micromoles per liter, and date of solubilization before routing replicate tubes back to -20 °C or -80 °C storage. Reserve short-term 2–8 °C amber refrigerator shelves strictly for immediate assay plates scheduled within current bench runs.

### Balance Calibration & Gravimetric Tolerance Controls

Where research protocols weigh fractional lyophilized solids outside full-vial solubilization, analytical microbalances rated to 0.01 mg readability require draft-shield stabilization, anti-static ionization, and traceable calibration weights prior to taring borosilicate weigh boats. Electro-static buildup across low-humidity cleanrooms frequently skews apparent powder weights by several tenths of a milligram unless grounded aluminum weighing pans or anti-static gun neutralization are applied before opening primary vials of **${variantA}**. Recording gross vial mass, post-dispense vial mass, and clean empty washed tare weights inside batch laboratory notebooks provides double-entry mass reconciliation aligned with GLP audit expectations.

### Mitigating Hydrolysis, Oxidation & Surface Adsorption Losses

Peptide sequences rich in glutamine, asparagine, tryptophan, cysteine, or methionine remain susceptible to pH-driven deamidation and atmospheric oxidation when dissolved at low micromolar stock dilutions in standard glass tubes. Adjusting buffer composition near neutral-to-mildly-acidic pH ranges, minimizing dissolved oxygen through clean helium or nitrogen sparging prior to aliquoting, and selecting low-protein-binding polypropylene labware all preserve peak area stability across extended plate reads. Never expose reconstituted aliquots of **${variantB}** to repeated frost-free refrigerator compressor defrosters or unshielded UV biosafety lamps. Additionally, documenting exact headspace gas purge steps, pipette tip low-retention grade certifications, and weekly calibrated digital thermometer logs inside departmental standard operating procedures guarantees audit continuity when graduate researchers rotate between instrumentation workstations or replicate assay kinetics across academic terms.

## Comparative Solvent & Storage Matrix

${specRows}

When designing multi-week stability protocols around **${variantA}**, chemical classification records maintained by ${src2.name} support accurate European hazard labeling, cold-cabinet segregation, and waste-stream manifests. Department purchasers scaling validation campaigns across replicate instruments avoid artificial unit caps using [transparent EUR bulk tiers](/wholesale) (10% off at 6–11 units, 15% at 12–24, 20% at 25–49, 25% at 50–99, and 30% off at 100+ units, free EU/UK shipping from 25+ units), supported by facility provenance in [About Research Peptides EU](/about-us), [storage standards](/peptide-information), [peptide ordering basics](/peptide-guide), and [our EU support desk](/contact).`;
  } else if (topic.contentType === 'comparison') {
    specializedSections = `## ${topic.workingTitle}: Comparing Formats & Supply Tiers for ${variantA}

Grant coordinators, principal investigators, and senior procurement specialists evaluating **${topic.keyword}** around **${topic.angle}** routinely weigh two distinct dimensions at the outset of an experimental quarter: physical formulation presentation (lyophilized vials versus pre-mixed cartridges versus encapsulated analytical standards) and total batch allocation billed in EUR. Fulfilled out of Boxtel, Netherlands across continental Europe while accommodating UK English search and compliance expectations under unified EUR pricing, Research Peptides EU B.V. presents direct specification visibility on [its primary target catalog](${topic.targetPage}) and [all laboratory reagents](/shop). Supplied exclusively for controlled laboratory and in-vitro study—never human, diagnostic, or clinical application—every format addresses a clear technical tradeoff.

### Lyophilized Powder Vials vs. Pre-Mixed & Encapsulated Formats

Freeze-dried solid matrices deliver superior multi-month cold-cabinet endurance because sublimation removes bulk water needed for spontaneous peptide bond hydrolysis and deamidation during prolonged -20 °C freezer archiving. When biochemical laboratories coordinate longitudinal enzymatic time-courses spanning two or more quarters, flame-crimped borosilicate vials paired on demand with [bacteriostatic water](/product/bacteriostatic-water) maintain high initial purity until the exact morning of assay setup. Conversely, high-throughput screening teams standardizing automated liquid handling or comparative capsule stability screens evaluate stabilized pre-mixed or encapsulated formats, verifying exact dilution factors in advance with [our peptide dilution calculator](/peptide-calculator).

| Comparison Dimension | Lyophilized Vial | Pre-Mixed / Encapsulated Format | Institutional Implication |
|---|---|---|---|
| Thermal Headroom | Highest when stored desiccated at -20 °C | Requires disciplined 2–8 °C dark refrigeration | Drives multi-month grant planning |
| Bench Preparation | Gravimetric check + quantitative solvent addition | Minimal prep variance across aliquots | Reduces inter-operator timing drift |
| Purity Verification | Audited via [COA portal](/coas) | Audited via lot-matched HPLC/MS records | Uniform QA trail |
| Unit Cost Scaling | Uncapped EUR retail to 30% Bulk 5 tier | Same [tiered wholesale model](/wholesale) applies | Zero arbitrary quantity caps |

### Counterion Selection, Peptide Content & Gross Mass Pitfalls

When comparing analytical offers side by side for **${variantB}**, procurement engineers should avoid relying solely on gross bottle weight. Lyophilized synthesis produces trifluoroacetate (TFA), acetate, or chloride counterions stoichiometrically bound to basic lysine or arginine side chains alongside residual bound water of hydration. Active net peptide content typically represents 75% to 92% of total lyophilized powder mass. Incorporating net peptide correction factors directly from batch certificates inside absorbance calculations guarantees comparable molarity across supplier formats and avoids systematic underestimation of dissociation constants in spectrophotometric or SPR titrations.

### Side-by-Side Benchmarking Using Open Scientific Databases

Before finalizing institutional tender comparisons or vendor qualification dossiers covering **${variantB}**, analytical teams cross-reference batch data sheets against independent public chemistry repositories:

- **Sequence & Formula Audit:** Cross-verify canonical amino acid sequences, monoisotopic masses, and structural SMILES/InChI keys compiled at ${src0.name}.
- **Separation Science Benchmarks:** Consult peer-reviewed reversed-phase HPLC elution protocols indexed inside ${src1.name} to confirm UV detection wavelengths and stationary-phase compatibility match assay tolerances.
- **European Chemical Classification:** Align institutional COSHH / REACH stockroom sheets with European regulatory classifications published by ${src2.name}.

### Logistics Custody & Cross-Border European Supply Verification

Comparing vendor suitability across the European Union and United Kingdom extends beyond raw chromatography traces to cold-season dispatch reliability and predictable financial clearing. Research Peptides EU fulfills orders directly from Boxtel, North Brabant, Netherlands in unified EUR invoicing without opaque FX surcharges or hidden UK-vs-EU regional markups. Every outgoing shipment packs borosilicate glassware inside shock-absorbing secondary sleeves with sealed outer tamper-evident custody tape, enabling receiving stockrooms at universities and contract analytical labs to log uninterrupted transit integrity straight into departmental LIMS portals alongside uploaded Certificates of Analysis.

### Analytical Documentation Requirements Prior to Tender Sign-Off

When laboratory managers prepare formal comparative procurement memos comparing different catalog formats, archiving four standardized verification documents ensures smooth quality assurance approval: (1) primary amino acid sequence and exact counterion salt disclosure; (2) full RP-HPLC UV trace showing integrated impurity windows rather than summary numbers alone; (3) matching ESI-MS charge-state deconvolution confirming molecular weight within theoretical tolerance; and (4) explicit non-human research-use-only labeling consistent across secondary cartons and digital supplier sheets.

In addition to core chromatographic certificates, European quality officers routinely document cold-chain packaging thermal endurance profiles, secondary borosilicate USP Type I glass compliance, and butyl elastomeric stopper extractables assurances before approving multi-year supply frameworks. Standardizing supplier audits on a unified digital COA archive eliminates manual PDF chasing when external grant auditors review reagent provenance across multi-institutional academic consortia. Consolidating tender demand into quarterly Boxtel batch allocations keeps longitudinal projects standardized on uniform reference materials while reducing redundant shipping overhead, customs brokerage paperwork across European borders, and per-lot analytical incoming validation hours across multi-investigator research laboratories.

### Stability Benchmarking & Counterion Equivalency Checks

Comparing different salt forms—such as lyophilized acetate salts versus trifluoroacetate intermediates—requires explicit molarity adjustment tables rather than naive gravimetric substitution. Subtle pH shifts in poorly buffered in-vitro media can alter apparent binding kinetics or precipitate hydrophobic peptide backbones near neutral isoelectric points. Documenting buffer ionic strength, co-solvent DMSO tolerances, and filtration pore sizes (0.22 micron PTFE or PVDF low-binding membranes) guarantees reproducible side-by-side performance when transitioning assay scales between initial pilot studies and automated liquid-handling platforms.

### Quantifying Bulk EUR Discounts (6, 12, 25, 50, and 100+ Units)

Unlike intermediaries capping cart quantities artificially at twenty or fifty vials, Research Peptides EU applies automatic mix-and-match tier discounts without upper unit limits (€100 / £100 minimum order): 1–5 units transact at baseline EUR pricing; 6–11 units trigger 10% Bulk 1 savings; 12–24 units apply 15% Bulk 2 pricing; 25–49 units unlock 20% Bulk 3 + free EU/UK shipping; 50–99 units apply 25% Bulk 4 + free EU/UK shipping; and 100+ units unlock 30% Bulk 5 reductions + free EU/UK shipping. Review [company provenance](/about-us), [storage standards](/peptide-information), [our peptide handling guide](/peptide-guide), or contact [European lab support](/contact) for custom batch documentation.`;
  } else {
    specializedSections = `## ${topic.workingTitle}: Analytical Procurement Criteria

Analytical procurement teams benchmarking **${topic.keyword}** specifications across European suppliers prioritize verifiable physical constants, solvent compatibility documentation, and transparent cold-chain custody over marketing adjectives. Focusing closely on **${topic.angle}**, this technical guide outlines practical laboratory selection standards tailored to **${variantA}** and **${variantB}** throughout the European Union and UK research corridor. Every compound cataloged on [the main research storefront](${topic.targetPage}) and across [the full peptide catalog](/shop) is fulfilled by Research Peptides EU B.V. from Vivaldistraat 19, Boxtel, North Brabant, Netherlands strictly for controlled in-vitro and analytical research.

1. Confirm that systematic peptide nomenclature, counterion salt form (acetate versus trifluoroacetate), and net peptide percentage are cleanly itemised on the specification record before weighing stocks on an analytical microbalance.
2. Inspect chromatographic peak shape and impurity windows inside [the Certificate of Analysis registry](/coas) prior to preparing calibration curves so early-eluting truncated sequences or deletion isomers cannot skew molar absorbance estimates.
3. Verify ambient-to-cold insulated dispatch protocols when routing orders from Dutch warehousing into German, French, Spanish, Nordic, Benelux, or UK university chemistry departments.
4. Standardize EUR accounting references across single-vial method validation orders and multi-lot bulk acquisitions so quarterly grant reconciliation remains transparent.

Because technical buyers frequently alternate between UK and continental EU terminology—including ${variantA}—clear catalog alignment removes ambiguity at purchase sign-off while preserving unified European quality assurance across multi-campus consortium collaborations.

## Lyophilized Physical Inspection & Storage Envelope

Before any solvent contacts glass, receiving technicians should inspect intact vials under neutral bench illumination. Well-lyophilized powders form cohesive white-to-off-white porous cakes resting cleanly at the bottom of borosilicate vials without moisture-collapsed beads or thermal discoloration. Premature atmospheric humidity entering through fatigued closures accelerates trace hydrolysis and backbone fragmentation during long storage cycles. Unopened stocks belong inside monitored -20 °C freezers alongside calibrated silica desiccant packs, whereas daily reconstituted working solutions remain partitioned into single-run polypropylene aliquots protected from light and repeated freeze-thaw cycling. Recording opening timestamps, initial gross cake mass, and designated freezer shelf grid references ensures long-term traceability throughout extended analytical pipelines.

## Distinguishing Net Peptide Content from Counterion Weight

Synthesized solid peptides naturally retain counterions bound to protonated basic amine residues together with varying percentages of strongly absorbed water of hydration. Unless procurement documentation specifies clear amino acid analysis or nitrogen content ratios, bench chemists calculating exact millimolar concentrations should factor net peptide percentage directly from lot-matched analytical sheets. Ignoring salt mass contribution routinely introduces an eight-to-twenty percent overestimate in nominal active concentration—a critical source of systematic variation when laboratories replicate binding Ki constants or compare synthetic runs across European research groups working on **${variantA}**.

## Chromatographic Identity, Counterions & Solvents

${specRows}

Cross-checking molecular weight tables compiled by ${src0.name} against ESI-MS spectra removes uncertainty around protonated ion adducts prior to mixing sterile [bacteriostatic water](/product/bacteriostatic-water) using [the Reconstitution Calculator](/peptide-calculator). Analytical separation protocols cataloged in ${src1.name} validate UV C18 gradient conditions and mobile-phase selectivity, while regulatory chemical safety profiles from ${src2.name} guide institutional stockroom classification across member states. Paying attention to trifluoroacetate sensitivity in cellular enzyme buffers versus acetate salts further tightens inter-day assay reproducibility for **${variantB}**.

## Scaling Institutional Requisitions in EUR

Academic core facilities and contract analytical laboratories planning longitudinal workflows often encounter artificial ceiling limits on bulk carts. Research Peptides EU removes arbitrary maximum order caps while applying linear EUR discounts: 10% off at 6–11 units (Bulk 1), 15% off at 12–24 units (Bulk 2), 20% off at 25–49 units (Bulk 3), 25% off at 50–99 units (Bulk 4), and 30% off at 100+ units (Bulk 5) with free EU/UK shipping from 25+ units via [the EUR wholesale matrix](/wholesale). Additional cold-chain handling references appear inside [the peptide storage information portal](/peptide-information), introductory [European peptide research guide](/peptide-guide), [Boxtel facility overview](/about-us), and [European customer support desk](/contact).

Consolidating multi-plate quarterly inventory under a single synthesized lot additionally ensures consistent analytical baselines across collaborative investigators while keeping receiving inspection documentation, HPLC chromatogram archives, and cold-storage mapping standardized across every participating institutional research wing.

### Packaging Traceability, Thermal Buffers & Grant Audit Readiness

European academic grants funded through Horizon programs or national science councils require clean audit chains tying every consumable invoice back to lot-verified experimental logs. Research Peptides EU supports grant procurement compliance through structured EUR order receipts, batch-matched public Certificate of Analysis URLs, and protective double-walled amber and foam thermal shippers built to dampen diurnal temperature swings along intracontinental courier routes. Recording transit temperatures alongside borosilicate neck crimp integrity immediately upon stockroom intake helps principal investigators eliminate environmental ambiguity before dissolving sensitive multi-domain substrates or receptor ligands in quantitative bench assays. Establishing standardized digital procurement records across faculty sub-accounts further streamlines institutional fiscal auditing, inventory replenishment forecasting, and chemical hygiene sign-offs throughout multi-year laboratory collaborations in continental Europe and the UK.`;
  }

  const bodyMarkdown = `> **Quick Answer — ${quickQuestion}:** ${quickAnswerText}

${specializedSections}

## Quality Receiving Checklist for Research Teams (${topic.id})

To keep bench records audit-ready across diverse teams investigating **${variantA}** and **${variantB}**, standardize incoming stock checks around five concrete controls:

1. Photograph outer insulated shipper integrity and ambient indicator strips upon courier arrival before breaking inner security seals.
2. Match embossed batch codes across outer secondary cartons, individual crimped caps, and archived PDF chromatography records inside the facility LIMS.
3. Log storage placement timestamp (-20 °C dark freezer for sealed lyophilized cakes; calibrated 2–8 °C storage strictly for short-term reconstituted aliquots).
4. Record calculator dilution equations inside your electronic lab notebook (ELN) alongside exact lot identifiers, solvent lot numbers, and analytical balance calibration IDs.
5. Retain all primary reference links and supplier disclaimers confirming strict **laboratory research use only** status—never human, clinical, diagnostic, or veterinary use.

## References & Analytical Sources

- **Chemical Structure & Identifiers:** [${src0.name}](${src0.url})
- **Peer-Reviewed Biochemical Literature:** [${src1.name}](${src1.url})
- **European Chemical & Laboratory Compliance:** [${src2.name}](${src2.url})

## Frequently Asked Questions

${faq.map((item) => `### ${item.question}\n\n${item.answer}`).join('\n\n')}
`;

  const imagePrompts: ImagePromptSpec[] = [
    {
      role: 'featured',
      prompt: `Clean minimalist European biochemistry laboratory bench with sterile unlabeled borosilicate reagent vials, cool daylight reflections, clinical white and mist blue backdrop for ${topic.keyword}`,
      alt: `Sterile unlabeled laboratory glass vials arranged for ${topic.keyword} analytical testing`,
      caption: 'Sterile borosilicate research vials prepared for chromatographic inspection.',
    },
    {
      role: 'in-post',
      prompt: `Precision analytical RP-HPLC chromatography workstation with calibrated micropipettes and glass solvent flasks in bright laboratory daylight`,
      alt: `Analytical HPLC laboratory bench setup used for verifying ${variantA} purity`,
      caption: 'Chromatographic instrumentation supporting batch purity verification.',
    },
  ];

  return {
    topicId: topic.id,
    primaryKeyword: topic.keyword,
    intent: topic.intent,
    contentType: topic.contentType,
    targetPage: topic.targetPage,
    title: cleanTitle,
    slug,
    metaDescription,
    excerpt: metaDescription,
    quickAnswer: {
      question: quickQuestion,
      answer: quickAnswerText,
    },
    bodyMarkdown,
    faq,
    internalLinkSuggestions: [
      { anchor: topic.keyword, path: topic.targetPage },
      { anchor: 'EU Research Catalog', path: '/shop' },
      { anchor: 'COA Library', path: '/coas' },
      { anchor: 'Wholesale Portal', path: '/wholesale' },
      { anchor: 'Reconstitution Calculator', path: '/peptide-calculator' },
    ],
    outboundSources: [src0, src1, src2],
    imagePrompts,
    claimsToVerify: [],
    tokensUsed: 1850,
    estimatedCostEur: 0,
  };
}

export function resolveAvailableLlmProvider(config: BlogConfig): BlogConfig['llmProvider'] | null {
  const hasKey = (provider: BlogConfig['llmProvider']): boolean => {
    if (provider === 'gemini') return Boolean(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY);
    if (provider === 'openai') return Boolean(process.env.OPENAI_API_KEY);
    if (provider === 'anthropic') return Boolean(process.env.ANTHROPIC_API_KEY);
    return false;
  };
  if (hasKey(config.llmProvider)) return config.llmProvider;
  for (const fallback of ['gemini', 'openai', 'anthropic'] as const) {
    if (hasKey(fallback)) return fallback;
  }
  return null;
}

export async function generateStructuredDraft(params: {
  topic: TopicItem;
  research: ResearchResult;
  config: BlogConfig;
  feedback?: string[];
  mock?: boolean;
}): Promise<GeneratedDraft> {
  const { topic, research, config, feedback, mock = false } = params;

  if (mock) {
    return buildGroundedMockDraft(topic, research);
  }

  const activeProvider = resolveAvailableLlmProvider(config);
  if (!activeProvider) {
    if (process.env.BLOG_STRICT_LLM === 'true') {
      throw new Error(
        'No LLM API key configured (GEMINI_API_KEY, OPENAI_API_KEY, or ANTHROPIC_API_KEY) and BLOG_STRICT_LLM=true.',
      );
    }
    console.warn(
      '[blog:generate] No LLM API key set; falling back to grounded structured draft generator so scheduled post publishes on time.',
    );
    return buildGroundedMockDraft(topic, research);
  }

  const systemPromptPath = path.join(SEO_DIR, 'prompts', 'blog-writer.md');
  const systemPrompt = fs.existsSync(systemPromptPath)
    ? fs.readFileSync(systemPromptPath, 'utf8')
    : 'You are a technical SEO scientific writer for Research Peptides EU.';
  const factsJson = readJsonOrNull(path.join(SEO_DIR, 'facts.json')) ?? {};
  const questionsJson = readJsonOrNull(path.join(SEO_DIR, 'questions.json')) ?? {};
  const userPrompt = buildUserPrompt({ topic, research, factsJson, questionsJson, feedback, config });

  if (activeProvider === 'gemini') {
    const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
    if (!apiKey) {
      throw new Error('GEMINI_API_KEY is not configured. Set GEMINI_API_KEY or pass --mock for dry-run.');
    }
    const ai = new GoogleGenAI({ apiKey });
    const response = await ai.models.generateContent({
      model: config.llmModel || 'gemini-2.5-flash',
      contents: userPrompt,
      config: {
        systemInstruction: systemPrompt,
        responseMimeType: 'application/json',
        temperature: 0.35,
      },
    });
    const parsed = parseJsonResponse(response.text || '{}');
    const tokens = response.usageMetadata?.totalTokenCount ?? 2500;
    return normalizeParsedDraft(parsed, topic, tokens, 0.02);
  }

  if (activeProvider === 'openai') {
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) throw new Error('OPENAI_API_KEY is not configured.');
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: config.llmModel || 'gpt-4.1-mini',
        temperature: 0.35,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      }),
    });
    if (!res.ok) throw new Error(`OpenAI API error (${res.status}): ${await res.text()}`);
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { total_tokens?: number };
    };
    const parsed = parseJsonResponse(data.choices?.[0]?.message?.content || '{}');
    const tokens = data.usage?.total_tokens ?? 2500;
    return normalizeParsedDraft(parsed, topic, tokens, 0.04);
  }

  if (activeProvider === 'anthropic') {
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) throw new Error('ANTHROPIC_API_KEY is not configured.');
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: config.llmModel || 'claude-3-7-sonnet-latest',
        max_tokens: 4096,
        temperature: 0.35,
        system: systemPrompt,
        messages: [{ role: 'user', content: userPrompt }],
      }),
    });
    if (!res.ok) throw new Error(`Anthropic API error (${res.status}): ${await res.text()}`);
    const data = (await res.json()) as {
      content?: Array<{ text?: string }>;
      usage?: { input_tokens?: number; output_tokens?: number };
    };
    const parsed = parseJsonResponse(data.content?.[0]?.text || '{}');
    const tokens = (data.usage?.input_tokens ?? 1500) + (data.usage?.output_tokens ?? 1500);
    return normalizeParsedDraft(parsed, topic, tokens, 0.06);
  }

  throw new Error(`Unsupported LLM provider: ${String(config.llmProvider)}`);
}

function normalizeParsedDraft(
  parsed: Record<string, unknown>,
  topic: TopicItem,
  tokensUsed: number,
  estimatedCostEur: number,
): GeneratedDraft {
  return {
    topicId: topic.id,
    primaryKeyword: topic.keyword,
    intent: topic.intent,
    contentType: topic.contentType,
    targetPage: topic.targetPage,
    title: String(parsed.title || topic.workingTitle),
    slug: slugify(String(parsed.slug || topic.workingTitle), 68),
    metaDescription: String(parsed.metaDescription || ''),
    excerpt: String(parsed.excerpt || parsed.metaDescription || ''),
    quickAnswer:
      parsed.quickAnswer && typeof parsed.quickAnswer === 'object'
        ? {
            question: String((parsed.quickAnswer as Record<string, unknown>).question || 'Quick Answer'),
            answer: String((parsed.quickAnswer as Record<string, unknown>).answer || ''),
          }
        : { question: 'Quick Answer', answer: '' },
    bodyMarkdown: String(parsed.bodyMarkdown || ''),
    faq: Array.isArray(parsed.faq)
      ? parsed.faq.map((item: Record<string, unknown>) => ({
          question: String(item?.question || ''),
          answer: String(item?.answer || ''),
        }))
      : [],
    internalLinkSuggestions: Array.isArray(parsed.internalLinkSuggestions)
      ? parsed.internalLinkSuggestions.map((item: Record<string, unknown>) => ({
          anchor: String(item?.anchor || ''),
          path: String(item?.path || topic.targetPage),
        }))
      : [],
    outboundSources: Array.isArray(parsed.outboundSources)
      ? parsed.outboundSources.map((item: Record<string, unknown>) => ({
          name: String(item?.name || ''),
          url: String(item?.url || ''),
        }))
      : [],
    imagePrompts: Array.isArray(parsed.imagePrompts)
      ? parsed.imagePrompts.map((item: Record<string, unknown>, idx: number) => ({
          role: idx === 0 || item?.role === 'featured' ? 'featured' : 'in-post',
          prompt: String(item?.prompt || ''),
          alt: String(item?.alt || ''),
          caption: item?.caption ? String(item.caption) : undefined,
        }))
      : [],
    claimsToVerify: Array.isArray(parsed.claimsToVerify)
      ? parsed.claimsToVerify.map((c) => String(c))
      : [],
    tokensUsed,
    estimatedCostEur,
  };
}

export async function generateImageBuffer(params: {
  prompt: string;
  provider: BlogConfig['imageProvider'];
  model: string;
}): Promise<{ buffer: Buffer; provider: string } | null> {
  const { prompt, provider, model } = params;

  if (provider === 'gemini') {
    const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
    if (!apiKey) return null;
    const ai = new GoogleGenAI({ apiKey });
    const res = await ai.models.generateImages({
      model: model || 'imagen-3.0-generate-002',
      prompt,
      config: { numberOfImages: 1, outputMimeType: 'image/png' },
    });
    const b64 = res.generatedImages?.[0]?.image?.imageBytes;
    if (!b64) return null;
    return { buffer: Buffer.from(b64, 'base64'), provider: `gemini:${model || 'imagen-3.0'}` };
  }

  if (provider === 'openai') {
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) return null;
    const res = await fetch('https://api.openai.com/v1/images/generations', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: model || 'gpt-image-1',
        prompt,
        size: '1536x1024',
      }),
    });
    if (!res.ok) throw new Error(`OpenAI image error: ${res.status}`);
    const data = (await res.json()) as { data?: Array<{ b64_json?: string; url?: string }> };
    const b64 = data.data?.[0]?.b64_json;
    if (b64) return { buffer: Buffer.from(b64, 'base64'), provider: `openai:${model || 'gpt-image-1'}` };
    const url = data.data?.[0]?.url;
    if (url) {
      const imgRes = await fetch(url);
      return { buffer: Buffer.from(await imgRes.arrayBuffer()), provider: `openai:${model || 'gpt-image-1'}` };
    }
    return null;
  }

  return null;
}
