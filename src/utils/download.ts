export const downloadBlob = (blob: Blob, filename: string) => {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
};

const crcTable = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

const crc32 = (data: Uint8Array) => {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    crc = crcTable[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
};

const writeU16 = (target: number[], value: number) => {
  target.push(value & 0xff, (value >>> 8) & 0xff);
};

const writeU32 = (target: number[], value: number) => {
  target.push(value & 0xff, (value >>> 8) & 0xff, (value >>> 16) & 0xff, (value >>> 24) & 0xff);
};

export interface ZipFileEntry {
  name: string;
  data: Uint8Array;
}

export const createStoredZip = (files: ZipFileEntry[]) => {
  const encoder = new TextEncoder();
  const output: number[] = [];
  const centralDirectory: number[] = [];

  files.forEach((file) => {
    const nameBytes = encoder.encode(file.name);
    const crc = crc32(file.data);
    const localOffset = output.length;

    writeU32(output, 0x04034b50);
    writeU16(output, 20);
    writeU16(output, 0);
    writeU16(output, 0);
    writeU16(output, 0);
    writeU16(output, 0);
    writeU32(output, crc);
    writeU32(output, file.data.length);
    writeU32(output, file.data.length);
    writeU16(output, nameBytes.length);
    writeU16(output, 0);
    output.push(...nameBytes, ...file.data);

    writeU32(centralDirectory, 0x02014b50);
    writeU16(centralDirectory, 20);
    writeU16(centralDirectory, 20);
    writeU16(centralDirectory, 0);
    writeU16(centralDirectory, 0);
    writeU16(centralDirectory, 0);
    writeU16(centralDirectory, 0);
    writeU32(centralDirectory, crc);
    writeU32(centralDirectory, file.data.length);
    writeU32(centralDirectory, file.data.length);
    writeU16(centralDirectory, nameBytes.length);
    writeU16(centralDirectory, 0);
    writeU16(centralDirectory, 0);
    writeU16(centralDirectory, 0);
    writeU16(centralDirectory, 0);
    writeU32(centralDirectory, 0);
    writeU32(centralDirectory, localOffset);
    centralDirectory.push(...nameBytes);
  });

  const centralOffset = output.length;
  output.push(...centralDirectory);
  writeU32(output, 0x06054b50);
  writeU16(output, 0);
  writeU16(output, 0);
  writeU16(output, files.length);
  writeU16(output, files.length);
  writeU32(output, centralDirectory.length);
  writeU32(output, centralOffset);
  writeU16(output, 0);

  return new Blob([new Uint8Array(output)], { type: "application/zip" });
};
