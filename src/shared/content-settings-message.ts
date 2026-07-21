// Content-safe re-export of CONTENT_SETTINGS_UPDATED wire schema (no @/messaging).

export {
  CONTENT_SETTINGS_UPDATED_TYPE,
  contentSettingsUpdatedMessageSchema,
  type ContentSettings,
  type ContentSettingsUpdatedMessage,
  type ContentIocListMode,
} from '@/core/schemas/content-settings';
