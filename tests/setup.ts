import { afterEach, vi } from 'vitest';
import { __setPlatformForTests } from '@/lib/platform';

afterEach(() => {
  __setPlatformForTests(null);
  vi.useRealTimers();
});
