// Service worker giriş noktası.
// initBackground çağrısıyla tüm handler ve lifecycle kayıtlarını başlatır.

import { logBackgroundError } from '@/shared/log-background-error';

import { initBackground } from './init';

initBackground().catch((error) => logBackgroundError('bootstrap', error));
