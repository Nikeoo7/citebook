import type { Source } from '@citebook/shared';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { SourceList } from './source-list';

const sources: Source[] = [
  {
    number: 1,
    documentId: 'd1',
    documentTitle: 'Pets',
    chunkIndex: 0,
    text: 'Cats sleep on the sofa.',
    score: 0.612,
  },
  {
    number: 2,
    documentId: 'd2',
    documentTitle: 'News',
    chunkIndex: 3,
    text: 'Markets fell sharply.',
    score: 0.301,
  },
];

describe('SourceList', () => {
  it('shows nothing when there are no sources', () => {
    const { container } = render(<SourceList sources={[]} answer="anything" />);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows every passage in full, with its number, document and closeness', () => {
    render(<SourceList sources={sources} answer="" />);

    const items = within(screen.getByRole('region', { name: 'Sources' })).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent('[1]');
    expect(items[0]).toHaveTextContent('Pets');
    expect(items[0]).toHaveTextContent('closeness 0.61');
    expect(items[0]).toHaveTextContent('Cats sleep on the sofa.');
    expect(items[1]).toHaveTextContent('Markets fell sharply.');
  });

  it('marks only the passages the answer cites', () => {
    render(<SourceList sources={sources} answer="Cats nap on the sofa [1]." />);

    const [first, second] = screen.getAllByRole('listitem');
    expect(within(first).getByText('cited')).toBeInTheDocument();
    expect(within(second).queryByText('cited')).not.toBeInTheDocument();
  });

  it('does not mark a passage for a citation number that does not exist', () => {
    render(<SourceList sources={sources} answer="Something [9]." />);

    expect(screen.queryByText('cited')).not.toBeInTheDocument();
  });
});
