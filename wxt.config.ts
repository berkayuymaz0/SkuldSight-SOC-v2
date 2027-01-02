import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'wxt';

import {
  integrationConnectOrigins,
  integrationHostPermissions,
} from './src/shared/integrations/catalog';
import { newsSourceAllowedOrigins } from './src/shared/news-sources';
import { HEIMDAL_ORIGIN } from './src/shared/vulns/origin';

// Content script badge/panel CSS — docs/GELISTIRME.md#dev-yapılandırması
const CONTENT_SCRIPT_CSS = ['styles/tokens.css', 'styles/content.css'] as const;

const INTEGRATION_CONNECT_ORIGINS = integrationConnectOrigins();
const NEWS_CONNECT_ORIGINS = newsSourceAllowedOrigins();
const CONNECT_SRC = [
  ...new Set(["'self'", ...INTEGRATION_CONNECT_ORIGINS, ...NEWS_CONNECT_ORIGINS, HEIMDAL_ORIGIN]),
].join(' ');

const CSP =
  `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src ${CONNECT_SRC}; font-src 'self'; object-src 'none'; base-uri 'self'; form-action 'none'; frame-src 'none'; frame-ancestors 'none';`;

const INTEGRATION_HOST_PERMISSIONS = integrationHostPermissions();
const NEWS_HOST_PERMISSIONS = NEWS_CONNECT_ORIGINS.map((origin) => `${origin}/*`);

export default defineConfig({
  srcDir: 'src',
  outDir: '.output',
  publicDir: 'public',
  modules: ['@wxt-dev/module-react'],
  vite: () => ({
    plugins: [tailwindcss()],
  }),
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
          // Dev: Vite HMR needs connect-src + style-src 'unsafe-inline' for CSS injection.
          csp.extension_pages = csp.extension_pages
            .replace(
              /connect-src ([^;]+)/,
              `connect-src $1 ${wsOrigin} ${httpOrigin}`,
            )
            .replace(/style-src 'self'/, "style-src 'self' 'unsafe-inline'");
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
    minimum_chrome_version: '105',
    description:
      'Check suspicious IPs, domains, URLs and file hashes without leaving the page. One clear verdict, single or bulk lookups.',
    permissions: [
      'storage',
      'contextMenus',
      'notifications',
      'clipboardWrite',
      'alarms',
      'sidePanel',
    ],
    host_permissions: [...new Set([...NEWS_HOST_PERMISSIONS, ...INTEGRATION_HOST_PERMISSIONS, `${HEIMDAL_ORIGIN}/*`])],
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
    commands: {
      // Opens the popup or the side panel, whichever the toolbar button opens.
      _execute_action: { suggested_key: { default: 'Alt+Shift+S' } },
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
