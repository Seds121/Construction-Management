import { describe, expect, it } from 'vitest';
import { BLANK, fillPlaceholders, rupeesInWords, scheduleAmounts } from './quotation';

describe('quotation text helpers', () => {
  it('fills placeholders from the quotation figures', () => {
    const text = 'Rate {{rate}} per SFT on {{area}}; civil works {{base_value}}; total {{total}}; valid until {{valid_until}}; {{company}}.';
    expect(fillPlaceholders(text, { rate: '520.00', area: '5089.00', baseValue: '2646280.00', total: '3046280.00', validUntil: '2027-01-13', company: 'Home Solution' })).toBe(
      'Rate Rs. 520 per SFT on 5,089 sq. ft.; civil works Rs. 2,646,280; total Rs. 3,046,280; valid until 13 Jan 2027; Home Solution.',
    );
  });

  it('leaves a visible blank, never a guess, when a figure is missing', () => {
    expect(fillPlaceholders('Rate {{rate}} on {{area}}', {})).toBe(`Rate ${BLANK} on ${BLANK}`);
    expect(fillPlaceholders('Keep {{unknown}}', {})).toBe('Keep {{unknown}}');
  });

  it('splits the agreement payment schedule exactly (15/10/15/10/15/10/15/10 of Rs. 2,646,280)', () => {
    const a = scheduleAmounts('2646280', ['15', '10', '15', '10', '15', '10', '15', '10']).map((d) => d.toFixed(0));
    expect(a).toEqual(['396942', '264628', '396942', '264628', '396942', '264628', '396942', '264628']);
  });

  it('gives the rounding remainder to the last milestone', () => {
    const a = scheduleAmounts('100000.01', ['33.33', '33.33', '33.34']);
    expect(a.reduce((s, d) => s.plus(d), a[0]!.minus(a[0]!)).toFixed(2)).toBe('100000.01');
  });
});

describe('rupees in words', () => {
  it('uses lakh and crore', () => {
    expect(rupeesInWords('3046280')).toBe('Rupees Thirty Lakh Forty-Six Thousand Two Hundred and Eighty only');
    expect(rupeesInWords('1400000')).toBe('Rupees Fourteen Lakh only');
    expect(rupeesInWords('25000')).toBe('Rupees Twenty-Five Thousand only');
    expect(rupeesInWords('120000000.50')).toBe('Rupees Twelve Crore and Fifty Paisa only');
    expect(rupeesInWords('1005')).toBe('Rupees One Thousand and Five only');
  });
});
