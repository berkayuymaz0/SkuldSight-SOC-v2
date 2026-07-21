// Ortak entegrasyon HTTP cephesi — throttle + retry + header-only auth.
// Implementation lives in services/http-client (feeds + integrations share it).

export {
  integrationRequest,
  type IntegrationAuthHeader,
  type IntegrationRequestOptions,
  type IntegrationRequestResult,
} from '@/services/http-client';
