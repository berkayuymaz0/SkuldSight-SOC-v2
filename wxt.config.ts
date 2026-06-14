import { defineConfig } from 'wxt';

// Content script badge/panel CSS — docs/GELISTIRME.md#dev-yapılandırması
const CONTENT_SCRIPT_CSS = ['styles/tokens.css', 'styles/content.css'] as const;

const CSP =
  "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self' https://www.virustotal.com https://api.abuseipdb.com https://cyberscoop.com https://www.cyberscoop.com https://www.bleepingcomputer.com https://feeds.feedburner.com https://thehackernews.com https://securityweek.com https://www.securityweek.com https://krebsonsecurity.com https://siberguvenlik.gov.tr; font-src 'self'; object-src 'none'; base-uri 'self'; form-action 'none'; frame-src 'none'; frame-ancestors 'none';";

export default defineConfig({
  srcDir: 'src',
  outDir: '.output',
  publicDir: 'public',
  alias: {
    '@': './src',
  },
  hooks: {
    'build:manifestGenerated': (wxt, manifest) => {
      if (manifest.options_ui) {
        manifest.options_ui.open_in_tab = true;
      }
      for (const cs of manifest.content_scripts ?? []) {
        const isContent = cs.js?.some((j) => String(j).includes('content'));
        if (isContent) {
          cs.css = [...CONTENT_SCRIPT_CSS];
        }
      }

      if (wxt.config.command === 'serve') {
        const httpOrigin = wxt.server?.origin ?? 'http://localhost:3000';
        const wsOrigin = httpOrigin.replace(/^http(s?):/, 'ws$1:');
        const csp = manifest.content_security_policy;
        if (csp && typeof csp === 'object' && csp.extension_pages) {
          csp.extension_pages = csp.extension_pages.replace(
            /connect-src ([^;]+)/,
            `connect-src $1 ${wsOrigin} ${httpOrigin}`,
          );
        }
      }
    },
    // Dev modda content script manifest'e yazılmaz; WXT scripting API ile kaydeder.
    // CSS dosyaları o kayda eklenmez — production'daki manifest hook dev'de çalışmaz.
    'server:started': (_wxt, server) => {
      const reload = server.reloadContentScript.bind(server);
      server.reloadContentScript = (payload) => {
        if (payload.contentScript) {
          const css = payload.contentScript.css ?? [];
          payload = {
            ...payload,
            contentScript: {
              ...payload.contentScript,
              css: [...css, ...CONTENT_SCRIPT_CSS.filter((file) => !css.includes(file))],
            },
          };
        }
        return reload(payload);
      };
    },
  },
  manifest: {
    name: 'SkuldSight SOC',
    version: '2.0.0',
    minimum_chrome_version: '102',
    description:
      'Chrome MV3 extension for SOC analysts: scan IPs, domains, URLs & hashes via VirusTotal, with AbuseIPDB, batch scans & on-page IOC badges.',
    permissions: [
      'storage',
      'contextMenus',
      'notifications',
      'clipboardWrite',
      'alarms',
      'sidePanel',
    ],
    host_permissions: [
      'https://securityweek.com/*',
      'https://www.securityweek.com/*',
      'https://cyberscoop.com/*',
      'https://www.bleepingcomputer.com/*',
      'https://feeds.feedburner.com/*',
      'https://thehackernews.com/*',
      'https://krebsonsecurity.com/*',
      'https://www.virustotal.com/*',
      'https://www.cyberscoop.com/*',
      'https://siberguvenlik.gov.tr/*',
      'https://api.abuseipdb.com/*',
    ],
    web_accessible_resources: [],
    content_security_policy: {
      extension_pages: CSP,
    },
    action: {
      default_title: 'SkuldSight SOC',
      default_icon: {
        '16': 'icons/icon16.png',
        '32': 'icons/icon32.png',
        '48': 'icons/icon48.png',
        '128': 'icons/icon128.png',
      },
    },
    icons: {
      '16': 'icons/icon16.png',
      '32': 'icons/icon32.png',
      '48': 'icons/icon48.png',
      '128': 'icons/icon128.png',
    },
    side_panel: {
      default_path: 'sidepanel.html',
    },
    options_ui: {
      page: 'options.html',
      open_in_tab: true,
    },
  },
});
