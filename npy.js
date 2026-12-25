// Minimal reader for .npy files shaped (T, 12, 3), float32 or float64 (as saved by the Python pipeline).
export async function readNpy(file) {
  const buf = await file.arrayBuffer(), u8 = new Uint8Array(buf);
  if (u8[0] !== 0x93 || String.fromCharCode(...u8.slice(1, 6)) !== "NUMPY") throw new Error("not a .npy file");
  const major = u8[6], dv = new DataView(buf);
  const hlen = major === 1 ? dv.getUint16(8, true) : dv.getUint32(8, true), off = major === 1 ? 10 : 12;
  const header = new TextDecoder().decode(u8.slice(off, off + hlen));
  const descr = /'descr':\s*'([^']+)'/.exec(header)[1];
  const shape = /'shape':\s*\(([^)]*)\)/.exec(header)[1].split(",").map((s) => s.trim()).filter(Boolean).map(Number);
  if (/'fortran_order':\s*True/.test(header)) throw new Error("Fortran-ordered arrays are not supported");
  if (shape.length !== 3 || shape[1] !== 12 || shape[2] !== 3) throw new Error(`expected shape (T, 12, 3), got (${shape})`);
  const start = off + hlen, n = shape[0] * 36;
  let data;
  if (descr === "<f4") data = new Float32Array(buf.slice(start, start + n * 4));
  else if (descr === "<f8") data = new Float64Array(buf.slice(start, start + n * 8));
  else throw new Error(`unsupported dtype ${descr}`);
  const seq = [];
  for (let t = 0; t < shape[0]; t++) {
    const f = [];
    for (let j = 0; j < 12; j++) { const b = t * 36 + j * 3; f.push([data[b], data[b + 1], data[b + 2]]); }
    seq.push(f);
  }
  return seq;
}
