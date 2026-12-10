export interface ParsedLineFlexPreview {
  altText: string;
  title: string;
  subtitle?: string;
  price?: string;
  location?: string;
  specs?: string;
  images: string[];
  uri?: string;
  badgeCount?: number;
}

function collectFlexNodes(
  node: any,
  out: { images: string[]; texts: string[]; uris: string[] },
) {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const item of node) collectFlexNodes(item, out);
    return;
  }

  if (node.type === "image" && typeof node.url === "string" && node.url.startsWith("http")) {
    if (!out.images.includes(node.url)) {
      out.images.push(node.url);
    }
  }
  if (node.type === "text" && typeof node.text === "string") {
    const trimmed = node.text.trim();
    if (trimmed) out.texts.push(trimmed);
  }
  if (node.action?.type === "uri" && typeof node.action.uri === "string" && node.action.uri.startsWith("http")) {
    if (!out.uris.includes(node.action.uri)) {
      out.uris.push(node.action.uri);
    }
  }

  if (node.header) collectFlexNodes(node.header, out);
  if (node.hero) collectFlexNodes(node.hero, out);
  if (node.body) collectFlexNodes(node.body, out);
  if (node.footer) collectFlexNodes(node.footer, out);
  if (node.contents) collectFlexNodes(node.contents, out);
}

/**
 * Parse a legacy/raw LINE Flex Message JSON string stored in `communications_hub_v3.content`
 * so the CRM inbox renders a clean property card instead of raw JSON text.
 */
export function parseRawLineFlexMessage(content: unknown): ParsedLineFlexPreview | null {
  if (typeof content !== "string") return null;
  const trimmed = content.trim();
  if (!trimmed.startsWith("{") || !trimmed.endsWith("}")) return null;
  if (!trimmed.includes('"type"') || (!trimmed.includes('"flex"') && !trimmed.includes('"bubble"') && !trimmed.includes('"carousel"'))) {
    return null;
  }

  let parsed: any;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return null;
  }

  if (!parsed || typeof parsed !== "object") return null;

  let root: any = null;
  let altText = "";
  let badgeCount: number | undefined;

  if (parsed.type === "flex" && parsed.contents) {
    altText = typeof parsed.altText === "string" ? parsed.altText.trim() : "";
    if (parsed.contents.type === "carousel" && Array.isArray(parsed.contents.contents) && parsed.contents.contents.length > 0) {
      root = parsed.contents.contents[0];
      badgeCount = parsed.contents.contents.length;
    } else {
      root = parsed.contents;
    }
  } else if (parsed.type === "bubble") {
    root = parsed;
  } else if (parsed.type === "carousel" && Array.isArray(parsed.contents) && parsed.contents.length > 0) {
    root = parsed.contents[0];
    badgeCount = parsed.contents.length;
  } else {
    return null;
  }

  const headerOut = { images: [] as string[], texts: [] as string[], uris: [] as string[] };
  if (root.header) collectFlexNodes(root.header, headerOut);

  const allOut = { images: [] as string[], texts: [] as string[], uris: [] as string[] };
  collectFlexNodes(root, allOut);

  const title =
    headerOut.texts[0] ||
    altText.replace(/^แชร์ทรัพย์:\s*/i, "").trim() ||
    allOut.texts[0] ||
    "Flex Message";

  const subtitle = headerOut.texts.length > 1 ? headerOut.texts.slice(1).join(" • ") : undefined;

  const bodyTexts = allOut.texts.filter((t) => !headerOut.texts.includes(t));

  const price = bodyTexts.find((t) => /[฿]|บาท|\/เดือน|\/mo|THB/i.test(t));

  const locationIdx = bodyTexts.findIndex((t) => t.startsWith("📍"));
  let location: string | undefined;
  if (locationIdx !== -1) {
    const locToken = bodyTexts[locationIdx].replace(/^📍\s*/, "").trim();
    location = locToken || bodyTexts[locationIdx + 1];
  }

  const specTokens = bodyTexts.filter((t) => /^(🛏️?|🚿|📐|🛁|🚗)/.test(t));
  const specs = specTokens.length > 0 ? specTokens.join("  •  ") : undefined;

  return {
    altText: altText || title,
    title,
    subtitle,
    price,
    location,
    specs,
    images: allOut.images.slice(0, 4),
    uri: allOut.uris[0],
    badgeCount,
  };
}

/**
 * Format message content for compact single-line sidebar previews.
 */
export function formatMessagePreview(content: unknown): string {
  if (typeof content !== "string") return "";
  const flex = parseRawLineFlexMessage(content);
  if (flex) {
    return `🏠 ${flex.altText || flex.title}`;
  }
  return content;
}
