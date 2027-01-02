/**
 * @vitest-environment happy-dom
 */
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

import { Sparkline } from './Sparkline';

describe('Sparkline', () => {
  it('renders an inline SVG polyline instead of a canvas host', () => {
    const html = renderToStaticMarkup(<Sparkline values={[1, 3, 2, 5]} tone="accent" />);
    expect(html).toContain('<svg');
    expect(html).toContain('<polyline');
    expect(html).not.toContain('<canvas');
  });

  it('omits polylines when all values are zero', () => {
    const html = renderToStaticMarkup(<Sparkline values={[0, 0, 0]} />);
    expect(html).toContain('<svg');
    expect(html).not.toContain('<polyline');
  });
});
