import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';

describe('harness', () => {
  it('renders React in jsdom', () => {
    render(<p>hello</p>);
    expect(screen.getByText('hello')).toBeTruthy();
  });
});
