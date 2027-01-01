import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ToolCallList } from './tool-call-list';

describe('ToolCallList', () => {
  it('shows nothing when no tool was used', () => {
    const { container } = render(<ToolCallList calls={[]} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows the name, the arguments and the result of each tool, in order', () => {
    render(
      <ToolCallList
        calls={[
          { name: 'search_documents', arguments: { query: 'cats' }, result: 'Found 2 passages' },
          { name: 'list_documents', arguments: {}, result: '1 document' },
        ]}
      />,
    );

    const [first, second] = screen.getAllByRole('listitem');
    expect(first).toHaveTextContent('search_documents (query: "cats") → Found 2 passages');
    expect(second).toHaveTextContent('list_documents (no arguments) → 1 document');
  });
});
