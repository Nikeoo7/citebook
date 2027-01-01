import { describe, expect, it } from 'vitest';
import {
  createLineSplitter,
  encodeEvent,
  parseEventLine,
  type ChatStreamEvent,
} from '../src/index';

describe('encodeEvent / parseEventLine', () => {
  const events: ChatStreamEvent[] = [
    { type: 'token', text: 'A sticky' },
    { type: 'token', text: ' note — "quoted"\nwith a new line' },
    { type: 'done', tokens: 9, seconds: 1.5, model: 'qwen2.5:0.5b' },
    { type: 'error', message: 'Something broke' },
    {
      type: 'sources',
      sources: [
        {
          number: 1,
          documentId: 'doc-1',
          documentTitle: 'Pets',
          chunkIndex: 0,
          text: 'Cats sleep on the sofa.',
          score: 0.61,
        },
      ],
    },
    { type: 'sources', sources: [] },
    {
      type: 'tool',
      name: 'search_documents',
      arguments: { query: 'cats' },
      result: 'Found 2 passages',
    },
  ];

  it.each(events)('turns %j into one line and back again', (event) => {
    const line = encodeEvent(event);

    expect(line.endsWith('\n')).toBe(true);
    expect(line.slice(0, -1)).not.toContain('\n'); // a new line inside the text must not split it
    expect(parseEventLine(line.trim())).toEqual(event);
  });

  it.each([
    ['not JSON', 'hello'],
    ['JSON that is not an object', '42'],
    ['null', 'null'],
    ['an unknown type', '{"type":"mystery"}'],
    ['a token without text', '{"type":"token"}'],
    [
      'a tool event whose arguments are a list',
      '{"type":"tool","name":"x","arguments":[],"result":"r"}',
    ],
    ['a tool event without a result', '{"type":"tool","name":"x","arguments":{}}'],
    ['sources that is not a list', '{"type":"sources","sources":"none"}'],
    ['a source with a missing field', '{"type":"sources","sources":[{"number":1}]}'],
    ['a token whose text is a number', '{"type":"token","text":5}'],
    ['a done event with missing numbers', '{"type":"done","model":"m"}'],
    ['an error without a message', '{"type":"error"}'],
  ])('ignores %s', (_name, line) => {
    expect(parseEventLine(line)).toBeNull();
  });
});

describe('createLineSplitter', () => {
  it('hands out complete lines as soon as they arrive', () => {
    const splitter = createLineSplitter();

    expect(splitter.push('one\ntwo\n')).toEqual(['one', 'two']);
  });

  it('holds back a line that was cut in half until the rest arrives', () => {
    const splitter = createLineSplitter();

    expect(splitter.push('{"type":"to')).toEqual([]);
    expect(splitter.push('ken","text":"hi"}\n{"type":')).toEqual(['{"type":"token","text":"hi"}']);
    expect(splitter.push('"done"}\n')).toEqual(['{"type":"done"}']);
  });

  it('works when the data arrives one character at a time', () => {
    const splitter = createLineSplitter();
    const lines: string[] = [];

    for (const char of 'a\nbb\nccc\n') lines.push(...splitter.push(char));

    expect(lines).toEqual(['a', 'bb', 'ccc']);
  });

  it('skips blank lines and removes Windows-style line endings', () => {
    const splitter = createLineSplitter();

    expect(splitter.push('one\r\n\r\n\ntwo\r\n')).toEqual(['one', 'two']);
  });

  it('gives back a last line that never got a line break, when the stream ends', () => {
    const splitter = createLineSplitter();

    expect(splitter.push('one\ntwo')).toEqual(['one']);
    expect(splitter.flush()).toEqual(['two']);
    expect(splitter.flush()).toEqual([]); // nothing is handed out twice
  });
});
