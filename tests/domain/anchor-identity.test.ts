// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { buildElementAnchor } from '@/domain/anchor';
import { resolveAnchor, ResolutionQuality } from '@/domain/anchor-resolution';
import { sameText } from '@/domain/anchor-identity';
import type { Note } from '@/domain/note';

function noteOn(selector: string): Note {
  const anchor = buildElementAnchor(document.querySelector(selector)!);
  return {
    id: 'n1',
    schemaVersion: 1,
    pageKey: 'p',
    originalUrl: 'u',
    content: 'a note',
    anchor,
    workspaceId: 'default',
    createdAt: '2024-01-01T00:00:00.000Z',
    updatedAt: '2024-01-01T00:00:00.000Z',
  };
}

describe('a note on an element whose slot is re-rendered with other data', () => {
  beforeEach(() => {
    document.body.innerHTML = `
      <main><section><article><h2>Order 1042</h2><p>Shipped to Cairo</p></article></section></main>`;
  });

  it('stays on the element while it holds the same content', () => {
    const note = noteOn('article');
    const result = resolveAnchor(note);
    expect(result.quality).toBe(ResolutionQuality.Exact);
    expect(result.element).toBe(document.querySelector('article'));
  });

  it('stays through a small edit to the same content', () => {
    const note = noteOn('article');
    document.querySelector('p')!.textContent = 'Shipped to Cairo today';
    expect(resolveAnchor(note).quality).toBe(ResolutionQuality.Exact);
  });

  it('lets go when the same slot shows other data, instead of landing on it', () => {
    const note = noteOn('article');
    document.querySelector('h2')!.textContent = 'Order 2210';
    document.querySelector('p')!.textContent = 'Cancelled by the customer';
    const result = resolveAnchor(note);
    expect(result.quality).toBe(ResolutionQuality.Unresolved);
    expect(result.element).toBeNull();
  });

  it('comes back when the original data returns', () => {
    const note = noteOn('article');
    const h2 = document.querySelector('h2')!;
    const p = document.querySelector('p')!;
    h2.textContent = 'Order 2210';
    p.textContent = 'Cancelled by the customer';
    expect(resolveAnchor(note).quality).toBe(ResolutionQuality.Unresolved);
    h2.textContent = 'Order 1042';
    p.textContent = 'Shipped to Cairo';
    expect(resolveAnchor(note).quality).toBe(ResolutionQuality.Exact);
  });

  it('tells apart two images in the same slot by their source', () => {
    document.body.innerHTML = '<div><img src="/a.png" alt=""></div>';
    const note = noteOn('img');
    document.querySelector('img')!.setAttribute('src', '/b.png');
    expect(resolveAnchor(note).quality).toBe(ResolutionQuality.Unresolved);
  });

  it('keeps a record element when only its label changes', () => {
    document.body.innerHTML = '<div><button data-action-id="save">Save</button></div>';
    const note = noteOn('button');
    document.querySelector('button')!.textContent = 'Saving…';
    expect(resolveAnchor(note).quality).toBe(ResolutionQuality.Exact);
  });

  it('ignores state attributes and classes that flip with the same content', () => {
    document.body.innerHTML = '<div><p data-state="closed" class="a">Same words here</p></div>';
    const note = noteOn('p');
    const p = document.querySelector('p')!;
    p.setAttribute('data-state', 'open');
    p.className = 'a active';
    expect(resolveAnchor(note).quality).toBe(ResolutionQuality.Exact);
  });

  it('lets go of a test-id slot an app reuses for another record', () => {
    document.body.innerHTML =
      '<div><section data-testid="detail">Order 1042 shipped</section></div>';
    const note = noteOn('section');
    document.querySelector('section')!.textContent = 'Invoice 77 overdue';
    const result = resolveAnchor(note);
    expect(result.quality).toBe(ResolutionQuality.Unresolved);
    expect(result.slotTaken).toBe(true);
  });

  it('is not a taken slot when nothing is there at all', () => {
    const note = noteOn('article');
    document.body.innerHTML = '';
    expect(resolveAnchor(note).slotTaken).toBeUndefined();
  });

  it('tells apart rows by their data attributes', () => {
    document.body.innerHTML = '<ul><li data-row-id="7">Same</li></ul>';
    const note = noteOn('li');
    document.querySelector('li')!.setAttribute('data-row-id', '8');
    expect(resolveAnchor(note).quality).toBe(ResolutionQuality.Unresolved);
  });
});

describe('sameText', () => {
  it('compares Arabic text, which the old ASCII-only comparison treated as empty', () => {
    expect(sameText('طلب رقم ١٠٤٢ تم الشحن', 'طلب رقم ٢٢١٠ ملغي من العميل')).toBe(false);
    expect(sameText('طلب رقم ١٠٤٢ تم الشحن', 'طلب رقم ١٠٤٢ تم الشحن')).toBe(true);
  });

  it('is not fooled by spacing and punctuation', () => {
    expect(sameText('Hello,  world!', 'hello world')).toBe(true);
  });

  it('treats empty current text as a change', () => {
    expect(sameText('Something', '')).toBe(false);
  });
});

describe('sameText on short text', () => {
  it('tells two headings apart when one word changes', () => {
    expect(sameText('Order 1042', 'Order 2210')).toBe(false);
  });

  it('gives longer text some slack', () => {
    expect(
      sameText(
        'Shipped to Cairo with express delivery today',
        'Shipped to Cairo with express delivery tomorrow',
      ),
    ).toBe(true);
  });
});
