import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ChunkList } from './chunk-list';

const chunks = [
  { index: 0, text: 'Cats sleep a lot. Dogs chase balls.', start: 0, end: 35 },
  { index: 1, text: 'balls. Birds sing at dawn.', start: 29, end: 55 },
  { index: 2, text: 'Frogs jump high.', start: 60, end: 76 }, // starts after the last one ended: no overlap
];

describe('ChunkList', () => {
  it('shows every chunk, numbered from 1, with where it came from', () => {
    render(<ChunkList chunks={chunks} />);

    expect(screen.getAllByRole('listitem')).toHaveLength(3);
    expect(screen.getByText('Chunk 1 · characters 0 to 35')).toBeInTheDocument();
    expect(screen.getByText('Chunk 2 · characters 29 to 55')).toBeInTheDocument();
    expect(screen.getByText(/Cats sleep a lot\. Dogs chase balls\./)).toBeInTheDocument();
  });

  it('highlights only the words that repeat the end of the chunk before', () => {
    render(<ChunkList chunks={chunks} />);

    const marks = screen.getAllByTitle(/also at the end of the previous chunk/i);

    expect(marks).toHaveLength(1); // the first chunk has nothing before it, the third shares nothing
    expect(marks[0]).toHaveTextContent('balls.');
    expect(marks[0].parentElement).toHaveTextContent('balls. Birds sing at dawn.');
  });

  it('shows nothing for an empty list', () => {
    render(<ChunkList chunks={[]} />);

    expect(screen.queryAllByRole('listitem')).toHaveLength(0);
  });
});
