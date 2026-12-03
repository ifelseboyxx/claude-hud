import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { describe, it } from 'node:test';

import { startStdioRpcServer } from '../stdio-rpc.ts';

const nextTickTurn = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

void describe('startStdioRpcServer shutdown and stream safety', () => {
  void it('absorbs async stdout EPIPE without unhandled error and releases error listener', async () => {
    const stdin = new PassThrough();
    const stdout = new PassThrough();
    const chunks: string[] = [];
    stdout.setEncoding('utf8');
    stdout.on('data', (chunk: string) => chunks.push(chunk));
    const server = startStdioRpcServer({
      stdin,
      stdout,
      handleRequest: () => ({ ok: true }),
    });
    // Positive control: a healthy request writes a valid JSON-RPC response before failure.
    stdin.write('{"jsonrpc":"2.0","id":0,"method":"ping"}\n');
    assert.match(chunks.join(''), /"id":0/);

    stdout.destroy(Object.assign(new Error('write EPIPE'), { code: 'EPIPE' }));
    stdin.write('{"jsonrpc":"2.0","id":1,"method":"ping"}\n');
    await server.closed;
    await nextTickTurn();
    assert.equal(stdout.listenerCount('error'), 0);
  });

  void it('absorbs same-tick stdout destroy(err) followed immediately by close() without write', async () => {
    const stdin = new PassThrough();
    const stdout = new PassThrough();
    const chunks: string[] = [];
    stdout.setEncoding('utf8');
    stdout.on('data', (chunk: string) => chunks.push(chunk));
    const server = startStdioRpcServer({
      stdin,
      stdout,
      handleRequest: () => ({ ok: true }),
    });
    stdin.write('{"jsonrpc":"2.0","id":0,"method":"ping"}\n');
    assert.match(chunks.join(''), /"id":0/);

    stdout.destroy(Object.assign(new Error('write EPIPE'), { code: 'EPIPE' }));
    server.close();
    await server.closed;
    await nextTickTurn();
    assert.equal(stdout.listenerCount('error'), 0);
  });

  void it('stops dispatching remaining frames in a chunk once close() fires and rejects >1 MiB single-chunk frames', async () => {
    const stdin = new PassThrough();
    const stdout = new PassThrough();
    const seen: string[] = [];
    const server = startStdioRpcServer({
      stdin,
      stdout,
      handleRequest: (method) => {
        seen.push(method);
        if (method === 'm1') server.close();
        return {};
      },
    });
    stdin.write('{"jsonrpc":"2.0","id":1,"method":"m1"}\n{"jsonrpc":"2.0","id":2,"method":"m2"}\n');
    await server.closed;
    assert.deepEqual(seen, ['m1']);

    const stdinBig = new PassThrough();
    const stdoutBig = new PassThrough();
    const out: string[] = [];
    stdoutBig.setEncoding('utf8');
    stdoutBig.on('data', (chunk: string) => out.push(chunk));
    const serverBig = startStdioRpcServer({
      stdin: stdinBig,
      stdout: stdoutBig,
      handleRequest: () => ({ ok: true }),
    });
    const oversized = `{"jsonrpc":"2.0","id":9,"method":"ping","params":{"pad":"${'a'.repeat(1024 * 1024)}"}}\n`;
    stdinBig.end(oversized);
    await serverBig.closed;
    assert.match(out.join(''), /"code":-32700/);
  });

  void it('resolves closed immediately when stdin is already ended', async () => {
    const stdin = new PassThrough();
    const stdout = new PassThrough();
    stdin.end();
    const server = startStdioRpcServer({
      stdin,
      stdout,
      handleRequest: () => ({ ok: true }),
    });
    await server.closed;
    assert.equal(stdout.listenerCount('error'), 0);
  });

  void it('flushes trailing frame on clean EOF but drops partial buffer on stdin error', async () => {
    const seen: string[] = [];
    const stdinA = new PassThrough();
    const stdoutA = new PassThrough();
    const serverA = startStdioRpcServer({
      stdin: stdinA,
      stdout: stdoutA,
      handleRequest: (method) => {
        seen.push(method);
        return {};
      },
    });
    stdinA.end('{"jsonrpc":"2.0","id":1,"method":"eof_ping"}');
    await serverA.closed;
    assert.deepEqual(seen, ['eof_ping']);

    const stdinB = new PassThrough();
    const stdoutB = new PassThrough();
    const serverB = startStdioRpcServer({
      stdin: stdinB,
      stdout: stdoutB,
      handleRequest: (method) => {
        seen.push(method);
        return {};
      },
    });
    stdinB.write('{"jsonrpc":"2.0","id":2,"method":"aborted_ping"}');
    stdinB.destroy(new Error('stdin broken'));
    await serverB.closed;
    assert.deepEqual(seen, ['eof_ping']);
  });
});
