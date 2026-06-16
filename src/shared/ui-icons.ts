const SVG_NS = 'http://www.w3.org/2000/svg';

export function createSvgIcon(paths: string[], className?: string): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '16');
  svg.setAttribute('height', '16');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.9');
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

export function createFileUploadIcon(): SVGSVGElement {
  return createSvgIcon(
    ['M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z', 'M14 3v5h5', 'M12 11v6', 'M9 14l3 3 3-3'],
    'file-action-icon',
  );
}

export function createRefreshIcon(): SVGSVGElement {
  return createSvgIcon(['M21 12a9 9 0 1 1-2.64-6.36', 'M21 3v6h-6'], 'ui-icon-refresh');
}

export function createDownloadIcon(): SVGSVGElement {
  return createSvgIcon(
    ['M12 3v12', 'M7 10l5 5 5-5', 'M5 21h14'],
    'ui-icon-download',
  );
}

export function createCopyIcon(): SVGSVGElement {
  return createSvgIcon(
    ['M9 9h10v10H9z', 'M5 15H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v1'],
    'ui-icon-copy',
  );
}

export function createSettingsIcon(): SVGSVGElement {
  return createSvgIcon(
    [
      'M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z',
      'M19.4 15a1.7 1.7 0 0 0 .4 1.9l.05.05a2.1 2.1 0 0 1-2.9 2.9l-.05-.05a1.7 1.7 0 0 0-1.9-.4 1.7 1.7 0 0 0-1 1.5V21a2.1 2.1 0 0 1-4.2 0v-.1a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.9.4l-.05.05a2.1 2.1 0 0 1-2.9-2.9l.05-.05a1.7 1.7 0 0 0 .4-1.9 1.7 1.7 0 0 0-1.5-1H3a2.1 2.1 0 0 1 0-4.2h.1a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.4-1.9l-.05-.05a2.1 2.1 0 0 1 2.9-2.9l.05.05a1.7 1.7 0 0 0 1.9.4 1.7 1.7 0 0 0 1-1.5V3a2.1 2.1 0 0 1 4.2 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.4l.05-.05a2.1 2.1 0 0 1 2.9 2.9l-.05.05a1.7 1.7 0 0 0-.4 1.9 1.7 1.7 0 0 0 1.5 1H21a2.1 2.1 0 0 1 0 4.2h-.1a1.7 1.7 0 0 0-1.5 1z',
    ],
    'ui-icon-settings',
  );
}

export function createSunIcon(): SVGSVGElement {
  return createSvgIcon(
    [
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
    'ui-icon-sun',
  );
}

export function createMoonIcon(): SVGSVGElement {
  return createSvgIcon(['M21 14.5A8.5 8.5 0 1 1 9.5 3a7 7 0 0 0 11.5 11.5z'], 'ui-icon-moon');
}
