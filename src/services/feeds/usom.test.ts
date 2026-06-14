import { describe, expect, it } from 'vitest';

import { usomItemKey } from '@/shared/feeds/usom-key';

describe('usomItemKey', () => {
  it('prefers id over slug and title', () => {
    expect(usomItemKey({ id: 42, slug: 'foo', title: 'Bar' })).toBe('id:42');
  });

  it('treats numeric id 0 as a valid key', () => {
    expect(usomItemKey({ id: 0, slug: 'foo', title: 'Bar' })).toBe('id:0');
  });

  it('falls back to slug when id is absent', () => {
    expect(usomItemKey({ slug: 'incident-1', title: 'Title' })).toBe('slug:incident-1');
  });

  it('falls back to title when id and slug are absent', () => {
    expect(usomItemKey({ title: '  Phishing alert  ' })).toBe('title:Phishing alert');
  });

  it('returns empty string for nullish input', () => {
    expect(usomItemKey(null)).toBe('');
    expect(usomItemKey(undefined)).toBe('');
  });
});
