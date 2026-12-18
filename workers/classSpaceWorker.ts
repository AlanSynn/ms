// Encodes and gzips a class save, and gunzips and decodes a group version, off
// the main thread (docs/class-space.md "Encoding"). Decoding uses the same
// validator as opening a file, so a group version is checked like any project.
import { decodeVersion, encodeVersion } from '../runtime/versions/versionCodec';
import type { ClassWorkerRequest, ClassWorkerResponse } from '../runtime/classSpace/classSpaceWorkerClient';

const pipe = async (bytes: Uint8Array<ArrayBuffer>, stream: CompressionStream | DecompressionStream) =>
  new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());

self.onmessage = async ({ data }: MessageEvent<ClassWorkerRequest>) => {
  try {
    if (data.type === 'encode') {
      const encoded = await encodeVersion(data.source);
      const gz = await pipe(new TextEncoder().encode(encoded.snapshot), new CompressionStream('gzip'));
      const result = { snapshotId: encoded.snapshotId, snapshotBytes: encoded.bytes, gz, assetIds: encoded.assetIds, assets: encoded.assets };
      self.postMessage({ id: data.id, result } satisfies ClassWorkerResponse, { transfer: [gz.buffer] });
    } else {
      const snapshot = new TextDecoder().decode(await pipe(data.gz, new DecompressionStream('gzip')));
      const project = await decodeVersion(snapshot, data.snapshotId, data.assets);
      self.postMessage({ id: data.id, result: project } satisfies ClassWorkerResponse);
    }
  } catch (error) {
    self.postMessage({ id: data.id, error: error instanceof Error ? error.message : String(error) } satisfies ClassWorkerResponse);
  }
};
