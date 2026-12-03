export type NewsletterParagraphConversion = {
  value: string;
  total: number;
  converted: number;
};

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Makes every GrapesJS <p> component rich-text editable while preserving the
 * rest of the project data verbatim when no conversion is needed.
 */
export function convertNewsletterParagraphsInDesignJson(
  designJson: string,
): NewsletterParagraphConversion {
  const project = JSON.parse(designJson) as unknown;
  let total = 0;
  let converted = 0;

  const visit = (value: unknown): void => {
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }
    if (!isRecord(value)) return;

    if (typeof value.tagName === 'string' && value.tagName.toLowerCase() === 'p') {
      total += 1;
      if (value.type !== 'text') {
        value.type = 'text';
        converted += 1;
      }
    }

    Object.values(value).forEach(visit);
  };

  visit(project);
  return {
    value: converted ? JSON.stringify(project) : designJson,
    total,
    converted,
  };
}

const OPEN_PARAGRAPH_TAG =
  /<p(?=[\s>])(?:[^>"']|"[^"]*"|'[^']*')*>/gi;
const GRAPES_TYPE_ATTRIBUTE =
  /\sdata-gjs-type\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/i;
const TEXT_TYPE_ATTRIBUTE = /\sdata-gjs-type\s*=\s*(?:"text"|'text'|text)(?=[\s>])/i;

/**
 * Marks paragraphs in legacy HTML for GrapesJS parsing. data-gjs-* attributes
 * are consumed as component properties by GrapesJS rather than kept as email
 * element attributes after the next editor export.
 */
export function markNewsletterHtmlParagraphsAsText(
  html: string,
): NewsletterParagraphConversion {
  let total = 0;
  let converted = 0;
  const value = html.replace(OPEN_PARAGRAPH_TAG, (tag) => {
    total += 1;
    if (TEXT_TYPE_ATTRIBUTE.test(tag)) return tag;
    converted += 1;
    if (GRAPES_TYPE_ATTRIBUTE.test(tag)) {
      return tag.replace(GRAPES_TYPE_ATTRIBUTE, ' data-gjs-type="text"');
    }
    return tag.replace(/^<p/i, (prefix) => `${prefix} data-gjs-type="text"`);
  });

  return { value, total, converted };
}
