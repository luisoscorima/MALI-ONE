import assert from 'node:assert/strict';
import test from 'node:test';
import {
  convertNewsletterParagraphsInDesignJson,
  markNewsletterHtmlParagraphsAsText,
} from '../../../../packages/shared/src/newsletter-paragraph-components';

test('converts only paragraph components that are not already text', () => {
  const input = JSON.stringify({
    pages: [{ frames: [{ component: {
      tagName: 'body',
      components: [
        { tagName: 'p', type: '', components: [{ type: 'textnode', content: 'Uno' }] },
        { tagName: 'P', type: 'default', components: [{ type: 'textnode', content: 'Dos' }] },
        { tagName: 'p', type: 'text', components: [{ type: 'textnode', content: 'Tres' }] },
        { tagName: 'div', type: 'default' },
      ],
    } }] }],
  });

  const result = convertNewsletterParagraphsInDesignJson(input);
  assert.equal(result.total, 3);
  assert.equal(result.converted, 2);
  const parsed = JSON.parse(result.value);
  const components = parsed.pages[0].frames[0].component.components;
  assert.deepEqual(components.map((item: { type: string }) => item.type), [
    'text',
    'text',
    'text',
    'default',
  ]);
});

test('returns the exact design JSON when all paragraphs are already text', () => {
  const input = '{"tagName":"p","type":"text","components":[]}';
  assert.deepEqual(convertNewsletterParagraphsInDesignJson(input), {
    value: input,
    total: 1,
    converted: 0,
  });
});

test('marks legacy HTML paragraphs without changing their content or styles', () => {
  const input = [
    '<P class="lead">Hola</P>',
    '<p style="font-family: Arial; content: \'a > b\'">Texto <strong>rico</strong></p>',
    '<p data-gjs-type="default">Anterior</p>',
    '<p data-gjs-type="text">Listo</p>',
  ].join('');

  const result = markNewsletterHtmlParagraphsAsText(input);
  assert.equal(result.total, 4);
  assert.equal(result.converted, 3);
  assert.match(result.value, /^<P data-gjs-type="text" class="lead">Hola<\/P>/);
  assert.match(result.value, /<p data-gjs-type="text" style="font-family: Arial; content: 'a > b'">/);
  assert.match(result.value, /<p data-gjs-type="text">Anterior<\/p>/);
  assert.equal((result.value.match(/data-gjs-type="text"/g) ?? []).length, 4);

  assert.deepEqual(markNewsletterHtmlParagraphsAsText(result.value), {
    value: result.value,
    total: 4,
    converted: 0,
  });
});

test('throws on invalid design JSON before any persistence can occur', () => {
  assert.throws(() => convertNewsletterParagraphsInDesignJson('{invalid'));
});
