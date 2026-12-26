import '@testing-library/jest-dom/vitest'; // adds matchers like toBeDisabled() and toHaveAttribute()
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

// Remove rendered components between tests so they cannot affect each other.
afterEach(() => cleanup());
