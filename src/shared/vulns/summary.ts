// Zafiyet özeti: sohbete atılacak kısa mesaj ve ticket metni.

import { uiLocale, type TranslateFn } from '@/i18n';

import { heimdalUrlFor, VULN_LEVEL_KEYS, vulnProduct, type VulnDetail, type VulnVersions } from './index';

export const formatCvss = (cvss: number): string => cvss.toFixed(1);
export const formatEpss = (epss: number): string =>
  new Intl.NumberFormat(uiLocale(), { style: 'percent', maximumFractionDigits: 1 }).format(epss);

const levelText = (vuln: VulnDetail, t: TranslateFn): string => `E${String(vuln.level)} ${t(VULN_LEVEL_KEYS[vuln.level])}`;
const versionsText = ({ product, versions }: VulnVersions, joint: string): string =>
  [product, versions.join(', ')].filter(Boolean).join(joint);

function scoreParts(vuln: VulnDetail): string[] {
  return [
    ...(vuln.cvss === null ? [] : [`CVSS: ${formatCvss(vuln.cvss)}`]),
    ...(vuln.epss === null ? [] : [`EPSS: ${formatEpss(vuln.epss)}`]),
    ...(vuln.kev ? [`CISA KEV: ${vuln.kev}`] : []),
  ];
}

export function buildVulnMessage(vuln: VulnDetail, t: TranslateFn): string {
  return [
    `${vuln.cve} — ${levelText(vuln, t)}`,
    vulnProduct(vuln) || vuln.title,
    scoreParts(vuln).join(' | '),
    vuln.reason && t('vulnSummaryReason', { reason: vuln.reason }),
    vuln.fixed.length > 0 && t('vulnSummaryFixed', { versions: vuln.fixed.slice(0, 3).map((item) => versionsText(item, ' ')).join('; ') }),
    heimdalUrlFor(vuln.cve),
  ].filter(Boolean).join('\n');
}

export function buildVulnTicket(vuln: VulnDetail, t: TranslateFn): string {
  const list = (key: string, items: VulnVersions[]): string[] =>
    items.length ? ['', `${t(key)}:`, ...items.map((item) => `- ${versionsText(item, ': ')}`)] : [];
  const product = vulnProduct(vuln);
  return [
    [vuln.cve, vuln.title].filter(Boolean).join(' — '),
    '',
    t('vulnTicketLevel', { level: levelText(vuln, t) }),
    ...(product ? [t('vulnTicketProduct', { product })] : []),
    ...scoreParts(vuln),
    ...(vuln.kevDue ? [t('vulnTicketKevDue', { date: vuln.kevDue })] : []),
    ...(vuln.ransomware ? [t('vulnRansomware')] : []),
    ...(vuln.reason ? [t('vulnSummaryReason', { reason: vuln.reason })] : []),
    ...list('vulnFixedTitle', vuln.fixed),
    ...list('vulnAffectedTitle', vuln.affected),
    '',
    heimdalUrlFor(vuln.cve),
  ].join('\n');
}
