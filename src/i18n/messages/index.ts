// Birleşik mesaj tabloları ve tip türevleri.

import { en } from './en';
import { tr } from './tr';

export const messages = { en, tr } as const;

export type LangCode = keyof typeof messages;
export type MessageKey = keyof typeof en;
export type MessageTable = Record<MessageKey, string>;
