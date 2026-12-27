// Analist notu mesajları. Content script yalnız açık IoC'nin kaydını isteyebilir (sender-guards).

import {
  clearAnnotations,
  deleteAnnotation,
  getAnnotation,
  importAnnotations,
  listAnnotations,
  saveAnnotation,
} from '@/services/annotations';

import type { MessageHandlerRegistrar } from './message-handler-registry';

export function registerAnnotationMessageHandlers(register: MessageHandlerRegistrar): void {
  register('GET_ANNOTATION', async (data) => ({
    ok: true,
    annotation: await getAnnotation(data.iocKind, data.ioc),
  }));
  register('SAVE_ANNOTATION', (data) => saveAnnotation(data));
  register('DELETE_ANNOTATION', async (data) => {
    await deleteAnnotation(data.iocKind, data.ioc);
    return { ok: true };
  });
  register('LIST_ANNOTATIONS', async () => ({ ok: true, annotations: await listAnnotations() }));
  register('CLEAR_ANNOTATIONS', async () => {
    await clearAnnotations();
    return { ok: true };
  });
  register('IMPORT_ANNOTATIONS', async (data) => ({
    ok: true,
    summary: await importAnnotations(data.rows, data.dryRun),
  }));
}
