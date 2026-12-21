const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = TABLE[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export interface Packed {
  name: string;
  crc: number;
  size: number;
  data: Blob;
}

/** As a blob the browser may keep the photo on disk, so a big album does not have to fit in memory. */
export const pack = (name: string, bytes: Uint8Array): Packed => ({
  name,
  crc: crc32(bytes),
  size: bytes.length,
  data: new Blob([bytes as BlobPart]),
});

/** Joins files without compressing: photos are already compressed. Names must be plain ASCII. */
export function zip(files: Packed[]): Blob {
  const parts: BlobPart[] = [];
  const index: BlobPart[] = [];
  let at = 0;
  let indexSize = 0;
  for (const { name, crc, size, data } of files) {
    const label = new TextEncoder().encode(name);
    const common = new DataView(new ArrayBuffer(26));
    common.setUint16(0, 20, true); // version needed
    common.setUint16(8, 0x21, true); // 1 January 1980: some readers reject an empty date
    common.setUint32(10, crc, true);
    common.setUint32(14, size, true);
    common.setUint32(18, size, true);
    common.setUint16(22, label.length, true);
    parts.push(new Uint8Array([0x50, 0x4b, 3, 4]), common.buffer as ArrayBuffer, label, data);

    const tail = new DataView(new ArrayBuffer(14));
    tail.setUint32(10, at, true);
    index.push(
      new Uint8Array([0x50, 0x4b, 1, 2, 20, 0]),
      common.buffer as ArrayBuffer,
      tail.buffer as ArrayBuffer,
      label
    );
    indexSize += 46 + label.length;
    at += 30 + label.length + size;
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, indexSize, true);
  end.setUint32(16, at, true);
  return new Blob([...parts, ...index, end.buffer as ArrayBuffer], { type: "application/zip" });
}
