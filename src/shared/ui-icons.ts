const SVG_NS = 'http://www.w3.org/2000/svg';

export type UiIconName =
  | 'shield-check'
  | 'newspaper'
  | 'shield-tab'
  | 'search'
  | 'filter'
  | 'refresh'
  | 'download'
  | 'copy'
  | 'settings'
  | 'sun'
  | 'moon'
  | 'file-upload'
  | 'chevron-down'
  | 'chart';

export function createSvgIcon(
  paths: string[],
  className?: string,
  size = 16,
  strokeWidth = '1.9',
): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', strokeWidth);
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  if (className) {
    svg.setAttribute('class', className);
  }
  for (const d of paths) {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    svg.appendChild(path);
  }
  return svg;
}

const ICON_PATHS: Record<UiIconName, string[]> = {
  'shield-check': [
    'M12 3l7 3v6c0 4.4-2.7 7.4-7 9-4.3-1.6-7-4.6-7-9V6l7-3z',
    'M9 12.3l2 2 4-4.2',
  ],
  newspaper: [
    'M4 5.5A1.5 1.5 0 0 1 5.5 4H19v14.5A1.5 1.5 0 0 1 17.5 20H6a2 2 0 0 1-2-2V5.5z',
    'M8 9h7',
    'M8 12h8',
    'M8 15h5',
  ],
  'shield-tab': ['M12 2l8 4.5V12c0 5-3.4 8.6-8 10-4.6-1.4-8-5-8-10V6.5L12 2z', 'M9.5 11.8l1.8 1.8 3.2-3.2'],
  search: ['M11 11m-6.5 0a6.5 6.5 0 1 0 13 0a6.5 6.5 0 1 0 -13 0', 'M16 16l4 4'],
  filter: ['M4 6h16', 'M7 12h10', 'M10 18h4'],
  refresh: ['M21 12a9 9 0 1 1-2.64-6.36', 'M21 3v6h-6'],
  download: ['M12 3v12', 'M7 10l5 5 5-5', 'M5 21h14'],
  copy: ['M9 9h10v10H9z', 'M5 15H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v1'],
  settings: [
    'M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z',
    'M19.4 15a1.7 1.7 0 0 0 .4 1.9l.05.05a2.1 2.1 0 0 1-2.9 2.9l-.05-.05a1.7 1.7 0 0 0-1.9-.4 1.7 1.7 0 0 0-1 1.5V21a2.1 2.1 0 0 1-4.2 0v-.1a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.9.4l-.05.05a2.1 2.1 0 0 1-2.9-2.9l.05-.05a1.7 1.7 0 0 0 .4-1.9 1.7 1.7 0 0 0-1.5-1H3a2.1 2.1 0 0 1 0-4.2h.1a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.4-1.9l-.05-.05a2.1 2.1 0 0 1 2.9-2.9l.05.05a1.7 1.7 0 0 0 1.9.4 1.7 1.7 0 0 0 1-1.5V3a2.1 2.1 0 0 1 4.2 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.4l.05-.05a2.1 2.1 0 0 1 2.9 2.9l-.05.05a1.7 1.7 0 0 0-.4 1.9 1.7 1.7 0 0 0 1.5 1H21a2.1 2.1 0 0 1 0 4.2h-.1a1.7 1.7 0 0 0-1.5 1z',
  ],
  sun: [
    'M12 18a6 6 0 1 0 0-12 6 6 0 0 0 0 12z',
    'M12 2v2',
    'M12 20v2',
    'M4.22 4.22l1.42 1.42',
    'M18.36 18.36l1.42 1.42',
    'M2 12h2',
    'M20 12h2',
    'M4.22 19.78l1.42-1.42',
    'M18.36 5.64l1.42-1.42',
  ],
  moon: ['M21 14.5A8.5 8.5 0 1 1 9.5 3a7 7 0 0 0 11.5 11.5z'],
  'file-upload': [
    'M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z',
    'M14 3v5h5',
    'M12 11v6',
    'M9 14l3 3 3-3',
  ],
  'chevron-down': ['M6 9l6 6 6-6'],
  chart: ['M4 19V5', 'M4 19h16', 'M8 17V11', 'M12 17V7', 'M16 17v-4'],
};

const ICON_CLASSES: Partial<Record<UiIconName, string>> = {
  'file-upload': 'file-action-icon',
  download: 'ui-icon-download',
  refresh: 'ui-icon-refresh',
  copy: 'ui-icon-copy',
  settings: 'ui-icon-settings',
  sun: 'ui-icon-sun',
  moon: 'ui-icon-moon',
};

export function createUiIcon(name: UiIconName, size = 16, strokeWidth = '1.9'): SVGSVGElement {
  const paths = ICON_PATHS[name];
  return createSvgIcon(paths, ICON_CLASSES[name], size, strokeWidth);
}

export function createFileUploadIcon(): SVGSVGElement {
  return createUiIcon('file-upload', 16, '2');
}

export function createRefreshIcon(): SVGSVGElement {
  return createUiIcon('refresh');
}

export function createDownloadIcon(): SVGSVGElement {
  return createUiIcon('download');
}

export function createCopyIcon(): SVGSVGElement {
  return createUiIcon('copy');
}

export function createSettingsIcon(): SVGSVGElement {
  return createUiIcon('settings');
}

export function createSunIcon(): SVGSVGElement {
  return createUiIcon('sun');
}

export function createMoonIcon(): SVGSVGElement {
  return createUiIcon('moon');
}

export type ContentBadgeKind = 'domain' | 'url' | 'file' | 'ip';

/** Content script hover chip üzerinde gösterilecek küçük SVG simgesi (16×16 viewBox). */
export function createContentBadgeIcon(kind: ContentBadgeKind | string): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'vt-badge-glyph');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('width', '11');
  svg.setAttribute('height', '11');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');

  const appendPath = (d: string, strokeWidth: string, fill = 'none', stroke = 'currentColor') => {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    path.setAttribute('fill', fill);
    path.setAttribute('stroke', stroke);
    path.setAttribute('stroke-width', strokeWidth);
    path.setAttribute('stroke-linecap', 'round');
    path.setAttribute('stroke-linejoin', 'round');
    svg.appendChild(path);
  };

  if (kind === 'url') {
    appendPath('M6.2 8.75H9.8M8 6.95v3.6M4.5 5.2a5.5 5.5 0 0 1 7 0M4.5 10.8a5.5 5.5 0 0 0 7 0', '1.1');
  } else if (kind === 'file') {
    const rect = document.createElementNS(SVG_NS, 'rect');
    rect.setAttribute('x', '3.25');
    rect.setAttribute('y', '2.75');
    rect.setAttribute('width', '9.5');
    rect.setAttribute('height', '10.5');
    rect.setAttribute('rx', '1.2');
    rect.setAttribute('fill', 'none');
    rect.setAttribute('stroke', 'currentColor');
    rect.setAttribute('stroke-width', '1.1');
    svg.appendChild(rect);
    appendPath('M5.5 6.25h5M5.5 8.25h5M5.5 10.25h3.2', '1');
  } else if (kind === 'domain') {
    const circle = document.createElementNS(SVG_NS, 'circle');
    circle.setAttribute('cx', '8');
    circle.setAttribute('cy', '8');
    circle.setAttribute('r', '5.25');
    circle.setAttribute('fill', 'none');
    circle.setAttribute('stroke', 'currentColor');
    circle.setAttribute('stroke-width', '1.15');
    svg.appendChild(circle);
    const meridian = document.createElementNS(SVG_NS, 'ellipse');
    meridian.setAttribute('cx', '8');
    meridian.setAttribute('cy', '8');
    meridian.setAttribute('rx', '2.15');
    meridian.setAttribute('ry', '5.25');
    meridian.setAttribute('fill', 'none');
    meridian.setAttribute('stroke', 'currentColor');
    meridian.setAttribute('stroke-width', '1');
    svg.appendChild(meridian);
    appendPath('M2.75 8h10.5', '1');
  } else {
    const paths = [
      { d: 'M3 3.25h3.25v3.25H3zM9.75 3.25H13v3.25H9.75zM3 9.5h3.25V12.75H3zM9.75 9.5H13V12.75H9.75z', fill: 'currentColor', stroke: 'none' },
      { d: 'M5.1 8h1.35M9.55 8h1.35M8 5.1v1.35M8 9.55v1.35', fill: 'none', stroke: 'currentColor' },
    ];
    paths.forEach((spec, idx) => {
      const el = document.createElementNS(SVG_NS, 'path');
      el.setAttribute('d', spec.d);
      el.setAttribute('fill', spec.fill);
      el.setAttribute('stroke', spec.stroke);
      if (idx > 0) {
        el.setAttribute('stroke-width', '1.05');
        el.setAttribute('stroke-linecap', 'round');
      }
      svg.appendChild(el);
    });
  }

  return svg;
}

/** HTML'deki [data-ui-icon] yer tutucularına SVG enjekte eder. */
export function hydrateUiIcons(root: ParentNode = document): void {
  root.querySelectorAll('[data-ui-icon]').forEach((el) => {
    const name = el.getAttribute('data-ui-icon') as UiIconName | null;
    if (!name || !(name in ICON_PATHS)) {
      return;
    }
    const size = Number(el.getAttribute('data-ui-icon-size') || 16);
    const strokeWidth = el.getAttribute('data-ui-icon-stroke') || (name === 'file-upload' ? '2' : '1.9');
    el.replaceChildren(createUiIcon(name, size, strokeWidth));
  });
}
