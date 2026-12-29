/**
 * Shared prompt pieces for AI-written Fair Notes (Organize Fair and
 * "New page from source").
 */

export type OrganizeFairMode =
  | "coach"
  | "auto"
  | "table"
  | "memory_map"
  | "cheat_sheet";

export const FAIR_MODE_GUIDANCE: Record<OrganizeFairMode, string> = {
  coach:
    "COACH MODE: the learner will write the Fair Notes themselves, because rewriting in their own words is how they learn. Do NOT write the content, facts, definitions or answers. Build an outline only: an <h2> for each main topic in the rough notes (in a sensible teaching order), and under each heading 1-3 short guiding prompts as <blockquote><p>...</p></blockquote> (e.g. 'In your own words, what is X and why does it matter?', 'Give one example of Y', 'How is A different from B?'), followed by an empty <p></p> where they will write. Point out gaps the rough notes do not cover as a final <h2>Check yourself</h2> with prompts. Do not use <mark>. Return an empty memoryMap ({}).",
  auto: "Choose the clearest structure: concise headings, bullet points, a <table> if comparing concepts/rules/steps, <blockquote> for critical rules, and <mark> around key recall phrases.",
  table:
    "Prioritize building a clear, well-structured HTML <table><thead><tr><th>...</th></tr></thead><tbody><tr><td>...</td></tr></tbody></table> summarizing comparisons, rules, inputs/outputs, or trade-offs, supported by brief headings and <mark> highlights.",
  memory_map:
    "Produce a rich, detailed memoryMap JSON tree (center topic + 3-5 colored branches with concise child nodes) AND a clean structured fairHtml summary with <h2>, bullets, and <mark> recall highlights.",
  cheat_sheet:
    "Produce a crisp step-by-step Cheat Sheet using numbered <ol> procedures, <ul data-type=\"taskList\"><li data-type=\"taskItem\" data-checked=\"false\"><p>...</p></li></ul> verification checklists, <blockquote> warnings, and <mark> highlights.",
};

export function isOrganizeFairMode(value: unknown): value is OrganizeFairMode {
  return typeof value === "string" && value in FAIR_MODE_GUIDANCE;
}

/** JSON schema + HTML rules; `intro` is the first line (the AI's role). */
export function buildFairSystemPrompt(intro: string, extraRules: string[] = []): string {
  return [
    intro,
    "Respond ONLY with valid JSON matching this exact schema:",
    "{",
    '  "fairHtml": "<h2>...</h2>...",',
    '  "memoryMap": {',
    '    "center": "Main Topic",',
    '    "branches": [',
    '      { "title": "Branch Name", "color": "amber|blue|green|rose", "nodes": ["point 1", "point 2"] }',
    "    ]",
    "  }",
    "}",
    "Rules for fairHtml:",
    "- Use ONLY clean semantic HTML compatible with TipTap: <h2>, <h3>, <p>, <ul>, <ol>, <li>, <ul data-type=\"taskList\"><li data-type=\"taskItem\" data-checked=\"false\"><p>...</p></li></ul>, <table><thead><tr><th>...</th></tr></thead><tbody><tr><td>...</td></tr></tbody></table>, <blockquote><p>...</p></blockquote>, <strong>, <em>, <mark>, <code>.",
    "- Wrap high-value recall terms, definitions, formulas, and key answers in <mark>...</mark> so active recall Cover & Reveal works immediately.",
    "- Never include <script>, <style>, inline event handlers, or markdown syntax inside fairHtml.",
    "- Stay faithful to the user's notes; clarify and structure without inventing unrelated fluff.",
    ...extraRules,
    "Rules for memoryMap:",
    "- Keep center concise (2-6 words), 2-5 branches with color in {amber, blue, green, rose}, and 2-5 short, scannable nodes per branch.",
  ].join("\n");
}
