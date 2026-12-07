// Minimal base64 ↔ bytes helpers that work on Hermes (RN), web, and Node.

const B64_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const B64_LOOKUP: Record<string, number> = {};
for (let i = 0; i < B64_CHARS.length; i++) B64_LOOKUP[B64_CHARS[i]] = i;

export function base64ToBytes(b64: string): Uint8Array {
  // Prefer native atob when available (Hermes on RN 0.74+, all browsers)
  if (typeof globalThis.atob === "function") {
    const bin = globalThis.atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }
  // Pure JS fallback
  const clean = b64.replace(/=+$/, "");
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let o = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const n =
      (B64_LOOKUP[clean[i]] << 18) |
      (B64_LOOKUP[clean[i + 1]] << 12) |
      ((B64_LOOKUP[clean[i + 2]] ?? 0) << 6) |
      (B64_LOOKUP[clean[i + 3]] ?? 0);
    out[o++] = (n >> 16) & 0xff;
    if (clean[i + 2] !== undefined) out[o++] = (n >> 8) & 0xff;
    if (clean[i + 3] !== undefined) out[o++] = n & 0xff;
  }
  return out;
}

export function base64ToFloat32(b64: string): Float32Array {
  const bytes = base64ToBytes(b64);
  return new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4);
}
